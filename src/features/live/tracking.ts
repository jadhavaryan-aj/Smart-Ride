import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '@/app/providers';
import { useToast } from '@/components/ui/toast';
import { campusConfig } from '@/config/campus';
import { qk } from '@/hooks/queryKeys';
import { projectOnPolyline, polylineLengthM } from '@/lib/geo';
import { APPROACH_DISTANCE_M, ARRIVING_DISTANCE_M, buildLivePath, liveSnapshot } from '@/lib/liveRoute';
import { averageSpeedKmh } from '@/lib/routing';
import type { LiveLocation, RideListing, RideStatus } from '@/types/domain';

/** Latest driver position, pushed over the realtime channel with a slow poll as a safety net. */
export function useLiveLocation(rideId: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: qk.live(rideId),
    queryFn: () => api.live.getLocation(rideId),
    refetchInterval: 20_000,
    enabled: rideId !== '',
  });
  useEffect(() => {
    if (!rideId) return;
    return api.realtime.subscribe({ type: 'live', rideId }, (event) => {
      if (event.location) queryClient.setQueryData<LiveLocation | null>(qk.live(rideId), event.location);
      else void queryClient.invalidateQueries({ queryKey: qk.live(rideId) });
    });
  }, [api, queryClient, rideId]);
  return query;
}

export type TrackingMode = 'simulated' | 'gps';

interface TrackingOptions {
  ride: RideListing;
  live: LiveLocation | null | undefined;
  enabled: boolean;
}

/**
 * Publishes the driver's position while a ride is live.
 *  - simulated: moves a marker along the route (clearly labelled in the UI). Only offered on the local development backend.
 *  - gps: follows the device position and projects it onto the route.
 * Optionally nudges the ride through its stages as the vehicle moves; completing is always manual.
 */
export function useDriverTracking({ ride, live, enabled }: TrackingOptions) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  // A simulated position must never be published on a real backend: members rely on this location for safety.
  const simulationAvailable = campusConfig.features.simulatedLiveLocation && Boolean(api.demo);
  const [mode, setMode] = useState<TrackingMode>(simulationAvailable ? 'simulated' : 'gps');
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(4);
  const [autoAdvance, setAutoAdvance] = useState(true);

  const path = useMemo(() => buildLivePath(ride), [ride.stops]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = useMemo(() => polylineLengthM(path), [path]);
  const statusRef = useRef<RideStatus>(ride.status);
  const progressRef = useRef(live?.progressM ?? 0);
  const dwellRef = useRef({ status: ride.status, ticks: 0 });
  const advancing = useRef(false);

  useEffect(() => {
    statusRef.current = ride.status;
    if (dwellRef.current.status !== ride.status) dwellRef.current = { status: ride.status, ticks: 0 };
  }, [ride.status]);

  useEffect(() => {
    if (live && !running) progressRef.current = live.progressM;
  }, [live, running]);

  // Stop tracking automatically once the ride is over.
  useEffect(() => {
    if (!enabled) setRunning(false);
  }, [enabled]);

  useEffect(() => {
    if (!running || !enabled) return;
    const departure = new Date(ride.departAt);
    const publish = async (progressM: number, extra: { lat?: number; lng?: number; heading?: number; source: 'simulated' | 'gps' }) => {
      const snapshot = liveSnapshot(path, progressM, ride.vehicleType, new Date());
      try {
        await api.live.publish(ride.id, {
          lat: extra.lat ?? snapshot.lat,
          lng: extra.lng ?? snapshot.lng,
          heading: extra.heading ?? snapshot.heading,
          progressM: snapshot.progressM,
          remainingM: snapshot.remainingM,
          etaMin: snapshot.etaMin,
          source: extra.source,
        });
      } catch {
        // A dropped update is fine — the next one replaces it.
      }
    };

    const advanceTo = async (status: RideStatus) => {
      if (advancing.current) return;
      advancing.current = true;
      try {
        await api.rides.advance(ride.id, status);
        await queryClient.invalidateQueries({ queryKey: qk.ride(ride.id) });
      } catch {
        // already moved on elsewhere
      } finally {
        advancing.current = false;
      }
    };

    const nudge = (progressM: number) => {
      if (!autoAdvance) return;
      const status = statusRef.current;
      const dwell = dwellRef.current;
      dwell.ticks += 1;
      const remaining = total - progressM;
      if (status === 'driver_arriving' && progressM >= APPROACH_DISTANCE_M && dwell.ticks >= 3) void advanceTo('boarding');
      else if (status === 'boarding' && dwell.ticks >= 5) void advanceTo('started');
      else if (status === 'started' && dwell.ticks >= 2) void advanceTo('in_progress');
      else if (status === 'in_progress' && remaining <= ARRIVING_DISTANCE_M) void advanceTo('arriving');
    };

    if (mode === 'simulated') {
      const metersPerSecond = (averageSpeedKmh(ride.vehicleType, departure) * 1000) / 3600;
      const timer = setInterval(() => {
        const status = statusRef.current;
        let progress = progressRef.current;
        const step = metersPerSecond * speed;
        if (status === 'driver_arriving') progress = Math.min(APPROACH_DISTANCE_M, progress + step);
        else if (status === 'boarding') progress = APPROACH_DISTANCE_M;
        else if (status === 'started' || status === 'in_progress') progress = Math.min(total, progress + step);
        else if (status === 'arriving') progress = Math.min(total, progress + step / 2);
        progressRef.current = progress;
        void publish(progress, { source: 'simulated' });
        nudge(progress);
      }, 1000);
      return () => clearInterval(timer);
    }

    if (!('geolocation' in navigator)) {
      if (simulationAvailable) {
        toast.error('GPS isn’t available on this device', 'Switched to simulated location.');
        setMode('simulated');
      } else {
        toast.error('GPS isn’t available on this device', 'Open SmartRide on a phone or browser that can share its location.');
        setRunning(false);
      }
      return;
    }
    const watch = navigator.geolocation.watchPosition(
      (position) => {
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        const projection = projectOnPolyline(point, path);
        progressRef.current = projection.alongM;
        void publish(projection.alongM, { lat: point.lat, lng: point.lng, heading: position.coords.heading ?? undefined, source: 'gps' });
        nudge(projection.alongM);
      },
      () => {
        toast.error('Couldn’t read your location', simulationAvailable ? 'Allow location access, or switch to simulated location.' : 'Allow location access for this site, then try again.');
        setRunning(false);
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15_000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [running, enabled, mode, speed, autoAdvance, api, ride.id, ride.vehicleType, ride.departAt, path, total, queryClient, toast, simulationAvailable]);

  return { mode, setMode, simulationAvailable, running, setRunning, speed, setSpeed, autoAdvance, setAutoAdvance, path, total };
}
