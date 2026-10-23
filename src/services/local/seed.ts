import { campusConfig } from '@/config/campus';
import { requireKnownPlace, toPlaceRef } from '@/config/places';
import { APPROACH_DISTANCE_M, buildLivePath, liveSnapshot } from '@/lib/liveRoute';
import { NO_RECURRENCE } from '@/lib/recurrence';
import { buildStopInputs, estimateTrip } from '@/lib/routing';
import { addMinutes } from '@/lib/time';
import { polylineLengthM } from '@/lib/geo';
import { createRng, type Rng } from '@/utils/random';
import { seededId } from '@/utils/ids';
import type { DemoPersona } from '@/types/api';
import type {
  AppNotification,
  Gender,
  GenderPolicy,
  Message,
  MusicPolicy,
  NotificationType,
  PassengerStatus,
  PlaceRef,
  Rating,
  Report,
  ReportCategory,
  ReportStatus,
  RidePassenger,
  RideRequest,
  RideStatus,
  Role,
  UserPreferences,
  VehicleType,
  VerificationStatus,
} from '@/types/domain';
import {
  DB_VERSION,
  type DbShape,
  type ProfileRecord,
  type RideRecord,
  type UserRecord,
  type VerificationRecord,
} from './db';

/** Domain used for demo accounts. `.invalid` is reserved (RFC 2606) and can never receive mail. */
export const DEMO_EMAIL_DOMAIN = 'demo.smartride.invalid';

interface SeedPerson {
  key: string;
  name: string;
  role: Role;
  department: string;
  year: number | null;
  gender: Gender;
  home: string;
  vehicle?: { type: VehicleType; label: string };
  verification?: VerificationStatus;
  manualReview?: boolean;
  suspended?: boolean;
  joinedDaysAgo: number;
  bio?: string;
}

const D = campusConfig.departments;

export const SEED_PEOPLE: SeedPerson[] = [
  { key: 'ananya', name: 'Ananya Reddy', role: 'student', department: D[1]!, year: 3, gender: 'female', home: 'nallagandla', joinedDaysAgo: 96, bio: 'Third-year, usually heading to campus before the 9:00 lab. Happy to share the ride!' },
  { key: 'aryan', name: 'Aryan Jadhav', role: 'student', department: D[0]!, year: 4, gender: 'male', home: 'nallagandla', vehicle: { type: 'car', label: 'White Hyundai i20' }, joinedDaysAgo: 110, bio: 'Daily Nallagandla → campus commuter. I leave on time and love good playlists.' },
  { key: 'kiran', name: 'Dr. Kiran Varma', role: 'faculty', department: D[7]!, year: null, gender: 'male', home: 'kukatpally', vehicle: { type: 'car', label: 'Silver Honda City' }, joinedDaysAgo: 88, bio: 'Faculty, Mechanical. Calm drives, no smoking, quiet mornings.' },
  { key: 'admin', name: 'SmartRide Admin', role: 'admin', department: D[12]!, year: null, gender: 'undisclosed', home: 'campus', joinedDaysAgo: 120 },
  { key: 'rohan', name: 'Rohan Kulkarni', role: 'student', department: D[4]!, year: 4, gender: 'male', home: 'lingampally', vehicle: { type: 'car', label: 'Grey Maruti Swift' }, joinedDaysAgo: 100 },
  { key: 'sneha', name: 'Sneha Patel', role: 'student', department: D[5]!, year: 3, gender: 'female', home: 'chandanagar', vehicle: { type: 'car', label: 'Red Tata Tiago' }, joinedDaysAgo: 82, bio: 'Women-only rides from Chandanagar. Safety first!' },
  { key: 'karthik', name: 'Karthik Naidu', role: 'student', department: D[6]!, year: 4, gender: 'male', home: 'miyapur', vehicle: { type: 'bike', label: 'Black TVS Apache RTR 160' }, joinedDaysAgo: 75 },
  { key: 'priya', name: 'Priya Menon', role: 'student', department: D[2]!, year: 2, gender: 'female', home: 'kondapur', vehicle: { type: 'car', label: 'Blue Hyundai Creta' }, joinedDaysAgo: 70 },
  { key: 'vikram', name: 'Vikram Rao', role: 'student', department: D[7]!, year: 4, gender: 'male', home: 'gachibowli', vehicle: { type: 'car', label: 'Black Mahindra XUV300' }, joinedDaysAgo: 92 },
  { key: 'divya', name: 'Divya Sharma', role: 'student', department: D[10]!, year: 3, gender: 'female', home: 'kukatpally', joinedDaysAgo: 64 },
  { key: 'arjun', name: 'Arjun Mehta', role: 'student', department: D[8]!, year: 2, gender: 'male', home: 'nallagandla', joinedDaysAgo: 60 },
  { key: 'ishita', name: 'Ishita Banerjee', role: 'student', department: D[3]!, year: 2, gender: 'female', home: 'chandanagar', joinedDaysAgo: 58 },
  { key: 'saiteja', name: 'Sai Teja', role: 'student', department: D[0]!, year: 3, gender: 'male', home: 'lingampally', vehicle: { type: 'bike', label: 'Blue Honda Shine' }, joinedDaysAgo: 55 },
  { key: 'harsha', name: 'Harsha Vardhan', role: 'student', department: D[9]!, year: 4, gender: 'male', home: 'kondapur', vehicle: { type: 'car', label: 'White Maruti Baleno' }, joinedDaysAgo: 52 },
  { key: 'neha', name: 'Neha Gupta', role: 'student', department: D[4]!, year: 3, gender: 'female', home: 'miyapur', joinedDaysAgo: 49 },
  { key: 'rahul', name: 'Rahul Verma', role: 'student', department: D[5]!, year: 1, gender: 'male', home: 'kphb', joinedDaysAgo: 40 },
  { key: 'pooja', name: 'Pooja Nair', role: 'student', department: D[6]!, year: 2, gender: 'female', home: 'hafeezpet', joinedDaysAgo: 38 },
  { key: 'aditya', name: 'Aditya Iyer', role: 'student', department: D[0]!, year: 4, gender: 'male', home: 'gachibowli', vehicle: { type: 'car', label: 'Grey Kia Seltos' }, joinedDaysAgo: 45 },
  { key: 'sahithi', name: 'Sahithi Reddy', role: 'student', department: D[1]!, year: 1, gender: 'female', home: 'tellapur', joinedDaysAgo: 33 },
  { key: 'manoj', name: 'Manoj Kumar', role: 'staff', department: D[12]!, year: null, gender: 'male', home: 'kukatpally', vehicle: { type: 'bike', label: 'Black Hero Splendor' }, joinedDaysAgo: 66 },
  { key: 'lakshmi', name: 'Lakshmi Prasanna', role: 'faculty', department: D[0]!, year: null, gender: 'female', home: 'nizampet', vehicle: { type: 'car', label: 'White Maruti Dzire' }, joinedDaysAgo: 72 },
  { key: 'tarun', name: 'Tarun Chowdary', role: 'student', department: D[7]!, year: 3, gender: 'male', home: 'chandanagar', joinedDaysAgo: 28 },
  { key: 'shruti', name: 'Shruti Desai', role: 'student', department: D[5]!, year: 4, gender: 'female', home: 'nallagandla', vehicle: { type: 'car', label: 'Silver Honda Amaze' }, joinedDaysAgo: 85 },
  { key: 'naveen', name: 'Naveen Babu', role: 'student', department: D[8]!, year: 1, gender: 'male', home: 'gachibowli', verification: 'pending', joinedDaysAgo: 1 },
  { key: 'fatima', name: 'Fatima Sheikh', role: 'student', department: D[4]!, year: 2, gender: 'female', home: 'miyapur', verification: 'pending', manualReview: true, joinedDaysAgo: 2 },
  { key: 'abhinav', name: 'Abhinav Singh', role: 'student', department: D[0]!, year: 2, gender: 'male', home: 'kondapur', verification: 'rejected', joinedDaysAgo: 12 },
  { key: 'kavya', name: 'Kavya Rao', role: 'student', department: D[10]!, year: 3, gender: 'female', home: 'kphb', joinedDaysAgo: 25 },
  { key: 'siddharth', name: 'Siddharth Joshi', role: 'student', department: D[7]!, year: 4, gender: 'male', home: 'miyapur', vehicle: { type: 'car', label: 'Orange Tata Punch' }, suspended: true, joinedDaysAgo: 62 },
  { key: 'mounika', name: 'Mounika Yadav', role: 'student', department: D[6]!, year: 3, gender: 'female', home: 'lingampally', joinedDaysAgo: 21 },
  { key: 'praneeth', name: 'Praneeth Goud', role: 'student', department: D[2]!, year: 2, gender: 'male', home: 'hafeezpet', vehicle: { type: 'bike', label: 'Red Bajaj Pulsar 150' }, joinedDaysAgo: 18 },
];

