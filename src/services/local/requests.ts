import { rateLimits } from '@/config/rules';
import { errors } from '@/lib/errors';
import { can } from '@/lib/permissions';
import { sanitizeText } from '@/lib/sanitize';
import { formatTime } from '@/lib/time';
import { uid } from '@/utils/ids';
import { pluralize } from '@/utils/format';
import type { RequestService } from '@/types/api';
import type { RideRequest } from '@/types/domain';
import { acceptRequest, firstNameOf, pushNotification, refreshRideEvents, rejectRequest, routeLabel, seatsHeld } from './actions';
import { isBotUser } from './bots';
import { forbid, type LocalContext } from './context';
import type { BotTask } from './db';
import { createViews } from './views';

/** Demo drivers answer after this long (when the demo bots are enabled). */
export const BOT_ACCEPT_DELAY_MS = 6_000;

export function createRequestService(ctx: LocalContext): RequestService {
  return {
    async create(input) {
      await ctx.gate();
      ctx.limiter.assert(`request:${ctx.requireMe()}`, rateLimits.request);
      if (!Number.isInteger(input.seats) || input.seats < 1 || input.seats > 4) {
        throw errors.validation('Choose between 1 and 4 seats.');
      }
      if (input.message && input.message.length > 240) throw errors.validation('Keep your message under 240 characters.');

      return ctx.mutate(({ d, me, actor, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const v = createViews(d);
        const ride = d.rides.find((r) => r.id === input.rideId);
        if (!ride) throw errors.notFound('That ride');
        const decision = can(actor, 'request.create', {
          ride: v.rideContext(ride),
          actorGender: me.gender,
        });
        if (!decision.allowed) throw forbid(decision);
        if (new Date(ride.departAt) < now) throw errors.conflict('This ride has already left.');

        const driver = v.profileMap.get(ride.driverId);
        if (!driver || driver.accountStatus !== 'active') throw errors.conflict('This ride is no longer available.');

        const existing = d.requests.find(
          (r) => r.rideId === ride.id && r.passengerId === me.id && ['pending', 'accepted'].includes(r.status),
        );
        const alreadyOn = d.passengers.some(
          (p) => p.rideId === ride.id && p.passengerId === me.id && ['confirmed', 'boarded'].includes(p.status),
        );
        if (existing || alreadyOn) throw errors.conflict('You have already requested or joined this ride.');
        if (ride.seatsTotal - seatsHeld(d, ride.id) < input.seats) throw errors.conflict('Not enough seats left on this ride.');

        const destination = ride.stops[ride.stops.length - 1]!;
        const createdAt = now.toISOString();
        const request: RideRequest = {
          id: uid(),
          rideId: ride.id,
          passengerId: me.id,
          seats: input.seats,
          pickup: { name: input.pickup.name, lat: input.pickup.lat, lng: input.pickup.lng },
          pickupKind: input.pickupKind,
          dropoff: { name: destination.name, lat: destination.lat, lng: destination.lng },
          walkDistanceM: Math.max(0, Math.round(input.walkDistanceM)),
          detourMin: Math.max(0, Math.round(input.detourMin)),
          message: input.message?.trim() ? sanitizeText(input.message, 240) : null,
          matchScore: input.matchScore === undefined ? null : Math.round(input.matchScore),
          status: 'pending',
          respondedAt: null,
          createdAt,
          updatedAt: createdAt,
        };
        d.requests.push(request);

        if (ride.autoAccept) {
          acceptRequest(d, emit, now, ride, request);
          return { request, confirmed: true };
        }

        pushNotification(d, emit, now, {
          userId: ride.driverId,
          type: 'ride_request',
          title: 'New ride request',
          body: `${firstNameOf(d, me.id)} wants to join your ${formatTime(ride.departAt)} ride (${pluralize(input.seats, 'seat')}) from ${request.pickup.name}.`,
          data: { rideId: ride.id, requestId: request.id },
        });
        refreshRideEvents(emit, ride.id);

        // Demo drivers answer on their own so a single person can experience the whole flow.
        if (isBotUser(driver) && ctx.flags.bots) {
          const task: BotTask = {
            id: uid(),
            kind: 'accept_request',
            dueAt: new Date(now.getTime() + BOT_ACCEPT_DELAY_MS).toISOString(),
            requestId: request.id,
          };
          d.botTasks.push(task);
        }
        return { request, confirmed: false };
      });
    },

    async respond(requestId, decision) {
      await ctx.gate();
      return ctx.mutate(({ d, me, actor, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const v = createViews(d);
        const request = d.requests.find((r) => r.id === requestId);
        if (!request) throw errors.notFound('That request');
        const ride = d.rides.find((r) => r.id === request.rideId);
        if (!ride) throw errors.notFound('That ride');
        const verdict = can(actor, 'request.respond', {
          ride: v.rideContext(ride),
          request: { passengerId: request.passengerId, status: request.status },
        });
        if (!verdict.allowed) throw forbid(verdict);
        if (ride.status !== 'scheduled') throw errors.conflict('This ride has already started or finished.');

        if (decision === 'accept') {
          try {
            acceptRequest(d, emit, now, ride, request);
          } catch (error) {
            if (error instanceof Error && error.message === 'NO_SEATS') {
              throw errors.conflict(`Not enough seats left for ${firstNameOf(d, request.passengerId)}'s request.`);
            }
            throw error;
          }
        } else {
          rejectRequest(d, emit, now, ride, request);
        }
        emit({ type: 'inbox', userId: me.id });
        return request;
      });
    },

    async cancel(requestId) {
      await ctx.gate();
      ctx.mutate(({ d, me, actor, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const request = d.requests.find((r) => r.id === requestId);
        if (!request) throw errors.notFound('That request');
        const verdict = can(actor, 'request.cancel', { request: { passengerId: request.passengerId, status: request.status } });
        if (!verdict.allowed) throw forbid(verdict);
        if (request.status !== 'pending') throw errors.conflict('This request has already been handled.');
        request.status = 'cancelled';
        request.respondedAt = now.toISOString();
        request.updatedAt = request.respondedAt;
        refreshRideEvents(emit, request.rideId);
      });
    },

    async leave(rideId) {
      await ctx.gate();
      ctx.mutate(({ d, me, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const ride = d.rides.find((r) => r.id === rideId);
        if (!ride) throw errors.notFound('That ride');
        const passenger = d.passengers.find((p) => p.rideId === rideId && p.passengerId === me.id && p.status === 'confirmed');
        if (!passenger) throw errors.conflict('You are not a confirmed passenger on this ride.');
        if (ride.status !== 'scheduled') throw errors.conflict('You can only leave a ride before it starts.');
        passenger.status = 'cancelled';
        const request = passenger.requestId ? d.requests.find((r) => r.id === passenger.requestId) : undefined;
        if (request) {
          request.status = 'cancelled';
          request.updatedAt = now.toISOString();
        }
        ride.seatsTaken = seatsHeld(d, ride.id);
        pushNotification(d, emit, now, {
          userId: ride.driverId,
          type: 'ride_cancelled',
          title: 'A passenger cancelled',
          body: `${firstNameOf(d, me.id)} left your ${formatTime(ride.departAt)} ride on ${routeLabel(ride)}. ${pluralize(passenger.seats, 'seat')} freed up.`,
          data: { rideId },
        });
        refreshRideEvents(emit, rideId);
      });
    },

    async listIncoming() {
      await ctx.gate();
      return ctx.query(({ d, v, me }) => {
        if (!me) throw errors.unauthenticated();
        const myRideIds = new Set(d.rides.filter((r) => r.driverId === me.id && r.status === 'scheduled').map((r) => r.id));
        return d.requests
          .filter((r) => r.status === 'pending' && myRideIds.has(r.rideId))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((r) => v.requestView(r));
      });
    },
  };
}
