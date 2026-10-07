import type {
  AccountStatus,
  Gender,
  ID,
  RequestStatus,
  RideStatus,
  Role,
  VerificationStatus,
} from '@/types/domain';
import { ACTIVE_RIDE_STATUSES } from '@/types/domain';

/**
 * Single source of truth for authorisation rules.
 *
 * - The UI uses `can()` to show/hide actions.
 * - The demo backend calls `assertCan()` inside every service method, standing in for
 *   server-side enforcement.
 * - The Supabase adapter relies on the *same rules* expressed as Row Level Security
 *   policies and SECURITY DEFINER functions (supabase/migrations) — the database, not the
 *   browser, is the authority. tests/db/rls.test.ts exercises those policies.
 */

export interface Actor {
  id: ID;
  role: Role;
  verificationStatus: VerificationStatus;
  accountStatus: AccountStatus;
}

export type Permission =
  | 'ride.view'
  | 'ride.create'
  | 'ride.modify'
  | 'ride.cancel'
  | 'ride.advance'
  | 'request.create'
  | 'request.respond'
  | 'request.cancel'
  | 'message.read'
  | 'message.send'
  | 'rating.create'
  | 'report.create'
  | 'profile.viewPrivate'
  | 'profile.edit'
  | 'live.publish'
  | 'live.view'
  | 'admin.access'
  | 'admin.users.manage'
  | 'admin.reports.manage';

export interface PermissionContext {
  ride?: {
    driverId: ID;
    status: RideStatus;
    /** Confirmed passengers. */
    passengerIds: readonly ID[];
    womenOnly?: boolean;
  };
  request?: { passengerId: ID; status: RequestStatus };
  /** Owner of the resource being accessed (profile, emergency contact, …). */
  ownerId?: ID;
  /** Passenger half of a driver↔passenger chat thread. */
  threadUserId?: ID;
  /** For ratings: who is rating whom. */
  rating?: { raterId: ID; rateeId: ID };
  actorGender?: Gender;
}

export interface Decision {
  allowed: boolean;
  reason?: string;
}

const allow: Decision = { allowed: true };
const deny = (reason: string): Decision => ({ allowed: false, reason });

export function isAdmin(actor: Actor | null): boolean {
  return actor !== null && actor.role === 'admin' && actor.accountStatus === 'active';
}

export function isVerified(actor: Actor | null): boolean {
  return actor !== null && actor.verificationStatus === 'verified' && actor.accountStatus === 'active';
}

function participates(actor: Actor, ride: NonNullable<PermissionContext['ride']>): boolean {
  return ride.driverId === actor.id || ride.passengerIds.includes(actor.id);
}

export function can(actor: Actor | null, permission: Permission, context: PermissionContext = {}): Decision {
  if (actor === null) return deny('Please sign in to continue.');
  if (actor.accountStatus === 'suspended') return deny('Your account is suspended. Contact campus support.');

  const { ride, request } = context;

  switch (permission) {
    case 'admin.access':
    case 'admin.users.manage':
    case 'admin.reports.manage':
      return actor.role === 'admin' ? allow : deny('This area is for administrators only.');

    case 'profile.edit':
      return context.ownerId === undefined || context.ownerId === actor.id ? allow : deny('You can only edit your own profile.');

    case 'profile.viewPrivate':
      return context.ownerId === actor.id || actor.role === 'admin' ? allow : deny('That information is private.');

    case 'report.create':
      return allow;

    case 'ride.view':
      if (isVerified(actor) || actor.role === 'admin') return allow;
      if (ride && participates(actor, ride)) return allow;
      return deny('Verify your campus account to browse rides.');

    case 'ride.create':
      return isVerified(actor) ? allow : deny('Verify your campus account to offer rides.');

    case 'ride.modify':
    case 'ride.cancel':
      if (!ride) return deny('Ride not found.');
      if (ride.driverId !== actor.id) return deny('Only the driver can change this ride.');
      if (ride.status === 'completed' || ride.status === 'cancelled') return deny('This ride is already finished.');
      if (permission === 'ride.modify' && ride.status !== 'scheduled') return deny('Only upcoming rides can be edited.');
      if (permission === 'ride.cancel' && ride.status !== 'scheduled' && !['driver_arriving', 'boarding'].includes(ride.status)) {
        return deny('A ride in progress cannot be cancelled. Complete it or contact support.');
      }
      return allow;

    case 'ride.advance':
      if (!ride) return deny('Ride not found.');
      if (ride.driverId !== actor.id) return deny('Only the driver can update the ride status.');
      if (ride.status === 'completed' || ride.status === 'cancelled') return deny('This ride is already finished.');
      return allow;

    case 'request.create':
      if (!isVerified(actor)) return deny('Verify your campus account to join rides.');
      if (!ride) return deny('Ride not found.');
      if (ride.driverId === actor.id) return deny('You cannot join your own ride.');
      if (ride.status !== 'scheduled') return deny('This ride is no longer accepting passengers.');
      if (ride.womenOnly && context.actorGender !== 'female') {
        return deny('This ride is set to women passengers only.');
      }
      return allow;

    case 'request.respond':
      if (!ride) return deny('Ride not found.');
      if (ride.driverId !== actor.id) return deny('Only the driver can respond to requests.');
      if (request && request.status !== 'pending') return deny('This request has already been handled.');
      return allow;

    case 'request.cancel':
      if (!request) return deny('Request not found.');
      if (request.passengerId !== actor.id) return deny('You can only cancel your own request.');
      return allow;

    case 'message.read':
    case 'message.send': {
      if (!ride) return deny('Ride not found.');
      const isDriver = ride.driverId === actor.id;
      const isThreadPassenger = context.threadUserId === actor.id;
      if (!isDriver && !isThreadPassenger) return deny('This conversation is private.');
      if (permission === 'message.send' && context.threadUserId === ride.driverId) {
        return deny('Drivers cannot message themselves.');
      }
      if (permission === 'message.send' && !isVerified(actor)) return deny('Verify your campus account to chat.');
      return allow;
    }

    case 'rating.create': {
      if (!ride || !context.rating) return deny('Ride not found.');
      const { raterId, rateeId } = context.rating;
      if (raterId !== actor.id) return deny('You can only submit your own ratings.');
      if (ride.status !== 'completed') return deny('You can rate a ride once it is completed.');
      if (raterId === rateeId) return deny('You cannot rate yourself.');
      const members = new Set([ride.driverId, ...ride.passengerIds]);
      if (!members.has(raterId) || !members.has(rateeId)) return deny('Only people on this ride can rate each other.');
      if (raterId !== ride.driverId && rateeId !== ride.driverId) {
        return deny('Passengers rate the driver; drivers rate passengers.');
      }
      return allow;
    }

    case 'live.publish':
      if (!ride) return deny('Ride not found.');
      if (ride.driverId !== actor.id) return deny('Only the driver can share live location.');
      return ACTIVE_RIDE_STATUSES.includes(ride.status) || ride.status === 'scheduled'
        ? allow
        : deny('Live location is only shared during an active ride.');

    case 'live.view':
      if (!ride) return deny('Ride not found.');
      return participates(actor, ride) || actor.role === 'admin' ? allow : deny('Only people on this ride can see its live location.');

    default: {
      const exhaustive: never = permission;
      return deny(`Unknown permission: ${String(exhaustive)}`);
    }
  }
}

export function assertCan(
  actor: Actor | null,
  permission: Permission,
  context: PermissionContext,
  makeError: (decision: Decision) => Error,
): void {
  const decision = can(actor, permission, context);
  if (!decision.allowed) throw makeError(decision);
}
