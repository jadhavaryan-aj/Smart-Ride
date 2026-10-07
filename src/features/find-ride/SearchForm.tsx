import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowUpDown, ChevronDown, Minus, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';
import { useState } from 'react';
import { useProfile } from '@/app/providers';
import { PlaceInput } from '@/components/common/PlaceInput';
import { FormField, Segmented } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Input, Label, Switch } from '@/components/ui/form-controls';
import { Card } from '@/components/ui/primitives';
import { campusConfig } from '@/config/campus';
import { toLocalDateString } from '@/lib/time';
import { rideSearchSchema } from '@/lib/validation';
import type { RideSearchQuery } from '@/types/matching';
import { cn } from '@/utils/cn';

interface SearchFormProps {
  initial: RideSearchQuery;
  onSearch: (query: RideSearchQuery) => void;
  searching?: boolean;
}

function Stepper({ value, onChange, min, max, label }: { value: number; onChange: (value: number) => void; min: number; max: number; label: string }) {
  return (
    <div className="inline-flex items-center rounded-lg border bg-card shadow-xs" role="group" aria-label={label}>
      <Button type="button" variant="ghost" size="icon-sm" className="rounded-r-none" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Decrease ${label.toLowerCase()}`}>
        <Minus />
      </Button>
      <span className="min-w-10 text-center font-display text-sm font-bold tabular-nums" aria-live="polite">
        {value}
      </span>
      <Button type="button" variant="ghost" size="icon-sm" className="rounded-l-none" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`Increase ${label.toLowerCase()}`}>
        <Plus />
      </Button>
    </div>
  );
}

const WINDOW_OPTIONS = [
  { value: 15, label: '±15 min' },
  { value: 30, label: '±30 min' },
  { value: 60, label: '±1 hr' },
  { value: 120, label: '±2 hr' },
] as const;

export function SearchForm({ initial, onSearch, searching }: SearchFormProps) {
  const profile = useProfile();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const {
    control,
    register,
    handleSubmit,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<RideSearchQuery>({
    resolver: zodResolver(rideSearchSchema) as unknown as Resolver<RideSearchQuery>,
    defaultValues: initial,
    // Replacing `initial` (a saved search, a suggested fix) resets the form to it.
    values: initial,
  });
  const watched = useWatch({ control });

  const timeMode = useWatch({ control, name: 'timeMode' });
  const canWomenOnly = campusConfig.features.genderPreference && profile.gender === 'female';

  const swap = () => {
    const [from, to] = [getValues('from'), getValues('to')];
    setValue('from', to?.name ? to : { name: '', lat: 0, lng: 0 }, { shouldValidate: false });
    setValue('to', from?.name ? from : { name: '', lat: 0, lng: 0 }, { shouldValidate: false });
  };

  const activeFilters =
    (watched.departureWindowMin !== undefined && watched.departureWindowMin !== 30 ? 1 : 0) +
    ((watched.minSeats ?? 1) > 1 ? 1 : 0) +
    ((watched.minRating ?? 0) > 0 ? 1 : 0) +
    (watched.preferences?.smoking && watched.preferences.smoking !== 'any' ? 1 : 0) +
    (watched.preferences?.music && watched.preferences.music !== 'any' ? 1 : 0) +
    (watched.preferences?.vehicle && watched.preferences.vehicle !== 'any' ? 1 : 0) +
    (watched.preferences?.womenOnly ? 1 : 0);

  const placeError = (key: 'from' | 'to') => {
    const error = errors[key];
    if (!error) return undefined;
    return typeof error.message === 'string' ? error.message : key === 'from' ? 'Choose a pickup point' : 'Choose a destination';
  };

  return (
    <Card className="p-5 shadow-raised">
      <form
        onSubmit={handleSubmit((values) => onSearch({ ...values, from: values.from!, to: values.to! }))}
        noValidate
        aria-label="Find a ride"
        className="space-y-4"
      >
        <div className="space-y-1">
          <FormField label="From" htmlFor="fr-from" error={placeError('from')}>
            <Controller
              control={control}
              name="from"
              render={({ field }) => (
                <PlaceInput id="fr-from" tone="origin" placeholder="Pickup point" value={field.value?.name ? field.value : null} onChange={field.onChange} invalid={!!errors.from} describedBy={errors.from ? 'fr-from-error' : undefined} />
              )}
            />
          </FormField>
          <div className="flex justify-end">
            <Button type="button" variant="ghost" size="sm" className="h-7 gap-1.5 text-xs text-ink-600" onClick={swap}>
              <ArrowUpDown /> Swap
            </Button>
          </div>
          <FormField label="To" htmlFor="fr-to" error={placeError('to')}>
            <Controller
              control={control}
              name="to"
              render={({ field }) => (
                <PlaceInput id="fr-to" tone="destination" placeholder="Destination" value={field.value?.name ? field.value : null} onChange={field.onChange} invalid={!!errors.to} describedBy={errors.to ? 'fr-to-error' : undefined} />
              )}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Date" htmlFor="fr-date" error={errors.date?.message}>
            <Input id="fr-date" type="date" min={toLocalDateString(new Date())} aria-invalid={!!errors.date} {...register('date')} />
          </FormField>
          <FormField label={timeMode === 'arrive' ? 'Arrive by' : 'Leave at'} htmlFor="fr-time" error={errors.time?.message}>
            <Input id="fr-time" type="time" aria-invalid={!!errors.time} {...register('time')} />
          </FormField>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Controller
            control={control}
            name="timeMode"
            render={({ field }) => (
              <Segmented
                ariaLabel="Time mode"
                size="sm"
                value={field.value}
                onChange={field.onChange}
                options={[
                  { value: 'arrive', label: 'Arrive by' },
                  { value: 'depart', label: 'Depart at' },
                ]}
              />
            )}
          />
          <div className="flex items-center gap-2.5">
            <Label htmlFor="fr-pax" className="text-ink-600">
              Passengers
            </Label>
            <Controller control={control} name="passengers" render={({ field }) => <Stepper label="Passengers" value={field.value} onChange={field.onChange} min={1} max={4} />} />
          </div>
        </div>
        {errors.passengers && <p role="alert" className="text-[13px] font-medium text-destructive">{errors.passengers.message}</p>}

        <div className="rounded-xl border">
          <button
            type="button"
            onClick={() => setFiltersOpen((open) => !open)}
            aria-expanded={filtersOpen}
            aria-controls="advanced-filters"
            className="flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-3 text-sm font-semibold transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="inline-flex items-center gap-2">
              <SlidersHorizontal className="size-4 text-ink-500" aria-hidden="true" /> Advanced filters
              {activeFilters > 0 && <span className="rounded-full bg-brand-100 px-2 py-0.5 text-xs font-bold text-brand-800">{activeFilters}</span>}
            </span>
            <ChevronDown className={cn('size-4 text-ink-400 transition-transform', filtersOpen && 'rotate-180')} aria-hidden="true" />
          </button>
          {filtersOpen && (
            <div id="advanced-filters" className="space-y-5 border-t p-3.5">
              <FormField label="Departure window">
                <Controller control={control} name="departureWindowMin" render={({ field }) => <Segmented ariaLabel="Departure window" size="sm" fullWidth value={field.value} onChange={field.onChange} options={WINDOW_OPTIONS.map((o) => ({ ...o }))} />} />
              </FormField>

              <div className="grid grid-cols-2 gap-4">
                <FormField label="Min. seats">
                  <Controller control={control} name="minSeats" render={({ field }) => <Stepper label="Minimum seats" value={field.value} onChange={field.onChange} min={1} max={4} />} />
                </FormField>
                <FormField label="Driver rating">
                  <Controller
                    control={control}
                    name="minRating"
                    render={({ field }) => (
                      <Segmented
                        ariaLabel="Minimum driver rating"
                        size="sm"
                        value={field.value}
                        onChange={field.onChange}
                        options={[
                          { value: 0, label: 'Any' },
                          { value: 4, label: '4+' },
                          { value: 4.5, label: '4.5+' },
                        ]}
                      />
                    )}
                  />
                </FormField>
              </div>

              <FormField label="Vehicle">
                <Controller
                  control={control}
                  name="preferences.vehicle"
                  render={({ field }) => (
                    <Segmented ariaLabel="Vehicle type" size="sm" fullWidth value={field.value} onChange={field.onChange} options={[{ value: 'any', label: 'Any' }, { value: 'car', label: 'Car' }, { value: 'bike', label: 'Bike' }]} />
                  )}
                />
              </FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Smoking">
                  <Controller control={control} name="preferences.smoking" render={({ field }) => <Segmented ariaLabel="Smoking" size="sm" fullWidth value={field.value} onChange={field.onChange} options={[{ value: 'any', label: 'Any' }, { value: 'not_allowed', label: 'No smoking' }]} />} />
                </FormField>
                <FormField label="Music">
                  <Controller control={control} name="preferences.music" render={({ field }) => <Segmented ariaLabel="Music" size="sm" fullWidth value={field.value} onChange={field.onChange} options={[{ value: 'any', label: 'Any' }, { value: 'soft', label: 'Soft' }, { value: 'quiet', label: 'Quiet' }]} />} />
                </FormField>
              </div>
              {canWomenOnly && (
                <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 p-3">
                  <div>
                    <p className="text-sm font-semibold">Women-only rides</p>
                    <p className="text-[13px] text-muted-foreground">Only show rides offered for women passengers.</p>
                  </div>
                  <Controller control={control} name="preferences.womenOnly" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Only women-only rides" />} />
                </div>
              )}
            </div>
          )}
        </div>

        <Button type="submit" size="lg" className="w-full" loading={searching}>
          <Search /> Find Smart Matches
        </Button>
      </form>
    </Card>
  );
}
