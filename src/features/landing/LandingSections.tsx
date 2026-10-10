import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CarFront,
  Flag,
  Footprints,
  Gift,
  Leaf,
  MapPin,
  MessageCircle,
  Radio,
  Route as RouteIcon,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  UserCheck,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '@/app/providers';
import { Segmented } from '@/components/common/layout-bits';
import { MatchBreakdownBars, MatchScore } from '@/components/rides/MatchScore';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/form-controls';
import { Badge, Card } from '@/components/ui/primitives';
import { Skeleton } from '@/components/ui/primitives';
import { campusConfig } from '@/config/campus';
import { impactConfig, matchingConfig } from '@/config/rules';
import { RouteCard } from '@/features/routes/RouteCard';
import { qk } from '@/hooks/queryKeys';
import { pickupProximityScore, weightedScore } from '@/lib/matching';
import { timeCompatibility } from '@/lib/time';
import type { MatchBreakdown } from '@/types/matching';
import { cn } from '@/utils/cn';
import { Reveal, Section, SectionIntro } from './shared';

/* -------------------------------------------------------------- how it works */

const PASSENGER_STEPS = [
  { icon: BadgeCheck, title: 'Verify your campus account', text: 'Confirm your VNRVJIET email (or submit your ID for review). Only verified members can ride or offer seats.' },
  { icon: Search, title: 'Search your route', text: 'Enter pickup, destination, date and time. Add filters for rating and preferences if you like.' },
  { icon: Sparkles, title: 'Pick a smart match', text: 'Rides are scored on route, pickup distance, timing and preferences — with a plain-language reason for each.' },
  { icon: Star, title: 'Ride, track and rate', text: 'Follow your driver live, chat in the ride, then rate the trip. Ratings keep the community trustworthy.' },
];

const DRIVER_STEPS = [
  { icon: CarFront, title: 'Offer a ride', text: 'Set your route, stops, departure time and seats. Make it recurring for your daily commute.' },
  { icon: Gift, title: 'Share it for free', text: 'There is nothing to set, pay or collect — no fares, no fees and no commission. You are simply sharing a ride with your campus community.' },
  { icon: UserCheck, title: 'Accept passengers', text: 'Review requests with pickup points and detour estimates. Accept who you are comfortable with.' },
  { icon: Radio, title: 'Drive live, then rate', text: 'Move the ride through each stage, share live location, and rate your passengers afterwards.' },
];

export function HowItWorksSection() {
  const [mode, setMode] = useState<'passenger' | 'driver'>('passenger');
  const steps = mode === 'passenger' ? PASSENGER_STEPS : DRIVER_STEPS;
  return (
    <Section id="how-it-works">
      <Reveal>
        <SectionIntro eyebrow="How SmartRide works" title="From “anyone going my way?” to a confirmed seat" description="One simple loop for passengers and drivers, built around people you can trust." />
      </Reveal>
      <Reveal delay={0.1} className="mt-8 flex justify-center">
        <Segmented
          ariaLabel="Choose your role"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'passenger', label: 'I need a ride' },
            { value: 'driver', label: 'I have a seat' },
          ]}
        />
      </Reveal>
      <ol className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
        {steps.map((step, index) => {
          const Icon = step.icon;
          return (
            <Reveal key={`${mode}-${step.title}`} delay={index * 0.07}>
              <li className="relative h-full rounded-2xl border bg-card p-6 shadow-card">
                <span className="absolute right-5 top-4 font-display text-5xl font-extrabold text-ink-100" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="relative inline-flex size-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="relative mt-5 font-display text-[17px] font-bold leading-snug">{step.title}</h3>
                <p className="relative mt-2 text-sm leading-relaxed text-muted-foreground">{step.text}</p>
              </li>
            </Reveal>
          );
        })}
      </ol>
    </Section>
  );
}

/* ---------------------------------------------------------------------- why */

const WHY = [
  { icon: ShieldCheck, title: 'A verified community', text: 'Campus-email or ID-reviewed members only. Verification status is visible on every profile.', span: 'lg:col-span-2' },
  { icon: Gift, title: 'Free for everyone', text: 'SmartRide costs nothing to use — no fares, no fees and no commission, for drivers or passengers.', span: '' },
  { icon: Footprints, title: 'Smart pickup points', text: 'Slightly off route? We suggest a nearby stop with walking distance and driver detour.', span: '' },
  { icon: Radio, title: 'Live and in touch', text: 'Real-time ride status, live location and private chat with each driver or passenger.', span: 'lg:col-span-2' },
  { icon: AlertTriangle, title: 'Safety tools built in', text: 'Share ride status, an emergency contact, and one-tap reporting during every ride.', span: '' },
  { icon: Leaf, title: 'Lighter on the planet', text: 'See the vehicles avoided and CO₂ saved by each shared ride — as transparent estimates.', span: '' },
];

