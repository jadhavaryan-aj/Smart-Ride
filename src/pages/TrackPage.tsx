import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Search, ShieldCheck } from 'lucide-react';
import { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { useApi } from '@/app/providers';
import { Callout } from '@/components/common/form-bits';
import { FormField } from '@/components/common/layout-bits';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-controls';
import { Card } from '@/components/ui/primitives';
import { StageTimeline } from '@/features/verification/StageTimeline';
import { useDocumentTitle } from '@/hooks/utility';
import { APPLICATION_REF_PATTERN, STAGE_LABELS } from '@/lib/applications';
import { toUserMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/time';
import type { ApplicationTracking } from '@/types/domain';

interface TrackValues {
  ref: string;
  contact: string;
}

/**
 * Public page: look an application up with its ID and the e-mail or phone number it was made with.
 * No account is needed, and a wrong ID and a wrong contact give exactly the same answer.
 */
export default function TrackPage() {
  const { t } = useTranslation();
  useDocumentTitle(t('track.docTitle'));
  const api = useApi();
  const [params] = useSearchParams();

  const schema = useMemo(
    () =>
      z.object({
        ref: z.string().trim().toUpperCase().regex(APPLICATION_REF_PATTERN, t('track.errors.ref')),
        contact: z.string().trim().min(5, t('track.errors.contact')).max(254, t('track.errors.contact')),
      }),
    [t],
  );
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<TrackValues>({ resolver: zodResolver(schema), defaultValues: { ref: params.get('ref') ?? '', contact: '' } });

  const lookup = useMutation<ApplicationTracking, Error, TrackValues>({
    mutationFn: (values) => api.verification.track({ ref: values.ref, contact: values.contact }),
  });
  const result = lookup.data;

  return (
    <div className="mx-auto max-w-2xl px-4 py-12 md:py-16">
      <header>
        <p className="font-display text-xs font-extrabold uppercase tracking-[0.3em] text-brand-700">{t('track.eyebrow')}</p>
        <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-ink-900 md:text-4xl">{t('track.title')}</h1>
        <p className="mt-3 text-base leading-relaxed text-ink-600">{t('track.intro')}</p>
      </header>

      <Card className="mt-8 p-6">
        <form onSubmit={handleSubmit((values) => lookup.mutate(values))} noValidate className="space-y-5">
          <FormField label={t('track.refLabel')} htmlFor="track-ref" error={errors.ref?.message} hint={t('track.refHint')}>
            <Input id="track-ref" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="SR-ABCD2345" className="font-mono uppercase tracking-wider" aria-invalid={!!errors.ref} {...register('ref')} />
          </FormField>
          <FormField label={t('track.contactLabel')} htmlFor="track-contact" error={errors.contact?.message} hint={t('track.contactHint')}>
            <Input id="track-contact" autoComplete="email" aria-invalid={!!errors.contact} {...register('contact')} />
          </FormField>
          <Button type="submit" loading={lookup.isPending}>
            <Search /> {t('track.submit')}
          </Button>
        </form>
      </Card>

      {/* One live region for both outcomes, so the answer is announced without moving focus. */}
      <div aria-live="polite" className="mt-6">
        {lookup.isError && <Callout tone="error">{toUserMessage(lookup.error)}</Callout>}

        {result && (
          <Card className="p-6" aria-labelledby="track-result-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="track-result-title" className="font-display text-lg font-bold">
                  {t('track.resultTitle')}
                </h2>
                <p className="mt-1 font-mono text-base font-bold tracking-wider text-ink-900">{result.applicationRef}</p>
              </div>
              <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-800 ring-1 ring-inset ring-brand-200">{STAGE_LABELS[result.stage]}</span>
            </div>

            <StageTimeline
              className="mt-6"
              stage={result.stage}
              submittedAt={result.submittedAt}
              reviewStartedAt={result.reviewStartedAt}
              reviewedAt={result.reviewedAt}
              rejectionReason={result.rejectionReason}
            />

            <p className="mt-5 text-xs text-muted-foreground">{t('track.lastUpdated', { when: formatDateTime(result.updatedAt) })}</p>

            {result.canReupload && (
              <div className="mt-5 rounded-xl border border-saffron-200 bg-saffron-50 p-4">
                <p className="text-sm font-semibold text-saffron-700">{t('track.reuploadTitle')}</p>
                <p className="mt-1 text-[13px] text-saffron-700">{t('track.reuploadHelp')}</p>
                <Button asChild className="mt-3">
                  <Link to="/verify?reupload=1">
                    {t('track.reuploadCta')} <ArrowRight />
                  </Link>
                </Button>
              </div>
            )}
            {result.stage === 'approved' && (
              <Button asChild className="mt-5">
                <Link to="/login">
                  {t('nav.login')} <ArrowRight />
                </Link>
              </Button>
            )}
          </Card>
        )}
      </div>

      <p className="mt-6 flex items-start gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-brand-600" aria-hidden="true" />
        {t('track.privacy')}
      </p>
    </div>
  );
}
