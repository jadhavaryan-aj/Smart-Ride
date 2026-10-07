import { campusConfig } from '@/config/campus';
import { PICKUP_LANDMARKS, findKnownPlace, toPlaceRef } from '@/config/places';
import { rateLimits } from '@/config/rules';
import { errors } from '@/lib/errors';
import { matchRides } from '@/lib/matching';
import { can, type Actor } from '@/lib/permissions';
import { expandRecurrence } from '@/lib/recurrence';
import { tabForStatus } from '@/lib/rides';
import { buildStopInputs } from '@/lib/routing';
import { sanitizeLine, sanitizeText } from '@/lib/sanitize';
import { addDays, parseLocalDateTime } from '@/lib/time';
import { issuesToFieldErrors, rideSearchSchema, validateRideDraft, zodFieldErrors } from '@/lib/validation';
import type { LiveService, RequestService, RideService } from '@/types/api';
import type {
  Gender,
  MyRideItem,
  MyRideTab,
  Page,
  PassengerStatus,
  PassengerView,
  PopularRoute,
  RequestView,
  Ride,
  RideDetail,
} from '@/types/domain';
import {
  RIDE_SELECT,
  assertUuid,
  fetchProfiles,
  fetchRideRows,
  rpc,
  unique,
  unwrap,
  type SupabaseContext,
} from './db';
import {
  formerMember,
  toListing,
  toLive,
  toPassenger,
  toRequest,
  toRide,
  toSummary,
  type LiveRow,
  type PassengerRow,
  type RequestRow,
  type RideRow,
} from './rows';

const COUNTED: readonly PassengerStatus[] = ['confirmed', 'boarded', 'dropped_off'];
const SEARCH_WINDOW_DAYS = 14;
const SEARCH_LIMIT = 500;
const MINE_LIMIT = 300;

interface MeRow {
  id: string;
  role: Actor['role'];
  verification_status: Actor['verificationStatus'];
  account_status: Actor['accountStatus'];
  gender: Gender;
}

async function loadMe(ctx: SupabaseContext): Promise<{ me: MeRow; actor: Actor }> {
  const id = await ctx.requireUserId();
  const me = await unwrap<MeRow | null>(
    ctx.client.from('profiles').select('id, role, verification_status, account_status, gender').eq('id', id).maybeSingle(),
  );
  if (!me) throw errors.unauthenticated();
  return { me, actor: { id: me.id, role: me.role, verificationStatus: me.verification_status, accountStatus: me.account_status } };
}

/** People `meId` can still rate for a completed ride (driver rates passengers; passengers rate the driver). */
export function pendingRatees(ride: RideRow, passengers: readonly PassengerRow[], rated: ReadonlySet<string>, meId: string): string[] {
  if (ride.status !== 'completed') return [];
  if (ride.driver_id === meId) {
    return passengers.filter((p) => p.status === 'dropped_off' && !rated.has(p.passenger_id)).map((p) => p.passenger_id);
  }
  const rode = passengers.some((p) => p.passenger_id === meId && p.status === 'dropped_off');
  return rode && !rated.has(ride.driver_id) ? [ride.driver_id] : [];
}

function tabFor(ride: RideRow, meId: string, passenger: PassengerRow | undefined, request: RequestRow | undefined): MyRideTab | null {
  if (ride.driver_id === meId) return tabForStatus(ride.status);
  if (passenger) {
    if (passenger.status === 'cancelled' || passenger.status === 'no_show') {
      // They left, then asked again: the new pending request is what matters now.
      if (request?.status === 'pending' && ride.status === 'scheduled') return 'upcoming';
      return 'cancelled';
    }
    return tabForStatus(ride.status);
  }
  if (!request) return null;
  if (request.status === 'pending') return ride.status === 'scheduled' ? 'upcoming' : 'cancelled';
  return 'cancelled';
}

interface MineBundle {
  meId: string;
  rides: RideRow[];
  passengerByRide: Map<string, PassengerRow>;
  requestByRide: Map<string, RequestRow>;
}

