import { Ban, CheckCircle2, Hourglass, MessageCircle, Navigation, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RequestStatusBadge } from '@/components/common/badges';
import { RideStatusStepper } from '@/components/rides/RideStatusStepper';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Card } from '@/components/ui/primitives';
import { RideRatingPrompt } from '@/features/ratings/RatingDialog';
import { RequestRow } from '@/features/requests/RequestRow';
import { useCancelRequest, useLeaveRide } from '@/hooks/mutations';
import { isActiveStatus } from '@/lib/rides';
import { formatDateTime, timeAgo } from '@/lib/time';
import type { RideDetail } from '@/types/domain';
import { pluralize } from '@/utils/format';
import { CancelRideDialog } from './CancelRideDialog';
import { DriverControls } from './DriverControls';

/** What the driver sees on their own ride: stage controls, requests to answer, and who is on board. */
export function DriverPanel({ detail }: { detail: RideDetail }) {
  const { ride, requests, passengers } = detail;
  const [cancelling, setCancelling] = useState(false);
  const navigate = useNavigate();
  const finished = ride.status === 'completed' || ride.status === 'cancelled';

  return (
    <div className="space-y-5">
      <Card className="p-5 shadow-raised">
        <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand-700">You’re driving</p>
        <p className="mt-1 font-display text-2xl font-extrabold tabular-nums tracking-tight">
          {pluralize(passengers.reduce((sum, p) => sum + p.seats, 0), 'seat')} <span className="text-base font-semibold text-ink-500">of {ride.seatsTotal} booked</span>
        </p>
        {!finished && (
          <div className="mt-5">
            <DriverControls ride={ride} />
          </div>
        )}
        {ride.status === 'completed' && <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-brand-800"><CheckCircle2 className="size-4" aria-hidden="true" /> Ride completed</p>}
        {(ride.status === 'scheduled' || ride.status === 'driver_arriving' || ride.status === 'boarding') && (
          <Button variant="destructive-outline" className="mt-3 w-full" onClick={() => setCancelling(true)}>
            <Ban /> Cancel ride
          </Button>
        )}
      </Card>

      {ride.status === 'completed' && <RideRatingPrompt rideId={ride.id} />}

      {requests.length > 0 && (
        <section aria-labelledby="ride-requests">
          <h2 id="ride-requests" className="mb-3 font-display text-base font-bold">
            Requests to answer <span className="ml-1 rounded-full bg-saffron-400 px-2 py-0.5 text-xs font-bold">{requests.length}</span>
          </h2>
          <div className="space-y-3">
            {requests.map((request) => (
              <RequestRow key={request.id} request={request} showRide={false} />
            ))}
          </div>
        </section>
      )}

      <CancelRideDialog ride={ride} passengerCount={passengers.length} open={cancelling} onOpenChange={setCancelling} onCancelled={() => navigate('/my-rides?tab=cancelled')} />
    </div>
  );
}

/** What a confirmed or pending passenger sees: their status and the actions that make sense for it. */
export function PassengerPanel({ detail }: { detail: RideDetail }) {
  const { ride, myPassenger, myRequest } = detail;
  const cancelRequest = useCancelRequest();
  const leave = useLeaveRide();
  const [confirmLeave, setConfirmLeave] = useState(false);
  const live = isActiveStatus(ride.status);
  const onBoard = myPassenger && ['confirmed', 'boarded', 'dropped_off'].includes(myPassenger.status);

  if (onBoard && myPassenger) {
    return (
      <div className="space-y-5">
        <Card className="p-5 shadow-raised">
          <div className="flex items-start gap-3">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <CheckCircle2 className="size-5" aria-hidden="true" />
            </span>
            <div>
              <p className="font-display text-lg font-bold leading-tight">{ride.status === 'completed' ? 'You completed this ride' : 'You’re confirmed'}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Pickup at <strong className="text-foreground">{myPassenger.pickup.name}</strong>
              </p>
            </div>
          </div>
          <div className="mt-5 rounded-xl bg-muted/50 px-3 py-4">
            <RideStatusStepper status={ride.status} compact />
          </div>
          <div className="mt-5 grid gap-2">
            {live && (
              <Button asChild size="lg">
                <Link to={`/rides/${ride.id}/live`}>
                  <Navigation /> Track ride
                </Link>
              </Button>
            )}
            <Button asChild variant="outline">
              <Link to={`/messages/${ride.id}/${myPassenger.passengerId}`}>
                <MessageCircle /> Message {ride.driver.fullName.split(' ')[0]}
              </Link>
            </Button>
            {ride.status === 'scheduled' && myPassenger.status === 'confirmed' && (
              <Button variant="ghost" className="text-destructive hover:bg-destructive/5" onClick={() => setConfirmLeave(true)}>
                Leave this ride
              </Button>
            )}
          </div>
        </Card>
        {ride.status === 'completed' && <RideRatingPrompt rideId={ride.id} />}

        <Dialog open={confirmLeave} onOpenChange={setConfirmLeave}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Leave this ride?</DialogTitle>
              <DialogDescription>
                Your seat on {formatDateTime(ride.departAt)} will be freed up and {ride.driver.fullName.split(' ')[0]} will be told. Leaving late may affect your reputation.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setConfirmLeave(false)}>
                Stay on the ride
              </Button>
              <Button variant="destructive" loading={leave.isPending} onClick={() => leave.mutate(ride.id, { onSuccess: () => setConfirmLeave(false) })}>
                Leave ride
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  if (myRequest?.status === 'pending') {
    return (
      <Card className="p-5 shadow-raised">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-saffron-50 text-saffron-600">
            <Hourglass className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="font-display text-lg font-bold leading-tight">Request sent</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Waiting for {ride.driver.fullName.split(' ')[0]} · sent {timeAgo(myRequest.createdAt)}
            </p>
          </div>
          <RequestStatusBadge status="pending" className="ml-auto" />
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-muted/60 p-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Pickup</dt>
            <dd className="font-semibold">{myRequest.pickup.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Seats</dt>
            <dd className="font-semibold">{myRequest.seats}</dd>
          </div>
        </dl>
        <div className="mt-4 grid gap-2">
          <Button asChild variant="outline">
            <Link to={`/messages/${ride.id}/${myRequest.passengerId}`}>
              <MessageCircle /> Message {ride.driver.fullName.split(' ')[0]}
            </Link>
          </Button>
          <Button variant="ghost" className="text-destructive hover:bg-destructive/5" loading={cancelRequest.isPending} onClick={() => cancelRequest.mutate({ requestId: myRequest.id, rideId: ride.id })}>
            Cancel request
          </Button>
        </div>
      </Card>
    );
  }

  if (myRequest && (myRequest.status === 'rejected' || myRequest.status === 'expired') && ride.status === 'scheduled') {
    return (
      <Card className="p-5">
        <div className="flex items-start gap-3">
          <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
            <XCircle className="size-5" aria-hidden="true" />
          </span>
          <div>
            <p className="font-display text-lg font-bold leading-tight">{myRequest.status === 'expired' ? 'This ride filled up' : 'Your request was declined'}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">No problem — there are usually other rides along the same route.</p>
          </div>
        </div>
        <Button asChild className="mt-4 w-full">
          <Link to="/find-ride">Find another ride</Link>
        </Button>
      </Card>
    );
  }

  return null;
}
