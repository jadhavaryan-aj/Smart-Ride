import { Check, Clock, Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/toast';
import { stageOf } from '@/lib/applications';
import type { CampusVerification } from '@/types/domain';
import { StageTimeline } from './StageTimeline';

/** The member's own view of an application that is waiting for (or being checked by) an administrator. */
export function ApplicationStatusCard({ verification }: { verification: CampusVerification }) {
  const { t } = useTranslation();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const stage = stageOf(verification) ?? 'submitted';
  const reference = verification.applicationRef;

  const copy = async () => {
    if (!reference) return;
    try {
      await navigator.clipboard.writeText(reference);
      setCopied(true);
      toast.success(t('verification.copied'));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t('verification.copyFailed'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-4">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-saffron-50 text-saffron-600">
          <Clock className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 className="font-display text-lg font-bold tracking-tight">{stage === 'under_review' ? t('verification.statusUnderReview') : t('verification.statusSubmitted')}</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{t('verification.statusBody')}</p>
        </div>
      </div>

      {reference && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/40 p-4">
          <div>
            <p className="text-xs font-medium text-muted-foreground">{t('verification.applicationId')}</p>
            <p className="mt-0.5 font-mono text-xl font-bold tracking-wider text-ink-900" data-testid="application-id">
              {reference}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
              {copied ? <Check /> : <Copy />} {copied ? t('verification.copiedShort') : t('verification.copyId')}
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link to={`/track?ref=${encodeURIComponent(reference)}`}>
                <ExternalLink /> {t('verification.openTrack')}
              </Link>
            </Button>
          </div>
        </div>
      )}

      <StageTimeline stage={stage} submittedAt={verification.submittedAt} reviewStartedAt={verification.reviewStartedAt} reviewedAt={verification.reviewedAt} />

      {verification.studentIdRef && (
        <p className="text-[13px] text-muted-foreground">
          {t('verification.idOnFile')} <span className="font-mono font-semibold text-ink-700">{verification.studentIdRef}</span>
        </p>
      )}
    </div>
  );
}
