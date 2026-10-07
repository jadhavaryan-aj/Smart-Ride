import { rateLimits, rideRules } from '@/config/rules';
import { errors } from '@/lib/errors';
import { sanitizeLine, sanitizePhone, sanitizeText } from '@/lib/sanitize';
import { emergencyContactSchema, messageSchema, ratingSchema, reportSchema, savedPlaceSchema, zodFieldErrors } from '@/lib/validation';
import type { MessageService, NotificationService, RatingService, ReportService, SafetyService } from '@/types/api';
import type { PendingRating, Thread } from '@/types/domain';
import {
  assertUuid,
  fetchProfiles,
  fetchRideRows,
  rpc,
  unique,
  unwrap,
  unwrapCount,
  unwrapPage,
  type SupabaseContext,
} from './db';
import { pendingRatees } from './rides';
import {
  formerMember,
  toEmergencyContact,
  toMessage,
  toNotification,
  toRating,
  toReport,
  toSavedPlace,
  toSummary,
  type EmergencyContactRow,
  type MessageRow,
  type NotificationRow,
  type PassengerRow,
  type RatingRow,
  type ReportRow,
  type RideRow,
  type SavedPlaceRow,
} from './rows';

const PAGE_SIZE = 30;

/* ---------------------------------------------------------------- messages */

interface ThreadSummaryRow {
  ride_id: string;
  thread_user_id: string;
  unread: number;
  last_message_at: string;
}

