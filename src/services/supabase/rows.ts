import { deriveRide } from '@/lib/rides';
import type {
  AccountStatus,
  AppNotification,
  CampusVerification,
  EmergencyContact,
  Gender,
  LiveLocation,
  LocationSource,
  Message,
  MusicPolicy,
  NotificationData,
  NotificationType,
  PassengerStatus,
  PickupKind,
  Profile,
  PublicProfile,
  Rating,
  Recurrence,
  Report,
  ReportCategory,
  ReportStatus,
  RequestStatus,
  Review,
  Ride,
  RideListing,
  RidePassenger,
  RideRequest,
  RideStatus,
  RideStop,
  RideSummary,
  Role,
  SavedPlace,
  SmokingPolicy,
  UserPreferences,
  VehicleType,
  RejectionCode,
  VerificationMethod,
  VerificationStatus,
} from '@/types/domain';

/**
 * Row shapes as PostgREST returns them (snake_case) and the mappers into domain types. This file is
 * the only place that knows the table layout; everything above it speaks the domain model.
 */

type Numeric = number | string;
const n = (value: Numeric | null | undefined): number => (value === null || value === undefined ? 0 : Number(value));

export interface ProfileRow {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: Role;
  department: string | null;
  year: number | null;
  avatar_url: string | null;
  bio: string | null;
  gender: Gender;
  verification_status: VerificationStatus;
  account_status: AccountStatus;
  rating_avg: Numeric;
  rating_count: number;
  is_demo: boolean;
  created_at: string;
}

export interface PreferencesRow {
  user_id: string;
  preferred_travel_time: UserPreferences['preferredTravelTime'];
  preferred_ride_type: UserPreferences['preferredRideType'];
  gender_preference: UserPreferences['genderPreference'];
  gender_preference_enabled: boolean;
  smoking: UserPreferences['smoking'];
  music: UserPreferences['music'];
  show_department: boolean;
}

/** Row of the `public_profiles` view — what other members may see. */
export interface PublicProfileRow {
  id: string;
  full_name: string;
  role: Role;
  department: string | null;
  year: number | null;
  avatar_url: string | null;
  bio: string | null;
  verification_status: VerificationStatus;
  rating_avg: Numeric;
  rating_count: number;
  member_since: string;
  is_demo: boolean;
  rides_offered: number;
  rides_joined: number;
  rides_completed: number;
  preferred_travel_time: UserPreferences['preferredTravelTime'] | null;
  preferred_ride_type: UserPreferences['preferredRideType'] | null;
  smoking: UserPreferences['smoking'] | null;
  music: UserPreferences['music'] | null;
}

export interface StopRow {
  id: string;
  ride_id: string;
  position: number;
  kind: RideStop['kind'];
  name: string;
  lat: number;
  lng: number;
  eta_offset_min: number;
}

export interface RideRow {
  id: string;
  driver_id: string;
  origin_name: string;
  destination_name: string;
  departs_at: string;
  duration_min: number;
  distance_km: Numeric;
  seats_total: number;
  seats_taken: number;
  vehicle_type: VehicleType;
  vehicle_label: string;
  smoking: SmokingPolicy;
  music: MusicPolicy;
  gender_policy: 'anyone' | 'women_only';
  auto_accept: boolean;
  recurrence: Recurrence | null;
  series_id: string | null;
  notes: string | null;
  status: RideStatus;
  cancel_reason: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
  ride_stops?: StopRow[];
}

