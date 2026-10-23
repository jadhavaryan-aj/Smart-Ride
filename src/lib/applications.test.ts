import { afterEach, describe, expect, it } from 'vitest';
import { TEXT_SIZES, TEXT_SIZE_STORAGE_KEY, applyTextSize, initTextSize, isTextSize, loadTextSize, saveTextSize } from './textSize';
import { createApplicantDetailsSchema, isPlausibleBirthDate } from './validation';
import {
  APPLICATION_REF_PATTERN,
  REJECTION_CODES,
  REJECTION_REASONS,
  contactMatches,
  generateApplicationRef,
  localDayBounds,
  normaliseTag,
  rejectionMessage,
  stageOf,
} from './applications';

describe('application stages', () => {
  const base = { status: 'pending', reviewRequested: true, reviewStartedAt: null, applicationRef: 'SR-ABCD2345' } as const;

  it('follows the review through each stage', () => {
    expect(stageOf(base)).toBe('submitted');
    expect(stageOf({ ...base, reviewStartedAt: '2026-10-23T09:00:00.000Z' })).toBe('under_review');
    expect(stageOf({ ...base, status: 'rejected', reviewRequested: false })).toBe('action_required');
    expect(stageOf({ ...base, status: 'verified', reviewRequested: false })).toBe('approved');
  });

  it('has no stage for members who never applied for ID review', () => {
    expect(stageOf({ status: 'pending', reviewRequested: false, reviewStartedAt: null, applicationRef: null })).toBeNull();
    // Verified by campus e-mail or the demo shortcut — nothing to track.
    expect(stageOf({ status: 'verified', reviewRequested: false, reviewStartedAt: null, applicationRef: null })).toBeNull();
  });
});

