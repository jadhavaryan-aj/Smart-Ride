// Pure helpers for the outbox worker — no Deno or network APIs, so they are unit-tested with the rest of the project
// (tests/notifications-format.test.ts).

export interface OutboxRow {
  id: string;
  channel: 'email' | 'sms';
  template: string;
  to_address: string;
  subject: string | null;
  body: string;
  link: string | null;
  attempts: number;
}

/** After this many failed deliveries a message is marked "failed" and left alone. */
export const MAX_ATTEMPTS = 5;

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Links are stored as paths ("/verify?reupload=1"); messages need the full address. Anything else is dropped. */
export function absoluteLink(link: string | null, siteUrl: string): string | null {
  if (!link) return null;
  if (/^https?:\/\//i.test(link)) return link;
  if (!link.startsWith('/') || link.startsWith('//')) return null;
  return `${siteUrl.replace(/\/+$/, '')}${link}`;
}

/** E.164 for Twilio. A bare 10-digit number is taken to be Indian (+91); anything unusable gives null. */
export function toE164(phone: string, defaultCountry = '91'): string | null {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+${defaultCountry}${digits}`;
  if (digits.length === 12 && digits.startsWith(defaultCountry)) return `+${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `+${defaultCountry}${digits.slice(1)}`;
  return null;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

/** A plain, accessible message: text first, with a simple HTML copy. No tracking pixels, no remote images. */
export function renderEmail(row: Pick<OutboxRow, 'subject' | 'body'>, link: string | null): RenderedEmail {
  const subject = (row.subject ?? 'SmartRide').slice(0, 200);
  const text = link ? `${row.body}\n\n${link}\n\n— SmartRide` : `${row.body}\n\n— SmartRide`;
  const button = link
    ? `<p style="margin:24px 0"><a href="${escapeHtml(link)}" style="background:#0d6b52;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Open SmartRide</a></p>` +
      `<p style="font-size:13px;color:#45545c">Or paste this address into your browser:<br>${escapeHtml(link)}</p>`
    : '';
  const html =
    '<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f5f7f6;font-family:Arial,Helvetica,sans-serif;color:#0c1a24">' +
    '<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:28px">' +
    `<h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(subject)}</h1>` +
    `<p style="font-size:15px;line-height:1.55;margin:0">${escapeHtml(row.body).replace(/\n/g, '<br>')}</p>` +
    button +
    '<p style="font-size:12px;color:#45545c;margin-top:28px">SmartRide — campus ride-pooling. You are receiving this because of activity on your account.</p>' +
    '</div></body></html>';
  return { subject, text, html };
}

/** SMS text must stay short; the link is already part of the body when the database queued it. */
export function renderSms(row: Pick<OutboxRow, 'body'>, link: string | null): string {
  const base = row.body.trim();
  const text = link && !base.includes(link) ? `${base} ${link}` : base;
  return text.slice(0, 320);
}

/** What to do with a message after a delivery attempt failed. */
export function afterFailure(attemptsSoFar: number): 'queued' | 'failed' {
  return attemptsSoFar >= MAX_ATTEMPTS ? 'failed' : 'queued';
}

/** Constant-time string comparison for the shared secret. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}
