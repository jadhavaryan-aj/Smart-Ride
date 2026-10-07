/**
 * Defence-in-depth input sanitisation. React escapes output and every database call is
 * parameterised, so this is about keeping stored text predictable: no markup, no control
 * or bidi-override characters, no runaway whitespace, bounded length.
 */

// Built from escapes on purpose: these ranges are exactly the invisible characters we strip.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = new RegExp('[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]', 'g');
const INVISIBLE_CHARS = new RegExp('[\u200B-\u200D\u2060\uFEFF]', 'g');
const BIDI_OVERRIDES = new RegExp('[\u202A-\u202E\u2066-\u2069]', 'g');
const HTML_TAGS = /<\/?[a-z][^>]*>/gi;

function base(input: string): string {
  return input
    .normalize('NFC')
    .replace(CONTROL_CHARS, '')
    .replace(INVISIBLE_CHARS, '')
    .replace(BIDI_OVERRIDES, '')
    .replace(HTML_TAGS, '');
}

/** Multi-line text (bios, reviews, messages). */
export function sanitizeText(input: string, maxLength = 500): string {
  return base(input)
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLength);
}

/** Single-line text (names, labels, places). */
export function sanitizeLine(input: string, maxLength = 120): string {
  return base(input).replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export function sanitizePhone(input: string): string {
  const digits = input.replace(/[^\d+]/g, '');
  const normalized = digits.startsWith('+91') ? digits.slice(3) : digits.replace(/^91(?=\d{10}$)/, '');
  return `+91${normalized}`;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 6) return '••••';
  return `+91 ••••• ${digits.slice(-4)}`;
}

export function maskEmail(email: string): string {
  const [user = '', domain = ''] = email.split('@');
  return `${user.slice(0, 2)}${'•'.repeat(Math.max(2, user.length - 2))}@${domain}`;
}
