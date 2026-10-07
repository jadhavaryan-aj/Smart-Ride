import { Star } from 'lucide-react';
import { useId, useRef, type KeyboardEvent } from 'react';
import { cn } from '@/utils/cn';

interface StarsProps {
  value: number;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

const STAR_SIZES = { xs: 'size-3', sm: 'size-4', md: 'size-5' } as const;

/** Read-only star display with fractional fill. */
export function Stars({ value, size = 'sm', className }: StarsProps) {
  const percent = Math.max(0, Math.min(5, value)) * 20;
  return (
    <span className={cn('relative inline-flex', className)} role="img" aria-label={`${value.toFixed(1)} out of 5 stars`}>
      <span className="inline-flex text-ink-200" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <Star key={i} className={STAR_SIZES[size]} fill="currentColor" strokeWidth={0} />
        ))}
      </span>
      <span className="absolute inset-y-0 left-0 inline-flex overflow-hidden text-saffron-400" style={{ width: `${percent}%` }} aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <Star key={i} className={cn(STAR_SIZES[size], 'shrink-0')} fill="currentColor" strokeWidth={0} />
        ))}
      </span>
    </span>
  );
}

interface StarInputProps {
  value: number;
  onChange: (value: number) => void;
  label: string;
  size?: 'md' | 'lg';
  disabled?: boolean;
}

const WORDS = ['', 'Poor', 'Fair', 'Good', 'Great', 'Excellent'];

/** Accessible 1–5 star radio group with arrow-key support. */
export function StarInput({ value, onChange, label, size = 'md', disabled }: StarInputProps) {
  const groupId = useId();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: number) => {
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.min(5, current + 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = Math.max(1, current - 1);
    else if (event.key === 'Home') next = 1;
    else if (event.key === 'End') next = 5;
    else return;
    event.preventDefault();
    onChange(next);
    refs.current[next - 1]?.focus();
  };

  return (
    <div className="flex items-center gap-3">
      <div role="radiogroup" aria-label={label} className="inline-flex gap-1">
        {[1, 2, 3, 4, 5].map((star) => {
          const checked = value === star;
          return (
            <button
              key={star}
              ref={(el) => {
                refs.current[star - 1] = el;
              }}
              id={`${groupId}-${star}`}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={`${star} star${star === 1 ? '' : 's'}`}
              tabIndex={checked || (value === 0 && star === 1) ? 0 : -1}
              disabled={disabled}
              onClick={() => onChange(star)}
              onKeyDown={(event) => onKeyDown(event, star)}
              className="rounded-md p-0.5 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <Star
                className={cn(size === 'lg' ? 'size-9' : 'size-7', star <= value ? 'text-saffron-400' : 'text-ink-200')}
                fill="currentColor"
                strokeWidth={0}
              />
            </button>
          );
        })}
      </div>
      <span className="min-w-[4.5rem] text-sm font-medium text-ink-600" aria-live="polite">
        {WORDS[value] ?? ''}
      </span>
    </div>
  );
}
