import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { catchError, of, switchMap } from 'rxjs';
import { environment } from '../../../../environments/environment';

declare global {
  interface Window {
    PaystackPop?: { setup(options: PaystackSetupOptions): { openIframe(): void } };
  }
}

interface PaystackSetupOptions {
  key: string;
  email: string;
  amount: number;
  ref: string;
  currency?: string;
  callback: (response: { reference: string }) => void;
  onClose: () => void;
}

interface InitializeResponse {
  reference: string;
  amountPesewas: number;
  publicKey?: string;
}

interface SubscriptionPlan {
  kind: SubscriptionKind;
  /** The admin-set display name, e.g. "3 Months". */
  name: string;
  months: number;
  /** How many modules this plan opens; null means every module. */
  moduleCount: number | null;
  amountPesewas: number;
  /** What the same span would cost at the monthly rate — the struck-through price. */
  listPesewas: number;
  perMonthPesewas: number;
  discountPercent: number;
}

interface OneOffPlan {
  kind: 'bundle';
  amountPesewas: number;
  moduleCount?: number;
}

interface PlansResponse {
  subscriptions: SubscriptionPlan[];
  oneOff: OneOffPlan[];
}

interface MobileMoneyResponse {
  reference: string;
  status: 'success' | 'send_otp' | 'pay_offline';
  displayText?: string;
  hasPaid?: boolean;
}

/** Paystack's Ghana mobile money provider codes — 'vod' is still Paystack's
 *  code for what's branded Telecel Cash today (legacy Vodafone Cash code). */
type MomoProvider = 'mtn' | 'vod' | 'atl';

const MOMO_PROVIDER_LABELS: Record<MomoProvider, string> = {
  mtn: 'MTN Mobile Money',
  vod: 'Telecel Cash',
  atl: 'AirtelTigo Money',
};

type CheckoutStep =
  | 'plan'
  | 'one-off'
  | 'bundle-pick'
  | 'method'
  | 'card'
  | 'mock-card'
  | 'phone'
  | 'otp'
  | 'awaiting-approval'
  | 'processing'
  | 'success'
  | 'error';

/** Time-based tiers: full access to everything, until they expire. */
/** Any plan key the admin has defined — no longer a fixed set. */
type SubscriptionKind = string;

/** Those, plus the one-off purchases that unlock named content for good. */
type PlanKind = SubscriptionKind | 'bundle';

/** Plan names and module allowances come from the server now, because the
 *  catalogue is admin-editable — a hardcoded label would go stale the moment
 *  someone adds or renames a plan. */


const POLL_INTERVAL_MS = 3000;
const MAX_POLL_ATTEMPTS = 20; // ~1 minute

let inlineScriptPromise: Promise<void> | null = null;

/**
 * Lazily loads Paystack's Inline checkout script, once per page load.
 *
 * The promise is cached so concurrent callers share one <script> tag — but
 * only while it is pending or resolved. A REJECTED promise is cleared,
 * because caching it would mean a single flaky moment (dropped wifi, a
 * blocker, a bad request) poisons checkout for the rest of the page's life:
 * every later attempt would re-await the same rejection and "Try again"
 * could never succeed, however good the connection became. The only way out
 * would be a full refresh, which nobody thinks to do.
 *
 * The failed <script> is removed too, so the retry actually re-requests
 * rather than reusing a tag the browser considers already handled.
 */
function loadPaystackInline(): Promise<void> {
  if (window.PaystackPop) return Promise.resolve();
  if (!inlineScriptPromise) {
    inlineScriptPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://js.paystack.co/v1/inline.js';
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        reject(new Error('PAYSTACK_SCRIPT_UNREACHABLE'));
      };
      document.head.appendChild(script);
    }).catch((err) => {
      inlineScriptPromise = null;
      throw err;
    });
  }
  return inlineScriptPromise;
}

/**
 * Turns a failure into something a parent can act on.
 *
 * The old copy said "Could not start checkout. Please try again." whether
 * the phone was offline, Paystack was unreachable, or the API genuinely
 * refused the purchase — so there was no way to tell whether retrying would
 * help or whether to call someone. An HttpErrorResponse with status 0 is
 * the browser saying the request never left (offline, DNS, CORS, a dropped
 * connection mid-flight); anything with a status reached a server.
 */
