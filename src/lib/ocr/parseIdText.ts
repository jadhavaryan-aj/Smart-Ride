import { isPlausibleBirthDate } from '@/lib/validation';

/**
 * Turns the raw text found on a photo of a student or staff ID into the three fields the application asks for.
 * Text recognition is noisy, so every guess is only a suggestion: the member always confirms the values.
 */

export interface IdFields {
  fullName: string | null;
  idNumber: string | null;
  /** YYYY-MM-DD */
  dateOfBirth: string | null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/** Words that appear on ID cards but are never part of a person's name. */
const NOT_A_NAME =
  /\b(institute|institution|engineering|technology|college|university|school|autonomous|student|identity|id\s*card|card|valid|validity|address|signature|principal|registrar|department|branch|course|year|batch|hyderabad|telangana|india|bachupally|nizampet|jntuh|vignana|jyothi|vnrvjiet|nageswara|vallurupalli|issued|issue|date|birth|dob|blood|group|phone|mobile|email|father|mother|guardian|roll|reg|registration|employee|staff|faculty|designation|number|no)\b/i;

const clean = (value: string) => value.replace(/[|\\_~`^*]+/g, ' ').replace(/\s+/g, ' ').trim();

function toTitleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(/(^|[\s.'-])(\p{L})/gu, (_match, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`);
}

/* ---------------------------------------------------------------- ID number */

/** JNTUH-style hall ticket / roll number: 22071A0501 — two digits, three digits, a letter, four letters or digits. */
const ROLL_NUMBER = /\b(\d[0-9OIl]{4}[A-Z][0-9A-Z]{4})\b/;
const LABELLED_ID = /\b(?:roll|reg(?:istration)?|admission|hall\s*ticket|employee|emp|staff|student|id)\s*(?:no|number|num|#)?\s*[:.\-–]?\s*([A-Z0-9][A-Z0-9/_-]{3,24})\b/i;

/** OCR reads zeros as the letter O and ones as I or l; the first five characters of a roll number are digits. */
function repairRollNumber(candidate: string): string {
  const head = candidate.slice(0, 5).replace(/[Oo]/g, '0').replace(/[Il]/g, '1');
  return (head + candidate.slice(5)).toUpperCase();
}

export function extractIdNumber(lines: readonly string[]): string | null {
  const text = lines.join('\n');
  const roll = ROLL_NUMBER.exec(text);
  if (roll) return repairRollNumber(roll[1]!);
  for (const line of lines) {
    const labelled = LABELLED_ID.exec(line);
    const value = labelled?.[1]?.toUpperCase();
    if (value && /\d/.test(value) && !/^(NO|NUMBER)$/.test(value)) return value;
  }
  // Last resort: a token that mixes letters and digits and is long enough to be an identifier.
  for (const token of text.split(/[\s,;:]+/)) {
    if (/^[A-Z0-9/_-]{6,15}$/i.test(token) && /[A-Za-z]/.test(token) && /\d/.test(token)) return token.toUpperCase();
  }
  return null;
}

/* ------------------------------------------------------------------- dates */

interface DateHit {
  iso: string;
  labelled: boolean;
}

function toIso(year: number, month: number, day: number): string | null {
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isPlausibleBirthDate(iso) ? iso : null;
}

const fullYear = (raw: string) => {
  const year = Number(raw);
  if (raw.length === 4) return year;
  // Two-digit years on student IDs are birth years in the 1990s–2000s.
  return year >= 40 ? 1900 + year : 2000 + year;
};

function datesIn(line: string): string[] {
  const found: string[] = [];
  for (const m of line.matchAll(/\b(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4}|\d{2})\b/g)) {
    const iso = toIso(fullYear(m[3]!), Number(m[2]), Number(m[1]));
    if (iso) found.push(iso);
  }
  for (const m of line.matchAll(/\b(\d{4})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})\b/g)) {
    const iso = toIso(Number(m[1]), Number(m[2]), Number(m[3]));
    if (iso) found.push(iso);
  }
  for (const m of line.matchAll(/\b(\d{1,2})\s*[-\s]?\s*([A-Za-z]{3,4})[a-z]*\.?\s*[-,\s]?\s*(\d{4})\b/g)) {
    const month = MONTHS[m[2]!.toLowerCase()];
    if (!month) continue;
    const iso = toIso(Number(m[3]), month, Number(m[1]));
    if (iso) found.push(iso);
  }
  return found;
}

export function extractDateOfBirth(lines: readonly string[], today: Date = new Date()): string | null {
  const hits: DateHit[] = [];
  lines.forEach((line, index) => {
    const labelled = /\b(dob|d\.?o\.?b\.?|date\s*of\s*birth|birth\s*date|born)\b/i.test(line);
    // The date may sit on the line after its label.
    const scope = labelled ? `${line} ${lines[index + 1] ?? ''}` : line;
    for (const iso of datesIn(scope)) hits.push({ iso, labelled });
  });
  const labelledHit = hits.find((hit) => hit.labelled);
  if (labelledHit) return labelledHit.iso;
  // Unlabelled: issue and validity dates are recent, a birth date is the oldest plausible one (age 14–80).
  const plausible = hits
    .map((hit) => hit.iso)
    .filter((iso) => {
      const age = today.getFullYear() - Number(iso.slice(0, 4));
      return age >= 14 && age <= 80;
    })
    .sort();
  return plausible[0] ?? null;
}

/* -------------------------------------------------------------------- name */

const LABELLED_NAME = /\b(?:full\s*)?name\s*(?:of\s*(?:the\s*)?(?:student|employee|holder))?\s*[:.\-–]\s*([A-Za-z][A-Za-z .'-]{2,50})/i;

const looksLikeName = (line: string) => {
  if (!/^[A-Za-z][A-Za-z .'-]{3,40}$/.test(line)) return false;
  if (NOT_A_NAME.test(line)) return false;
  const words = line.split(/\s+/).filter((word) => word.replace(/\./g, '').length > 0);
  return words.length >= 2 && words.length <= 5 && words.every((word) => /^[A-Za-z][A-Za-z.'-]*$/.test(word));
};

export function extractName(lines: readonly string[]): string | null {
  for (const line of lines) {
    if (/\b(father|mother|guardian|parent|college|institute|school)\b/i.test(line)) continue;
    const labelled = LABELLED_NAME.exec(line);
    const value = labelled?.[1] ? clean(labelled[1]) : null;
    if (value && looksLikeName(value)) return toTitleCase(value);
  }
  const candidate = lines.map(clean).find(looksLikeName);
  return candidate ? toTitleCase(candidate) : null;
}

/* ------------------------------------------------------------------ public */

export function parseIdCardText(raw: string, today: Date = new Date()): IdFields {
  const lines = raw
    .split(/\r?\n/)
    .map(clean)
    .filter((line) => line.length > 1);
  return {
    fullName: extractName(lines),
    idNumber: extractIdNumber(lines),
    dateOfBirth: extractDateOfBirth(lines, today),
  };
}
