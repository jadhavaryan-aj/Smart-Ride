import { Clock, Gift, Leaf, ShieldCheck, Users } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '@/components/brand/brand';
import { MapView, chooseRenderer, type MapRenderer } from '@/components/maps/MapCard';
import type { MapMarker, MapRoute } from '@/components/maps/MockMap';
import { MatchScore } from '@/components/rides/MatchScore';
import { Button } from '@/components/ui/button';
import { campusConfig } from '@/config/campus';
import { requireKnownPlace, toPlaceRef } from '@/config/places';
import { estimateTrip } from '@/lib/routing';
import { addMinutes, formatTime } from '@/lib/time';
import { cn } from '@/utils/cn';

interface HeroRoute {
  id: string;
  label: string;
  markers: MapMarker[];
  route: MapRoute;
  arrival: string;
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
    // Label the endpoints and the first pickup so the example reads Origin → Pickup → Campus.
    label: index === 0 || index === 1 || index === points.length - 1 ? short(point.name) : undefined,
  }));
  return {
    id: definition.id,
    label: short(origin.name),
    markers,
    route: { id: definition.id, points, animate: true },
    arrival: formatTime(addMinutes(departure, trip.durationMin)),
    chain: `${short(origin.name)} → ${short(via[0]!.name)} → ${destination.name}`,
  };
}

const TRUST = [
  { icon: ShieldCheck, label: 'Verified campus members only' },
  { icon: Gift, label: 'Free for everyone — no fares or fees' },
  { icon: Leaf, label: 'Fewer vehicles on the road' },
];

export function HeroSection() {
  const reduce = useReducedMotion();
  const routes = useMemo(() => campusConfig.defaultRoutes.slice(0, 5).map(buildHeroRoute), []);
  const [activeId, setActiveId] = useState(routes[0]!.id);
  const active = routes.find((route) => route.id === activeId) ?? routes[0]!;
  const [renderer, setRenderer] = useState<MapRenderer>(() => chooseRenderer({ routes: [routes[0]!.route] }, false));
  // Floating cards suit the stylised offline map; on a real map they would hide Google's own controls.
  const floating = renderer === 'mock';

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
            Built for {campusConfig.collegeShortName} · Campus pilot
          </motion.div>

          <motion.div
            initial={reduce ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.05 }}
          >
            <p className="mt-6 font-display text-sm font-extrabold uppercase tracking-[0.42em] text-brand-700">Smart Ride</p>
            <h1 className="mt-3 font-display text-[2.6rem] font-extrabold leading-[1.04] tracking-tight text-ink-900 sm:text-5xl lg:text-[3.6rem]">
              Your campus.
              <br />
              Your route.
              <br />
              <span className="text-brand-700">Your ride.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-600">
              Find verified students travelling your way, share the ride for free, and make campus travel smarter.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg" className="sm:min-w-44">
                <Link to="/find-ride">Find a Ride</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="sm:min-w-44">
                <Link to="/offer-ride">Offer a Ride</Link>
              </Button>
            </div>
            <ul className="mt-9 grid gap-3 sm:grid-cols-3">
              {TRUST.map(({ icon: Icon, label }) => (
                <li key={label} className="flex items-center gap-2.5 text-[13px] font-medium text-ink-600">
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  {label}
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
                  <p className="text-xs text-muted-foreground">Sample route · departs 8:10 AM</p>
                </div>
              </div>
              <span className="hidden rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand-800 ring-1 ring-inset ring-brand-200 sm:inline">Live preview</span>
            </div>
            <div className="relative aspect-[4/3.2]">
              <MapView
                key={active.id}
                markers={active.markers}
                routes={[active.route]}
                travelPulse
                padding={86}
                showLandmarks={false}
                onRendererChange={setRenderer}
                ariaLabel={`Example route: ${active.chain}`}
              />
            </div>
            {!floating && (
              <dl className="grid grid-cols-3 divide-x border-t text-center">
                <div className="px-2 py-2.5">
                  <dt className="text-[11px] text-muted-foreground">Smart match</dt>
                  <dd className="font-display text-[13px] font-extrabold text-brand-700">94% · within 600 m</dd>
                </div>
                <div className="px-2 py-2.5">
                  <dt className="text-[11px] text-muted-foreground">Arrives before class</dt>
                  <dd className="font-display text-[13px] font-extrabold">~{active.arrival}</dd>
                </div>
                <div className="px-2 py-2.5">
                  <dt className="text-[11px] text-muted-foreground">2 seats available</dt>
                  <dd className="font-display text-[13px] font-extrabold text-brand-700">Free to ride</dd>
                </div>
              </dl>
            )}
            <div className="scrollbar-none flex gap-2 overflow-x-auto border-t bg-muted/50 px-3 py-3" role="tablist" aria-label="Example routes">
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

          {floating && (
            <>
              <div className="absolute -left-3 top-16 hidden animate-float items-center gap-3 rounded-2xl border bg-card p-2.5 pr-4 shadow-raised sm:flex">
                <MatchScore score={94} size="sm" caption={false} />
                <div>
                  <p className="text-[13px] font-bold leading-tight">94% match</p>
                  <p className="text-xs text-muted-foreground">Passes within 600 m</p>
                </div>
              </div>
              <div className="absolute -right-2 top-1/2 hidden animate-float items-center gap-2.5 rounded-2xl border bg-card px-3.5 py-2.5 shadow-raised [animation-delay:1.4s] sm:flex">
                <span className="inline-flex size-8 items-center justify-center rounded-lg bg-saffron-50 text-saffron-600">
                  <Clock className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-[13px] font-bold leading-tight">Arrives ~{active.arrival}</p>
                  <p className="text-xs text-muted-foreground">Before your 9 AM class</p>
                </div>
              </div>
              <div className="absolute bottom-[4.6rem] left-5 hidden animate-float items-center gap-2.5 rounded-2xl border bg-card px-3.5 py-2.5 shadow-raised [animation-delay:2.6s] sm:flex">
                <span className="inline-flex size-8 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                  <Users className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="text-[13px] font-bold leading-tight">Free to ride</p>
                  <p className="text-xs text-muted-foreground">2 seats available</p>
                </div>
              </div>
            </>
          )}
        </motion.div>
      </div>
    </section>
  );
}
