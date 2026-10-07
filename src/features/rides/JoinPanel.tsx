import { Minus, Pencil, Plus, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { PlaceInput } from '@/components/common/PlaceInput';
import { PickupRecommendation, type PickupChoice } from '@/components/rides/PickupRecommendation';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form-controls';
import { Card } from '@/components/ui/primitives';
import { PICKUP_LANDMARKS, toPlaceRef } from '@/config/places';
import { useCreateRequest } from '@/hooks/mutations';
import { haversineMeters } from '@/lib/geo';
import { analyzePickup } from '@/lib/pickup';
import { rideRoute } from '@/lib/rides';
import { formatDateTime, formatTime } from '@/lib/time';
import type { PlaceRef, RideListing } from '@/types/domain';
import type { PickupAnalysis, RideMatch, RideSearchQuery } from '@/types/matching';
import { pluralize } from '@/utils/format';

interface JoinPanelProps {
  ride: RideListing;
  match: RideMatch | null;
  query: RideSearchQuery | null;
}

/** Booking panel for someone who is not on the ride: choose a pickup, seats, and ask to join. */
export function JoinPanel({ ride, match, query }: JoinPanelProps) {
  const create = useCreateRequest();
  const [custom, setCustom] = useState<PlaceRef | null>(null);
  const [editing, setEditing] = useState(false);
  const [seats, setSeats] = useState(query?.passengers ?? 1);
  const [message, setMessage] = useState('');
  const [confirming, setConfirming] = useState(false);

  const full = ride.seatsAvailable === 0;
  const gone = new Date(ride.departAt).getTime() < Date.now() || ride.status !== 'scheduled';
  const maxSeats = Math.max(1, Math.min(4, ride.seatsAvailable));

  const passengerPlace: PlaceRef = custom ?? query?.from ?? ride.origin;
  const analysis = useMemo<PickupAnalysis>(() => {
    if (match && !custom) return match.pickup;
    return analyzePickup({
      passenger: passengerPlace,
      route: rideRoute(ride),
      routeStops: ride.stops.slice(1, -1),
      landmarks: PICKUP_LANDMARKS.map(toPlaceRef),
      vehicle: ride.vehicleType,
      at: new Date(ride.departAt),
    });
  }, [match, custom, passengerPlace, ride]);

  const [choice, setChoice] = useState<PickupChoice>(analysis.suggestion ? 'recommended' : 'custom');
  useEffect(() => {
    setChoice(analysis.suggestion ? 'recommended' : 'custom');
  }, [analysis.suggestion, analysis.onRoute, passengerPlace.name]);

  const useRecommended = choice === 'recommended' && analysis.suggestion !== null;
  const pickup: PlaceRef = useRecommended ? analysis.suggestion!.point : passengerPlace;
  const walkDistanceM = useRecommended ? analysis.suggestion!.walkingMeters : 0;
  const detourMin = useRecommended ? analysis.suggestion!.driverDetourMin : analysis.customDetourMin;
  const onStop = ride.stops.some((stop) => stop.kind !== 'destination' && haversineMeters(stop, pickup) < 80);
  const pickupKind = useRecommended ? 'recommended' : onStop ? 'stop' : 'custom';

  const send = () =>
    create.mutate(
      {
        rideId: ride.id,
        seats,
        pickup: { name: pickup.name, lat: pickup.lat, lng: pickup.lng },
        pickupKind,
        walkDistanceM,
        detourMin,
        message: message.trim() || undefined,
        matchScore: match?.score,
      },
      { onSuccess: () => setConfirming(false) },
    );

  const stopOptions = ride.stops.slice(0, -1);

  return (
    <Card className="p-5 shadow-raised">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="font-display text-3xl font-extrabold leading-none tracking-tight text-brand-800">Free</p>
          <p className="mt-1.5 text-[13px] text-muted-foreground">No fares, no fees — just a shared ride.</p>
        </div>
        <p className="text-right text-sm font-semibold text-ink-700">
          {full ? 'Full' : pluralize(ride.seatsAvailable, 'seat')}
          <span className="block text-xs font-normal text-muted-foreground">left</span>
        </p>
      </div>

      {!gone && !full && (
        <div className="mt-5 space-y-4 border-t pt-5">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">Choose your pickup</h2>
              <Button variant="ghost" size="sm" onClick={() => setEditing((v) => !v)} aria-expanded={editing}>
                <Pencil /> {editing ? 'Done' : 'Change'}
              </Button>
            </div>
            {editing && (
              <div className="mb-3 space-y-3 rounded-xl bg-muted/50 p-3">
                <label htmlFor="join-stop" className="block text-[13px] font-medium">
                  Board at one of the driver’s stops
                </label>
                <div className="flex flex-wrap gap-2">
                  {stopOptions.map((stop) => (
                    <Button
                      key={stop.id}
                      variant={custom?.name === stop.name ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => setCustom({ name: stop.name, lat: stop.lat, lng: stop.lng })}
                    >
                      {stop.name.replace(/ (Metro|Railway) Station| X Roads/, '')} · {formatTime(new Date(new Date(ride.departAt).getTime() + stop.etaOffsetMin * 60_000))}
                    </Button>
                  ))}
                </div>
                <p className="text-[13px] font-medium">…or from somewhere else</p>
                <PlaceInput id="join-stop" value={custom && !stopOptions.some((s) => s.name === custom.name) ? custom : null} onChange={(place) => setCustom(place)} placeholder="Search a place" />
              </div>
            )}
            <PickupRecommendation analysis={analysis} passengerPlaceName={passengerPlace.name} choice={choice} onChoose={setChoice} />
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Seats</p>
              <p className="text-xs text-muted-foreground">How many people are travelling</p>
            </div>
            <div className="inline-flex items-center rounded-lg border bg-card shadow-xs" role="group" aria-label="Seats">
              <Button variant="ghost" size="icon-sm" className="rounded-r-none" disabled={seats <= 1} onClick={() => setSeats((s) => Math.max(1, s - 1))} aria-label="Fewer seats">
                <Minus />
              </Button>
              <span className="min-w-10 text-center font-display text-sm font-bold tabular-nums" aria-live="polite">
                {seats}
              </span>
              <Button variant="ghost" size="icon-sm" className="rounded-l-none" disabled={seats >= maxSeats} onClick={() => setSeats((s) => Math.min(maxSeats, s + 1))} aria-label="More seats">
                <Plus />
              </Button>
            </div>
          </div>
        </div>
      )}

      <Button size="lg" className="mt-5 w-full" disabled={full || gone} onClick={() => setConfirming(true)}>
        {gone ? 'This ride has left' : full ? 'Ride is full' : ride.autoAccept ? 'Join ride' : 'Request to join'}
      </Button>
      <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-brand-600" aria-hidden="true" />
        {ride.autoAccept ? 'Instant booking: your seat is confirmed immediately.' : 'The driver reviews each request and you’ll be notified when they respond.'}
      </p>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{ride.autoAccept ? 'Confirm your seat' : 'Send your request'}</DialogTitle>
            <DialogDescription>
              {ride.origin.name} → {ride.destination.name} · {formatDateTime(ride.departAt)}
            </DialogDescription>
          </DialogHeader>
          <dl className="grid gap-3 rounded-xl bg-muted/60 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Pickup</dt>
              <dd className="font-semibold">{pickup.name}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Seats</dt>
              <dd className="font-semibold">{seats}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">You walk</dt>
              <dd className="font-semibold">{walkDistanceM > 0 ? `${walkDistanceM} m` : 'Nothing'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Driver detour</dt>
              <dd className="font-semibold">{detourMin > 0 ? `~${detourMin} min` : 'None'}</dd>
            </div>
          </dl>
          <div className="mt-4">
            <label htmlFor="join-message" className="mb-1.5 block text-[13px] font-medium">
              Message to {ride.driver.fullName.split(' ')[0]} <span className="font-normal text-ink-400">(optional)</span>
            </label>
            <Textarea id="join-message" rows={2} maxLength={240} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="e.g. I’ll be at the signal in a grey jacket." />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Back
            </Button>
            <Button loading={create.isPending} onClick={send}>
              {ride.autoAccept ? 'Confirm seat' : 'Send request'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
