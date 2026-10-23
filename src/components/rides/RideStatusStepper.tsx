import { Check } from 'lucide-react';
import { RIDE_LIFECYCLE, type RideStatus } from '@/types/domain';
import { STATUS_LABEL } from '@/lib/rides';
import { cn } from '@/utils/cn';

interface RideStatusStepperProps {
  status: RideStatus;
  className?: string;
  /** Hide labels except the current step (tight spaces). */
  compact?: boolean;
}

/** Upcoming → Driver arriving → Boarding → Ride started → In progress → Arriving → Completed. */
export function RideStatusStepper({ status, className, compact }: RideStatusStepperProps) {
  if (status === 'cancelled') {
    return (
      <p role="status" className={cn('rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700', className)}>
        This ride was cancelled.
      </p>
    );
  }
  const current = RIDE_LIFECYCLE.indexOf(status);
  return (
    <ol className={cn('flex items-start', className)} aria-label={`Ride progress: ${STATUS_LABEL[status]}`}>
      {RIDE_LIFECYCLE.map((step, index) => {
        const done = index < current || status === 'completed';
        const active = index === current && status !== 'completed';
        const last = index === RIDE_LIFECYCLE.length - 1;
        return (
          <li key={step} className="relative flex flex-1 flex-col items-center text-center" aria-current={active ? 'step' : undefined}>
            {!last && (
              <span aria-hidden="true" className={cn('absolute left-1/2 top-3 h-0.5 w-full', done ? 'bg-brand-500' : 'bg-ink-100')} />
            )}
            <span
              className={cn(
                'relative z-10 inline-flex size-6 items-center justify-center rounded-full text-[10px] font-bold transition-colors',
                done && 'bg-brand-600 text-white',
                active && 'bg-card text-brand-800 ring-[3px] ring-brand-500',
                !done && !active && 'bg-ink-100 text-ink-500',
              )}
            >
              {done ? <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> : index + 1}
              {active && <span aria-hidden="true" className="absolute inset-0 -z-10 animate-ping rounded-full bg-brand-400/50 motion-reduce:hidden" />}
            </span>
            <span
              className={cn(
                'mt-2 hidden px-0.5 text-[11px] font-semibold leading-tight sm:block',
                active ? 'text-brand-800' : done ? 'text-ink-700' : 'text-ink-400',
                compact && !active && 'sm:hidden',
              )}
            >
              {STATUS_LABEL[step]}
            </span>
            {active && <span className="mt-2 block text-[11px] font-bold leading-tight text-brand-800 sm:hidden">{STATUS_LABEL[step]}</span>}
          </li>
        );
      })}
    </ol>
  );
}
