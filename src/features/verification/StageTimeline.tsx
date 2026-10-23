import { AlertTriangle, BadgeCheck, Check, Clock, Inbox, SearchCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '@/lib/time';
import type { ApplicationStage, ISODateString } from '@/types/domain';
import { cn } from '@/utils/cn';

interface StageTimelineProps {
  stage: ApplicationStage;
  submittedAt: ISODateString | null;
  reviewStartedAt: ISODateString | null;
  reviewedAt: ISODateString | null;
  /** Shown under "Action required". */
  rejectionReason?: string | null;
  className?: string;
}

type StepKey = 'submitted' | 'under_review' | 'action_required' | 'approved';
type State = 'done' | 'current' | 'upcoming' | 'attention';

/**
 * Submitted → Under review → Approved, with "Action required" taking the place of "Approved" while the
 * member has something to fix. Used on the member's own page and on the public Track page.
 */
export function StageTimeline({ stage, submittedAt, reviewStartedAt, reviewedAt, rejectionReason, className }: StageTimelineProps) {
  const { t } = useTranslation();
  const steps: StepKey[] = ['submitted', 'under_review', stage === 'action_required' ? 'action_required' : 'approved'];

  const stateOf = (step: StepKey): State => {
    if (stage === 'approved') return 'done';
    if (stage === 'action_required') return step === 'action_required' ? 'attention' : 'done';
    if (stage === 'under_review') return step === 'submitted' ? 'done' : step === 'under_review' ? 'current' : 'upcoming';
    return step === 'submitted' ? 'current' : 'upcoming';
  };

  const when = (step: StepKey): string | null => {
    const value = step === 'submitted' ? submittedAt : step === 'under_review' ? reviewStartedAt : reviewedAt;
    return value && stateOf(step) !== 'upcoming' ? formatDateTime(value) : null;
  };

  const Icon = ({ step, state }: { step: StepKey; state: State }) => {
    if (state === 'attention') return <AlertTriangle className="size-4" />;
    if (state === 'done') return step === 'approved' ? <BadgeCheck className="size-4" /> : <Check className="size-4" strokeWidth={3} />;
    if (step === 'submitted') return <Inbox className="size-4" />;
    if (step === 'under_review') return <SearchCheck className="size-4" />;
    return <Clock className="size-4" />;
  };

  return (
    <ol aria-label={t('track.timelineLabel')} className={cn('space-y-0', className)}>
      {steps.map((step, index) => {
        const state = stateOf(step);
        const last = index === steps.length - 1;
        return (
          <li key={step} aria-current={state === 'current' || state === 'attention' ? 'step' : undefined} className="relative flex gap-4 pb-6 last:pb-0">
            {!last && <span aria-hidden="true" className={cn('absolute left-[15px] top-8 h-[calc(100%-2rem)] w-0.5', state === 'done' ? 'bg-brand-300' : 'bg-ink-100')} />}
            <span
              aria-hidden="true"
              className={cn(
                'relative z-10 inline-flex size-8 shrink-0 items-center justify-center rounded-full',
                state === 'done' && 'bg-brand-600 text-white',
                state === 'current' && 'bg-primary text-primary-foreground ring-4 ring-brand-100',
                state === 'attention' && 'bg-saffron-500 text-white ring-4 ring-saffron-100',
                state === 'upcoming' && 'bg-ink-100 text-ink-500',
              )}
            >
              <Icon step={step} state={state} />
            </span>
            <div className="min-w-0 pt-0.5">
              <p className={cn('text-[15px] font-semibold', state === 'upcoming' ? 'text-ink-500' : 'text-ink-900')}>
                {t(`track.stage.${step}`)}
                <span className="sr-only">
                  {' '}
                  — {t(`track.state.${state}`)}
                </span>
              </p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{t(`track.stageHelp.${step}`)}</p>
              {when(step) && <p className="mt-1 text-xs font-medium text-ink-600">{when(step)}</p>}
              {step === 'action_required' && rejectionReason && <p className="mt-2 rounded-lg bg-saffron-50 p-2.5 text-[13px] text-saffron-700">{rejectionReason}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
