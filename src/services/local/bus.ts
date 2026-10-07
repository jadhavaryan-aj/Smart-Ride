import type { ID, LiveLocation } from '@/types/domain';
import type { RealtimeEvent, RealtimeService, RealtimeTopic, Unsubscribe } from '@/types/api';

/**
 * In-browser stand-in for Supabase Realtime. Events fire in the current tab and are
 * relayed to other tabs of the same browser via BroadcastChannel, so two tabs signed in
 * as driver and passenger genuinely see each other's chat, requests and live location.
 */

type Handler = (event: RealtimeEvent) => void;

interface WireMessage {
  key: string;
  event: RealtimeEvent;
}

interface PresenceMessage {
  kind: 'hello' | 'ping' | 'bye';
  channel: string;
  userId: ID;
}

export function topicKey(topic: RealtimeTopic): string {
  switch (topic.type) {
    case 'notifications':
    case 'inbox':
      return `${topic.type}:${topic.userId}`;
    case 'thread':
      return `thread:${topic.rideId}:${topic.threadUserId}`;
    case 'ride':
    case 'live':
      return `${topic.type}:${topic.rideId}`;
    case 'rides':
      return 'rides';
  }
}

const PRESENCE_TTL_MS = 12_000;
const PRESENCE_PING_MS = 4_000;

function openChannel(name: string): BroadcastChannel | null {
  return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(name);
}

export class LocalRealtime implements RealtimeService {
  private readonly handlers = new Map<string, Set<Handler>>();
  private readonly events: BroadcastChannel | null;
  private readonly presenceChannel: BroadcastChannel | null;
  private readonly seen = new Map<string, Map<ID, number>>();
  private readonly presenceListeners = new Map<string, Set<() => void>>();
  private readonly joined = new Map<string, Set<ID>>();
  private closed = false;

  constructor(namespace: string) {
    this.events = openChannel(`${namespace}:events`);
    this.presenceChannel = openChannel(`${namespace}:presence`);
    if (this.events) {
      this.events.onmessage = (message: MessageEvent<WireMessage>) => {
        this.dispatch(message.data.key, message.data.event);
      };
    }
    if (this.presenceChannel) {
      this.presenceChannel.onmessage = (message: MessageEvent<PresenceMessage>) => this.onPresence(message.data);
    }
  }

  private dispatch(key: string, event: RealtimeEvent): void {
    this.handlers.get(key)?.forEach((handler) => handler(event));
  }

  /** Notify subscribers in this tab and every other tab. */
  emit(topic: RealtimeTopic, extra: { location?: LiveLocation } = {}): void {
    const event: RealtimeEvent = { type: topic.type, ...extra };
    const key = topicKey(topic);
    this.dispatch(key, event);
    if (this.closed) return;
    try {
      this.events?.postMessage({ key, event } satisfies WireMessage);
    } catch {
      // channel closed during teardown
    }
  }

  subscribe(topic: RealtimeTopic, handler: Handler): Unsubscribe {
    const key = topicKey(topic);
    let set = this.handlers.get(key);
    if (!set) {
      set = new Set();
      this.handlers.set(key, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
    };
  }

  private onPresence(message: PresenceMessage): void {
    const users = this.seen.get(message.channel) ?? new Map<ID, number>();
    if (message.kind === 'bye') users.delete(message.userId);
    else users.set(message.userId, Date.now());
    this.seen.set(message.channel, users);
    // Newcomers announce themselves; answer so they learn who is already here.
    if (message.kind === 'hello') {
      this.joined.get(message.channel)?.forEach((self) => this.post({ kind: 'ping', channel: message.channel, userId: self }));
    }
    this.presenceListeners.get(message.channel)?.forEach((listener) => listener());
  }

  private post(message: PresenceMessage): void {
    if (this.closed) return;
    try {
      this.presenceChannel?.postMessage(message);
    } catch {
      // channel closed during teardown
    }
  }

  private online(channel: string, self: ID): ID[] {
    const now = Date.now();
    const ids = new Set<ID>([self]);
    this.seen.get(channel)?.forEach((timestamp, userId) => {
      if (now - timestamp <= PRESENCE_TTL_MS) ids.add(userId);
    });
    return [...ids];
  }

  joinPresence(channel: string, userId: ID, onChange: (online: ID[]) => void): Unsubscribe {
    const notify = () => onChange(this.online(channel, userId));
    let listeners = this.presenceListeners.get(channel);
    if (!listeners) {
      listeners = new Set();
      this.presenceListeners.set(channel, listeners);
    }
    listeners.add(notify);

    let joined = this.joined.get(channel);
    if (!joined) {
      joined = new Set();
      this.joined.set(channel, joined);
    }
    joined.add(userId);

    this.post({ kind: 'hello', channel, userId });
    notify();
    const timer = setInterval(() => {
      this.post({ kind: 'ping', channel, userId });
      notify();
    }, PRESENCE_PING_MS);

    return () => {
      clearInterval(timer);
      listeners.delete(notify);
      joined.delete(userId);
      this.post({ kind: 'bye', channel, userId });
    };
  }

  close(): void {
    this.closed = true;
    this.events?.close();
    this.presenceChannel?.close();
    this.handlers.clear();
  }
}
