import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useApi, useAuth } from '@/app/providers';
import { useToast } from '@/components/ui/toast';
import { toUserMessage } from '@/lib/errors';
import type { CreateRequestInput, CreateRideInput } from '@/types/api';
import type { ID, RideStatus } from '@/types/domain';
import { qk } from './queryKeys';

/** Everything a ride change can affect, refreshed together. */
function useInvalidateRides() {
  const queryClient = useQueryClient();
  const { refresh } = useAuth();
  return async (rideId?: ID) => {
    const keys = [
      qk.myRides(),
      qk.nextRide,
      qk.incomingRequests,
      qk.pendingRatings,
      qk.impact,
      qk.notifications,
      qk.unreadNotifications,
      ['ride-search'],
      ['dashboard-suggestions'],
      ...(rideId ? [qk.ride(rideId)] : [['ride']]),
    ];
    await Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    await refresh();
  };
}

export function useCreateRequest() {
  const api = useApi();
  const toast = useToast();
  const invalidate = useInvalidateRides();
  return useMutation({
    mutationFn: (input: CreateRequestInput) => api.requests.create(input),
    onSuccess: async (result, input) => {
      await invalidate(input.rideId);
      if (result.confirmed) toast.success('You’re in!', 'This ride has instant booking — your seat is confirmed.');
      else toast.success('Request sent', 'The driver will review it. We’ll notify you as soon as they respond.');
    },
    onError: (error) => toast.error('Couldn’t send your request', toUserMessage(error)),
  });
}

export function useRespondToRequest() {
  const api = useApi();
  const toast = useToast();
  const invalidate = useInvalidateRides();
  return useMutation({
    mutationFn: ({ requestId, decision }: { requestId: ID; decision: 'accept' | 'reject'; rideId?: ID }) => api.requests.respond(requestId, decision),
    onSuccess: async (_request, variables) => {
      await invalidate(variables.rideId);
      toast.success(variables.decision === 'accept' ? 'Passenger accepted' : 'Request declined', variables.decision === 'accept' ? 'They’ve been notified and their seat is confirmed.' : 'They’ve been told so they can look for another ride.');
    },
    onError: (error) => toast.error('Couldn’t update the request', toUserMessage(error)),
  });
}

export function useCancelRequest() {
  const api = useApi();
  const toast = useToast();
  const invalidate = useInvalidateRides();
  return useMutation({
    mutationFn: ({ requestId }: { requestId: ID; rideId: ID }) => api.requests.cancel(requestId),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.rideId);
      toast.success('Request cancelled');
    },
    onError: (error) => toast.error('Couldn’t cancel the request', toUserMessage(error)),
  });
}

export function useLeaveRide() {
  const api = useApi();
  const toast = useToast();
  const invalidate = useInvalidateRides();
  return useMutation({
    mutationFn: (rideId: ID) => api.requests.leave(rideId),
    onSuccess: async (_data, rideId) => {
      await invalidate(rideId);
      toast.success('You’ve left the ride', 'The driver has been told and your seat is free again.');
    },
    onError: (error) => toast.error('Couldn’t leave the ride', toUserMessage(error)),
  });
}

export function useAdvanceRide() {
  const api = useApi();
  const toast = useToast();
  const invalidate = useInvalidateRides();
  return useMutation({
    mutationFn: ({ rideId, status }: { rideId: ID; status: RideStatus }) => api.rides.advance(rideId, status),
    onSuccess: async (_ride, variables) => {
      await invalidate(variables.rideId);
    },
    onError: (error) => toast.error('Couldn’t update the ride', toUserMessage(error)),
  });
}

export function useCancelRide() {
  const api = useApi();
  const toast = useToast();
  const invalidate = useInvalidateRides();
  return useMutation({
    mutationFn: ({ rideId, scope, reason }: { rideId: ID; scope?: 'single' | 'series'; reason?: string }) => api.rides.cancel(rideId, { scope, reason }),
    onSuccess: async (_data, variables) => {
      await invalidate(variables.rideId);
      toast.success(variables.scope === 'series' ? 'Series cancelled' : 'Ride cancelled', 'Passengers have been notified.');
    },
    onError: (error) => toast.error('Couldn’t cancel the ride', toUserMessage(error)),
  });
}

export function useCreateRide() {
  const api = useApi();
  const toast = useToast();
  const invalidate = useInvalidateRides();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateRideInput) => api.rides.create(input),
    onSuccess: async (rides) => {
      await invalidate();
      await queryClient.invalidateQueries({ queryKey: qk.popularRoutes });
      toast.success(rides.length > 1 ? `${rides.length} rides published` : 'Ride published', 'Passengers can now find it and send requests.');
    },
  });
}
