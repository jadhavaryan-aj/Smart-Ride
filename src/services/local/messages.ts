import { rateLimits, rideRules } from '@/config/rules';
import { errors } from '@/lib/errors';
import { can } from '@/lib/permissions';
import { sanitizeText } from '@/lib/sanitize';
import { messageSchema } from '@/lib/validation';
import { uid } from '@/utils/ids';
import type { MessageService } from '@/types/api';
import type { ID, Message, Thread } from '@/types/domain';
import { firstNameOf, pushNotification, routeLabel } from './actions';
import { isBotUser, scheduleAutoReply } from './bots';
import { forbid, type LocalContext } from './context';
import type { DbShape, RideRecord } from './db';
import { createViews, type Views } from './views';

const PAGE_SIZE = 30;

function summarize(d: DbShape, v: Views, ride: RideRecord, threadUserId: ID, meId: ID): Thread {
  const counterpartId = meId === ride.driverId ? threadUserId : ride.driverId;
  const messages = d.messages
    .filter((m) => m.rideId === ride.id && m.threadUserId === threadUserId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const last = messages.at(-1) ?? null;
  return {
    rideId: ride.id,
    threadUserId,
    ride: v.summary(ride),
    counterpart: v.publicProfile(counterpartId),
    lastMessage: last,
    unread: messages.filter((m) => m.senderId !== meId && !m.readBy.includes(meId)).length,
    updatedAt: last?.createdAt ?? ride.updatedAt,
  };
}

function relatedToRide(d: DbShape, rideId: ID, userId: ID): boolean {
  return (
    d.requests.some((r) => r.rideId === rideId && r.passengerId === userId) ||
    d.passengers.some((p) => p.rideId === rideId && p.passengerId === userId) ||
    d.messages.some((m) => m.rideId === rideId && m.threadUserId === userId)
  );
}

export function createMessageService(ctx: LocalContext): MessageService {
  return {
    async listThreads() {
      await ctx.gate();
      return ctx.query(({ d, v, me }) => {
        if (!me) throw errors.unauthenticated();
        const seen = new Set<string>();
        const threads: Thread[] = [];
        for (const message of d.messages) {
          const key = `${message.rideId}:${message.threadUserId}`;
          if (seen.has(key)) continue;
          const ride = d.rides.find((r) => r.id === message.rideId);
          if (!ride || (ride.driverId !== me.id && message.threadUserId !== me.id)) continue;
          seen.add(key);
          threads.push(summarize(d, v, ride, message.threadUserId, me.id));
        }
        return threads.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      });
    },

    async getThread(rideId, threadUserId, params = {}) {
      await ctx.gate();
      return ctx.query(({ d, v, me, actor }) => {
        if (!me) throw errors.unauthenticated();
        const ride = v.rideRecord(rideId);
        const decision = can(actor, 'message.read', { ride: v.rideContext(ride), threadUserId });
        if (!decision.allowed) throw forbid(decision);
        if (!relatedToRide(d, rideId, threadUserId) && me.id !== threadUserId) throw errors.notFound('That conversation');

        const limit = Math.min(params.limit ?? PAGE_SIZE, 100);
        const all = d.messages
          .filter((m) => m.rideId === rideId && m.threadUserId === threadUserId)
          .filter((m) => !params.before || m.createdAt < params.before)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        const page = all.slice(-limit);
        return { thread: summarize(d, v, ride, threadUserId, me.id), messages: page, hasMore: all.length > page.length };
      });
    },

    async send(rideId, threadUserId, body): Promise<Message> {
      await ctx.gate();
      ctx.limiter.assert(`message:${ctx.requireMe()}`, rateLimits.message);
      const parsed = messageSchema.safeParse({ body });
      if (!parsed.success) {
        throw errors.validation(`Write a message of up to ${rideRules.messageMaxLength} characters.`);
      }
      return ctx.mutate(({ d, me, actor, emit, now }) => {
        if (!me) throw errors.unauthenticated();
        const v = createViews(d);
        const ride = v.rideRecord(rideId);
        const decision = can(actor, 'message.send', { ride: v.rideContext(ride), threadUserId });
        if (!decision.allowed) throw forbid(decision);
        if (me.id !== threadUserId && !relatedToRide(d, rideId, threadUserId)) {
          throw errors.forbidden('You can only message people who have requested or joined your ride.');
        }
        const text = sanitizeText(parsed.data.body, rideRules.messageMaxLength);
        if (!text) throw errors.validation('Write a message first.');

        const message: Message = {
          id: uid(),
          rideId,
          threadUserId,
          senderId: me.id,
          body: text,
          createdAt: now.toISOString(),
          readBy: [me.id],
        };
        d.messages.push(message);

        const recipientId = me.id === ride.driverId ? threadUserId : ride.driverId;
        const existing = d.notifications.find(
          (n) =>
            n.userId === recipientId &&
            n.type === 'new_message' &&
            n.readAt === null &&
            n.data.rideId === rideId &&
            n.data.threadUserId === threadUserId,
        );
        const title = `New message from ${firstNameOf(d, me.id)}`;
        if (existing) {
          existing.title = title;
          existing.body = text.slice(0, 120);
          existing.createdAt = now.toISOString();
          emit({ type: 'notifications', userId: recipientId });
        } else {
          pushNotification(d, emit, now, {
            userId: recipientId,
            type: 'new_message',
            title,
            body: `${text.slice(0, 120)}${text.length > 120 ? '…' : ''}`,
            data: { rideId, threadUserId },
          });
        }
        emit({ type: 'thread', rideId, threadUserId });
        emit({ type: 'inbox', userId: recipientId });
        emit({ type: 'inbox', userId: me.id });

        const recipient = v.profileMap.get(recipientId);
        if (recipient && isBotUser(recipient) && ctx.flags.bots) {
          scheduleAutoReply(d, now, { rideId, threadUserId, senderId: recipientId, prompt: text, routeText: routeLabel(ride) });
        }
        return message;
      });
    },

    async markRead(rideId, threadUserId) {
      await ctx.gate();
      ctx.mutate(({ d, me, actor, emit }) => {
        if (!me) throw errors.unauthenticated();
        const v = createViews(d);
        const ride = v.rideRecord(rideId);
        const decision = can(actor, 'message.read', { ride: v.rideContext(ride), threadUserId });
        if (!decision.allowed) throw forbid(decision);
        let changed = false;
        for (const message of d.messages) {
          if (message.rideId === rideId && message.threadUserId === threadUserId && message.senderId !== me.id && !message.readBy.includes(me.id)) {
            message.readBy.push(me.id);
            changed = true;
          }
        }
        const now = ctx.now().toISOString();
        for (const notification of d.notifications) {
          if (
            notification.userId === me.id &&
            notification.type === 'new_message' &&
            notification.readAt === null &&
            notification.data.rideId === rideId &&
            notification.data.threadUserId === threadUserId
          ) {
            notification.readAt = now;
            changed = true;
          }
        }
        if (changed) {
          emit({ type: 'thread', rideId, threadUserId });
          emit({ type: 'inbox', userId: me.id });
          emit({ type: 'notifications', userId: me.id });
        }
      });
    },

    async unreadCount() {
      await ctx.gate();
      return ctx.query(({ d, me }) => {
        if (!me) throw errors.unauthenticated();
        const rides = new Map(d.rides.map((r) => [r.id, r]));
        return d.messages.filter((m) => {
          const ride = rides.get(m.rideId);
          if (!ride || m.senderId === me.id || m.readBy.includes(me.id)) return false;
          return ride.driverId === me.id || m.threadUserId === me.id;
        }).length;
      });
    },
  };
}
