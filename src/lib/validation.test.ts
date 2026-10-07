import { describe, expect, it } from 'vitest';
import { loginSchema, rideSearchSchema, signUpSchema, validateRideDraft, type RideDraft } from './validation';
import { NO_RECURRENCE } from './recurrence';
import { addDays, toLocalDateString } from './time';
import { makeQuery, NOW, place } from '@/test/fixtures';

const validSignUp = {
  fullName: 'Ananya Reddy',
  email: 'ananya@example.com',
  password: 'Sup3rSecret',
  role: 'student' as const,
  phone: '9876543210',
};

describe('signUpSchema', () => {
  it('accepts a valid student', () => {
    expect(signUpSchema.safeParse(validSignUp).success).toBe(true);
  });

  it('normalises email casing and whitespace', () => {
    const parsed = signUpSchema.parse({ ...validSignUp, email: '  Ananya@Example.COM ' });
    expect(parsed.email).toBe('ananya@example.com');
  });

  it.each([
    ['short password', { password: 'abc123' }],
    ['password without number', { password: 'onlyletters' }],
    ['password without letter', { password: '12345678' }],
    ['bad phone', { phone: '12345' }],
    ['phone starting with 5', { phone: '5876543210' }],
    ['one-letter name', { fullName: 'A' }],
    ['name with digits', { fullName: 'Ana123' }],
    ['bad email', { email: 'not-an-email' }],
    ['admin role', { role: 'admin' }],
  ])('rejects %s', (_label, patch) => {
    expect(signUpSchema.safeParse({ ...validSignUp, ...patch }).success).toBe(false);
  });

  it('accepts +91 phone numbers', () => {
    expect(signUpSchema.safeParse({ ...validSignUp, phone: '+91 9876543210' }).success).toBe(true);
  });
});

describe('loginSchema', () => {
  it('requires both fields', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
  });
});

describe('rideSearchSchema', () => {
  const valid = () => {
    const query = makeQuery({ date: toLocalDateString(addDays(new Date(), 1)) });
    return query;
  };

  it('accepts a complete search', () => {
    expect(rideSearchSchema.safeParse(valid()).success).toBe(true);
  });

  it('rejects past dates', () => {
    const result = rideSearchSchema.safeParse({ ...valid(), date: '2020-01-01' });
    expect(result.success).toBe(false);
  });

  it('rejects identical pickup and destination', () => {
    const result = rideSearchSchema.safeParse({ ...valid(), to: valid().from });
    expect(result.success).toBe(false);
  });

  it('rejects too many passengers', () => {
    expect(rideSearchSchema.safeParse({ ...valid(), passengers: 9 }).success).toBe(false);
  });
});

describe('ride validation', () => {
  const context = { now: NOW, distanceKm: 18 };
  const draft = (patch: Partial<RideDraft> = {}): RideDraft => ({
    origin: place('nallagandla'),
    destination: place('campus'),
    stops: [place('lingampally')],
    date: '2026-10-06',
    time: '08:10',
    recurrence: NO_RECURRENCE,
    vehicleType: 'car',
    vehicleLabel: 'White Swift',
    seatsTotal: 3,
    autoAccept: false,
    smoking: 'not_allowed',
    music: 'soft',
    genderPolicy: 'anyone',
    notes: '',
    ...patch,
  });

  it('accepts a well-formed ride', () => {
    expect(validateRideDraft(draft(), context)).toEqual({ ok: true });
  });

  const failing = (patch: Partial<RideDraft>, ctx = context) => {
    const result = validateRideDraft(draft(patch), ctx);
    expect(result.ok).toBe(false);
    return result.ok ? [] : result.issues;
  };

  it('requires an origin and destination', () => {
    expect(failing({ origin: null }).some((i) => i.path === 'origin')).toBe(true);
    expect(failing({ destination: null }).some((i) => i.path === 'destination')).toBe(true);
  });

  it('rejects routes that are too short', () => {
    const issues = failing({ destination: { ...place('nallagandla'), lat: place('nallagandla').lat + 0.001 }, stops: [] });
    expect(issues.some((i) => i.path === 'destination')).toBe(true);
  });

  it('rejects departures in the past or too soon', () => {
    expect(failing({ date: '2026-10-05', time: '06:05' }).some((i) => i.path === 'time')).toBe(true);
    expect(failing({ date: '2026-10-04', time: '08:00' }).some((i) => i.path === 'time')).toBe(true);
  });

  it('rejects departures too far in the future', () => {
    expect(failing({ date: '2027-03-01' }).some((i) => i.path === 'date')).toBe(true);
  });

  it('limits a bike to one passenger seat', () => {
    expect(failing({ vehicleType: 'bike', seatsTotal: 2 }).some((i) => i.path === 'seatsTotal')).toBe(true);
    expect(validateRideDraft(draft({ vehicleType: 'bike', seatsTotal: 1 }), context).ok).toBe(true);
  });

  it('rejects more than 6 or fewer than 1 seats', () => {
    expect(failing({ seatsTotal: 7 }).length).toBeGreaterThan(0);
    expect(failing({ seatsTotal: 0 }).length).toBeGreaterThan(0);
  });

  it('has no price to validate — a draft carries no contribution field', () => {
    expect(Object.keys(draft())).not.toContain('contributionPerSeat');
    expect(validateRideDraft(draft(), context).ok).toBe(true);
  });

  it('requires at least one weekday for "selected days" recurrence', () => {
    const issues = failing({ recurrence: { kind: 'selected', days: [], weeks: 2 } });
    expect(issues.some((i) => i.path === 'recurrence')).toBe(true);
  });

  it('rejects duplicate stops and over-long notes', () => {
    expect(failing({ stops: [place('lingampally'), place('lingampally')] }).some((i) => i.path.startsWith('stops'))).toBe(true);
    expect(failing({ notes: 'x'.repeat(300) }).some((i) => i.path === 'notes')).toBe(true);
  });

  it('rejects absurd route lengths', () => {
    expect(failing({}, { now: NOW, distanceKm: 400 }).some((i) => i.path === 'destination')).toBe(true);
  });
});
