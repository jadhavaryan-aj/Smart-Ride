import { describe, expect, it } from 'vitest';
import { MAX_ATTEMPTS, absoluteLink, afterFailure, renderEmail, renderSms, safeEqual, toE164 } from '../supabase/functions/send-notifications/format';

describe('outbox worker: links', () => {
  it('turns stored paths into full addresses', () => {
    expect(absoluteLink('/verify?reupload=1', 'https://smartride-beta.vercel.app')).toBe('https://smartride-beta.vercel.app/verify?reupload=1');
    expect(absoluteLink('/track', 'https://example.test///')).toBe('https://example.test/track');
    expect(absoluteLink('https://example.test/x', 'https://other.test')).toBe('https://example.test/x');
  });

  it('drops anything that could send a member somewhere unexpected', () => {
    for (const bad of [null, '', '//evil.example/x', 'javascript:alert(1)', 'verify']) expect(absoluteLink(bad, 'https://example.test')).toBeNull();
  });
});

describe('outbox worker: phone numbers', () => {
  it('formats Indian numbers in the ways people write them', () => {
    expect(toE164('9876543210')).toBe('+919876543210');
    expect(toE164('98765 43210')).toBe('+919876543210');
    expect(toE164('+91 98765-43210')).toBe('+919876543210');
    expect(toE164('919876543210')).toBe('+919876543210');
    expect(toE164('09876543210')).toBe('+919876543210');
  });

  it('keeps other countries and rejects nonsense', () => {
    expect(toE164('+44 7700 900123')).toBe('+447700900123');
    for (const bad of ['', '12345', 'call me', '+1']) expect(toE164(bad)).toBeNull();
  });
});

describe('outbox worker: messages', () => {
  it('renders an e-mail with a text part, an HTML part and the link', () => {
    const email = renderEmail({ subject: 'Action required on your application', body: 'Your document is blurry.' }, 'https://example.test/verify?reupload=1');
    expect(email.subject).toBe('Action required on your application');
    expect(email.text).toContain('https://example.test/verify?reupload=1');
    expect(email.html).toContain('<a href="https://example.test/verify?reupload=1"');
    expect(email.html).toContain('lang="en"');
  });

  it('escapes markup in names and reasons so a message can never inject HTML', () => {
    const email = renderEmail({ subject: '<script>alert(1)</script>', body: 'Hi "<b>friend</b>" & co' }, 'https://example.test/?a=1&b="2"');
    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('<b>friend</b>');
    expect(email.html).toContain('&lt;b&gt;friend&lt;/b&gt;');
    expect(email.html).toContain('&amp; co');
    expect(email.html).toContain('href="https://example.test/?a=1&amp;b=&quot;2&quot;"');
  });

  it('keeps SMS short and adds the link only once', () => {
    expect(renderSms({ body: 'Update on your application.' }, 'https://example.test/track')).toBe('Update on your application. https://example.test/track');
    expect(renderSms({ body: 'See https://example.test/track' }, 'https://example.test/track')).toBe('See https://example.test/track');
    expect(renderSms({ body: 'x'.repeat(1000) }, null)).toHaveLength(320);
  });
});

describe('outbox worker: retries and the shared secret', () => {
  it('retries a few times, then gives up', () => {
    expect(afterFailure(1)).toBe('queued');
    expect(afterFailure(MAX_ATTEMPTS - 1)).toBe('queued');
    expect(afterFailure(MAX_ATTEMPTS)).toBe('failed');
  });

  it('compares secrets exactly', () => {
    expect(safeEqual('s3cret-value', 's3cret-value')).toBe(true);
    expect(safeEqual('s3cret-value', 's3cret-valuf')).toBe(false);
    expect(safeEqual('short', 'a-much-longer-value')).toBe(false);
    expect(safeEqual('', 'x')).toBe(false);
  });
});