export const DEMO_PERSONA_DEFS = [
  { id: 'passenger', key: 'ananya', description: 'Student passenger — 18 completed rides, a ride in progress, tomorrow’s booking' },
  { id: 'driver', key: 'aryan', description: 'Student driver — 4.8★ with 42 rides, two passenger requests waiting' },
  { id: 'faculty', key: 'kiran', description: 'Faculty driver — Kukatpally corridor' },
  { id: 'admin', key: 'admin', description: 'Administrator — dashboard, users, rides, reports, analytics' },
  { id: 'newcomer', key: 'naveen', description: 'New member — campus verification pending (try the verification flow)' },
] as const;

export const userIdFor = (key: string) => seededId(`user:${key}`);

interface RouteSpec {
  originId: string;
  viaIds: string[];
  destinationId: string;
  departures: string[];
}

const CAMPUS = campusConfig.collegeLocation.id;

/** Which corridor each driver normally takes. */
const DRIVER_ROUTES: Record<string, RouteSpec> = {
  aryan: { originId: 'nallagandla', viaIds: ['lingampally', 'chandanagar', 'miyapur'], destinationId: CAMPUS, departures: ['07:35', '08:05'] },
  shruti: { originId: 'nallagandla', viaIds: ['lingampally', 'chandanagar', 'miyapur'], destinationId: CAMPUS, departures: ['07:50', '08:20'] },
  rohan: { originId: 'lingampally', viaIds: ['chandanagar', 'miyapur'], destinationId: CAMPUS, departures: ['07:50', '08:20'] },
  saiteja: { originId: 'lingampally', viaIds: ['chandanagar', 'miyapur', 'bachupally'], destinationId: CAMPUS, departures: ['08:00', '08:30'] },
  karthik: { originId: 'miyapur', viaIds: ['bachupally'], destinationId: CAMPUS, departures: ['08:00', '08:30'] },
  sneha: { originId: 'chandanagar', viaIds: ['miyapur', 'bachupally'], destinationId: CAMPUS, departures: ['07:55', '08:25'] },
  priya: { originId: 'kondapur', viaIds: ['hafeezpet', 'miyapur', 'bachupally'], destinationId: CAMPUS, departures: ['07:30', '08:00'] },
  harsha: { originId: 'kondapur', viaIds: ['hafeezpet', 'miyapur', 'bachupally'], destinationId: CAMPUS, departures: ['07:45', '08:15'] },
  praneeth: { originId: 'hafeezpet', viaIds: ['miyapur', 'bachupally'], destinationId: CAMPUS, departures: ['08:10', '08:40'] },
  kiran: { originId: 'kukatpally', viaIds: ['kphb', 'nizampet'], destinationId: CAMPUS, departures: ['08:05', '08:35'] },
  manoj: { originId: 'kukatpally', viaIds: ['kphb', 'nizampet'], destinationId: CAMPUS, departures: ['07:45', '08:15'] },
  lakshmi: { originId: 'nizampet', viaIds: [], destinationId: CAMPUS, departures: ['08:20', '08:50'] },
  vikram: { originId: 'gachibowli', viaIds: ['kondapur', 'miyapur', 'bachupally'], destinationId: CAMPUS, departures: ['07:15', '07:45'] },
  aditya: { originId: 'gachibowli', viaIds: ['kondapur', 'miyapur', 'bachupally'], destinationId: CAMPUS, departures: ['07:25', '07:55'] },
  siddharth: { originId: 'miyapur', viaIds: ['bachupally'], destinationId: CAMPUS, departures: ['08:10'] },
};

