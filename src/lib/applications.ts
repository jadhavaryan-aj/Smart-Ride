import type { ApplicationStage, CampusVerification, RejectionCode } from '@/types/domain';

/**
 * Rules for ID-review applications, shared by the interface, the offline backend and the tests.
 * The database restates the same reasons (supabase/migrations/*_applications.sql), and a test keeps them aligned.
 */

export const APPLICATION_REF_PATTERN = /^SR-[A-Z0-9]{8}$/;

/** What the tracking page says when nothing matches — the same words for an unknown ID and a wrong contact. */
export const TRACK_NOT_FOUND_MESSAGE =
  'We couldn’t find an application with those details. Check the ID and the email or phone number you applied with.';

/** Documents are compressed to at most this size before upload; the private bucket enforces the same limit. */
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
/** The private storage bucket for ID documents. */
export const DOCUMENT_BUCKET = 'id-documents';
/** Administrators view documents through signed links that stop working after 15 minutes. */
export const DOCUMENT_LINK_SECONDS = 15 * 60;
export const DOCUMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const REJECTION_CODES = ['document_unreadable', 'expired_id', 'name_mismatch', 'ineligible_applicant', 'other'] as const satisfies readonly RejectionCode[];

export interface RejectionReason {
  /** Shown in the reviewer's dropdown. */
  label: string;
  /** Sent to the member (followed by any note from the reviewer). */
  message: string;
}

export const REJECTION_REASONS: Record<RejectionCode, RejectionReason> = {
  document_unreadable: {
    label: 'Document unreadable / blurry',
    message: 'Your document is unreadable or blurry — please upload a clear photo of your ID.',
  },
  expired_id: {
    label: 'Expired ID',
    message: 'Your ID has expired — please upload a current student or staff ID.',
  },
  name_mismatch: {
    label: 'Name mismatch',
    message: 'The name on your ID does not match your account — please upload the right document.',
  },
  ineligible_applicant: {
    label: 'Ineligible applicant type',
    message: 'This ID is not eligible for the campus community.',
  },
  other: { label: 'Other (write a note)', message: '' },
};

/** The member-facing wording for a rejection: the preset message plus the reviewer's note, capped like the database. */
export function rejectionMessage(code: RejectionCode, note?: string | null): string {
  return `${REJECTION_REASONS[code].message} ${note?.trim() ?? ''}`.trim().slice(0, 300);
}

/** The happy path, in order. "Action required" is a detour from "under review", not a step. */
export const STAGE_ORDER: readonly ApplicationStage[] = ['submitted', 'under_review', 'approved'];

export const STAGE_LABELS: Record<ApplicationStage, string> = {
  submitted: 'Submitted',
  under_review: 'Under review',
  action_required: 'Action required',
  approved: 'Approved',
};

export const STAGE_HELP: Record<ApplicationStage, string> = {
  submitted: 'We have your application. An administrator will pick it up soon.',
  under_review: 'An administrator is checking your details and document.',
  action_required: 'Something needs your attention before we can approve it.',
  approved: 'You are verified. You can now find rides, offer rides and message drivers.',
};

type StageInput = Pick<CampusVerification, 'status' | 'reviewRequested' | 'reviewStartedAt' | 'applicationRef'>;

/** Where an application is, or null when the member never applied for ID review. */
export function stageOf(v: StageInput): ApplicationStage | null {
  if (v.status === 'verified') return v.applicationRef ? 'approved' : null;
  if (v.status === 'rejected') return 'action_required';
  if (v.reviewRequested && v.reviewStartedAt) return 'under_review';
  if (v.reviewRequested) return 'submitted';
  return null;
}

export function normaliseTag(input: string): string | null {
  const tag = input.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9 _-]{1,23}$/.test(tag) ? tag : null;
}

const REF_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** SR- plus eight characters that cannot be confused (no 0/O/1/I/L), unique among `taken`. Mirrors the database. */
export function generateApplicationRef(taken: ReadonlySet<string>, random: () => number = Math.random): string {
  for (;;) {
    let ref = 'SR-';
    for (let i = 0; i < 8; i += 1) ref += REF_ALPHABET[Math.floor(random() * REF_ALPHABET.length)]!;
    if (!taken.has(ref)) return ref;
  }
}

/** ISO bounds of a local calendar day given as YYYY-MM-DD (so "submitted on 23 Oct" means the admin's own day). */
export function localDayBounds(date: string): { start: string; end: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])] as [number, number, number];
  const start = new Date(year, month - 1, day, 0, 0, 0, 0);
  const end = new Date(year, month - 1, day, 23, 59, 59, 999);
  return Number.isNaN(start.getTime()) ? null : { start: start.toISOString(), end: end.toISOString() };
}

export const MAX_TAGS = 5;
export const MAX_BULK = 100;

/** E-mail (any case) or a phone number (last ten digits, any formatting) — the same test the database applies. */
export function contactMatches(contact: string, profile: { email: string; phone: string | null }): boolean {
  const value = contact.trim().toLowerCase();
  if (value.length < 5) return false;
  if (profile.email.toLowerCase() === value) return true;
  const digits = value.replace(/\D/g, '');
  const phone = (profile.phone ?? '').replace(/\D/g, '');
  return digits.length >= 10 && phone.length >= 10 && phone.slice(-10) === digits.slice(-10);
}
