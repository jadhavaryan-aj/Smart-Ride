import { useState } from 'react';
import { Callout } from '@/components/common/form-bits';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form-controls';
import { useCancelRide } from '@/hooks/mutations';
import { formatDateTime } from '@/lib/time';
import type { RideListing } from '@/types/domain';
import { cn } from '@/utils/cn';

interface CancelRideDialogProps {
  ride: RideListing;
  passengerCount: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCancelled?: () => void;
}

export function CancelRideDialog({ ride, passengerCount, open, onOpenChange, onCancelled }: CancelRideDialogProps) {
  const cancel = useCancelRide();
  const [scope, setScope] = useState<'single' | 'series'>('single');
  const [reason, setReason] = useState('');
  const inSeries = ride.seriesId !== null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancel this ride?</DialogTitle>
          <DialogDescription>
            {ride.origin.name} → {ride.destination.name} · {formatDateTime(ride.departAt)}
          </DialogDescription>
        </DialogHeader>
        {passengerCount > 0 && (
          <Callout tone="warning" title={`${passengerCount} passenger${passengerCount === 1 ? '' : 's'} will be notified`}>
            They’ll be told straight away so they can find another ride. Cancelling late can hurt your reputation — message them first if you can.
          </Callout>
        )}
        {inSeries && (
          <fieldset className="mt-4 space-y-2">
            <legend className="mb-1 text-[13px] font-medium">This ride repeats</legend>
            {(
              [
                ['single', 'Only this ride'],
                ['series', 'This ride and all later rides in the series'],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className={cn('flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm transition-colors', scope === value ? 'border-brand-500 bg-brand-50/60' : 'hover:bg-muted/60')}>
                <input type="radio" name="cancel-scope" className="size-4 accent-[var(--color-brand-700)]" checked={scope === value} onChange={() => setScope(value)} />
                {label}
              </label>
            ))}
          </fieldset>
        )}
        <div className="mt-4">
          <label htmlFor="cancel-reason" className="mb-1.5 block text-[13px] font-medium">
            Reason <span className="font-normal text-ink-400">(shared with passengers, optional)</span>
          </label>
          <Textarea id="cancel-reason" rows={2} maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Class schedule changed" />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Keep ride
          </Button>
          <Button
            variant="destructive"
            loading={cancel.isPending}
            onClick={() =>
              cancel.mutate(
                { rideId: ride.id, scope: inSeries ? scope : 'single', reason: reason.trim() || undefined },
                {
                  onSuccess: () => {
                    onOpenChange(false);
                    onCancelled?.();
                  },
                },
              )
            }
          >
            {scope === 'series' && inSeries ? 'Cancel series' : 'Cancel ride'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
