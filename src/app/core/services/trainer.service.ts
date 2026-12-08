import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Student } from '../models/user.model';
import { BackendUser } from './auth.service';

/** The plan a student is currently on, as the admin list reports it. */
export interface CurrentSubscription {
  kind: string;
  /** The plan's display name, e.g. "3 Months". */
  name: string;
  expiresAt: string;
  state: 'active' | 'grace' | 'expired';
}

/** One row of GET /api/students — a backend user plus the modules assigned to them. */
export type BackendStudent = BackendUser & {
  assignedModuleIds?: string[];
  /** null when they've never subscribed. */
  subscription?: CurrentSubscription | null;
};

/** Maps a backend student to the app's Student shape. */
export function toStudent(s: BackendStudent): Student {
  return {
    id: s.id,
    email: s.email,
    firstName: s.firstName,
    lastName: s.lastName,
    role: 'student',
    avatarId: s.avatarId ?? 'nova',
    avatarUrl: s.avatarUrl ?? undefined,
    profileImage: s.profileImage ?? undefined,
    createdAt: s.createdAt ?? '',
    hasSeenWelcome: s.hasSeenWelcome ?? false,
    streakCount: s.streakCount ?? 0,
    lastActiveDate: s.lastActiveDate ?? '',
    emailVerified: s.emailVerified ?? false,
    // The list endpoint includes these; the single-student overview doesn't,
    // since nothing on that page reads them.
    assignedModuleIds: s.assignedModuleIds ?? [],
    ageGroup: s.ageGroup ?? 'beginner',
    hasPaid: s.hasPaid ?? false,
    hasCompletedOnboarding: s.hasCompletedOnboarding ?? false,
    subscription: s.subscription ?? null,
  };
}

export type PaymentStatus = 'pending' | 'success' | 'failed';

/** What a payment bought. 'module'/'bundle' unlock named content for good;
 *  the other three grant everything in the student's age group until they
 *  expire. Mirrors the backend's Payment.kind enum. */
export type PaymentKind = 'module' | 'bundle' | 'monthly' | 'quarterly' | 'annual';

/** What an admin can grant when recording a payment taken outside Paystack.
 *  Bundles are left out deliberately, and single-module purchases are no
 *  longer sold at all. */
/** Any admin-defined plan key. The catalogue is data, not a fixed set. */
export type ManualUnlockKind = string;

export interface ManualUnlockRequest {
  userId: string;
  kind: ManualUnlockKind;
  /** Required for kind='module', ignored otherwise. */
  moduleId?: string;
  /** Required for kind='monthly' — exactly three, since a month now buys
   *  three chosen modules rather than full access. */
  moduleIds?: string[];
  /** What was actually collected, in pesewas. Omitted means the standard price. */
  amountPesewas?: number;
  /** Evidence — a momo transaction id, a receipt number, "cash at the centre". */
  note?: string;
}

/** One paid-for module and how far the student has got with it. */
export interface StudentModuleRow {
  id: string;
  title: string;
  trackName: string | null;
  status: 'not-started' | 'in-progress' | 'completed';
}

/** The registration details a family submitted at onboarding. Admin-only —
 *  it carries the child's school and the parent's contact numbers. Null when
 *  the student hasn't onboarded, or when the viewer isn't an admin. */
export interface StudentRegistration {
  middleName: string | null;
  preferredName: string | null;
  gender: string;
  dateOfBirth: string;
  age: number;
  school: string;
  gradeClass: string;
  country: string;
  parentGuardianName: string;
  parentPhone: string;
  parentWhatsapp: string;
  enrolProgram: string;
  howDidYouHear: string[];
  howDidYouHearOther: string | null;
  growthAreas: string;
  desiredSkills: string;
  termsAcceptedAt: string;
  submittedAt: string;
}

export interface StudentOverview {
  student: BackendStudent;
  profile: StudentRegistration | null;
  subscription: {
    state: 'active' | 'grace' | 'expired' | 'none';
    kind: string | null;
    /** The plan's display name; null when they've never subscribed. */
    name: string | null;
    expiresAt: string | null;
    graceEndsAt: string | null;
  };
  /** Totals earned so far, kept on the student record. */
  rewards: { stars: number; badges: number; trophies: number };
  counts: {
    /** Everything on sale for this student's age group — the denominator. */
    availableCount: number;
    paidFor: number;
    completed: number;
    inProgress: number;
    notStarted: number;
    /** Paid for but unfinished: in-progress plus never-opened. */
    outstanding: number;
  };
  modules: StudentModuleRow[];
}

/** One subscription tier in the admin-managed catalogue. */
export interface AdminPlan {
  key: string;
  name: string;
  months: number;
  /** null means every module; a number is how many the student chooses. */
  moduleCount: number | null;
  amountPesewas: number;
  sortOrder: number;
  /** Set once retired: no longer sold, still honoured for anyone on it. */
  archivedAt: string | null;
  activeSubscriptions: number;
  everSold: number;
}

export interface PlanDraft {
  key?: string;
  name: string;
  months: number;
  moduleCount: number | null;
  amountPesewas: number;
}

/** The editable prices. All amounts are in pesewas, as everywhere else. */
/** Only the one-off bundle price still lives in settings; subscription
 *  prices are a field on each plan. */
export type PriceKey = 'bundle';

export interface PlanMaths {
  kind: string;
  months: number;
  /** How many modules the plan opens; null means every module. */
  moduleCount: number | null;
  amountPesewas: number;
  /** What the same span would cost at the monthly rate. */
  listPesewas: number;
  perMonthPesewas: number;
  /** Derived from the monthly rate, never stored — so it can't disagree with
   *  what's charged. Can be 0 or negative if a longer plan is priced above
   *  the monthly rate times its length. */
  discountPercent: number;
}

