import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, IdCard, Loader2, ScanText, Send } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm, type Path } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useApi, useAuth } from '@/app/providers';
import { Callout } from '@/components/common/form-bits';
import { FormField } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Textarea } from '@/components/ui/form-controls';
import { Progress } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { campusConfig } from '@/config/campus';
import { qk } from '@/hooks/queryKeys';
import { toUserMessage } from '@/lib/errors';
import { extractIdFields } from '@/lib/ocr/recognize';
import { createApplicantDetailsSchema, type ApplicantDetailsValues } from '@/lib/validation';
import type { CampusVerification } from '@/types/domain';
import { AutoFilledTag } from './AutoFilledTag';
import { DocumentPicker } from './DocumentPicker';
import { StepProgress } from './StepProgress';
import { clearDraft, loadDraft, useDraftAutosave, type AutoFilled } from './useApplicationDraft';

type DetailField = 'fullName' | 'studentIdRef' | 'dateOfBirth';
const DETAIL_FIELDS: readonly DetailField[] = ['fullName', 'studentIdRef', 'dateOfBirth'];

type OcrState = { state: 'idle' } | { state: 'running'; progress: number } | { state: 'done'; found: number } | { state: 'failed' };

/**
 * ID-review application in three steps: personal information → photo of the ID → review and submit.
 * Progress is saved as the member moves, every step is validated before moving on, and the photo is
 * shrunk (and optionally read for details) on the member's own device.
 */