describe('application IDs', () => {
  it('generates SR- plus eight characters that cannot be confused', () => {
    for (let i = 0; i < 200; i += 1) {
      const ref = generateApplicationRef(new Set());
      expect(ref).toMatch(APPLICATION_REF_PATTERN);
      expect(ref.slice(3)).not.toMatch(/[01OIL]/);
    }
  });

  it('never repeats an ID that is already taken', () => {
    const sequence = [0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    let index = 0;
    const random = () => sequence[index++ % sequence.length]!;
    const first = generateApplicationRef(new Set(), random);
    index = 0;
    const second = generateApplicationRef(new Set([first]), random);
    expect(second).not.toBe(first);
    expect(second).toMatch(APPLICATION_REF_PATTERN);
  });
});

describe('rejection reasons', () => {
  it('has wording for every code the database accepts', () => {
    for (const code of REJECTION_CODES) expect(REJECTION_REASONS[code].label.length).toBeGreaterThan(3);
    expect(REJECTION_CODES).toHaveLength(5);
  });

  it('puts the reviewer’s note after the standard message and caps the length', () => {
    expect(rejectionMessage('expired_id')).toBe(REJECTION_REASONS.expired_id.message);
    expect(rejectionMessage('expired_id', '  Valid till March 2025.  ')).toBe(`${REJECTION_REASONS.expired_id.message} Valid till March 2025.`);
    expect(rejectionMessage('other', 'Please bring the card to the office.')).toBe('Please bring the card to the office.');
    expect(rejectionMessage('other', 'x'.repeat(500))).toHaveLength(300);
  });
});

describe('tags', () => {
  it('accepts short, tidy labels and normalises their case', () => {
    expect(normaliseTag('  Priority ')).toBe('priority');
    expect(normaliseTag('batch-2026')).toBe('batch-2026');
    expect(normaliseTag('needs second look')).toBe('needs second look');
  });

  it('rejects labels that are too short, too long or contain markup', () => {
    for (const bad of ['', 'a', '-no', 'x'.repeat(25), '<b>hi</b>', 'semi;colon']) expect(normaliseTag(bad)).toBeNull();
  });
});

describe('matching the contact on the tracking page', () => {
  const profile = { email: 'Aryan.Jadhav@vnrvjiet.in', phone: '+91 98765 43210' };

  it('matches the e-mail in any case', () => {
    expect(contactMatches('aryan.jadhav@vnrvjiet.in', profile)).toBe(true);
    expect(contactMatches('  ARYAN.JADHAV@VNRVJIET.IN ', profile)).toBe(true);
  });

  it('matches a phone number on its last ten digits however it is written', () => {
    expect(contactMatches('9876543210', profile)).toBe(true);
    expect(contactMatches('+91-98765-43210', profile)).toBe(true);
    expect(contactMatches('098765 43210', profile)).toBe(true);
  });

  it('does not match other people, short guesses or a missing phone', () => {
    expect(contactMatches('someone.else@vnrvjiet.in', profile)).toBe(false);
    expect(contactMatches('9876543211', profile)).toBe(false);
    expect(contactMatches('4321', profile)).toBe(false);
    expect(contactMatches('9876543210', { email: 'a@b.in', phone: null })).toBe(false);
  });
});

describe('local day bounds', () => {
  it('covers one whole local day', () => {
    const bounds = localDayBounds('2026-10-23')!;
    const span = new Date(bounds.end).getTime() - new Date(bounds.start).getTime();
    expect(span).toBeGreaterThan(23 * 3_600_000);
    expect(span).toBeLessThan(25 * 3_600_000);
    expect(new Date(bounds.start).getDate()).toBe(23);
  });

  it('rejects anything that is not YYYY-MM-DD', () => {
    expect(localDayBounds('23/10/2026')).toBeNull();
    expect(localDayBounds('')).toBeNull();
  });
});

describe('birth dates on the application form', () => {
  const today = new Date('2026-10-23T12:00:00Z');

  it('accepts real dates in the past', () => {
    expect(isPlausibleBirthDate('2005-03-14', today)).toBe(true);
    expect(isPlausibleBirthDate('2000-02-29', today)).toBe(true);
  });

  it('rejects impossible, future and absurdly old dates', () => {
    for (const bad of ['2005-02-30', '2003-13-01', '2027-01-01', '1899-12-31', '14/03/2005', 'yesterday', '']) {
      expect(isPlausibleBirthDate(bad, today)).toBe(false);
    }
  });
});

describe('application details schema', () => {
  const schema = createApplicantDetailsSchema();
  const valid = { fullName: 'Fatima Sheikh', studentIdRef: '22071A0599', dateOfBirth: '2004-06-01', note: '' };

  it('accepts a complete form and an empty date of birth', () => {
    expect(schema.safeParse(valid).success).toBe(true);
    expect(schema.safeParse({ ...valid, dateOfBirth: '' }).success).toBe(true);
  });

  it('reports each problem against its own field', () => {
    const result = schema.safeParse({ fullName: 'F', studentIdRef: '12', dateOfBirth: '2004-02-31', note: 'x'.repeat(301) });
    expect(result.success).toBe(false);
    if (!result.success) {
      const fields = result.error.issues.map((issue) => issue.path[0]);
      expect(fields).toEqual(expect.arrayContaining(['fullName', 'studentIdRef', 'dateOfBirth', 'note']));
    }
  });

  it('uses the messages it is given, so the form can speak the member’s language', () => {
    const custom = createApplicantDetailsSchema({
      nameShort: 'NAME-SHORT',
      nameLong: 'NAME-LONG',
      nameChars: 'NAME-CHARS',
      idShort: 'ID-SHORT',
      idLong: 'ID-LONG',
      idChars: 'ID-CHARS',
      dob: 'DOB',
      note: 'NOTE',
    });
    const result = custom.safeParse({ ...valid, fullName: 'A', studentIdRef: 'ab' });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.map((issue) => issue.message)).toEqual(expect.arrayContaining(['NAME-SHORT', 'ID-SHORT']));
  });

  it('keeps markup out of names and IDs', () => {
    expect(schema.safeParse({ ...valid, fullName: '<script>alert(1)</script>' }).success).toBe(false);
    expect(schema.safeParse({ ...valid, studentIdRef: '22071A05;DROP' }).success).toBe(false);
  });
});

describe('text size', () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.style.fontSize = '';
  });

  it('defaults to normal size when nothing is stored or the value is unknown', () => {
    expect(loadTextSize()).toBe('default');
    window.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, 'gigantic');
    expect(loadTextSize()).toBe('default');
  });

  it('scales the root font size and remembers the choice', () => {
    saveTextSize('large');
    expect(document.documentElement.style.fontSize).toBe(`${TEXT_SIZES.large}%`);
    expect(loadTextSize()).toBe('large');
    saveTextSize('default');
    expect(document.documentElement.style.fontSize).toBe('100%');
    expect(window.localStorage.getItem(TEXT_SIZE_STORAGE_KEY)).toBeNull();
  });

  it('applies the stored size at start-up', () => {
    window.localStorage.setItem(TEXT_SIZE_STORAGE_KEY, 'xlarge');
    initTextSize();
    expect(document.documentElement.style.fontSize).toBe(`${TEXT_SIZES.xlarge}%`);
    applyTextSize('default');
  });

  it('recognises only the known sizes', () => {
    expect(isTextSize('large')).toBe(true);
    expect(isTextSize('toString')).toBe(false);
    expect(isTextSize(undefined)).toBe(false);
  });
});
