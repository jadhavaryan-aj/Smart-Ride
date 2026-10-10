import { env } from './env';
import type { PlaceRef } from '@/types/domain';

/**
 * Everything campus-specific lives here so SmartRide can be re-targeted to another
 * institution by editing one object (or the VITE_* overrides) — no coordinates,
 * names or domains are hardcoded anywhere else in the codebase.
 */

export interface DefaultRoute {
  id: string;
  originId: string;
  /** Intermediate pickup points, in driving order. */
  viaIds: string[];
  destinationId: string;
  typicalDepartures: string[];
  blurb: string;
}

export const campusConfig = {
  collegeName: 'VNR Vignana Jyothi Institute of Engineering & Technology',
  collegeShortName: 'VNRVJIET',
  city: 'Hyderabad',
  area: 'Pragathi Nagar / Bachupally',
  /** Approximate campus location. Override with VITE_COLLEGE_LAT / VITE_COLLEGE_LNG. */
  collegeLocation: {
    id: 'campus',
    name: 'VNRVJIET',
    lat: env.collegeLat ?? 17.5397,
    lng: env.collegeLng ?? 78.3866,
  } satisfies PlaceRef,
  allowedEmailDomains: env.campusEmailDomains ?? ['vnrvjiet.in', 'vnrvjiet.ac.in'],
  departments: [
    'Computer Science & Engineering',
    'CSE (AI & Machine Learning)',
    'CSE (Data Science)',
    'CSE (Cyber Security)',
    'Information Technology',
    'Electronics & Communication',
    'Electrical & Electronics',
    'Mechanical Engineering',
    'Civil Engineering',
    'Automobile Engineering',
    'Computer Science & Business Systems',
    'Humanities & Sciences',
    'Administration',
  ],
  /** Curated corridors shown as suggestions. Members can publish any other route. */
  defaultRoutes: [
    {
      id: 'nallagandla',
      originId: 'nallagandla',
      viaIds: ['lingampally', 'chandanagar', 'miyapur'],
      destinationId: 'campus',
      typicalDepartures: ['07:35', '08:10'],
      blurb: 'Serilingampally corridor via the Lingampally railway station',
    },
    {
      id: 'lingampally',
      originId: 'lingampally',
      viaIds: ['chandanagar', 'miyapur'],
      destinationId: 'campus',
      typicalDepartures: ['07:50', '08:20'],
      blurb: 'Lingampally to campus along the Miyapur–Bachupally road',
    },
    {
      id: 'miyapur',
      originId: 'miyapur',
      viaIds: ['bachupally'],
      destinationId: 'campus',
      typicalDepartures: ['08:00', '08:30'],
      blurb: 'Quick hop from Miyapur Metro to campus',
    },
    {
      id: 'chandanagar',
      originId: 'chandanagar',
      viaIds: ['miyapur', 'bachupally'],
      destinationId: 'campus',
      typicalDepartures: ['07:55', '08:25'],
      blurb: 'Chandanagar via Miyapur Metro',
    },
    {
      id: 'kondapur',
      originId: 'kondapur',
      viaIds: ['hafeezpet', 'miyapur', 'bachupally'],
      destinationId: 'campus',
      typicalDepartures: ['07:30', '08:00'],
      blurb: 'Kondapur and Hafeezpet to campus',
    },
    {
      id: 'kukatpally',
      originId: 'kukatpally',
      viaIds: ['kphb', 'nizampet'],
      destinationId: 'campus',
      typicalDepartures: ['08:05', '08:35'],
      blurb: 'Kukatpally and KPHB via Nizampet',
    },
    {
      id: 'gachibowli',
      originId: 'gachibowli',
      viaIds: ['kondapur', 'miyapur', 'bachupally'],
      destinationId: 'campus',
      typicalDepartures: ['07:15', '07:45'],
      blurb: 'Gachibowli and Kondapur via Miyapur',
    },
  ] satisfies DefaultRoute[],
  /** Optional campus helplines. Left empty on purpose — never ship made-up numbers. */
  campusSafetyContacts: [] as Array<{ label: string; phone: string }>,
  /** Shown in the footer; edit/remove once the pilot is officially sanctioned. */
  affiliationNote:
    'SmartRide is an independent pilot concept for the VNRVJIET community and is not an official college service.',
  features: {
    genderPreference: true,
    simulatedLiveLocation: true,
  },
};

export const NATIONAL_EMERGENCY_NUMBER = '112';
export const WOMEN_HELPLINE_NUMBER = '1091';

export function emailDomain(email: string): string {
  return email.split('@')[1]?.trim().toLowerCase() ?? '';
}

export function isCampusEmail(email: string): boolean {
  const domain = emailDomain(email);
  return domain !== '' && campusConfig.allowedEmailDomains.includes(domain);
}
