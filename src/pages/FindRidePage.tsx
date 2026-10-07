import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Compass } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi, useProfile } from '@/app/providers';
import { PageContainer, PageHeader } from '@/components/common/layout-bits';
import { MapCard } from '@/components/maps/MapCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/primitives';
import { ErrorState, MapPlaceholder, RideListSkeleton } from '@/components/ui/states';
import { KNOWN_PLACES, findKnownPlace, toPlaceRef } from '@/config/places';
import { campusConfig } from '@/config/campus';
import { Results } from '@/features/find-ride/Results';
import { SearchForm } from '@/features/find-ride/SearchForm';
import { defaultSearch, loadSearch, saveSearch } from '@/features/find-ride/searchContext';
import { qk } from '@/hooks/queryKeys';
import { useDocumentTitle } from '@/hooks/utility';
import type { RideSearchQuery } from '@/types/matching';

export default function FindRidePage() {
  useDocumentTitle('Find a ride');
  const api = useApi();
  const profile = useProfile();
  const [params] = useSearchParams();
  const resultsRef = useRef<HTMLDivElement>(null);

  const savedPlaces = useQuery({ queryKey: qk.savedPlaces, queryFn: () => api.safety.listSavedPlaces(), staleTime: 60_000 });
  const popular = useQuery({ queryKey: qk.popularRoutes, queryFn: () => api.rides.popularRoutes(), staleTime: 60_000 });

  const urlFrom = params.get('from');
  const urlTo = params.get('to');

  const [draft, setDraft] = useState<RideSearchQuery>(() => {
    const base = loadSearch() ?? defaultSearch(profile);
    const from = urlFrom ? findKnownPlace(urlFrom) : undefined;
    const to = urlTo ? findKnownPlace(urlTo) : undefined;
    return { ...base, from: from ? toPlaceRef(from) : base.from, to: to ? toPlaceRef(to) : base.to };
  });
  const [submitted, setSubmitted] = useState<RideSearchQuery | null>(null);

  // First visit with no pickup chosen: start from the member's saved "Home".
  useEffect(() => {
    if (draft.from.name || urlFrom || !savedPlaces.data) return;
    const home = savedPlaces.data.find((place) => place.label.toLowerCase() === 'home');
    if (home) setDraft((current) => (current.from.name ? current : { ...current, from: home.place }));
  }, [savedPlaces.data, draft.from.name, urlFrom]);

  // Arriving from a route card / link with both ends known: search straight away.
  const autoRan = useRef(false);
  useEffect(() => {
    if (autoRan.current || !urlFrom || !urlTo || !draft.from.name || !draft.to.name) return;
    autoRan.current = true;
    setSubmitted(draft);
    saveSearch(draft);
  }, [urlFrom, urlTo, draft]);

  const search = useQuery({
    queryKey: ['ride-search', submitted],
    queryFn: () => api.rides.search(submitted!),
    enabled: submitted !== null,
    staleTime: 20_000,
  });

  const run = (query: RideSearchQuery) => {
    setSubmitted(query);
    saveSearch(query);
    window.setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const applyFix = (query: RideSearchQuery) => {
    setDraft(query);
    run(query);
  };

  const corridor = useMemo(() => {
    const origins = (popular.data ?? campusConfig.defaultRoutes.map(() => null)).slice(0, 7);
    return origins
      .map((route, index) => {
        const id = route ? KNOWN_PLACES.find((place) => place.name === route.originName)?.id : campusConfig.defaultRoutes[index]?.originId;
        const place = id ? findKnownPlace(id) : undefined;
        return place ? { id: place.id, name: place.name, position: { lat: place.lat, lng: place.lng } } : null;
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [popular.data]);

  const startPopular = (originName: string) => {
    const origin = KNOWN_PLACES.find((place) => place.name === originName);
    if (!origin) return;
    const next = { ...draft, from: toPlaceRef(origin), to: { ...campusConfig.collegeLocation } };
    setDraft(next);
    run(next);
  };

  return (
    <PageContainer wide>
      <PageHeader
        title="Find a ride"
        description="Tell us where you’re headed. We score every upcoming ride on route, pickup distance, timing and preferences — and show you why."
        actions={
          <Button asChild variant="outline">
            <Link to="/offer-ride">Offer a ride instead</Link>
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[400px_minmax(0,1fr)] lg:items-start">
        <div className="lg:sticky lg:top-20">
          <SearchForm initial={draft} onSearch={run} searching={search.isFetching && submitted !== null} />
        </div>

        <div ref={resultsRef} className="min-w-0 scroll-mt-20">
          {submitted === null && (
            <div className="space-y-5">
              <MapCard
                title="Your campus corridor"
                subtitle="Popular starting points on the way to campus"
                markers={[
                  ...corridor.map((place) => ({ id: place.id, position: place.position, kind: 'stop' as const, label: place.name.replace(/ (Metro|Railway) Station| X Roads/, '') })),
                  { id: 'campus', position: campusConfig.collegeLocation, kind: 'destination' as const, label: campusConfig.collegeShortName },
                ]}
                showLandmarks={false}
                aspectClassName="aspect-[16/9]"
                ariaLabel="Map of the campus corridor and popular pickup areas"
              />
              <Card className="p-5">
                <h2 className="font-display text-base font-bold">Start from a popular route</h2>
                <p className="mt-1 text-sm text-muted-foreground">One tap fills your pickup and searches for tomorrow’s rides to campus.</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {(popular.data ?? []).slice(0, 8).map((route) => (
                    <Button key={route.id} variant="outline" size="sm" onClick={() => startPopular(route.originName)}>
                      {route.originName.replace(/ (Metro|Railway) Station| X Roads/, '')} <ArrowRight />
                    </Button>
                  ))}
                  {popular.isPending && <span className="text-sm text-muted-foreground">Loading routes…</span>}
                </div>
              </Card>
            </div>
          )}

          {submitted !== null && search.isPending && (
            <div className="space-y-5" role="status" aria-label="Finding matches">
              <MapPlaceholder className="aspect-[16/7]" label="Finding smart matches…" />
              <RideListSkeleton count={3} />
            </div>
          )}

          {submitted !== null && search.isError && <ErrorState onRetry={() => void search.refetch()} />}

          {submitted !== null && search.data && <Results result={search.data} query={submitted} onApplyFix={applyFix} />}

          {submitted === null && !popular.isPending && popular.data?.length === 0 && (
            <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
              <Compass className="size-4" aria-hidden="true" /> No routes yet — be the first to offer one.
            </p>
          )}
        </div>
      </div>
    </PageContainer>
  );
}

