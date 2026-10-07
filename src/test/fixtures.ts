import { campusConfig } from '@/config/campus';
import { PICKUP_LANDMARKS, requireKnownPlace, toPlaceRef } from '@/config/places';
import { buildStopInputs, estimateTrip } from '@/lib/routing';
import { deriveRide } from '@/lib/rides';
import { NO_RECURRENCE } from '@/lib/recurrence';
import { addMinutes, toLocalDateString, toLocalTimeString } from '@/lib/time';
import type { MatchContext, RideSearchQuery } from '@/types/matching';
import type { PlaceRef, PublicProfile, RideListing, RideStop, VehicleType } from '@/types/domain';

export const NOW = new Date('2026-10-05T06:00:00');

export function makeDriver(overrides: Partial<PublicProfile> = {}): PublicProfile {
  return {
    id: 'driver-1',
    fullName: 'Demo Driver',
    role: 'student',
    department: 'Computer Science & Engineering',
    year: 3,
    avatarUrl: null,
    bio: null,
    verificationStatus: 'verified',
    ratingAvg: 4.8,
    ratingCount: 42,
    memberSince: '2026-01-01T00:00:00.000Z',
    isDemo: true,
    ridesOffered: 42,
    ridesJoined: 0,
    ridesCompleted: 42,
    preferences: { preferredTravelTime: 'morning', preferredRideType: 'car', smoking: 'no_smoking', music: 'soft' },
    ...overrides,
  };
}

export function place(id: string): PlaceRef {
  return toPlaceRef(requireKnownPlace(id));
}

interface RideOptions {
  id?: string;
  via?: string[];
  origin?: string;
  destination?: string;
  departAt?: Date;
  seatsTotal?: number;
  seatsTaken?: number;
  vehicleType?: VehicleType;
  driver?: Partial<PublicProfile>;
  preferences?: Partial<RideListing['preferences']>;
  status?: RideListing['status'];
}

/** Nallagandla → Lingampally → Chandanagar → Miyapur → campus, departing 08:10 by default. */
export function makeRide(options: RideOptions = {}): RideListing {
  const origin = place(options.origin ?? 'nallagandla');
  const via = (options.via ?? ['lingampally', 'chandanagar', 'miyapur']).map(place);
  const destination = place(options.destination ?? campusConfig.collegeLocation.id);
  const departAt = options.departAt ?? new Date('2026-10-05T08:10:00');
  const vehicleType = options.vehicleType ?? 'car';
  const points = [origin, ...via, destination];
  const trip = estimateTrip(points, vehicleType, departAt);
  const stops: RideStop[] = buildStopInputs(origin, via, destination, trip.durationMin).map((stop) => ({
    id: `${options.id ?? 'ride-1'}-stop-${stop.position}`,
    name: stop.name,
    lat: stop.lat,
    lng: stop.lng,
    kind: stop.kind,
    position: stop.position,
    etaOffsetMin: stop.etaOffsetMin,
  }));

  const ride = deriveRide({
    id: options.id ?? 'ride-1',
    driverId: options.driver?.id ?? 'driver-1',
    stops,
    departAt: departAt.toISOString(),
    durationMin: trip.durationMin,
    distanceKm: trip.distanceKm,
    seatsTotal: options.seatsTotal ?? 3,
    seatsTaken: options.seatsTaken ?? 1,
    vehicleType,
    vehicleLabel: 'White Hyundai i20',
    preferences: { smoking: 'not_allowed', music: 'soft', genderPolicy: 'anyone', ...options.preferences },
    autoAccept: false,
    recurrence: NO_RECURRENCE,
    seriesId: null,
    notes: null,
    status: options.status ?? 'scheduled',
    cancelReason: null,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    isDemo: true,
  });
  return { ...ride, driver: makeDriver(options.driver) };
}

export function makeQuery(overrides: Partial<RideSearchQuery> = {}): RideSearchQuery {
  return {
    from: place('nallagandla'),
    to: place(campusConfig.collegeLocation.id),
    date: toLocalDateString(NOW),
    time: '08:55',
    timeMode: 'arrive',
    passengers: 1,
    departureWindowMin: 30,
    minSeats: 1,
    minRating: 0,
    preferences: { smoking: 'any', music: 'any', vehicle: 'any', womenOnly: false },
    ...overrides,
  };
}

export function makeContext(overrides: Partial<MatchContext> = {}): MatchContext {
  return {
    now: NOW,
    passengerGender: 'female',
    pickupCandidates: PICKUP_LANDMARKS.map(toPlaceRef),
    campus: campusConfig.collegeLocation,
    ...overrides,
  };
}

export { addMinutes, toLocalTimeString };
