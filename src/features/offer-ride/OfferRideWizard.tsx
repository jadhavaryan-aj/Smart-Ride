import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, PartyPopper, Rocket } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { Link, useLocation } from 'react-router-dom';
import { z } from 'zod';
import { useApi, useAuth, useProfile } from '@/app/providers';
import { Callout } from '@/components/common/form-bits';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/form-controls';
import { Card } from '@/components/ui/primitives';
import { qk } from '@/hooks/queryKeys';
import { useCreateRide } from '@/hooks/mutations';
import { ApiError, toUserMessage } from '@/lib/errors';
import { describeRecurrence, expandRecurrence } from '@/lib/recurrence';
import { formatDateLabel, formatTime, parseLocalDateTime } from '@/lib/time';
import { buildOfferRideSchemas, validateRideDraft, type RideDraft } from '@/lib/validation';
import type { CreateRideInput } from '@/types/api';
import type { PlaceRef, Ride } from '@/types/domain';
import { cn } from '@/utils/cn';
import { defaultDraft, orderStops, previewListing, useRouteEstimate } from './draft';
import { StepPreferences, StepPreview, StepRoute, StepSchedule, StepSeats } from './steps';

const STEPS = [
  { id: 'route', label: 'Route', title: 'Where are you driving?', hint: 'Set your start, destination and any pickup stops along the way.' },
  { id: 'schedule', label: 'Date & time', title: 'When do you leave?', hint: 'Make it recurring if you do this commute regularly.' },
  { id: 'seats', label: 'Seats', title: 'What are you driving?', hint: 'Tell riders what to look for and how many seats you have.' },
  { id: 'preferences', label: 'Preferences', title: 'Set the ride rules', hint: 'Smoking, music, who can join and how seats are confirmed.' },
  { id: 'preview', label: 'Preview', title: 'Preview your ride', hint: 'Check how it looks to passengers.' },
  { id: 'publish', label: 'Publish', title: 'Ready to publish', hint: 'One last look before it goes live.' },
] as const;

/** Which wizard step owns each form field — used to jump to the problem if final validation fails. */
const FIELD_STEP: Record<string, number> = {
  origin: 0,
  destination: 0,
  stops: 0,
  date: 1,
  time: 1,
  recurrence: 1,
  vehicleType: 2,
  vehicleLabel: 2,
  seatsTotal: 2,
  autoAccept: 3,
  smoking: 3,
  music: 3,
  genderPolicy: 3,
  notes: 3,
};