/** Every ride the member drives, rides in, or has asked to join — bounded, newest first. */
async function collectMine(ctx: SupabaseContext): Promise<MineBundle> {
  const meId = await ctx.requireUserId();
  const { client } = ctx;
  const [driven, seats, requests] = await Promise.all([
    unwrap<RideRow[]>(client.from('rides').select(RIDE_SELECT).eq('driver_id', meId).order('departs_at', { ascending: false }).limit(MINE_LIMIT)),
    unwrap<PassengerRow[]>(client.from('ride_passengers').select('*').eq('passenger_id', meId).order('joined_at', { ascending: false }).limit(MINE_LIMIT)),
    unwrap<RequestRow[]>(client.from('ride_requests').select('*').eq('passenger_id', meId).order('created_at', { ascending: false }).limit(MINE_LIMIT)),
  ]);
  const passengerByRide = new Map<string, PassengerRow>();
  for (const seat of seats) if (!passengerByRide.has(seat.ride_id)) passengerByRide.set(seat.ride_id, seat);
  const requestByRide = new Map<string, RequestRow>();
  for (const request of requests) if (!requestByRide.has(request.ride_id)) requestByRide.set(request.ride_id, request);

  const known = new Set(driven.map((ride) => ride.id));
  const missing = unique([...passengerByRide.keys(), ...requestByRide.keys()]).filter((id) => !known.has(id));
  const joined = missing.length ? await fetchRideRows(ctx, missing) : [];
  return { meId, rides: [...driven, ...joined], passengerByRide, requestByRide };
}

function inTab(bundle: MineBundle, tab: MyRideTab): RideRow[] {
  const rows = bundle.rides.filter(
    (ride) => tabFor(ride, bundle.meId, bundle.passengerByRide.get(ride.id), bundle.requestByRide.get(ride.id)) === tab,
  );
  const ascending = tab === 'upcoming' || tab === 'active';
  return rows.sort((a, b) => (ascending ? a.departs_at.localeCompare(b.departs_at) : b.departs_at.localeCompare(a.departs_at)));
}

/** Join the people, counts and ratings a "My rides" row needs, for one page of rides. */
async function buildItems(ctx: SupabaseContext, bundle: MineBundle, rows: readonly RideRow[]): Promise<MyRideItem[]> {
  if (rows.length === 0) return [];
  const { client } = ctx;
  const ids = rows.map((ride) => ride.id);
  const drivenIds = rows.filter((ride) => ride.driver_id === bundle.meId).map((ride) => ride.id);

  const [passengerRows, pendingRows, ratingRows] = await Promise.all([
    unwrap<PassengerRow[]>(client.from('ride_passengers').select('*').in('ride_id', ids).in('status', [...COUNTED])),
    drivenIds.length
      ? unwrap<Array<{ ride_id: string }>>(client.from('ride_requests').select('ride_id').in('ride_id', drivenIds).eq('status', 'pending'))
      : Promise.resolve([] as Array<{ ride_id: string }>),
    unwrap<Array<{ ride_id: string; ratee_id: string; stars: number }>>(
      client.from('ratings').select('ride_id, ratee_id, stars').eq('rater_id', bundle.meId).in('ride_id', ids),
    ),
  ]);
  const profiles = await fetchProfiles(ctx, [...rows.map((ride) => ride.driver_id), ...passengerRows.map((p) => p.passenger_id)]);
  const profile = (id: string) => profiles.get(id) ?? formerMember(id);

  return rows.map((ride): MyRideItem => {
    const isDriver = ride.driver_id === bundle.meId;
    const confirmed = passengerRows.filter((p) => p.ride_id === ride.id);
    const mine = bundle.passengerByRide.get(ride.id);
    const request = isDriver ? undefined : bundle.requestByRide.get(ride.id);
    const ratedHere = ratingRows.filter((r) => r.ride_id === ride.id);
    const rated = new Set(ratedHere.map((r) => r.ratee_id));
    const given = isDriver ? undefined : ratedHere.find((r) => r.ratee_id === ride.driver_id);
    const participants = isDriver
      ? confirmed.map((p) => profile(p.passenger_id))
      : [profile(ride.driver_id), ...confirmed.filter((p) => p.passenger_id !== bundle.meId).map((p) => profile(p.passenger_id))];
    return {
      ride: toListing(ride, profile(ride.driver_id)),
      role: isDriver ? 'driver' : 'passenger',
      participants,
      pendingRequests: isDriver ? pendingRows.filter((r) => r.ride_id === ride.id).length : 0,
      passengerStatus: mine?.status ?? null,
      requestStatus: request?.status ?? null,
      pendingRatings: pendingRatees(ride, confirmed, rated, bundle.meId).length,
      ratingGiven: given?.stars ?? null,
    };
  });
}

