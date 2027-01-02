// Brugere, atleter og overvågning, som API'et sender dem til appen. Uden zod, så frontenden kan importere typerne.
import type { PainThresholds } from './painRules';

/** ejer: alt. traener: læse og (via Claude) foreslå, men ikke logge eller godkende. */
export type Role = 'ejer' | 'traener';

export const ROLE_RANK: Record<Role, number> = { traener: 1, ejer: 2 };

export interface AthleteRef {
  slug: string;
  name: string;
  role: Role;
}

export interface Me {
  user: { id: number; name: string; isAdmin: boolean; onboarded: boolean };
  /** Atleter brugeren har adgang til; egen atlet (ejer) først. */
  athletes: AthleteRef[];
}

export interface Monitor {
  id: number;
  label: string;
  active: boolean;
  sort: number;
  /** Trafiklysets grænser for monitoren (shared/painRules.ts). Mangler i en profil cachet før migration 0014. */
  thresholds: PainThresholds;
}

export interface MobilityTest {
  id: number;
  name: string;
  unit: string;
  per_side: boolean;
  active: boolean;
  instructions: string | null;
}

export interface Profile {
  athlete: { slug: string; name: string; thresholdHr: number | null };
  role: Role;
  monitors: Monitor[];
  mobilityTests: MobilityTest[];
  /** Øvelserne atleten følger i Mål (exerciseId). Tom = ikke valgt. Mangler i en profil cachet før migration 0017. */
  followedExercises?: string[];
  /** COROS på atletens Claude-konto er atletens eget ur, så Claude må gemme målinger derfra. Mangler i en ældre kopi. */
  claudeCoros?: boolean;
  /** False: atleten bruger ikke COROS, og intet om COROS vises. Mangler i en ældre kopi (så vises det). */
  usesCoros?: boolean;
}

export interface AccessEntry {
  userId: number;
  name: string;
  role: Role;
  grantedAt: string;
}

export interface Sharing {
  access: AccessEntry[];
  /** Brugere der kan få trænerrollen (fx den der inviterede dig). */
  candidates: { userId: number; name: string }[];
}

export interface PasskeyInfo {
  id: number;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface UserInfo {
  id: number;
  name: string;
  isAdmin: boolean;
  athletes: { slug: string; role: Role }[];
  passkeys: number;
}

export interface InviteInfo {
  name: string;
  /** Gendannelse: passkey'en føjes til en eksisterende bruger. */
  existingUser: boolean;
}
