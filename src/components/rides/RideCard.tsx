import { ArrowRight, Bike, CarFront, Repeat, ShieldCheck, Users } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { Link } from 'react-router-dom';
import { Stars } from '@/components/common/rating';
import { VerifiedBadge } from '@/components/common/badges';
import { Badge, Card, UserAvatar } from '@/components/ui/primitives';
import { Button } from '@/components/ui/button';
import { formatDateLabel, formatTime } from '@/lib/time';
import type { RideListing } from '@/types/domain';
import type { RideMatch } from '@/types/matching';
import { cn } from '@/utils/cn';
import { formatRating, pluralize } from '@/utils/format';
import { MatchScore } from './MatchScore';
import { RouteTimeline } from './RouteTimeline';

interface RideCardProps {
  ride: RideListing;
  match?: RideMatch;
  /** Highlights the passenger's pickup/drop-off on the route. */
  pickupName?: string;
  index?: number;
  className?: string;
  selected?: boolean;
  onHover?: (rideId: string | null) => void;
}

/** Search result card: match first, then who is driving, then the route, time and seats. */
export function RideCard({ ride, match, pickupName, index = 0, className, selected, onHover }: RideCardProps) {
  const reduce = useReducedMotion();
  const { driver } = ride;
  const seatsLeft = ride.seatsAvailable;
  const VehicleIcon = ride.vehicleType === 'bike' ? Bike : CarFront;
  const pickup = pickupName ?? match?.pickup.suggestion?.point.name;

  return (
    <motion.article
      initial={reduce ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index, 8) * 0.05, ease: [0.16, 1, 0.3, 1] }}
      onMouseEnter={() => onHover?.(ride.id)}
      onMouseLeave={() => onHover?.(null)}
      aria-label={`Ride from ${ride.origin.name} to ${ride.destination.name} at ${formatTime(ride.departAt)}`}
    >
      <Card className={cn('overflow-hidden transition-[box-shadow,border-color] duration-200 hover:shadow-raised', selected && 'border-brand-400 ring-2 ring-brand-200', className)}>
        <div className="p-5">
          <div className="flex items-start gap-4">
            <UserAvatar name={driver.fullName} src={driver.avatarUrl} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <Link to={`/u/${driver.id}`} className="truncate font-display text-[17px] font-bold leading-tight tracking-tight hover:underline">
                  {driver.fullName}
                </Link>
                <VerifiedBadge status={driver.verificationStatus} />
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-ink-600">
                {driver.ratingCount > 0 ? (
                  <>
                    <Stars value={driver.ratingAvg} size="sm" />
                    <span className="font-semibold tabular-nums text-ink-800">{formatRating(driver.ratingAvg)}</span>
                  </>
                ) : (
                  <Badge variant="outline">New driver</Badge>
                )}
                <span aria-hidden="true">·</span>
                <span>{pluralize(driver.ridesCompleted, 'ride')}</span>
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge variant="neutral">
                  <VehicleIcon /> {ride.vehicleLabel}
                </Badge>
                {ride.preferences.genderPolicy === 'women_only' && (
                  <Badge variant="saffron">
                    <ShieldCheck /> Women only
                  </Badge>
                )}
                {ride.recurrence.kind !== 'none' && (
                  <Badge variant="outline">
                    <Repeat /> Recurring
                  </Badge>
                )}
                {ride.autoAccept && <Badge variant="brand">Instant booking</Badge>}
              </div>
            </div>
            {match && <MatchScore score={match.score} size="md" />}
          </div>

          <div className="mt-5 grid gap-5 sm:grid-cols-[1fr_auto] sm:items-end">
            <RouteTimeline stops={ride.stops} departAt={ride.departAt} pickupName={pickup} collapse />
            <div className="flex items-end justify-between gap-6 border-t pt-4 sm:block sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0 sm:text-right">
              <div>
                <p className="font-display text-[1.7rem] font-extrabold leading-none tracking-tight tabular-nums text-ink-900">{formatTime(ride.departAt)}</p>
                <p className="mt-1.5 text-[13px] text-muted-foreground">
                  {formatDateLabel(ride.departAt)} · Arrives ~{formatTime(ride.arriveAt)}
                </p>
              </div>
              <div className="sm:mt-4">
                <p className={cn('inline-flex items-center gap-1 text-[13px] font-medium', seatsLeft <= 1 ? 'text-saffron-700' : 'text-ink-600')}>
                  <Users className="size-3.5" aria-hidden="true" />
                  {seatsLeft === 0 ? 'Ride is full' : `${pluralize(seatsLeft, 'seat')} available`}
                </p>
              </div>
            </div>
          </div>

          {match && (
            <p className="mt-5 rounded-xl bg-brand-50/80 px-3.5 py-3 text-[13px] leading-relaxed text-brand-900">
              <span className="font-semibold">{match.headline.split(' because ')[0]} because </span>
              {match.headline.split(' because ')[1]}
            </p>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 border-t bg-muted/30 px-5 py-3">
          <p className="text-xs text-muted-foreground">
            {match ? `Pickup ~${formatTime(match.estimatedPickupAt)}` : `${ride.distanceKm} km · ${ride.durationMin} min`}
          </p>
          <Button asChild size="sm">
            <Link to={`/rides/${ride.id}`}>
              View Ride <ArrowRight />
            </Link>
          </Button>
        </div>
      </Card>
    </motion.article>
  );
}
