import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Flag, MessageCircle, Repeat, Share2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useApi, useProfile } from '@/app/providers';
import { StatusBadge } from '@/components/common/badges';
import { PageContainer } from '@/components/common/layout-bits';
import { MapCard } from '@/components/maps/MapCard';
import type { MapMarker, MapRoute } from '@/components/maps/MockMap';
import { MatchBreakdownBars, MatchScore } from '@/components/rides/MatchScore';
import { RouteTimeline } from '@/components/rides/RouteTimeline';
import { Badge, Card } from '@/components/ui/primitives';
import { Button } from '@/components/ui/button';
import { ErrorState, MapPlaceholder, PageSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { campusConfig } from '@/config/campus';
import { PICKUP_LANDMARKS, toPlaceRef } from '@/config/places';
import { loadSearch } from '@/features/find-ride/searchContext';
import { JoinPanel } from '@/features/rides/JoinPanel';
import { DriverPanel, PassengerPanel } from '@/features/rides/ParticipantPanels';
import { DriverCard, PassengersCard, RideRules, RideSafetyInfo } from '@/features/rides/RideInfo';
import { shareText } from '@/features/rides/shareRide';
import { ReportDialog } from '@/features/safety/ReportDialog';
import { qk } from '@/hooks/queryKeys';
import { useRideRealtime } from '@/hooks/data';
import { useDocumentTitle } from '@/hooks/utility';
import { isApiError } from '@/lib/errors';
import { evaluateRide } from '@/lib/matching';
import { describeRecurrence } from '@/lib/recurrence';
import { rideRoute } from '@/lib/rides';
import { formatDateLabel, formatDuration, formatTime } from '@/lib/time';

export default function RideDetailPage() {
  const { rideId = '' } = useParams();
  const api = useApi();
  const profile = useProfile();
  const navigate = useNavigate();
  const toast = useToast();
  const [reporting, setReporting] = useState(false);
  useRideRealtime(rideId);

  const { data: detail, isPending, isError, error, refetch } = useQuery({
    queryKey: qk.ride(rideId),
    queryFn: () => api.rides.getDetail(rideId),
    enabled: rideId !== '',
  });
  useDocumentTitle(detail ? `${detail.ride.origin.name} → ${detail.ride.destination.name}` : 'Ride');

  const query = useMemo(() => loadSearch(), []);
  const match = useMemo(() => {
    if (!detail || !query || detail.isDriver || detail.ride.status !== 'scheduled') return null;
    return (
      evaluateRide(query, detail.ride, {
        now: new Date(),
        passengerGender: profile.gender,
        pickupCandidates: PICKUP_LANDMARKS.map(toPlaceRef),
        campus: campusConfig.collegeLocation,
      }).match ?? null
    );
  }, [detail, query, profile.gender]);

  if (isPending) {
    return (
      <PageContainer>
        <PageSkeleton />
        <MapPlaceholder className="mt-6" />
      </PageContainer>
    );
  }
  if (isError) {
    const missing = isApiError(error, 'not_found') || isApiError(error, 'forbidden');
    return (
      <PageContainer>
        <ErrorState message={missing ? 'We couldn’t find that ride.' : undefined} onRetry={missing ? () => navigate('/find-ride') : () => void refetch()} />
      </PageContainer>
    );
  }

  const { ride } = detail;
  const participant = detail.isDriver || (detail.myPassenger !== null && ['confirmed', 'boarded', 'dropped_off'].includes(detail.myPassenger.status));
  const showJoin = !detail.isDriver && !participant && ride.status === 'scheduled' && detail.myRequest?.status !== 'pending' && detail.myRequest?.status !== 'rejected' && detail.myRequest?.status !== 'expired';

  const markers: MapMarker[] = ride.stops.map((stop) => ({
    id: stop.id,
    position: stop,
    kind: stop.kind === 'origin' ? 'origin' : stop.kind === 'destination' ? 'destination' : 'stop',
    label: stop.kind === 'stop' ? undefined : stop.name,
  }));
  const passengerPin = detail.myRequest?.pickup ?? detail.myPassenger?.pickup ?? (query && !detail.isDriver ? query.from : null);
  if (passengerPin) markers.push({ id: 'me', position: passengerPin, kind: 'me', label: 'Your pickup' });
  const suggestion = match?.pickup.suggestion;
  if (suggestion && showJoin) markers.push({ id: 'recommended', position: suggestion.point, kind: 'pickup', label: 'Recommended pickup' });
  const routes: MapRoute[] = [{ id: ride.id, points: rideRoute(ride), animate: true }];

  const share = async () => {
    const url = `${window.location.origin}/rides/${ride.id}`;
    const result = await shareText({
      title: `${ride.origin.name} → ${ride.destination.name}`,
      text: `Ride on SmartRide: ${ride.origin.name} → ${ride.destination.name}, ${formatDateLabel(ride.departAt)} ${formatTime(ride.departAt)} with ${ride.driver.fullName.split(' ')[0]}.`,
      url,
    });
    if (result === 'copied') toast.success('Link copied', 'Anyone you send it to needs a verified SmartRide account to view it.');
    else if (result === 'failed') toast.error('Couldn’t share', 'Copy the address from your browser instead.');
  };

  return (
    <PageContainer wide>
      <button type="button" onClick={() => navigate(-1)} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-ink-500 hover:text-ink-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Back
      </button>

      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={ride.status} />
            {ride.recurrence.kind !== 'none' && (
              <Badge variant="outline">
                <Repeat /> {describeRecurrence(ride.recurrence)}
              </Badge>
            )}
          </div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight md:text-3xl">
            {ride.origin.name} <span className="text-brand-600">→</span> {ride.destination.name}
          </h1>
          <p className="mt-1.5 text-[15px] text-muted-foreground">
            {formatDateLabel(ride.departAt)} · departs {formatTime(ride.departAt)} · arrives ~{formatTime(ride.arriveAt)} ({formatDuration(ride.durationMin)}, {ride.distanceKm} km)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!detail.isDriver && (
            <Button asChild variant="outline">
              <Link to={`/messages/${ride.id}/${profile.id}`}>
                <MessageCircle /> Message driver
              </Link>
            </Button>
          )}
          <Button variant="outline" onClick={() => void share()}>
            <Share2 /> Share
          </Button>
          {!detail.isDriver && (
            <Button variant="ghost" onClick={() => setReporting(true)}>
              <Flag /> Report
            </Button>
          )}
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
        <div className="min-w-0 space-y-6">
          {match && (
            <Card className="p-5">
              <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
                <MatchScore score={match.score} size="lg" className="mx-auto sm:mx-0" />
                <div className="min-w-0 flex-1">
                  <h2 className="font-display text-base font-bold">Why this ride fits your search</h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-700">{match.headline}</p>
                </div>
              </div>
              <div className="mt-6 grid gap-8 border-t pt-5 md:grid-cols-2">
                <MatchBreakdownBars breakdown={match.breakdown} />
                <ul className="space-y-2 text-sm text-ink-700">
                  {match.reasons.map((reason) => (
                    <li key={reason} className="flex items-start gap-2">
                      <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-500" aria-hidden="true" />
                      {reason}
                    </li>
                  ))}
                </ul>
              </div>
            </Card>
          )}

          <MapCard title="Route and pickup points" subtitle={`${ride.stops.length - 2} intermediate stop${ride.stops.length - 2 === 1 ? '' : 's'}`} markers={markers} routes={routes} ariaLabel={`Map of the route from ${ride.origin.name} to ${ride.destination.name}`} aspectClassName="aspect-[16/9]" />

          <Card className="p-5">
            <h2 className="mb-4 font-display text-base font-bold">Stops & estimated times</h2>
            <RouteTimeline stops={ride.stops} departAt={ride.departAt} pickupName={detail.myPassenger?.pickup.name ?? detail.myRequest?.pickup.name} />
            <p className="mt-4 text-xs text-muted-foreground">Times are estimates from distance and typical traffic. SmartRide is free to use.</p>
          </Card>

          <div className="grid gap-6 md:grid-cols-2">
            <DriverCard ride={ride} />
            <PassengersCard passengers={detail.passengers} passengerCount={detail.passengerCount} seatsTotal={ride.seatsTotal} visible={participant} />
          </div>
          <RideRules ride={ride} />
          <RideSafetyInfo onReport={() => setReporting(true)} />
        </div>

        <aside className="space-y-5 lg:sticky lg:top-20" aria-label="Booking and ride status">
          {detail.isDriver ? <DriverPanel detail={detail} /> : <PassengerPanel detail={detail} />}
          {showJoin && <JoinPanel ride={ride} match={match} query={query} />}
          {ride.status === 'cancelled' && !detail.isDriver && (
            <Card className="border-red-200 bg-red-50/60 p-5">
              <p className="font-display font-bold text-red-700">This ride was cancelled</p>
              {ride.cancelReason && <p className="mt-1 text-sm text-red-700/90">Reason: {ride.cancelReason}</p>}
              <Button asChild className="mt-4 w-full">
                <Link to="/find-ride">Find another ride</Link>
              </Button>
            </Card>
          )}
        </aside>
      </div>

      <ReportDialog open={reporting} onOpenChange={setReporting} rideId={ride.id} target={detail.isDriver ? undefined : { id: ride.driverId, name: ride.driver.fullName }} subject={detail.isDriver ? 'this ride' : `${ride.driver.fullName.split(' ')[0]}’s ride`} />
    </PageContainer>
  );
}
