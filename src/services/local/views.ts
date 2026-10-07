import { errors } from '@/lib/errors';
import type { Actor, PermissionContext } from '@/lib/permissions';
import { deriveRide, toRideSummary } from '@/lib/rides';
import type {
  ID,
  PassengerStatus,
  PassengerView,
  Profile,
  ProfileStats,
  PublicProfile,
  Ride,
  RideListing,
  RidePassenger,
  RideRequest,
  RideSummary,
  RequestView,
} from '@/types/domain';
import type { DbShape, ProfileRecord, RideRecord } from './db';

const COUNTED_PASSENGER: readonly PassengerStatus[] = ['confirmed', 'boarded', 'dropped_off'];

/**
 * Read-side projections over the raw tables: joins, derived fields and privacy filtering.
 * One instance per operation — maps and stats are built lazily and never cached across writes.
 */
export function createViews(d: DbShape) {
  const profileMap = new Map(d.profiles.map((profile) => [profile.id, profile]));
  const rideMap = new Map(d.rides.map((ride) => [ride.id, ride]));
  let statsMap: Map<ID, ProfileStats> | null = null;

  const stats = (userId: ID): ProfileStats => {
    if (!statsMap) {
      const map = new Map<ID, ProfileStats>();
      const bump = (id: ID, key: keyof ProfileStats) => {
        const current = map.get(id) ?? { ridesOffered: 0, ridesJoined: 0, ridesCompleted: 0 };
        current[key] += 1;
        map.set(id, current);
      };
      for (const ride of d.rides) {
        if (ride.status !== 'cancelled') bump(ride.driverId, 'ridesOffered');
        if (ride.status === 'completed') bump(ride.driverId, 'ridesCompleted');
      }
      for (const passenger of d.passengers) {
        if (!COUNTED_PASSENGER.includes(passenger.status)) continue;
        bump(passenger.passengerId, 'ridesJoined');
        if (passenger.status === 'dropped_off' && rideMap.get(passenger.rideId)?.status === 'completed') {
          bump(passenger.passengerId, 'ridesCompleted');
        }
      }
      statsMap = map;
    }
    return statsMap.get(userId) ?? { ridesOffered: 0, ridesJoined: 0, ridesCompleted: 0 };
  };

  const profileRecord = (id: ID): ProfileRecord => {
    const record = profileMap.get(id);
    if (!record) throw errors.notFound('That member');
    return record;
  };

  const publicProfile = (source: ID | ProfileRecord): PublicProfile => {
    const record = typeof source === 'string' ? profileRecord(source) : source;
    const showDepartment = record.preferences.showDepartment;
    return {
      id: record.id,
      fullName: record.fullName,
      role: record.role,
      department: showDepartment ? record.department : null,
      year: showDepartment ? record.year : null,
      avatarUrl: record.avatarUrl,
      bio: record.bio,
      verificationStatus: record.verificationStatus,
      ratingAvg: record.ratingAvg,
      ratingCount: record.ratingCount,
      memberSince: record.memberSince,
      isDemo: record.isDemo,
      ...stats(record.id),
      preferences: {
        preferredTravelTime: record.preferences.preferredTravelTime,
        preferredRideType: record.preferences.preferredRideType,
        smoking: record.preferences.smoking,
        music: record.preferences.music,
      },
    };
  };

  const selfProfile = (record: ProfileRecord): Profile => ({
    id: record.id,
    fullName: record.fullName,
    email: record.email,
    phone: record.phone,
    role: record.role,
    department: record.department,
    year: record.year,
    avatarUrl: record.avatarUrl,
    bio: record.bio,
    gender: record.gender,
    verificationStatus: record.verificationStatus,
    accountStatus: record.accountStatus,
    ratingAvg: record.ratingAvg,
    ratingCount: record.ratingCount,
    memberSince: record.memberSince,
    isDemo: record.isDemo,
    preferences: record.preferences,
    ...stats(record.id),
  });

  const rideRecord = (id: ID): RideRecord => {
    const record = rideMap.get(id);
    if (!record) throw errors.notFound('That ride');
    return record;
  };

  const ride = (record: RideRecord): Ride => deriveRide(record);

  const listing = (record: RideRecord): RideListing => ({
    ...deriveRide(record),
    driver: publicProfile(record.driverId),
  });

  const summary = (record: RideRecord): RideSummary => toRideSummary(deriveRide(record));

  const confirmedPassengers = (rideId: ID): RidePassenger[] =>
    d.passengers.filter((p) => p.rideId === rideId && COUNTED_PASSENGER.includes(p.status));

  const passengerViews = (rideId: ID): PassengerView[] =>
    confirmedPassengers(rideId).map((p) => ({ ...p, profile: publicProfile(p.passengerId) }));

  const requestView = (request: RideRequest): RequestView => ({
    ...request,
    passenger: publicProfile(request.passengerId),
    ride: summary(rideRecord(request.rideId)),
  });

  const actorOf = (record: ProfileRecord): Actor => ({
    id: record.id,
    role: record.role,
    verificationStatus: record.verificationStatus,
    accountStatus: record.accountStatus,
  });

  const rideContext = (record: RideRecord): NonNullable<PermissionContext['ride']> => ({
    driverId: record.driverId,
    status: record.status,
    passengerIds: confirmedPassengers(record.id).map((p) => p.passengerId),
    womenOnly: record.preferences.genderPolicy === 'women_only',
  });

  return {
    data: d,
    profileMap,
    rideMap,
    stats,
    profileRecord,
    publicProfile,
    selfProfile,
    rideRecord,
    ride,
    listing,
    summary,
    confirmedPassengers,
    passengerViews,
    requestView,
    actorOf,
    rideContext,
  };
}

export type Views = ReturnType<typeof createViews>;
