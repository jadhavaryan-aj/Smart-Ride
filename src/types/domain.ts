/**
 * Domain model shared by the UI, the matching engine and every backend adapter
 * (local demo backend, Supabase, or a future Spring Boot / FastAPI service).
 * Adapters map their storage shape to these types — the UI never sees raw rows.
 */

export type ID = string;
export type ISODateString = string;

export interface LatLng {
  lat: number;
  lng: number;
}

export interface PlaceRef extends LatLng {
  name: string;
  id?: string;
}

/* ------------------------------------------------------------------ enums */

export type Role = 'student' | 'faculty' | 'staff' | 'admin';
export type VerificationStatus = 'pending' | 'verified' | 'rejected';
export type VerificationMethod = 'campus_email' | 'manual_review' | 'demo';
/** Where an ID-review application is: what the member sees on the Track page and administrators filter by. */
export type ApplicationStage = 'submitted' | 'under_review' | 'action_required' | 'approved';
/** The standard reasons an administrator can give when an application needs attention. */
export type RejectionCode = 'document_unreadable' | 'expired_id' | 'name_mismatch' | 'ineligible_applicant' | 'other';
export type AccountStatus = 'active' | 'suspended';
export type Gender = 'female' | 'male' | 'non_binary' | 'undisclosed';
export type VehicleType = 'car' | 'bike';

export type RideStatus =
  | 'scheduled'
  | 'driver_arriving'
  | 'boarding'
  | 'started'
  | 'in_progress'
  | 'arriving'
  | 'completed'
  | 'cancelled';

/** Statuses in which a ride is "live" (between departure prep and arrival). */
export const ACTIVE_RIDE_STATUSES: readonly RideStatus[] = [
  'driver_arriving',
  'boarding',
  'started',
  'in_progress',
  'arriving',
];

/** Ordered lifecycle used by the live-ride stepper and transition checks. */
export const RIDE_LIFECYCLE: readonly RideStatus[] = [
  'scheduled',
  'driver_arriving',
  'boarding',
  'started',
  'in_progress',
  'arriving',
  'completed',
];

export type RequestStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired';
export type PassengerStatus = 'confirmed' | 'boarded' | 'dropped_off' | 'cancelled' | 'no_show';
export type PickupKind = 'stop' | 'recommended' | 'custom';

export type SmokingPolicy = 'not_allowed' | 'allowed';
export type MusicPolicy = 'quiet' | 'soft' | 'lively';
export type GenderPolicy = 'anyone' | 'women_only';

export type RecurrenceKind = 'none' | 'weekdays' | 'selected' | 'weekly';
export interface Recurrence {
  kind: RecurrenceKind;
  /** 0 = Sunday … 6 = Saturday. Only used when kind === 'selected'. */
  days: number[];
  /** How many weeks of occurrences to publish (1–4). */
  weeks: number;
}

export type NotificationType =
  | 'ride_request'
  | 'ride_accepted'
  | 'ride_rejected'
  | 'ride_cancelled'
  | 'new_message'
  | 'ride_starting_soon'
  | 'passenger_joined'
  | 'driver_approaching'
  | 'ride_completed'
  | 'verification_update'
  | 'report_update';

export type ReportCategory =
  | 'safety'
  | 'harassment'
  | 'reckless_driving'
  | 'no_show'
  | 'fake_profile'
  | 'other';
export type ReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

/* ---------------------------------------------------------------- profile */

export type TravelTimePreference = 'early_morning' | 'morning' | 'afternoon' | 'evening' | 'flexible';
export type RideTypePreference = VehicleType | 'any';
export type SmokingPreference = 'no_smoking' | 'no_preference';
export type MusicPreference = 'quiet' | 'soft' | 'any';

export interface UserPreferences {
  preferredTravelTime: TravelTimePreference;
  preferredRideType: RideTypePreference;
  /** Only honoured when `genderPreferenceEnabled` is true. */
  genderPreference: 'any' | 'women_only';
  genderPreferenceEnabled: boolean;
  smoking: SmokingPreference;
  music: MusicPreference;
  showDepartment: boolean;
}

export interface ProfileStats {
  /** Rides published by the user that were not cancelled. */
  ridesOffered: number;
  /** Rides joined as a passenger (confirmed or finished). */
  ridesJoined: number;
  /** Rides finished as driver or passenger. */
  ridesCompleted: number;
}