function checkoutErrorMessage(err: unknown, fallback = 'Could not start checkout. Please try again.'): string {
  const http = err as { status?: number; error?: { message?: string } };

  if (http?.error?.message) return http.error.message;

  if (http?.status === 0) {
    return "We couldn't reach the server. Check your internet connection and try again.";
  }
  if ((err as Error)?.message === 'PAYSTACK_SCRIPT_UNREACHABLE') {
    return "We couldn't load the secure payment window. Check your connection and try again.";
  }
  if (typeof http?.status === 'number' && http.status >= 500) {
    return 'Something went wrong on our side. Please try again in a moment.';
  }
  return fallback;
}

/**
 * Real checkout, five ways — Card and Paystack both open Paystack Inline
 * (Popup): the backend creates the transaction and hands back a reference +
 * public key, Paystack's own hosted UI collects payment details (this app
 * never sees card numbers), while MTN / Telecel / AirtelTigo go through
 * Paystack's Charge API directly — the backend starts the charge and either
 * gets an immediate result, a one-time code to collect, or an instruction to
 * approve a prompt on the customer's own phone. Either way, the backend
 * independently verifies the result with Paystack before entitlement is
 * granted — "success" here always reflects a real, server-confirmed payment.
 */
@Component({
  selector: 'app-payment-modal',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './payment-modal.html',
  styleUrl: './payment-modal.scss',
})
export class PaymentModal {
  private http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/payments`;

  constructor() {
    this.http
      .get<PlansResponse>(`${this.apiUrl}/plans`, { withCredentials: true })
      .pipe(catchError(() => of(null)))
      .subscribe((plans) => plans && this.plans.set(plans));
  }

  readonly email = input.required<string>();
  /** Which module the student clicked "unlock" on — always included, whichever plan they pick. */
  /** The module the student clicked, when they came from a locked card.
   *  Empty when the modal is opened to renew a subscription, which has no
   *  module behind it — the picker then asks for the full allowance rather
   *  than the allowance minus one. */
  readonly moduleId = input<string>('');
  readonly moduleTitle = input<string>('this module');
  /** Other modules in the same (currently-unlocked) Level, not yet paid for —
   *  the pool a bundle's other picks come from. Empty means "no bundle
   *  option" (not enough same-Level modules to fill one). */
  readonly bundleCandidates = input<{ id: string; title: string }[]>([]);
  readonly closed = output<void>();
  readonly paid = output<void>();

  readonly step = signal<CheckoutStep>('plan');
  readonly amountCedisDisplay = signal('399.00'); // placeholder until the backend confirms the real price
  readonly errorMessage = signal('');

  readonly plans = signal<PlansResponse | null>(null);
  readonly subscriptionPlans = computed(() => this.plans()?.subscriptions ?? []);
  /** Retired — the backend no longer sells it. Kept out of the catalogue
   *  entirely rather than shown disabled, since a module bought one at a
   *  time now costs nearly what a month of three does. */
  readonly bundlePlan = computed(() => this.plans()?.oneOff.find((p) => p.kind === 'bundle') ?? null);

  /** Set properly as soon as a plan is chosen; the catalogue is dynamic so
   *  there's no meaningful default tier to name here. */
  readonly planKind = signal<PlanKind>('');
  readonly selectedBundleExtraIds = signal<Set<string>>(new Set());


  readonly momoProviders = MOMO_PROVIDER_LABELS;
  readonly selectedProvider = signal<MomoProvider | null>(null);
  readonly phoneNumber = signal('');
  readonly otpCode = signal('');
  readonly momoDisplayText = signal('');
  private readonly failedLogos = signal<Set<string>>(new Set());

  readonly mockCardNumber = signal('');
  readonly mockCardExpiry = signal('');
  readonly mockCardCvv = signal('');

  private momoReference: string | null = null;
  private mockCardReference: string | null = null;
  private pollTimeoutId: ReturnType<typeof setTimeout> | null = null;

  close(): void {
    if (this.step() === 'processing') return;
    this.stopPolling();
    this.closed.emit();
  }

  retry(): void {
    this.stopPolling();
    this.step.set('method');
    this.selectedProvider.set(null);
    this.errorMessage.set('');
    this.mockCardReference = null;
  }

  /** "Unlock just this module" / "a bundle" / "everything for a year" —
   *  the very first choice, before any payment method. */
  choosePlan(kind: PlanKind): void {
    this.planKind.set(kind);
    // Every price is already loaded, so the confirmation screen shows the
    // right amount immediately rather than trailing a per-plan round-trip.
    const amount = this.amountFor(kind);
    if (amount !== null) this.amountCedisDisplay.set(this.cedis(amount));
    // Every plan but the annual one buys a chosen set of modules.
    if (this.needsModulePicks(kind)) {
      this.selectedBundleExtraIds.set(new Set());
      this.step.set('bundle-pick');
      return;
    }
    this.step.set('method');
  }

  showOneOff(): void {
    this.step.set('one-off');
  }

  private amountFor(kind: PlanKind): number | null {
    const plans = this.plans();
    if (!plans) return null;
    return (
      plans.subscriptions.find((p) => p.kind === kind)?.amountPesewas ??
      plans.oneOff.find((p) => p.kind === kind)?.amountPesewas ??
      null
    );
  }

  planLabel(kind: PlanKind): string {
    if (kind === 'bundle') return 'Module bundle';
    return this.plans()?.subscriptions.find((p) => p.kind === kind)?.name ?? '';
  }

  /** What the plan opens, derived from its module allowance rather than
   *  written per plan — an admin-created plan gets a sensible line for free. */
  planBlurb(kind: PlanKind): string {
    const count = this.plans()?.subscriptions.find((p) => p.kind === kind)?.moduleCount;
    if (count === undefined) return '';
    return count === null ? 'Every module' : `${count} ${count === 1 ? 'module' : 'modules'} of your choice`;
  }

  /** Flags the best per-month value among the plans actually on sale,
   *  instead of naming one tier that might since have been retired. */
  isPopular(kind: SubscriptionKind): boolean {
    const subs = this.plans()?.subscriptions ?? [];
    if (subs.length < 3) return false;
    const best = subs.reduce((a, b) => (a.perMonthPesewas <= b.perMonthPesewas ? a : b));
    return best.kind === kind;
  }

  isSubscription(kind: PlanKind): boolean {
    return kind !== 'bundle';
  }

  cedis(pesewas: number): string {
    return (pesewas / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 });
  }

  /** Back from a confirmation screen to whichever list the plan came from,
   *  so a one-off purchase doesn't bounce the student up to the tiers. */
  backToPlan(): void {
    this.step.set(this.isSubscription(this.planKind()) ? 'plan' : 'one-off');
  }

  backToPlans(): void {
    this.step.set('plan');
  }

  toggleBundleCandidate(id: string): void {
    this.selectedBundleExtraIds.update((set) => {
      const next = new Set(set);
      if (next.has(id)) {
        next.delete(id);
      } else if (next.size < this.extraPicksNeeded()) {
        next.add(id);
      }
      return next;
    });
  }

  confirmBundlePick(): void {
    if (this.selectedBundleExtraIds().size !== this.extraPicksNeeded()) return;
    this.step.set('method');
  }

  /** The full set of module ids this payment grants, for `kind: 'bundle'` —
   *  the clicked module plus the student's extra picks. `undefined` for
   *  the longer tiers, which don't need a module list. */
  private bundleModuleIds(): string[] | undefined {
    if (!this.needsModulePicks(this.planKind())) return undefined;
    const clicked = this.moduleId();
    return clicked ? [clicked, ...this.selectedBundleExtraIds()] : [...this.selectedBundleExtraIds()];
  }

  /** Whether the chosen plan needs the student to pick modules first. */
  needsModulePicks(kind: PlanKind): boolean {
    return this.picksRequired(kind) > 0;
  }

  /** How many modules this plan asks the student to choose. Taken from the
   *  server's own moduleCount so the two can't disagree about, say, whether
   *  a 3-month plan is 6 modules or 8. */
  private picksRequired(kind: PlanKind): number {
    if (kind === 'bundle') return this.plans()?.oneOff.find((p) => p.kind === 'bundle')?.moduleCount ?? 0;
    return this.plans()?.subscriptions.find((p) => p.kind === kind)?.moduleCount ?? 0;
  }

  /** Picks beyond the module they already clicked. With no clicked module
   *  (a renewal) the student chooses the whole allowance. */
  readonly extraPicksNeeded = computed(() =>
    Math.max(0, this.picksRequired(this.planKind()) - (this.moduleId() ? 1 : 0))
  );

  /** Template alias, kept so the picker markup reads the same as before. */
  readonly bundleExtraCount = this.extraPicksNeeded;

  /** "Card" jumps straight to Paystack's real, standard card-entry checkout —
   *  no middle confirmation screen. */
  chooseCard(): void {
    this.pay();
  }

  /** "Paystack" — the generic Paystack checkout option — shows the amount/email
   *  confirmation screen first, then opens the same real Paystack popup. */
  choosePaystackCheckout(): void {
    this.step.set('card');
  }

  logoFailed(key: string): boolean {
    return this.failedLogos().has(key);
  }

  onLogoError(key: string): void {
    this.failedLogos.update((set) => new Set(set).add(key));
  }

  chooseMomo(provider: MomoProvider): void {
    this.selectedProvider.set(provider);
    this.phoneNumber.set('');
    this.step.set('phone');
  }

  backToMethods(): void {
    this.step.set('method');
  }

  updatePhone(value: string): void {
    this.phoneNumber.set(value);
  }

  updateOtp(value: string): void {
    this.otpCode.set(value);
  }

  /** Card checkout — Paystack Inline (Popup), or our own mock card-details
   *  form while demo/placeholder Paystack keys are in place (Paystack's real
   *  popup would reject a dummy key immediately, before any card details are
   *  even shown, so it can't stand in for that UI itself). */
  pay(): void {
    this.step.set('processing');

    const kind = this.planKind();
    const body = this.needsModulePicks(kind)
      ? { kind, moduleIds: this.bundleModuleIds() }
      : { kind };

    this.http
      .post<InitializeResponse>(`${this.apiUrl}/initialize`, body, { withCredentials: true })
      .pipe(
        switchMap((init) => {
          this.amountCedisDisplay.set((init.amountPesewas / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 }));
          if (!init.publicKey) return of(init);
          return loadPaystackInline().then(() => init);
        }),
        catchError((err) => {
          this.fail(checkoutErrorMessage(err));
          return of(null);
        })
      )
      .subscribe((init) => {
        if (!init) return;
        if (!init.publicKey) {
          // TEMPORARY DEMO BYPASS: no real Paystack public key configured yet.
          // Collect (fake) card details in our own form first, then verify —
          // remove this branch once real Paystack keys are in place.
          this.mockCardReference = init.reference;
          this.mockCardNumber.set('');
          this.mockCardExpiry.set('');
          this.mockCardCvv.set('');
          this.step.set('mock-card');
          return;
        }
        if (!window.PaystackPop) {
          this.fail('Could not load the Paystack checkout script.');
          return;
        }

        window.PaystackPop.setup({
          key: init.publicKey,
          email: this.email(),
          amount: init.amountPesewas,
          ref: init.reference,
          currency: 'GHS',
          callback: (response) => this.verify(response.reference),
          onClose: () => {
            if (this.step() === 'processing') this.step.set('card');
          },
        }).openIframe();
      });
  }

  updateMockCardNumber(value: string): void {
    this.mockCardNumber.set(value);
  }

  updateMockCardExpiry(value: string): void {
    this.mockCardExpiry.set(value);
  }

  updateMockCardCvv(value: string): void {
    this.mockCardCvv.set(value);
  }

  submitMockCard(): void {
    if (!this.mockCardReference) return;
    this.verify(this.mockCardReference);
  }

  /** Mobile money checkout — Paystack Charge API. */
  payWithMomo(): void {
    const provider = this.selectedProvider();
    if (!provider) return;

    this.step.set('processing');
    const kind = this.planKind();
    const body =
      kind === 'bundle'
        ? { phone: this.phoneNumber().trim(), provider, kind, moduleIds: this.bundleModuleIds() }
        : kind === 'annual'
          ? { phone: this.phoneNumber().trim(), provider, kind }
          : { phone: this.phoneNumber().trim(), provider, kind, moduleId: this.moduleId() };

    this.http
      .post<MobileMoneyResponse>(`${this.apiUrl}/mobile-money/initiate`, body, { withCredentials: true })
      .pipe(
        catchError((err) => {
          this.fail(checkoutErrorMessage(err, 'Could not start the mobile money payment.'));
          return of(null);
        })
      )
      .subscribe((result) => {
        if (!result) return;
        this.momoReference = result.reference;

        if (result.status === 'success' || result.hasPaid) {
          this.step.set('success');
          setTimeout(() => this.paid.emit(), 900);
          return;
        }
        if (result.status === 'send_otp') {
          this.momoDisplayText.set(result.displayText ?? 'Enter the one-time code sent to your phone.');
          this.otpCode.set('');
          this.step.set('otp');
          return;
        }
        // 'pay_offline'
        this.momoDisplayText.set(result.displayText ?? 'Approve the payment prompt on your phone.');
        this.step.set('awaiting-approval');
        this.startPolling(1);
      });
  }

  submitOtp(): void {
    if (!this.momoReference) return;
    this.step.set('processing');

    this.http
      .post<{ hasPaid: boolean }>(
        `${this.apiUrl}/mobile-money/submit-otp`,
        { reference: this.momoReference, otp: this.otpCode().trim() },
        { withCredentials: true }
      )
      .pipe(
        catchError((err) => {
          this.fail(checkoutErrorMessage(err, "That code didn't work — please try again."));
          return of(null);
        })
      )
      .subscribe((result) => {
        if (!result?.hasPaid) return;
        this.step.set('success');
        setTimeout(() => this.paid.emit(), 900);
      });
  }

  /** Polls /verify for a `pay_offline` charge until the customer approves it
   *  on their phone (or the reference times out) — same endpoint card
   *  checkout uses, since Paystack's verify covers Charge API transactions too. */
  private startPolling(attempt: number): void {
    if (!this.momoReference) return;

    this.pollTimeoutId = setTimeout(() => {
      if (!this.momoReference) return;

      this.http
        .post<{ hasPaid: boolean }>(`${this.apiUrl}/verify`, { reference: this.momoReference }, { withCredentials: true })
        .pipe(catchError(() => of(null))) // not approved yet (or still pending) — keep polling silently
        .subscribe((result) => {
          if (result?.hasPaid) {
            this.step.set('success');
            setTimeout(() => this.paid.emit(), 900);
            return;
          }
          if (attempt >= MAX_POLL_ATTEMPTS) {
            this.fail("We haven't seen your approval yet. Check your phone, then try again.");
            return;
          }
          this.startPolling(attempt + 1);
        });
    }, POLL_INTERVAL_MS);
  }

  private stopPolling(): void {
    if (this.pollTimeoutId) {
      clearTimeout(this.pollTimeoutId);
      this.pollTimeoutId = null;
    }
  }

  private verify(reference: string): void {
    this.step.set('processing');
    this.http
      .post<{ hasPaid: boolean }>(`${this.apiUrl}/verify`, { reference }, { withCredentials: true })
      .pipe(
        catchError((err) => {
          this.fail(err?.error?.message ?? 'We could not confirm your payment. Please contact support.');
          return of(null);
        })
      )
      .subscribe((result) => {
        if (!result?.hasPaid) return;
        this.step.set('success');
        setTimeout(() => this.paid.emit(), 900);
      });
  }

  private fail(message: string): void {
    this.stopPolling();
    this.errorMessage.set(message);
    this.step.set('error');
  }
}
