import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Clock, FlaskConical, Leaf, MapPin, Play, Radio, Square } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApi, useProfile } from '@/app/providers';
import { StatusBadge } from '@/components/common/badges';
import { Callout } from '@/components/common/form-bits';
import { PageContainer, Segmented } from '@/components/common/layout-bits';
import { MapCard } from '@/components/maps/MapCard';
import type { MapMarker } from '@/components/maps/MockMap';
import { RideStatusStepper } from '@/components/rides/RideStatusStepper';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/form-controls';
import { Card, Progress } from '@/components/ui/primitives';
import { ErrorState, MapPlaceholder, PageSkeleton } from '@/components/ui/states';
import { RideRatingPrompt } from '@/features/ratings/RatingDialog';
import { DriverControls } from '@/features/rides/DriverControls';
import { SafetyBar } from '@/features/live/SafetyBar';
import { useDriverTracking, useLiveLocation } from '@/features/live/tracking';
import { qk } from '@/hooks/queryKeys';
import type { RideDetail } from '@/types/domain';
import { useRideRealtime } from '@/hooks/data';
import { useDocumentTitle } from '@/hooks/utility';
import { formatDistance, projectOnPolyline } from '@/lib/geo';
import { calculateRideImpact } from '@/lib/impact';
import { isActiveStatus, rideRoute } from '@/lib/rides';
import { formatDateTime, formatDuration, formatTime } from '@/lib/time';

const HEADLINES: Record<string, string> = {
  scheduled: 'This ride hasn’t started yet',
  driver_arriving: 'Your driver is on the way',
  boarding: 'Your driver has arrived — time to board',
  started: 'The ride has started',
  in_progress: 'On the road to your destination',
  arriving: 'Almost there',
  completed: 'You’ve arrived',
  cancelled: 'This ride was cancelled',
};

export default function LiveRidePage() {
  const { rideId = '' } = useParams();
  const api = useApi();
  const navigate = useNavigate();
  useRideRealtime(rideId);
  const detailQuery = useQuery({ queryKey: qk.ride(rideId), queryFn: () => api.rides.getDetail(rideId), enabled: rideId !== '' });

  if (detailQuery.isPending) {
    return (
      <PageContainer wide>
        <PageSkeleton />
        <MapPlaceholder className="mt-6" />
      </PageContainer>
    );
  }
  if (detailQuery.isError) {
    return (
      <PageContainer>
        <ErrorState message="We couldn’t open this ride." onRetry={() => navigate('/my-rides')} />
      </PageContainer>
    );
  }
  return <LiveRideView detail={detailQuery.data} />;
}

