import { useQuery } from '@tanstack/react-query';
import { Car, CheckCircle2, ShieldAlert, Star, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApi, useAuth, useProfile } from '@/app/providers';
import { PageContainer, PageHeader, StatsCard } from '@/components/common/layout-bits';
import { ImpactCard } from '@/components/rides/ImpactCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/primitives';
import { ErrorState } from '@/components/ui/states';
import { NextRideCard, ProfileChecklist, RecentNotifications, SuggestedRides, WeeklyRides } from '@/features/dashboard/DashboardParts';
import { PendingRatings } from '@/features/ratings/RatingDialog';
import { RequestRow } from '@/features/requests/RequestRow';
import { qk } from '@/hooks/queryKeys';
import { useDocumentTitle } from '@/hooks/utility';
import { firstName } from '@/utils/format';

const NO_IMPACT = { sharedRides: 0, co2AvoidedKg: 0, vehiclesAvoided: 0, distanceSharedKm: 0 };

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return 'Hello';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function DashboardPage() {
  useDocumentTitle('Dashboard');
  const api = useApi();
  const profile = useProfile();
  const { isVerified } = useAuth();

  const incoming = useQuery({ queryKey: qk.incomingRequests, queryFn: () => api.requests.listIncoming(), enabled: isVerified });
  const impact = useQuery({ queryKey: qk.impact, queryFn: () => api.profiles.getImpact(), enabled: isVerified });

  return (
    <PageContainer>
      <PageHeader
        eyebrow={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
        title={`${greeting()}, ${firstName(profile.fullName)}`}
        description="Here’s what’s happening with your rides."
        actions={
          <>
            <Button asChild>
              <Link to="/find-ride">Find a ride</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/offer-ride">Offer a ride</Link>
            </Button>
          </>
        }
      />

      {!isVerified && (
        <Card className="mb-6 flex flex-col gap-4 border-saffron-300 bg-saffron-50/70 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-saffron-100 text-saffron-700">
              <ShieldAlert className="size-5" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display font-bold text-saffron-700">
                {profile.verificationStatus === 'rejected' ? 'Your verification needs attention' : 'Verify your campus account to start riding'}
              </p>
              <p className="text-sm text-saffron-700">It only takes a minute. Until then you can set up your profile but not find or offer rides.</p>
            </div>
          </div>
          <Button asChild variant="accent" className="shrink-0">
            <Link to="/verify">{profile.verificationStatus === 'rejected' ? 'Review verification' : 'Verify now'}</Link>
          </Button>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <PendingRatings />
          {isVerified && <NextRideCard />}

          {incoming.isError && <ErrorState compact onRetry={() => void incoming.refetch()} />}
          {incoming.data && incoming.data.length > 0 && (
            <section aria-labelledby="requests-heading">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h2 id="requests-heading" className="font-display text-lg font-bold tracking-tight">
                  Passenger requests <span className="ml-1 rounded-full bg-saffron-400 px-2 py-0.5 align-middle text-xs font-bold text-ink-900">{incoming.data.length}</span>
                </h2>
              </div>
              <div className="space-y-3">
                {incoming.data.slice(0, 3).map((request) => (
                  <RequestRow key={request.id} request={request} />
                ))}
                {incoming.data.length > 3 && (
                  <Button asChild variant="outline" className="w-full">
                    <Link to="/my-rides">See all {incoming.data.length} requests</Link>
                  </Button>
                )}
              </div>
            </section>
          )}

          <SuggestedRides />
        </div>

        <aside className="min-w-0 space-y-6">
          <ImpactCard impact={impact.data ?? (isVerified ? undefined : NO_IMPACT)} loading={isVerified && impact.isPending} />
          {impact.data && <WeeklyRides weekly={impact.data.weekly} />}
          <div className="grid grid-cols-2 gap-4">
            <StatsCard icon={CheckCircle2} label="Completed rides" value={profile.ridesCompleted} />
            <StatsCard icon={Star} tone="saffron" label="Your rating" value={profile.ratingAvg} decimals={1} hint={profile.ratingCount ? `${profile.ratingCount} ratings` : 'No ratings yet'} />
            <StatsCard icon={Car} tone="blue" label="Rides offered" value={profile.ridesOffered} />
            <StatsCard icon={Users} tone="rose" label="Rides joined" value={profile.ridesJoined} />
          </div>
          <ProfileChecklist />
          <RecentNotifications />
        </aside>
      </div>
      <footer className="mt-6 text-center text-xs font-medium text-muted-foreground">
        Powered By <span className="font-display font-bold text-primary">AJ &amp; Co</span>
      </footer>
    </PageContainer>
  );
}
