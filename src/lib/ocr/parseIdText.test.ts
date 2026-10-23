import { describe, expect, it } from 'vitest';
import { extractDateOfBirth, extractIdNumber, extractName, parseIdCardText } from './parseIdText';

const TODAY = new Date('2026-10-23T10:00:00');

const STUDENT_CARD = `
VALLURUPALLI NAGESWARA RAO VIGNANA JYOTHI
INSTITUTE OF ENGINEERING & TECHNOLOGY
STUDENT IDENTITY CARD
Name : ARYAN JADHAV
Roll No : 22071A0501
Branch : CSE
D.O.B : 17-05-2004
Valid upto : 2026
`;

describe('parseIdCardText', () => {
  it('reads name, roll number and date of birth from a typical student card', () => {
    expect(parseIdCardText(STUDENT_CARD, TODAY)).toEqual({ fullName: 'Aryan Jadhav', idNumber: '22071A0501', dateOfBirth: '2004-05-17' });
  });

  it('repairs the zeros and ones that text recognition confuses with letters', () => {
    expect(extractIdNumber(['Roll No : 2207lA0501'])).toBe('22071A0501');
    expect(extractIdNumber(['Hall ticket 22O71A0501'])).toBe('22071A0501');
  });

  it('copes with stray symbols, odd spacing and lower case', () => {
    const noisy = `| name :  aryan   jadhav |\n~ roll no: 22071a0501 ~\n_ dob: 17 / 05 / 2004 _`;
    expect(parseIdCardText(noisy, TODAY)).toEqual({ fullName: 'Aryan Jadhav', idNumber: '22071A0501', dateOfBirth: '2004-05-17' });
  });

  it('does not mistake the institution or a parent for the member', () => {
    const text = `VNRVJIET College of Engineering\nFather Name : RAMESH JADHAV\nName : ARYAN JADHAV`;
    expect(extractName(text.split('\n'))).toBe('Aryan Jadhav');
    expect(extractName(['INSTITUTE OF ENGINEERING & TECHNOLOGY', 'STUDENT IDENTITY CARD'])).toBeNull();
  });

  it('finds an unlabelled name when the card has no "Name:" line', () => {
    expect(extractName(['STUDENT IDENTITY CARD', 'Ananya Reddy', 'CSE (AI & ML)'])).toBe('Ananya Reddy');
  });

  it('reads staff cards: employee ids and titles', () => {
    const staff = `Employee ID : EMP2043\nName : Dr. S. Kumar\nDesignation : Professor`;
    expect(parseIdCardText(staff, TODAY)).toMatchObject({ fullName: 'Dr. S. Kumar', idNumber: 'EMP2043' });
  });

  it('returns nothing rather than guessing when the text is junk', () => {
    expect(parseIdCardText('', TODAY)).toEqual({ fullName: null, idNumber: null, dateOfBirth: null });
    expect(parseIdCardText('!!! ??? ###\n.,.', TODAY)).toEqual({ fullName: null, idNumber: null, dateOfBirth: null });
  });
});

describe('extractDateOfBirth', () => {
  it.each([
    [['DOB: 17/05/2004'], '2004-05-17'],
    [['Date of Birth', '17-05-2004'], '2004-05-17'],
    [['D.O.B. 17.05.2004'], '2004-05-17'],
    [['DOB 17 May 2004'], '2004-05-17'],
    [['Born 17-Sep-2003'], '2003-09-17'],
    [['DOB : 2004-05-17'], '2004-05-17'],
    [['DOB: 17/05/04'], '2004-05-17'],
  ])('understands %j', (lines, expected) => {
    expect(extractDateOfBirth(lines, TODAY)).toBe(expected);
  });

  it('prefers the labelled date over issue and validity dates', () => {
    expect(extractDateOfBirth(['Issued: 01/08/2022', 'DOB: 17/05/2004', 'Valid till 31/07/2026'], TODAY)).toBe('2004-05-17');
  });

  it('picks the plausible birth date when nothing is labelled', () => {
    expect(extractDateOfBirth(['Issued: 01/08/2022', 'Valid till 31/07/2026', '17/05/2004'], TODAY)).toBe('2004-05-17');
  });

  it('ignores impossible and future dates', () => {
    expect(extractDateOfBirth(['DOB: 31/02/2004'], TODAY)).toBeNull();
    expect(extractDateOfBirth(['DOB: 17/05/2031'], TODAY)).toBeNull();
    expect(extractDateOfBirth(['Valid till 31/07/2026'], TODAY)).toBeNull();
  });
});

describe('extractIdNumber', () => {
  it('prefers a roll-number pattern, then labelled ids, then any mixed token', () => {
    expect(extractIdNumber(['Reg No: ABC12345', '22071A0501'])).toBe('22071A0501');
    expect(extractIdNumber(['Student ID: ST-2024-118'])).toBe('ST-2024-118');
    expect(extractIdNumber(['Some words', 'XY12345Z here'])).toBe('XY12345Z');
  });

  it('does not accept plain words or short codes', () => {
    expect(extractIdNumber(['Student Identity Card', 'Hyderabad 500118'])).toBeNull();
    expect(extractIdNumber(['ID: AB'])).toBeNull();
  });
});
