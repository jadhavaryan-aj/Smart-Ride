import { z } from 'zod';
import { rideRules } from '@/config/rules';
import type { PlaceRef, Recurrence, VehicleType } from '@/types/domain';
import { haversineMeters } from './geo';
import { addDays, addMinutes, parseLocalDateTime, startOfLocalDay } from './time';

/* ------------------------------------------------------------ primitives */

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const PHONE_PATTERN = /^(?:\+91[\s-]?)?[6-9]\d{9}$/;
const NAME_PATTERN = /^[\p{L}][\p{L}\s.'-]*$/u;

export const phoneSchema = z.string().trim().regex(PHONE_PATTERN, 'Enter a valid 10-digit Indian mobile number');

export const placeSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, 'Choose a place').max(120, 'Place name is too long'),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

const requiredPlace = (message: string) =>
  placeSchema.nullable().refine((value): value is PlaceRef => value !== null, message);

export const recurrenceSchema = z.object({
  kind: z.enum(['none', 'weekdays', 'selected', 'weekly']),
  days: z.array(z.number().int().min(0).max(6)).max(7),
  weeks: z.number().int().min(1, 'Choose 1–4 weeks').max(4, 'Choose 1–4 weeks'),
});

/* ---------------------------------------------------------------- auth */

export const signUpSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Enter your full name')
    .max(60, 'Name is too long')
    .regex(NAME_PATTERN, "Use letters, spaces, . ' and - only"),
  email: z.string().trim().toLowerCase().email('Enter a valid email address').max(254),
  password: z
    .string()
    .min(8, 'Use at least 8 characters')
    .max(72, 'Use at most 72 characters')
    .regex(/[A-Za-z]/, 'Include at least one letter')
    .regex(/\d/, 'Include at least one number'),
  role: z.enum(['student', 'faculty', 'staff']),
  phone: phoneSchema,
});
export type SignUpValues = z.infer<typeof signUpSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const manualVerificationSchema = z.object({
  studentIdRef: z
    .string()
    .trim()
    .min(4, 'Enter your roll number or employee ID')
    .max(30, 'That ID looks too long')
    .regex(/^[A-Za-z0-9/_-]+$/, 'Use letters, numbers, / _ - only'),
  note: z.string().trim().max(300, 'Keep the note under 300 characters').optional(),
});
export type ManualVerificationValues = z.infer<typeof manualVerificationSchema>;

/** A real calendar date (no 31 February), not in the future and not absurdly old. */
export function isPlausibleBirthDate(value: string, today: Date = new Date()): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return false;
  return year >= 1920 && date.getTime() <= today.getTime();
}

/** Error wording for the application form, so the interface can show it in the member's language. */
export interface ApplicantMessages {
  nameShort: string;
  nameLong: string;
  nameChars: string;
  idShort: string;
  idLong: string;
  idChars: string;
  dob: string;
  note: string;
}

const ENGLISH_APPLICANT_MESSAGES: ApplicantMessages = {
  nameShort: 'Enter your full name as it appears on your ID',
  nameLong: 'Name is too long',
  nameChars: "Use letters, spaces, . ' and - only",
  idShort: 'Enter your roll number or employee ID',
  idLong: 'That ID looks too long',
  idChars: 'Use letters, numbers, / _ - only',
  dob: 'Enter a real date as YYYY-MM-DD, or leave it empty',
  note: 'Keep the note under 300 characters',
};

/** The ID-review application's details: what the member types (or confirms after text recognition). */
export function createApplicantDetailsSchema(m: ApplicantMessages = ENGLISH_APPLICANT_MESSAGES) {
  return z.object({
    fullName: z.string().trim().min(2, m.nameShort).max(80, m.nameLong).regex(NAME_PATTERN, m.nameChars),
    studentIdRef: z.string().trim().min(4, m.idShort).max(30, m.idLong).regex(/^[A-Za-z0-9/_-]+$/, m.idChars),
    /** YYYY-MM-DD, or empty when the member prefers not to say. */
    dateOfBirth: z
      .string()
      .trim()
      .refine((value) => value === '' || isPlausibleBirthDate(value), m.dob),
    note: z.string().trim().max(300, m.note).optional(),
  });
}
export const applicantDetailsSchema = createApplicantDetailsSchema();
export type ApplicantDetailsValues = z.infer<typeof applicantDetailsSchema>;

/* ------------------------------------------------------------- profile */

export const profileSchema = z.object({
  fullName: signUpSchema.shape.fullName,
  phone: phoneSchema,
  department: z.string().trim().max(80).nullable(),
  year: z.number().int().min(1).max(5).nullable(),
  bio: z.string().trim().max(280, 'Keep your bio under 280 characters').nullable(),
  gender: z.enum(['female', 'male', 'non_binary', 'undisclosed']),
});
export type ProfileValues = z.infer<typeof profileSchema>;