/** The signed-in user's own profile. Contains private fields. */
export interface Profile extends ProfileStats {
  id: ID;
  fullName: string;
  email: string;
  phone: string | null;
  role: Role;
  department: string | null;
  year: number | null;
  avatarUrl: string | null;
  bio: string | null;
  gender: Gender;
  verificationStatus: VerificationStatus;
  accountStatus: AccountStatus;
  ratingAvg: number;
  ratingCount: number;
  memberSince: ISODateString;
  isDemo: boolean;
  preferences: UserPreferences;
}

/** What other members may see. Never includes email, phone or gender. */
export interface PublicProfile extends ProfileStats {
  id: ID;
  fullName: string;
  role: Role;
  department: string | null;
  year: number | null;
  avatarUrl: string | null;
  bio: string | null;
  verificationStatus: VerificationStatus;
  ratingAvg: number;
  ratingCount: number;
  memberSince: ISODateString;
  isDemo: boolean;
  preferences: Pick<UserPreferences, 'preferredTravelTime' | 'preferredRideType' | 'smoking' | 'music'>;
}

export type ProfileUpdate = Partial<
  Pick<Profile, 'fullName' | 'phone' | 'department' | 'year' | 'avatarUrl' | 'bio' | 'gender'>
>;

export interface CampusVerification {
  id: ID;
  userId: ID;
  method: VerificationMethod;
  status: VerificationStatus;
  emailDomain: string;
  isCampusEmail: boolean;
  reviewRequested: boolean;
  studentIdRef: string | null;
  note: string | null;
  rejectionReason: string | null;
  reviewedAt: ISODateString | null;
  createdAt: ISODateString;
  updatedAt: ISODateString;
  /** Public Application ID (SR-XXXXXXXX), issued when an ID-review application is submitted. */
  applicationRef: string | null;
  submittedAt: ISODateString | null;
  reviewStartedAt: ISODateString | null;
  /** Name as written on the ID document. */
  applicantName: string | null;
  /** Date of birth as written on the ID document (YYYY-MM-DD). */
  applicantDob: string | null;
  hasDocument: boolean;
  /** True when some fields were pre-filled from the document by text recognition. */
  ocrUsed: boolean;
  rejectionCode: RejectionCode | null;
  tags: string[];
}

/** What a visitor sees when looking an application up with its ID and contact details. */
export interface ApplicationTracking {
  applicationRef: string;
  stage: ApplicationStage;
  submittedAt: ISODateString | null;
  updatedAt: ISODateString;
  reviewStartedAt: ISODateString | null;
  reviewedAt: ISODateString | null;
  rejectionCode: RejectionCode | null;
  rejectionReason: string | null;
  canReupload: boolean;
}

/* ------------------------------------------------------------------ rides */

export interface RideStop extends PlaceRef {
  id: ID;
  position: number;
  kind: 'origin' | 'stop' | 'destination';
  /** Minutes after departure at which the driver reaches this stop. */
  etaOffsetMin: number;
}

export interface RidePreferences {
  smoking: SmokingPolicy;
  music: MusicPolicy;
  genderPolicy: GenderPolicy;
}

export interface Ride {
  id: ID;
  driverId: ID;
  stops: RideStop[];
  origin: RideStop;
  destination: RideStop;
  departAt: ISODateString;
  arriveAt: ISODateString;
  durationMin: number;
  distanceKm: number;
  seatsTotal: number;
  seatsTaken: number;
  seatsAvailable: number;
  vehicleType: VehicleType;
  vehicleLabel: string;
  preferences: RidePreferences;
  autoAccept: boolean;
  recurrence: Recurrence;
  seriesId: ID | null;
  notes: string | null;
  status: RideStatus;
  cancelReason: string | null;
  createdAt: ISODateString;
  updatedAt: ISODateString;
  isDemo: boolean;
}

export interface RideListing extends Ride {
  driver: PublicProfile;
}

export interface RideSummary {
  id: ID;
  driverId: ID;
  originName: string;
  destinationName: string;
  departAt: ISODateString;
  status: RideStatus;
}

