import type {
  AccountStatus,
  AppNotification,
  CampusVerification,
  EmergencyContact,
  Gender,
  ID,
  LiveLocation,
  Message,
  Rating,
  Report,
  RidePassenger,
  RideRequest,
  Role,
  SavedPlace,
  UserPreferences,
  VerificationStatus,
} from '@/types/domain';
import type { RideCore } from '@/lib/rides';

/**
 * The demo backend persists a single JSON document in browser storage. It mirrors the
 * relational schema in supabase/migrations (one array per table) so moving to a real
 * database is a mapping exercise, not a redesign.
 */

/** Bump when the stored shape changes — older documents are discarded and re-seeded. */
export const DB_VERSION = 8; // 8: ID-review applications (7: campus name restored, 6: renamed, 5: prices removed) — older stored demo data is re-seeded

export interface UserRecord {
  id: ID;
  email: string;
  /** SHA-256(salt + password). Demo only — never ship client-side credential storage. */
  passwordHash: string | null;
  salt: string | null;
  createdAt: string;
}

export interface ProfileRecord {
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
  memberSince: string;
  isDemo: boolean;
  preferences: UserPreferences;
}

export interface VerificationRecord extends CampusVerification {
  code: string | null;
  codeExpiresAt: string | null;
}

export type RideRecord = RideCore;

export interface BotTask {
  id: ID;
  dueAt: string;
  kind: 'accept_request' | 'auto_reply';
  requestId?: ID;
  rideId?: ID;
  threadUserId?: ID;
  /** For auto replies: the demo user who answers. */
  senderId?: ID;
  /** Body of the message being answered (used to pick a sensible reply). */
  prompt?: string;
}

export interface AuditEntry {
  id: ID;
  actorId: ID;
  action: string;
  targetId: ID | null;
  detail: string | null;
  createdAt: string;
}

export interface DbShape {
  version: number;
  seededAt: string;
  users: UserRecord[];
  profiles: ProfileRecord[];
  verifications: VerificationRecord[];
  rides: RideRecord[];
  requests: RideRequest[];
  passengers: RidePassenger[];
  messages: Message[];
  notifications: AppNotification[];
  ratings: Rating[];
  reports: Report[];
  emergencyContacts: EmergencyContact[];
  savedPlaces: SavedPlace[];
  live: LiveLocation[];
  botTasks: BotTask[];
  audit: AuditEntry[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class MemoryStorage implements StorageLike {
  private readonly store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
}

export function browserStorage(kind: 'local' | 'session'): StorageLike {
  try {
    const storage = kind === 'local' ? window.localStorage : window.sessionStorage;
    const probe = '__smartride_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return new MemoryStorage();
  }
}

export class LocalDatabase {
  private data: DbShape;
  private loadedRev: string | null = null;
  private readonly revKey: string;

  constructor(
    private readonly storage: StorageLike,
    private readonly key: string,
    private readonly seed: () => DbShape,
  ) {
    this.revKey = `${key}.rev`;
    this.data = this.load();
  }

  private load(): DbShape {
    try {
      const raw = this.storage.getItem(this.key);
      if (raw) {
        const parsed = JSON.parse(raw) as DbShape;
        if (parsed.version === DB_VERSION) {
          this.loadedRev = this.storage.getItem(this.revKey);
          return parsed;
        }
      }
    } catch {
      // Corrupt or unreadable document: fall through and re-seed.
    }
    const fresh = this.seed();
    this.persist(fresh);
    return fresh;
  }

  private persist(data: DbShape): void {
    const rev = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      this.storage.setItem(this.key, JSON.stringify(data));
      this.storage.setItem(this.revKey, rev);
      this.loadedRev = rev;
    } catch {
      // Quota exceeded or storage disabled: keep working from memory for this session.
      this.loadedRev = null;
    }
  }

  /** Pick up writes made by another tab before touching the data. */
  private sync(): void {
    const rev = this.storage.getItem(this.revKey);
    if (rev !== null && rev !== this.loadedRev) this.data = this.load();
  }

  read<T>(fn: (data: DbShape) => T): T {
    this.sync();
    return fn(this.data);
  }

  write<T>(fn: (data: DbShape) => T): T {
    this.sync();
    let result: T;
    try {
      result = fn(this.data);
    } catch (error) {
      // Roll back any partial in-memory changes by reloading the last persisted document.
      this.data = this.load();
      throw error;
    }
    this.persist(this.data);
    return result;
  }

  reset(): void {
    this.data = this.seed();
    this.persist(this.data);
  }
}
