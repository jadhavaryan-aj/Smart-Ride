import { Check, Footprints, MessageCircle, Timer, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Stars } from '@/components/common/rating';
import { VerifiedBadge } from '@/components/common/badges';
import { Button } from '@/components/ui/button';
import { Badge, UserAvatar } from '@/components/ui/primitives';
import { useRespondToRequest } from '@/hooks/mutations';
import { formatDistance } from '@/lib/geo';
import { formatDateTime, timeAgo } from '@/lib/time';
import type { RequestView } from '@/types/domain';
import { cn } from '@/utils/cn';
import { formatRating, pluralize } from '@/utils/format';

interface RequestRowProps {
  request: RequestView;
  /** Show which ride the request is for (dashboard / my rides) — hide on the ride page itself. */
  showRide?: boolean;
  className?: string;
}

/** A passenger's request as the driver sees it: who, where they'd board, the detour, and accept/decline. */
export function RequestRow({ request, showRide = true, className }: RequestRowProps) {
  const respond = useRespondToRequest();
  const { passenger } = request;
  const busy = respond.isPending;
  const walking = request.walkDistanceM;

  return (
    <article className={cn('rounded-xl border bg-card p-4', className)} aria-label={`Request from ${passenger.fullName}`}>
      <div className="flex items-start gap-3">
        <UserAvatar name={passenger.fullName} src={passenger.avatarUrl} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <Link to={`/u/${passenger.id}`} className="truncate text-sm font-bold hover:underline">
              {passenger.fullName}
            </Link>
            <VerifiedBadge status={passenger.verificationStatus} label={false} />
            <span className="text-xs text-muted-foreground">{timeAgo(request.createdAt)}</span>
          </div>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-600">
            {passenger.ratingCount > 0 ? (
              <>
                <Stars value={passenger.ratingAvg} size="xs" /> <span className="font-semibold">{formatRating(passenger.ratingAvg)}</span>
              </>
            ) : (
              <span>New rider</span>
            )}
            <span aria-hidden="true">·</span>
            <span>{pluralize(passenger.ridesCompleted, 'ride')}</span>
            {passenger.department && (
              <>
                <span aria-hidden="true">·</span>
                <span>{passenger.department}</span>
              </>
            )}
          </p>
        </div>
        {request.matchScore !== null && <Badge variant="brand">{request.matchScore}% match</Badge>}
      </div>

      {showRide && (
        <p className="mt-3 text-[13px] text-ink-600">
          For <Link to={`/rides/${request.rideId}`} className="font-semibold text-ink-900 hover:underline">{request.ride.originName} → {request.ride.destinationName}</Link>{' '}
          · {formatDateTime(request.ride.departAt)}
        </p>
      )}

      <dl className="mt-3 grid gap-2 rounded-lg bg-muted/60 p-3 text-[13px] sm:grid-cols-3">
        <div>
          <dt className="text-xs text-muted-foreground">Pickup</dt>
          <dd className="font-semibold">{request.pickup.name}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1 text-xs text-muted-foreground"><Footprints className="size-3" aria-hidden="true" /> Walks</dt>
          <dd className="font-semibold">{walking > 0 ? formatDistance(walking) : 'Nothing'}</dd>
        </div>
        <div>
          <dt className="flex items-center gap-1 text-xs text-muted-foreground"><Timer className="size-3" aria-hidden="true" /> Your detour</dt>
          <dd className="font-semibold">{request.detourMin > 0 ? `~${request.detourMin} min` : 'None'}</dd>
        </div>
      </dl>
      {request.seats > 1 && <p className="mt-2 text-[13px] font-medium text-saffron-700">Needs {pluralize(request.seats, 'seat')}</p>}
      {request.message && <p className="mt-3 rounded-lg border-l-2 border-brand-300 bg-brand-50/50 px-3 py-2 text-[13px] italic leading-relaxed text-ink-700">“{request.message}”</p>}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" loading={busy && respond.variables?.decision === 'accept'} disabled={busy} onClick={() => respond.mutate({ requestId: request.id, decision: 'accept', rideId: request.rideId })}>
          <Check /> Accept
        </Button>
        <Button size="sm" variant="outline" loading={busy && respond.variables?.decision === 'reject'} disabled={busy} onClick={() => respond.mutate({ requestId: request.id, decision: 'reject', rideId: request.rideId })}>
          <X /> Decline
        </Button>
        <Button asChild size="sm" variant="ghost">
          <Link to={`/messages/${request.rideId}/${passenger.id}`}>
            <MessageCircle /> Message
          </Link>
        </Button>
      </div>
    </article>
  );
}
