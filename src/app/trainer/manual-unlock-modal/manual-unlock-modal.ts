import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NgSelectComponent } from '@ng-select/ng-select';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import { Student } from '../../core/models/user.model';
import { Module } from '../../core/models/module.model';
import { ModuleService } from '../../core/services/module.service';
import { ManualUnlockKind, TrainerService } from '../../core/services/trainer.service';
import { AVATAR_EMOJI } from '../../shared/avatar-emoji';

interface SubscriptionPlan {
  kind: ManualUnlockKind;
  name: string;
  months: number;
  /** How many modules the plan opens; null means every module. */
  moduleCount: number | null;
  amountPesewas: number;
  discountPercent: number;
}

interface OneOffPlan {
  kind: 'module' | 'bundle';
  amountPesewas: number;
}

interface PlansResponse {
  subscriptions: SubscriptionPlan[];
  oneOff: OneOffPlan[];
}

/** Plan names come from the server — the catalogue is admin-editable, so a
 *  hardcoded list would miss anything newly added. */

/**
 * Records a payment the school collected outside Paystack — cash at the
 * centre, a bank transfer, a momo transfer to the school's own number — and
 * unlocks the student immediately.
 *
 * Prices come from the backend's own /payments/plans rather than being
 * repeated here, so this screen can never quote a figure the ledger then
 * disagrees with. The amount field is an *override* for what was actually
 * collected, left blank in the ordinary case where the student paid the
 * standard price.
 */
@Component({
  selector: 'app-manual-unlock-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, NgSelectComponent],
  templateUrl: './manual-unlock-modal.html',
  styleUrl: './manual-unlock-modal.scss',
})
export class ManualUnlockModal implements OnInit {
  private http = inject(HttpClient);
  private trainerService = inject(TrainerService);
  private moduleService = inject(ModuleService);

  readonly student = input.required<Student>();
  readonly avatarEmoji = AVATAR_EMOJI;

  readonly closed = output<void>();
  /** Emitted once the unlock is recorded, so the students table can refresh. */
  readonly recorded = output<void>();

  readonly kind = signal<ManualUnlockKind>('monthly');
  /** The three modules a 1-month plan unlocks. */
  readonly monthlyModuleIds = signal<string[]>([]);

  readonly amountCedis = signal('');
  readonly note = signal('');

  readonly submitting = signal(false);
  readonly error = signal<string | null>(null);
  readonly done = signal(false);

  readonly plans = signal<PlansResponse | null>(null);
  readonly modules = signal<Module[]>([]);

  readonly planOptions = computed(() =>
    (this.plans()?.subscriptions ?? []).map((plan) => ({
      kind: plan.kind,
      label: `${plan.name} — ${plan.moduleCount === null ? 'every module' : plan.moduleCount + ' modules'}`,
    }))
  );

  /** How many modules the chosen plan needs named, straight from the
   *  server's own figure so the two can't disagree. 0 means full access. */
  readonly requiredPicks = computed(
    () => this.plans()?.subscriptions.find((p) => p.kind === this.kind())?.moduleCount ?? 0
  );

  /** Only modules this student could actually be sold: their own age group,
   *  and never a game — games are free, and the backend rejects them outright. */
  readonly eligibleModules = computed(() =>
    this.modules().filter((m) => m.ageGroup === this.student().ageGroup && m.category !== 'game')
  );

  /** The standard price for the selected plan, in pesewas — what gets charged
   *  when the admin leaves the amount field blank. */
  readonly standardPesewas = computed(() => {
    const loaded = this.plans();
    if (!loaded) return null;
    return loaded.subscriptions.find((p) => p.kind === this.kind())?.amountPesewas ?? null;
  });