export const preferencesSchema = z.object({
  preferredTravelTime: z.enum(['early_morning', 'morning', 'afternoon', 'evening', 'flexible']),
  preferredRideType: z.enum(['car', 'bike', 'any']),
  genderPreference: z.enum(['any', 'women_only']),
  genderPreferenceEnabled: z.boolean(),
  smoking: z.enum(['no_smoking', 'no_preference']),
  music: z.enum(['quiet', 'soft', 'any']),
  showDepartment: z.boolean(),
});
export type PreferencesValues = z.infer<typeof preferencesSchema>;

export const emergencyContactSchema = z.object({
  name: z.string().trim().min(2, 'Enter a name').max(60),
  phone: phoneSchema,
  relationship: z.string().trim().min(2, 'e.g. Parent, Sibling, Friend').max(30),
});
export type EmergencyContactValues = z.infer<typeof emergencyContactSchema>;

export const savedPlaceSchema = z.object({
  label: z.string().trim().min(1, 'Name this place').max(30),
  place: placeSchema,
});

/* --------------------------------------------------------- ride search */

export const rideSearchSchema = z
  .object({
    from: requiredPlace('Choose a pickup point'),
    to: requiredPlace('Choose a destination'),
    date: z.string().regex(DATE_PATTERN, 'Pick a date'),
    time: z.string().regex(TIME_PATTERN, 'Pick a time'),
    timeMode: z.enum(['depart', 'arrive']),
    passengers: z.number().int().min(1, 'At least 1 passenger').max(4, 'Up to 4 passengers'),
    departureWindowMin: z.number().int().min(5).max(240),
    minSeats: z.number().int().min(1).max(6),
    minRating: z.number().min(0).max(5),
    preferences: z.object({
      smoking: z.enum(['any', 'not_allowed']),
      music: z.enum(['any', 'quiet', 'soft']),
      vehicle: z.enum(['any', 'car', 'bike']),
      womenOnly: z.boolean(),
    }),
  })
  .superRefine((value, ctx) => {
    if (value.from && value.to && haversineMeters(value.from, value.to) < 300) {
      ctx.addIssue({ code: 'custom', path: ['to'], message: 'Pickup and destination are too close together' });
    }
    if (DATE_PATTERN.test(value.date)) {
      const today = startOfLocalDay(new Date());
      const requested = startOfLocalDay(parseLocalDateTime(value.date, '00:00'));
      if (requested < today) ctx.addIssue({ code: 'custom', path: ['date'], message: 'Pick today or a future date' });
      if (requested > addDays(today, rideRules.maxAdvanceDays)) {
        ctx.addIssue({ code: 'custom', path: ['date'], message: `Pick a date within ${rideRules.maxAdvanceDays} days` });
      }
    }
  });
export type RideSearchValues = z.infer<typeof rideSearchSchema>;

/* ----------------------------------------------------------- offer ride */

export interface OfferRideContext {
  now: Date;
  /** Estimated road distance of the route. */
  distanceKm: number;
}