export function WhySection() {
  return (
    <Section tone="card">
      <Reveal>
        <SectionIntro eyebrow="Why SmartRide" title="Built for campus commutes, not generic carpooling" description="Everything is designed around students, faculty and staff travelling the same corridors every day." />
      </Reveal>
      <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {WHY.map((item, index) => {
          const Icon = item.icon;
          return (
            <Reveal key={item.title} delay={index * 0.05} className={item.span}>
              <div className="h-full rounded-2xl border bg-background p-6 transition-shadow hover:shadow-card">
                <span className="inline-flex size-10 items-center justify-center rounded-xl bg-card text-brand-700 shadow-sm ring-1 ring-border">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <h3 className="mt-5 font-display text-lg font-bold">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.text}</p>
              </div>
            </Reveal>
          );
        })}
      </div>
    </Section>
  );
}

/* ----------------------------------------------------------- smart matching */

const WEIGHT_ROWS = [
  { key: 'route', label: 'Route similarity', note: 'How closely the driver’s path follows your trip' },
  { key: 'pickup', label: 'Pickup proximity', note: 'How near the driver passes to your pickup point' },
  { key: 'time', label: 'Time compatibility', note: 'Departure or arrival versus what you asked for' },
  { key: 'preferences', label: 'Preferences', note: 'Smoking, music, vehicle type, women-only' },
] as const;

const EXAMPLE_DEADLINE = new Date('2026-01-12T09:00:00');

/** Runs the real scoring functions so this interactive explainer can never drift from the product. */
export function SmartMatchingSection() {
  const [pickupM, setPickupM] = useState(600);
  const [minutesEarly, setMinutesEarly] = useState(12);

  const { breakdown, score } = useMemo(() => {
    const time = timeCompatibility({
      requested: EXAMPLE_DEADLINE,
      actual: new Date(EXAMPLE_DEADLINE.getTime() - minutesEarly * 60_000),
      mode: 'arrive',
      windowMin: 30,
    });
    const next: MatchBreakdown = {
      route: 96,
      pickup: Math.round(pickupProximityScore(pickupM)),
      time: time.score,
      preferences: 100,
    };
    return { breakdown: next, score: weightedScore(next) };
  }, [pickupM, minutesEarly]);

  const walk = pickupM <= 100 ? 'stops right at your pickup point' : `passes within ${Math.max(50, Math.round(pickupM / 50) * 50)} m of your pickup point`;
  const timing =
    minutesEarly < -2
      ? 'would arrive after your requested time'
      : minutesEarly <= 0
        ? 'reaches campus right on your requested arrival time'
        : `reaches campus ${minutesEarly} minute${minutesEarly === 1 ? '' : 's'} before your requested arrival time`;

  return (
    <Section>
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Reveal>
          <SectionIntro align="left" eyebrow="Smart matching" title="Not every ride is a match — and you can see why" description="SmartRide scores each ride from 0 to 100 and explains the result, instead of dumping every listing on you." />
          <ul className="mt-8 space-y-3">
            {WEIGHT_ROWS.map((row) => (
              <li key={row.key} className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-7 min-w-[3rem] items-center justify-center rounded-lg bg-brand-50 font-display text-sm font-extrabold tabular-nums text-brand-800 ring-1 ring-brand-100">
                  {Math.round(matchingConfig.weights[row.key] * 100)}%
                </span>
                <span>
                  <span className="block text-sm font-semibold text-ink-900">{row.label}</span>
                  <span className="block text-[13px] text-muted-foreground">{row.note}</span>
                </span>
              </li>
            ))}
          </ul>
        </Reveal>

        <Reveal delay={0.1}>
          <Card className="overflow-hidden shadow-raised">
            <div className="flex items-center justify-between gap-3 border-b bg-muted/40 px-5 py-3">
              <p className="text-sm font-bold">Try the scoring</p>
              <Badge variant="outline">Uses the real scoring engine</Badge>
            </div>
            <div className="grid gap-6 p-5 md:grid-cols-[auto_1fr] md:p-6">
              <div className="flex flex-col items-center gap-3">
                <MatchScore score={score} size="lg" />
              </div>
              <MatchBreakdownBars breakdown={breakdown} />
            </div>
            <p className="mx-5 rounded-xl bg-brand-50 p-4 text-[13px] leading-relaxed text-brand-900 md:mx-6">
              <strong className="font-bold">Why it’s recommended:</strong> the driver {walk} and {timing}.
            </p>
            <div className="grid gap-5 p-5 pt-5 sm:grid-cols-2 md:p-6">
              <SliderControl label="Pickup distance" value={`${pickupM} m`}>
                <Slider min={0} max={1800} step={50} value={[pickupM]} onValueChange={([v]) => setPickupM(v ?? 0)} aria-label="Pickup distance in metres" />
              </SliderControl>
              <SliderControl label="Arrives early by" value={`${minutesEarly} min`}>
                <Slider min={-10} max={45} step={1} value={[minutesEarly]} onValueChange={([v]) => setMinutesEarly(v ?? 0)} aria-label="Minutes before requested arrival" />
              </SliderControl>
            </div>
          </Card>
        </Reveal>
      </div>
    </Section>
  );
}