export function ApplicationWizard({ verification }: { verification: CampusVerification }) {
  const { t } = useTranslation();
  const api = useApi();
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const userId = verification.userId;

  const draft = useMemo(() => loadDraft(userId), [userId]);
  const [step, setStep] = useState(draft?.step ?? 0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [autoFilled, setAutoFilled] = useState<AutoFilled>(draft?.autoFilled ?? {});
  const [useOcr, setUseOcr] = useState(true);
  const [ocr, setOcr] = useState<OcrState>({ state: 'idle' });
  const [suggestions, setSuggestions] = useState<Partial<Record<DetailField, string>>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [photoMissing, setPhotoMissing] = useState(false);
  const edited = useRef(new Set<DetailField>());
  const stepHeading = useRef<HTMLHeadingElement>(null);

  // The same rules the backend applies, worded in the member's language.
  const schema = useMemo(
    () =>
      createApplicantDetailsSchema({
        nameShort: t('verification.errors.nameShort'),
        nameLong: t('verification.errors.nameLong'),
        nameChars: t('verification.errors.nameChars'),
        idShort: t('verification.errors.idShort'),
        idLong: t('verification.errors.idLong'),
        idChars: t('verification.errors.idChars'),
        dob: t('verification.errors.dob'),
        note: t('verification.errors.note'),
      }),
    [t],
  );

  const form = useForm<ApplicantDetailsValues>({
    resolver: zodResolver(schema),
    mode: 'onBlur',
    defaultValues: draft?.values ?? {
      fullName: verification.applicantName ?? profile?.fullName ?? '',
      studentIdRef: verification.studentIdRef ?? '',
      dateOfBirth: verification.applicantDob ?? '',
      note: verification.note ?? '',
    },
  });
  const { register, handleSubmit, getValues, setValue, trigger, watch, formState } = form;
  const values = watch();

  // Autosave the typing (never the photo) every time anything changes.
  useDraftAutosave(userId, { step, values, autoFilled, ocrUsed: Object.keys(autoFilled).length > 0, savedAt: '' }, true);

  // Move keyboard and screen-reader focus to the new step's heading.
  useEffect(() => {
    stepHeading.current?.focus();
  }, [step]);

  const steps = [t('verification.step.details'), t('verification.step.document'), t('verification.step.review')];

  const submit = useMutation({
    mutationFn: () => {
      const current = getValues();
      if (!photo) throw new Error(t('verification.photoRequired'));
      return api.verification.submitApplication({
        studentIdRef: current.studentIdRef,
        fullName: current.fullName,
        dateOfBirth: current.dateOfBirth || null,
        note: current.note || undefined,
        document: photo,
        ocrUsed: DETAIL_FIELDS.some((field) => autoFilled[field] !== undefined && autoFilled[field] === current[field]),
      });
    },
    onSuccess: async () => {
      clearDraft(userId);
      await queryClient.invalidateQueries({ queryKey: qk.verification });
      toast.success(t('verification.submittedTitle'), t('verification.submittedBody'));
    },
  });

  /* ------------------------------------------------------------- text recognition */

  const register_ = (name: Path<ApplicantDetailsValues>) =>
    register(name, {
      onChange: () => {
        if ((DETAIL_FIELDS as readonly string[]).includes(name)) edited.current.add(name as DetailField);
      },
    });

  const readPhoto = async (file: File) => {
    if (!useOcr) return;
    setOcr({ state: 'running', progress: 0 });
    try {
      const found = await extractIdFields(file, (progress) => setOcr({ state: 'running', progress }));
      const next: AutoFilled = {};
      const offered: Partial<Record<DetailField, string>> = {};
      const read: Record<DetailField, string | null> = { fullName: found.fullName, studentIdRef: found.idNumber, dateOfBirth: found.dateOfBirth };
      for (const field of DETAIL_FIELDS) {
        const value = read[field];
        if (!value) continue;
        // Fill what the member has not typed themselves; offer the rest as a suggestion.
        if (!edited.current.has(field) || getValues(field).trim() === '') {
          setValue(field, value, { shouldValidate: true, shouldDirty: true });
          next[field] = value;
        } else if (getValues(field) !== value) {
          offered[field] = value;
        }
      }
      setAutoFilled((previous) => ({ ...previous, ...next }));
      setSuggestions(offered);
      setOcr({ state: 'done', found: Object.keys(next).length + Object.keys(offered).length });
    } catch {
      setOcr({ state: 'failed' });
    }
  };

  const onPhoto = (file: File) => {
    setPhoto(file);
    setPhotoMissing(false);
    setSuggestions({});
    void readPhoto(file);
  };

  const clearPhoto = () => {
    setPhoto(null);
    setOcr({ state: 'idle' });
    setSuggestions({});
  };

  const tagged = (field: DetailField) => autoFilled[field] !== undefined && autoFilled[field] === values[field];

  /* ------------------------------------------------------------------- navigation */

  const next = async () => {
    if (step === 0) {
      if (await trigger(['fullName', 'studentIdRef', 'dateOfBirth'])) setStep(1);
      return;
    }
    if (step === 1) {
      const valid = await trigger(['fullName', 'studentIdRef', 'dateOfBirth']);
      if (!photo) {
        setPhotoMissing(true);
        return;
      }
      if (valid) setStep(2);
    }
  };

  /* ----------------------------------------------------------------------- views */

  const detailInputs = (idPrefix: string) => (
    <div className="space-y-4">
      <FormField
        label={t('verification.fields.fullName')}
        htmlFor={`${idPrefix}-name`}
        error={formState.errors.fullName?.message}
        hint={tagged('fullName') ? <AutoFilledTag /> : t('verification.fields.fullNameHint')}
      >
        <Input id={`${idPrefix}-name`} autoComplete="name" aria-invalid={!!formState.errors.fullName} {...register_('fullName')} />
      </FormField>
      {suggestions.fullName && <Suggestion label={t('verification.suggestName')} value={suggestions.fullName} onUse={() => acceptSuggestion('fullName')} />}

      <FormField
        label={t('verification.fields.studentId')}
        htmlFor={`${idPrefix}-id`}
        error={formState.errors.studentIdRef?.message}
        hint={tagged('studentIdRef') ? <AutoFilledTag /> : t('verification.fields.studentIdHint')}
      >
        <Input id={`${idPrefix}-id`} autoComplete="off" placeholder="22071A0501" aria-invalid={!!formState.errors.studentIdRef} {...register_('studentIdRef')} />
      </FormField>
      {suggestions.studentIdRef && <Suggestion label={t('verification.suggestId')} value={suggestions.studentIdRef} onUse={() => acceptSuggestion('studentIdRef')} />}

      <FormField
        label={t('verification.fields.dob')}
        htmlFor={`${idPrefix}-dob`}
        optional
        error={formState.errors.dateOfBirth?.message}
        hint={tagged('dateOfBirth') ? <AutoFilledTag /> : t('verification.fields.dobHint')}
      >
        <Input id={`${idPrefix}-dob`} type="text" inputMode="numeric" autoComplete="bday" placeholder="YYYY-MM-DD" aria-invalid={!!formState.errors.dateOfBirth} {...register_('dateOfBirth')} />
      </FormField>
      {suggestions.dateOfBirth && <Suggestion label={t('verification.suggestDob')} value={suggestions.dateOfBirth} onUse={() => acceptSuggestion('dateOfBirth')} />}
    </div>
  );

  const acceptSuggestion = (field: DetailField) => {
    const value = suggestions[field];
    if (!value) return;
    setValue(field, value, { shouldValidate: true, shouldDirty: true });
    edited.current.delete(field);
    setAutoFilled((previous) => ({ ...previous, [field]: value }));
    setSuggestions((previous) => {
      const { [field]: _used, ...rest } = previous;
      return rest;
    });
  };

  const rejected = verification.status === 'rejected';

  return (
    <form onSubmit={handleSubmit(() => submit.mutate())} noValidate className="space-y-6" aria-labelledby="application-title">
      <div className="flex items-start gap-4">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-saffron-50 text-saffron-600">
          <IdCard className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id="application-title" className="font-display text-lg font-bold tracking-tight">
            {rejected ? t('verification.titleRejected') : t('verification.title')}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t('verification.intro', { college: campusConfig.collegeShortName })}</p>
        </div>
      </div>

      {rejected && verification.rejectionReason && (
        <Callout tone="error" title={t('verification.reviewerReason')}>
          {verification.rejectionReason}
        </Callout>
      )}
      {draft && step === draft.step && !formState.isDirty && !photo && (
        <Callout tone="info">{t('verification.draftRestored')}</Callout>
      )}

      <StepProgress steps={steps} current={step} />

      {submit.isError && <Callout tone="error">{toUserMessage(submit.error)}</Callout>}

      {step === 0 && (
        <section aria-labelledby="step-details" className="space-y-5">
          <h3 id="step-details" ref={stepHeading} tabIndex={-1} className="font-display text-base font-bold outline-none">
            {t('verification.step.details')}
          </h3>
          {detailInputs('s1')}
        </section>
      )}

      {step === 1 && (
        <section aria-labelledby="step-document" className="space-y-5">
          <h3 id="step-document" ref={stepHeading} tabIndex={-1} className="font-display text-base font-bold outline-none">
            {t('verification.step.document')}
          </h3>
          <DocumentPicker file={photo} onReady={onPhoto} onClear={clearPhoto} />
          {photoMissing && <Callout tone="error">{t('verification.photoRequired')}</Callout>}

          <label className="flex cursor-pointer items-start gap-3 text-[13px]">
            <Checkbox checked={useOcr} onCheckedChange={(checked) => setUseOcr(checked === true)} className="mt-0.5" aria-describedby="ocr-note" />
            <span>
              <span className="block font-medium">{t('verification.readMyId')}</span>
              <span id="ocr-note" className="text-muted-foreground">
                {t('verification.readMyIdNote')}
              </span>
            </span>
          </label>

          {ocr.state === 'running' && (
            <div role="status" className="space-y-2 rounded-xl bg-brand-50 p-3.5 text-[13px] text-brand-900">
              <p className="flex items-center gap-2 font-medium">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('verification.reading')}
              </p>
              <Progress value={ocr.progress * 100} label={t('verification.reading')} />
            </div>
          )}
          {ocr.state === 'failed' && <Callout tone="info">{t('verification.readFailed')}</Callout>}
          {ocr.state === 'done' && ocr.found === 0 && <Callout tone="info">{t('verification.readNothing')}</Callout>}

          {photo && (
            <fieldset className="space-y-4 rounded-xl border p-4">
              <legend className="flex items-center gap-2 px-1 text-sm font-semibold">
                <ScanText className="size-4 text-brand-600" aria-hidden="true" /> {t('verification.detailsFound')}
              </legend>
              {detailInputs('s2')}
            </fieldset>
          )}
        </section>
      )}

      {step === 2 && (
        <section aria-labelledby="step-review" className="space-y-5">
          <h3 id="step-review" ref={stepHeading} tabIndex={-1} className="font-display text-base font-bold outline-none">
            {t('verification.step.review')}
          </h3>
          <dl className="grid gap-3 rounded-xl bg-muted/60 p-4 text-sm sm:grid-cols-2">
            <Summary label={t('verification.fields.fullName')} value={values.fullName} tag={tagged('fullName')} />
            <Summary label={t('verification.fields.studentId')} value={values.studentIdRef} tag={tagged('studentIdRef')} mono />
            <Summary label={t('verification.fields.dob')} value={values.dateOfBirth || t('verification.notProvided')} tag={tagged('dateOfBirth')} />
            <Summary label={t('verification.document')} value={photo ? t('verification.photoReady', { size: `${Math.max(1, Math.round(photo.size / 1024))} KB` }) : t('verification.notProvided')} />
          </dl>
          <FormField label={t('verification.noteLabel')} htmlFor="app-note" optional error={formState.errors.note?.message}>
            <Textarea id="app-note" rows={3} maxLength={300} placeholder={t('verification.notePlaceholder')} {...register('note')} />
          </FormField>
          <label className="flex cursor-pointer items-start gap-3 text-[13px]">
            <Checkbox checked={confirmed} onCheckedChange={(checked) => setConfirmed(checked === true)} className="mt-0.5" />
            <span className="font-medium">{t('verification.confirm')}</span>
          </label>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <Button type="button" variant="ghost" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || submit.isPending}>
          <ArrowLeft /> {t('common.back')}
        </Button>
        {step < 2 ? (
          <Button type="button" onClick={() => void next()}>
            {t('common.next')} <ArrowRight />
          </Button>
        ) : (
          <Button type="submit" loading={submit.isPending} disabled={!confirmed || !photo}>
            <Send /> {t('verification.submit')}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t('verification.privacy')}</p>
    </form>
  );
}

function Suggestion({ label, value, onUse }: { label: string; value: string; onUse: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-saffron-50 px-3 py-2 text-[13px] text-saffron-700">
      <span>
        {label} <strong className="font-semibold">{value}</strong>
      </span>
      <Button type="button" size="sm" variant="outline" className="h-7 border-saffron-300 bg-card px-2.5" onClick={onUse}>
        {t('verification.useThis')}
      </Button>
    </div>
  );
}

function Summary({ label, value, tag, mono }: { label: string; value: string; tag?: boolean; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={mono ? 'mt-0.5 font-mono font-semibold' : 'mt-0.5 font-semibold'}>
        {value}
        {tag && (
          <span className="ml-2 align-middle">
            <AutoFilledTag />
          </span>
        )}
      </dd>
    </div>
  );
}
