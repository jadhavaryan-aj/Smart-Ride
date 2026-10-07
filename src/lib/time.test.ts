import { describe, expect, it } from 'vitest';
import {
  countdownLabel,
  formatDateLabel,
  formatDuration,
  formatTime,
  parseLocalDateTime,
  timeAgo,
  timeCompatibility,
  toLocalDateString,
  toLocalTimeString,
} from './time';

const at = (hhmm: string, date = '2026-10-05') => parseLocalDateTime(date, hhmm);

describe('timeCompatibility — depart mode', () => {
  const run = (requested: string, actual: string, windowMin = 30) =>
    timeCompatibility({ requested: at(requested), actual: at(actual), mode: 'depart', windowMin });

  it('is perfect when the ride leaves up to 10 minutes after the requested time', () => {
    expect(run('08:00', '08:00').score).toBe(100);
    expect(run('08:00', '08:10').score).toBe(100);
    expect(run('08:00', '08:10').deltaMin).toBe(10);
  });

  it('decreases as the ride leaves later', () => {
    const a = run('08:00', '08:15').score;
    const b = run('08:00', '08:25').score;
    expect(a).toBeLessThan(100);
    expect(b).toBeLessThan(a);
  });

  it('is outside the window beyond ± window minutes and scores 0', () => {
    const result = run('08:00', '08:45');
    expect(result.withinWindow).toBe(false);
    expect(result.score).toBe(0);
  });

  it('respects a wider departure window', () => {
    expect(run('08:00', '08:45', 60).withinWindow).toBe(true);
    expect(run('08:00', '08:45', 60).score).toBeGreaterThan(0);
  });

  it('penalises rides that leave before the passenger is ready', () => {
    const early = run('08:00', '07:45');
    expect(early.deltaMin).toBe(-15);
    expect(early.score).toBeLessThan(100);
  });
});

describe('timeCompatibility — arrive mode', () => {
  const run = (deadline: string, arrival: string, windowMin = 30) =>
    timeCompatibility({ requested: at(deadline), actual: at(arrival), mode: 'arrive', windowMin });

  it('is perfect when arriving 5–25 minutes early', () => {
    expect(run('09:00', '08:48').score).toBe(100);
    expect(run('09:00', '08:48').deltaMin).toBe(12);
    expect(run('09:00', '08:35').score).toBe(100);
    expect(run('09:00', '08:55').score).toBe(100);
  });

  it('marks arriving after the deadline as late and unacceptable', () => {
    const result = run('09:00', '09:10');
    expect(result.late).toBe(true);
    expect(result.withinWindow).toBe(false);
    expect(result.score).toBe(0);
  });

  it('scores cutting it fine (just in time) below the ideal', () => {
    const tight = run('09:00', '08:59');
    expect(tight.score).toBeLessThan(100);
    expect(tight.score).toBeGreaterThan(50);
  });

  it('declines when arriving much earlier than needed', () => {
    const veryEarly = run('09:00', '08:00');
    expect(veryEarly.score).toBeLessThan(run('09:00', '08:40').score);
  });
});

describe('time formatting', () => {
  it('formats times in 12-hour clock', () => {
    expect(formatTime(at('08:10'))).toBe('8:10 AM');
    expect(formatTime(at('00:05'))).toBe('12:05 AM');
    expect(formatTime(at('12:00'))).toBe('12:00 PM');
    expect(formatTime(at('18:45'))).toBe('6:45 PM');
  });

  it('round-trips local date and time strings', () => {
    const date = parseLocalDateTime('2026-10-05', '08:10');
    expect(toLocalDateString(date)).toBe('2026-10-05');
    expect(toLocalTimeString(date)).toBe('08:10');
  });

  it('labels today, tomorrow and yesterday relative to now', () => {
    const now = at('10:00');
    expect(formatDateLabel(at('18:00'), now)).toBe('Today');
    expect(formatDateLabel(at('08:00', '2026-10-06'), now)).toBe('Tomorrow');
    expect(formatDateLabel(at('08:00', '2026-10-04'), now)).toBe('Yesterday');
    expect(formatDateLabel(at('08:00', '2026-10-09'), now)).toBe('Fri, 9 Oct');
  });

  it('formats durations and relative times', () => {
    expect(formatDuration(48)).toBe('48 min');
    expect(formatDuration(65)).toBe('1 h 5 min');
    expect(formatDuration(120)).toBe('2 h');
    expect(timeAgo(at('09:55'), at('10:00'))).toBe('5m ago');
    expect(timeAgo(at('09:59:30'.slice(0, 5)), at('10:00'))).toBe('1m ago');
    expect(countdownLabel(at('10:25'), at('10:00'))).toBe('Departs in 25 min');
  });
});
