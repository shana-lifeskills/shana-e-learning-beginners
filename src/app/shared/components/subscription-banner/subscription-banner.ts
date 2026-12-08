import { Component, computed, inject, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { catchError, of } from 'rxjs';
import { environment } from '../../../../environments/environment';

type SubscriptionState = 'active' | 'grace' | 'expired' | 'none';

interface SubscriptionStatus {
  state: SubscriptionState;
  kind: string | null;
  expiresAt: string | null;
  graceEndsAt: string | null;
  /** Close enough to expiry (or already past it) to prompt a renewal. */
  dueForRenewal: boolean;
  /** The plan's display name, e.g. "3 Months". */
  name: string | null;
  /** How many modules the plan covers; null means every module. */
  moduleAllowance: number | null;
  unlockedCount: number;
  availableCount: number;
}

const DAY_MS = 86400000;

/**
 * Shows where a student's access stands, on both dashboards. Renewal is
 * manual, so a subscription that quietly runs out is the failure mode worth
 * designing against — this is the in-app half of that, alongside the
 * reminder emails.
 *
 * Read from /payments/subscription rather than the user object, because the
 * state changes with the clock (active → expiring → lapsed) and the user
 * object is only as fresh as the last login.
 */
@Component({
  selector: 'app-subscription-banner',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './subscription-banner.html',
  styleUrl: './subscription-banner.scss',
})
export class SubscriptionBanner {
  private http = inject(HttpClient);

  readonly status = signal<SubscriptionStatus | null>(null);



  /** Asks the dashboard to open checkout — the banner doesn't host the
   *  payment modal itself, the dashboards do. */
  readonly renewRequested = output<void>();

  /** Days until expiry, counting today as 0; negative once it has passed. */
  readonly daysLeft = computed(() => {
    const expiresAt = this.status()?.expiresAt;
    if (!expiresAt) return null;
    const toMidnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    return Math.round((toMidnight(new Date(expiresAt)) - toMidnight(new Date())) / DAY_MS);
  });

  /** Only worth drawing attention to access that's running out. */
  readonly expiringSoon = computed(() => {
    const days = this.daysLeft();
    return this.status()?.state === 'active' && days !== null && days <= 7;
  });

  readonly expiresOn = computed(() => {
    const expiresAt = this.status()?.expiresAt;
    return expiresAt ? new Date(expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : '';
  });

  constructor() {
    this.http
      .get<SubscriptionStatus>(`${environment.apiUrl}/payments/subscription`, { withCredentials: true })
      .pipe(catchError(() => of(null)))
      .subscribe((status) => status && this.status.set(status));
  }

  /** A limited plan that has handed out every module it covers. The student
   *  is well inside their paid window but has nothing new to open — which
   *  they would otherwise only discover at a locked card. */
  readonly allowanceSpent = computed(() => {
    const s = this.status();
    if (!s || s.moduleAllowance === null) return false;
    return s.state === 'active' && s.unlockedCount >= s.moduleAllowance && s.unlockedCount < s.availableCount;
  });

  renew(): void {
    this.renewRequested.emit();
  }

  /** Opens checkout so they can add more modules — the same flow as a
   *  renewal, since buying another plan is exactly what adds slots. */
  addMore(): void {
    this.renewRequested.emit();
  }

}
