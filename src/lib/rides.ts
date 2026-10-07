import type {
  LatLng,
  MyRideTab,
  Ride,
  RideStatus,
  RideStop,
  RideSummary,
} from '@/types/domain';
import { ACTIVE_RIDE_STATUSES } from '@/types/domain';
import { addMinutes } from './time';
import { polylineLengthM } from './geo';

/** A ride as stored (no derived fields). */
export type RideCore = Omit<Ride, 'origin' | 'destination' | 'seatsAvailable' | 'arriveAt'>;

export function deriveRide(core: RideCore): Ride {
  const stops = [...core.stops].sort((a, b) => a.position - b.position);
  const origin = stops[0]!;
  const destination = stops[stops.length - 1]!;
  return {
    ...core,
    stops,
    origin,
    destination,
    seatsAvailable: Math.max(0, core.seatsTotal - core.seatsTaken),
    arriveAt: addMinutes(core.departAt, core.durationMin).toISOString(),
  };
}

export function rideRoute(ride: { stops: readonly RideStop[] }): LatLng[] {
  return ride.stops.map((stop) => ({ lat: stop.lat, lng: stop.lng }));
}

export function routeTitle(ride: Pick<Ride, 'origin' | 'destination'>): string {
  return `${ride.origin.name} → ${ride.destination.name}`;
}

export function toRideSummary(ride: Ride): RideSummary {
  return {
    id: ride.id,
    driverId: ride.driverId,
    originName: ride.origin.name,
    destinationName: ride.destination.name,
    departAt: ride.departAt,
    status: ride.status,
  };
}

/** ETA (ISO) when the driver is `alongM` metres into the route, assuming constant average speed. */
export function etaAtDistance(ride: Pick<Ride, 'stops' | 'departAt' | 'durationMin'>, alongM: number): Date {
  const total = polylineLengthM(rideRoute(ride)) || 1;
  const fraction = Math.max(0, Math.min(1, alongM / total));
  return addMinutes(ride.departAt, ride.durationMin * fraction);
}

export function isActiveStatus(status: RideStatus): boolean {
  return ACTIVE_RIDE_STATUSES.includes(status);
}

export function isTerminalStatus(status: RideStatus): boolean {
  return status === 'completed' || status === 'cancelled';
}

export function tabForStatus(status: RideStatus): MyRideTab {
  if (status === 'scheduled') return 'upcoming';
  if (status === 'completed') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  return 'active';
}

const TRANSITIONS: Record<RideStatus, readonly RideStatus[]> = {
  scheduled: ['driver_arriving', 'cancelled'],
  driver_arriving: ['boarding', 'cancelled'],
  boarding: ['started', 'cancelled'],
  started: ['in_progress', 'completed'],
  in_progress: ['arriving', 'completed'],
  arriving: ['completed'],
  completed: [],
  cancelled: [],
};

export function allowedTransitions(status: RideStatus): readonly RideStatus[] {
  return TRANSITIONS[status];
}

export function canTransition(from: RideStatus, to: RideStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export const STATUS_LABEL: Record<RideStatus, string> = {
  scheduled: 'Upcoming',
  driver_arriving: 'Driver arriving',
  boarding: 'Boarding',
  started: 'Ride started',
  in_progress: 'In progress',
  arriving: 'Arriving',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

/** Label for the driver's primary action that moves the ride to its next stage. */
export const DRIVER_NEXT_ACTION: Partial<Record<RideStatus, { to: RideStatus; label: string }>> = {
  scheduled: { to: 'driver_arriving', label: 'Start ride' },
  driver_arriving: { to: 'boarding', label: "I've arrived — start boarding" },
  boarding: { to: 'started', label: 'Everyone is in — start trip' },
  started: { to: 'in_progress', label: 'Continue trip' },
  in_progress: { to: 'arriving', label: 'Approaching destination' },
  arriving: { to: 'completed', label: 'Complete ride' },
};
