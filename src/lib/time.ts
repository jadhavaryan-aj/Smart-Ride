import { timeConfig } from '@/config/rules';
import type { TimeMode } from '@/types/matching';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export const WEEKDAY_SHORT = WEEKDAYS;
export const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

const pad = (value: number) => String(value).padStart(2, '0');

export function asDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value);
}

export function toLocalDateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function toLocalTimeString(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Combine a local date (YYYY-MM-DD) and time (HH:mm) into a Date in the viewer's timezone. */
export function parseLocalDateTime(date: string, time: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, hours ?? 0, minutes ?? 0, 0, 0);
}

export function addMinutes(value: Date | string, minutes: number): Date {
  return new Date(asDate(value).getTime() + minutes * 60_000);
}

export function addDays(value: Date | string, days: number): Date {
  const date = new Date(asDate(value));
  date.setDate(date.getDate() + days);
  return date;
}

export function minutesBetween(from: Date | string, to: Date | string): number {
  return (asDate(to).getTime() - asDate(from).getTime()) / 60_000;
}

export function isSameLocalDay(a: Date | string, b: Date | string): boolean {
  return toLocalDateString(asDate(a)) === toLocalDateString(asDate(b));
}

export function startOfLocalDay(value: Date | string): Date {
  const date = new Date(asDate(value));
  date.setHours(0, 0, 0, 0);
  return date;
}

export function formatTime(value: Date | string): string {
  const date = asDate(value);
  const hours = date.getHours();
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${pad(date.getMinutes())} ${suffix}`;
}

export function formatDateLabel(value: Date | string, now: Date = new Date()): string {
  const date = asDate(value);
  const today = startOfLocalDay(now);
  const diffDays = Math.round((startOfLocalDay(date).getTime() - today.getTime()) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';
  return `${WEEKDAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function formatDateTime(value: Date | string, now: Date = new Date()): string {
  return `${formatDateLabel(value, now)}, ${formatTime(value)}`;
}

export function formatShortDate(value: Date | string): string {
  const date = asDate(value);
  return `${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

export function formatDuration(minutes: number): string {
  const rounded = Math.max(1, Math.round(minutes));
  if (rounded < 60) return `${rounded} min`;
  const hours = Math.floor(rounded / 60);
  const remainder = rounded % 60;
  return remainder === 0 ? `${hours} h` : `${hours} h ${remainder} min`;
}

export function timeAgo(value: Date | string, now: Date = new Date()): string {
  const minutes = Math.round(minutesBetween(value, now));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatShortDate(value);
}

export function countdownLabel(value: Date | string, now: Date = new Date()): string {
  const minutes = Math.round(minutesBetween(now, value));
  if (minutes <= -1) return 'Departure time passed';
  if (minutes <= 1) return 'Departing now';
  if (minutes < 60) return `Departs in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Departs in ${hours} h ${minutes % 60} min`;
  return `Departs ${formatDateLabel(value, now).toLowerCase()}`;
}

export interface TimeCompatibility {
  /** 0–100. */
  score: number;
  /**
   * depart mode: minutes the ride leaves AFTER the requested time (negative = earlier).
   * arrive mode: minutes the ride arrives BEFORE the requested deadline (negative = late).
   */
  deltaMin: number;
  withinWindow: boolean;
  late: boolean;
}

/**
 * How well a ride's timing fits a passenger's request.
 * - depart: the ride should leave shortly after the passenger is ready.
 * - arrive: the ride should arrive comfortably before the deadline (5–25 min early is ideal);
 *   arriving late is never acceptable.
 */
export function timeCompatibility(params: {
  requested: Date | string;
  actual: Date | string;
  mode: TimeMode;
  windowMin: number;
}): TimeCompatibility {
  const { mode } = params;
  const windowMin = Math.max(5, params.windowMin);
  const { idealLateMin, idealEarlyMin, idealEarlyMax, lateToleranceMin } = timeConfig;

  if (mode === 'depart') {
    const delta = minutesBetween(params.requested, params.actual);
    const withinWindow = Math.abs(delta) <= windowMin;
    let score: number;
    if (delta >= -5 && delta <= idealLateMin) score = 100;
    else if (delta > idealLateMin) score = 100 * (1 - (delta - idealLateMin) / Math.max(windowMin - idealLateMin, 1));
    else score = 100 * (1 - (Math.abs(delta) - 5) / Math.max(windowMin - 5, 1));
    return {
      score: withinWindow ? Math.round(Math.max(10, Math.min(100, score))) : 0,
      deltaMin: Math.round(delta),
      withinWindow,
      late: false,
    };
  }

  const delta = minutesBetween(params.actual, params.requested);
  if (delta < -lateToleranceMin) {
    return { score: 0, deltaMin: Math.round(delta), withinWindow: false, late: true };
  }
  let score: number;
  if (delta >= idealEarlyMin && delta <= idealEarlyMax) score = 100;
  else if (delta < idealEarlyMin) {
    score = 60 + ((delta + lateToleranceMin) / (idealEarlyMin + lateToleranceMin)) * 40;
  } else {
    score = 100 * (1 - (delta - idealEarlyMax) / windowMin);
  }
  const withinWindow = delta <= idealEarlyMax + windowMin;
  return {
    score: withinWindow ? Math.round(Math.max(10, Math.min(100, score))) : 0,
    deltaMin: Math.round(delta),
    withinWindow,
    late: false,
  };
}
