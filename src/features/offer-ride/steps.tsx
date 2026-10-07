import { Bike, CarFront, Lightbulb, Minus, Plus, Plus as PlusIcon, X } from 'lucide-react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import { PlaceInput } from '@/components/common/PlaceInput';
import { FormField, Segmented } from '@/components/common/layout-bits';
import { MapCard } from '@/components/maps/MapCard';
import { RideCard } from '@/components/rides/RideCard';
import { Button } from '@/components/ui/button';
import { Input, Switch, Textarea } from '@/components/ui/form-controls';
import { Card } from '@/components/ui/primitives';
import { rideRules } from '@/config/rules';
import { describeRecurrence, expandRecurrence } from '@/lib/recurrence';
import { WEEKDAY_SHORT, addDays, formatDateLabel, formatTime, parseLocalDateTime, toLocalDateString } from '@/lib/time';
import type { RideDraft } from '@/lib/validation';
import type { PlaceRef, Profile, RideListing } from '@/types/domain';
import { cn } from '@/utils/cn';
import { orderStops, suggestStops, type RouteEstimate } from './draft';

export interface StepProps {
  form: UseFormReturn<RideDraft>;
  estimate: RouteEstimate | undefined;
  estimating: boolean;
  profile: Profile;
}

const short = (name: string) => name.replace(/ (Metro|Railway) Station| X Roads/, '');

/* ----------------------------------------------------------------- 1 route */

