import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Bike, CarFront, FlaskConical, Navigation, Repeat, Star, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApi } from '@/app/providers';
import { PassengerStatusBadge, RequestStatusBadge, StatusBadge } from '@/components/common/badges';
import { Button } from '@/components/ui/button';
import { Badge, Card, UserAvatar } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { useQueryClient } from '@tanstack/react-query';
import { toUserMessage } from '@/lib/errors';
import { isActiveStatus } from '@/lib/rides';
import { formatDateLabel, formatTime } from '@/lib/time';
import type { MyRideItem } from '@/types/domain';
import { cn } from '@/utils/cn';
import { pluralize } from '@/utils/format';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function MyRideRow({ item }: { item: MyRideItem }) {
  const api = useApi();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { ride } = item;
  const departure = new Date(ride.departAt);
  const live = isActiveStatus(ride.status);
  const isDriver = item.role === 'driver';
  const VehicleIcon = ride.vehicleType === 'bike' ? Bike : CarFront;
  const demoStart = useMutation({
    mutationFn: () => api.demo!.startRideNow(ride.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      toast.success('Demo driver is on the way', 'Open the live ride to watch it.');
    },
    onError: (error) => toast.error('Couldn’t start the demo ride', toUserMessage(error)),
  });
  const canDemoStart = Boolean(api.demo) && !isDriver && ride.status === 'scheduled' && item.passengerStatus === 'confirmed' && ride.driver.isDemo;

  return (
    <Card className={cn('overflow-hidden transition-shadow hover:shadow-raised', live && 'border-brand-300 ring-2 ring-brand-100')}>
      <div className="flex gap-4 p-4 sm:p-5">
        <div className="flex size-16 shrink-0 flex-col items-center justify-center rounded-xl bg-muted/70 text-center" aria-hidden="true">
          <span className="text-[10px] font-bold tracking-[0.14em] text-brand-700">{MONTHS[departure.getMonth()]}</span>
          <span className="font-display text-2xl font-extrabold leading-none tabular-nums">{departure.getDate()}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={isDriver ? 'dark' : 'outline'}>{isDriver ? 'Driver' : 'Passenger'}</Badge>
            {item.requestStatus && !item.passengerStatus ? <RequestStatusBadge status={item.requestStatus} /> : null}
            {item.passengerStatus && item.passengerStatus !== 'confirmed' ? <PassengerStatusBadge status={item.passengerStatus} /> : null}
            <StatusBadge status={ride.status} />
            {ride.recurrence.kind !== 'none' && (
              <Badge variant="outline">
                <Repeat /> Recurring
              </Badge>
            )}
            {item.pendingRequests > 0 && <Badge variant="warning">{pluralize(item.pendingRequests, 'request')} waiting</Badge>}
          </div>
          <Link to={`/rides/${ride.id}`} className="mt-2 block font-display text-lg font-bold leading-snug tracking-tight hover:underline">
            {ride.origin.name} <ArrowRight className="mx-0.5 inline size-4 text-brand-600" aria-hidden="true" /> {ride.destination.name}
          </Link>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatDateLabel(ride.departAt)} · {formatTime(ride.departAt)} → ~{formatTime(ride.arriveAt)}
            <span className="mx-1.5" aria-hidden="true">·</span>
            <VehicleIcon className="mr-1 inline size-3.5" aria-hidden="true" />
            {ride.vehicleLabel}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span className="inline-flex items-center gap-2">
              <span className="flex -space-x-2">
                {item.participants.slice(0, 4).map((person) => (
                  <UserAvatar key={person.id} name={person.fullName} src={person.avatarUrl} size="xs" />
                ))}
              </span>
              <span className="text-ink-600">
                {isDriver
                  ? item.participants.length === 0
                    ? 'No passengers yet'
                    : item.participants.map((p) => p.fullName.split(' ')[0]).join(', ')
                  : `with ${ride.driver.fullName.split(' ')[0]}`}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold tabular-nums">
              <Users className="size-3.5 text-ink-400" aria-hidden="true" />
              {isDriver ? pluralize(item.participants.length, 'passenger') : 'Free ride'}
            </span>
            {item.ratingGiven !== null && (
              <span className="inline-flex items-center gap-1 text-ink-600">
                <Star className="size-3.5 fill-saffron-400 text-saffron-400" aria-hidden="true" /> You rated {item.ratingGiven}
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/30 px-4 py-2.5 sm:px-5">
        {canDemoStart && (
          <Button size="sm" variant="outline" loading={demoStart.isPending} onClick={() => demoStart.mutate()} title="Demo mode only: makes the simulated driver depart now">
            <FlaskConical /> Start ride now (demo)
          </Button>
        )}
        {item.pendingRatings > 0 && (
          <Button asChild size="sm" variant="accent">
            <Link to={`/rides/${ride.id}`}>
              <Star /> Rate {item.pendingRatings > 1 ? `${item.pendingRatings} people` : 'this ride'}
            </Link>
          </Button>
        )}
        {live && (
          <Button asChild size="sm">
            <Link to={`/rides/${ride.id}/live`}>
              <Navigation /> {isDriver ? 'Live controls' : 'Track live'}
            </Link>
          </Button>
        )}
        <Button asChild size="sm" variant="outline">
          <Link to={`/rides/${ride.id}`}>Details</Link>
        </Button>
      </div>
    </Card>
  );
}
