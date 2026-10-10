import { ArrowRight, Clock, Route as RouteIcon, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Card } from '@/components/ui/primitives';
import { KNOWN_PLACES } from '@/config/places';
import { formatDateTime, formatDuration } from '@/lib/time';
import type { PopularRoute } from '@/types/domain';
import { pluralize } from '@/utils/format';

const findByName = (name: string) => KNOWN_PLACES.find((place) => place.name === name);

export function routeSearchLink(route: PopularRoute): string {
  const from = findByName(route.originName);
  const to = findByName(route.destinationName);
  if (!from || !to) return '/find-ride';
  return `/find-ride?from=${encodeURIComponent(from.id)}&to=${encodeURIComponent(to.id)}`;
}

const short = (name: string) => name.replace(/ (Metro|Railway) Station| X Roads/, '');

export function RouteCard({ route }: { route: PopularRoute }) {
  return (
    <Card className="group flex h-full flex-col p-5 transition-shadow hover:shadow-raised">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-bold leading-snug tracking-tight">
            {short(route.originName)} <ArrowRight className="mx-0.5 inline size-4 text-brand-600" aria-hidden="true" /> {short(route.destinationName)}
          </h3>
          {route.via.length > 0 && <p className="mt-1 truncate text-[13px] text-muted-foreground">via {route.via.map(short).join(', ')}</p>}
        </div>
        {route.isSeed ? <Badge variant="outline">Suggested route</Badge> : <Badge variant="saffron"><Sparkles /> Member route</Badge>}
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-3 border-y py-4 text-center">
        <div>
          <dd className="font-display text-lg font-extrabold tabular-nums">{route.ridesCount}</dd>
          <dt className="text-xs text-muted-foreground">{route.ridesCount === 1 ? 'ride' : 'rides'}</dt>
        </div>
        <div>
          <dd className="font-display text-lg font-extrabold tabular-nums">{route.typicalMinutes > 0 ? formatDuration(route.typicalMinutes) : '—'}</dd>
          <dt className="text-xs text-muted-foreground">typical trip</dt>
        </div>
      </dl>

      <div className="mt-4 flex-1 space-y-1.5 text-[13px] text-ink-600">
        {route.upcomingRides > 0 ? (
          <p className="flex items-center gap-2">
            <Clock className="size-3.5 text-brand-600" aria-hidden="true" />
            {pluralize(route.upcomingRides, 'upcoming ride')}
            {route.nextDepartureAt && <span className="text-muted-foreground">· next {formatDateTime(route.nextDepartureAt)}</span>}
          </p>
        ) : (
          <p className="flex items-center gap-2 text-muted-foreground">
            <RouteIcon className="size-3.5" aria-hidden="true" /> No rides posted yet — be the first to offer one.
          </p>
        )}
      </div>

      <Link
        to={routeSearchLink(route)}
        className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 transition-colors hover:text-brand-900 focus-visible:outline-none focus-visible:underline"
      >
        Find rides on this route <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </Link>
    </Card>
  );
}
