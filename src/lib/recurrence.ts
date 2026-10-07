import { rideRules } from '@/config/rules';
import type { Recurrence } from '@/types/domain';
import { WEEKDAY_SHORT, addDays } from './time';

export const NO_RECURRENCE: Recurrence = { kind: 'none', days: [], weeks: 1 };

/**
 * Expand a recurrence rule into concrete departure times. Every occurrence keeps the
 * time-of-day of `start`; occurrences before `start` are never produced.
 */
export function expandRecurrence(
  start: Date,
  recurrence: Recurrence,
  maxOccurrences: number = rideRules.maxRecurrenceOccurrences,
): Date[] {
  if (recurrence.kind === 'none') return [new Date(start)];

  const weeks = Math.min(4, Math.max(1, Math.floor(recurrence.weeks)));
  const results: Date[] = [];

  if (recurrence.kind === 'weekly') {
    for (let week = 0; week < weeks; week += 1) results.push(addDays(start, week * 7));
    return results.slice(0, maxOccurrences);
  }

  const allowed =
    recurrence.kind === 'weekdays' ? new Set([1, 2, 3, 4, 5]) : new Set(recurrence.days.filter((d) => d >= 0 && d <= 6));
  for (let offset = 0; offset < weeks * 7 && results.length < maxOccurrences; offset += 1) {
    const day = addDays(start, offset);
    if (allowed.has(day.getDay())) results.push(day);
  }
  return results;
}

export function describeRecurrence(recurrence: Recurrence): string {
  const span = `for ${recurrence.weeks} week${recurrence.weeks === 1 ? '' : 's'}`;
  switch (recurrence.kind) {
    case 'none':
      return 'One-time ride';
    case 'weekdays':
      return `Every weekday ${span}`;
    case 'weekly':
      return `Weekly ${span}`;
    case 'selected': {
      const days = [...recurrence.days].sort((a, b) => a - b).map((d) => WEEKDAY_SHORT[d]);
      return `${days.join(', ') || 'Selected days'} ${span}`;
    }
  }
}