const REVIEWS_FIVE = [
  'Always on time and a very smooth drive.',
  'Friendly, safe and easy to coordinate with.',
  'Picked me up right at the stop. Great ride!',
  'Careful driver and good company. Would ride again.',
  'Very punctual — reached campus well before class.',
];
const REVIEWS_FOUR = ['Good ride overall, left a few minutes late.', 'Comfortable and safe. Slight delay at pickup.', 'Nice experience, easy chat.'];
const REVIEWS_THREE = ['Ride was fine but communication could be better.', 'Arrived late at the pickup point.'];
const PASSENGER_REVIEWS = ['Ready on time and respectful.', 'Easy to coordinate with.', 'Polite and punctual passenger.'];

function seededPreferences(rng: Rng, person: SeedPerson): UserPreferences {
  return {
    preferredTravelTime: rng.pick(['early_morning', 'morning', 'morning', 'flexible'] as const),
    preferredRideType: person.vehicle?.type ?? rng.pick(['car', 'any', 'any'] as const),
    genderPreference: 'any',
    genderPreferenceEnabled: person.gender === 'female' && rng.chance(0.3),
    smoking: 'no_smoking',
    music: rng.pick(['soft', 'any', 'quiet'] as const),
    showDepartment: true,
  };
}

export function buildSeed(now: Date = new Date()): DbShape {
  const rng = createRng(20_260_101);
  const at = (dayOffset: number, time: string): Date => {
    const [h, m] = time.split(':').map(Number);
    const date = new Date(now);
    date.setDate(date.getDate() + dayOffset);
    date.setHours(h ?? 0, m ?? 0, 0, 0);
    return date;
  };
  const daysAgo = (days: number, hours = 10): Date => new Date(now.getTime() - days * 86_400_000 + (hours - 12) * 3_600_000);

  /* ------------------------------------------------------------- people */
  const users: UserRecord[] = [];
  const profiles: ProfileRecord[] = [];
  const verifications: VerificationRecord[] = [];
  for (const person of SEED_PEOPLE) {
    const id = userIdFor(person.key);
    const joined = daysAgo(person.joinedDaysAgo).toISOString();
    const email = `${person.name.toLowerCase().replace(/^dr\.\s*/, '').replace(/[^a-z]+/g, '.')}@${DEMO_EMAIL_DOMAIN}`;
    const verification: VerificationStatus = person.verification ?? 'verified';
    users.push({ id, email, passwordHash: null, salt: null, createdAt: joined });
    profiles.push({
      id,
      fullName: person.name,
      email,
      phone: null,
      role: person.role,
      department: person.department,
      year: person.year,
      avatarUrl: null,
      bio: person.bio ?? null,
      gender: person.gender,
      verificationStatus: verification,
      accountStatus: person.suspended ? 'suspended' : 'active',
      ratingAvg: 0,
      ratingCount: 0,
      memberSince: joined,
      isDemo: true,
      preferences: seededPreferences(rng, person),
    });
    verifications.push({
      id: seededId(`verification:${person.key}`),
      userId: id,
      method: person.manualReview ? 'manual_review' : 'demo',
      status: verification,
      emailDomain: DEMO_EMAIL_DOMAIN,
      isCampusEmail: false,
      reviewRequested: Boolean(person.manualReview),
      studentIdRef: person.manualReview ? '22071A0599' : null,
      note: person.manualReview ? 'Using my personal email; can show my ID card at the main gate.' : null,
      rejectionReason: verification === 'rejected' ? 'We could not match the submitted ID to a current VNRVJIET student record.' : null,
      reviewedAt: verification === 'rejected' ? daysAgo(10).toISOString() : verification === 'verified' ? joined : null,
      createdAt: joined,
      updatedAt: joined,
      // The one seeded ID-review applicant has an Application ID and a (placeholder) document, so the admin queue has something to show.
      applicationRef: person.manualReview ? `SR-${person.key.toUpperCase().padEnd(8, '0').slice(0, 8)}` : null,
      submittedAt: person.manualReview ? joined : null,
      reviewStartedAt: null,
      applicantName: person.manualReview ? person.name : null,
      applicantDob: null,
      hasDocument: Boolean(person.manualReview),
      ocrUsed: false,
      rejectionCode: verification === 'rejected' ? 'other' : null,
      tags: [],
      code: null,
      codeExpiresAt: null,
    });
  }

  const person = (key: string) => SEED_PEOPLE.find((p) => p.key === key)!;
  const id = userIdFor;

  /* -------------------------------------------------------------- rides */
  const rides: RideRecord[] = [];
  const requests: RideRequest[] = [];
  const passengers: RidePassenger[] = [];
  const messages: Message[] = [];
  const ratings: Rating[] = [];
  const notifications: AppNotification[] = [];

  interface RideSpec {
    key: string;
    driver: string;
    route: { originId: string; viaIds: string[]; destinationId: string };
    departAt: Date;
    status: RideStatus;
    seatsTotal?: number;
    genderPolicy?: GenderPolicy;
    music?: MusicPolicy;
    autoAccept?: boolean;
    notes?: string | null;
    cancelReason?: string | null;
  }

  const reverse = (route: { originId: string; viaIds: string[]; destinationId: string }) => ({
    originId: route.destinationId,
    viaIds: [...route.viaIds].reverse(),
    destinationId: route.originId,
  });

  const buildRide = (spec: RideSpec): RideRecord => {
    const driver = person(spec.driver);
    const vehicle = driver.vehicle ?? { type: 'car' as const, label: 'Car' };
    const origin = toPlaceRef(requireKnownPlace(spec.route.originId));
    const via = spec.route.viaIds.map((viaId) => toPlaceRef(requireKnownPlace(viaId)));
    const destination = toPlaceRef(requireKnownPlace(spec.route.destinationId));
    const trip = estimateTrip([origin, ...via, destination], vehicle.type, spec.departAt);
    const seatsTotal = vehicle.type === 'bike' ? 1 : (spec.seatsTotal ?? rng.pick([2, 3, 3, 4]));
    // One draw is deliberately spent here (it once jittered the price): the seeded sequence — and the showcase
    // numbers built on it, like the driver card's 4.8★ — must stay exactly as designed.
    rng.int(0, 1);
    const rideId = seededId(`ride:${spec.key}`);
    const createdAt = new Date(spec.departAt.getTime() - rng.int(2, 48) * 3_600_000);
    return {
      id: rideId,
      driverId: id(spec.driver),
      stops: buildStopInputs(origin, via, destination, trip.durationMin).map((stop) => ({
        id: seededId(`stop:${spec.key}:${stop.position}`),
        name: stop.name,
        lat: stop.lat,
        lng: stop.lng,
        kind: stop.kind,
        position: stop.position,
        etaOffsetMin: stop.etaOffsetMin,
      })),
      departAt: spec.departAt.toISOString(),
      durationMin: trip.durationMin,
      distanceKm: trip.distanceKm,
      seatsTotal,
      seatsTaken: 0,
      vehicleType: vehicle.type,
      vehicleLabel: vehicle.label,
      preferences: { smoking: 'not_allowed', music: spec.music ?? rng.pick(['quiet', 'soft', 'soft', 'lively'] as const), genderPolicy: spec.genderPolicy ?? 'anyone' },
      autoAccept: spec.autoAccept ?? false,
      recurrence: NO_RECURRENCE,
      seriesId: null,
      notes: spec.notes ?? null,
      status: spec.status,
      cancelReason: spec.cancelReason ?? null,
      createdAt: createdAt.toISOString(),
      updatedAt: createdAt.toISOString(),
      isDemo: true,
    };
  };

  const addPassenger = (
    ride: RideRecord,
    key: string,
    status: PassengerStatus,
    options: { requestStatus?: 'accepted'; seats?: number; pickupId?: string } = {},
  ): RidePassenger => {
    const seats = options.seats ?? 1;
    const home = requireKnownPlace(options.pickupId ?? person(key).home);
    // Board at the passenger's home stop when the ride passes it, otherwise at the ride's origin.
    const pickupStop = ride.stops.slice(0, -1).find((stop) => stop.name === home.name) ?? ride.stops[0]!;
    const effectivePickup: PlaceRef = { name: pickupStop.name, lat: pickupStop.lat, lng: pickupStop.lng };
    const dest = ride.stops[ride.stops.length - 1]!;
    const record: RidePassenger = {
      id: seededId(`passenger:${ride.id}:${key}`),
      rideId: ride.id,
      passengerId: id(key),
      requestId: null,
      seats,
      pickup: effectivePickup,
      dropoff: { name: dest.name, lat: dest.lat, lng: dest.lng },
      status,
      joinedAt: new Date(new Date(ride.createdAt).getTime() + rng.int(10, 600) * 60_000).toISOString(),
    };
    if (options.requestStatus === 'accepted') {
      const request: RideRequest = {
        id: seededId(`request:${ride.id}:${key}`),
        rideId: ride.id,
        passengerId: id(key),
        seats,
        pickup: effectivePickup,
        pickupKind: 'stop',
        dropoff: record.dropoff,
        walkDistanceM: 0,
        detourMin: 0,
        message: null,
        matchScore: rng.int(78, 97),
        status: 'accepted',
        respondedAt: record.joinedAt,
        createdAt: record.joinedAt,
        updatedAt: record.joinedAt,
      };
      requests.push(request);
      record.requestId = request.id;
    }
    passengers.push(record);
    if (status !== 'cancelled' && status !== 'no_show') ride.seatsTaken += seats;
    return record;
  };

  const addPending = (ride: RideRecord, key: string, message: string, pickupId?: string): RideRequest => {
    const home = requireKnownPlace(pickupId ?? person(key).home);
    const pickup: PlaceRef = { name: home.name, lat: home.lat, lng: home.lng };
    const dest = ride.stops[ride.stops.length - 1]!;
    const createdAt = new Date(now.getTime() - rng.int(20, 300) * 60_000).toISOString();
    const request: RideRequest = {
      id: seededId(`request:${ride.id}:${key}`),
      rideId: ride.id,
      passengerId: id(key),
      seats: 1,
      pickup,
      pickupKind: 'custom',
      dropoff: { name: dest.name, lat: dest.lat, lng: dest.lng },
      walkDistanceM: 0,
      detourMin: rng.int(1, 4),
      message,
      matchScore: rng.int(70, 93),
      status: 'pending',
      respondedAt: null,
      createdAt,
      updatedAt: createdAt,
    };
    requests.push(request);
    return request;
  };

  /* ----------------------------------------------------- historical rides */
  const generalDrivers = ['rohan', 'sneha', 'karthik', 'priya', 'vikram', 'saiteja', 'harsha', 'aditya', 'manoj', 'lakshmi', 'kiran', 'praneeth', 'siddharth'];
  const riderPool = SEED_PEOPLE.filter(
    (p) => !['ananya', 'aryan', 'admin', 'naveen', 'fatima', 'abhinav'].includes(p.key) && !p.suspended,
  ).map((p) => p.key);

  const finishRide = (ride: RideRecord, riders: string[]) => {
    for (const rider of riders) addPassenger(ride, rider, 'dropped_off', { requestStatus: 'accepted' });
  };

  const pickRiders = (driverKey: string, count: number, route: { originId: string; viaIds: string[] }): string[] => {
    const onRoute = riderPool.filter(
      (key) => key !== driverKey && [route.originId, ...route.viaIds].includes(person(key).home),
    );
    const others = riderPool.filter((key) => key !== driverKey && !onRoute.includes(key));
    return rng.shuffle([...onRoute, ...rng.shuffle(others).slice(0, 2)]).slice(0, count);
  };

  const weekdays: number[] = [];
  for (let back = 1; back <= 75; back += 1) {
    const day = at(-back, '12:00');
    if (day.getDay() !== 0 && day.getDay() !== 6) weekdays.push(back);
  }

  // Aryan: exactly 42 completed rides as a driver.
  const aryanDays = weekdays.slice(0, 42);
  aryanDays.forEach((back, index) => {
    const route = DRIVER_ROUTES.aryan!;
    const ride = buildRide({
      key: `hist:aryan:${back}`,
      driver: 'aryan',
      route,
      departAt: at(-back, route.departures[0]!),
      status: 'completed',
      seatsTotal: 3,
      music: 'soft',
    });
    rides.push(ride);
    const riders = index < 8 ? ['ananya', ...pickRiders('aryan', rng.int(0, 1), route)] : pickRiders('aryan', rng.int(1, 2), route);
    finishRide(ride, riders.filter((rider, i, all) => all.indexOf(rider) === i));
  });

  // Shruti: ten rides carrying Ananya, giving her 18 shared rides in total with Aryan's twelve… trimmed below.
  weekdays.slice(2, 12).forEach((back) => {
    const route = DRIVER_ROUTES.shruti!;
    const ride = buildRide({
      key: `hist:shruti:${back}`,
      driver: 'shruti',
      route,
      departAt: at(-back, route.departures[0]!),
      status: 'completed',
      seatsTotal: 3,
    });
    rides.push(ride);
    finishRide(ride, ['ananya', ...pickRiders('shruti', 1, route)].filter((r, i, all) => all.indexOf(r) === i));
  });

  // Everyone else: a few rides per weekday, morning to campus and evening back.
  for (const back of weekdays) {
    const count = rng.int(2, 4);
    for (let i = 0; i < count; i += 1) {
      const driverKey = rng.pick(generalDrivers);
      if (driverKey === 'siddharth' && back < 20) continue;
      const base = DRIVER_ROUTES[driverKey]!;
      const evening = rng.chance(0.35);
      const route = evening ? reverse(base) : base;
      const time = evening
        ? `${String(rng.int(16, 18)).padStart(2, '0')}:${rng.pick(['00', '15', '30', '45'])}`
        : base.departures[rng.int(0, base.departures.length - 1)]!;
      const cancelled = rng.chance(0.06);
      const ride = buildRide({
        key: `hist:${driverKey}:${back}:${i}`,
        driver: driverKey,
        route,
        departAt: at(-back, time),
        status: cancelled ? 'cancelled' : 'completed',
        cancelReason: cancelled ? rng.pick(['Change of plans', 'Class schedule changed', 'Vehicle unavailable']) : null,
        genderPolicy: driverKey === 'sneha' ? 'women_only' : 'anyone',
      });
      rides.push(ride);
      if (!cancelled) {
        let riders = pickRiders(driverKey, rng.int(1, Math.min(3, ride.seatsTotal)), base);
        if (driverKey === 'sneha') riders = riders.filter((key) => person(key).gender === 'female');
        if (riders.length === 0) riders = [rng.pick(riderPool.filter((key) => key !== driverKey && person(key).gender === 'female'))];
        finishRide(ride, riders);
      }
    }
  }

  /* ------------------------------------------------------ ratings (history) */
  const quality: Record<string, number> = { aryan: 0.82, shruti: 0.8, kiran: 0.9, sneha: 0.88, lakshmi: 0.85, siddharth: 0.35 };
  const sampleStars = (driverKey: string): number => {
    const q = quality[driverKey] ?? rng.pick([0.55, 0.65, 0.75, 0.8]);
    if (rng.chance(q)) return 5;
    return rng.chance(0.65) ? 4 : rng.chance(0.55) ? 3 : 2;
  };
  const spread = (stars: number): number => Math.max(1, Math.min(5, stars + rng.pick([-1, 0, 0, 0, 1])));
  const completed = rides.filter((r) => r.status === 'completed');
  for (const ride of completed) {
    const driverKey = SEED_PEOPLE.find((p) => id(p.key) === ride.driverId)!.key;
    for (const passenger of passengers.filter((p) => p.rideId === ride.id && p.status === 'dropped_off')) {
      const rateTime = new Date(new Date(ride.departAt).getTime() + (ride.durationMin + rng.int(5, 600)) * 60_000).toISOString();
      if (rng.chance(0.72)) {
        const stars = sampleStars(driverKey);
        ratings.push({
          id: seededId(`rating:${ride.id}:${passenger.passengerId}:driver`),
          rideId: ride.id,
          raterId: passenger.passengerId,
          rateeId: ride.driverId,
          stars,
          punctuality: spread(stars),
          communication: spread(stars),
          driving: spread(stars),
          respect: spread(stars),
          review: rng.chance(0.35) ? rng.pick(stars >= 5 ? REVIEWS_FIVE : stars === 4 ? REVIEWS_FOUR : REVIEWS_THREE) : null,
          createdAt: rateTime,
        });
      }
      if (rng.chance(0.5)) {
        const stars = rng.chance(0.85) ? 5 : 4;
        ratings.push({
          id: seededId(`rating:${ride.id}:${ride.driverId}:${passenger.passengerId}`),
          rideId: ride.id,
          raterId: ride.driverId,
          rateeId: passenger.passengerId,
          stars,
          punctuality: spread(stars),
          communication: spread(stars),
          driving: null,
          respect: spread(stars),
          review: rng.chance(0.25) ? rng.pick(PASSENGER_REVIEWS) : null,
          createdAt: rateTime,
        });
      }
    }
  }
  // Leave Ananya's most recent ride unrated so the "rate your driver" flow is demonstrable.
  const ananyaRides = passengers
    .filter((p) => p.passengerId === id('ananya') && p.status === 'dropped_off')
    .map((p) => ({ p, ride: rides.find((r) => r.id === p.rideId)! }))
    .sort((a, b) => b.ride.departAt.localeCompare(a.ride.departAt));
  const unrated = ananyaRides[0];
  if (unrated) {
    const index = ratings.findIndex((r) => r.rideId === unrated.ride.id && r.raterId === id('ananya'));
    if (index >= 0) ratings.splice(index, 1);
  }

  /* ----------------------------------------------------- upcoming rides */
  const sneha = (r: RideSpec) => ({ ...r, genderPolicy: 'women_only' as const });
  const upcoming: RideRecord[] = [];
  const pushUpcoming = (spec: RideSpec) => {
    const ride = buildRide(spec);
    rides.push(ride);
    upcoming.push(ride);
    return ride;
  };

  const minutesFromNow = (minutes: number) => addMinutes(now, minutes);

  const driversByRoute = Object.entries(DRIVER_ROUTES).filter(([key]) => key !== 'siddharth');
  for (const dayOffset of [1, 2]) {
    for (const [driverKey, route] of driversByRoute) {
      const slot = driverKey === 'aryan' ? 0 : rng.int(0, route.departures.length - 1);
      const spec: RideSpec = {
        key: `up:${driverKey}:${dayOffset}`,
        driver: driverKey,
        route,
        departAt: at(dayOffset, route.departures[slot]!),
        status: 'scheduled',
        seatsTotal: driverKey === 'aryan' ? 3 : undefined,
      };
      pushUpcoming(driverKey === 'sneha' ? sneha(spec) : spec);
    }
  }
  // Evening returns (today where still ahead, plus tomorrow).
  for (const [driverKey, base] of [
    ['aryan', DRIVER_ROUTES.aryan!],
    ['rohan', DRIVER_ROUTES.rohan!],
    ['priya', DRIVER_ROUTES.priya!],
    ['kiran', DRIVER_ROUTES.kiran!],
    ['vikram', DRIVER_ROUTES.vikram!],
  ] as const) {
    for (const dayOffset of [0, 1]) {
      const departAt = at(dayOffset, driverKey === 'aryan' ? '17:30' : rng.pick(['17:00', '17:15', '17:45', '18:00']));
      if (departAt.getTime() < now.getTime() + 30 * 60_000) continue;
      pushUpcoming({ key: `up-eve:${driverKey}:${dayOffset}`, driver: driverKey, route: reverse(base), departAt, status: 'scheduled', seatsTotal: driverKey === 'aryan' ? 3 : undefined });
    }
  }
  // This morning's commute rides that have not left yet, so an early visitor's first search (default: arrive
  // by 9:00 today) finds something. Slots are picked deterministically so the seeded random sequence is untouched.
  for (const [driverKey, route] of driversByRoute) {
    const departAt = route.departures.map((time) => at(0, time)).find((candidate) => candidate.getTime() >= now.getTime() + 15 * 60_000);
    if (!departAt) continue;
    const spec: RideSpec = { key: `up-am:${driverKey}`, driver: driverKey, route, departAt, status: 'scheduled' };
    pushUpcoming(driverKey === 'sneha' ? sneha(spec) : spec);
  }
  // A ride still ahead later today for anyone browsing right now.
  if (now.getHours() < 21) {
    pushUpcoming({ key: 'up-soon:harsha', driver: 'harsha', route: DRIVER_ROUTES.harsha!, departAt: minutesFromNow(75), status: 'scheduled', notes: 'Leaving from the Kondapur signal — text me if you are running late.' });
    pushUpcoming({ key: 'up-soon:lakshmi', driver: 'lakshmi', route: reverse(DRIVER_ROUTES.lakshmi!), departAt: minutesFromNow(140), status: 'scheduled', autoAccept: true, notes: 'Instant booking — I will wait 5 minutes at the main gate.' });
  }

  const find = (key: string) => upcoming.find((r) => r.id === seededId(`ride:${key}`))!;

  // Aryan's morning ride tomorrow: Ananya confirmed, two requests waiting.
  const aryanTomorrow = find('up:aryan:1');
  aryanTomorrow.notes = 'Leaving Nallagandla signal sharp at 7:35. Pickup points: Lingampally station, Chandanagar and Miyapur Metro.';
  addPassenger(aryanTomorrow, 'ananya', 'confirmed', { requestStatus: 'accepted' });
  addPending(aryanTomorrow, 'sahithi', 'Hi! Can you pick me up near Nallagandla? I have a 9 AM lab.', 'tellapur');
  addPending(aryanTomorrow, 'mounika', 'Lingampally station works for me — is there space for one?', 'lingampally');
  // Aryan's evening return.
  const aryanEvening = upcoming.find((r) => r.id === seededId('ride:up-eve:aryan:1') || r.id === seededId('ride:up-eve:aryan:0'));
  if (aryanEvening) addPassenger(aryanEvening, 'arjun', 'confirmed', { requestStatus: 'accepted' });

  // Ananya also has a pending request on Shruti's ride the day after tomorrow.
  const shrutiDayAfter = find('up:shruti:2');
  addPending(shrutiDayAfter, 'ananya', 'Could you pick me up at the Nallagandla signal?');

  // Other rides with a few confirmed passengers so seat counts vary.
  for (const [key, riders] of [
    ['up:rohan:1', ['mounika', 'saiteja']],
    ['up:priya:1', ['pooja']],
    ['up:vikram:1', ['kavya', 'rahul']],
    ['up:kiran:1', ['divya']],
    ['up:karthik:1', ['neha']],
    ['up:sneha:1', ['ishita']],
    ['up:shruti:1', ['sahithi']],
  ] as const) {
    const ride = find(key);
    for (const rider of riders) {
      const eligible = ride.preferences.genderPolicy === 'anyone' || person(rider).gender === 'female';
      if (eligible && ride.seatsTaken < ride.seatsTotal) addPassenger(ride, rider, 'confirmed', { requestStatus: 'accepted' });
    }
  }
  // One completely full ride, to show the "full" state.
  const fullRide = find('up:harsha:2');
  for (const rider of ['arjun', 'tarun', 'kavya']) {
    if (fullRide.seatsTaken < fullRide.seatsTotal) addPassenger(fullRide, rider, 'confirmed', { requestStatus: 'accepted' });
  }
  while (fullRide.seatsTaken < fullRide.seatsTotal) addPassenger(fullRide, rng.pick(riderPool.filter((k) => !passengers.some((p) => p.rideId === fullRide.id && p.passengerId === id(k)) && k !== 'harsha')), 'confirmed', { requestStatus: 'accepted' });

  /* ------------------------------------------------------- live ride now */
  const liveRide = buildRide({
    key: 'live:shruti',
    driver: 'shruti',
    route: DRIVER_ROUTES.shruti!,
    departAt: minutesFromNow(-14),
    status: 'in_progress',
    seatsTotal: 3,
    music: 'soft',
    notes: 'Demo ride in progress — simulated by SmartRide demo mode.',
  });
  rides.push(liveRide);
  addPassenger(liveRide, 'ananya', 'boarded', { requestStatus: 'accepted' });
  addPassenger(liveRide, 'sahithi', 'boarded', { requestStatus: 'accepted' });
  const livePath = buildLivePath(liveRide);
  const liveProgress = APPROACH_DISTANCE_M + polylineLengthM(livePath.slice(1)) * 0.42;
  const liveState = liveSnapshot(livePath, liveProgress, liveRide.vehicleType, now);

  /* -------------------------------------------------------------- chat */
  const thread = (rideId: string, passengerKey: string, driverKey: string, lines: Array<{ from: 'p' | 'd'; text: string; minutesAgo: number; read?: boolean }>) => {
    for (const [index, line] of lines.entries()) {
      const senderId = line.from === 'p' ? id(passengerKey) : id(driverKey);
      const recipientId = line.from === 'p' ? id(driverKey) : id(passengerKey);
      messages.push({
        id: seededId(`message:${rideId}:${passengerKey}:${index}`),
        rideId,
        threadUserId: id(passengerKey),
        senderId,
        body: line.text,
        createdAt: new Date(now.getTime() - line.minutesAgo * 60_000).toISOString(),
        readBy: line.read === false ? [senderId] : [senderId, recipientId],
      });
    }
  };
  thread(aryanTomorrow.id, 'ananya', 'aryan', [
    { from: 'p', text: 'Hi Aryan! I’ll be waiting at the Nallagandla signal tomorrow.', minutesAgo: 190 },
    { from: 'd', text: 'Perfect. Look out for a white i20 — I’ll be there at 7:35.', minutesAgo: 175 },
    { from: 'p', text: 'Where should I pick you up if it rains?', minutesAgo: 170 },
    { from: 'd', text: 'Running 5 minutes late tomorrow, will message you from the road.', minutesAgo: 12, read: false },
  ]);
  thread(aryanTomorrow.id, 'sahithi', 'aryan', [
    { from: 'p', text: 'Hi! Can you pick me up near Nallagandla? I have a 9 AM lab.', minutesAgo: 95, read: false },
  ]);
  thread(liveRide.id, 'ananya', 'shruti', [
    { from: 'd', text: 'I’m near the main gate of your colony — see you in two minutes.', minutesAgo: 22 },
    { from: 'p', text: 'Got it, I’m at the bus stop in a grey jacket.', minutesAgo: 21 },
  ]);

  /* ----------------------------------------------------- notifications */
  const notify = (userKey: string, type: NotificationType, title: string, body: string, minutesAgo: number, read: boolean, data: AppNotification['data'] = {}) => {
    const created = new Date(now.getTime() - minutesAgo * 60_000).toISOString();
    notifications.push({
      id: seededId(`notification:${userKey}:${type}:${minutesAgo}`),
      userId: id(userKey),
      type,
      title,
      body,
      data,
      readAt: read ? created : null,
      createdAt: created,
    });
  };
  notify('ananya', 'ride_accepted', 'Ride confirmed', 'Aryan accepted your request for tomorrow’s 7:35 AM ride.', 600, true, { rideId: aryanTomorrow.id });
  notify('ananya', 'new_message', 'New message from Aryan', 'Running 5 minutes late tomorrow, will message you from the road.', 12, false, { rideId: aryanTomorrow.id, threadUserId: id('ananya') });
  notify('ananya', 'driver_approaching', 'Your ride is on the way', 'Shruti is approaching your pickup point.', 24, true, { rideId: liveRide.id });
  notify('ananya', 'ride_starting_soon', 'Ride starting soon', 'Your ride with Aryan departs tomorrow at 7:35 AM.', 5, false, { rideId: aryanTomorrow.id });
  if (unrated) notify('ananya', 'ride_completed', 'How was your ride?', 'Rate your last ride to help the community.', 1500, false, { rideId: unrated.ride.id });
  notify('aryan', 'ride_request', 'New ride request', 'Sahithi Reddy wants to join your 7:35 AM ride.', 95, false, { rideId: aryanTomorrow.id });
  notify('aryan', 'ride_request', 'New ride request', 'Mounika Yadav wants to join your 7:35 AM ride.', 40, false, { rideId: aryanTomorrow.id });
  notify('aryan', 'new_message', 'New message from Sahithi', 'Hi! Can you pick me up near Nallagandla? I have a 9 AM lab.', 95, false, { rideId: aryanTomorrow.id, threadUserId: id('sahithi') });
  notify('aryan', 'passenger_joined', 'Passenger joined', 'Ananya Reddy is confirmed for tomorrow’s ride.', 620, true, { rideId: aryanTomorrow.id });
  notify('naveen', 'verification_update', 'Welcome to SmartRide', 'Verify your campus account to start finding and sharing rides.', 60, false);

  /* ------------------------------------------------------------ reports */
  const reports: Report[] = [];
  const reportOn = (
    key: string,
    reporter: string,
    target: string,
    category: ReportCategory,
    details: string,
    status: ReportStatus,
    daysBack: number,
    note?: string,
  ) => {
    const created = daysAgo(daysBack).toISOString();
    reports.push({
      id: seededId(`report:${key}`),
      reporterId: id(reporter),
      targetUserId: id(target),
      rideId: completed.find((r) => r.driverId === id(target))?.id ?? null,
      category,
      details,
      status,
      resolutionNote: note ?? null,
      resolvedBy: status === 'resolved' || status === 'dismissed' ? id('admin') : null,
      resolvedAt: status === 'resolved' || status === 'dismissed' ? daysAgo(Math.max(0, daysBack - 1)).toISOString() : null,
      createdAt: created,
      updatedAt: created,
    });
  };
  reportOn('siddharth', 'divya', 'siddharth', 'reckless_driving', 'Driver was speeding and overtaking aggressively on the Miyapur road. I felt unsafe and asked to be dropped early.', 'resolved', 10, 'Confirmed with a second rider. Account suspended pending a safety conversation with campus support.');
  reportOn('neha-noshow', 'neha', 'karthik', 'no_show', 'Driver did not turn up at Miyapur Metro and stopped replying to messages.', 'open', 1);
  reportOn('pooja-route', 'pooja', 'harsha', 'other', 'The driver took a different route than agreed and was slow to reply when I asked about it.', 'reviewing', 3);
  reportOn('fake-profile', 'kavya', 'abhinav', 'fake_profile', 'This profile uses a photo and name that do not match the person who showed up.', 'open', 2);
  reportOn('late', 'tarun', 'priya', 'no_show', 'Driver left the pickup point two minutes early without waiting.', 'dismissed', 14, 'Chat history shows the driver messaged a delay warning and waited; the passenger arrived after the agreed time.');
  reportOn('phone', 'arjun', 'vikram', 'reckless_driving', 'Driver was using a phone while driving through traffic near Kondapur.', 'open', 0);

  /* --------------------------------------------- aggregates & verification */
  const byRatee = new Map<string, number[]>();
  for (const rating of ratings) byRatee.set(rating.rateeId, [...(byRatee.get(rating.rateeId) ?? []), rating.stars]);
  for (const profile of profiles) {
    const stars = byRatee.get(profile.id) ?? [];
    profile.ratingCount = stars.length;
    profile.ratingAvg = stars.length ? Math.round((stars.reduce((a, b) => a + b, 0) / stars.length) * 100) / 100 : 0;
  }


  return {
    version: DB_VERSION,
    seededAt: now.toISOString(),
    users,
    profiles,
    verifications,
    rides,
    requests,
    passengers,
    messages,
    notifications,
    ratings,
    reports,
    emergencyContacts: [],
    savedPlaces: [
      { id: seededId('place:ananya:home'), userId: id('ananya'), label: 'Home', place: toPlaceRef(requireKnownPlace('nallagandla')), createdAt: daysAgo(90).toISOString() },
      { id: seededId('place:ananya:campus'), userId: id('ananya'), label: 'College', place: toPlaceRef(requireKnownPlace(CAMPUS)), createdAt: daysAgo(90).toISOString() },
      { id: seededId('place:aryan:home'), userId: id('aryan'), label: 'Home', place: toPlaceRef(requireKnownPlace('nallagandla')), createdAt: daysAgo(100).toISOString() },
    ],
    live: [
      {
        rideId: liveRide.id,
        lat: liveState.lat,
        lng: liveState.lng,
        heading: liveState.heading,
        progressM: liveState.progressM,
        remainingM: liveState.remainingM,
        etaMin: liveState.etaMin,
        source: 'simulated',
        updatedAt: now.toISOString(),
      },
    ],
    botTasks: [],
    audit: [],
  };
}

