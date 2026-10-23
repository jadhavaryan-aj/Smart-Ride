import { useEffect } from 'react';
import type { ApplicantDetailsValues } from '@/lib/validation';

/**
 * The application form saves itself as the member moves between steps, so closing the tab or losing the
 * connection never costs them their typing. Only text is kept: the photo of the ID is never written to
 * browser storage (it is personal data), so it has to be chosen again after a reload.
 */

/** Values that text recognition filled in, kept so the "please verify" tag survives a reload. */
export interface AutoFilled {
  fullName?: string;
  studentIdRef?: string;
  dateOfBirth?: string;
}

export interface ApplicationDraft {
  /** 0 = personal information, 1 = document, 2 = review. */
  step: number;
  values: ApplicantDetailsValues;
  autoFilled: AutoFilled;
  ocrUsed: boolean;
  savedAt: string;
}

const VERSION = 1;
const MAX_STEP = 2;
const keyFor = (userId: string) => `smartride:application-draft:v${VERSION}:${userId}`;

function storage(): Storage | null {
  try {
    const store = window.localStorage;
    store.setItem('__smartride_probe__', '1');
    store.removeItem('__smartride_probe__');
    return store;
  } catch {
    return null;
  }
}

const isText = (value: unknown): value is string => typeof value === 'string';

export function loadDraft(userId: string): ApplicationDraft | null {
  try {
    const raw = storage()?.getItem(keyFor(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ApplicationDraft> | null;
    const values = parsed?.values;
    if (!parsed || !values || !isText(values.fullName) || !isText(values.studentIdRef) || !isText(values.dateOfBirth)) return null;
    const step = Number.isInteger(parsed.step) ? Math.min(MAX_STEP, Math.max(0, parsed.step as number)) : 0;
    return {
      step,
      values: { fullName: values.fullName, studentIdRef: values.studentIdRef, dateOfBirth: values.dateOfBirth, note: isText(values.note) ? values.note : '' },
      autoFilled: typeof parsed.autoFilled === 'object' && parsed.autoFilled !== null ? parsed.autoFilled : {},
      ocrUsed: Boolean(parsed.ocrUsed),
      savedAt: isText(parsed.savedAt) ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveDraft(userId: string, draft: ApplicationDraft): void {
  try {
    storage()?.setItem(keyFor(userId), JSON.stringify(draft));
  } catch {
    // Storage full or blocked: the form still works, it just will not survive a reload.
  }
}

export function clearDraft(userId: string): void {
  try {
    storage()?.removeItem(keyFor(userId));
  } catch {
    // nothing to clean up
  }
}

/** Saves `draft` shortly after it stops changing. Pass `enabled = false` once the application is submitted. */
export function useDraftAutosave(userId: string, draft: ApplicationDraft, enabled: boolean, delayMs = 400): void {
  const serialised = JSON.stringify({ ...draft, savedAt: '' });
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => saveDraft(userId, { ...draft, savedAt: new Date().toISOString() }), delayMs);
    return () => window.clearTimeout(timer);
    // `serialised` stands in for the draft's contents; `draft` itself is a new object every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, enabled, delayMs, serialised]);
}
