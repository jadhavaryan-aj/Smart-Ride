import type {
  AccountStatus,
  AdminAnalytics,
  AdminRideRow,
  AdminUserRow,
  AppNotification,
  CampusVerification,
  EmergencyContact,
  ID,
  ImpactSummary,
  LiveLocation,
  LocationSource,
  Message,
  MyRideItem,
  MyRideTab,
  Page,
  PendingRating,
  PickupKind,
  PlaceRef,
  PopularRoute,
  Profile,
  ProfileUpdate,
  PublicProfile,
  Rating,
  RatingInput,
  Recurrence,
  Report,
  ReportCategory,
  ReportStatus,
  ReportView,
  RequestView,
  Review,
  Ride,
  RideDetail,
  RidePreferences,
  RideRequest,
  RideStatus,
  Role,
  SavedPlace,
  Thread,
  UserPreferences,
  VehicleType,
  VerificationStatus,
} from './domain';
import type { RideSearchQuery, SearchResult } from './matching';

/**
 * Backend contract. The UI depends only on these interfaces, so the demo backend, the
 * Supabase adapter and a future Spring Boot / FastAPI client are interchangeable.
 */

export type Unsubscribe = () => void;

export interface AuthSession {
  userId: ID;
}

export interface SignUpInput {
  fullName: string;
  email: string;
  password: string;
  role: Exclude<Role, 'admin'>;
  phone: string;
}

export interface AuthService {
  getSession(): Promise<AuthSession | null>;
  signUp(input: SignUpInput): Promise<{ session: AuthSession | null; needsEmailConfirmation: boolean }>;
  signIn(email: string, password: string): Promise<AuthSession>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  onAuthStateChange(listener: (session: AuthSession | null) => void): Unsubscribe;
}

export interface ProfileService {
  getMe(): Promise<Profile>;
  getPublic(userId: ID): Promise<PublicProfile>;
  updateMe(patch: ProfileUpdate): Promise<Profile>;
  updatePreferences(patch: Partial<UserPreferences>): Promise<Profile>;
  uploadAvatar(file: Blob): Promise<string>;
  getImpact(): Promise<ImpactSummary>;
  listReviews(userId: ID, page: number, pageSize: number): Promise<Page<Review>>;
}

export interface VerificationService {
  getMine(): Promise<CampusVerification>;
  /** Sends (or re-sends) the campus-email confirmation. In demo mode the code is returned for display. */
  sendCode(): Promise<{ demoCode?: string }>;
  confirmCode(code: string): Promise<CampusVerification>;
  submitManualReview(input: { studentIdRef: string; note?: string }): Promise<CampusVerification>;
  /** Development shortcut — rejected by the backend unless demo mode is enabled. */
  demoVerify(): Promise<CampusVerification>;
}

export interface CreateRideInput {
  origin: PlaceRef;
  destination: PlaceRef;
  stops: PlaceRef[];
  /** Local date YYYY-MM-DD and time HH:mm of the first departure. */
  date: string;
  time: string;
  recurrence: Recurrence;
  vehicleType: VehicleType;
  vehicleLabel: string;
  seatsTotal: number;
  autoAccept: boolean;
  preferences: RidePreferences;
  notes: string;
  distanceKm: number;
  durationMin: number;
}

export interface RideService {
  search(query: RideSearchQuery): Promise<SearchResult>;
  getDetail(rideId: ID): Promise<RideDetail>;
  create(input: CreateRideInput): Promise<Ride[]>;
  cancel(rideId: ID, options?: { scope?: 'single' | 'series'; reason?: string }): Promise<void>;
  advance(rideId: ID, status: RideStatus): Promise<Ride>;
  listMine(params: { tab: MyRideTab; page: number; pageSize: number }): Promise<Page<MyRideItem>>;
  nextRide(): Promise<MyRideItem | null>;
  popularRoutes(): Promise<PopularRoute[]>;
}

export interface CreateRequestInput {
  rideId: ID;
  seats: number;
  pickup: PlaceRef;
  pickupKind: PickupKind;
  walkDistanceM: number;
  detourMin: number;
  message?: string;
  matchScore?: number;
}

export interface RequestService {
  create(input: CreateRequestInput): Promise<{ request: RideRequest; confirmed: boolean }>;
  respond(requestId: ID, decision: 'accept' | 'reject'): Promise<RideRequest>;
  cancel(requestId: ID): Promise<void>;
  /** A confirmed passenger leaves a ride. */
  leave(rideId: ID): Promise<void>;
  /** Pending requests on rides the user drives. */
  listIncoming(): Promise<RequestView[]>;
}

export interface ThreadDetail {
  thread: Thread;
  /** Oldest → newest within the returned page. */
  messages: Message[];
  hasMore: boolean;
}

export interface MessageService {
  listThreads(): Promise<Thread[]>;
  getThread(rideId: ID, threadUserId: ID, params?: { before?: string; limit?: number }): Promise<ThreadDetail>;
  send(rideId: ID, threadUserId: ID, body: string): Promise<Message>;
  markRead(rideId: ID, threadUserId: ID): Promise<void>;
  unreadCount(): Promise<number>;
}