  readonly standardLabel = computed(() => {
    const pesewas = this.standardPesewas();
    return pesewas === null ? '—' : `GH₵${(pesewas / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
  });

  /** Every plan but the annual one names its modules, so recording one
   *  offline has to name them too — the server refuses the wrong count. */
  readonly needsModulePicks = computed(() => this.requiredPicks() > 0);

  readonly canSubmit = computed(() => {
    if (this.submitting()) return false;
    if (this.needsModulePicks()) return this.monthlyModuleIds().length === this.requiredPicks();
    return true;
  });

  /** One entry per required pick, for the progress pips. */
  /** What will actually be charged: the override if one is typed, otherwise
   *  the plan's standard price. */
  readonly totalLabel = computed(() => {
    const typed = this.amountCedis().trim();
    if (typed) {
      const value = Number(typed);
      if (Number.isFinite(value) && value > 0) {
        return `GH₵${value.toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
      }
    }
    return this.standardLabel();
  });

  /** Tells the admin what's missing rather than just sitting disabled. */
  readonly actionLabel = computed(() => {
    if (this.submitting()) return 'Recording…';
    const outstanding = this.requiredPicks() - this.monthlyModuleIds().length;
    if (this.needsModulePicks() && outstanding > 0) {
      return `Pick ${outstanding} more`;
    }
    return 'Record & unlock';
  });

  readonly pips = computed(() => Array.from({ length: this.requiredPicks() }));

  isPicked(moduleId: string): boolean {
    return this.monthlyModuleIds().includes(moduleId);
  }

  togglePick(moduleId: string): void {
    this.monthlyModuleIds.update((ids) => {
      if (ids.includes(moduleId)) return ids.filter((id) => id !== moduleId);
      if (ids.length >= this.requiredPicks()) return ids;
      return [...ids, moduleId];
    });
    this.error.set(null);
  }

  ngOnInit(): void {
    this.http
      .get<PlansResponse>(`${environment.apiUrl}/payments/plans`, { withCredentials: true })
      .subscribe({ next: (plans) => this.plans.set(plans), error: () => this.plans.set(null) });

    this.moduleService.getAllModules().subscribe((modules) => this.modules.set(modules));
  }

  setKind(value: string): void {
    this.kind.set(value as ManualUnlockKind);
    this.error.set(null);
  }

  submit(): void {
    if (!this.canSubmit()) return;
    this.submitting.set(true);
    this.error.set(null);

    // Cedis in the field, pesewas on the wire — the backend only ever deals in
    // the smallest unit, same as Paystack. Blank means "the standard price",
    // which the server fills in rather than this screen guessing at it.
    const typed = this.amountCedis().trim();
    const amountPesewas = typed ? Math.round(Number(typed) * 100) : undefined;
    if (typed && (!Number.isFinite(amountPesewas!) || amountPesewas! <= 0)) {
      this.error.set('Enter the amount collected as a number, e.g. 399 or 399.50');
      this.submitting.set(false);
      return;
    }

    this.trainerService
      .recordManualUnlock({
        userId: this.student().id,
        kind: this.kind(),
        moduleIds: this.needsModulePicks() ? this.monthlyModuleIds() : undefined,
        amountPesewas,
        note: this.note().trim() || undefined,
      })
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.done.set(true);
          this.recorded.emit();
        },
        error: (err) => {
          this.submitting.set(false);
          this.error.set(this.failureMessage(err));
        },
      });
  }

  /** The backend's own message wherever it sends one — but a 404/0 has no
   *  body to read, and "please try again" would send you round the same loop
   *  forever when the real answer is that the server needs restarting or
   *  isn't running at all. */
  private failureMessage(err: unknown): string {
    const { status, error } = (err ?? {}) as { status?: number; error?: { message?: string } };
    if (error?.message) return error.message;
    if (status === 404) return 'This server does not have the record-payment endpoint — it is running older code and needs restarting.';
    if (status === 0) return 'Could not reach the server. Check that the backend is running.';
    if (status === 401 || status === 403) return 'Your session is not allowed to record payments. Sign in again as an admin.';
    return `Could not record that payment (error ${status ?? 'unknown'}). Please try again.`;
  }

  close(): void {
    this.closed.emit();
  }
}
