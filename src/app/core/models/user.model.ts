/** 'trainer' is the existing Admin role (uploads/assigns modules — displayed
 *  as "Admin"). 'coach' is the real Trainer role (displayed as "Trainer") —
 *  reviews assignment submissions and tracks student progress. Named
 *  differently internally to avoid colliding with the existing trainer/
 *  Trainer code that already represents the Admin feature area. */
export type Role = 'student' | 'trainer' | 'coach';

export type AgeGroup = 'beginner' | 'advanced';

export interface BaseUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: Role;
  avatarId: string;
  /** Optional profile photo uploaded at signup, stored as a data URL. Takes priority over avatarId when present. */
  avatarUrl?: string;
  /** Profile photo URL returned by the backend, if the account has one. */
  profileImage?: string;
  createdAt: string;
  hasSeenWelcome: boolean;
  /** Consecutive days with at least one login/session, used for the streak banner. */
  streakCount: number;
  /** Calendar date (YYYY-MM-DD) of the last session start, used to compute the streak. */
  lastActiveDate: string;
  /** Whether this account has confirmed ownership of its email address via the verification link. */
  emailVerified: boolean;
  /** False once an admin has deactivated the account. Staff are deactivated
   *  rather than deleted so past payments and assignments keep naming who
   *  recorded them. A deactivated account is refused at login.
   *
   *  Optional because locally seeded demo users predate the backend field;
   *  absent reads as "usable", which is what those fixtures mean. */
  isActive?: boolean;
  /** True while a staff account is still on the temporary password the admin
   *  who created it has seen. Everything is gated behind replacing it.
   *  Absent means nothing is mid-handover — see isActive. */
  mustChangePassword?: boolean;
}

export interface Student extends BaseUser {
  role: 'student';
  assignedModuleIds: string[];
  ageGroup: AgeGroup;
  /** Whether this student has paid for module access. Modules stay locked behind a payment prompt until this is true. */
  hasPaid: boolean;
  /** YYYY-MM-DD, captured at signup because the tier derives from it. Null
   *  for accounts created before signup asked for it. */
  dateOfBirth?: string | null;
  /** The plan they're currently on, or null if they've never subscribed.
   *  Unlike `hasPaid` (ever paid, at any time) this is their standing today. */
  subscription?: { kind: string; name: string; expiresAt: string; state: 'active' | 'grace' | 'expired' } | null;
  /** Whether the child-registration form is done. Signup collects only name,
   *  email, password and date of birth; the rest is asked for after the first
   *  payment, and this is what stops them being asked twice. */
  hasCompletedOnboarding: boolean;
}

export interface Trainer extends BaseUser {
  role: 'trainer';
  createdModuleIds: string[];
}

/** The real Trainer role — displayed as "Trainer" (see the `Role` comment
 *  above for why this is internally `Coach`, not `Trainer`). */
export interface Coach extends BaseUser {
  role: 'coach';
}

export type AppUser = Student | Trainer | Coach;

/** Where each role lands after login/signup, and what a guard sends the
 *  wrong role back to — single source of truth so this 3-way mapping isn't
 *  duplicated across guards, redirects, and nav components. */
export const ROLE_HOME_PATH: Record<Role, string> = {
  student: '/student',
  trainer: '/admin',
  coach: '/coach',
};

export const AVATAR_IDS = ['nova', 'milo', 'zoe', 'kai', 'ruby', 'theo'] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];

export const AGE_GROUPS: { id: AgeGroup; label: string; range: string }[] = [
  { id: 'beginner', label: 'Beginner', range: '3–9' },
  { id: 'advanced', label: 'Advanced', range: '10–17' },
];
