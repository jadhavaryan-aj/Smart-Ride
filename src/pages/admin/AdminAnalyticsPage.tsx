import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useApi } from '@/app/providers';
import { MapCard } from '@/components/maps/MapCard';
import { ErrorState, MapPlaceholder, StatsGridSkeleton } from '@/components/ui/states';
import { ApplicationStatsPanel } from '@/features/admin/applications/ApplicationStatsPanel';
import { CompletionCard, PeakTimesChart, PopularRoutesChart, RidesOverTimeChart, UserGrowthChart } from '@/features/admin/charts';
import { qk } from '@/hooks/queryKeys';
import { useDocumentTitle } from '@/hooks/utility';
import { campusConfig } from '@/config/campus';
import { DENSITY_MIN_RIDES } from '@/lib/analytics';
import { formatDateTime } from '@/lib/time';

export default function AdminAnalyticsPage() {
  useDocumentTitle('Admin · Analytics');
  const api = useApi();
  const { data, isPending, isError, refetch } = useQuery({ queryKey: qk.admin.analytics, queryFn: () => api.admin.getAnalytics(), staleTime: 30_000 });

  if (isPending) {
    return (
      <div className="space-y-6">
        <StatsGridSkeleton count={4} />
        <MapPlaceholder />
      </div>
    );
  }
  if (isError) return <ErrorState onRetry={() => void refetch()} />;

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">Generated {formatDateTime(data.generatedAt)}. CO₂ figures are estimates from the transparent model in Settings → “How is this calculated?”.</p>
      <ApplicationStatsPanel />
      <div className="grid gap-6 xl:grid-cols-2">
        <RidesOverTimeChart data={data.ridesOverTime} />
        <UserGrowthChart data={data.userGrowth} />
        <PopularRoutesChart data={data.popularRoutes} />
        <PeakTimesChart data={data.peakDepartureTimes} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <MapCard
          title="Anonymised ride density"
          subtitle="Ride start areas, last 60 days"
          markers={[{ id: 'campus', position: campusConfig.collegeLocation, kind: 'destination', label: campusConfig.collegeShortName }]}
          density={data.density}
          showLandmarks={false}
          aspectClassName="aspect-[16/10]"
          ariaLabel={`Heat map of ride start areas. ${data.density.length} areas shown.`}
          footer={
            <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden="true" />
              Locations are rounded to a ~1 km grid and areas with fewer than {DENSITY_MIN_RIDES} rides are hidden, so no individual’s start point can be identified.
            </p>
          }
        />
        <CompletionCard completed={data.completion.completed} cancelled={data.completion.cancelled} rate={data.completion.rate} />
      </div>
    </div>
  );
}
