import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, ClipboardList, Hourglass, Inbox } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApi } from '@/app/providers';
import { StatsCard, Segmented } from '@/components/common/layout-bits';
import { ErrorState, StatsGridSkeleton } from '@/components/ui/states';
import { AXIS, CHART_COLORS, ChartCard, ChartTooltip, GRID } from '@/features/admin/charts';
import { qk } from '@/hooks/queryKeys';
import type { ApplicationStats } from '@/types/domain';

type Grain = 'daily' | 'weekly';

const MARGIN = { top: 8, right: 8, bottom: 0, left: -18 };

const shortDate = (iso: string) => {
  const [, month, day] = iso.split('-').map(Number) as [number, number, number];
  return new Date(2000, month - 1, day).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

/** Average processing time reads better in days once it passes two days. */
export function formatProcessingTime(hours: number | null): string {
  if (hours === null) return '—';
  return hours < 48 ? `${hours.toFixed(1)} h` : `${(hours / 24).toFixed(1)} days`;
}

/** Daily points as they are, or summed into weeks that end today. */
export function bucketTrend(trend: ApplicationStats['trend'], grain: Grain): Array<{ label: string; submitted: number; approved: number }> {
  if (grain === 'daily') return trend.map((point) => ({ label: shortDate(point.date), submitted: point.submitted, approved: point.approved }));
  const weeks: Array<{ label: string; submitted: number; approved: number }> = [];
  for (let end = trend.length; end > 0; end -= 7) {
    const slice = trend.slice(Math.max(0, end - 7), end);
    weeks.unshift({
      label: `${shortDate(slice[0]!.date)}–${shortDate(slice[slice.length - 1]!.date)}`,
      submitted: slice.reduce((sum, point) => sum + point.submitted, 0),
      approved: slice.reduce((sum, point) => sum + point.approved, 0),
    });
  }
  return weeks;
}

/** Queue health at a glance: how many, how fast, how many get approved — plus the trend. */
export function ApplicationStatsPanel() {
  const api = useApi();
  const reduce = useReducedMotion();
  const [grain, setGrain] = useState<Grain>('daily');
  const { data, isPending, isError, refetch } = useQuery({ queryKey: qk.admin.applicationStats, queryFn: () => api.admin.getApplicationStats(), staleTime: 30_000 });
  const series = useMemo(() => (data ? bucketTrend(data.trend, grain) : []), [data, grain]);

  if (isPending) return <StatsGridSkeleton count={4} />;
  if (isError) return <ErrorState onRetry={() => void refetch()} />;

  return (
    <section aria-labelledby="application-metrics" className="space-y-4">
      <h2 id="application-metrics" className="font-display text-base font-bold tracking-tight">
        ID-review applications
      </h2>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatsCard icon={ClipboardList} label="Total applications" value={data.total} hint={`${data.approved} approved · ${data.rejected} sent back`} />
        <StatsCard icon={Inbox} tone="saffron" label="Pending queue" value={data.pending} hint={`${data.underReview} under review now`} />
        <StatsCard
          icon={BadgeCheck}
          label="Approval rate"
          value={data.approvalRate ?? 0}
          format={(value) => (data.approvalRate === null ? '—' : `${value.toFixed(value % 1 === 0 ? 0 : 1)}%`)}
          hint={data.approvalRate === null ? 'Nothing decided yet' : 'of decided applications'}
        />
        <StatsCard
          icon={Hourglass}
          tone="blue"
          label="Average processing time"
          value={data.avgProcessingHours ?? 0}
          format={(value) => formatProcessingTime(data.avgProcessingHours === null ? null : value)}
          hint={data.avgProcessingHours === null ? 'No approvals yet' : 'submission → approval'}
        />
      </div>

      <ChartCard
        title="Application volume"
        description={grain === 'daily' ? 'Submissions and approvals per day, last 30 days' : 'Submissions and approvals per week, last 30 days'}
        legend={[
          { label: 'Submitted', color: CHART_COLORS.primary },
          { label: 'Approved', color: CHART_COLORS.secondary },
        ]}
        table={{ headers: [grain === 'daily' ? 'Day' : 'Week', 'Submitted', 'Approved'], rows: series.map((point) => [point.label, point.submitted, point.approved]) }}
        action={
          <Segmented
            ariaLabel="Group by"
            size="sm"
            value={grain}
            onChange={setGrain}
            options={[
              { value: 'daily', label: 'Daily' },
              { value: 'weekly', label: 'Weekly' },
            ]}
          />
        }
      >
        <ResponsiveContainer width="100%" height={240}>
          <LineChart data={series} margin={MARGIN}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval={grain === 'daily' ? 4 : 0} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} width={40} />
            <Tooltip content={(props) => <ChartTooltip active={props.active} payload={props.payload} label={props.label} />} cursor={{ stroke: '#a6b2b8', strokeWidth: 1 }} />
            <Line type="monotone" dataKey="submitted" name="Submitted" stroke={CHART_COLORS.primary} strokeWidth={2} dot={grain === 'weekly'} isAnimationActive={!reduce} animationDuration={800} />
            <Line type="monotone" dataKey="approved" name="Approved" stroke={CHART_COLORS.secondary} strokeWidth={2} dot={grain === 'weekly'} isAnimationActive={!reduce} animationDuration={800} />
          </LineChart>
        </ResponsiveContainer>
      </ChartCard>
    </section>
  );
}