export interface NotificationService {
  list(params: { page: number; pageSize: number; unreadOnly?: boolean }): Promise<Page<AppNotification>>;
  unreadCount(): Promise<number>;
  markRead(id: ID): Promise<void>;
  markAllRead(): Promise<void>;
}

export interface RatingService {
  submit(input: RatingInput): Promise<Rating>;
  pending(): Promise<PendingRating[]>;
}

export interface ReportService {
  create(input: { category: ReportCategory; details: string; rideId?: ID; targetUserId?: ID }): Promise<Report>;
}

export interface SafetyService {
  listEmergencyContacts(): Promise<EmergencyContact[]>;
  saveEmergencyContact(input: { id?: ID; name: string; phone: string; relationship: string }): Promise<EmergencyContact>;
  deleteEmergencyContact(id: ID): Promise<void>;
  listSavedPlaces(): Promise<SavedPlace[]>;
  saveSavedPlace(input: { id?: ID; label: string; place: PlaceRef }): Promise<SavedPlace>;
  deleteSavedPlace(id: ID): Promise<void>;
}

export interface LiveUpdate {
  lat: number;
  lng: number;
  heading: number;
  progressM: number;
  remainingM: number;
  etaMin: number;
  source: LocationSource;
}

export interface LiveService {
  getLocation(rideId: ID): Promise<LiveLocation | null>;
  publish(rideId: ID, update: LiveUpdate): Promise<void>;
}

export interface AdminUserQuery {
  page: number;
  pageSize: number;
  query?: string;
  role?: Role;
  verification?: VerificationStatus;
  account?: AccountStatus;
}

export interface AdminUserDetail {
  user: AdminUserRow;
  verification: CampusVerification | null;
  rides: Array<{ rideId: ID; role: 'driver' | 'passenger'; originName: string; destinationName: string; departAt: string; status: RideStatus }>;
  reports: ReportView[];
}

export interface AdminService {
  getAnalytics(): Promise<AdminAnalytics>;
  listUsers(query: AdminUserQuery): Promise<Page<AdminUserRow>>;
  getUserDetail(userId: ID): Promise<AdminUserDetail>;
  setVerification(userId: ID, status: VerificationStatus, reason?: string): Promise<void>;
  setAccountStatus(userId: ID, status: AccountStatus, reason?: string): Promise<void>;
  listRides(params: { page: number; pageSize: number; query?: string; status?: RideStatus }): Promise<Page<AdminRideRow>>;
  listReports(params: { page: number; pageSize: number; status?: ReportStatus | 'active' }): Promise<Page<ReportView>>;
  resolveReport(reportId: ID, input: { status: Exclude<ReportStatus, 'open'>; note?: string }): Promise<Report>;
}

export type RealtimeTopic =
  | { type: 'notifications'; userId: ID }
  | { type: 'inbox'; userId: ID }
  | { type: 'thread'; rideId: ID; threadUserId: ID }
  | { type: 'ride'; rideId: ID }
  | { type: 'live'; rideId: ID }
  | { type: 'rides' };

export interface RealtimeEvent {
  type: RealtimeTopic['type'];
  /** Present on `live` events so the map can move without a refetch. */
  location?: LiveLocation;
}

export interface RealtimeService {
  subscribe(topic: RealtimeTopic, handler: (event: RealtimeEvent) => void): Unsubscribe;
  /** Join a presence channel; `onChange` receives the ids currently online. */
  joinPresence(channel: string, userId: ID, onChange: (online: ID[]) => void): Unsubscribe;
}

export interface DemoPersona {
  id: string;
  userId: ID;
  label: string;
  description: string;
  role: Role;
}

/** Only present when running on the local demo backend. */
export interface DemoControls {
  personas: DemoPersona[];
  signInAs(personaId: string): Promise<AuthSession>;
  resetData(): Promise<void>;
  /** Create a fresh simulated live ride for the signed-in user to watch. */
  startLiveDemoRide(): Promise<ID>;
  /** Make a demo driver depart now for a ride the signed-in user is confirmed on. */
  startRideNow(rideId: ID): Promise<void>;
  /** Demo members have no real presence; this simulates it so the online indicator can be shown. */
  isSimulatedOnline(userId: ID): boolean;
  isNetworkFailureEnabled(): boolean;
  setNetworkFailure(enabled: boolean): void;
  isBotsEnabled(): boolean;
  setBotsEnabled(enabled: boolean): void;
}

export interface SmartRideApi {
  mode: 'demo' | 'supabase';
  auth: AuthService;
  profiles: ProfileService;
  verification: VerificationService;
  rides: RideService;
  requests: RequestService;
  messages: MessageService;
  notifications: NotificationService;
  ratings: RatingService;
  reports: ReportService;
  safety: SafetyService;
  live: LiveService;
  admin: AdminService;
  realtime: RealtimeService;
  demo?: DemoControls;
}
