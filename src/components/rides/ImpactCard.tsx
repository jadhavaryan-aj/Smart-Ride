import { Info, Leaf, Route as RouteIcon, Users } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { impactConfig } from '@/config/rules';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/menus';
import { Skeleton } from '@/components/ui/primitives';
import { useCountUp } from '@/hooks/utility';
import { cn } from '@/utils/cn';
import { formatNumber } from '@/utils/format';

interface ImpactValues {
  sharedRides: number;
  co2AvoidedKg: number;
  vehiclesAvoided: number;
  distanceSharedKm?: number;
}

interface ImpactCardProps {
  impact?: ImpactValues;
  loading?: boolean;
  /** Marks the card as illustrative (landing page) rather than the viewer's own numbers. */
  example?: boolean;
  className?: string;
}

function Metric({ icon: Icon, value, label, format }: { icon: typeof Leaf; value: number; label: string; format: (n: number) => string }) {
  const animated = useCountUp(value, 1.1);
  return (
    <div>
      <Icon className="mb-3 size-5 text-brand-300" aria-hidden="true" />
      <p className="font-display text-3xl font-extrabold tabular-nums leading-none tracking-tight text-white md:text-[2rem]">
        <span className="sr-only">{format(value)}</span>
        <span aria-hidden="true">{format(animated)}</span>
      </p>
      <p className="mt-2 text-[13px] font-medium text-white/65">{label}</p>
    </div>
  );
}

export function MethodologyPopover({ light }: { light?: boolean }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            light ? 'bg-white/10 text-white/80 hover:bg-white/15' : 'bg-muted text-ink-600 hover:bg-ink-100',
          )}
        >
          <Info className="size-3" aria-hidden="true" />
          How is this calculated?
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 text-sm">
        <p className="font-display font-bold">Transparent estimates</p>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{impactConfig.methodology}</p>
        <ul className="mt-3 space-y-1 text-[13px]">
          <li className="flex justify-between gap-3">
            <span className="text-muted-foreground">Car CO₂ factor</span>
            <span className="font-semibold tabular-nums">{impactConfig.emissionFactorKgPerKm.car} kg/km</span>
          </li>
          <li className="flex justify-between gap-3">
            <span className="text-muted-foreground">Bike CO₂ factor</span>
            <span className="font-semibold tabular-nums">{impactConfig.emissionFactorKgPerKm.bike} kg/km</span>
          </li>
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** "YOUR SMARTRIDE IMPACT" — every figure is an estimate and labelled as one. */
export function ImpactCard({ impact, loading, example, className }: ImpactCardProps) {
  const reduce = useReducedMotion();
  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      aria-label={example ? 'Example SmartRide impact' : 'Your SmartRide impact'}
      className={cn('relative overflow-hidden rounded-2xl bg-brand-950 p-6 text-white shadow-raised md:p-7', className)}
    >
      <svg aria-hidden="true" className="pointer-events-none absolute -right-10 -top-6 h-48 w-72 text-brand-700/40" viewBox="0 0 288 192" fill="none">
        <path d="M10 170C70 170 70 96 140 96S214 24 280 24" stroke="currentColor" strokeWidth="14" strokeLinecap="round" />
        <circle cx="10" cy="170" r="12" fill="currentColor" />
        <circle cx="280" cy="24" r="12" fill="#FFB020" opacity="0.8" />
      </svg>

      <div className="relative flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-brand-300">{example ? 'Example impact' : 'Your SmartRide impact'}</p>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-saffron-400/15 px-2.5 py-1 text-[11px] font-semibold text-saffron-300 ring-1 ring-inset ring-saffron-300/30">Estimates</span>
          <MethodologyPopover light />
        </div>
      </div>

      {loading || !impact ? (
        <div className="relative mt-8 grid grid-cols-3 gap-4" role="status" aria-label="Loading impact">
          {[0, 1, 2].map((i) => (
            <div key={i} className="space-y-3">
              <Skeleton className="size-5 bg-white/15" />
              <Skeleton className="h-8 w-20 bg-white/15" />
              <Skeleton className="h-3 w-24 bg-white/10" />
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="relative mt-8 grid grid-cols-1 gap-6 sm:grid-cols-3">
            <Metric icon={Users} value={impact.sharedRides} label="shared rides" format={formatNumber} />
            <Metric icon={RouteIcon} value={impact.vehiclesAvoided} label="vehicle trips avoided" format={formatNumber} />
            <Metric icon={Leaf} value={impact.co2AvoidedKg} label="kg CO₂ avoided (estimate)" format={(n) => formatNumber(n)} />
          </div>
          {impact.distanceSharedKm !== undefined && (
            <p className="relative mt-6 border-t border-white/10 pt-4 text-xs text-white/60">{formatNumber(impact.distanceSharedKm)} km shared</p>
          )}
        </>
      )}
    </motion.section>
  );
}
