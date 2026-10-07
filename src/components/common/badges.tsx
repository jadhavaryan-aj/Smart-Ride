import { BadgeCheck, Clock, ShieldAlert } from 'lucide-react';
import { Badge, type BadgeProps } from '@/components/ui/primitives';
import { STATUS_LABEL } from '@/lib/rides';
import type { PassengerStatus, ReportStatus, RequestStatus, RideStatus, VerificationStatus } from '@/types/domain';
import { cn } from '@/utils/cn';
import { titleCase } from '@/utils/format';

export function VerifiedBadge({ status = 'verified', className, label = true }: { status?: VerificationStatus; className?: string; label?: boolean }) {
  if (status === 'verified') {
    return (
      <span className={cn('inline-flex items-center gap-1 text-xs font-semibold text-brand-700', className)} title="Verified campus member">
        <BadgeCheck className="size-4 fill-brand-100" aria-hidden="true" />
        {label ? 'Verified' : <span className="sr-only">Verified campus member</span>}
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span className={cn('inline-flex items-center gap-1 text-xs font-semibold text-saffron-700', className)}>
        <Clock className="size-3.5" aria-hidden="true" />
        Verification pending
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-semibold text-red-700', className)}>
      <ShieldAlert className="size-3.5" aria-hidden="true" />
      Not verified
    </span>
  );
}

type Tone = NonNullable<BadgeProps['variant']>;

const RIDE_TONES: Record<RideStatus, Tone> = {
  scheduled: 'info',
  driver_arriving: 'saffron',
  boarding: 'saffron',
  started: 'brand',
  in_progress: 'brand',
  arriving: 'brand',
  completed: 'success',
  cancelled: 'danger',
};

const LIVE_STATUSES: readonly RideStatus[] = ['driver_arriving', 'boarding', 'started', 'in_progress', 'arriving'];

export function StatusBadge({ status, className }: { status: RideStatus; className?: string }) {
  const live = LIVE_STATUSES.includes(status);
  return (
    <Badge variant={RIDE_TONES[status]} className={className}>
      {live && (
        <span className="relative flex size-2" aria-hidden="true">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-50 motion-reduce:hidden" />
          <span className="relative inline-flex size-2 rounded-full bg-current" />
        </span>
      )}
      {STATUS_LABEL[status]}
    </Badge>
  );
}

const REQUEST_TONES: Record<RequestStatus, Tone> = {
  pending: 'warning',
  accepted: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
  expired: 'neutral',
};

export function RequestStatusBadge({ status, className }: { status: RequestStatus; className?: string }) {
  const label = status === 'rejected' ? 'Declined' : status === 'expired' ? 'Ride full' : status === 'accepted' ? 'Confirmed' : titleCase(status);
  return (
    <Badge variant={REQUEST_TONES[status]} className={className}>
      {label}
    </Badge>
  );
}

const PASSENGER_TONES: Record<PassengerStatus, Tone> = {
  confirmed: 'success',
  boarded: 'brand',
  dropped_off: 'success',
  cancelled: 'neutral',
  no_show: 'danger',
};

export function PassengerStatusBadge({ status, className }: { status: PassengerStatus; className?: string }) {
  const label = status === 'dropped_off' ? 'Completed' : status === 'no_show' ? 'No-show' : titleCase(status);
  return (
    <Badge variant={PASSENGER_TONES[status]} className={className}>
      {label}
    </Badge>
  );
}

const REPORT_TONES: Record<ReportStatus, Tone> = {
  open: 'danger',
  reviewing: 'warning',
  resolved: 'success',
  dismissed: 'neutral',
};

export function ReportStatusBadge({ status }: { status: ReportStatus }) {
  return <Badge variant={REPORT_TONES[status]}>{titleCase(status)}</Badge>;
}

export function VerificationStatusBadge({ status }: { status: VerificationStatus }) {
  const variant: Tone = status === 'verified' ? 'success' : status === 'pending' ? 'warning' : 'danger';
  return <Badge variant={variant}>{titleCase(status)}</Badge>;
}