interface RouteAggregate {
  origin_name: string;
  destination_name: string;
  via: string[] | null;
  rides_count: number;
  upcoming_rides: number;
  distance_km: number | string;
  typical_minutes: number;
  next_departure_at: string | null;
}

export function createRideService(ctx: SupabaseContext): RideService {
  const { client } = ctx;

  return {
    async search(query) {
      ctx.limiter.assert('search', rateLimits.search);
      const parsed = rideSearchSchema.safeParse(query);
      if (!parsed.success) throw errors.validation('Please check your search.', zodFieldErrors(parsed.error));
      const { me, actor } = await loadMe(ctx);
      const decision = can(actor, 'ride.view');
      if (!decision.allowed) throw errors.forbidden(decision.reason);

      const now = new Date();
      const searchDay = parseLocalDateTime(query.date, '00:00');
      const until = new Date(Math.max(addDays(now, SEARCH_WINDOW_DAYS).getTime(), addDays(searchDay, 3).getTime()));

      const [rows, requested, seated] = await Promise.all([
        unwrap<RideRow[]>(
          client
            .from('rides')
            .select(RIDE_SELECT)
            .eq('status', 'scheduled')
            .neq('driver_id', me.id)
            .gte('departs_at', now.toISOString())
            .lte('departs_at', until.toISOString())
            .order('departs_at', { ascending: true })
            .limit(SEARCH_LIMIT),
        ),
        unwrap<Array<{ ride_id: string }>>(client.from('ride_requests').select('ride_id').eq('passenger_id', me.id).in('status', ['pending', 'accepted'])),
        unwrap<Array<{ ride_id: string }>>(client.from('ride_passengers').select('ride_id').eq('passenger_id', me.id).in('status', ['confirmed', 'boarded'])),
      ]);
      const alreadyOn = new Set([...requested, ...seated].map((row) => row.ride_id));
      const open = rows.filter((row) => !alreadyOn.has(row.id));

      // The view only exposes active members, so drivers who were suspended simply disappear here.
      const profiles = await fetchProfiles(ctx, open.map((row) => row.driver_id));
      const candidates = open.flatMap((row) => {
        const driver = profiles.get(row.driver_id);
        return driver && driver.verificationStatus === 'verified' ? [toListing(row, driver)] : [];
      });

      return matchRides(query, candidates, {
        now,
        passengerGender: me.gender,
        pickupCandidates: PICKUP_LANDMARKS.map(toPlaceRef),
        campus: campusConfig.collegeLocation,
      });
    },

    async getDetail(rideId): Promise<RideDetail> {
      assertUuid(rideId, 'That ride');
      const { me } = await loadMe(ctx);
      const [row] = await unwrap<RideRow[]>(client.from('rides').select(RIDE_SELECT).eq('id', rideId).limit(1));
      if (!row) throw errors.notFound('That ride');

      const isDriver = row.driver_id === me.id;
      const isAdmin = me.role === 'admin' && me.account_status === 'active';

      const [passengerRows, requestRows, ratingRows] = await Promise.all([
        unwrap<PassengerRow[]>(client.from('ride_passengers').select('*').eq('ride_id', rideId)),
        isDriver
          ? unwrap<RequestRow[]>(client.from('ride_requests').select('*').eq('ride_id', rideId).eq('status', 'pending').order('created_at', { ascending: true }))
          : unwrap<RequestRow[]>(client.from('ride_requests').select('*').eq('ride_id', rideId).eq('passenger_id', me.id).order('created_at', { ascending: false }).limit(1)),
        unwrap<Array<{ ratee_id: string }>>(client.from('ratings').select('ratee_id').eq('ride_id', rideId).eq('rater_id', me.id)),
      ]);

      const confirmed = passengerRows.filter((p) => COUNTED.includes(p.status));
      const isPassenger = confirmed.some((p) => p.passenger_id === me.id);
      const participant = isDriver || isPassenger;
      const mine = passengerRows
        .filter((p) => p.passenger_id === me.id)
        .sort((a, b) => b.joined_at.localeCompare(a.joined_at))[0];
      const profiles = await fetchProfiles(ctx, [row.driver_id, ...confirmed.map((p) => p.passenger_id), ...(isDriver ? requestRows.map((r) => r.passenger_id) : [])]);
      const profile = (id: string) => profiles.get(id) ?? formerMember(id);

      const passengers: PassengerView[] = participant || isAdmin ? confirmed.map((p) => ({ ...toPassenger(p), profile: profile(p.passenger_id) })) : [];
      const requests: RequestView[] = isDriver
        ? requestRows.map((r) => ({ ...toRequest(r), passenger: profile(r.passenger_id), ride: toSummary(row) }))
        : [];

      return {
        ride: toListing(row, profile(row.driver_id)),
        isDriver,
        passengers,
        // Non-participants cannot see who else is on board, so show the booked-seat count instead.
        passengerCount: participant || isAdmin ? confirmed.length : row.seats_taken,
        myRequest: isDriver ? null : requestRows[0] ? toRequest(requestRows[0]) : null,
        myPassenger: mine ? toPassenger(mine) : null,
        requests,
        canRate: pendingRatees(row, confirmed, new Set(ratingRows.map((r) => r.ratee_id)), me.id).length > 0,
      };
    },

    async create(input): Promise<Ride[]> {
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
      const validation = validateRideDraft(draft, { now: new Date(), distanceKm: input.distanceKm });
      if (!validation.ok) throw errors.validation('Please fix the highlighted fields.', issuesToFieldErrors(validation.issues));
      if (!(input.durationMin > 0 && input.durationMin <= 300)) throw errors.validation('Route duration looks wrong.');

      const departures = expandRecurrence(parseLocalDateTime(input.date, input.time), input.recurrence);
      const stops = buildStopInputs(
        { ...input.origin, name: sanitizeLine(input.origin.name) },
        input.stops.map((s) => ({ ...s, name: sanitizeLine(s.name) })),
        { ...input.destination, name: sanitizeLine(input.destination.name) },
        input.durationMin,
      );
      const ids = await rpc<string[]>(client, 'create_ride', {
        p_ride: {
          vehicle_type: input.vehicleType,
          vehicle_label: sanitizeLine(input.vehicleLabel, 60),
          seats_total: input.seatsTotal,
          auto_accept: input.autoAccept,
          smoking: input.preferences.smoking,
          music: input.preferences.music,
          gender_policy: input.preferences.genderPolicy,
          notes: input.notes.trim() ? sanitizeText(input.notes, 240) : null,
          distance_km: Math.round(input.distanceKm * 10) / 10,
          duration_min: Math.round(input.durationMin),
          recurrence: input.recurrence,
        },
        p_stops: stops.map((stop) => ({ name: stop.name, lat: stop.lat, lng: stop.lng, eta_offset_min: stop.etaOffsetMin })),
        p_departures: departures.map((departure) => departure.toISOString()),
      });
      const rows = await fetchRideRows(ctx, ids);
      return rows.map(toRide).sort((a, b) => a.departAt.localeCompare(b.departAt));
    },

    async cancel(rideId, options = {}) {
      await rpc(client, 'cancel_ride', {
        p_ride_id: rideId,
        p_scope: options.scope ?? 'single',
        p_reason: options.reason ? sanitizeText(options.reason, 200) : null,
      });
    },

    async advance(rideId, status) {
      await rpc(client, 'advance_ride', { p_ride_id: rideId, p_status: status });
      const [row] = await fetchRideRows(ctx, [rideId]);
      if (!row) throw errors.notFound('That ride');
      return toRide(row);
    },

    async listMine({ tab, page, pageSize }): Promise<Page<MyRideItem>> {
      const bundle = await collectMine(ctx);
      const all = inTab(bundle, tab);
      const slice = all.slice((page - 1) * pageSize, page * pageSize);
      return { items: await buildItems(ctx, bundle, slice), total: all.length, page, pageSize, hasMore: page * pageSize < all.length };
    },

    async nextRide() {
      const bundle = await collectMine(ctx);
      const active = inTab(bundle, 'active')[0];
      const upcoming = inTab(bundle, 'upcoming').find(
        (ride) => ride.driver_id === bundle.meId || bundle.passengerByRide.get(ride.id)?.status === 'confirmed',
      );
      const next = active ?? upcoming;
      if (!next) return null;
      const [item] = await buildItems(ctx, bundle, [next]);
      return item ?? null;
    },

    async popularRoutes(): Promise<PopularRoute[]> {
      // Aggregated and anonymous — callable by signed-out visitors too.
      const rows = await rpc<RouteAggregate[]>(client, 'popular_routes');
      const seen = new Set<string>();
      const routes: PopularRoute[] = rows.map((row) => {
        const key = `${row.origin_name}→${row.destination_name}`;
        seen.add(key);
        const isSeed = campusConfig.defaultRoutes.some((route) => {
          const origin = findKnownPlace(route.originId);
          const destination = findKnownPlace(route.destinationId);
          return origin?.name === row.origin_name && destination?.name === row.destination_name;
        });
        return {
          id: key,
          originName: row.origin_name,
          destinationName: row.destination_name,
          via: row.via ?? [],
          ridesCount: row.rides_count,
          upcomingRides: row.upcoming_rides,
          distanceKm: Number(row.distance_km),
          typicalMinutes: row.typical_minutes,
          nextDepartureAt: row.next_departure_at,
          isSeed,
        };
      });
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
    },
  };
}

