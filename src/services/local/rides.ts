import { campusConfig } from '@/config/campus';
import { PICKUP_LANDMARKS, findKnownPlace, toPlaceRef } from '@/config/places';
import { rateLimits } from '@/config/rules';
import { errors } from '@/lib/errors';
import { matchRides } from '@/lib/matching';
import { can } from '@/lib/permissions';
import { expandRecurrence } from '@/lib/recurrence';
import { allowedTransitions, deriveRide, tabForStatus } from '@/lib/rides';
import { buildStopInputs } from '@/lib/routing';
import { sanitizeLine, sanitizeText } from '@/lib/sanitize';
import { minutesBetween, parseLocalDateTime } from '@/lib/time';
import { issuesToFieldErrors, rideSearchSchema, validateRideDraft, zodFieldErrors } from '@/lib/validation';
import { uid } from '@/utils/ids';
import type { RideService } from '@/types/api';
import type {
  ID,
  MyRideItem,
  MyRideTab,
  Page,
  PopularRoute,
  Ride,
  RideDetail,
  RideStatus,
} from '@/types/domain';
import { applyRideStatus, cancelRideRecord, routeLabel } from './actions';
import type { LocalContext } from './context';
import { forbid } from './context';
import type { DbShape, RideRecord } from './db';
import { latestRequestBy, pendingRatees } from './queries';
import { createViews, type Views } from './views';

const MAX_SCHEDULED_PER_DRIVER = 40;
const OVERLAP_MINUTES = 45;

function tabFor(d: DbShape, ride: RideRecord, meId: ID): MyRideTab | null {
  if (ride.driverId === meId) return tabForStatus(ride.status);
  const passenger = d.passengers.filter((p) => p.rideId === ride.id && p.passengerId === meId).at(-1);
  if (passenger) {
    if (passenger.status === 'cancelled' || passenger.status === 'no_show') return 'cancelled';
    return tabForStatus(ride.status);
  }
  const request = latestRequestBy(d, ride.id, meId);
  if (!request) return null;
  if (request.status === 'pending') return ride.status === 'scheduled' ? 'upcoming' : 'cancelled';
  return 'cancelled';
}

function buildItem(d: DbShape, v: Views, ride: RideRecord, meId: ID): MyRideItem {
  const isDriver = ride.driverId === meId;
  const confirmed = v.confirmedPassengers(ride.id);
  const passenger = d.passengers.filter((p) => p.rideId === ride.id && p.passengerId === meId).at(-1) ?? null;
  const request = isDriver ? null : (latestRequestBy(d, ride.id, meId) ?? null);
  const participants = isDriver
    ? confirmed.map((p) => v.publicProfile(p.passengerId))
    : [v.publicProfile(ride.driverId), ...confirmed.filter((p) => p.passengerId !== meId).map((p) => v.publicProfile(p.passengerId))];
  const given = !isDriver ? d.ratings.find((r) => r.rideId === ride.id && r.raterId === meId && r.rateeId === ride.driverId) : null;
  return {
    ride: v.listing(ride),
    role: isDriver ? 'driver' : 'passenger',
    participants,
    pendingRequests: isDriver ? d.requests.filter((r) => r.rideId === ride.id && r.status === 'pending').length : 0,
    passengerStatus: passenger?.status ?? null,
    requestStatus: request?.status ?? null,
    pendingRatings: pendingRatees(d, ride, meId).length,
    ratingGiven: given?.stars ?? null,
  };
}

function listMineItems(d: DbShape, meId: ID, tab: MyRideTab): RideRecord[] {
  const mine = d.rides.filter((ride) => tabFor(d, ride, meId) === tab);
  const ascending = tab === 'upcoming' || tab === 'active';
  return mine.sort((a, b) => (ascending ? a.departAt.localeCompare(b.departAt) : b.departAt.localeCompare(a.departAt)));
}

