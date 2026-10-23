import type { BadgeProps } from '@/components/ui/primitives';
import type { ApplicationStage } from '@/types/domain';

export const STAGE_BADGE: Record<ApplicationStage, NonNullable<BadgeProps['variant']>> = {
  submitted: 'saffron',
  under_review: 'info',
  action_required: 'danger',
  approved: 'success',
};

/** What an audit entry reads like to an administrator. */
export const AUDIT_LABELS: Record<string, string> = {
  'verification.submitted': 'Application submitted',
  'verification.reuploaded': 'Document re-uploaded',
  'verification.review_started': 'Review started',
  'verification.approved': 'Approved',
  'verification.rejected': 'Rejected — action required',
  'verification.verified': 'Marked verified',
  'verification.reset': 'Reset to pending',
  'verification.tagged': 'Tag added',
  'verification.untagged': 'Tag removed',
  'verification.pending': 'Reset to pending',
};

export type AuditCategory = 'APPROVE' | 'REJECT' | 'UPDATE' | 'SUBMIT';

/** The compact category shown next to each audit entry. */
export function auditCategory(action: string): AuditCategory {
  if (action === 'verification.approved' || action === 'verification.verified') return 'APPROVE';
  if (action === 'verification.rejected') return 'REJECT';
  if (action === 'verification.submitted' || action === 'verification.reuploaded') return 'SUBMIT';
  return 'UPDATE';
}

export const AUDIT_BADGE: Record<AuditCategory, NonNullable<BadgeProps['variant']>> = {
  APPROVE: 'success',
  REJECT: 'danger',
  UPDATE: 'neutral',
  SUBMIT: 'info',
};

/** Tags offered as one-click suggestions. Administrators can type any other. */
export const SUGGESTED_TAGS = ['hostel', 'faculty', 'priority', 'follow-up'] as const;
