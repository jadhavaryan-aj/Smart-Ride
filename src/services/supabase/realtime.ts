import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { RealtimeEvent, RealtimeService, RealtimeTopic } from '@/types/api';
import type { LiveLocation } from '@/types/domain';
import { toLive, type LiveRow, type MessageRow } from './rows';

/**
 * Supabase Realtime behind the app's topic abstraction. `postgres_changes` events are filtered by the
 * same Row Level Security policies as ordinary queries, so a member only ever hears about rows they
 * could read anyway; the topics below just decide which tables are worth waking the UI for.
 */
export function createRealtimeService(client: SupabaseClient): RealtimeService {
  let counter = 0;

  return {
    subscribe(topic, handler) {
      counter += 1;
      const channel = client.channel(`smartride:${topic.type}:${counter}`);
      const emit = (type: RealtimeTopic['type'], location?: LiveLocation) => {
        const event: RealtimeEvent = location ? { type, location } : { type };
        handler(event);
      };
      const watch = (table: string, filter: string | undefined, onChange: (payload: { new: Record<string, unknown>; old: Record<string, unknown>; eventType: string }) => void) => {
        channel.on(
          'postgres_changes',
          { event: '*', schema: 'public', table, ...(filter ? { filter } : {}) },
          (payload) => onChange({ new: payload.new, old: payload.old, eventType: payload.eventType }),
        );
      };

      switch (topic.type) {
        case 'notifications':
          watch('notifications', `user_id=eq.${topic.userId}`, () => emit('notifications'));
          break;
        case 'inbox':
          watch('ride_messages', undefined, () => emit('inbox'));
          break;
        case 'thread':
          watch('ride_messages', `ride_id=eq.${topic.rideId}`, (payload) => {
            // Row filters can only match one column; narrow to this passenger's thread here.
            const row = (payload.eventType === 'DELETE' ? payload.old : payload.new) as Partial<MessageRow>;
            if (row.thread_user_id === undefined || row.thread_user_id === topic.threadUserId) emit('thread');
          });
          break;
        case 'ride':
          watch('rides', `id=eq.${topic.rideId}`, () => emit('ride'));
          watch('ride_requests', `ride_id=eq.${topic.rideId}`, () => emit('ride'));
          watch('ride_passengers', `ride_id=eq.${topic.rideId}`, () => emit('ride'));
          break;
        case 'live':
          watch('ride_live_locations', `ride_id=eq.${topic.rideId}`, (payload) => {
            if (payload.eventType === 'DELETE') return emit('live');
            emit('live', toLive(payload.new as unknown as LiveRow));
          });
          break;
        case 'rides':
          watch('rides', undefined, () => emit('rides'));
          break;
      }

      channel.subscribe();
      return () => {
        void client.removeChannel(channel);
      };
    },

    joinPresence(name, userId, onChange) {
      const topic = `realtime:smartride:presence:${name}`;
      let cancelled = false;
      let channel: RealtimeChannel | null = null;

      void (async () => {
        // Presence peers must share one topic name, and a channel cannot gain presence listeners after it
        // has subscribed — so drop any leftover channel (e.g. from a React strict-mode remount) first.
        const stale = client.getChannels().find((existing) => existing.topic === topic);
        if (stale) await client.removeChannel(stale);
        if (cancelled) return;
        const joined = client.channel(`smartride:presence:${name}`, { config: { presence: { key: userId } } });
        channel = joined;
        const report = () => onChange(Object.keys(joined.presenceState()));
        joined
          .on('presence', { event: 'sync' }, report)
          .on('presence', { event: 'join' }, report)
          .on('presence', { event: 'leave' }, report)
          .subscribe((status) => {
            if (status === 'SUBSCRIBED') void joined.track({ online_at: new Date().toISOString() });
          });
      })();

      return () => {
        cancelled = true;
        if (channel) void client.removeChannel(channel);
      };
    },
  };
}