export function createRideService(ctx: LocalContext): RideService {
  return {
    async search(query) {
      await ctx.gate();
      ctx.limiter.assert('search', rateLimits.search);
      const parsed = rideSearchSchema.safeParse(query);
      if (!parsed.success) throw errors.validation('Please check your search.', zodFieldErrors(parsed.error));
      return ctx.query(({ d, v, me, actor }) => {
        if (!me) throw errors.unauthenticated();
        const decision = can(actor, 'ride.view');
        if (!decision.allowed) throw forbid(decision);

        const alreadyOn = new Set<ID>();
        for (const request of d.requests) {
          if (request.passengerId === me.id && ['pending', 'accepted'].includes(request.status)) alreadyOn.add(request.rideId);
        }
        for (const passenger of d.passengers) {
          if (passenger.passengerId === me.id && ['confirmed', 'boarded'].includes(passenger.status)) alreadyOn.add(passenger.rideId);
        }
        const candidates = d.rides
          .filter((ride) => ride.status === 'scheduled' && ride.driverId !== me.id && !alreadyOn.has(ride.id))
          .filter((ride) => {
            const driver = v.profileMap.get(ride.driverId);
            return driver?.accountStatus === 'active' && driver.verificationStatus === 'verified';
          })
          .map((ride) => v.listing(ride));

        return matchRides(query, candidates, {
          now: ctx.now(),
          passengerGender: me.gender,
          pickupCandidates: PICKUP_LANDMARKS.map(toPlaceRef),
          campus: campusConfig.collegeLocation,
        });
      });
    },

    async getDetail(rideId): Promise<RideDetail> {
      await ctx.gate();
      return ctx.query(({ d, v, me, actor }) => {
        if (!me) throw errors.unauthenticated();
        const record = v.rideRecord(rideId);
        const confirmed = v.confirmedPassengers(rideId);
        const isDriver = record.driverId === me.id;
        const isPassenger = confirmed.some((p) => p.passengerId === me.id);
        const myRequest = latestRequestBy(d, rideId, me.id) ?? null;
        const isAdmin = actor?.role === 'admin';

        if (!isDriver && !isPassenger && !isAdmin && !myRequest) {
          const decision = can(actor, 'ride.view', { ride: v.rideContext(record) });
          if (!decision.allowed) throw forbid(decision);
          if (record.status !== 'scheduled') throw errors.notFound('That ride');
        }
        const participant = isDriver || isPassenger;
        return {
          ride: v.listing(record),
          isDriver,
          passengers: participant || isAdmin ? v.passengerViews(rideId) : [],
          passengerCount: confirmed.length,
          myRequest,
          myPassenger: d.passengers.filter((p) => p.rideId === rideId && p.passengerId === me.id).at(-1) ?? null,
          requests: isDriver
            ? d.requests
                .filter((r) => r.rideId === rideId && r.status === 'pending')
                .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
                .map((r) => v.requestView(r))
            : [],
          canRate: pendingRatees(d, record, me.id).length > 0,
        };
      });
    },

    async create(input): Promise<Ride[]> {
      await ctx.gate();
      const draft = {
        origin: input.origin,
        destination: input.destination,
        stops: input.stops,
        date: input.date,
        time: input.time,
        recurrence: input.recurrence,
        vehicleType: input.vehicleType,
        vehicleLabel: input.vehicleLabel,
        seatsTotal: input.seatsTotal,
        autoAccept: input.autoAccept,
        smoking: input.preferences.smoking,
        music: input.preferences.music,
        genderPolicy: input.preferences.genderPolicy,
        notes: input.notes,
      };
      const validation = validateRideDraft(draft, { now: ctx.now(), distanceKm: input.distanceKm });
      if (!validation.ok) throw errors.validation('Please fix the highlighted fields.', issuesToFieldErrors(validation.issues));
      if (!(input.durationMin > 0 && input.durationMin <= 300)) throw errors.validation('Route duration looks wrong.');

      return ctx.mutate(({ d, me, actor, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const decision = can(actor, 'ride.create');
        if (!decision.allowed) throw forbid(decision);
        if (input.preferences.genderPolicy === 'women_only' && me.gender !== 'female') {
          throw errors.validation('Women-only rides can only be offered by drivers who identify as women. Update your profile first.');
        }

        const departures = expandRecurrence(parseLocalDateTime(input.date, input.time), input.recurrence);
        const seriesId = departures.length > 1 ? uid() : null;
        const scheduled = d.rides.filter((r) => r.driverId === me.id && r.status === 'scheduled');
        if (scheduled.length + departures.length > MAX_SCHEDULED_PER_DRIVER) {
          throw errors.validation('You have a lot of upcoming rides already. Cancel a few before publishing more.');
        }
        for (const departure of departures) {
          const clash = scheduled.find((r) => Math.abs(minutesBetween(r.departAt, departure)) < OVERLAP_MINUTES);
          if (clash) {
            throw errors.conflict(
              `You already have a ride (${routeLabel(clash)}) departing around that time. Pick a time at least ${OVERLAP_MINUTES} minutes apart.`,
            );
          }
        }

        const stopInputs = buildStopInputs(
          { ...input.origin, name: sanitizeLine(input.origin.name) },
          input.stops.map((s) => ({ ...s, name: sanitizeLine(s.name) })),
          { ...input.destination, name: sanitizeLine(input.destination.name) },
          input.durationMin,
        );
        const created: RideRecord[] = departures.map((departure) => {
          const rideId = uid();
          return {
            id: rideId,
            driverId: me.id,
            stops: stopInputs.map((stop) => ({
              id: uid(),
              name: stop.name,
              lat: stop.lat,
              lng: stop.lng,
              kind: stop.kind,
              position: stop.position,
              etaOffsetMin: stop.etaOffsetMin,
            })),
            departAt: departure.toISOString(),
            durationMin: Math.round(input.durationMin),
            distanceKm: Math.round(input.distanceKm * 10) / 10,
            seatsTotal: input.seatsTotal,
            seatsTaken: 0,
            vehicleType: input.vehicleType,
            vehicleLabel: sanitizeLine(input.vehicleLabel, 60),
            preferences: input.preferences,
            autoAccept: input.autoAccept,
            recurrence: input.recurrence,
            seriesId,
            notes: input.notes.trim() ? sanitizeText(input.notes, 240) : null,
            status: 'scheduled' as const,
            cancelReason: null,
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
            isDemo: false,
          };
        });
        d.rides.push(...created);
        emit({ type: 'rides' });
        return created.map((record) => deriveRide(record));
      });
    },

    async cancel(rideId, options = {}) {
      await ctx.gate();
      ctx.mutate(({ d, me, actor, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const v = createViews(d);
        const record = d.rides.find((r) => r.id === rideId);
        if (!record) throw errors.notFound('That ride');
        const decision = can(actor, 'ride.cancel', { ride: v.rideContext(record) });
        if (!decision.allowed) throw forbid(decision);
        const reason = options.reason ? sanitizeText(options.reason, 200) : null;
        const targets =
          options.scope === 'series' && record.seriesId
            ? d.rides.filter((r) => r.seriesId === record.seriesId && r.status === 'scheduled' && r.departAt >= record.departAt)
            : [record];
        for (const ride of targets) cancelRideRecord(d, emit, now, ride, reason);
      });
    },

    async advance(rideId, status: RideStatus) {
      await ctx.gate();
      return ctx.mutate(({ d, me, actor, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const record = d.rides.find((r) => r.id === rideId);
        if (!record) throw errors.notFound('That ride');
        const passengerIds = d.passengers.filter((p) => p.rideId === rideId && ['confirmed', 'boarded', 'dropped_off'].includes(p.status)).map((p) => p.passengerId);
        const decision = can(actor, 'ride.advance', { ride: { driverId: record.driverId, status: record.status, passengerIds } });
        if (!decision.allowed) throw forbid(decision);
        if (status === 'cancelled') throw errors.validation('Use cancel to cancel a ride.');
        if (!allowedTransitions(record.status).includes(status)) {
          throw errors.validation('That step is not available right now.');
        }

        applyRideStatus(d, emit, now, record, status);
        return deriveRide(record);
      });
    },

    async listMine({ tab, page, pageSize }): Promise<Page<MyRideItem>> {
      await ctx.gate();
      return ctx.query(({ d, v, me }) => {
        if (!me) throw errors.unauthenticated();
        const all = listMineItems(d, me.id, tab);
        const slice = all.slice((page - 1) * pageSize, page * pageSize);
        return {
          items: slice.map((ride) => buildItem(d, v, ride, me.id)),
          total: all.length,
          page,
          pageSize,
          hasMore: page * pageSize < all.length,
        };
      });
    },

    async nextRide() {
      await ctx.gate();
      return ctx.query(({ d, v, me }) => {
        if (!me) throw errors.unauthenticated();
        const active = listMineItems(d, me.id, 'active')[0];
        if (active) return buildItem(d, v, active, me.id);
        const upcoming = listMineItems(d, me.id, 'upcoming').find((ride) => {
          if (ride.driverId === me.id) return true;
          return d.passengers.some((p) => p.rideId === ride.id && p.passengerId === me.id && p.status === 'confirmed');
        });
        return upcoming ? buildItem(d, v, upcoming, me.id) : null;
      });
    },

    async popularRoutes(): Promise<PopularRoute[]> {
      await ctx.gate();
      // Aggregated and anonymous — safe to show on the public routes page.
      return ctx.query(({ d }) => {
        const now = ctx.now();
        const groups = new Map<string, RideRecord[]>();
        for (const ride of d.rides) {
          if (ride.status === 'cancelled') continue;
          const origin = ride.stops[0]!;
          const destination = ride.stops[ride.stops.length - 1]!;
          const key = `${origin.name}→${destination.name}`;
          groups.set(key, [...(groups.get(key) ?? []), ride]);
        }

        const routes: PopularRoute[] = [];
        const seen = new Set<string>();
        for (const [key, rides] of groups) {
          const sample = [...rides].sort((a, b) => b.departAt.localeCompare(a.departAt))[0]!;
          const origin = sample.stops[0]!;
          const destination = sample.stops[sample.stops.length - 1]!;
          const upcoming = rides.filter((r) => r.status === 'scheduled' && new Date(r.departAt) > now);
          const next = [...upcoming].sort((a, b) => a.departAt.localeCompare(b.departAt))[0];
          const isSeed = campusConfig.defaultRoutes.some((route) => {
            const o = findKnownPlace(route.originId);
            const dest = findKnownPlace(route.destinationId);
            return o?.name === origin.name && dest?.name === destination.name;
          });
          seen.add(key);
          routes.push({
            id: key,
            originName: origin.name,
            destinationName: destination.name,
            via: sample.stops.slice(1, -1).map((s) => s.name),
            ridesCount: rides.length,
            upcomingRides: upcoming.length,
            distanceKm: Math.round((rides.reduce((sum, r) => sum + r.distanceKm, 0) / rides.length) * 10) / 10,
            typicalMinutes: Math.round(rides.reduce((sum, r) => sum + r.durationMin, 0) / rides.length),
            nextDepartureAt: next?.departAt ?? null,
            isSeed,
          });
        }
        // Curated corridors always appear, even before anyone has offered a ride on them.
        for (const route of campusConfig.defaultRoutes) {
          const origin = findKnownPlace(route.originId);
          const destination = findKnownPlace(route.destinationId);
          if (!origin || !destination || seen.has(`${origin.name}→${destination.name}`)) continue;
          routes.push({
            id: `${origin.name}→${destination.name}`,
            originName: origin.name,
            destinationName: destination.name,
            via: route.viaIds.map((id) => findKnownPlace(id)?.name ?? id),
            ridesCount: 0,
            upcomingRides: 0,
            distanceKm: 0,
            typicalMinutes: 0,
            nextDepartureAt: null,
            isSeed: true,
          });
        }
        return routes.sort((a, b) => b.ridesCount - a.ridesCount || a.originName.localeCompare(b.originName));
      });
    },
  };
}