export function StepRoute({ form, estimate, estimating }: StepProps) {
  const {
    control,
    watch,
    setValue,
    formState: { errors },
  } = form;
  const origin = watch('origin');
  const destination = watch('destination');
  const stops = watch('stops');
  const suggestions = origin && destination ? suggestStops(origin, destination, stops) : [];

  const addStop = (place: PlaceRef) => {
    if (!origin || !destination) return;
    setValue('stops', orderStops(origin, destination, [...stops, place]), { shouldDirty: true });
  };
  const stopError = (index: number) => {
    const entry = errors.stops;
    if (!entry || !Array.isArray(entry)) return undefined;
    return entry[index]?.message;
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-5">
        <FormField label="Starting point" htmlFor="or-origin" error={errors.origin?.message}>
          <Controller control={control} name="origin" render={({ field }) => <PlaceInput id="or-origin" tone="origin" placeholder="Where does your ride start?" value={field.value} onChange={field.onChange} invalid={!!errors.origin} />} />
        </FormField>

        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium text-ink-800">Pickup stops on the way <span className="font-normal text-ink-400">(optional, up to {rideRules.maxStops})</span></legend>
          <ul className="space-y-2.5">
            {stops.map((stop, index) => (
              <li key={`${stop.name}-${index}`}>
                <div className="flex items-start gap-2">
                  <div className="flex-1">
                    <PlaceInput
                      id={`or-stop-${index}`}
                      tone="origin"
                      rich={false}
                      placeholder="Search a stop"
                      value={stop}
                      onChange={(place) => {
                        if (!origin || !destination) return;
                        const next = [...stops];
                        if (place) next[index] = place;
                        else next.splice(index, 1);
                        setValue('stops', place ? orderStops(origin, destination, next) : next, { shouldDirty: true });
                      }}
                    />
                  </div>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove stop ${stop.name}`} onClick={() => setValue('stops', stops.filter((_, i) => i !== index), { shouldDirty: true })}>
                    <X />
                  </Button>
                </div>
                {stopError(index) && <p role="alert" className="mt-1 text-[13px] font-medium text-destructive">{stopError(index)}</p>}
              </li>
            ))}
          </ul>
          {suggestions.length > 0 && stops.length < rideRules.maxStops && (
            <div className="mt-3 rounded-xl bg-brand-50/60 p-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-brand-800">
                <Lightbulb className="size-3.5" aria-hidden="true" /> Landmarks along your route — riders can board here
              </p>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((place) => (
                  <Button key={place.name} type="button" variant="outline" size="sm" onClick={() => addStop(place)}>
                    <PlusIcon /> {short(place.name)}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </fieldset>

        <FormField label="Destination" htmlFor="or-destination" error={errors.destination?.message}>
          <Controller control={control} name="destination" render={({ field }) => <PlaceInput id="or-destination" tone="destination" placeholder="Where does it end?" value={field.value} onChange={field.onChange} invalid={!!errors.destination} />} />
        </FormField>
      </div>

      <RoutePreview draft={watch()} estimate={estimate} estimating={estimating} />
    </div>
  );
}

function RoutePreview({ draft, estimate, estimating }: { draft: RideDraft; estimate: RouteEstimate | undefined; estimating: boolean }) {
  const { origin, destination, stops } = draft;
  if (!origin || !destination) {
    return (
      <Card className="flex min-h-64 items-center justify-center bg-muted/40 p-6 text-center text-sm text-muted-foreground">
        Choose a start and a destination to preview the route.
      </Card>
    );
  }
  return (
    <MapCard
      title="Route preview"
      subtitle={estimate ? `${estimate.distanceKm} km · about ${estimate.durationMin} min${estimating ? ' (updating…)' : ''}` : 'Estimating…'}
      markers={[
        { id: 'o', position: origin, kind: 'origin', label: origin.name },
        ...stops.map((stop, index) => ({ id: `s${index}`, position: stop, kind: 'stop' as const, label: short(stop.name) })),
        { id: 'd', position: destination, kind: 'destination', label: destination.name },
      ]}
      routes={[{ id: 'route', points: estimate?.geometry ?? [origin, ...stops, destination], animate: true }]}
      ariaLabel="Preview of your route"
      aspectClassName="aspect-[4/3]"
    />
  );
}

/* ------------------------------------------------------------ 2 date & time */

const DAYS = [1, 2, 3, 4, 5, 6, 0] as const;

export function StepSchedule({ form }: StepProps) {
  const {
    control,
    register,
    watch,
    setValue,
    formState: { errors },
  } = form;
  const date = watch('date');
  const time = watch('time');
  const recurrence = watch('recurrence');
  const occurrences = /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{2}:\d{2}$/.test(time) ? expandRecurrence(parseLocalDateTime(date, time), recurrence) : [];
  const tomorrow = toLocalDateString(addDays(new Date(), 1));

  const presets = [
    { label: 'Tomorrow 7:30 AM', date: tomorrow, time: '07:30' },
    { label: 'Tomorrow 8:15 AM', date: tomorrow, time: '08:15' },
    { label: 'Tomorrow 5:30 PM', date: tomorrow, time: '17:30' },
  ];
  const recurrenceError = typeof errors.recurrence?.message === 'string' ? errors.recurrence.message : undefined;

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="First departure date" htmlFor="or-date" error={errors.date?.message}>
          <Input id="or-date" type="date" min={toLocalDateString(new Date())} aria-invalid={!!errors.date} {...register('date')} />
        </FormField>
        <FormField label="Departure time" htmlFor="or-time" error={errors.time?.message}>
          <Input id="or-time" type="time" aria-invalid={!!errors.time} {...register('time')} />
        </FormField>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Quick picks">
        {presets.map((preset) => (
          <Button key={preset.label} type="button" variant="outline" size="sm" onClick={() => { setValue('date', preset.date, { shouldValidate: true }); setValue('time', preset.time, { shouldValidate: true }); }}>
            {preset.label}
          </Button>
        ))}
      </div>

      <FormField label="Repeat" error={recurrenceError}>
        <Controller
          control={control}
          name="recurrence"
          render={({ field }) => (
            <div className="space-y-4">
              <Segmented
                ariaLabel="Repeat"
                fullWidth
                value={field.value.kind}
                onChange={(kind) => field.onChange({ ...field.value, kind, days: kind === 'selected' && field.value.days.length === 0 ? [1, 3, 5] : field.value.days })}
                options={[
                  { value: 'none', label: 'One-time' },
                  { value: 'weekdays', label: 'Every weekday' },
                  { value: 'selected', label: 'Selected days' },
                  { value: 'weekly', label: 'Weekly' },
                ]}
              />
              {field.value.kind === 'selected' && (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Days of the week">
                  {DAYS.map((day) => {
                    const on = field.value.days.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        aria-pressed={on}
                        onClick={() => field.onChange({ ...field.value, days: on ? field.value.days.filter((d) => d !== day) : [...field.value.days, day] })}
                        className={cn(
                          'h-10 min-w-12 rounded-lg border px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          on ? 'border-brand-600 bg-brand-600 text-white' : 'bg-card text-ink-700 hover:bg-muted',
                        )}
                      >
                        {WEEKDAY_SHORT[day]}
                      </button>
                    );
                  })}
                </div>
              )}
              {field.value.kind !== 'none' && (
                <div className="flex items-center gap-3">
                  <span className="text-[13px] font-medium text-ink-700">Publish for</span>
                  <Segmented
                    ariaLabel="Number of weeks"
                    size="sm"
                    value={field.value.weeks}
                    onChange={(weeks) => field.onChange({ ...field.value, weeks })}
                    options={[1, 2, 3, 4].map((w) => ({ value: w, label: `${w} wk` }))}
                  />
                </div>
              )}
            </div>
          )}
        />
      </FormField>

      {occurrences.length > 0 && (
        <Card className="bg-muted/40 p-4">
          <p className="text-sm font-semibold">{describeRecurrence(recurrence)}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {occurrences.length === 1 ? '1 ride will be published:' : `${occurrences.length} rides will be published:`}{' '}
            {occurrences.slice(0, 6).map((d) => `${formatDateLabel(d)} ${formatTime(d)}`).join(' · ')}
            {occurrences.length > 6 && ` · +${occurrences.length - 6} more`}
          </p>
        </Card>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- 3 seats */

export function StepSeats({ form }: StepProps) {
  const {
    control,
    register,
    watch,
    setValue,
    formState: { errors },
  } = form;
  const vehicleType = watch('vehicleType');
  const seats = watch('seatsTotal');
  const maxSeats = vehicleType === 'bike' ? rideRules.maxSeatsBike : rideRules.maxSeatsCar;

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <FormField label="Vehicle">
        <Controller
          control={control}
          name="vehicleType"
          render={({ field }) => (
            <Segmented
              ariaLabel="Vehicle type"
              fullWidth
              value={field.value}
              onChange={(value) => {
                field.onChange(value);
                setValue('seatsTotal', value === 'bike' ? 1 : Math.max(2, Math.min(seats, rideRules.maxSeatsCar)), { shouldValidate: true });
              }}
              options={[
                { value: 'car', label: <><CarFront /> Car</> },
                { value: 'bike', label: <><Bike /> Bike / scooter</> },
              ]}
            />
          )}
        />
      </FormField>
      <FormField label="Describe your vehicle" htmlFor="or-vehicle" error={errors.vehicleLabel?.message} hint="Colour and model help riders spot you at the pickup point. Number plates are not shown.">
        <Input id="or-vehicle" placeholder={vehicleType === 'bike' ? 'e.g. Black Honda Activa' : 'e.g. White Hyundai i20'} aria-invalid={!!errors.vehicleLabel} {...register('vehicleLabel')} />
      </FormField>
      <FormField label="Seats you can offer" error={errors.seatsTotal?.message} hint={vehicleType === 'bike' ? 'A bike carries one passenger.' : 'Not counting yourself.'}>
        <div className="inline-flex items-center rounded-lg border bg-card shadow-xs" role="group" aria-label="Seats offered">
          <Button type="button" variant="ghost" size="icon" className="rounded-r-none" disabled={seats <= 1} onClick={() => setValue('seatsTotal', seats - 1, { shouldValidate: true })} aria-label="Fewer seats">
            <Minus />
          </Button>
          <span className="min-w-14 text-center font-display text-xl font-extrabold tabular-nums" aria-live="polite">
            {seats}
          </span>
          <Button type="button" variant="ghost" size="icon" className="rounded-l-none" disabled={seats >= maxSeats} onClick={() => setValue('seatsTotal', seats + 1, { shouldValidate: true })} aria-label="More seats">
            <Plus />
          </Button>
        </div>
      </FormField>
    </div>
  );
}

/* ------------------------------------------------------------ 4 preferences */

export function StepPreferences({ form, profile }: StepProps) {
  const {
    control,
    register,
    watch,
    formState: { errors },
  } = form;
  const notes = watch('notes');
  const canWomenOnly = profile.gender === 'female';

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <FormField label="Smoking">
        <Controller control={control} name="smoking" render={({ field }) => <Segmented ariaLabel="Smoking" fullWidth value={field.value} onChange={field.onChange} options={[{ value: 'not_allowed', label: 'Not allowed' }, { value: 'allowed', label: 'Allowed' }]} />} />
      </FormField>
      <FormField label="Music">
        <Controller control={control} name="music" render={({ field }) => <Segmented ariaLabel="Music" fullWidth value={field.value} onChange={field.onChange} options={[{ value: 'quiet', label: 'Quiet' }, { value: 'soft', label: 'Soft' }, { value: 'lively', label: 'Lively' }]} />} />
      </FormField>
      <FormField label="Who can join" hint={canWomenOnly ? undefined : 'Women-only rides can be offered by drivers who identify as women (set in your profile).'}>
        <Controller
          control={control}
          name="genderPolicy"
          render={({ field }) => (
            <Segmented ariaLabel="Who can join" fullWidth value={field.value} onChange={(value) => (value === 'women_only' && !canWomenOnly ? undefined : field.onChange(value))} options={[{ value: 'anyone', label: 'Any verified member' }, { value: 'women_only', label: 'Women only' }]} />
          )}
        />
      </FormField>
      <div className="flex items-start justify-between gap-4 rounded-xl border p-4">
        <div>
          <p className="text-sm font-semibold">Instant booking</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Confirm passengers automatically instead of reviewing each request.</p>
        </div>
        <Controller control={control} name="autoAccept" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Instant booking" />} />
      </div>
      <FormField label="Note for passengers" htmlFor="or-notes" optional error={errors.notes?.message} hint={`${notes.length}/${rideRules.notesMaxLength}`}>
        <Textarea id="or-notes" rows={3} maxLength={rideRules.notesMaxLength} placeholder="e.g. I leave from the Nallagandla signal sharp at 7:35." aria-invalid={!!errors.notes} {...register('notes')} />
      </FormField>
    </div>
  );
}

/* ---------------------------------------------------------------- 5 preview */

export function StepPreview({ listing, estimate }: { listing: RideListing | null; estimate: RouteEstimate | undefined }) {
  if (!listing || !estimate) return <p className="text-sm text-muted-foreground">Complete the earlier steps to see a preview.</p>;
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <p className="text-sm text-muted-foreground">This is how passengers will see your ride in their results.</p>
      <div inert className="select-none">
        <RideCard ride={listing} />
      </div>
      <MapCard
        title="Route passengers will see"
        subtitle={`${estimate.distanceKm} km · about ${estimate.durationMin} min`}
        markers={listing.stops.map((stop) => ({ id: stop.id, position: stop, kind: stop.kind === 'origin' ? 'origin' : stop.kind === 'destination' ? 'destination' : 'stop', label: stop.kind === 'stop' ? short(stop.name) : stop.name }))}
        routes={[{ id: 'preview', points: estimate.geometry, animate: true }]}
        ariaLabel="Route preview"
        aspectClassName="aspect-[16/8]"
      />
    </div>
  );
}