/* ---------------------------------------------------------------- requests */

interface IncomingRow extends RequestRow {
  rides: RideRow;
}

export function createRequestService(ctx: SupabaseContext): RequestService {
  const { client } = ctx;
  return {
    async create(input) {
      const meId = await ctx.requireUserId();
      ctx.limiter.assert(`request:${meId}`, rateLimits.request);
      if (!Number.isInteger(input.seats) || input.seats < 1 || input.seats > 4) throw errors.validation('Choose between 1 and 4 seats.');
      if (input.message && input.message.length > 240) throw errors.validation('Keep your message under 240 characters.');

      const result = await rpc<{ request: RequestRow; confirmed: boolean }>(client, 'request_ride', {
        p_ride_id: input.rideId,
        p_seats: input.seats,
        p_pickup: { name: sanitizeLine(input.pickup.name), lat: input.pickup.lat, lng: input.pickup.lng },
        p_pickup_kind: input.pickupKind,
        p_walk_distance_m: Math.max(0, Math.round(input.walkDistanceM)),
        p_detour_min: Math.max(0, Math.round(input.detourMin)),
        p_message: input.message?.trim() ? sanitizeText(input.message, 240) : null,
        p_match_score: input.matchScore === undefined ? null : Math.round(input.matchScore),
      });
      return { request: toRequest(result.request), confirmed: result.confirmed };
    },

    async respond(requestId, decision) {
      const row = await rpc<RequestRow>(client, 'respond_to_request', { p_request_id: requestId, p_decision: decision });
      return toRequest(row);
    },

    async cancel(requestId) {
      await rpc(client, 'cancel_request', { p_request_id: requestId });
    },

    async leave(rideId) {
      await rpc(client, 'leave_ride', { p_ride_id: rideId });
    },

    async listIncoming() {
      const meId = await ctx.requireUserId();
      const rows = await unwrap<IncomingRow[]>(
        client
          .from('ride_requests')
          .select('*, rides!inner(*)')
          .eq('status', 'pending')
          .eq('rides.driver_id', meId)
          .eq('rides.status', 'scheduled')
          .order('created_at', { ascending: false })
          .limit(100),
      );
      const profiles = await fetchProfiles(ctx, rows.map((row) => row.passenger_id));
      return rows.map((row): RequestView => ({
        ...toRequest(row),
        passenger: profiles.get(row.passenger_id) ?? formerMember(row.passenger_id),
        ride: toSummary(row.rides),
      }));
    },
  };
}

/* -------------------------------------------------------------------- live */

export function createLiveService(ctx: SupabaseContext): LiveService {
  const { client } = ctx;
  return {
    async getLocation(rideId) {
      assertUuid(rideId, 'That ride');
      const row = await unwrap<LiveRow | null>(client.from('ride_live_locations').select('*').eq('ride_id', rideId).maybeSingle());
      return row ? toLive(row) : null;
    },

    async publish(rideId, update) {
      await rpc(client, 'publish_live_location', {
        p_ride_id: rideId,
        p_lat: update.lat,
        p_lng: update.lng,
        p_heading: update.heading,
        p_progress_m: Math.round(update.progressM),
        p_remaining_m: Math.round(update.remainingM),
        p_eta_min: Math.round(update.etaMin),
        p_source: update.source,
      });
    },
  };
}
