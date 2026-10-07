import type { Gender, PlaceRef, RideListing } from './domain';

export type TimeMode = 'depart' | 'arrive';

export interface SearchPreferences {
  smoking: 'any' | 'not_allowed';
  music: 'any' | 'quiet' | 'soft';
  vehicle: 'any' | 'car' | 'bike';
  womenOnly: boolean;
}

export interface RideSearchQuery {
  from: PlaceRef;
  to: PlaceRef;
  /** Local date, YYYY-MM-DD. */
  date: string;
  /** Local time, HH:mm. */
  time: string;
  timeMode: TimeMode;
  passengers: number;
  /** ± minutes around the requested time. */
  departureWindowMin: number;
  /** Minimum number of free seats. */
  minSeats: number;
  minRating: number;
  preferences: SearchPreferences;
}

export interface MatchBreakdown {
  route: number;
  pickup: number;
  time: number;
  preferences: number;
}

export interface PickupSuggestion {
  point: PlaceRef;
  kind: 'stop' | 'landmark';
  walkingMeters: number;
  walkingMinutes: number;
  driverDetourMin: number;
  reason: string;
}

export interface PickupAnalysis {
  /** Distance from the passenger's chosen point to the driver's route. */
  offRouteMeters: number;
  onRoute: boolean;
  /** Detour (minutes) the driver takes to collect the passenger at their own location. */
  customDetourMin: number;
  suggestion: PickupSuggestion | null;
}

export interface RideMatch {
  ride: RideListing;
  /** Weighted 0–100 score. */
  score: number;
  breakdown: MatchBreakdown;
  pickupDistanceM: number;
  dropoffDistanceM: number;
  /** When the driver reaches the point nearest the passenger's pickup. */
  estimatedPickupAt: string;
  /** When the driver passes the point nearest the passenger's destination. */
  estimatedArrivalAt: string;
  /** Mode-dependent minutes: depart → ride leaves after request; arrive → arrives before deadline. */
  timeDeltaMin: number;
  headline: string;
  reasons: string[];
  pickup: PickupAnalysis;
}

export type ExclusionReason =
  | 'status'
  | 'date'
  | 'seats'
  | 'rating'
  | 'time'
  | 'direction'
  | 'pickup'
  | 'route'
  | 'gender'
  | 'preferences'
  | 'low_match';

export interface SearchDiagnostics {
  considered: number;
  excludedBy: Partial<Record<ExclusionReason, number>>;
  suggestions: string[];
}

export interface SearchResult {
  matches: RideMatch[];
  diagnostics: SearchDiagnostics;
}

export interface MatchContext {
  now: Date;
  passengerGender?: Gender;
  /** Known landmark points used for smart pickup recommendations. */
  pickupCandidates: PlaceRef[];
  campus?: PlaceRef;
}
