import { errors } from '@/lib/errors';
import { requireKnownPlace, toPlaceRef } from '@/config/places';
import { NO_RECURRENCE } from '@/lib/recurrence';
import { buildStopInputs, estimateTrip } from '@/lib/routing';
import { uid } from '@/utils/ids';
import type { DemoControls } from '@/types/api';
import type { ID, RidePassenger, RideRequest } from '@/types/domain';
import { applyRideStatus, seatsHeld } from './actions';
import { isBotUser } from './bots';
import type { LocalContext } from './context';
import type { RideRecord } from './db';
import { DEMO_PERSONAS, userIdFor } from './seed';

/** Cheap deterministic hash → [0,1). */
function hash01(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
}

export function createDemoControls(ctx: LocalContext): DemoControls {
  return {
    personas: DEMO_PERSONAS,

    async signInAs(personaId) {
      await ctx.sleep(0);
      const persona = DEMO_PERSONAS.find((p) => p.id === personaId);
      if (!persona) throw errors.notFound('That demo account');
      const exists = ctx.db.read((d) => d.users.some((u) => u.id === persona.userId));
      if (!exists) throw errors.notFound('That demo account');
      ctx.session.set(persona.userId);
      return { userId: persona.userId };
    },

    async resetData() {
      await ctx.sleep(0);
      const current = ctx.session.get();
      ctx.db.reset();
      const stillExists = current ? ctx.db.read((d) => d.users.some((u) => u.id === current)) : false;
      if (!stillExists) ctx.session.clear();
      ctx.realtime.emit({ type: 'rides' });
    },

    async startLiveDemoRide(): Promise<ID> {
      await ctx.gate();
      const meId = ctx.requireMe();
      return ctx.mutate(({ d, me, emit, now }) => {
        if (!me || me.id !== meId) throw errors.unauthenticated();
        if (me.verificationStatus !== 'verified') throw errors.forbidden('Verify your campus account first.');
        const driverId = userIdFor('shruti');
        const driver = d.profiles.find((p) => p.id === driverId);
        if (!driver) throw errors.notFound('The demo driver');

        const origin = toPlaceRef(requireKnownPlace('nallagandla'));
        const via = ['lingampally', 'chandanagar', 'miyapur'].map((id) => toPlaceRef(requireKnownPlace(id)));
        const destination = toPlaceRef(requireKnownPlace('campus'));
        const trip = estimateTrip([origin, ...via, destination], 'car', now);
        const rideId = uid();
        const ride: RideRecord = {
          id: rideId,
          driverId,
          stops: buildStopInputs(origin, via, destination, trip.durationMin).map((stop) => ({
            id: uid(),
            name: stop.name,
            lat: stop.lat,
            lng: stop.lng,
            kind: stop.kind,
            position: stop.position,
            etaOffsetMin: stop.etaOffsetMin,
          })),
          departAt: now.toISOString(),
          durationMin: trip.durationMin,
          distanceKm: trip.distanceKm,
          seatsTotal: 3,
          seatsTaken: 0,
          vehicleType: 'car',
          vehicleLabel: 'Silver Honda Amaze',
          preferences: { smoking: 'not_allowed', music: 'soft', genderPolicy: 'anyone' },
          autoAccept: false,
          recurrence: NO_RECURRENCE,
          seriesId: null,
          notes: 'Live demo ride — the driver is simulated by SmartRide demo mode.',
          status: 'scheduled',
          cancelReason: null,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
          isDemo: true,
        };
        d.rides.push(ride);

        const request: RideRequest = {
          id: uid(),
          rideId,
          passengerId: me.id,
          seats: 1,
          pickup: { name: origin.name, lat: origin.lat, lng: origin.lng },
          pickupKind: 'stop',
          dropoff: { name: destination.name, lat: destination.lat, lng: destination.lng },
          walkDistanceM: 0,
          detourMin: 0,
          message: null,
          matchScore: 96,
          status: 'accepted',
          respondedAt: now.toISOString(),
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        };
        d.requests.push(request);
        const passenger: RidePassenger = {
          id: uid(),
          rideId,
          passengerId: me.id,
          requestId: request.id,
          seats: 1,
          pickup: request.pickup,
          dropoff: request.dropoff,
          status: 'confirmed',
          joinedAt: now.toISOString(),
        };
        d.passengers.push(passenger);
        ride.seatsTaken = seatsHeld(d, rideId);
        applyRideStatus(d, emit, now, ride, 'driver_arriving');
        return rideId;
      });
    },

    async startRideNow(rideId) {
      await ctx.gate();
      const meId = ctx.requireMe();
      ctx.mutate(({ d, emit, now }) => {
        const ride = d.rides.find((r) => r.id === rideId);
        if (!ride) throw errors.notFound('That ride');
        const driver = d.profiles.find((p) => p.id === ride.driverId);
        const confirmed = d.passengers.some((p) => p.rideId === rideId && p.passengerId === meId && p.status === 'confirmed');
        if (!driver || !isBotUser(driver) || !confirmed) {
          throw errors.forbidden('Only simulated demo drivers can be started from here.');
        }
        if (ride.status !== 'scheduled') throw errors.conflict('This ride has already started.');
        ride.departAt = now.toISOString();
        applyRideStatus(d, emit, now, ride, 'driver_arriving');
      });
    },

    isSimulatedOnline(userId) {
      const profile = ctx.db.read((d) => d.profiles.find((p) => p.id === userId));
      if (!profile || !isBotUser(profile)) return false;
      const bucket = Math.floor(ctx.now().getTime() / (10 * 60_000));
      return hash01(`${userId}:${bucket}`) > 0.25;
    },

    isNetworkFailureEnabled: () => ctx.flags.networkFailure,
    setNetworkFailure: (enabled) => ctx.setFlags({ networkFailure: enabled }),
    isBotsEnabled: () => ctx.flags.bots,
    setBotsEnabled: (enabled) => ctx.setFlags({ bots: enabled }),
  };
}