export interface PricingSettings {
  prices: Record<PriceKey, number>;
  /** What each price would be with no admin override — lets the page show
   *  "changed from GH₵399" and offer a reset. */
  defaults: Record<PriceKey, number>;
  plans: {
    subscriptions: PlanMaths[];
    oneOff: { kind: string; amountPesewas: number; moduleCount?: number }[];
  };
}

export interface ManualUnlockResult {
  id: string;
  reference: string;
  kind: PaymentKind;
  amountPesewas: number;
  expiresAt: string | null;
  moduleId: string | null;
}

/** One row of GET /api/payments — a payment attempt (any status), joined
 *  with who it's for and which module it was paying to unlock. */
export interface AdminPayment {
  id: string;
  reference: string;
  amountPesewas: number;
  currency: string;
  status: PaymentStatus;
  channel: 'card' | 'mobile_money' | 'manual';
  provider: string | null;
  kind: PaymentKind;
  /** Set only for the time-based tiers — when the access they bought runs out. */
  expiresAt: string | null;
  /** Set only for channel='manual' — the evidence the admin recorded. */
  note: string | null;
  /** Set only for channel='manual' — who recorded it. */
  recordedBy: { id: string; firstName: string; lastName: string } | null;
  moduleId: string | null;
  /** Falls back to the raw moduleId if the module was since deleted; null for
   *  historical payments made before per-module pricing existed. */
  moduleTitle: string | null;
  paidAt: string | null;
  createdAt: string;
  student: { id: string; firstName: string; lastName: string; email: string } | null;
}

@Injectable({ providedIn: 'root' })
export class TrainerService {
  private http = inject(HttpClient);
  private readonly studentsUrl = `${environment.apiUrl}/students`;
  private readonly paymentsUrl = `${environment.apiUrl}/payments`;

  /** Every student account on the backend — every student now sees every
   *  age-appropriate module automatically (pay-as-you-go unlocks it), so this
   *  is no longer paired with a per-student module assignment list. */
  getStudents(): Observable<Student[]> {
    return this.http
      .get<BackendStudent[]>(this.studentsUrl, { withCredentials: true })
      .pipe(map((students) => students.map(toStudent)));
  }

  /** The admin payments ledger — every transaction across every student.
   *  Filtering happens client-side on the result (same pattern as the
   *  Students page), so no params are sent here; this always returns the
   *  full set an instructor/admin is allowed to see. */
  getPayments(): Observable<AdminPayment[]> {
    return this.http.get<AdminPayment[]>(this.paymentsUrl, { withCredentials: true });
  }

  /** One student's module position — paid for, completed, still outstanding —
   *  in a single call, for the staff student-detail page. */
  getStudentOverview(studentId: string): Observable<StudentOverview> {
    return this.http.get<StudentOverview>(`${this.studentsUrl}/${studentId}/overview`, { withCredentials: true });
  }

  /** The whole catalogue, retired plans included, with how many
   *  subscriptions still run on each. */
  getPlans(): Observable<AdminPlan[]> {
    return this.http.get<AdminPlan[]>(`${environment.apiUrl}/settings/plans`, { withCredentials: true });
  }

  createPlan(draft: PlanDraft): Observable<AdminPlan> {
    return this.http.post<AdminPlan>(`${environment.apiUrl}/settings/plans`, draft, { withCredentials: true });
  }

  updatePlan(key: string, draft: PlanDraft): Observable<AdminPlan> {
    return this.http.put<AdminPlan>(`${environment.apiUrl}/settings/plans/${key}`, draft, { withCredentials: true });
  }

  /** Retires a plan — stops it being sold without touching anyone already
   *  on it. Returns how many subscriptions are still running on it. */
  retirePlan(key: string): Observable<{ stillRunning: number }> {
    return this.http.delete<{ stillRunning: number }>(`${environment.apiUrl}/settings/plans/${key}`, { withCredentials: true });
  }

  restorePlan(key: string): Observable<AdminPlan> {
    return this.http.post<AdminPlan>(`${environment.apiUrl}/settings/plans/${key}/restore`, {}, { withCredentials: true });
  }

  /** Current plan prices, their untouched defaults, and the resulting plan
   *  maths as students see it. Admin/instructor only. */
  getPricing(): Observable<PricingSettings> {
    return this.http.get<PricingSettings>(`${environment.apiUrl}/settings/pricing`, { withCredentials: true });
  }

  /** Partial update — only the prices sent are changed. Admin only. The
   *  server returns the same shape as the read, so the page re-renders from
   *  what was actually saved rather than from what was typed. */
  updatePricing(prices: Partial<Record<PriceKey, number>>): Observable<PricingSettings> {
    return this.http.put<PricingSettings>(`${environment.apiUrl}/settings/pricing`, { prices }, { withCredentials: true });
  }

  /** Drops an override so that price follows its configured default again. */
  resetPrice(key: PriceKey): Observable<PricingSettings> {
    return this.http.delete<PricingSettings>(`${environment.apiUrl}/settings/pricing/${key}`, { withCredentials: true });
  }

  /** Records a payment taken outside Paystack (cash, bank transfer, a momo
   *  transfer to the school's own number) and unlocks the student right away.
   *  The server still owns the price and the expiry maths — this only says
   *  who, which plan, and what was actually collected. */
  recordManualUnlock(request: ManualUnlockRequest): Observable<ManualUnlockResult> {
    return this.http.post<ManualUnlockResult>(`${this.paymentsUrl}/manual`, request, { withCredentials: true });
  }
}
