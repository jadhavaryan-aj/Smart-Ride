import { useQuery } from '@tanstack/react-query';
import { campusConfig } from '@/config/campus';
import { PICKUP_LANDMARKS, toPlaceRef } from '@/config/places';
import type { MapProviderName } from '@/config/env';
import { getMapServices } from '@/lib/maps';
import { projectOnPolyline } from '@/lib/geo';
import { NO_RECURRENCE } from '@/lib/recurrence';
import { buildStopInputs } from '@/lib/routing';
import { deriveRide } from '@/lib/rides';
import { addDays, parseLocalDateTime, toLocalDateString } from '@/lib/time';
import type { RideDraft } from '@/lib/validation';
import type { PlaceRef, Profile, PublicProfile, RideListing, VehicleType } from '@/types/domain';

export function defaultDraft(profile: Profile, origin: PlaceRef | null, destination?: PlaceRef | null): RideDraft {
  const vehicleType: VehicleType = profile.preferences.preferredRideType === 'bike' ? 'bike' : 'car';
  return {
    origin,
    destination: destination ?? { ...campusConfig.collegeLocation },
    stops: [],
    date: toLocalDateString(addDays(new Date(), 1)),
    time: '07:45',
    recurrence: { ...NO_RECURRENCE, weeks: 2 },
    vehicleType,
    vehicleLabel: '',
    seatsTotal: vehicleType === 'bike' ? 1 : 3,
    autoAccept: false,
    smoking: 'not_allowed',
    music: profile.preferences.music === 'quiet' ? 'quiet' : 'soft',
    genderPolicy: 'anyone',
    notes: '',
  };
}

export interface RouteEstimate {
  distanceKm: number;
  durationMin: number;
  geometry: Array<{ lat: number; lng: number }>;
  provider: MapProviderName;
}

/** Distance, duration and path for the route being built. Uses the configured maps provider (offline by default). */
export function useRouteEstimate(draft: Pick<RideDraft, 'origin' | 'destination' | 'stops' | 'vehicleType' | 'date' | 'time'>) {
  const { origin, destination, stops, vehicleType, date, time } = draft;
  const points = origin && destination ? [origin, ...stops, destination] : [];
  const key = points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|');
  return useQuery<RouteEstimate>({
    queryKey: ['route-estimate', key, vehicleType, time],
    enabled: points.length >= 2,
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) => getMapServices().routing.route(points, vehicleType, parseLocalDateTime(date, time), signal),
  });
}

/** Landmarks near the straight line origin → destination that are not yet stops — one-tap additions. */
export function suggestStops(origin: PlaceRef, destination: PlaceRef, existing: readonly PlaceRef[]): PlaceRef[] {
  const line = [origin, destination];
  return PICKUP_LANDMARKS.map((landmark) => ({ landmark, projection: projectOnPolyline(landmark, line) }))
    .filter(({ landmark, projection }) => {
      if (projection.distanceM > 900) return false;
      if (projection.alongM < 600 || projection.alongM > projectOnPolyline(destination, line).alongM - 600) return false;
      return ![origin, destination, ...existing].some((place) => place.name === landmark.name);
    })
    .sort((a, b) => a.projection.alongM - b.projection.alongM)
    .slice(0, 5)
    .map(({ landmark }) => toPlaceRef(landmark));
}

/** Order intermediate stops by how far along the route they sit. */
export function orderStops(origin: PlaceRef, destination: PlaceRef, stops: readonly PlaceRef[]): PlaceRef[] {
  const line = [origin, destination];
  return [...stops].sort((a, b) => projectOnPolyline(a, line).alongM - projectOnPolyline(b, line).alongM);
}

/** A passenger-facing preview of the ride being drafted. */
export function previewListing(draft: RideDraft, profile: Profile, estimate: RouteEstimate): RideListing | null {
  if (!draft.origin || !draft.destination) return null;
  const departAt = parseLocalDateTime(draft.date, draft.time);
  const stops = buildStopInputs(draft.origin, draft.stops, draft.destination, estimate.durationMin).map((stop) => ({
    id: `preview-${stop.position}`,
    name: stop.name,
    lat: stop.lat,
    lng: stop.lng,
    kind: stop.kind,
    position: stop.position,
    etaOffsetMin: stop.etaOffsetMin,
  }));
  const ride = deriveRide({
    id: 'preview',
    driverId: profile.id,
    stops,
    departAt: departAt.toISOString(),
    durationMin: estimate.durationMin,
    distanceKm: estimate.distanceKm,
    seatsTotal: draft.seatsTotal,
    seatsTaken: 0,
    vehicleType: draft.vehicleType,
    vehicleLabel: draft.vehicleLabel || (draft.vehicleType === 'bike' ? 'Your bike' : 'Your car'),
    preferences: { smoking: draft.smoking, music: draft.music, genderPolicy: draft.genderPolicy },
    autoAccept: draft.autoAccept,
    recurrence: draft.recurrence,
    seriesId: null,
    notes: draft.notes || null,
    status: 'scheduled',
    cancelReason: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    isDemo: false,
  });
  const driver: PublicProfile = {
    id: profile.id,
    fullName: profile.fullName,
    role: profile.role,
    department: profile.department,
    year: profile.year,
    avatarUrl: profile.avatarUrl,
    bio: profile.bio,
    verificationStatus: profile.verificationStatus,
    ratingAvg: profile.ratingAvg,
    ratingCount: profile.ratingCount,
    memberSince: profile.memberSince,
    isDemo: profile.isDemo,
    ridesOffered: profile.ridesOffered,
    ridesJoined: profile.ridesJoined,
    ridesCompleted: profile.ridesCompleted,
    preferences: {
      preferredTravelTime: profile.preferences.preferredTravelTime,
      preferredRideType: profile.preferences.preferredRideType,
      smoking: profile.preferences.smoking,
      music: profile.preferences.music,
    },
  };
  return { ...ride, driver };
}