export interface RideRequest {
  id: ID;
  rideId: ID;
  passengerId: ID;
  seats: number;
  pickup: PlaceRef;
  pickupKind: PickupKind;
  dropoff: PlaceRef;
  walkDistanceM: number;
  detourMin: number;
  message: string | null;
  matchScore: number | null;
  status: RequestStatus;
  respondedAt: ISODateString | null;
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export interface RequestView extends RideRequest {
  passenger: PublicProfile;
  ride: RideSummary;
}

export interface RidePassenger {
  id: ID;
  rideId: ID;
  passengerId: ID;
  requestId: ID | null;
  seats: number;
  pickup: PlaceRef;
  dropoff: PlaceRef;
  status: PassengerStatus;
  joinedAt: ISODateString;
}

export interface PassengerView extends RidePassenger {
  profile: PublicProfile;
}

export interface RideDetail {
  ride: RideListing;
  isDriver: boolean;
  /** Visible to the driver and confirmed passengers only. */
  passengers: PassengerView[];
  passengerCount: number;
  myRequest: RideRequest | null;
  myPassenger: RidePassenger | null;
  /** Pending requests — driver only. */
  requests: RequestView[];
  canRate: boolean;
}

export type MyRideTab = 'upcoming' | 'active' | 'completed' | 'cancelled';

export interface MyRideItem {
  ride: RideListing;
  role: 'driver' | 'passenger';
  participants: PublicProfile[];
  pendingRequests: number;
  passengerStatus: PassengerStatus | null;
  requestStatus: RequestStatus | null;
  /** Number of people the viewer can still rate for this ride. */
  pendingRatings: number;
  ratingGiven: number | null;
}

/* ---------------------------------------------------------------- ratings */

export interface RatingInput {
  rideId: ID;
  rateeId: ID;
  stars: number;
  punctuality?: number | null;
  communication?: number | null;
  driving?: number | null;
  respect?: number | null;
  review?: string | null;
}

export interface Rating {
  id: ID;
  rideId: ID;
  raterId: ID;
  rateeId: ID;
  stars: number;
  punctuality: number | null;
  communication: number | null;
  driving: number | null;
  respect: number | null;
  review: string | null;
  createdAt: ISODateString;
}

export interface PendingRating {
  ride: RideSummary;
  ratee: PublicProfile;
  /** Role the ratee played on this ride. */
  rateeRole: 'driver' | 'passenger';
}

export interface Review {
  id: ID;
  stars: number;
  review: string | null;
  createdAt: ISODateString;
  raterName: string;
  raterAvatarUrl: string | null;
}

/* ------------------------------------------------------------------- chat */

export interface Message {
  id: ID;
  rideId: ID;
  /** The passenger side of the private driver↔passenger thread. */
  threadUserId: ID;
  senderId: ID;
  body: string;
  createdAt: ISODateString;
  readBy: ID[];
  /** Demo mode only: set on canned replies from simulated demo drivers. */
  isAutoReply?: boolean;
}

export interface Thread {
  rideId: ID;
  threadUserId: ID;
  ride: RideSummary;
  counterpart: PublicProfile;
  lastMessage: Message | null;
  unread: number;
  updatedAt: ISODateString;
}

/* ---------------------------------------------------------- notifications */

export interface NotificationData {
  rideId?: ID;
  requestId?: ID;
  threadUserId?: ID;
  userId?: ID;
  reportId?: ID;
  /** ID-review application the notification is about. */
  applicationRef?: string;
  reasonCode?: RejectionCode;
  /** True when the member can fix the problem by uploading a new document. */
  reupload?: boolean;
}

export interface AppNotification {
  id: ID;
  userId: ID;
  type: NotificationType;
  title: string;
  body: string;
  data: NotificationData;
  readAt: ISODateString | null;
  createdAt: ISODateString;
}

/* ----------------------------------------------------------------- safety */

export interface Report {
  id: ID;
  reporterId: ID;
  targetUserId: ID | null;
  rideId: ID | null;
  category: ReportCategory;
  details: string;
  status: ReportStatus;
  resolutionNote: string | null;
  resolvedBy: ID | null;
  resolvedAt: ISODateString | null;
  createdAt: ISODateString;
  updatedAt: ISODateString;
}

export interface ReportView extends Report {
  reporter: PublicProfile;
  target: PublicProfile | null;
  ride: RideSummary | null;
}

export interface EmergencyContact {
  id: ID;
  userId: ID;
  name: string;
  phone: string;
  relationship: string;
  isPrimary: boolean;
  createdAt: ISODateString;
}

export interface SavedPlace {
  id: ID;
  userId: ID;
  label: string;
  place: PlaceRef;
  createdAt: ISODateString;
}

/* ------------------------------------------------------------------- live */

export type LocationSource = 'simulated' | 'gps';

export interface LiveLocation {
  rideId: ID;
  lat: number;
  lng: number;
  heading: number;
  /** Metres travelled along the (approach + route) path. */
  progressM: number;
  remainingM: number;
  etaMin: number;
  source: LocationSource;
  updatedAt: ISODateString;
}

/* ----------------------------------------------------------------- admin */

export interface AdminUserRow {
  id: ID;
  fullName: string;
  email: string;
  phone: string | null;
  role: Role;
  department: string | null;
  year: number | null;
  verificationStatus: VerificationStatus;
  verificationMethod: VerificationMethod | null;
  reviewRequested: boolean;
  accountStatus: AccountStatus;
  ratingAvg: number;
  ratingCount: number;
  ridesCompleted: number;
  openReports: number;
  memberSince: ISODateString;
  isDemo: boolean;
}

export interface AdminRideRow {
  ride: RideListing;
  passengerCount: number;
  pendingRequests: number;
}

export interface AdminMetrics {
  verifiedUsers: number;
  totalUsers: number;
  activeRides: number;
  scheduledRides: number;
  completedRides: number;
  cancelledRides: number;
  averageRating: number;
  vehicleTripsAvoided: number;
  co2AvoidedKg: number;
  openReports: number;
  pendingVerifications: number;
}

export interface TimeSeriesPoint {
  label: string;
  value: number;
  secondary?: number;
}

export interface DensityCell {
  lat: number;
  lng: number;
  count: number;
}

/** One line of the administrators' application queue. */
export interface AdminApplicationRow {
  userId: ID;
  applicationRef: string;
  fullName: string;
  email: string;
  role: Role;
  emailDomain: string;
  studentIdRef: string | null;
  stage: ApplicationStage;
  submittedAt: ISODateString | null;
  reviewedAt: ISODateString | null;
  tags: string[];
  rejectionCode: RejectionCode | null;
  hasDocument: boolean;
  ocrUsed: boolean;
  accountStatus: AccountStatus;
}

export interface ApplicationStats {
  total: number;
  pending: number;
  underReview: number;
  approved: number;
  rejected: number;
  /** Percentage of decided applications that were approved; null until one has been decided. */
  approvalRate: number | null;
  /** Average hours from submission to approval; null until one has been approved. */
  avgProcessingHours: number | null;
  /** The last 30 days, oldest first. */
  trend: Array<{ date: string; submitted: number; approved: number }>;
}

export interface AuditEntryView {
  id: ID;
  action: string;
  actorId: ID | null;
  actorName: string;
  detail: string | null;
  ipAddress: string | null;
  createdAt: ISODateString;
}

export interface DocumentLink {
  url: string;
  /** Signed links stop working after 15 minutes. */
  expiresAt: ISODateString;
}

export interface AdminAnalytics {
  metrics: AdminMetrics;
  ridesOverTime: TimeSeriesPoint[];
  popularRoutes: TimeSeriesPoint[];
  peakDepartureTimes: TimeSeriesPoint[];
  userGrowth: TimeSeriesPoint[];
  completion: { completed: number; cancelled: number; rate: number };
  density: DensityCell[];
  generatedAt: ISODateString;
}

/* ---------------------------------------------------------------- impact */

export interface ImpactSummary {
  sharedRides: number;
  vehiclesAvoided: number;
  distanceSharedKm: number;
  co2AvoidedKg: number;
  /** Rides contributing to the numbers, newest first (for the weekly chart). */
  weekly: TimeSeriesPoint[];
}

/* ----------------------------------------------------------------- misc */

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface PopularRoute {
  id: string;
  originName: string;
  destinationName: string;
  via: string[];
  ridesCount: number;
  upcomingRides: number;
  distanceKm: number;
  typicalMinutes: number;
  nextDepartureAt: ISODateString | null;
  /** True for curated suggested routes, false for routes created by members. */
  isSeed: boolean;
}
