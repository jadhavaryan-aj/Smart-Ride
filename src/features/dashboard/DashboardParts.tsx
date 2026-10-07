import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CalendarClock, Check, CircleDashed, Navigation, Radio } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApi, useAuth, useProfile } from '@/app/providers';
import { NotificationItem } from '@/components/common/NotificationItem';
import { RideCard } from '@/components/rides/RideCard';
import { RouteTimeline } from '@/components/rides/RouteTimeline';
import { StatusBadge } from '@/components/common/badges';
import { Button } from '@/components/ui/button';
import { Card, Progress, UserAvatar } from '@/components/ui/primitives';
import { EmptyState, RideCardSkeleton } from '@/components/ui/states';
import { defaultSearch } from '@/features/find-ride/searchContext';
import { qk } from '@/hooks/queryKeys';
import { useNow } from '@/hooks/utility';
import { isActiveStatus } from '@/lib/rides';
import { countdownLabel, formatDateLabel, formatTime } from '@/lib/time';
import type { TimeSeriesPoint } from '@/types/domain';
import { pluralize } from '@/utils/format';
import { cn } from '@/utils/cn';

/* ---------------------------------------------------------------- next ride */

export function NextRideCard() {
  const api = useApi();
  const now = useNow();
  const { data, isPending } = useQuery({ queryKey: qk.nextRide, queryFn: () => api.rides.nextRide() });

  if (isPending) return <RideCardSkeleton />;
  if (!data) {
    return (
      <Card>
        <EmptyState
          icon={CalendarClock}
          title="Your next shared ride will appear here"
          description="Find a ride going your way, or offer a seat on your own commute."
          action={
            <>
              <Button asChild>
                <Link to="/find-ride">Find a ride</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/offer-ride">Offer a ride</Link>
              </Button>
            </>
          }
          compact
        />
      </Card>
    );
  }

  const { ride } = data;
  const live = isActiveStatus(ride.status);
  const isDriver = data.role === 'driver';
  const other = data.participants[0];

  return (
    <Card className={cn('overflow-hidden', live && 'border-brand-300 ring-2 ring-brand-100')}>
      <div className={cn('flex flex-wrap items-center justify-between gap-2 px-5 py-3', live ? 'bg-brand-800 text-white' : 'border-b bg-muted/40')}>
        <p className={cn('flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em]', live ? 'text-brand-200' : 'text-brand-700')}>
          {live ? <Radio className="size-3.5" aria-hidden="true" /> : <CalendarClock className="size-3.5" aria-hidden="true" />}
          {live ? 'Ride in progress' : 'Your next ride'}
        </p>
        <div className="flex items-center gap-2">
          <StatusBadge status={ride.status} className={live ? 'bg-white/15 text-white ring-white/25' : undefined} />
        </div>
      </div>
      <div className="grid gap-6 p-5 md:grid-cols-[1fr_auto] md:items-center">
        <div>
          <p className="font-display text-2xl font-extrabold tracking-tight">
            {formatDateLabel(ride.departAt, now)}, {formatTime(ride.departAt)}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {live ? 'Track your ride in real time.' : countdownLabel(ride.departAt, now)}
            {' · '}
            {isDriver ? `You’re driving · ${pluralize(data.participants.length, 'passenger')}` : `With ${other?.fullName ?? ride.driver.fullName}`}
          </p>
          <RouteTimeline stops={ride.stops} departAt={ride.departAt} collapse className="mt-5 max-w-md" />
        </div>
        <div className="flex flex-col gap-3 md:items-end">
          <div className="flex -space-x-2">
            {[ride.driver, ...data.participants].filter((person, index, all) => all.findIndex((other) => other.id === person.id) === index).slice(0, 4).map((person) => (
              <UserAvatar key={person.id} name={person.fullName} src={person.avatarUrl} size="md" />
            ))}
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link to={`/rides/${ride.id}`}>Details</Link>
            </Button>
            {live && (
              <Button asChild>
                <Link to={`/rides/${ride.id}/live`}>
                  <Navigation /> Track live
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

/* --------------------------------------------------------------- suggestions */

export function SuggestedRides() {
  const api = useApi();
  const profile = useProfile();
  const { isVerified } = useAuth();
  const places = useQuery({ queryKey: qk.savedPlaces, queryFn: () => api.safety.listSavedPlaces(), enabled: isVerified, staleTime: 60_000 });
  const home = places.data?.find((place) => place.label.toLowerCase() === 'home')?.place;
  const suggestions = useQuery({
    queryKey: ['dashboard-suggestions', home?.name],
    enabled: isVerified && home !== undefined,
    staleTime: 60_000,
    queryFn: () => api.rides.search({ ...defaultSearch(profile, home), departureWindowMin: 90 }),
  });

  if (!isVerified) return null;
  if (places.isPending || (home && suggestions.isPending)) return <RideCardSkeleton />;

  if (!home) {
    return (
      <Card className="p-5">
        <h2 className="font-display text-base font-bold">Rides for your usual commute</h2>
        <p className="mt-1 text-sm text-muted-foreground">Save your home as a place in Settings and we’ll show tomorrow’s best rides to campus right here.</p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/settings#places">Add home place</Link>
        </Button>
      </Card>
    );
  }

  const matches = suggestions.data?.matches.slice(0, 2) ?? [];
  return (
    <section aria-labelledby="suggested-heading">
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <h2 id="suggested-heading" className="font-display text-lg font-bold tracking-tight">
            Suggested for your commute
          </h2>
          <p className="text-sm text-muted-foreground">From {home.name} to campus</p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link to="/find-ride">
            Search more <ArrowRight />
          </Link>
        </Button>
      </div>
      {matches.length === 0 ? (
        <Card className="p-5 text-sm text-muted-foreground">No close matches for tomorrow yet. Try widening your window on the Find a ride page, or offer your own seat.</Card>
      ) : (
        <div className="space-y-4">
          {matches.map((match, index) => (
            <RideCard key={match.ride.id} ride={match.ride} match={match} index={index} />
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------------------------------------ notifications */

export function RecentNotifications() {
  const api = useApi();
  const { isAdmin } = useAuth();
  const { data, isPending } = useQuery({
    queryKey: [...qk.notifications, 'recent'],
    queryFn: () => api.notifications.list({ page: 1, pageSize: 4 }),
  });
  return (
    <Card>
      <div className="flex items-center justify-between px-5 pb-1 pt-4">
        <h2 className="font-display text-base font-bold">Recent activity</h2>
        <Button asChild variant="ghost" size="sm">
          <Link to="/notifications">View all</Link>
        </Button>
      </div>
      <div className="p-2">
        {isPending && <div className="skeleton m-3 h-24" aria-hidden="true" />}
        {data && data.items.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">You’re all caught up.</p>}
        {data?.items.map((item) => (
          <NotificationItem key={item.id} notification={item} isAdmin={isAdmin} compact />
        ))}
      </div>
    </Card>
  );
}

/* ----------------------------------------------------------------- weekly chart */

export function WeeklyRides({ weekly }: { weekly: TimeSeriesPoint[] }) {
  const max = Math.max(1, ...weekly.map((point) => point.value));
  return (
    <Card className="p-5">
      <h2 className="font-display text-base font-bold">Shared rides, last 8 weeks</h2>
      <div className="mt-5 flex h-28 gap-2" role="img" aria-label={`Rides per week: ${weekly.map((p) => `${p.label}: ${p.value}`).join(', ')}`}>
        {weekly.map((point) => (
          <div key={point.label} className="flex flex-1 flex-col items-center gap-1.5">
            <div className="flex w-full flex-1 items-end">
              <div
                className="w-full rounded-t-md bg-brand-500/80 transition-[height] duration-700"
                style={{ height: `${Math.max(point.value > 0 ? 8 : 3, (point.value / max) * 100)}%`, opacity: point.value === 0 ? 0.25 : 1 }}
              />
            </div>
            <span className="text-[10px] font-medium text-muted-foreground tabular-nums">{point.label}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------- completeness */

export function ProfileChecklist() {
  const api = useApi();
  const profile = useProfile();
  const places = useQuery({ queryKey: qk.savedPlaces, queryFn: () => api.safety.listSavedPlaces(), staleTime: 60_000 });
  const contacts = useQuery({ queryKey: qk.emergencyContacts, queryFn: () => api.safety.listEmergencyContacts(), staleTime: 60_000 });

  if (places.isPending || contacts.isPending) return null;
  const items = [
    { label: 'Verify your campus account', done: profile.verificationStatus === 'verified', to: '/verify' },
    { label: 'Add your department and phone', done: Boolean(profile.department && profile.phone), to: '/profile' },
    { label: 'Save your home place', done: (places.data ?? []).some((p) => p.label.toLowerCase() === 'home'), to: '/settings#places' },
    { label: 'Add an emergency contact', done: (contacts.data ?? []).length > 0, to: '/settings#emergency' },
  ];
  const done = items.filter((item) => item.done).length;
  if (done === items.length) return null;

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-bold">Finish setting up</h2>
        <span className="text-xs font-semibold tabular-nums text-muted-foreground">
          {done}/{items.length}
        </span>
      </div>
      <Progress value={(done / items.length) * 100} className="mt-3" label="Profile completeness" />
      <ul className="mt-4 space-y-1.5">
        {items.map((item) => (
          <li key={item.label}>
            <Link to={item.to} className="flex items-center gap-3 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-muted">
              {item.done ? (
                <span className="inline-flex size-5 items-center justify-center rounded-full bg-brand-600 text-white">
                  <Check className="size-3" strokeWidth={3} aria-hidden="true" />
                </span>
              ) : (
                <CircleDashed className="size-5 text-ink-300" aria-hidden="true" />
              )}
              <span className={cn(item.done && 'text-muted-foreground line-through')}>{item.label}</span>
              {!item.done && <ArrowRight className="ml-auto size-4 text-ink-300" aria-hidden="true" />}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