export function buildOfferRideSchemas(context: OfferRideContext) {
  const { now } = context;

  const route = z
    .object({
      origin: requiredPlace('Choose where the ride starts'),
      destination: requiredPlace('Choose where the ride ends'),
      stops: z.array(placeSchema).max(rideRules.maxStops, `Add up to ${rideRules.maxStops} pickup stops`),
    })
    .superRefine((value, ctx) => {
      if (value.origin && value.destination) {
        if (haversineMeters(value.origin, value.destination) < rideRules.minRouteMeters) {
          ctx.addIssue({
            code: 'custom',
            path: ['destination'],
            message: 'Start and end are too close together for a shared ride',
          });
        }
        value.stops.forEach((stop, index) => {
          const nearEnds = [value.origin, value.destination].some((end) => end && haversineMeters(end, stop) < 150);
          const duplicate = value.stops.some((other, j) => j < index && haversineMeters(other, stop) < 150);
          if (nearEnds || duplicate) {
            ctx.addIssue({ code: 'custom', path: ['stops', index], message: 'This stop duplicates another point on the route' });
          }
        });
      }
    });

  const schedule = z
    .object({
      date: z.string().regex(DATE_PATTERN, 'Pick a date'),
      time: z.string().regex(TIME_PATTERN, 'Pick a departure time'),
      recurrence: recurrenceSchema,
    })
    .superRefine((value, ctx) => {
      if (DATE_PATTERN.test(value.date) && TIME_PATTERN.test(value.time)) {
        const departure = parseLocalDateTime(value.date, value.time);
        if (departure < addMinutes(now, rideRules.minLeadMinutes)) {
          ctx.addIssue({
            code: 'custom',
            path: ['time'],
            message: `Departure must be at least ${rideRules.minLeadMinutes} minutes from now`,
          });
        }
        if (departure > addDays(now, rideRules.maxAdvanceDays)) {
          ctx.addIssue({ code: 'custom', path: ['date'], message: `Rides can be posted up to ${rideRules.maxAdvanceDays} days ahead` });
        }
      }
      if (value.recurrence.kind === 'selected' && value.recurrence.days.length === 0) {
        ctx.addIssue({ code: 'custom', path: ['recurrence'], message: 'Select at least one weekday' });
      }
    });

  const seats = z
    .object({
      vehicleType: z.enum(['car', 'bike']),
      vehicleLabel: z.string().trim().min(2, 'Describe your vehicle, e.g. “White Swift”').max(60),
      seatsTotal: z.number().int('Whole seats only').min(1, 'Offer at least 1 seat').max(rideRules.maxSeatsCar),
    })
    .superRefine((value, ctx) => {
      if (value.vehicleType === 'bike' && value.seatsTotal > rideRules.maxSeatsBike) {
        ctx.addIssue({ code: 'custom', path: ['seatsTotal'], message: 'A bike has room for 1 passenger' });
      }
    });

  const preferences = z.object({
    smoking: z.enum(['not_allowed', 'allowed']),
    music: z.enum(['quiet', 'soft', 'lively']),
    genderPolicy: z.enum(['anyone', 'women_only']),
    autoAccept: z.boolean(),
    notes: z.string().trim().max(rideRules.notesMaxLength, `Keep notes under ${rideRules.notesMaxLength} characters`),
  });

  return { route, schedule, seats, preferences };
}

export interface RideDraft {
  origin: PlaceRef | null;
  destination: PlaceRef | null;
  stops: PlaceRef[];
  date: string;
  time: string;
  recurrence: Recurrence;
  vehicleType: VehicleType;
  vehicleLabel: string;
  seatsTotal: number;
  autoAccept: boolean;
  smoking: 'not_allowed' | 'allowed';
  music: 'quiet' | 'soft' | 'lively';
  genderPolicy: 'anyone' | 'women_only';
  notes: string;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export type ValidationResult = { ok: true } | { ok: false; issues: ValidationIssue[] };

/** Validate every step of a ride draft at once — used before publishing and by the backend. */
export function validateRideDraft(draft: RideDraft, context: OfferRideContext): ValidationResult {
  const schemas = buildOfferRideSchemas(context);
  const issues: ValidationIssue[] = [];
  for (const schema of Object.values(schemas)) {
    const parsed = schema.safeParse(draft);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push({ path: issue.path.join('.'), message: issue.message });
      }
    }
  }
  if (context.distanceKm > 0 && (context.distanceKm < 0.5 || context.distanceKm > 120)) {
    issues.push({ path: 'destination', message: 'Route length must be between 0.5 and 120 km' });
  }
  return issues.length === 0 ? { ok: true } : { ok: false, issues };
}

/** Flatten a Zod error into { 'path.to.field': 'first message' }. */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = issue.path.join('.') || '_';
    if (!(path in fields)) fields[path] = issue.message;
  }
  return fields;
}

export function issuesToFieldErrors(issues: readonly ValidationIssue[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of issues) if (!(issue.path in fields)) fields[issue.path] = issue.message;
  return fields;
}

/* ------------------------------------------------------ ratings & reports */

const starSchema = z.number().int().min(1).max(5);

export const ratingSchema = z.object({
  stars: starSchema,
  punctuality: starSchema.nullable().optional(),
  communication: starSchema.nullable().optional(),
  driving: starSchema.nullable().optional(),
  respect: starSchema.nullable().optional(),
  review: z.string().trim().max(rideRules.reviewMaxLength, `Keep reviews under ${rideRules.reviewMaxLength} characters`).nullable().optional(),
});
export type RatingValues = z.infer<typeof ratingSchema>;

export const reportSchema = z.object({
  category: z.enum(['safety', 'harassment', 'reckless_driving', 'no_show', 'fake_profile', 'other']),
  details: z.string().trim().min(10, 'Please add a few details (10+ characters)').max(1000, 'Keep details under 1000 characters'),
});
export type ReportValues = z.infer<typeof reportSchema>;

export const messageSchema = z.object({
  body: z.string().trim().min(1, 'Write a message').max(rideRules.messageMaxLength),
});