function SliderControl({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-[13px]">
        <span className="font-medium text-ink-600">{label}</span>
        <span className="font-display font-bold tabular-nums text-ink-900">{value}</span>
      </div>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------- safety */

const SAFETY_ITEMS = [
  { icon: BadgeCheck, title: 'Verified campus members', text: 'Every driver and passenger has passed campus verification — and it shows on their profile.' },
  { icon: Share2, title: 'Share ride status', text: 'Send your route, driver and ETA to someone you trust with one tap during a ride.' },
  { icon: Flag, title: 'Report anything', text: 'Report a user or ride in seconds. Campus administrators review every report.' },
  { icon: ShieldCheck, title: 'Your data stays yours', text: 'Phone numbers and emails are never shown to other members. Live location is shared only during active rides.' },
];

export function SafetySection() {
  return (
    <Section tone="card">
      <div className="grid items-center gap-12 lg:grid-cols-2">
        <Reveal>
          <SectionIntro align="left" eyebrow="Campus safety" title="Safety isn’t a feature tab — it’s in every ride" description="Trust is the whole product. These tools are available before, during and after every shared journey." />
          <div className="mt-8 grid gap-5 sm:grid-cols-2">
            {SAFETY_ITEMS.map((item) => (
              <div key={item.title}>
                <span className="inline-flex size-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                  <item.icon className="size-[18px]" aria-hidden="true" />
                </span>
                <h3 className="mt-3 text-[15px] font-bold">{item.title}</h3>
                <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{item.text}</p>
              </div>
            ))}
          </div>
          <Button asChild variant="outline" className="mt-8">
            <Link to="/safety">
              Visit the safety center <ArrowRight />
            </Link>
          </Button>
        </Reveal>

        <Reveal delay={0.1}>
          <Card className="mx-auto max-w-md overflow-hidden shadow-raised">
            <div className="bg-brand-950 px-5 py-4 text-white">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-brand-300">In-ride safety bar</p>
              <p className="mt-2 font-display text-lg font-bold">Always within reach</p>
              <p className="text-xs text-white/60">Available on every active ride</p>
            </div>
            <div className="space-y-3 p-5">
              <Button variant="outline" className="w-full justify-start" tabIndex={-1} aria-hidden="true">
                <Share2 /> Share ride status
              </Button>
              <Button variant="outline" className="w-full justify-start" tabIndex={-1} aria-hidden="true">
                <MessageCircle /> Message driver
              </Button>
              <Button variant="destructive" className="w-full justify-start" tabIndex={-1} aria-hidden="true">
                <AlertTriangle /> Emergency
              </Button>
              <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
                Illustration of the in-ride safety bar. Emergency shows your contact and the national number (112) — it never pretends to dial for you.
              </p>
            </div>
          </Card>
        </Reveal>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------- impact */

const IMPACT_METRICS = [
  { icon: CarFront, title: 'Vehicle trips avoided', text: 'Every seat that gets filled replaces one solo trip of the same distance.' },
  { icon: RouteIcon, title: 'Distance shared', text: 'The kilometres members travel together instead of apart.' },
  { icon: Leaf, title: 'CO₂ avoided', text: 'Distance × a per-km factor for the vehicle type — always shown as an estimate.' },
];

export function ImpactSection() {
  return (
    <Section tone="dark">
      <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
        <Reveal>
          <SectionIntro
            align="left"
            tone="dark"
            eyebrow="Environmental impact"
            title="Every shared seat is one less vehicle on the Miyapur road"
            description="SmartRide turns shared rides into numbers you can check: vehicles avoided, distance shared and CO₂ avoided — each one an estimate with the formula shown."
          />
          <ul className="mt-8 space-y-5">
            {IMPACT_METRICS.map((metric) => (
              <li key={metric.title} className="flex items-start gap-4">
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-brand-300 ring-1 ring-white/15">
                  <metric.icon className="size-5" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-base font-bold text-white">{metric.title}</span>
                  <span className="mt-0.5 block text-sm leading-relaxed text-white/65">{metric.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={0.1}>
          <div className="relative overflow-hidden rounded-2xl bg-brand-950 p-6 text-white shadow-float ring-1 ring-white/10 md:p-7">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-brand-300">How impact is counted</p>
            <p className="mt-3 text-[15px] leading-relaxed text-white/80">{impactConfig.methodology}</p>
            <dl className="mt-5 divide-y divide-white/10 border-y border-white/10 text-sm">
              <div className="flex items-center justify-between py-3">
                <dt className="text-white/65">Car CO₂ factor</dt>
                <dd className="font-display font-bold tabular-nums">{impactConfig.emissionFactorKgPerKm.car} kg / km</dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-white/65">Bike CO₂ factor</dt>
                <dd className="font-display font-bold tabular-nums">{impactConfig.emissionFactorKgPerKm.bike} kg / km</dd>
              </div>
            </dl>
            <p className="mt-5 text-sm text-white/65">Your own totals appear on your dashboard after your first shared ride.</p>
            <Button asChild variant="accent" className="mt-5">
              <Link to="/signup">
                Join SmartRide <ArrowRight />
              </Link>
            </Button>
          </div>
        </Reveal>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------- routes */

export function PopularRoutesSection() {
  const api = useApi();
  const routes = useQuery({ queryKey: qk.popularRoutes, queryFn: () => api.rides.popularRoutes() });
  const top = routes.data?.slice(0, 6);
  return (
    <Section>
      <Reveal>
        <SectionIntro eyebrow="Popular campus routes" title="Corridors students already travel" description="Popular campus corridors plus any route a member publishes. Pick one to see who is going your way." />
      </Reveal>
      <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {routes.isPending &&
          Array.from({ length: 6 }, (_, i) => (
            <Card key={i} className="space-y-4 p-5" aria-hidden="true">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-16 w-full" />
            </Card>
          ))}
        {top?.map((route, index) => (
          <Reveal key={route.id} delay={index * 0.05}>
            <RouteCard route={route} />
          </Reveal>
        ))}
        {routes.isError && (
          <p className="col-span-full text-center text-sm text-muted-foreground">Routes couldn’t be loaded right now. Browse them any time on the routes page.</p>
        )}
      </div>
      <div className="mt-10 text-center">
        <Button asChild variant="outline">
          <Link to="/routes">
            See all routes <ArrowRight />
          </Link>
        </Button>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------- final CTA */

export function FinalCtaSection() {
  return (
    <section className="px-4 pb-16 pt-6 md:px-8 md:pb-24">
      <Reveal>
        <div className="relative mx-auto max-w-7xl overflow-hidden rounded-3xl bg-brand-800 px-6 py-14 text-center text-white md:px-12 md:py-20">
          <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full text-brand-700/50" viewBox="0 0 1200 400" preserveAspectRatio="xMidYMid slice" fill="none">
            <path d="M-20 330C200 330 260 140 520 140S780 300 1020 200 1180 40 1240 40" stroke="currentColor" strokeWidth="22" strokeLinecap="round" />
            <circle cx="520" cy="140" r="16" fill="currentColor" />
            <circle cx="1020" cy="200" r="16" fill="currentColor" />
          </svg>
          <div className="relative">
            <MapPin className="mx-auto size-8 text-saffron-300" aria-hidden="true" />
            <h2 className="mx-auto mt-5 max-w-2xl font-display text-3xl font-extrabold tracking-tight md:text-5xl">Smarter campus travel, together.</h2>
            <p className="mx-auto mt-4 max-w-xl text-base text-white/75 md:text-lg">Join the pilot, find someone travelling your way, and share the trip to campus — it is free.</p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Button asChild size="lg" variant="accent">
                <Link to="/find-ride">Find a Ride</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="border-white/30 bg-transparent text-white hover:border-white/50 hover:bg-white/10">
                <Link to="/offer-ride">Offer a Ride</Link>
              </Button>
            </div>
            <p className={cn('mt-6 text-xs text-white/55')}>{campusConfig.collegeName}</p>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
