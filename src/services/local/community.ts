import { rateLimits } from '@/config/rules';
import { errors } from '@/lib/errors';
import { can } from '@/lib/permissions';
import { sanitizeLine, sanitizePhone, sanitizeText } from '@/lib/sanitize';
import { emergencyContactSchema, ratingSchema, reportSchema, savedPlaceSchema, zodFieldErrors } from '@/lib/validation';
import { uid } from '@/utils/ids';
import type {
  LiveService,
  NotificationService,
  RatingService,
  ReportService,
  SafetyService,
} from '@/types/api';
import type { PendingRating, Rating } from '@/types/domain';
import { haversineMeters } from '@/lib/geo';
import { pushNotification, recomputeRating, firstNameOf, routeLabel } from './actions';
import { forbid, type LocalContext } from './context';
import { pendingRatees } from './queries';
import { createViews } from './views';

/* ----------------------------------------------------------- notifications */

export function createNotificationService(ctx: LocalContext): NotificationService {
  return {
    async list({ page, pageSize, unreadOnly }) {
      await ctx.gate();
      return ctx.query(({ d, me }) => {
        if (!me) throw errors.unauthenticated();
        const all = d.notifications
          .filter((n) => n.userId === me.id && (!unreadOnly || n.readAt === null))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return {
          items: all.slice((page - 1) * pageSize, page * pageSize),
          total: all.length,
          page,
          pageSize,
          hasMore: page * pageSize < all.length,
        };
      });
    },

    async unreadCount() {
      await ctx.gate();
      return ctx.query(({ d, me }) => {
        if (!me) throw errors.unauthenticated();
        return d.notifications.filter((n) => n.userId === me.id && n.readAt === null).length;
      });
    },

    async markRead(id) {
      await ctx.gate();
      ctx.mutate(({ d, me, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const notification = d.notifications.find((n) => n.id === id && n.userId === me.id);
        if (!notification) throw errors.notFound('That notification');
        if (notification.readAt === null) {
          notification.readAt = now.toISOString();
          emit({ type: 'notifications', userId: me.id });
        }
      });
    },

    async markAllRead() {
      await ctx.gate();
      ctx.mutate(({ d, me, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        let changed = false;
        for (const notification of d.notifications) {
          if (notification.userId === me.id && notification.readAt === null) {
            notification.readAt = now.toISOString();
            changed = true;
          }
        }
        if (changed) emit({ type: 'notifications', userId: me.id });
      });
    },
  };
}

/* ----------------------------------------------------------------- ratings */

export function createRatingService(ctx: LocalContext): RatingService {
  return {
    async submit(input): Promise<Rating> {
      await ctx.gate();
      const parsed = ratingSchema.safeParse(input);
      if (!parsed.success) throw errors.validation('Please check your rating.', zodFieldErrors(parsed.error));
      return ctx.mutate(({ d, me, actor, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const v = createViews(d);
        const ride = d.rides.find((r) => r.id === input.rideId);
        if (!ride) throw errors.notFound('That ride');
        const decision = can(actor, 'rating.create', {
          ride: v.rideContext(ride),
          rating: { raterId: me.id, rateeId: input.rateeId },
        });
        if (!decision.allowed) throw forbid(decision);
        // Participants only — a dropped-off passenger or the driver. (Cancelled passengers never rode.)
        const rode = ride.driverId === me.id || d.passengers.some((p) => p.rideId === ride.id && p.passengerId === me.id && p.status === 'dropped_off');
        if (!rode) throw errors.forbidden('Only people who completed this ride can rate it.');
        const duplicate = d.ratings.some((r) => r.rideId === ride.id && r.raterId === me.id && r.rateeId === input.rateeId);
        if (duplicate) throw errors.conflict('You have already rated this ride.');

        const rateeIsDriver = input.rateeId === ride.driverId;
        const rating: Rating = {
          id: uid(),
          rideId: ride.id,
          raterId: me.id,
          rateeId: input.rateeId,
          stars: parsed.data.stars,
          punctuality: parsed.data.punctuality ?? null,
          communication: parsed.data.communication ?? null,
          driving: rateeIsDriver ? (parsed.data.driving ?? null) : null,
          respect: parsed.data.respect ?? null,
          review: parsed.data.review?.trim() ? sanitizeText(parsed.data.review, 280) : null,
          createdAt: now.toISOString(),
        };
        d.ratings.push(rating);
        recomputeRating(d, input.rateeId);
        emit({ type: 'ride', rideId: ride.id });
        return rating;
      });
    },

    async pending(): Promise<PendingRating[]> {
      await ctx.gate();
      return ctx.query(({ d, v, me }) => {
        if (!me) throw errors.unauthenticated();
        const cutoff = ctx.now().getTime() - 30 * 86_400_000;
        const result: PendingRating[] = [];
        const completed = d.rides
          .filter((r) => r.status === 'completed' && new Date(r.departAt).getTime() > cutoff)
          .sort((a, b) => b.departAt.localeCompare(a.departAt));
        for (const ride of completed) {
          for (const rateeId of pendingRatees(d, ride, me.id)) {
            result.push({
              ride: v.summary(ride),
              ratee: v.publicProfile(rateeId),
              rateeRole: rateeId === ride.driverId ? 'driver' : 'passenger',
            });
          }
        }
        return result.slice(0, 20);
      });
    },
  };
}

/* ----------------------------------------------------------------- reports */

export function createReportService(ctx: LocalContext): ReportService {
  return {
    async create(input) {
      await ctx.gate();
      ctx.limiter.assert(`report:${ctx.requireMe()}`, rateLimits.report);
      const parsed = reportSchema.safeParse({ category: input.category, details: input.details });
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      if (!input.rideId && !input.targetUserId) throw errors.validation('Tell us which ride or person you are reporting.');

      return ctx.mutate(({ d, me, actor, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const decision = can(actor, 'report.create');
        if (!decision.allowed) throw forbid(decision);
        if (input.targetUserId === me.id) throw errors.validation('You cannot report yourself.');
        if (input.rideId && !d.rides.some((r) => r.id === input.rideId)) throw errors.notFound('That ride');
        if (input.targetUserId && !d.profiles.some((p) => p.id === input.targetUserId)) throw errors.notFound('That member');

        const created = now.toISOString();
        const report = {
          id: uid(),
          reporterId: me.id,
          targetUserId: input.targetUserId ?? null,
          rideId: input.rideId ?? null,
          category: parsed.data.category,
          details: sanitizeText(parsed.data.details, 1000),
          status: 'open' as const,
          resolutionNote: null,
          resolvedBy: null,
          resolvedAt: null,
          createdAt: created,
          updatedAt: created,
        };
        d.reports.push(report);
        for (const admin of d.profiles.filter((p) => p.role === 'admin' && p.accountStatus === 'active')) {
          pushNotification(d, emit, now, {
            userId: admin.id,
            type: 'report_update',
            title: 'New safety report',
            body: `${firstNameOf(d, me.id)} filed a ${parsed.data.category.replace(/_/g, ' ')} report.`,
            data: { reportId: report.id, rideId: report.rideId ?? undefined },
          });
        }
        return report;
      });
    },
  };
}

/* ------------------------------------------------------------------ safety */

const MAX_CONTACTS = 3;
const MAX_PLACES = 10;

export function createSafetyService(ctx: LocalContext): SafetyService {
  return {
    async listEmergencyContacts() {
      await ctx.gate();
      return ctx.query(({ d, me }) => {
        if (!me) throw errors.unauthenticated();
        return d.emergencyContacts.filter((c) => c.userId === me.id).sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
      });
    },

    async saveEmergencyContact(input) {
      await ctx.gate();
      const parsed = emergencyContactSchema.safeParse(input);
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      return ctx.mutate(({ d, me, now }) => {
        if (!me) throw errors.unauthenticated();
        const mine = d.emergencyContacts.filter((c) => c.userId === me.id);
        const values = {
          name: sanitizeLine(parsed.data.name, 60),
          phone: sanitizePhone(parsed.data.phone),
          relationship: sanitizeLine(parsed.data.relationship, 30),
        };
        if (input.id) {
          const existing = mine.find((c) => c.id === input.id);
          if (!existing) throw errors.notFound('That contact');
          Object.assign(existing, values);
          return existing;
        }
        if (mine.length >= MAX_CONTACTS) throw errors.validation(`You can save up to ${MAX_CONTACTS} emergency contacts.`);
        const contact = { id: uid(), userId: me.id, ...values, isPrimary: mine.length === 0, createdAt: now.toISOString() };
        d.emergencyContacts.push(contact);
        return contact;
      });
    },

    async deleteEmergencyContact(id) {
      await ctx.gate();
      ctx.mutate(({ d, me }) => {
        if (!me) throw errors.unauthenticated();
        const index = d.emergencyContacts.findIndex((c) => c.id === id && c.userId === me.id);
        if (index < 0) throw errors.notFound('That contact');
        d.emergencyContacts.splice(index, 1);
        const remaining = d.emergencyContacts.filter((c) => c.userId === me.id);
        if (remaining.length > 0 && !remaining.some((c) => c.isPrimary)) remaining[0]!.isPrimary = true;
      });
    },

    async listSavedPlaces() {
      await ctx.gate();
      return ctx.query(({ d, me }) => {
        if (!me) throw errors.unauthenticated();
        return d.savedPlaces.filter((p) => p.userId === me.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
    },

    async saveSavedPlace(input) {
      await ctx.gate();
      const parsed = savedPlaceSchema.safeParse(input);
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      return ctx.mutate(({ d, me, now }) => {
        if (!me) throw errors.unauthenticated();
        const mine = d.savedPlaces.filter((p) => p.userId === me.id);
        const place = { name: sanitizeLine(parsed.data.place.name), lat: parsed.data.place.lat, lng: parsed.data.place.lng };
        const label = sanitizeLine(parsed.data.label, 30);
        if (input.id) {
          const existing = mine.find((p) => p.id === input.id);
          if (!existing) throw errors.notFound('That place');
          existing.label = label;
          existing.place = place;
          return existing;
        }
        if (mine.length >= MAX_PLACES) throw errors.validation(`You can save up to ${MAX_PLACES} places.`);
        const saved = { id: uid(), userId: me.id, label, place, createdAt: now.toISOString() };
        d.savedPlaces.push(saved);
        return saved;
      });
    },

    async deleteSavedPlace(id) {
      await ctx.gate();
      ctx.mutate(({ d, me }) => {
        if (!me) throw errors.unauthenticated();
        const index = d.savedPlaces.findIndex((p) => p.id === id && p.userId === me.id);
        if (index < 0) throw errors.notFound('That place');
        d.savedPlaces.splice(index, 1);
      });
    },
  };
}

/* -------------------------------------------------------------------- live */

/** Within this distance of a passenger's pickup the driver counts as "almost there". */
const APPROACH_NOTIFY_M = 1500;
export const ALMOST_THERE_TITLE = 'Driver is almost there';

export function createLiveService(ctx: LocalContext): LiveService {
  return {
    async getLocation(rideId) {
      await ctx.gate();
      return ctx.query(({ d, v, me, actor }) => {
        if (!me) throw errors.unauthenticated();
        const ride = v.rideRecord(rideId);
        const decision = can(actor, 'live.view', { ride: v.rideContext(ride) });
        if (!decision.allowed) throw forbid(decision);
        return d.live.find((l) => l.rideId === rideId) ?? null;
      });
    },

    async publish(rideId, update) {
      await ctx.gate();
      ctx.mutate(({ d, me, actor, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const v = createViews(d);
        const ride = v.rideRecord(rideId);
        const decision = can(actor, 'live.publish', { ride: v.rideContext(ride) });
        if (!decision.allowed) throw forbid(decision);
        publishLocation(d, emit, now, rideId, update);
      });
    },
  };
}

/** Shared by the driver's GPS/simulation publish call and the demo bots. */
export function publishLocation(
  d: import('./db').DbShape,
  emit: import('./context').Emit,
  now: Date,
  rideId: string,
  update: import('@/types/api').LiveUpdate,
): void {
  const location = { rideId, ...update, updatedAt: now.toISOString() };
  const index = d.live.findIndex((l) => l.rideId === rideId);
  if (index >= 0) d.live[index] = location;
  else d.live.push(location);

  const ride = d.rides.find((r) => r.id === rideId);
  if (ride) {
    for (const passenger of d.passengers) {
      if (passenger.rideId !== rideId || passenger.status !== 'confirmed') continue;
      if (haversineMeters(update, passenger.pickup) > APPROACH_NOTIFY_M) continue;
      const already = d.notifications.some(
        (n) => n.userId === passenger.passengerId && n.data.rideId === rideId && n.title === ALMOST_THERE_TITLE,
      );
      if (already) continue;
      pushNotification(d, emit, now, {
        userId: passenger.passengerId,
        type: 'driver_approaching',
        title: ALMOST_THERE_TITLE,
        body: `${firstNameOf(d, ride.driverId)} is near ${passenger.pickup.name} on ${routeLabel(ride)}.`,
        data: { rideId },
      });
    }
  }
  emit({ type: 'live', rideId }, { location });
}
