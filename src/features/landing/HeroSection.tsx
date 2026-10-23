import { Gift, Leaf, ShieldCheck } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Logo } from '@/components/brand/brand';
import { MapView } from '@/components/maps/MapCard';
import type { MapMarker, MapRoute } from '@/components/maps/MockMap';
import { Button } from '@/components/ui/button';
import { campusConfig } from '@/config/campus';
import { requireKnownPlace, toPlaceRef } from '@/config/places';
import { estimateTrip } from '@/lib/routing';
import { cn } from '@/utils/cn';

interface HeroRoute {
  id: string;
  label: string;
  markers: MapMarker[];
  route: MapRoute;
  distanceKm: number;
  durationMin: number;
  chain: string;
}

function buildHeroRoute(definition: (typeof campusConfig.defaultRoutes)[number]): HeroRoute {
  const origin = toPlaceRef(requireKnownPlace(definition.originId));
  const via = definition.viaIds.map((id) => toPlaceRef(requireKnownPlace(id)));
  const destination = toPlaceRef(requireKnownPlace(definition.destinationId));
  const points = [origin, ...via, destination];
  const departure = new Date();
  departure.setHours(8, 10, 0, 0);
  const trip = estimateTrip(points, 'car', departure);
  const short = (name: string) => name.replace(/ (Metro|Railway) Station| X Roads/, '');
  const markers: MapMarker[] = points.map((point, index) => ({
    id: `${definition.id}-${index}`,
    position: point,
    kind: index === 0 ? 'origin' : index === points.length - 1 ? 'destination' : 'stop',
    // Label the endpoints and the first pickup so the route reads Origin → Pickup → Campus.
    label: index === 0 || index === 1 || index === points.length - 1 ? short(point.name) : undefined,
  }));
  return {
    id: definition.id,
    label: short(origin.name),
    markers,
    route: { id: definition.id, points, animate: true },
    distanceKm: trip.distanceKm,
    durationMin: trip.durationMin,
    chain: `${short(origin.name)} → ${short(via[0]!.name)} → ${destination.name}`,
  };
}

const TRUST = [
  { icon: ShieldCheck, labelKey: 'hero.trustVerified' },
  { icon: Gift, labelKey: 'hero.trustFree' },
  { icon: Leaf, labelKey: 'hero.trustFewer' },
] as const;

export function HeroSection() {
  const { t } = useTranslation();
  const reduce = useReducedMotion();
  const routes = useMemo(() => campusConfig.defaultRoutes.slice(0, 5).map(buildHeroRoute), []);
  const [activeId, setActiveId] = useState(routes[0]!.id);
  const active = routes.find((route) => route.id === activeId) ?? routes[0]!;

  return (
    <section className="relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_55%_at_85%_8%,color-mix(in_srgb,var(--color-brand-200)_55%,transparent),transparent)]"
      />
      <div className="relative mx-auto grid max-w-7xl grid-cols-[minmax(0,1fr)] items-center gap-12 px-4 py-12 md:px-8 md:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-14">
        <div>
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-xs font-semibold text-ink-700 shadow-sm"
          >
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-500 opacity-60 motion-reduce:hidden" />
              <span className="relative inline-flex size-2 rounded-full bg-brand-600" />
            </span>
            {t('hero.badge', { college: campusConfig.collegeShortName })}
          </motion.div>

          <motion.div
            initial={reduce ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.05 }}
          >
            <p className="mt-6 font-display text-sm font-extrabold uppercase tracking-[0.42em] text-brand-700">{t('hero.eyebrow')}</p>
            <h1 className="mt-3 font-display text-[2.6rem] font-extrabold leading-[1.04] tracking-tight text-ink-900 sm:text-5xl lg:text-[3.6rem]">
              {t('hero.line1')}
              <br />
              {t('hero.line2')}
              <br />
              <span className="text-brand-700">{t('hero.line3')}</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-600">
              {t('hero.sub')}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg" className="sm:min-w-44">
                <Link to="/find-ride">{t('hero.findRide')}</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="sm:min-w-44">
                <Link to="/offer-ride">{t('hero.offerRide')}</Link>
              </Button>
            </div>
            <ul className="mt-9 grid gap-3 sm:grid-cols-3">
              {TRUST.map(({ icon: Icon, labelKey }) => (
                <li key={labelKey} className="flex items-center gap-2.5 text-[13px] font-medium text-ink-600">
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  {t(labelKey)}
                </li>
              ))}
            </ul>
          </motion.div>
        </div>

        <motion.div
          initial={reduce ? false : { opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
          className="relative"
        >
          <div className="overflow-hidden rounded-2xl border bg-card shadow-float">
            <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <Logo markOnly size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-bold text-ink-900">{active.chain}</p>
                  <p className="text-xs text-muted-foreground">{t('hero.popularRoute')}</p>
                </div>
              </div>
              <span className="hidden rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-800 ring-1 ring-inset ring-brand-200 sm:inline">{t('hero.routeMap')}</span>
            </div>
            <div className="relative aspect-[4/3.2]">
              <MapView
                key={active.id}
                markers={active.markers}
                routes={[active.route]}
                travelPulse
                padding={86}
                showLandmarks={false}
                ariaLabel={t('hero.mapLabel', { route: active.chain })}
              />
            </div>
            <dl className="grid grid-cols-3 divide-x border-t text-center">
              <div className="px-2 py-2.5">
                <dt className="text-[11px] text-muted-foreground">{t('hero.distance')}</dt>
                <dd className="font-display text-[13px] font-extrabold">~{active.distanceKm} km</dd>
              </div>
              <div className="px-2 py-2.5">
                <dt className="text-[11px] text-muted-foreground">{t('hero.morningTrip')}</dt>
                <dd className="font-display text-[13px] font-extrabold">~{active.durationMin} min</dd>
              </div>
              <div className="px-2 py-2.5">
                <dt className="text-[11px] text-muted-foreground">{t('hero.cost')}</dt>
                <dd className="font-display text-[13px] font-extrabold text-brand-700">{t('hero.free')}</dd>
              </div>
            </dl>
            <div className="scrollbar-none flex gap-2 overflow-x-auto border-t bg-muted/50 px-3 py-3" role="tablist" aria-label={t('hero.popularRoutes')}>
              {routes.map((route) => (
                <button
                  key={route.id}
                  type="button"
                  role="tab"
                  aria-selected={route.id === activeId}
                  onClick={() => setActiveId(route.id)}
                  className={cn(
                    'shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    route.id === activeId ? 'bg-ink-900 text-white shadow-sm' : 'bg-card text-ink-600 ring-1 ring-border hover:text-ink-900',
                  )}
                >
                  {route.label}
                </button>
              ))}
            </div>
          </div>

        </motion.div>
      </div>
    </section>
  );
}