/**
 * Demo rides never "expire": scheduled rides whose departure has passed move forward by whole
 * days so the demo always has fresh, bookable rides. Member-created rides are untouched.
 */
export function rollForwardDemoRides(data: DbShape, now: Date): boolean {
  let changed = false;
  for (const ride of data.rides) {
    if (!ride.isDemo || ride.status !== 'scheduled') continue;
    const departure = new Date(ride.departAt).getTime();
    if (departure >= now.getTime() - 5 * 60_000) continue;
    const days = Math.ceil((now.getTime() - departure) / 86_400_000);
    ride.departAt = new Date(departure + days * 86_400_000).toISOString();
    changed = true;
  }
  return changed;
}

export function needsRollForward(data: DbShape, now: Date): boolean {
  return data.rides.some((ride) => ride.isDemo && ride.status === 'scheduled' && new Date(ride.departAt).getTime() < now.getTime() - 5 * 60_000);
}

export const DEMO_PERSONAS: DemoPersona[] = DEMO_PERSONA_DEFS.map((def) => {
  const person = SEED_PEOPLE.find((p) => p.key === def.key)!;
  return { id: def.id, userId: userIdFor(def.key), label: person.name, description: def.description, role: person.role };
});

/** Personas are driven by a human; every other demo member is simulated by the demo bots. */
export const PERSONA_USER_IDS: ReadonlySet<string> = new Set(DEMO_PERSONAS.map((persona) => persona.userId));
