import type { AuthSession, SmartRideApi } from '@/types/api';
import { ApiError, errors } from '@/lib/errors';
import { LocalRealtime } from './local/bus';

function encodeImage(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(errors.validation('Could not read image.'));
    reader.readAsDataURL(file);
  });
}

export async function createApi(): Promise<SmartRideApi> {
  const listeners = new Set<(session: AuthSession | null) => void>();
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('sr-session');
  const presence = new LocalRealtime('sr-presence');
  const notify = (session: AuthSession | null) => listeners.forEach((fn) => fn(session));

  async function rpc(call: string, args: unknown[]) {
    while (args.length && args.at(-1) === undefined) args.pop();
    if (args[0] instanceof Blob) args[0] = await encodeImage(args[0]);
    if (call === 'verification.submitApplication') {
      const input = args[0] as { document: Blob };
      args[0] = { ...input, document: await encodeImage(input.document) };
    }
    const response = await fetch('/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ call, args }),
    }).catch(() => {
      throw errors.network();
    });
    const { value, error } = await response.json();
    if (error) {
      if (error.code === 'unauthenticated' && call !== 'auth.signIn') notify(null);
      throw new ApiError(error.code, error.message, error);
    }
    if (['auth.signUp', 'auth.signIn', 'auth.signOut'].includes(call)) {
      notify(call === 'auth.signUp' ? value.session : (value ?? null));
      channel?.postMessage('refresh');
    }
    return value;
  }
  if (channel)
    channel.onmessage = () => {
      void rpc('auth.getSession', [])
        .then(notify)
        .catch(() => notify(null));
    };

  function service<K extends Exclude<keyof SmartRideApi, 'mode' | 'demo' | 'realtime'>>(
    group: K,
  ): SmartRideApi[K] {
    return new Proxy({} as SmartRideApi[K], {
      get(_, key) {
        if (typeof key !== 'string' || key === 'then') return undefined;
        if (key === 'onAuthStateChange')
          return (listener: (session: AuthSession | null) => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
          };
        return (...args: unknown[]) => rpc(group + '.' + key, args);
      },
    });
  }
  return {
    mode: 'server',
    auth: service('auth'),
    profiles: service('profiles'),
    verification: service('verification'),
    rides: service('rides'),
    requests: service('requests'),
    messages: service('messages'),
    notifications: service('notifications'),
    ratings: service('ratings'),
    reports: service('reports'),
    safety: service('safety'),
    live: service('live'),
    admin: service('admin'),
    realtime: {
      joinPresence: presence.joinPresence.bind(presence),
      subscribe(topic, handler) {
        const timer = setInterval(
          () => {
            if (!document.hidden) handler({ type: topic.type });
          },
          topic.type === 'live' || topic.type === 'thread' ? 3000 : 12000,
        );
        return () => clearInterval(timer);
      },
    },
  };
}
