import type { LucideIcon } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { cloneElement, isValidElement, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Card } from '@/components/ui/primitives';
import { Label } from '@/components/ui/form-controls';
import { useCountUp } from '@/hooks/utility';
import { cn } from '@/utils/cn';

/* -------------------------------------------------------------- page layout */

export function PageContainer({ className, children, wide }: { className?: string; children: ReactNode; wide?: boolean }) {
  return <div className={cn('mx-auto w-full px-4 py-6 md:px-8 md:py-9', wide ? 'max-w-7xl' : 'max-w-6xl', className)}>{children}</div>;
}

interface PageHeaderProps {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
  className?: string;
}

export function PageHeader({ title, description, actions, eyebrow, className }: PageHeaderProps) {
  return (
    <header className={cn('mb-6 flex flex-col gap-4 md:mb-8 md:flex-row md:items-end md:justify-between', className)}>
      <div className="min-w-0">
        {eyebrow && <div className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-brand-700">{eyebrow}</div>}
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-ink-900 md:text-[1.75rem]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function SectionHeading({ title, action, description }: { title: string; action?: ReactNode; description?: string }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-3">
      <div>
        <h2 className="font-display text-lg font-bold tracking-tight">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------ form helpers */

interface FormFieldProps {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: ReactNode;
  optional?: boolean;
  children: ReactNode;
  className?: string;
}

export function FormField({ label, htmlFor, error, hint, optional, children, className }: FormFieldProps) {
  const generated = useId();
  const id = htmlFor ?? generated;
  const messageId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  // Tie the error (or hint) to the control so a screen reader reads it together with the field, and mark an
  // invalid field as invalid (WCAG 1.3.1 and 3.3.1). Only a single control can be wired; fragments are left alone.
  type ControlProps = { 'aria-describedby'?: string; 'aria-invalid'?: boolean | 'true' | 'false' };
  const control =
    messageId && isValidElement<ControlProps>(children)
      ? cloneElement(children, {
          'aria-describedby': [...new Set([...(children.props['aria-describedby']?.split(' ') ?? []), messageId])].filter(Boolean).join(' '),
          'aria-invalid': children.props['aria-invalid'] ?? (error ? true : undefined),
        })
      : children;

  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {optional && <span className="text-xs text-ink-400">Optional</span>}
      </div>
      {control}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[13px] font-medium text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[13px] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------ segmented */

interface SegmentedProps<T extends string | number> {
  value: T;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ value: T; label: ReactNode; ariaLabel?: string }>;
  ariaLabel: string;
  size?: 'sm' | 'md';
  className?: string;
  fullWidth?: boolean;
}

/** Compact single-choice control (radiogroup semantics, arrow-key navigation). */
export function Segmented<T extends string | number>({ value, onChange, options, ariaLabel, size = 'md', className, fullWidth }: SegmentedProps<T>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const layoutId = useId();
  const reduce = useReducedMotion();

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = options.length - 1;
    let next: number;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = index === last ? 0 : index + 1;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = index === 0 ? last : index - 1;
    else return;
    event.preventDefault();
    onChange(options[next]!.value);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn('inline-flex rounded-lg bg-muted p-1', fullWidth && 'flex w-full', className)}
    >
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={String(option.value)}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={option.ariaLabel}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              'relative inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-[13px]',
              fullWidth && 'flex-1',
              active ? 'text-ink-900' : 'text-ink-500 hover:text-ink-800',
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-0 rounded-md bg-card shadow-sm"
                transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 38 }}
              />
            )}
            <span className="relative inline-flex items-center gap-1.5">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------- stats card */

interface StatsCardProps {
  icon: LucideIcon;
  label: string;
  value: number;
  format?: (value: number) => string;
  hint?: ReactNode;
  tone?: 'brand' | 'saffron' | 'blue' | 'rose' | 'neutral';
  className?: string;
  prefix?: string;
  suffix?: string;
  decimals?: number;
}

const TONES = {
  brand: 'bg-brand-50 text-brand-700',
  saffron: 'bg-saffron-50 text-saffron-600',
  blue: 'bg-blue-50 text-blue-700',
  rose: 'bg-rose-50 text-rose-600',
  neutral: 'bg-muted text-ink-600',
} as const;

export function StatsCard({ icon: Icon, label, value, format, hint, tone = 'brand', className, prefix = '', suffix = '', decimals = 0 }: StatsCardProps) {
  const animated = useCountUp(value);
  const shown = format ? format(animated) : animated.toFixed(decimals);
  return (
    <Card className={cn('p-5', className)}>
      <span className={cn('inline-flex size-9 items-center justify-center rounded-lg', TONES[tone])}>
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <p className="mt-4 font-display text-[1.65rem] font-extrabold leading-none tracking-tight tabular-nums text-ink-900">
        <span className="sr-only">{`${prefix}${format ? format(value) : value.toFixed(decimals)}${suffix}`}</span>
        <span aria-hidden="true">
          {prefix}
          {shown}
          {suffix}
        </span>
      </p>
      <p className="mt-1.5 text-[13px] font-medium text-ink-500">{label}</p>
      {hint && <p className="mt-2 text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}
