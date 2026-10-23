// SmartRide — outbox worker (Supabase Edge Function, Deno runtime).
//
// Delivers the e-mails and SMS that the database queues in `notification_outbox` (for example "action required on
// your application", with a link to upload a new document). It is NOT deployed or scheduled by the project; nothing
// is sent until you do the steps in README.md ("Notifications by e-mail and SMS").
//
// Secrets (supabase secrets set …) — none of them are ever stored in the repository:
//   NOTIFY_WORKER_SECRET   required: callers must send "Authorization: Bearer <this value>"
//   RESEND_API_KEY         optional: enables e-mail (https://resend.com)
//   RESEND_FROM            e-mail sender, e.g. "SmartRide <notifications@your-domain.example>" (a domain verified in Resend)
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM (a number) or TWILIO_MESSAGING_SERVICE_SID: optional, enables SMS
// Provided by Supabase itself inside the function: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
//
// A channel that is not configured is not an error: its messages are marked "skipped" so they do not pile up.
// Deploy with JWT verification off (the bearer secret above protects it):  supabase functions deploy send-notifications --no-verify-jwt

import { MAX_ATTEMPTS, absoluteLink, afterFailure, renderEmail, renderSms, safeEqual, toE164, type OutboxRow } from './format.ts';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Response | Promise<Response>): void };

const env = (name: string) => Deno.env.get(name)?.trim() || undefined;

const SUPABASE_URL = env('SUPABASE_URL');
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY');
const WORKER_SECRET = env('NOTIFY_WORKER_SECRET');
const BATCH = 25;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function rest<T>(path: string, init: RequestInit & { prefer?: string } = {}): Promise<T> {
  const { prefer, ...options } = init;
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SERVICE_KEY!,
      authorization: `Bearer ${SERVICE_KEY}`,
      'content-type': 'application/json',
      ...(prefer ? { prefer } : {}),
      ...(options.headers ?? {}),
    },
  });
  if (!response.ok) throw new Error(`Database request failed (${response.status})`);
  return (response.status === 204 ? [] : await response.json()) as T;
}

/** Take a row for this run. The attempts check means two overlapping runs can never both send the same message. */
async function claim(row: OutboxRow): Promise<boolean> {
  const claimed = await rest<OutboxRow[]>(`notification_outbox?id=eq.${row.id}&status=eq.queued&attempts=eq.${row.attempts}`, {
    method: 'PATCH',
    prefer: 'return=representation',
    body: JSON.stringify({ attempts: row.attempts + 1 }),
  });
  return claimed.length === 1;
}

async function finish(id: string, patch: Record<string, unknown>) {
  await rest(`notification_outbox?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
}

async function sendEmail(row: OutboxRow, link: string | null) {
  const key = env('RESEND_API_KEY');
  const from = env('RESEND_FROM');
  if (!key || !from) return 'unconfigured' as const;
  const message = renderEmail(row, link);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from, to: [row.to_address], subject: message.subject, text: message.text, html: message.html }),
  });
  if (!response.ok) throw new Error(`Resend answered ${response.status}`);
  return 'sent' as const;
}

async function sendSms(row: OutboxRow, link: string | null) {
  const sid = env('TWILIO_ACCOUNT_SID');
  const token = env('TWILIO_AUTH_TOKEN');
  const from = env('TWILIO_FROM');
  const service = env('TWILIO_MESSAGING_SERVICE_SID');
  if (!sid || !token || !(from || service)) return 'unconfigured' as const;
  const to = toE164(row.to_address);
  if (!to) throw new Error('The phone number is not valid');
  const form = new URLSearchParams({ To: to, Body: renderSms(row, link) });
  if (service) form.set('MessagingServiceSid', service);
  else form.set('From', from!);
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { authorization: `Basic ${btoa(`${sid}:${token}`)}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  if (!response.ok) throw new Error(`Twilio answered ${response.status}`);
  return 'sent' as const;
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  if (!SUPABASE_URL || !SERVICE_KEY || !WORKER_SECRET) return json({ error: 'The worker is not configured.' }, 503);
  const presented = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!safeEqual(presented, WORKER_SECRET)) return json({ error: 'Not allowed.' }, 401);

  const [{ site_url: siteUrl } = { site_url: 'https://smartride-beta.vercel.app' }] = await rest<Array<{ site_url: string }>>('app_settings?select=site_url&limit=1');
  const queued = await rest<OutboxRow[]>(
    `notification_outbox?select=id,channel,template,to_address,subject,body,link,attempts&status=eq.queued&attempts=lt.${MAX_ATTEMPTS}&order=created_at.asc&limit=${BATCH}`,
  );

  const result = { sent: 0, skipped: 0, retrying: 0, failed: 0 };
  for (const row of queued) {
    if (!(await claim(row))) continue; // another run took it
    const attempts = row.attempts + 1;
    try {
      const link = absoluteLink(row.link, siteUrl);
      const outcome = row.channel === 'email' ? await sendEmail(row, link) : await sendSms(row, link);
      if (outcome === 'unconfigured') {
        await finish(row.id, { status: 'skipped', last_error: `${row.channel} is not configured` });
        result.skipped += 1;
      } else {
        await finish(row.id, { status: 'sent', sent_at: new Date().toISOString(), last_error: null });
        result.sent += 1;
      }
    } catch (error) {
      const status = afterFailure(attempts);
      await finish(row.id, { status, last_error: (error instanceof Error ? error.message : 'Delivery failed').slice(0, 300) });
      result[status === 'failed' ? 'failed' : 'retrying'] += 1;
    }
  }
  return json(result);
});
