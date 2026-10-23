import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Progress } from '@/components/ui/primitives';
import { cn } from '@/utils/cn';

interface StepProgressProps {
  /** Step names, in order. */
  steps: readonly string[];
  /** Zero-based index of the step being shown. */
  current: number;
  className?: string;
}

/** A progress bar plus a numbered list of steps. Screen readers hear "Step 2 of 3: Document" when it changes. */
export function StepProgress({ steps, current, className }: StepProgressProps) {
  const { t } = useTranslation();
  const position = t('verification.stepOf', { current: current + 1, total: steps.length, name: steps[current] ?? '' });
  return (
    <nav aria-label={t('verification.progressLabel')} className={className}>
      <Progress value={steps.length <= 1 ? 100 : ((current + 1) / steps.length) * 100} label={position} />
      <ol className="mt-3 grid gap-2 text-[13px]" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((name, index) => {
          const done = index < current;
          const active = index === current;
          return (
            <li key={name} aria-current={active ? 'step' : undefined} className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  'inline-flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                  done && 'bg-brand-600 text-white',
                  active && 'bg-primary text-primary-foreground ring-4 ring-brand-100',
                  !done && !active && 'bg-ink-100 text-ink-600',
                )}
              >
                {done ? <Check className="size-3.5" strokeWidth={3} /> : index + 1}
              </span>
              <span className={cn('truncate', active ? 'font-semibold text-ink-900' : 'text-ink-600')}>
                {name}
                {done && <span className="sr-only"> ({t('verification.stepDone')})</span>}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="sr-only" aria-live="polite">
        {position}
      </p>
    </nav>
  );
}
