import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useApi, useAuth } from '@/app/providers';
import type { ID } from '@/types/domain';
import { qk } from './queryKeys';

/** Unread counters shown on navigation badges. Cheap, and refreshed by realtime events. */
export function useUnreadCounts() {
  const api = useApi();
  const { status } = useAuth();
  const enabled = status === 'authenticated';
  const messages = useQuery({ queryKey: qk.unreadMessages, queryFn: () => api.messages.unreadCount(), enabled, refetchInterval: 60_000 });
  const notifications = useQuery({
    queryKey: qk.unreadNotifications,
    queryFn: () => api.notifications.unreadCount(),
    enabled,
    refetchInterval: 60_000,
  });
  return { messages: messages.data ?? 0, notifications: notifications.data ?? 0 };
}

/**
 * Keeps cached data fresh when other people (or other tabs) change things: new notifications,
 * messages, requests and ride updates arrive over the realtime channel and invalidate queries.
 */
export function useRealtimeSync() {
  const api = useApi();
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const userId = profile?.id;

  useEffect(() => {
    if (!userId) return;
    const offs = [
      api.realtime.subscribe({ type: 'notifications', userId }, () => {
        void queryClient.invalidateQueries({ queryKey: qk.notifications });
        void queryClient.invalidateQueries({ queryKey: qk.unreadNotifications });
      }),
      api.realtime.subscribe({ type: 'inbox', userId }, () => {
        void queryClient.invalidateQueries({ queryKey: qk.threads });
        void queryClient.invalidateQueries({ queryKey: qk.unreadMessages });
        void queryClient.invalidateQueries({ queryKey: ['thread'] });
      }),
      api.realtime.subscribe({ type: 'rides' }, () => {
        void queryClient.invalidateQueries({ queryKey: qk.nextRide });
        void queryClient.invalidateQueries({ queryKey: qk.myRides() });
        void queryClient.invalidateQueries({ queryKey: qk.incomingRequests });
        void queryClient.invalidateQueries({ queryKey: qk.pendingRatings });
        void queryClient.invalidateQueries({ queryKey: qk.impact });
        void queryClient.invalidateQueries({ queryKey: ['ride'] });
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [api, queryClient, userId]);
}

/** Live updates for a single ride (status changes, new passengers, requests). */
export function useRideRealtime(rideId: ID | undefined) {
  const api = useApi();
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!rideId) return;
    return api.realtime.subscribe({ type: 'ride', rideId }, () => {
      void queryClient.invalidateQueries({ queryKey: qk.ride(rideId) });
      void queryClient.invalidateQueries({ queryKey: qk.myRides() });
      void queryClient.invalidateQueries({ queryKey: qk.nextRide });
    });
  }, [api, queryClient, rideId]);
}