export interface RequestRow {
  id: string;
  ride_id: string;
  passenger_id: string;
  seats: number;
  pickup_name: string;
  pickup_lat: number;
  pickup_lng: number;
  pickup_kind: PickupKind;
  dropoff_name: string;
  dropoff_lat: number;
  dropoff_lng: number;
  walk_distance_m: number;
  detour_min: number;
  message: string | null;
  match_score: number | null;
  status: RequestStatus;
  responded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PassengerRow {
  id: string;
  ride_id: string;
  passenger_id: string;
  request_id: string | null;
  seats: number;
  pickup_name: string;
  pickup_lat: number;
  pickup_lng: number;
  dropoff_name: string;
  dropoff_lat: number;
  dropoff_lng: number;
  status: PassengerStatus;
  joined_at: string;
}

export interface MessageRow {
  id: string;
  ride_id: string;
  thread_user_id: string;
  sender_id: string;
  body: string;
  read_by: string[] | null;
  is_auto_reply: boolean;
  created_at: string;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  data: NotificationData | null;
  read_at: string | null;
  created_at: string;
}

export interface RatingRow {
  id: string;
  ride_id: string;
  rater_id: string;
  ratee_id: string;
  stars: number;
  punctuality: number | null;
  communication: number | null;
  driving: number | null;
  respect: number | null;
  review: string | null;
  created_at: string;
}

export interface ReviewRow {
  id: string;
  ratee_id: string;
  stars: number;
  review: string | null;
  created_at: string;
  rater_name: string;
  rater_avatar_url: string | null;
}

export interface ReportRow {
  id: string;
  reporter_id: string;
  target_user_id: string | null;
  ride_id: string | null;
  category: ReportCategory;
  details: string;
  status: ReportStatus;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface VerificationRow {
  id: string;
  user_id: string;
  method: VerificationMethod;
  status: VerificationStatus;
  email_domain: string;
  is_campus_email: boolean;
  review_requested: boolean;
  student_id_ref: string | null;
  note: string | null;
  rejection_reason: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  application_ref: string | null;
  submitted_at: string | null;
  review_started_at: string | null;
  applicant_name: string | null;
  applicant_dob: string | null;
  document_path: string | null;
  ocr_used: boolean;
  rejection_code: RejectionCode | null;
  tags: string[];
}

export interface LiveRow {
  ride_id: string;
  lat: number;
  lng: number;
  heading: number;
  progress_m: number;
  remaining_m: number;
  eta_min: number;
  source: LocationSource;
  updated_at: string;
}

export interface EmergencyContactRow {
  id: string;
  user_id: string;
  name: string;
  phone: string;
  relationship: string;
  is_primary: boolean;
  created_at: string;
}

export interface SavedPlaceRow {
  id: string;
  user_id: string;
  label: string;
  name: string;
  lat: number;
  lng: number;
  created_at: string;
}

/* ----------------------------------------------------------------- mappers */

export function toPreferences(row: PreferencesRow): UserPreferences {
  return {
    preferredTravelTime: row.preferred_travel_time,
    preferredRideType: row.preferred_ride_type,
    genderPreference: row.gender_preference,
    genderPreferenceEnabled: row.gender_preference_enabled,
    smoking: row.smoking,
    music: row.music,
    showDepartment: row.show_department,
  };
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  preferredTravelTime: 'morning',
  preferredRideType: 'any',
  genderPreference: 'any',
  genderPreferenceEnabled: false,
  smoking: 'no_smoking',
  music: 'any',
  showDepartment: true,
};

export function toPublicProfile(row: PublicProfileRow): PublicProfile {
  return {
    id: row.id,
    fullName: row.full_name,
    role: row.role,
    department: row.department,
    year: row.year,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    verificationStatus: row.verification_status,
    ratingAvg: n(row.rating_avg),
    ratingCount: row.rating_count,
    memberSince: row.member_since,
    isDemo: row.is_demo,
    ridesOffered: row.rides_offered,
    ridesJoined: row.rides_joined,
    ridesCompleted: row.rides_completed,
    preferences: {
      preferredTravelTime: row.preferred_travel_time ?? DEFAULT_PREFERENCES.preferredTravelTime,
      preferredRideType: row.preferred_ride_type ?? DEFAULT_PREFERENCES.preferredRideType,
      smoking: row.smoking ?? DEFAULT_PREFERENCES.smoking,
      music: row.music ?? DEFAULT_PREFERENCES.music,
    },
  };
}

/** Stand-in when a member can no longer be shown (account suspended or removed) but old rides still reference them. */
export function formerMember(id: string): PublicProfile {
  return {
    id,
    fullName: 'Former member',
    role: 'student',
    department: null,
    year: null,
    avatarUrl: null,
    bio: null,
    verificationStatus: 'pending',
    ratingAvg: 0,
    ratingCount: 0,
    memberSince: new Date(0).toISOString(),
    isDemo: false,
    ridesOffered: 0,
    ridesJoined: 0,
    ridesCompleted: 0,
    preferences: {
      preferredTravelTime: DEFAULT_PREFERENCES.preferredTravelTime,
      preferredRideType: DEFAULT_PREFERENCES.preferredRideType,
      smoking: DEFAULT_PREFERENCES.smoking,
      music: DEFAULT_PREFERENCES.music,
    },
  };
}

export function toProfile(
  row: ProfileRow,
  preferences: PreferencesRow | undefined,
  stats: Pick<PublicProfileRow, 'rides_offered' | 'rides_joined' | 'rides_completed'> | undefined,
): Profile {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    department: row.department,
    year: row.year,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    gender: row.gender,
    verificationStatus: row.verification_status,
    accountStatus: row.account_status,
    ratingAvg: n(row.rating_avg),
    ratingCount: row.rating_count,
    memberSince: row.created_at,
    isDemo: row.is_demo,
    preferences: preferences ? toPreferences(preferences) : { ...DEFAULT_PREFERENCES },
    ridesOffered: stats?.rides_offered ?? 0,
    ridesJoined: stats?.rides_joined ?? 0,
    ridesCompleted: stats?.rides_completed ?? 0,
  };
}

export function toStop(row: StopRow): RideStop {
  return {
    id: row.id,
    name: row.name,
    lat: row.lat,
    lng: row.lng,
    kind: row.kind,
    position: row.position,
    etaOffsetMin: row.eta_offset_min,
  };
}

const NO_RECURRENCE: Recurrence = { kind: 'none', days: [], weeks: 1 };

export function toRide(row: RideRow): Ride {
  return deriveRide({
    id: row.id,
    driverId: row.driver_id,
    stops: (row.ride_stops ?? []).map(toStop),
    departAt: row.departs_at,
    durationMin: row.duration_min,
    distanceKm: n(row.distance_km),
    seatsTotal: row.seats_total,
    seatsTaken: row.seats_taken,
    vehicleType: row.vehicle_type,
    vehicleLabel: row.vehicle_label,
    preferences: { smoking: row.smoking, music: row.music, genderPolicy: row.gender_policy },
    autoAccept: row.auto_accept,
    recurrence: row.recurrence ?? NO_RECURRENCE,
    seriesId: row.series_id,
    notes: row.notes,
    status: row.status,
    cancelReason: row.cancel_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isDemo: row.is_demo,
  });
}

export function toListing(row: RideRow, driver: PublicProfile): RideListing {
  return { ...toRide(row), driver };
}

export function toSummary(row: RideRow): RideSummary {
  return {
    id: row.id,
    driverId: row.driver_id,
    originName: row.origin_name,
    destinationName: row.destination_name,
    departAt: row.departs_at,
    status: row.status,
  };
}

export function toRequest(row: RequestRow): RideRequest {
  return {
    id: row.id,
    rideId: row.ride_id,
    passengerId: row.passenger_id,
    seats: row.seats,
    pickup: { name: row.pickup_name, lat: row.pickup_lat, lng: row.pickup_lng },
    pickupKind: row.pickup_kind,
    dropoff: { name: row.dropoff_name, lat: row.dropoff_lat, lng: row.dropoff_lng },
    walkDistanceM: row.walk_distance_m,
    detourMin: row.detour_min,
    message: row.message,
    matchScore: row.match_score,
    status: row.status,
    respondedAt: row.responded_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toPassenger(row: PassengerRow): RidePassenger {
  return {
    id: row.id,
    rideId: row.ride_id,
    passengerId: row.passenger_id,
    requestId: row.request_id,
    seats: row.seats,
    pickup: { name: row.pickup_name, lat: row.pickup_lat, lng: row.pickup_lng },
    dropoff: { name: row.dropoff_name, lat: row.dropoff_lat, lng: row.dropoff_lng },
    status: row.status,
    joinedAt: row.joined_at,
  };
}

export function toMessage(row: MessageRow): Message {
  return {
    id: row.id,
    rideId: row.ride_id,
    threadUserId: row.thread_user_id,
    senderId: row.sender_id,
    body: row.body,
    createdAt: row.created_at,
    readBy: row.read_by ?? [],
    ...(row.is_auto_reply ? { isAutoReply: true } : {}),
  };
}

export function toNotification(row: NotificationRow): AppNotification {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    body: row.body,
    data: row.data ?? {},
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

export function toRating(row: RatingRow): Rating {
  return {
    id: row.id,
    rideId: row.ride_id,
    raterId: row.rater_id,
    rateeId: row.ratee_id,
    stars: row.stars,
    punctuality: row.punctuality,
    communication: row.communication,
    driving: row.driving,
    respect: row.respect,
    review: row.review,
    createdAt: row.created_at,
  };
}

export function toReview(row: ReviewRow): Review {
  return {
    id: row.id,
    stars: row.stars,
    review: row.review,
    createdAt: row.created_at,
    raterName: row.rater_name,
    raterAvatarUrl: row.rater_avatar_url,
  };
}

export function toReport(row: ReportRow): Report {
  return {
    id: row.id,
    reporterId: row.reporter_id,
    targetUserId: row.target_user_id,
    rideId: row.ride_id,
    category: row.category,
    details: row.details,
    status: row.status,
    resolutionNote: row.resolution_note,
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toVerification(row: VerificationRow): CampusVerification {
  return {
    id: row.id,
    userId: row.user_id,
    method: row.method,
    status: row.status,
    emailDomain: row.email_domain,
    isCampusEmail: row.is_campus_email,
    reviewRequested: row.review_requested,
    studentIdRef: row.student_id_ref,
    note: row.note,
    rejectionReason: row.rejection_reason,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    applicationRef: row.application_ref,
    submittedAt: row.submitted_at,
    reviewStartedAt: row.review_started_at,
    applicantName: row.applicant_name,
    applicantDob: row.applicant_dob,
    // The path itself is private; members and the interface only need to know a document exists.
    hasDocument: row.document_path !== null,
    ocrUsed: row.ocr_used,
    rejectionCode: row.rejection_code,
    tags: row.tags ?? [],
  };
}

export function toLive(row: LiveRow): LiveLocation {
  return {
    rideId: row.ride_id,
    lat: row.lat,
    lng: row.lng,
    heading: row.heading,
    progressM: row.progress_m,
    remainingM: row.remaining_m,
    etaMin: row.eta_min,
    source: row.source,
    updatedAt: row.updated_at,
  };
}

export function toEmergencyContact(row: EmergencyContactRow): EmergencyContact {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    phone: row.phone,
    relationship: row.relationship,
    isPrimary: row.is_primary,
    createdAt: row.created_at,
  };
}

export function toSavedPlace(row: SavedPlaceRow): SavedPlace {
  return {
    id: row.id,
    userId: row.user_id,
    label: row.label,
    place: { name: row.name, lat: row.lat, lng: row.lng },
    createdAt: row.created_at,
  };
}
