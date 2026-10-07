import { Lightbulb, SearchX, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Segmented } from '@/components/common/layout-bits';
import { MapCard } from '@/components/maps/MapCard';
import type { MapMarker, MapRoute } from '@/components/maps/MockMap';
import { RideCard } from '@/components/rides/RideCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/primitives';
import { EmptyState } from '@/components/ui/states';
import { rideRoute } from '@/lib/rides';
import { formatDateLabel, formatTime, parseLocalDateTime } from '@/lib/time';
import type { RideMatch, RideSearchQuery, SearchResult } from '@/types/matching';
import { pluralize } from '@/utils/format';

type SortKey = 'best' | 'earliest' | 'rating';

const SORTERS: Record<SortKey, (a: RideMatch, b: RideMatch) => number> = {
  best: (a, b) => b.score - a.score,
  earliest: (a, b) => a.estimatedPickupAt.localeCompare(b.estimatedPickupAt),
  rating: (a, b) => b.ride.driver.ratingAvg - a.ride.driver.ratingAvg || b.score - a.score,
};

interface FixAction {
  label: string;
  apply: (query: RideSearchQuery) => RideSearchQuery;
}

function buildFixes(result: SearchResult, query: RideSearchQuery): FixAction[] {
  const excluded = result.diagnostics.excludedBy;
  const fixes: FixAction[] = [];
  if ((excluded.time ?? 0) > 0 && query.departureWindowMin < 120) {
    const next = Math.min(120, query.departureWindowMin * 2);
    fixes.push({ label: `Widen window to ±${next >= 60 ? `${next / 60} hr` : `${next} min`}`, apply: (q) => ({ ...q, departureWindowMin: next }) });
  }
  if ((excluded.seats ?? 0) > 0 && (query.passengers > 1 || query.minSeats > 1)) {
    fixes.push({ label: 'Search for 1 seat', apply: (q) => ({ ...q, passengers: 1, minSeats: 1 }) });
  }
  if ((excluded.rating ?? 0) > 0 && query.minRating > 0) fixes.push({ label: 'Any driver rating', apply: (q) => ({ ...q, minRating: 0 }) });
  if (((excluded.preferences ?? 0) > 0 || (excluded.gender ?? 0) > 0) && (query.preferences.smoking !== 'any' || query.preferences.vehicle !== 'any' || query.preferences.womenOnly)) {
    fixes.push({ label: 'Clear preference filters', apply: (q) => ({ ...q, preferences: { smoking: 'any', music: 'any', vehicle: 'any', womenOnly: false } }) });
  }
  return fixes;
}

export function NoMatches({ result, query, onApplyFix }: { result: SearchResult; query: RideSearchQuery; onApplyFix: (query: RideSearchQuery) => void }) {
  const fixes = buildFixes(result, query);
  return (
    <Card>
      <EmptyState
        icon={SearchX}
        tone="saffron"
        title="Couldn’t find a close match yet."
        description={
          <>
            <span className="block font-medium text-ink-700">{result.diagnostics.suggestions[0] ?? 'Try expanding your departure window.'}</span>
            {result.diagnostics.considered > 0 && (
              <span className="mt-1 block">We checked {pluralize(result.diagnostics.considered, 'upcoming ride')} against your route, time and filters.</span>
            )}
          </>
        }
        action={
          <>
            {fixes.map((fix) => (
              <Button key={fix.label} variant="outline" onClick={() => onApplyFix(fix.apply(query))}>
                {fix.label}
              </Button>
            ))}
            <Button asChild variant={fixes.length ? 'ghost' : 'default'}>
              <Link to="/offer-ride" state={{ origin: query.from, destination: query.to }}>
                Offer this route yourself
              </Link>
            </Button>
          </>
        }
      />
      {result.diagnostics.suggestions.length > 1 && (
        <ul className="mx-auto mb-8 max-w-md space-y-2 px-6 text-sm text-muted-foreground">
          {result.diagnostics.suggestions.slice(1).map((tip) => (
            <li key={tip} className="flex items-start gap-2">
              <Lightbulb className="mt-0.5 size-4 shrink-0 text-saffron-500" aria-hidden="true" />
              {tip}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function Results({ result, query, onApplyFix }: { result: SearchResult; query: RideSearchQuery; onApplyFix: (query: RideSearchQuery) => void }) {
  const [sort, setSort] = useState<SortKey>('best');
  const [hovered, setHovered] = useState<string | null>(null);
  const sorted = useMemo(() => [...result.matches].sort(SORTERS[sort]), [result.matches, sort]);

  const { markers, routes, focus } = useMemo(() => {
    const nextMarkers: MapMarker[] = [
      { id: 'from', position: query.from, kind: 'me', label: query.from.name },
      { id: 'to', position: query.to, kind: 'destination', label: query.to.name },
    ];
    const focus = hovered ?? sorted[0]?.ride.id ?? null;
    const nextRoutes: MapRoute[] = sorted.slice(0, 6).map((match) => ({
      id: match.ride.id,
      points: rideRoute(match.ride),
      tone: match.ride.id === focus ? 'primary' : 'muted',
      dashed: match.ride.id !== focus,
      animate: match.ride.id === focus,
    }));
    return { markers: nextMarkers, routes: nextRoutes, focus };
  }, [query, sorted, hovered]);

  if (result.matches.length === 0) return <NoMatches result={result} query={query} onApplyFix={onApplyFix} />;

  const when = parseLocalDateTime(query.date, query.time);
  return (
    <div className="space-y-5" aria-live="polite">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-extrabold tracking-tight">
            <Sparkles className="mr-1.5 inline size-5 text-brand-600" aria-hidden="true" />
            {pluralize(result.matches.length, 'smart match', 'smart matches')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {query.from.name} → {query.to.name} · {formatDateLabel(when)}, {query.timeMode === 'arrive' ? 'arrive by' : 'leave at'} {formatTime(when)}
          </p>
        </div>
        <Segmented
          ariaLabel="Sort results"
          size="sm"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'best', label: 'Best match' },
            { value: 'earliest', label: 'Earliest' },
            { value: 'rating', label: 'Top rated' },
          ]}
        />
      </div>

      <MapCard
        title="Routes near you"
        subtitle="Hover a ride to highlight its route"
        markers={markers}
        routes={routes}
        focusRouteId={focus ?? undefined}
        aspectClassName="aspect-[16/7]"
        ariaLabel={`Map of rides from ${query.from.name} to ${query.to.name}`}
      />

      <div className="space-y-4">
        {sorted.map((match, index) => (
          <RideCard key={match.ride.id} ride={match.ride} match={match} index={index} selected={hovered === match.ride.id} onHover={setHovered} />
        ))}
      </div>
    </div>
  );
}
