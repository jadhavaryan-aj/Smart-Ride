import { cn } from '@/utils/cn';

interface LogoProps {
  className?: string;
  /** "dark" wordmark for light backgrounds, "light" for dark backgrounds. */
  tone?: 'dark' | 'light';
  markOnly?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

const SIZES = { sm: 28, md: 34, lg: 44 } as const;

export function LogoMark({ size = 34, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="SmartRide" className={className}>
      <rect width="64" height="64" rx="16" fill="#0D6B52" />
      <path d="M20 44c10 0 10-12 22-12s2-14-4-14" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
      <circle cx="19" cy="44" r="5.5" fill="#fff" />
      <circle cx="43" cy="18" r="5.5" fill="#FFB020" />
    </svg>
  );
}

export function Logo({ className, tone = 'dark', markOnly, size = 'md' }: LogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark size={SIZES[size]} />
      {!markOnly && (
        <span
          className={cn(
            'font-display font-extrabold tracking-tight',
            size === 'lg' ? 'text-2xl' : size === 'md' ? 'text-xl' : 'text-lg',
            tone === 'dark' ? 'text-ink-900' : 'text-white',
          )}
        >
          Smart<span className={tone === 'dark' ? 'text-brand-700' : 'text-brand-300'}>Ride</span>
        </span>
      )}
    </span>
  );
}

/** Attribution mark shown in footers and on sign-in screens. */
export function PoweredBy({ className, tone = 'muted' }: { className?: string; tone?: 'muted' | 'light' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-medium',
        tone === 'muted' ? 'text-ink-500' : 'text-white/70',
        className,
      )}
    >
      Powered By{' '}
      <span
        className={cn(
          'inline-flex h-5 items-center rounded-md px-1.5 font-display text-[11px] font-extrabold tracking-wider',
          tone === 'muted' ? 'bg-ink-900 text-white' : 'bg-white/15 text-white ring-1 ring-white/25',
        )}
      >
        AJ &amp; Co
      </span>
    </span>
  );
}
