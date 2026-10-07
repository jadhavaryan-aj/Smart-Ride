import { motion, useReducedMotion } from 'motion/react';
import { AlertCircle, RefreshCw, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { Button } from './button';
import { Skeleton } from './primitives';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  tone?: 'brand' | 'neutral' | 'saffron';
  compact?: boolean;
}

const toneClasses = {
  brand: 'bg-brand-50 text-brand-700 ring-brand-100',
  neutral: 'bg-muted text-ink-500 ring-ink-100',
  saffron: 'bg-saffron-50 text-saffron-600 ring-saffron-100',
} as const;

export function EmptyState({ icon: Icon, title, description, action, className, tone = 'brand', compact }: EmptyStateProps) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className={cn('flex flex-col items-center justify-center text-center', compact ? 'px-4 py-8' : 'px-6 py-14', className)}
    >
      <span className={cn('mb-4 inline-flex size-14 items-center justify-center rounded-2xl ring-8', toneClasses[tone])}>
        <Icon className="size-6" aria-hidden="true" />
      </span>
      <h3 className="font-display text-lg font-bold tracking-tight">{title}</h3>
      {description && <div className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">{description}</div>}
      {action && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </motion.div>
  );
}

interface ErrorStateProps {
  message?: string;
  onRetry?: () => void;
  className?: string;
  compact?: boolean;
}

/** Safe, generic failure state — never shows raw error text. */
export function ErrorState({ message = 'Something went wrong. Try again.', onRetry, className, compact }: ErrorStateProps) {
  return (
    <div role="alert" className={cn('flex flex-col items-center justify-center text-center', compact ? 'px-4 py-8' : 'px-6 py-14', className)}>
      <span className="mb-4 inline-flex size-14 items-center justify-center rounded-2xl bg-red-50 text-red-600 ring-8 ring-red-50/60">
        <AlertCircle className="size-6" aria-hidden="true" />
      </span>
      <h3 className="font-display text-lg font-bold tracking-tight">{message}</h3>
      <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">Check your connection and give it another go.</p>
      {onRetry && (
        <Button variant="outline" className="mt-5" onClick={onRetry}>
          <RefreshCw /> Try again
        </Button>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- skeletons */

export function RideCardSkeleton() {
  return (
    <div className="rounded-xl border bg-card p-5 shadow-card" aria-hidden="true">
      <div className="flex items-center gap-3">
        <Skeleton className="size-11 rounded-full" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-28" />
        </div>
        <Skeleton className="h-8 w-20 rounded-full" />
      </div>
      <div className="mt-5 grid grid-cols-[1fr_auto] gap-4">
        <div className="space-y-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-4 w-36" />
        </div>
        <div className="space-y-2 text-right">
          <Skeleton className="ml-auto h-6 w-16" />
          <Skeleton className="ml-auto h-4 w-24" />
        </div>
      </div>
    </div>
  );
}

export function RideListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-4" role="status" aria-label="Loading rides">
      {Array.from({ length: count }, (_, i) => (
        <RideCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function StatsGridSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('grid grid-cols-2 gap-4 lg:grid-cols-4', className)} role="status" aria-label="Loading statistics">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-xl border bg-card p-5 shadow-card">
          <Skeleton className="h-9 w-9 rounded-lg" />
          <Skeleton className="mt-4 h-7 w-20" />
          <Skeleton className="mt-2 h-3.5 w-28" />
        </div>
      ))}
    </div>
  );
}

export function ListRowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y rounded-xl border bg-card" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 p-4">
          <Skeleton className="size-10 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-48 max-w-full" />
            <Skeleton className="h-3 w-32" />
          </div>
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function MapPlaceholder({ className, label = 'Loading map…' }: { className?: string; label?: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn('relative flex aspect-[16/10] items-center justify-center overflow-hidden rounded-xl border bg-[var(--map-land)]', className)}
    >
      <div className="skeleton absolute inset-0 opacity-70" />
      <span className="relative rounded-full bg-card/90 px-3 py-1 text-xs font-medium text-ink-500 shadow-sm">{label}</span>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-8 md:px-6" role="status" aria-label="Loading page">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <StatsGridSkeleton />
      <RideCardSkeleton />
    </div>
  );
}
