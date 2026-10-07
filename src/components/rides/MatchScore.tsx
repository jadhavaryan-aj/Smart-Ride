import { motion, useReducedMotion } from 'motion/react';
import { matchingConfig } from '@/config/rules';
import { useCountUp } from '@/hooks/utility';
import type { MatchBreakdown } from '@/types/matching';
import { cn } from '@/utils/cn';

export function tierFor(score: number): 'excellent' | 'good' | 'fair' {
  return score >= 80 ? 'excellent' : score >= 60 ? 'good' : 'fair';
}

const TIER_STYLES = {
  excellent: { stroke: '#0D6B52', track: '#d4f5e7', text: 'text-brand-800', label: 'Excellent match' },
  good: { stroke: '#D97706', track: '#ffefc7', text: 'text-saffron-700', label: 'Good match' },
  fair: { stroke: '#5A6A73', track: '#e6eaec', text: 'text-ink-600', label: 'Partial match' },
} as const;

interface MatchScoreProps {
  score: number;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  /** Show the "MATCH" caption under the number. */
  caption?: boolean;
}

const DIMENSIONS = { sm: 52, md: 72, lg: 104 } as const;

/** Animated ring with the weighted match percentage. */
export function MatchScore({ score, size = 'md', className, caption = true }: MatchScoreProps) {
  const reduce = useReducedMotion();
  const dimension = DIMENSIONS[size];
  const stroke = size === 'lg' ? 9 : size === 'md' ? 7 : 5;
  const radius = (dimension - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const style = TIER_STYLES[tierFor(score)];
  const shown = useCountUp(score, 0.8);

  return (
    <div
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: dimension, height: dimension }}
      role="img"
      aria-label={`${score}% match — ${style.label}`}
    >
      <svg width={dimension} height={dimension} viewBox={`0 0 ${dimension} ${dimension}`} className="-rotate-90" aria-hidden="true">
        <circle cx={dimension / 2} cy={dimension / 2} r={radius} fill="none" stroke={style.track} strokeWidth={stroke} />
        <motion.circle
          cx={dimension / 2}
          cy={dimension / 2}
          r={radius}
          fill="none"
          stroke={style.stroke}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={{ strokeDashoffset: reduce ? circumference * (1 - score / 100) : circumference }}
          animate={{ strokeDashoffset: circumference * (1 - score / 100) }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center leading-none" aria-hidden="true">
        <span
          className={cn(
            'font-display font-extrabold tabular-nums',
            style.text,
            size === 'lg' ? 'text-3xl' : size === 'md' ? 'text-xl' : 'text-sm',
          )}
        >
          {Math.round(shown)}
          <span className={cn('font-bold', size === 'sm' ? 'text-[9px]' : 'text-xs')}>%</span>
        </span>
        {caption && size !== 'sm' && (
          <span className={cn('mt-0.5 font-bold uppercase tracking-[0.12em] text-ink-400', size === 'lg' ? 'text-[10px]' : 'text-[8px]')}>match</span>
        )}
      </span>
    </div>
  );
}

const ROWS: Array<{ key: keyof MatchBreakdown; label: string }> = [
  { key: 'route', label: 'Route similarity' },
  { key: 'pickup', label: 'Pickup proximity' },
  { key: 'time', label: 'Time compatibility' },
  { key: 'preferences', label: 'Preferences' },
];

/** Per-factor scores with their weights, so the ranking is never a black box. */
export function MatchBreakdownBars({ breakdown, className, showWeights = true }: { breakdown: MatchBreakdown; className?: string; showWeights?: boolean }) {
  const reduce = useReducedMotion();
  return (
    <dl className={cn('space-y-3', className)}>
      {ROWS.map((row, index) => {
        const value = breakdown[row.key];
        const weight = Math.round(matchingConfig.weights[row.key] * 100);
        return (
          <div key={row.key}>
            <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px]">
              <dt className="font-medium text-ink-700">
                {row.label}
                {showWeights && <span className="ml-1.5 text-xs font-normal text-ink-400">{weight}% weight</span>}
              </dt>
              <dd className="font-display font-bold tabular-nums text-ink-900">{value}%</dd>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-ink-100" aria-hidden="true">
              <motion.div
                className={cn('h-full rounded-full', value >= 80 ? 'bg-brand-600' : value >= 55 ? 'bg-saffron-400' : 'bg-ink-300')}
                initial={reduce ? { width: `${value}%` } : { width: 0 }}
                animate={{ width: `${value}%` }}
                transition={{ duration: 0.7, delay: 0.05 * index, ease: [0.16, 1, 0.3, 1] }}
              />
            </div>
          </div>
        );
      })}
    </dl>
  );
}
