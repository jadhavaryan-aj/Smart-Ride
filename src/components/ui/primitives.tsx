import { cva, type VariantProps } from 'class-variance-authority';
import { forwardRef, type HTMLAttributes } from 'react';
import { initials } from '@/utils/format';
import { cn } from '@/utils/cn';

/* -------------------------------------------------------------------- card */

export const Card = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(function Card({ className, ...props }, ref) {
  return <div ref={ref} className={cn('rounded-xl border bg-card text-card-foreground shadow-card', className)} {...props} />;
});

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-1 p-5 pb-0', className)} {...props} />;
}

/** An h3 by default; pass `as="h2"` when the card sits directly under the page's h1 so heading levels never skip. */
export function CardTitle({ className, as: Tag = 'h3', ...props }: HTMLAttributes<HTMLHeadingElement> & { as?: 'h2' | 'h3' }) {
  return <Tag className={cn('font-display text-base font-bold leading-tight tracking-tight', className)} {...props} />;
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-5', className)} {...props} />;
}

export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-center gap-2 border-t p-4 px-5', className)} {...props} />;
}

/* ------------------------------------------------------------------- badge */

const badgeVariants = cva(
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5 [&_svg]:size-3',
  {
    variants: {
      variant: {
        neutral: 'bg-muted text-ink-700',
        brand: 'bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200',
        saffron: 'bg-saffron-50 text-saffron-700 ring-1 ring-inset ring-saffron-200',
        success: 'bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200',
        warning: 'bg-saffron-50 text-saffron-700 ring-1 ring-inset ring-saffron-200',
        danger: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-200',
        info: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200',
        outline: 'border bg-card text-ink-700',
        dark: 'bg-ink-900 text-white',
      },
    },
    defaultVariants: { variant: 'neutral' },
  },
);

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

/* ------------------------------------------------------------------ avatar */

const AVATAR_TONES = [
  'bg-brand-100 text-brand-900',
  'bg-saffron-100 text-saffron-700',
  'bg-blue-100 text-blue-800',
  'bg-rose-100 text-rose-800',
  'bg-violet-100 text-violet-800',
  'bg-teal-100 text-teal-800',
  'bg-orange-100 text-orange-800',
  'bg-sky-100 text-sky-800',
];

function toneFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length]!;
}

const avatarSizes = {
  xs: 'size-6 text-[10px]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-14 text-lg',
  xl: 'size-24 text-3xl',
} as const;

interface AvatarProps extends HTMLAttributes<HTMLSpanElement> {
  name: string;
  src?: string | null;
  size?: keyof typeof avatarSizes;
  online?: boolean;
}

/** Initials avatar with a deterministic tint — no stock photos, no external requests. */
export function UserAvatar({ name, src, size = 'md', online, className, ...props }: AvatarProps) {
  return (
    <span className={cn('relative inline-flex shrink-0', className)} {...props}>
      {src ? (
        <img src={src} alt="" className={cn('rounded-full object-cover ring-2 ring-card', avatarSizes[size])} />
      ) : (
        <span
          aria-hidden="true"
          className={cn('inline-flex items-center justify-center rounded-full font-display font-bold ring-2 ring-card', avatarSizes[size], toneFor(name))}
        >
          {initials(name)}
        </span>
      )}
      {online !== undefined && (
        <span
          className={cn(
            'absolute bottom-0 right-0 block rounded-full ring-2 ring-card',
            size === 'xs' || size === 'sm' ? 'size-2' : 'size-3',
            online ? 'bg-brand-500' : 'bg-ink-300',
          )}
        >
          <span className="sr-only">{online ? 'Online' : 'Offline'}</span>
        </span>
      )}
    </span>
  );
}

/* --------------------------------------------------------------- separator */

export function Separator({ className, vertical, ...props }: HTMLAttributes<HTMLDivElement> & { vertical?: boolean }) {
  return (
    <div
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      className={cn('shrink-0 bg-border', vertical ? 'h-full w-px' : 'h-px w-full', className)}
      {...props}
    />
  );
}

/* ---------------------------------------------------------------- progress */

export function Progress({ value, className, label }: { value: number; className?: string; label?: string }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-ink-100', className)}
    >
      <div className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out" style={{ width: `${clamped}%` }} />
    </div>
  );
}

/* ---------------------------------------------------------------- skeleton */

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden="true" className={cn('skeleton', className)} {...props} />;
}
