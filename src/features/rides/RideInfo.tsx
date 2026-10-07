import { BadgeCheck, Cigarette, CigaretteOff, Flag, Footprints, GraduationCap, Handshake, Music, ShieldCheck, Siren, Users, Volume2, VolumeX } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PassengerStatusBadge, VerifiedBadge } from '@/components/common/badges';
import { Stars } from '@/components/common/rating';
import { Button } from '@/components/ui/button';
import { Card, UserAvatar } from '@/components/ui/primitives';
import { campusConfig } from '@/config/campus';
import type { PassengerView, RideListing } from '@/types/domain';
import { formatRating, pluralize } from '@/utils/format';

export function DriverCard({ ride }: { ride: RideListing }) {
  const { driver } = ride;
  return (
    <Card className="p-5">
      <h2 className="mb-4 font-display text-base font-bold">Your driver</h2>
      <div className="flex items-start gap-4">
        <UserAvatar name={driver.fullName} src={driver.avatarUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <Link to={`/u/${driver.id}`} className="font-display text-lg font-bold leading-tight hover:underline">
              {driver.fullName}
            </Link>
            <VerifiedBadge status={driver.verificationStatus} />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-ink-600">
            {driver.ratingCount > 0 ? (
              <>
                <Stars value={driver.ratingAvg} /> <span className="font-semibold text-ink-800">{formatRating(driver.ratingAvg)}</span>
                <span className="text-muted-foreground">({driver.ratingCount} ratings)</span>
              </>
            ) : (
              <span>New driver</span>
            )}
            <span aria-hidden="true">·</span>
            <span>{pluralize(driver.ridesCompleted, 'ride')}</span>
          </p>
          {(driver.department || driver.year) && (
            <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-muted-foreground">
              <GraduationCap className="size-3.5" aria-hidden="true" />
              {[driver.department, driver.year ? `Year ${driver.year}` : null].filter(Boolean).join(' · ')}
            </p>
          )}
          {driver.bio && <p className="mt-3 text-sm leading-relaxed text-ink-700">{driver.bio}</p>}
        </div>
      </div>
      <p className="mt-4 rounded-lg bg-muted/60 px-3 py-2 text-[13px] text-ink-700">
        <span className="font-semibold">Vehicle:</span> {ride.vehicleLabel}
        <span className="text-muted-foreground"> — check it matches before you board.</span>
      </p>
    </Card>
  );
}

export function PassengersCard({ passengers, passengerCount, seatsTotal, visible }: { passengers: PassengerView[]; passengerCount: number; seatsTotal: number; visible: boolean }) {
  return (
    <Card className="p-5">
      <h2 className="mb-4 flex items-center justify-between font-display text-base font-bold">
        Passengers
        <span className="text-sm font-medium text-muted-foreground">
          {passengerCount} of {seatsTotal} seats
        </span>
      </h2>
      {!visible ? (
        <p className="text-sm text-muted-foreground">Who’s riding is shared with the driver and confirmed passengers once you join. {passengerCount === 0 ? 'No one has booked yet — be the first.' : `${pluralize(passengerCount, 'person', 'people')} booked so far.`}</p>
      ) : passengers.length === 0 ? (
        <p className="text-sm text-muted-foreground">No passengers have been confirmed yet.</p>
      ) : (
        <ul className="divide-y">
          {passengers.map((passenger) => (
            <li key={passenger.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
              <UserAvatar name={passenger.profile.fullName} src={passenger.profile.avatarUrl} size="md" />
              <div className="min-w-0 flex-1">
                <Link to={`/u/${passenger.profile.id}`} className="truncate text-sm font-semibold hover:underline">
                  {passenger.profile.fullName}
                </Link>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Footprints className="size-3" aria-hidden="true" /> Boards at {passenger.pickup.name}
                  {passenger.seats > 1 && ` · ${passenger.seats} seats`}
                </p>
              </div>
              <PassengerStatusBadge status={passenger.status} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

const MUSIC = { quiet: { icon: VolumeX, label: 'No music — quiet ride' }, soft: { icon: Volume2, label: 'Soft music' }, lively: { icon: Music, label: 'Lively music' } } as const;

export function RideRules({ ride }: { ride: RideListing }) {
  const music = MUSIC[ride.preferences.music];
  const rules = [
    { icon: ride.preferences.smoking === 'allowed' ? Cigarette : CigaretteOff, label: ride.preferences.smoking === 'allowed' ? 'Smoking allowed' : 'No smoking' },
    { icon: music.icon, label: music.label },
    { icon: Users, label: ride.preferences.genderPolicy === 'women_only' ? 'Women passengers only' : 'Open to all verified members' },
    { icon: BadgeCheck, label: ride.autoAccept ? 'Instant booking — seats confirm immediately' : 'Driver approves each request' },
    { icon: Handshake, label: 'Free to ride — nothing to pay' },
  ];
  return (
    <Card className="p-5">
      <h2 className="mb-4 font-display text-base font-bold">Ride rules</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {rules.map(({ icon: Icon, label }) => (
          <li key={label} className="flex items-start gap-3 text-sm text-ink-700">
            <span className="mt-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-brand-800">
              <Icon className="size-4" aria-hidden="true" />
            </span>
            {label}
          </li>
        ))}
      </ul>
      {ride.notes && (
        <p className="mt-4 rounded-xl border-l-2 border-brand-300 bg-brand-50/50 px-3.5 py-2.5 text-sm leading-relaxed text-ink-700">
          <span className="font-semibold">Note from the driver:</span> {ride.notes}
        </p>
      )}
    </Card>
  );
}

export function RideSafetyInfo({ onReport }: { onReport: () => void }) {
  return (
    <Card className="border-brand-200 bg-brand-50/40 p-5">
      <h2 className="mb-3 flex items-center gap-2 font-display text-base font-bold">
        <ShieldCheck className="size-5 text-brand-700" aria-hidden="true" /> Safety on this ride
      </h2>
      <ul className="space-y-2 text-sm leading-relaxed text-ink-700">
        <li>Everyone on SmartRide is a verified {campusConfig.collegeShortName} member. Check the vehicle and the driver’s name before you board.</li>
        <li>Share your ride status with someone you trust once the ride starts, and set an emergency contact in Settings.</li>
        <li>
          In an emergency call <strong>112</strong>. SmartRide never contacts emergency services for you.
        </li>
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link to="/safety">
            <Siren /> Safety guidelines
          </Link>
        </Button>
        <Button variant="ghost" size="sm" onClick={onReport}>
          <Flag /> Report this ride
        </Button>
      </div>
    </Card>
  );
}
