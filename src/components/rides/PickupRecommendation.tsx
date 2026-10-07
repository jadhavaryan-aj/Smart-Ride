import { Check, Footprints, MapPin, Timer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDistance } from '@/lib/geo';
import type { PickupAnalysis } from '@/types/matching';
import { cn } from '@/utils/cn';

export type PickupChoice = 'recommended' | 'custom';

interface PickupRecommendationProps {
  analysis: PickupAnalysis;
  passengerPlaceName: string;
  choice: PickupChoice;
  onChoose: (choice: PickupChoice) => void;
  className?: string;
}

/**
 * Smart pickup point: when the passenger is away from the driver's route, offer a nearby stop with the
 * walking distance and the driver detour it saves — or let them keep their own location.
 */
export function PickupRecommendation({ analysis, passengerPlaceName, choice, onChoose, className }: PickupRecommendationProps) {
  const { suggestion } = analysis;

  if (analysis.onRoute || !suggestion) {
    return (
      <div className={cn('rounded-xl border bg-card p-4', className)}>
        <div className="flex items-start gap-3">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
            <MapPin className="size-[18px]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold">{analysis.onRoute ? 'Your pickup is on the driver’s route' : 'Pickup at your location'}</p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              {analysis.onRoute
                ? `${passengerPlaceName} is within ${formatDistance(Math.max(analysis.offRouteMeters, 50))} of the path — no detour needed.`
                : `${passengerPlaceName} is ${formatDistance(analysis.offRouteMeters)} from the route. The driver would detour about ${analysis.customDetourMin} min; they can accept or decline.`}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const recommended = choice === 'recommended';
  return (
    <div className={cn('overflow-hidden rounded-xl border-2 bg-card transition-colors', recommended ? 'border-brand-500' : 'border-border', className)}>
      <div className="flex items-center justify-between gap-2 bg-brand-50 px-4 py-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-800">Recommended pickup</p>
        {recommended && (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-800">
            <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> Selected
          </span>
        )}
      </div>
      <div className="p-4">
        <p className="font-display text-lg font-bold leading-tight">{suggestion.point.name}</p>
        <dl className="mt-3 grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-muted/60 p-3">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Footprints className="size-3.5" aria-hidden="true" /> Passenger walking distance
            </dt>
            <dd className="mt-1 font-display text-lg font-extrabold tabular-nums">{formatDistance(suggestion.walkingMeters)}</dd>
            <dd className="text-xs text-muted-foreground">about {suggestion.walkingMinutes} min</dd>
          </div>
          <div className="rounded-lg bg-muted/60 p-3">
            <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Timer className="size-3.5" aria-hidden="true" /> Driver detour
            </dt>
            <dd className="mt-1 font-display text-lg font-extrabold tabular-nums">
              {suggestion.driverDetourMin === 0 ? 'None' : `${suggestion.driverDetourMin} minute${suggestion.driverDetourMin === 1 ? '' : 's'}`}
            </dd>
            <dd className="text-xs text-muted-foreground">vs. {analysis.customDetourMin} min from your location</dd>
          </div>
        </dl>
        <p className="mt-3 text-[13px] text-muted-foreground">{suggestion.reason}</p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Button className="flex-1" variant={recommended ? 'default' : 'outline'} onClick={() => onChoose('recommended')} aria-pressed={recommended}>
            {recommended && <Check />} Choose this pickup
          </Button>
          <Button className="flex-1" variant={recommended ? 'outline' : 'default'} onClick={() => onChoose('custom')} aria-pressed={!recommended}>
            {!recommended && <Check />} Choose my location
          </Button>
        </div>
        {!recommended && (
          <p className="mt-2.5 text-xs text-muted-foreground">
            Using {passengerPlaceName}: the driver detours about {analysis.customDetourMin} min to reach you.
          </p>
        )}
      </div>
    </div>
  );
}
