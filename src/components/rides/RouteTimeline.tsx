import { addMinutes, formatTime } from '@/lib/time';
import type { RideStop } from '@/types/domain';
import { cn } from '@/utils/cn';

interface RouteTimelineProps {
  stops: readonly RideStop[];
  departAt: string;
  /** Name of the stop to flag as "Your pickup". */
  pickupName?: string;
  dropoffName?: string;
  /** Collapse middle stops into "+N stops" (compact cards). */
  collapse?: boolean;
  showTimes?: boolean;
  className?: string;
}

/** Vertical origin → stops → destination, with ETA at every stop. */
export function RouteTimeline({ stops, departAt, pickupName, dropoffName, collapse, showTimes = true, className }: RouteTimelineProps) {
  const middle = stops.slice(1, -1);
  const hidden = collapse && middle.length > 1 && !middle.some((stop) => stop.name === pickupName);
  const visible = hidden ? [stops[0]!, stops[stops.length - 1]!] : stops;

  return (
    <ol className={cn('relative', className)} aria-label="Route stops">
      {visible.map((stop, index) => {
        const first = index === 0;
        const last = index === visible.length - 1;
        const isPickup = pickupName !== undefined && stop.name === pickupName && !first;
        const isDropoff = dropoffName !== undefined && stop.name === dropoffName && !first && last;
        const eta = formatTime(addMinutes(departAt, stop.etaOffsetMin));
        return (
          <li key={stop.id} className="relative flex gap-3 pb-4 last:pb-0">
            <div className="relative flex w-4 shrink-0 flex-col items-center">
              <span
                aria-hidden="true"
                className={cn(
                  'z-10 mt-1 block rounded-full',
                  first && 'size-3.5 border-[3px] border-brand-700 bg-card',
                  last && 'size-3.5 border-[3px] border-saffron-400 bg-ink-900',
                  !first && !last && 'size-2.5 border-2 border-ink-400 bg-card',
                  isPickup && 'border-brand-600 bg-brand-600 ring-4 ring-brand-100',
                )}
              />
              {!last && <span aria-hidden="true" className="absolute top-4 h-[calc(100%-0.25rem)] w-0.5 bg-gradient-to-b from-brand-300 to-ink-200" />}
            </div>
            <div className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
              <div className="min-w-0">
                <p className={cn('truncate text-[15px] leading-tight', first || last ? 'font-semibold text-ink-900' : 'font-medium text-ink-700')}>
                  {stop.name}
                </p>
                {(isPickup || isDropoff) && (
                  <p className="mt-0.5 text-[11px] font-bold uppercase tracking-wide text-brand-700">{isPickup ? 'Your pickup' : 'Your drop-off'}</p>
                )}
                {hidden && first && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    +{middle.length} stop{middle.length === 1 ? '' : 's'}: {middle.map((s) => s.name.replace(/ (Metro|Railway) Station| X Roads/, '')).join(', ')}
                  </p>
                )}
              </div>
              {showTimes && (
                <p className="shrink-0 font-display text-sm font-bold tabular-nums text-ink-700">
                  {last ? <span className="font-medium text-muted-foreground">~</span> : null}
                  {eta}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
