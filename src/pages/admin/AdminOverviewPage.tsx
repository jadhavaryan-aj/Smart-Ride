import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, Ban, CheckCircle2, Flag, Leaf, Radio, Route as RouteIcon, Star, UserRoundCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApi } from '@/app/providers';
import { StatsCard } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/primitives';
import { ErrorState, StatsGridSkeleton } from '@/components/ui/states';
import { ApplicationStatsPanel } from '@/features/admin/applications/ApplicationStatsPanel';
import { PopularRoutesChart, RidesOverTimeChart } from '@/features/admin/charts';
import { qk } from '@/hooks/queryKeys';
import { useDocumentTitle } from '@/hooks/utility';

export default function AdminOverviewPage() {
  useDocumentTitle('Admin · Overview');
  const api = useApi();
  const { data, isPending, isError, refetch } = useQuery({ queryKey: qk.admin.analytics, queryFn: () => api.admin.getAnalytics(), staleTime: 30_000 });

  if (isPending) return <StatsGridSkeleton count={8} />;
  if (isError) return <ErrorState onRetry={() => void refetch()} />;
  const m = data.metrics;

  return (
    <div className="space-y-6">
      {(m.pendingVerifications > 0 || m.openReports > 0) && (
        <Card className="flex flex-col gap-4 border-saffron-300 bg-saffron-50/60 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-saffron-700">Needs attention</h2>
            <p className="mt-1 text-sm text-saffron-700">
              {m.pendingVerifications > 0 && `${m.pendingVerifications} verification${m.pendingVerifications === 1 ? '' : 's'} awaiting manual review`}
              {m.pendingVerifications > 0 && m.openReports > 0 && ' · '}
              {m.openReports > 0 && `${m.openReports} open report${m.openReports === 1 ? '' : 's'}`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {m.pendingVerifications > 0 && (
              <Button asChild variant="outline" className="bg-card">
                <Link to="/admin/applications?stage=submitted">Review applications</Link>
              </Button>
            )}
            {m.openReports > 0 && (
              <Button asChild variant="accent">
                <Link to="/admin/reports">Open reports</Link>
              </Button>
            )}
          </div>
        </Card>
      )}

      <section aria-label="Key metrics" className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatsCard icon={UserRoundCheck} label="Verified users" value={m.verifiedUsers} hint={`of ${m.totalUsers} members`} />
        <StatsCard icon={Radio} tone="blue" label="Active rides" value={m.activeRides} hint={`${m.scheduledRides} scheduled`} />
        <StatsCard icon={CheckCircle2} label="Completed rides" value={m.completedRides} />
        <StatsCard icon={Ban} tone="neutral" label="Cancelled rides" value={m.cancelledRides} />
        <StatsCard icon={Star} tone="saffron" label="Average rating" value={m.averageRating} decimals={2} />
        <StatsCard icon={RouteIcon} tone="blue" label="Vehicle trips avoided" value={m.vehicleTripsAvoided} hint="Estimate" />
        <StatsCard icon={Leaf} label="Estimated CO₂ avoided" value={m.co2AvoidedKg} suffix=" kg" hint="Estimate" />
        <StatsCard icon={Flag} tone="rose" label="Reported incidents" value={m.openReports} hint="open or under review" />
      </section>

      <ApplicationStatsPanel />

      <div className="grid gap-6 xl:grid-cols-2">
        <RidesOverTimeChart data={data.ridesOverTime} />
        <PopularRoutesChart data={data.popularRoutes} />
      </div>
      <div className="flex justify-end">
        <Button asChild variant="outline">
          <Link to="/admin/analytics">
            <BadgeCheck /> Full analytics
          </Link>
        </Button>
      </div>
    </div>
  );
}
