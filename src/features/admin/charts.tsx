import { useReducedMotion } from 'motion/react';
import { Table2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/primitives';
import type { TimeSeriesPoint } from '@/types/domain';
import { cn } from '@/utils/cn';

/**
 * Chart palette, validated for colour-blind separation and contrast on the card surface.
 * Series are assigned in this fixed order — never cycled.
 */
export const CHART_COLORS = { primary: '#0E8562', secondary: '#D97706', tertiary: '#2563EB', muted: '#A6B2B8' } as const;

export const GRID = '#e6eaec';
export const AXIS = { fontSize: 11, fill: '#5a6a73' } as const;

interface ChartCardProps {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  /** Accessible alternative to the plot. */
  table: { headers: string[]; rows: Array<Array<string | number>> };
  legend?: Array<{ label: string; color: string }>;
  action?: ReactNode;
}

export function ChartCard({ title, description, children, className, table, legend, action }: ChartCardProps) {
  const [showTable, setShowTable] = useState(false);
  return (
    <Card className={cn('p-5', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold tracking-tight">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
        </div>
        <div className="flex items-center gap-2">
          {action}
          <Button variant="ghost" size="sm" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable}>
            <Table2 /> {showTable ? 'Chart' : 'Table'}
          </Button>
        </div>
      </div>
      {legend && legend.length > 1 && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1" aria-label="Legend">
          {legend.map((item) => (
            <li key={item.label} className="flex items-center gap-1.5 text-xs font-medium text-ink-600">
              <span className="size-2.5 rounded-sm" style={{ background: item.color }} aria-hidden="true" />
              {item.label}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4">
        {showTable ? (
          <div className="max-h-72 overflow-auto rounded-lg border">
            <table className="w-full text-left text-[13px]">
              <caption className="sr-only">{title} data</caption>
              <thead className="sticky top-0 bg-muted text-xs text-ink-600">
                <tr>
                  {table.headers.map((header) => (
                    <th key={header} scope="col" className="px-3 py-2 font-semibold">
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {table.rows.map((row, index) => (
                  <tr key={index}>
                    {row.map((cell, i) => (
                      <td key={i} className={cn('px-3 py-1.5', i > 0 && 'tabular-nums')}>
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div role="img" aria-label={`${title}. ${description ?? ''} Use the Table button for the underlying data.`}>
            {children}
          </div>
        )}
      </div>
    </Card>
  );
}

interface TooltipEntry {
  dataKey?: unknown;
  name?: unknown;
  value?: unknown;
  color?: string;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: readonly TooltipEntry[];
  label?: unknown;
  unit?: string;
}

export function ChartTooltip({ active, payload, label, unit = '' }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-card px-3 py-2 text-xs shadow-raised">
      <p className="mb-1 font-semibold text-ink-900">{String(label ?? '')}</p>
      {payload.map((entry) => (
        <p key={String(entry.dataKey)} className="flex items-center gap-2 text-ink-600">
          <span className="size-2 rounded-full" style={{ background: entry.color ?? CHART_COLORS.primary }} aria-hidden="true" />
          {String(entry.name ?? '')}: <span className="font-bold tabular-nums text-ink-900">{String(entry.value ?? '')}{unit}</span>
        </p>
      ))}
    </div>
  );
}

const margin = { top: 8, right: 8, bottom: 0, left: -18 };

export function RidesOverTimeChart({ data, height = 260 }: { data: TimeSeriesPoint[]; height?: number }) {
  const reduce = useReducedMotion();
  return (
    <ChartCard
      title="Rides over time"
      description="Rides per day, last 30 days"
      legend={[
        { label: 'Scheduled or completed', color: CHART_COLORS.primary },
        { label: 'Completed', color: CHART_COLORS.secondary },
      ]}
      table={{ headers: ['Day', 'Rides', 'Completed'], rows: data.map((d) => [d.label, d.value, d.secondary ?? 0]) }}
    >
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={data} margin={margin}>
          <defs>
            <linearGradient id="ridesFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART_COLORS.primary} stopOpacity={0.22} />
              <stop offset="100%" stopColor={CHART_COLORS.primary} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval={4} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} width={40} />
          <Tooltip content={(props) => <ChartTooltip active={props.active} payload={props.payload} label={props.label} />} cursor={{ stroke: '#a6b2b8', strokeWidth: 1 }} />
          <Area type="monotone" dataKey="value" name="Rides" stroke={CHART_COLORS.primary} strokeWidth={2} fill="url(#ridesFill)" isAnimationActive={!reduce} animationDuration={900} activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} />
          <Area type="monotone" dataKey="secondary" name="Completed" stroke={CHART_COLORS.secondary} strokeWidth={2} fill="none" isAnimationActive={!reduce} animationDuration={900} activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function PopularRoutesChart({ data, height = 280 }: { data: TimeSeriesPoint[]; height?: number }) {
  const reduce = useReducedMotion();
  return (
    <ChartCard title="Popular routes" description="Rides by route" table={{ headers: ['Route', 'Rides'], rows: data.map((d) => [d.label, d.value]) }}>
      <ResponsiveContainer width="100%" height={Math.max(height, data.length * 38 + 20)}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 28, bottom: 0, left: 0 }} barCategoryGap={10}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
          <YAxis type="category" dataKey="label" tick={{ ...AXIS, fill: '#334048' }} tickLine={false} axisLine={false} width={150} />
          <Tooltip content={(props) => <ChartTooltip active={props.active} payload={props.payload} label={props.label} unit=" rides" />} cursor={{ fill: 'rgba(14,133,98,0.06)' }} />
          <Bar dataKey="value" name="Rides" fill={CHART_COLORS.primary} radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={!reduce} animationDuration={800} label={{ position: 'right', fontSize: 11, fill: '#334048', fontWeight: 600 }} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function PeakTimesChart({ data, height = 240 }: { data: TimeSeriesPoint[]; height?: number }) {
  const reduce = useReducedMotion();
  const peak = Math.max(...data.map((d) => d.value));
  return (
    <ChartCard title="Peak departure times" description="Rides by departure hour — darkest bar is the busiest hour" table={{ headers: ['Hour', 'Rides'], rows: data.map((d) => [d.label, d.value]) }}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} margin={margin} barCategoryGap={4}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval={1} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} width={40} />
          <Tooltip content={(props) => <ChartTooltip active={props.active} payload={props.payload} label={props.label} unit=" rides" />} cursor={{ fill: 'rgba(14,133,98,0.06)' }} />
          <Bar dataKey="value" name="Rides" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={!reduce} animationDuration={800}>
            {data.map((entry) => (
              <Cell key={entry.label} fill={entry.value === peak ? '#0D6B52' : '#6fd9b1'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function UserGrowthChart({ data, height = 240 }: { data: TimeSeriesPoint[]; height?: number }) {
  const reduce = useReducedMotion();
  return (
    <ChartCard title="User growth" description="Total members, weekly, last 12 weeks" table={{ headers: ['Week of', 'Members'], rows: data.map((d) => [d.label, d.value]) }}>
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={data} margin={margin}>
          <defs>
            <linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={CHART_COLORS.tertiary} stopOpacity={0.2} />
              <stop offset="100%" stopColor={CHART_COLORS.tertiary} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} interval={1} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} width={40} />
          <Tooltip content={(props) => <ChartTooltip active={props.active} payload={props.payload} label={props.label} />} cursor={{ stroke: '#a6b2b8', strokeWidth: 1 }} />
          <Area type="monotone" dataKey="value" name="Members" stroke={CHART_COLORS.tertiary} strokeWidth={2} fill="url(#growthFill)" isAnimationActive={!reduce} animationDuration={900} activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function CompletionCard({ completed, cancelled, rate }: { completed: number; cancelled: number; rate: number }) {
  const total = Math.max(1, completed + cancelled);
  return (
    <ChartCard
      title="Ride completion rate"
      description="Finished rides that were completed rather than cancelled"
      table={{ headers: ['Outcome', 'Rides'], rows: [['Completed', completed], ['Cancelled', cancelled]] }}
    >
      <p className="font-display text-5xl font-extrabold tracking-tight tabular-nums text-ink-900">
        {rate}
        <span className="text-2xl font-bold text-ink-500">%</span>
      </p>
      <div className="mt-5 flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        <div className="rounded-l-full" style={{ width: `${(completed / total) * 100}%`, background: CHART_COLORS.primary }} />
        <div className="rounded-r-full" style={{ width: `${(cancelled / total) * 100}%`, background: CHART_COLORS.muted }} />
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
        <div>
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-2.5 rounded-sm" style={{ background: CHART_COLORS.primary }} aria-hidden="true" /> Completed
          </dt>
          <dd className="mt-0.5 font-display text-lg font-bold tabular-nums">{completed}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-2.5 rounded-sm" style={{ background: CHART_COLORS.muted }} aria-hidden="true" /> Cancelled
          </dt>
          <dd className="mt-0.5 font-display text-lg font-bold tabular-nums">{cancelled}</dd>
        </div>
      </dl>
    </ChartCard>
  );
}
