import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { useApi, useAuth } from '@/app/providers';
import { Callout } from '@/components/common/form-bits';
import { FormField, Segmented } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch, Textarea } from '@/components/ui/form-controls';
import { useToast } from '@/components/ui/toast';
import { campusConfig } from '@/config/campus';
import { ApiError, toUserMessage } from '@/lib/errors';
import { preferencesSchema, profileSchema, type PreferencesValues, type ProfileValues } from '@/lib/validation';
import type { Profile } from '@/types/domain';

const NONE = '__none__';

export const TRAVEL_TIME_LABELS = {
  early_morning: 'Early morning (before 7:30)',
  morning: 'Morning (7:30–10:00)',
  afternoon: 'Afternoon',
  evening: 'Evening (after 4:00 PM)',
  flexible: 'Flexible',
} as const;

export const GENDER_LABELS = {
  female: 'Woman',
  male: 'Man',
  non_binary: 'Non-binary',
  undisclosed: 'Prefer not to say',
} as const;

interface ProfileDetailsFormProps {
  profile: Profile;
  onSaved?: () => void;
  submitLabel?: string;
}

export function ProfileDetailsForm({ profile, onSaved, submitLabel = 'Save changes' }: ProfileDetailsFormProps) {
  const api = useApi();
  const { refresh } = useAuth();
  const toast = useToast();

  const {
    register,
    control,
    handleSubmit,
    watch,
    setError,
    formState: { errors, isDirty },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      fullName: profile.fullName,
      phone: profile.phone ?? '',
      department: profile.department,
      year: profile.year,
      bio: profile.bio,
      gender: profile.gender,
    },
  });

  const departments = campusConfig.departments.includes(profile.department ?? '') || !profile.department
    ? campusConfig.departments
    : [profile.department, ...campusConfig.departments];
  const bio = watch('bio') ?? '';

  const save = useMutation({
    mutationFn: (values: ProfileValues) =>
      api.profiles.updateMe({
        fullName: values.fullName,
        phone: values.phone,
        department: values.department,
        year: profile.role === 'student' ? values.year : null,
        bio: values.bio?.trim() ? values.bio : null,
        gender: values.gender,
      }),
    onSuccess: async () => {
      await refresh();
      toast.success('Profile saved');
      onSaved?.();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.fieldErrors) {
        for (const [field, message] of Object.entries(error.fieldErrors)) {
          if (field in profileSchema.shape) setError(field as keyof ProfileValues, { message });
        }
      }
    },
  });

  return (
    <form onSubmit={handleSubmit((values) => save.mutate(values))} noValidate className="space-y-5">
      {save.isError && !(save.error instanceof ApiError && save.error.fieldErrors) && <Callout tone="error">{toUserMessage(save.error)}</Callout>}
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField label="Full name" htmlFor="pf-name" error={errors.fullName?.message}>
          <Input id="pf-name" autoComplete="name" aria-invalid={!!errors.fullName} {...register('fullName')} />
        </FormField>
        <FormField label="Phone number" htmlFor="pf-phone" error={errors.phone?.message} hint="Private — never shown to other members.">
          <Input id="pf-phone" type="tel" inputMode="tel" autoComplete="tel" aria-invalid={!!errors.phone} {...register('phone')} />
        </FormField>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <FormField label="Department" htmlFor="pf-dept" error={errors.department?.message}>
          <Controller
            control={control}
            name="department"
            render={({ field }) => (
              <Select value={field.value ?? NONE} onValueChange={(value) => field.onChange(value === NONE ? null : value)}>
                <SelectTrigger id="pf-dept" aria-label="Department">
                  <SelectValue placeholder="Choose your department" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Not set</SelectItem>
                  {departments.map((department) => (
                    <SelectItem key={department} value={department}>
                      {department}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
        {profile.role === 'student' && (
          <FormField label="Year of study" htmlFor="pf-year" error={errors.year?.message}>
            <Controller
              control={control}
              name="year"
              render={({ field }) => (
                <Select value={field.value ? String(field.value) : NONE} onValueChange={(value) => field.onChange(value === NONE ? null : Number(value))}>
                  <SelectTrigger id="pf-year" aria-label="Year of study">
                    <SelectValue placeholder="Choose your year" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Not set</SelectItem>
                    {[1, 2, 3, 4].map((year) => (
                      <SelectItem key={year} value={String(year)}>
                        Year {year}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
        )}
      </div>

      <FormField label="Gender" htmlFor="pf-gender" error={errors.gender?.message} hint="Optional. Only used to enforce women-only rides — never shown on your public profile.">
        <Controller
          control={control}
          name="gender"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="pf-gender" aria-label="Gender">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(GENDER_LABELS) as Array<keyof typeof GENDER_LABELS>).map((key) => (
                  <SelectItem key={key} value={key}>
                    {GENDER_LABELS[key]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </FormField>

      <FormField label="About you" htmlFor="pf-bio" error={errors.bio?.message} optional hint={`${bio.length}/280 — a line or two helps riders feel comfortable.`}>
        <Textarea id="pf-bio" rows={3} maxLength={280} placeholder="e.g. Third-year CSE, usually heading to campus before the 9:00 lab." aria-invalid={!!errors.bio} {...register('bio', { setValueAs: (v: string) => (v === '' ? null : v) })} />
      </FormField>

      <div className="flex justify-end">
        <Button type="submit" loading={save.isPending} disabled={!isDirty && !save.isError}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function PreferencesForm({ profile, onSaved, submitLabel = 'Save preferences' }: ProfileDetailsFormProps) {
  const api = useApi();
  const { refresh } = useAuth();
  const toast = useToast();
  const {
    control,
    handleSubmit,
    watch,
    formState: { isDirty },
  } = useForm<PreferencesValues>({
    resolver: zodResolver(preferencesSchema),
    defaultValues: profile.preferences,
  });
  const genderEnabled = watch('genderPreferenceEnabled');

  const save = useMutation({
    mutationFn: (values: PreferencesValues) => api.profiles.updatePreferences(values),
    onSuccess: async () => {
      await refresh();
      toast.success('Preferences saved', 'Find Ride will use them as your starting filters.');
      onSaved?.();
    },
  });

  return (
    <form onSubmit={handleSubmit((values) => save.mutate(values))} className="space-y-6">
      {save.isError && <Callout tone="error">{toUserMessage(save.error)}</Callout>}

      <FormField label="Preferred travel time" htmlFor="pr-time">
        <Controller
          control={control}
          name="preferredTravelTime"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="pr-time" aria-label="Preferred travel time">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(TRAVEL_TIME_LABELS) as Array<keyof typeof TRAVEL_TIME_LABELS>).map((key) => (
                  <SelectItem key={key} value={key}>
                    {TRAVEL_TIME_LABELS[key]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </FormField>

      <div className="grid gap-6 sm:grid-cols-2">
        <FormField label="Preferred ride type">
          <Controller
            control={control}
            name="preferredRideType"
            render={({ field }) => (
              <Segmented
                ariaLabel="Preferred ride type"
                value={field.value}
                onChange={field.onChange}
                options={[
                  { value: 'any', label: 'Any' },
                  { value: 'car', label: 'Car' },
                  { value: 'bike', label: 'Bike' },
                ]}
              />
            )}
          />
        </FormField>
        <FormField label="Music in the car">
          <Controller
            control={control}
            name="music"
            render={({ field }) => (
              <Segmented
                ariaLabel="Music preference"
                value={field.value}
                onChange={field.onChange}
                options={[
                  { value: 'any', label: 'Any' },
                  { value: 'soft', label: 'Soft' },
                  { value: 'quiet', label: 'Quiet' },
                ]}
              />
            )}
          />
        </FormField>
      </div>

      <FormField label="Smoking">
        <Controller
          control={control}
          name="smoking"
          render={({ field }) => (
            <Segmented
              ariaLabel="Smoking preference"
              value={field.value}
              onChange={field.onChange}
              options={[
                { value: 'no_smoking', label: 'No smoking' },
                { value: 'no_preference', label: 'No preference' },
              ]}
            />
          )}
        />
      </FormField>

      {campusConfig.features.genderPreference && (
        <div className="rounded-xl border bg-muted/40 p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold">Women-only rides</p>
              <p className="mt-0.5 text-[13px] text-muted-foreground">Opt in to filter for rides offered for women passengers only. Off by default.</p>
            </div>
            <Controller control={control} name="genderPreferenceEnabled" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Enable women-only ride preference" />} />
          </div>
          {genderEnabled && (
            <div className="mt-4">
              <Controller
                control={control}
                name="genderPreference"
                render={({ field }) => (
                  <Segmented
                    ariaLabel="Gender preference"
                    value={field.value}
                    onChange={field.onChange}
                    options={[
                      { value: 'any', label: 'Show all rides' },
                      { value: 'women_only', label: 'Prefer women-only rides' },
                    ]}
                  />
                )}
              />
            </div>
          )}
        </div>
      )}

      <div className="flex items-start justify-between gap-4 rounded-xl border p-4">
        <div>
          <p className="text-sm font-semibold">Show department and year</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Lets other members see your department on your public profile. Turn off to keep it private.</p>
        </div>
        <Controller control={control} name="showDepartment" render={({ field }) => <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Show department and year publicly" />} />
      </div>

      <div className="flex justify-end">
        <Button type="submit" loading={save.isPending} disabled={!isDirty}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
