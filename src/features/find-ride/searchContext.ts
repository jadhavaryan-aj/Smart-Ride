import { campusConfig } from '@/config/campus';
import { timeConfig } from '@/config/rules';
import { addDays, addMinutes, toLocalDateString, toLocalTimeString } from '@/lib/time';
import type { Profile } from '@/types/domain';
import type { RideSearchQuery } from '@/types/matching';

const KEY = 'smartride.lastSearch.v1';

/** Remember the most recent search so the ride page can explain how a ride fits it. */
export function saveSearch(query: RideSearchQuery): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(query));
  } catch {
    // session storage unavailable — the ride page simply shows the ride without match context
  }
}

export function loadSearch(): RideSearchQuery | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as RideSearchQuery) : null;
  } catch {
    return null;
  }
}

export function clearSearch(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

const TRAVEL_TIME_HOURS: Record<Profile['preferences']['preferredTravelTime'], number> = {
  early_morning: 7,
  morning: 8,
  afternoon: 13,
  evening: 17,
  flexible: 8,
};

/** A sensible first search: from the member's home towards campus, tomorrow, arriving by 9:00. */
export function defaultSearch(profile: Profile, home?: RideSearchQuery['from']): RideSearchQuery {
  const now = new Date();
  const preferred = TRAVEL_TIME_HOURS[profile.preferences.preferredTravelTime];
  // Morning commutes are about arriving at campus on time; later rides are about leaving.
  const arriving = preferred <= 10;
  const target = new Date(now);
  target.setHours(arriving ? 9 : preferred, 0, 0, 0);
  // Searching for "today" only makes sense while a typical ~45-minute trip plus the walk to a pickup still fits
  // before the target time; otherwise start from tomorrow rather than offering a search that cannot succeed.
  const day = target.getTime() < addMinutes(now, 75).getTime() ? addDays(target, 1) : target;

  return {
    from: home ?? { name: '', lat: 0, lng: 0 },
    to: { ...campusConfig.collegeLocation },
    date: toLocalDateString(day),
    time: toLocalTimeString(day),
    timeMode: arriving ? 'arrive' : 'depart',
    passengers: 1,
    departureWindowMin: timeConfig.defaultWindowMin,
    minSeats: 1,
    minRating: 0,
    preferences: {
      smoking: profile.preferences.smoking === 'no_smoking' ? 'not_allowed' : 'any',
      music: profile.preferences.music,
      vehicle: profile.preferences.preferredRideType,
      womenOnly: profile.preferences.genderPreferenceEnabled && profile.preferences.genderPreference === 'women_only',
    },
  };
}