function LiveRideView({ detail }: { detail: RideDetail }) {
  const api = useApi();
  const profile = useProfile();
  const navigate = useNavigate();
  const { ride } = detail;
  const liveQuery = useLiveLocation(ride.id);
  const live = liveQuery.data;
  useDocumentTitle(`Live · ${ride.origin.name} → ${ride.destination.name}`);

  const isDriver = detail.isDriver;
  const active = isActiveStatus(ride.status);
  const tracking = useDriverTracking({ ride, live, enabled: isDriver && active });

  const markers = useMemo<MapMarker[]>(() => {
    const base: MapMarker[] = ride.stops.map((stop) => ({
      id: stop.id,
      position: stop,
      kind: stop.kind === 'origin' ? 'origin' : stop.kind === 'destination' ? 'destination' : 'stop',
      label: stop.kind === 'stop' ? undefined : stop.name,
    }));
    const pickups = isDriver ? detail.passengers : detail.passengers.filter((p) => p.passengerId === profile.id);
    for (const passenger of pickups) {
      base.push({
        id: `pickup-${passenger.id}`,
        position: passenger.pickup,
        kind: 'pickup',
        label: isDriver ? `${passenger.profile.fullName.split(' ')[0]}’s pickup` : 'Your pickup',
      });
    }
    return base;
  }, [ride.stops, detail.passengers, isDriver, profile.id]);

  const path = tracking.path;
  const progressM = live?.progressM ?? 0;
  const progressPct = tracking.total > 0 ? (progressM / tracking.total) * 100 : 0;
  const etaMinutes = live?.etaMin;
  const simulated = live?.source === 'simulated' || (api.demo !== undefined && isDriver && tracking.mode === 'simulated' && tracking.running);
  const finished = ride.status === 'completed' || ride.status === 'cancelled';
  const myPassenger = detail.myPassenger;

  const impact = calculateRideImpact({
    departAt: ride.departAt,
    distanceKm: ride.distanceKm,
    vehicleType: ride.vehicleType,
    seatsShared: isDriver ? detail.passengers.length : (myPassenger?.seats ?? 1),
    role: isDriver ? 'driver' : 'passenger',
  });

  const pickupRows = (isDriver ? detail.passengers : detail.passengers.filter((p) => p.passengerId === profile.id)).map((passenger) => {
    const along = projectOnPolyline(passenger.pickup, path).alongM;
    const state = finished || progressM >= along - 40 ? 'passed' : 'waiting';
    return { passenger, state, away: Math.max(0, along - progressM) };
  });

  return (
    <PageContainer wide>
      <button type="button" onClick={() => navigate(`/rides/${ride.id}`)} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-ink-500 hover:text-ink-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Ride details
      </button>

      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={ride.status} />
            <span className="text-sm text-muted-foreground">{formatDateTime(ride.departAt)}</span>
          </div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight md:text-3xl">{HEADLINES[ride.status]}</h1>
          <p className="mt-1 text-muted-foreground">
            {ride.origin.name} → {ride.destination.name} · {isDriver ? 'You’re driving' : `with ${ride.driver.fullName}`} · {ride.vehicleLabel}
          </p>
        </div>
      </header>

      {simulated && (
        <Callout tone="demo" title="Simulated live location — development mode" className="mb-5">
          The driver’s position is generated by a simulator, not a real GPS device. Drivers can switch to real GPS from the driver tools.
        </Callout>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
        <div className="min-w-0 space-y-6">
          <MapCard
            title="Live map"
            subtitle={live ? `Updated ${formatTime(live.updatedAt)}` : 'Waiting for the driver’s first location update'}
            markers={markers}
            routes={[{ id: 'route', points: rideRoute(ride) }]}
            driver={live ? { position: { lat: live.lat, lng: live.lng }, heading: live.heading } : null}
            fitPoints={[...rideRoute(ride), ...(live ? [{ lat: live.lat, lng: live.lng }] : [])]}
            aspectClassName="aspect-[4/3] md:aspect-[16/9]"
            ariaLabel={`Live map. ${live ? `Driver is ${formatDistance(live.remainingM)} from the destination.` : 'No driver location yet.'}`}
            legend={
              active ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700">
                  <Radio className="size-3.5" aria-hidden="true" /> Live
                </span>
              ) : undefined
            }
          />

          <Card className="p-5">
            <RideStatusStepper status={ride.status} />
            <div className="mt-6 grid gap-4 sm:grid-cols-3">
              <div className="rounded-xl bg-muted/60 p-4">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <Clock className="size-3.5" aria-hidden="true" /> ETA
                </p>
                <p className="mt-1.5 font-display text-2xl font-extrabold tabular-nums">{finished ? 'Arrived' : etaMinutes !== undefined ? formatDuration(etaMinutes) : '—'}</p>
                <p className="text-xs text-muted-foreground">{!finished && etaMinutes !== undefined ? `arrives ~${formatTime(new Date(Date.now() + etaMinutes * 60_000))}` : `planned ${formatTime(ride.arriveAt)}`}</p>
              </div>
              <div className="rounded-xl bg-muted/60 p-4">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <MapPin className="size-3.5" aria-hidden="true" /> Distance remaining
                </p>
                <p className="mt-1.5 font-display text-2xl font-extrabold tabular-nums">{finished ? '0 m' : live ? formatDistance(live.remainingM) : '—'}</p>
                <p className="text-xs text-muted-foreground">of {ride.distanceKm} km route</p>
              </div>
              <div className="rounded-xl bg-muted/60 p-4">
                <p className="text-xs font-medium text-muted-foreground">Journey progress</p>
                <p className="mt-1.5 font-display text-2xl font-extrabold tabular-nums">{Math.round(finished ? 100 : Math.min(100, progressPct))}%</p>
                <Progress value={finished ? 100 : progressPct} className="mt-2" label="Journey progress" />
              </div>
            </div>
          </Card>

          {pickupRows.length > 0 && (
            <Card className="p-5">
              <h2 className="mb-3 font-display text-base font-bold">{isDriver ? 'Passenger pickup points' : 'Your pickup point'}</h2>
              <ul className="divide-y">
                {pickupRows.map(({ passenger, state, away }) => (
                  <li key={passenger.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{isDriver ? passenger.profile.fullName : passenger.pickup.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{isDriver ? passenger.pickup.name : `${passenger.seats} seat${passenger.seats === 1 ? '' : 's'}`}</p>
                    </div>
                    <span className={state === 'passed' ? 'text-xs font-semibold text-brand-700' : 'text-xs font-medium text-ink-500'}>
                      {state === 'passed' ? 'Picked up' : active ? `${formatDistance(away)} away` : 'Waiting'}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <aside className="space-y-5 lg:sticky lg:top-20" aria-label="Ride controls and safety">
          {ride.status === 'completed' && (
            <Card className="border-brand-300 bg-brand-50/50 p-5">
              <h2 className="font-display text-lg font-bold">Ride complete 🎉</h2>
              <p className="mt-1 text-sm text-muted-foreground">Here’s what this shared ride added up to — all estimates.</p>
              <dl className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-card p-3 shadow-xs">
                  <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Leaf className="size-3.5 text-brand-600" aria-hidden="true" /> CO₂ avoided
                  </dt>
                  <dd className="mt-1 font-display text-xl font-extrabold tabular-nums">{impact.co2AvoidedKg.toFixed(1)} kg</dd>
                </div>
                <div className="rounded-xl bg-card p-3 shadow-xs">
                  <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <MapPin className="size-3.5 text-brand-600" aria-hidden="true" /> Distance shared
                  </dt>
                  <dd className="mt-1 font-display text-xl font-extrabold tabular-nums">{impact.distanceSharedKm.toFixed(1)} km</dd>
                </div>
              </dl>
              <div className="mt-4">
                <RideRatingPrompt rideId={ride.id} />
              </div>
              <Button asChild variant="outline" className="mt-4 w-full">
                <Link to="/my-rides?tab=completed">View ride history</Link>
              </Button>
            </Card>
          )}

          {isDriver && !finished && (
            <Card className="p-5 shadow-raised">
              <h2 className="font-display text-base font-bold">Driver controls</h2>
              <div className="mt-4">
                <DriverControls ride={ride} showLiveLink={false} />
              </div>
              {active && (
                <div className="mt-5 space-y-4 border-t pt-5">
                  {tracking.simulationAvailable ? (
                    <div>
                      <p className="mb-2 text-[13px] font-medium">Location source</p>
                      <Segmented
                        ariaLabel="Location source"
                        fullWidth
                        size="sm"
                        value={tracking.mode}
                        onChange={(mode) => {
                          tracking.setRunning(false);
                          tracking.setMode(mode);
                        }}
                        options={[
                          { value: 'simulated', label: <><FlaskConical /> Simulated</> },
                          { value: 'gps', label: 'Device GPS' },
                        ]}
                      />
                    </div>
                  ) : (
                    <p className="text-[13px] text-muted-foreground">Your location comes from this device’s GPS. Allow location access when your browser asks.</p>
                  )}
                  {tracking.mode === 'simulated' && (
                    <div>
                      <p className="mb-2 text-[13px] font-medium">Simulation speed</p>
                      <Segmented ariaLabel="Simulation speed" fullWidth size="sm" value={tracking.speed} onChange={tracking.setSpeed} options={[1, 4, 10, 20].map((x) => ({ value: x, label: `${x}×` }))} />
                    </div>
                  )}
                  <label className="flex cursor-pointer items-start justify-between gap-3 text-[13px]">
                    <span>
                      <span className="block font-medium">Auto-advance stages</span>
                      <span className="text-muted-foreground">Moves from arriving → boarding → in progress as the car moves. You still complete the ride.</span>
                    </span>
                    <Switch checked={tracking.autoAdvance} onCheckedChange={tracking.setAutoAdvance} aria-label="Auto-advance stages" />
                  </label>
                  <Button variant={tracking.running ? 'outline' : 'default'} className="w-full" onClick={() => tracking.setRunning(!tracking.running)}>
                    {tracking.running ? <Square /> : <Play />} {tracking.running ? 'Stop sharing location' : tracking.mode === 'gps' ? 'Start sharing my location' : 'Start simulated location'}
                  </Button>
                  <p className="text-xs text-muted-foreground">Passengers see your position only while a ride is live.</p>
                </div>
              )}
              {ride.status === 'scheduled' && <p className="mt-4 text-[13px] text-muted-foreground">Starting the ride begins live sharing with your passengers.</p>}
            </Card>
          )}

          {!finished && ride.status !== 'scheduled' && <SafetyBar ride={ride} live={live} isDriver={isDriver} />}

          {ride.status === 'scheduled' && !isDriver && (
            <Card className="p-5">
              <p className="font-display font-bold">Departing {formatTime(ride.departAt)}</p>
              <p className="mt-1 text-sm text-muted-foreground">Live tracking starts as soon as {ride.driver.fullName.split(' ')[0]} begins the ride. You’ll get a notification.</p>
              <Button asChild variant="outline" className="mt-4 w-full">
                <Link to={`/messages/${ride.id}/${profile.id}`}>Message driver</Link>
              </Button>
            </Card>
          )}
        </aside>
      </div>
    </PageContainer>
  );
}
