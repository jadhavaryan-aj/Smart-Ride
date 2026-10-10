import { useQuery } from '@tanstack/react-query';
import { Compass } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '@/app/providers';
import { MapCard } from '@/components/maps/MapCard';
import type { MapMarker, MapRoute } from '@/components/maps/MockMap';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { Card, Skeleton } from '@/components/ui/primitives';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { campusConfig } from '@/config/campus';
import { KNOWN_PLACES } from '@/config/places';
import { RouteCard } from '@/features/routes/RouteCard';
import { Reveal, SectionIntro } from '@/features/landing/shared';
import { qk } from '@/hooks/queryKeys';
import { useDebouncedValue, useDocumentTitle } from '@/hooks/utility';

export default function RoutesPage() {
  useDocumentTitle('Campus routes');
  const api = useApi();
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const debounced = useDebouncedValue(search.trim().toLowerCase(), 250);
  const routes = useQuery({ queryKey: qk.popularRoutes, queryFn: () => api.rides.popularRoutes(), staleTime: 60_000 });

  const visible = useMemo(
    () => (routes.data ?? []).filter((route) => !debounced || `${route.originName} ${route.destinationName} ${route.via.join(' ')}`.toLowerCase().includes(debounced)),
    [routes.data, debounced],
  );

  const map = useMemo(() => {
    const lookup = new Map(KNOWN_PLACES.map((place) => [place.name, place]));
    const found: Array<{ route: (typeof visible)[number]; points: Array<{ lat: number; lng: number }> }> = [];
    for (const route of visible) {
      const points = [route.originName, ...route.via, route.destinationName]
        .map((name) => lookup.get(name))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .map((p) => ({ lat: p.lat, lng: p.lng }));
      if (points.length >= 2) found.push({ route, points });
    }

    // The selected route is the one Google draws when it can only draw one; elsewhere it is simply emphasised.
    const focus = found.find((entry) => entry.route.id === selectedId)?.route.id ?? found[0]?.route.id;
    const lines: MapRoute[] = found.map(({ route, points }) => ({
      id: route.id,
      points,
      tone: route.id === focus ? 'primary' : 'muted',
      dashed: route.id !== focus && route.upcomingRides === 0,
    }));
    const markers: MapMarker[] = [];
    const seen = new Set<string>();
    for (const { route } of found) {
      const origin = lookup.get(route.originName);
      if (origin && !seen.has(origin.id) && origin.id !== campusConfig.collegeLocation.id) {
        seen.add(origin.id);
        markers.push({ id: origin.id, position: origin, kind: 'origin', label: origin.name.replace(/ (Metro|Railway) Station| X Roads/, '') });
      }
    }
    markers.push({ id: 'campus', position: campusConfig.collegeLocation, kind: 'destination', label: campusConfig.collegeShortName });
    const focused = found.find((entry) => entry.route.id === focus);
    return { lines, markers, focus, fit: focused ? [...focused.points, campusConfig.collegeLocation] : undefined, choices: found.map(({ route }) => route) };
  }, [visible, selectedId]);

  return (
    <>
      <section className="border-b bg-card">
        <div className="mx-auto max-w-7xl px-4 py-14 md:px-8 md:py-20">
          <SectionIntro align="left" eyebrow="Campus routes" title="Corridors people already travel" description="Popular campus corridors plus any route a member has published. Solid lines have upcoming rides; dashed lines are quiet right now." />
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by area, e.g. Miyapur" aria-label="Search routes" className="sm:max-w-sm" />
            <Button asChild variant="outline">
              <Link to="/offer-ride">Offer your own route</Link>
            </Button>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-7xl space-y-8 px-4 py-10 md:px-8 md:py-14">
        <Reveal>
          <MapCard
            title="Route map"
            subtitle="Pick a route to see it on the map"
            markers={map.markers}
            routes={map.lines}
            focusRouteId={map.focus}
            fitPoints={map.fit}
            showLandmarks={false}
            aspectClassName="aspect-[16/9] md:aspect-[16/8]"
            ariaLabel="Map of popular campus routes"
            footer={
              map.choices.length > 0 ? (
                <div className="scrollbar-none -mx-1 flex gap-2 overflow-x-auto px-1 py-0.5" role="group" aria-label="Choose a route to show on the map">
                  {map.choices.map((route) => (
                    <Button key={route.id} size="sm" variant={route.id === map.focus ? 'default' : 'outline'} aria-pressed={route.id === map.focus} className="shrink-0" onClick={() => setSelectedId(route.id)}>
                      {route.originName.replace(/ (Metro|Railway) Station| X Roads/, '')}
                      <span aria-hidden="true">→</span>
                      {route.destinationName.replace(/ (Metro|Railway) Station| X Roads/, '')}
                    </Button>
                  ))}
                </div>
              ) : undefined
            }
          />
        </Reveal>

        {routes.isPending && (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Card key={i} className="space-y-4 p-5" aria-hidden="true">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-16 w-full" />
              </Card>
            ))}
          </div>
        )}
        {routes.isError && <ErrorState onRetry={() => void routes.refetch()} />}
        {routes.data && visible.length === 0 && (
          <Card>
            <EmptyState icon={Compass} title="No routes match that search" description="Try a nearby area, or offer a ride on that route to put it on the map." action={<Button onClick={() => setSearch('')}>Clear search</Button>} />
          </Card>
        )}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((route, index) => (
            <Reveal key={route.id} delay={Math.min(index, 8) * 0.04}>
              <RouteCard route={route} />
            </Reveal>
          ))}
        </div>
      </div>
    </>
  );
}