export function OfferRideWizard() {
  const api = useApi();
  const profile = useProfile();
  const { isVerified } = useAuth();
  const location = useLocation();
  const reduce = useReducedMotion();
  const create = useCreateRide();
  const prefill = location.state as { origin?: PlaceRef; destination?: PlaceRef } | null;

  const places = useQuery({ queryKey: qk.savedPlaces, queryFn: () => api.safety.listSavedPlaces(), enabled: isVerified, staleTime: 60_000 });
  const home = places.data?.find((place) => place.label.toLowerCase() === 'home')?.place ?? null;

  const [step, setStep] = useState(0);
  const [agreed, setAgreed] = useState(false);
  const [published, setPublished] = useState<Ride[] | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const stepRef = useRef(0);
  const distanceRef = useRef(0);

  const form = useForm<RideDraft>({
    defaultValues: defaultDraft(profile, prefill?.origin ?? null, prefill?.destination),
    mode: 'onTouched',
    // Validate only the step that is on screen; the full draft is re-validated before publishing.
    resolver: useCallback<Resolver<RideDraft>>(async (values, context, options) => {
      const schemas = buildOfferRideSchemas({ now: new Date(), distanceKm: distanceRef.current });
      const byStep = [schemas.route, schemas.schedule, schemas.seats, schemas.preferences];
      const schema = byStep[stepRef.current] ?? z.object({});
      return (zodResolver(schema) as unknown as Resolver<RideDraft>)(values, context, options);
    }, []),
  });

  // Start from the saved home place once it loads, if the form is still untouched.
  const homeApplied = useRef(false);
  useEffect(() => {
    if (home && !homeApplied.current && !form.getValues('origin') && !prefill?.origin) {
      homeApplied.current = true;
      form.setValue('origin', home);
    }
  }, [home, form, prefill?.origin]);

  const draft = form.watch();
  const estimate = useRouteEstimate(draft);
  distanceRef.current = estimate.data?.distanceKm ?? 0;

  const listing = useMemo(() => (estimate.data ? previewListing(draft, profile, estimate.data) : null), [draft, profile, estimate.data]);
  const occurrences = useMemo(
    () => (/^\d{4}-\d{2}-\d{2}$/.test(draft.date) && /^\d{2}:\d{2}$/.test(draft.time) ? expandRecurrence(parseLocalDateTime(draft.date, draft.time), draft.recurrence) : []),
    [draft.date, draft.time, draft.recurrence],
  );

  const go = (next: number) => {
    stepRef.current = next;
    setStep(next);
    setProblems([]);
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  };

  const onNext = async () => {
    stepRef.current = step;
    if (step < 4) {
      const ok = await form.trigger();
      if (!ok) return;
    }
    go(step + 1);
  };

  const onPublish = () => {
    const values = form.getValues();
    const distanceKm = estimate.data?.distanceKm ?? 0;
    const result = validateRideDraft(values, { now: new Date(), distanceKm });
    if (!result.ok) {
      setProblems(result.issues.map((issue) => issue.message));
      const first = result.issues[0];
      if (first) go(FIELD_STEP[first.path.split('.')[0] ?? ''] ?? 0);
      return;
    }
    if (!estimate.data || !values.origin || !values.destination) return;
    const input: CreateRideInput = {
      origin: values.origin,
      destination: values.destination,
      stops: orderStops(values.origin, values.destination, values.stops),
      date: values.date,
      time: values.time,
      recurrence: values.recurrence,
      vehicleType: values.vehicleType,
      vehicleLabel: values.vehicleLabel,
      seatsTotal: values.seatsTotal,
      autoAccept: values.autoAccept,
      preferences: { smoking: values.smoking, music: values.music, genderPolicy: values.genderPolicy },
      notes: values.notes,
      distanceKm: estimate.data.distanceKm,
      durationMin: estimate.data.durationMin,
    };
    create.mutate(input, {
      onSuccess: (rides) => setPublished(rides),
      onError: (error) => {
        if (error instanceof ApiError && error.fieldErrors) {
          setProblems(Object.values(error.fieldErrors));
          const first = Object.keys(error.fieldErrors)[0];
          if (first) go(FIELD_STEP[first.split('.')[0] ?? ''] ?? 0);
        }
      },
    });
  };

  if (published) return <PublishedState rides={published} onAnother={() => { setPublished(null); setAgreed(false); form.reset(defaultDraft(profile, home)); go(0); }} />;

  const current = STEPS[step]!;
  const stepProps = { form, estimate: estimate.data, estimating: estimate.isFetching, profile };

  return (
    <div>
      <nav aria-label="Offer a ride progress" className="mb-6">
        <ol className="flex items-center gap-1.5 sm:gap-2">
          {STEPS.map((item, index) => {
            const done = index < step;
            const active = index === step;
            return (
              <li key={item.id} className="flex flex-1 items-center gap-2 last:flex-none">
                <button
                  type="button"
                  onClick={() => index < step && go(index)}
                  disabled={index > step}
                  aria-current={active ? 'step' : undefined}
                  aria-label={`Step ${index + 1}: ${item.label}${done ? ' (completed)' : ''}`}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-2 rounded-full text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    active ? 'text-ink-900' : done ? 'text-brand-700 hover:text-brand-900' : 'text-ink-400',
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex size-7 items-center justify-center rounded-full font-display text-xs font-bold transition-colors',
                      done && 'bg-brand-600 text-white',
                      active && 'bg-ink-900 text-white',
                      !done && !active && 'bg-ink-100 text-ink-500',
                    )}
                  >
                    {done ? <Check className="size-3.5" strokeWidth={3} /> : index + 1}
                  </span>
                  <span className={cn('hidden xl:inline', active && 'inline')}>{item.label}</span>
                </button>
                {index < STEPS.length - 1 && <span aria-hidden="true" className={cn('h-0.5 flex-1 rounded-full', done ? 'bg-brand-500' : 'bg-ink-100')} />}
              </li>
            );
          })}
        </ol>
        <p className="mt-3 text-xs font-medium text-muted-foreground xl:hidden">
          Step {step + 1} of {STEPS.length} · {current.label}
        </p>
      </nav>

      <Card className="p-5 shadow-card sm:p-7">
        <div className="mb-6">
          <h2 className="font-display text-xl font-extrabold tracking-tight">{current.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{current.hint}</p>
        </div>

        {problems.length > 0 && (
          <Callout tone="error" title="Please fix this before publishing" className="mb-5">
            <ul className="list-disc pl-4">
              {[...new Set(problems)].map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </Callout>
        )}
        {create.isError && !(create.error instanceof ApiError && create.error.fieldErrors) && <Callout tone="error" className="mb-5">{toUserMessage(create.error)}</Callout>}

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            initial={reduce ? false : { opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, x: -14 }}
            transition={{ duration: 0.18 }}
          >
            {step === 0 && <StepRoute {...stepProps} />}
            {step === 1 && <StepSchedule {...stepProps} />}
            {step === 2 && <StepSeats {...stepProps} />}
            {step === 3 && <StepPreferences {...stepProps} />}
            {step === 4 && <StepPreview listing={listing} estimate={estimate.data} />}
            {step === 5 && <PublishStep draft={draft} occurrences={occurrences.length} first={occurrences[0]} agreed={agreed} onAgree={setAgreed} distanceKm={estimate.data?.distanceKm ?? 0} />}
          </motion.div>
        </AnimatePresence>
      </Card>

      <div className="sticky bottom-[4.75rem] z-30 mt-5 flex items-center justify-between gap-3 rounded-2xl border bg-card/95 p-3 shadow-raised backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
        <Button type="button" variant="outline" onClick={() => go(step - 1)} disabled={step === 0}>
          <ArrowLeft /> Back
        </Button>
        {step < STEPS.length - 1 ? (
          <Button type="button" size="lg" onClick={() => void onNext()} disabled={step === 0 && estimate.isError}>
            {step === 4 ? 'Looks good' : 'Continue'} <ArrowRight />
          </Button>
        ) : (
          <Button type="button" size="lg" variant="accent" onClick={onPublish} loading={create.isPending} disabled={!agreed}>
            <Rocket /> Publish ride{occurrences.length > 1 ? `s (${occurrences.length})` : ''}
          </Button>
        )}
      </div>
    </div>
  );
}