export function createMessageService(ctx: SupabaseContext): MessageService {
  const { client } = ctx;

  return {
    async listThreads() {
      const meId = await ctx.requireUserId();
      const summaries = await rpc<ThreadSummaryRow[]>(client, 'my_thread_summaries');
      if (summaries.length === 0) return [];

      const rideIds = unique(summaries.map((s) => s.ride_id));
      const [rideRows, recent] = await Promise.all([
        fetchRideRows(ctx, rideIds),
        unwrap<MessageRow[]>(client.from('ride_messages').select('*').in('ride_id', rideIds).order('created_at', { ascending: false }).limit(400)),
      ]);
      const rides = new Map(rideRows.map((row) => [row.id, row]));
      const last = new Map<string, MessageRow>();
      for (const message of recent) {
        const key = `${message.ride_id}:${message.thread_user_id}`;
        if (!last.has(key)) last.set(key, message);
      }
      // Very busy accounts can push an old thread out of the recent window; fetch those few individually.
      const stragglers = summaries.filter((s) => !last.has(`${s.ride_id}:${s.thread_user_id}`)).slice(0, 10);
      await Promise.all(
        stragglers.map(async (s) => {
          const [message] = await unwrap<MessageRow[]>(
            client.from('ride_messages').select('*').eq('ride_id', s.ride_id).eq('thread_user_id', s.thread_user_id).order('created_at', { ascending: false }).limit(1),
          );
          if (message) last.set(`${s.ride_id}:${s.thread_user_id}`, message);
        }),
      );

      const counterpartIds = summaries.flatMap((s) => {
        const ride = rides.get(s.ride_id);
        return ride ? [ride.driver_id === meId ? s.thread_user_id : ride.driver_id] : [];
      });
      const profiles = await fetchProfiles(ctx, counterpartIds);

      const threads: Thread[] = [];
      for (const s of summaries) {
        const ride = rides.get(s.ride_id);
        if (!ride) continue;
        const counterpartId = ride.driver_id === meId ? s.thread_user_id : ride.driver_id;
        const message = last.get(`${s.ride_id}:${s.thread_user_id}`);
        threads.push({
          rideId: s.ride_id,
          threadUserId: s.thread_user_id,
          ride: toSummary(ride),
          counterpart: profiles.get(counterpartId) ?? formerMember(counterpartId),
          lastMessage: message ? toMessage(message) : null,
          unread: s.unread,
          updatedAt: message?.created_at ?? s.last_message_at,
        });
      }
      return threads.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async getThread(rideId, threadUserId, params = {}) {
      assertUuid(rideId, 'That conversation');
      assertUuid(threadUserId, 'That conversation');
      const meId = await ctx.requireUserId();
      const [ride] = await fetchRideRows(ctx, [rideId]);
      if (!ride) throw errors.notFound('That conversation');
      if (ride.driver_id !== meId && threadUserId !== meId) throw errors.forbidden('This conversation is private.');

      const limit = Math.min(params.limit ?? PAGE_SIZE, 100);
      let query = client.from('ride_messages').select('*').eq('ride_id', rideId).eq('thread_user_id', threadUserId);
      if (params.before) query = query.lt('created_at', params.before);
      const [rows, unread] = await Promise.all([
        unwrap<MessageRow[]>(query.order('created_at', { ascending: false }).limit(limit + 1)),
        unwrapCount(
          client
            .from('ride_messages')
            .select('id', { count: 'exact', head: true })
            .eq('ride_id', rideId)
            .eq('thread_user_id', threadUserId)
            .neq('sender_id', meId)
            .not('read_by', 'cs', `{${meId}}`),
        ),
      ]);
      const hasMore = rows.length > limit;
      const page = rows.slice(0, limit).reverse();
      const counterpartId = ride.driver_id === meId ? threadUserId : ride.driver_id;
      const profiles = await fetchProfiles(ctx, [counterpartId]);
      const lastMessage = page.at(-1);
      return {
        thread: {
          rideId,
          threadUserId,
          ride: toSummary(ride),
          counterpart: profiles.get(counterpartId) ?? formerMember(counterpartId),
          lastMessage: lastMessage ? toMessage(lastMessage) : null,
          unread,
          updatedAt: lastMessage?.created_at ?? ride.updated_at,
        },
        messages: page.map(toMessage),
        hasMore,
      };
    },

    async send(rideId, threadUserId, body) {
      const meId = await ctx.requireUserId();
      ctx.limiter.assert(`message:${meId}`, rateLimits.message);
      const parsed = messageSchema.safeParse({ body });
      if (!parsed.success) throw errors.validation(`Write a message of up to ${rideRules.messageMaxLength} characters.`);
      const row = await rpc<MessageRow>(client, 'send_message', {
        p_ride_id: rideId,
        p_thread_user_id: threadUserId,
        p_body: sanitizeText(parsed.data.body, rideRules.messageMaxLength),
      });
      return toMessage(row);
    },

    async markRead(rideId, threadUserId) {
      await rpc(client, 'mark_thread_read', { p_ride_id: rideId, p_thread_user_id: threadUserId });
    },

    async unreadCount() {
      return rpc<number>(client, 'unread_message_count');
    },
  };
}

/* ----------------------------------------------------------- notifications */

export function createNotificationService(ctx: SupabaseContext): NotificationService {
  const { client } = ctx;
  return {
    async list({ page, pageSize, unreadOnly }) {
      const meId = await ctx.requireUserId();
      const from = (page - 1) * pageSize;
      let query = client.from('notifications').select('*', { count: 'exact' }).eq('user_id', meId);
      if (unreadOnly) query = query.is('read_at', null);
      const { rows, count } = await unwrapPage<NotificationRow>(query.order('created_at', { ascending: false }).range(from, from + pageSize - 1));
      return { items: rows.map(toNotification), total: count, page, pageSize, hasMore: page * pageSize < count };
    },

    async unreadCount() {
      const meId = await ctx.requireUserId();
      return unwrapCount(client.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', meId).is('read_at', null));
    },

    async markRead(id) {
      assertUuid(id, 'That notification');
      await unwrap(client.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null));
    },

    async markAllRead() {
      const meId = await ctx.requireUserId();
      await unwrap(client.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', meId).is('read_at', null));
    },
  };
}

/* ----------------------------------------------------------------- ratings */

const PENDING_WINDOW_MS = 30 * 86_400_000;

interface PassengerRideRow {
  rides: RideRow;
}

export function createRatingService(ctx: SupabaseContext): RatingService {
  const { client } = ctx;
  return {
    async submit(input) {
      const parsed = ratingSchema.safeParse(input);
      if (!parsed.success) throw errors.validation('Please check your rating.', zodFieldErrors(parsed.error));
      const row = await rpc<RatingRow>(client, 'submit_rating', {
        p_ride_id: input.rideId,
        p_ratee_id: input.rateeId,
        p_stars: parsed.data.stars,
        p_punctuality: parsed.data.punctuality ?? null,
        p_communication: parsed.data.communication ?? null,
        p_driving: parsed.data.driving ?? null,
        p_respect: parsed.data.respect ?? null,
        p_review: parsed.data.review?.trim() ? sanitizeText(parsed.data.review, 280) : null,
      });
      return toRating(row);
    },

    async pending(): Promise<PendingRating[]> {
      const meId = await ctx.requireUserId();
      const cutoff = new Date(Date.now() - PENDING_WINDOW_MS).toISOString();

      const [driven, ridden] = await Promise.all([
        unwrap<RideRow[]>(client.from('rides').select('*').eq('driver_id', meId).eq('status', 'completed').gt('departs_at', cutoff).order('departs_at', { ascending: false }).limit(50)),
        unwrap<PassengerRideRow[]>(
          client
            .from('ride_passengers')
            .select('rides!inner(*)')
            .eq('passenger_id', meId)
            .eq('status', 'dropped_off')
            .eq('rides.status', 'completed')
            .gt('rides.departs_at', cutoff)
            .limit(50),
        ),
      ]);
      const rides = [...driven, ...ridden.map((row) => row.rides)].sort((a, b) => b.departs_at.localeCompare(a.departs_at));
      if (rides.length === 0) return [];
      const rideIds = rides.map((ride) => ride.id);

      const [passengerRows, ratingRows] = await Promise.all([
        unwrap<PassengerRow[]>(client.from('ride_passengers').select('*').in('ride_id', rideIds).eq('status', 'dropped_off')),
        unwrap<Array<{ ride_id: string; ratee_id: string }>>(client.from('ratings').select('ride_id, ratee_id').eq('rater_id', meId).in('ride_id', rideIds)),
      ]);

      const todo: Array<{ ride: RideRow; rateeId: string }> = [];
      for (const ride of rides) {
        const rated = new Set(ratingRows.filter((r) => r.ride_id === ride.id).map((r) => r.ratee_id));
        const onboard = passengerRows.filter((p) => p.ride_id === ride.id);
        for (const rateeId of pendingRatees(ride, onboard, rated, meId)) todo.push({ ride, rateeId });
      }
      const profiles = await fetchProfiles(ctx, todo.map((item) => item.rateeId));
      return todo.slice(0, 20).map(({ ride, rateeId }) => ({
        ride: toSummary(ride),
        ratee: profiles.get(rateeId) ?? formerMember(rateeId),
        rateeRole: rateeId === ride.driver_id ? 'driver' : 'passenger',
      }));
    },
  };
}

/* ----------------------------------------------------------------- reports */

export function createReportService(ctx: SupabaseContext): ReportService {
  const { client } = ctx;
  return {
    async create(input) {
      const meId = await ctx.requireUserId();
      ctx.limiter.assert(`report:${meId}`, rateLimits.report);
      const parsed = reportSchema.safeParse({ category: input.category, details: input.details });
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      if (!input.rideId && !input.targetUserId) throw errors.validation('Tell us which ride or person you are reporting.');
      if (input.targetUserId === meId) throw errors.validation('You cannot report yourself.');

      const row = await unwrap<ReportRow>(
        client
          .from('reports')
          .insert({
            reporter_id: meId,
            target_user_id: input.targetUserId ?? null,
            ride_id: input.rideId ?? null,
            category: parsed.data.category,
            details: sanitizeText(parsed.data.details, 1000),
          })
          .select('*')
          .single(),
      );
      return toReport(row);
    },
  };
}

/* ------------------------------------------------------------------ safety */

export function createSafetyService(ctx: SupabaseContext): SafetyService {
  const { client } = ctx;

  return {
    async listEmergencyContacts() {
      const meId = await ctx.requireUserId();
      const rows = await unwrap<EmergencyContactRow[]>(
        client.from('emergency_contacts').select('*').eq('user_id', meId).order('is_primary', { ascending: false }).order('created_at', { ascending: true }),
      );
      return rows.map(toEmergencyContact);
    },

    async saveEmergencyContact(input) {
      const meId = await ctx.requireUserId();
      const parsed = emergencyContactSchema.safeParse(input);
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      const values = {
        name: sanitizeLine(parsed.data.name, 60),
        phone: sanitizePhone(parsed.data.phone),
        relationship: sanitizeLine(parsed.data.relationship, 30),
      };
      if (input.id) {
        assertUuid(input.id, 'That contact');
        const [row] = await unwrap<EmergencyContactRow[]>(client.from('emergency_contacts').update(values).eq('id', input.id).eq('user_id', meId).select('*'));
        if (!row) throw errors.notFound('That contact');
        return toEmergencyContact(row);
      }
      // The database enforces the 3-contact limit and marks the first one as primary.
      const row = await unwrap<EmergencyContactRow>(client.from('emergency_contacts').insert({ user_id: meId, ...values }).select('*').single());
      return toEmergencyContact(row);
    },

    async deleteEmergencyContact(id) {
      assertUuid(id, 'That contact');
      const meId = await ctx.requireUserId();
      const removed = await unwrap<Array<{ id: string }>>(client.from('emergency_contacts').delete().eq('id', id).eq('user_id', meId).select('id'));
      if (removed.length === 0) throw errors.notFound('That contact');
      const remaining = await unwrap<EmergencyContactRow[]>(client.from('emergency_contacts').select('*').eq('user_id', meId).order('created_at', { ascending: true }));
      const first = remaining[0];
      if (first && !remaining.some((contact) => contact.is_primary)) {
        await unwrap(client.from('emergency_contacts').update({ is_primary: true }).eq('id', first.id).eq('user_id', meId));
      }
    },

    async listSavedPlaces() {
      const meId = await ctx.requireUserId();
      const rows = await unwrap<SavedPlaceRow[]>(client.from('saved_places').select('*').eq('user_id', meId).order('created_at', { ascending: true }));
      return rows.map(toSavedPlace);
    },

    async saveSavedPlace(input) {
      const meId = await ctx.requireUserId();
      const parsed = savedPlaceSchema.safeParse(input);
      if (!parsed.success) throw errors.validation('Please check the highlighted fields.', zodFieldErrors(parsed.error));
      const values = {
        label: sanitizeLine(parsed.data.label, 30),
        name: sanitizeLine(parsed.data.place.name),
        lat: parsed.data.place.lat,
        lng: parsed.data.place.lng,
      };
      if (input.id) {
        assertUuid(input.id, 'That place');
        const [row] = await unwrap<SavedPlaceRow[]>(client.from('saved_places').update(values).eq('id', input.id).eq('user_id', meId).select('*'));
        if (!row) throw errors.notFound('That place');
        return toSavedPlace(row);
      }
      const row = await unwrap<SavedPlaceRow>(client.from('saved_places').insert({ user_id: meId, ...values }).select('*').single());
      return toSavedPlace(row);
    },

    async deleteSavedPlace(id) {
      assertUuid(id, 'That place');
      const meId = await ctx.requireUserId();
      const removed = await unwrap<Array<{ id: string }>>(client.from('saved_places').delete().eq('id', id).eq('user_id', meId).select('id'));
      if (removed.length === 0) throw errors.notFound('That place');
    },
  };
}
