import { CheckCircle2, ChevronRight, Play } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAdvanceRide } from '@/hooks/mutations';
import { DRIVER_NEXT_ACTION, isActiveStatus } from '@/lib/rides';
import type { RideListing } from '@/types/domain';

/**
 * The driver's single primary action: move the ride to its next stage. Completing the ride asks for
 * confirmation because it closes the ride for everyone and opens ratings.
 */
export function DriverControls({ ride, showLiveLink = true }: { ride: RideListing; showLiveLink?: boolean }) {
  const advance = useAdvanceRide();
  const [confirming, setConfirming] = useState(false);
  const next = DRIVER_NEXT_ACTION[ride.status];
  const live = isActiveStatus(ride.status);
  if (!next) return null;

  const isComplete = next.to === 'completed';
  const run = () => advance.mutate({ rideId: ride.id, status: next.to }, { onSuccess: () => setConfirming(false) });

  return (
    <div className="space-y-2">
      <Button
        size="lg"
        className="w-full"
        variant={isComplete ? 'accent' : 'default'}
        loading={advance.isPending && !confirming}
        onClick={() => (isComplete ? setConfirming(true) : run())}
      >
        {isComplete ? <CheckCircle2 /> : ride.status === 'scheduled' ? <Play /> : <ChevronRight />}
        {next.label}
      </Button>
      {live && showLiveLink && (
        <Button asChild variant="outline" className="w-full">
          <Link to={`/rides/${ride.id}/live`}>Open live ride</Link>
        </Button>
      )}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Complete this ride?</DialogTitle>
            <DialogDescription>
              Everyone on board will be marked as dropped off and asked to rate the ride. Only complete it once you’ve reached the destination.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Not yet
            </Button>
            <Button variant="accent" loading={advance.isPending} onClick={run}>
              Complete ride
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