function PublishStep({ draft, occurrences, first, agreed, onAgree, distanceKm }: { draft: RideDraft; occurrences: number; first: Date | undefined; agreed: boolean; onAgree: (value: boolean) => void; distanceKm: number }) {
  const rows: Array<[string, string]> = [
    ['Route', `${draft.origin?.name ?? '—'} → ${draft.destination?.name ?? '—'}${draft.stops.length ? ` via ${draft.stops.map((s) => s.name.replace(/ (Metro|Railway) Station| X Roads/, '')).join(', ')}` : ''}`],
    ['First departure', first ? `${formatDateLabel(first)}, ${formatTime(first)}` : '—'],
    ['Repeats', describeRecurrence(draft.recurrence)],
    ['Vehicle', `${draft.vehicleLabel || '—'} · ${draft.seatsTotal} seat${draft.seatsTotal === 1 ? '' : 's'}`],
    ['Cost to passengers', 'Free'],
    ['Distance', distanceKm ? `${distanceKm} km` : '—'],
    ['Rules', `${draft.smoking === 'allowed' ? 'Smoking allowed' : 'No smoking'} · ${draft.music} music · ${draft.genderPolicy === 'women_only' ? 'women only' : 'all members'} · ${draft.autoAccept ? 'instant booking' : 'request to join'}`],
  ];
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <dl className="divide-y rounded-xl border">
        {rows.map(([label, value]) => (
          <div key={label} className="grid gap-1 px-4 py-3 sm:grid-cols-[9rem_1fr] sm:gap-4">
            <dt className="text-[13px] font-medium text-muted-foreground">{label}</dt>
            <dd className="text-sm font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {occurrences > 1 && <Callout tone="info">You’re publishing {occurrences} rides at once. You can cancel a single ride or the whole series later.</Callout>}
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border p-4 text-sm leading-relaxed transition-colors hover:bg-muted/50">
        <Checkbox checked={agreed} onCheckedChange={(checked) => onAgree(checked === true)} className="mt-0.5" aria-label="I agree to the ride commitments" />
        <span>
          I’m offering this ride for free, as a favour to fellow campus members. I’ll honour confirmed passengers, drive safely and follow the{' '}
          <Link to="/safety" className="font-semibold text-brand-700 underline-offset-2 hover:underline" target="_blank">
            safety guidelines
          </Link>
          .
        </span>
      </label>
    </div>
  );
}

function PublishedState({ rides, onAnother }: { rides: Ride[]; onAnother: () => void }) {
  const first = rides[0]!;
  return (
    <Card className="mx-auto max-w-xl p-8 text-center shadow-raised">
      <span className="mx-auto inline-flex size-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 ring-8 ring-brand-50/60">
        <PartyPopper className="size-7" aria-hidden="true" />
      </span>
      <h2 className="mt-6 font-display text-2xl font-extrabold tracking-tight">{rides.length > 1 ? `${rides.length} rides are live` : 'Your ride is live'}</h2>
      <p className="mt-2 text-muted-foreground">
        {first.origin.name} → {first.destination.name}, {formatDateLabel(first.departAt)} at {formatTime(first.departAt)}. Passengers can find it now — you’ll be notified when someone asks to join.
      </p>
      <div className="mt-7 flex flex-col gap-2 sm:flex-row sm:justify-center">
        <Button asChild size="lg">
          <Link to={`/rides/${first.id}`}>View my ride</Link>
        </Button>
        <Button asChild size="lg" variant="outline">
          <Link to="/my-rides">My rides</Link>
        </Button>
        <Button size="lg" variant="ghost" onClick={onAnother}>
          Offer another
        </Button>
      </div>
    </Card>
  );
}
