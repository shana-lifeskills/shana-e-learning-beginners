import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AdminPlan, PlanDraft, PriceKey, PricingSettings, TrainerService } from '../../core/services/trainer.service';
import { AuthService } from '../../core/services/auth.service';

interface PriceField {
  key: PriceKey;
  label: string;
  hint: string;
}

/** A blank row for the "add a plan" form. */
function emptyDraft(): PlanDraft & { key: string } {
  return { key: '', name: '', months: 1, moduleCount: 1, amountPesewas: 0 };
}

const ONE_OFF_FIELDS: PriceField[] = [
  { key: 'bundle', label: 'Module bundle', hint: 'Unlocks three modules permanently.' },
];

/**
 * Admin pricing. Prices are typed in cedis and sent in pesewas, which is the
 * only unit the backend and Paystack deal in.
 *
 * Discounts are shown but never typed: they're whatever the entered prices
 * imply, recomputed by the server and echoed back. That's deliberate — a
 * separately-editable discount field is how a "save 20%" badge ends up on a
 * price that isn't 20% off.
 */
@Component({
  selector: 'app-admin-settings',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
})
export class AdminSettings implements OnInit {
  private trainerService = inject(TrainerService);
  private auth = inject(AuthService);

  readonly oneOffFields = ONE_OFF_FIELDS;

  // --- Subscription catalogue -------------------------------------------
  readonly plans = signal<AdminPlan[]>([]);
  readonly plansLoading = signal(true);
  readonly planError = signal<string | null>(null);
  readonly planBusy = signal(false);

  /** Key of the plan being edited, '' for the new-plan row, null for none. */
  readonly editingKey = signal<string | null>(null);
  readonly planDraft = signal(emptyDraft());
  /** Plan pending a retire confirmation. */
  readonly retiring = signal<AdminPlan | null>(null);

  readonly activePlans = computed(() => this.plans().filter((p) => !p.archivedAt));
  readonly retiredPlans = computed(() => this.plans().filter((p) => p.archivedAt));

  readonly settings = signal<PricingSettings | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly savedAt = signal<Date | null>(null);

  /** What's currently in the inputs, in cedis as typed. Separate from the
   *  saved settings so "unsaved changes" is visible and a failed save
   *  doesn't silently discard what was typed. */
  readonly draft = signal<Record<string, string>>({});

  /** Only a full admin may change prices; an instructor can look. */
  readonly canEdit = computed(() => this.auth.currentUser()?.role === 'trainer');

  readonly dirty = computed(() => {
    const saved = this.settings();
    if (!saved) return false;
    return Object.entries(this.draft()).some(([key, value]) => {
      const pesewas = this.toPesewas(value);
      return pesewas !== null && pesewas !== saved.prices[key as PriceKey];
    });
  });

  ngOnInit(): void {
    this.load();
    this.loadPlans();
  }

  private loadPlans(): void {
    this.trainerService.getPlans().subscribe({
      next: (plans) => {
        this.plans.set(plans);
        this.plansLoading.set(false);
      },
      error: (err) => {
        this.plansLoading.set(false);
        this.planError.set(this.failureMessage(err));
      },
    });
  }

  startAdd(): void {
    this.planDraft.set(emptyDraft());
    this.editingKey.set('');
    this.planError.set(null);
  }

  startEdit(plan: AdminPlan): void {
    this.planDraft.set({
      key: plan.key,
      name: plan.name,
      months: plan.months,
      moduleCount: plan.moduleCount,
      amountPesewas: plan.amountPesewas,
    });
    this.editingKey.set(plan.key);
    this.planError.set(null);
  }

  cancelEdit(): void {
    this.editingKey.set(null);
    this.planError.set(null);
  }

  setDraft<K extends keyof (PlanDraft & { key: string })>(field: K, value: string): void {
    this.planDraft.update((d) => {
      const next = { ...d };
      if (field === 'name' || field === 'key') {
        (next as Record<string, unknown>)[field] = value;
      } else if (field === 'moduleCount') {
        // Blank means "every module", which the server stores as null.
        next.moduleCount = value.trim() === '' ? null : Number(value);
      } else if (field === 'months') {
        next.months = Number(value);
      } else if (field === 'amountPesewas') {
        next.amountPesewas = Math.round(Number(value) * 100);
      }
      return next;
    });
    this.planError.set(null);
  }

  /** Cedis for the price input, which edits a pesewa figure. */
  draftCedis(): string {
    const pesewas = this.planDraft().amountPesewas;
    return pesewas ? (pesewas / 100).toFixed(2) : '';
  }

  savePlan(): void {
    const draft = this.planDraft();
    const key = this.editingKey();
    if (key === null || this.planBusy()) return;

    this.planBusy.set(true);
    this.planError.set(null);
    const request = key === ''
      ? this.trainerService.createPlan(draft)
      : this.trainerService.updatePlan(key, draft);

    request.subscribe({
      next: () => {
        this.planBusy.set(false);
        this.editingKey.set(null);
        this.loadPlans();
        // Prices feed the student-facing preview below, so refresh both.
        this.load();
      },
      error: (err) => {
        this.planBusy.set(false);
        this.planError.set(this.failureMessage(err));
      },
    });
  }

  askRetire(plan: AdminPlan): void {
    this.retiring.set(plan);
    this.planError.set(null);
  }

  dismissRetire(): void {
    this.retiring.set(null);
  }

  confirmRetire(): void {
    const plan = this.retiring();
    if (!plan || this.planBusy()) return;
    this.planBusy.set(true);
    this.trainerService.retirePlan(plan.key).subscribe({
      next: () => {
        this.planBusy.set(false);
        this.retiring.set(null);
        this.loadPlans();
        this.load();
      },
      error: (err) => {
        this.planBusy.set(false);
        this.retiring.set(null);
        this.planError.set(this.failureMessage(err));
      },
    });
  }

  restorePlan(plan: AdminPlan): void {
    if (this.planBusy()) return;
    this.planBusy.set(true);
    this.trainerService.restorePlan(plan.key).subscribe({
      next: () => {
        this.planBusy.set(false);
        this.loadPlans();
        this.load();
      },
      error: (err) => {
        this.planBusy.set(false);
        this.planError.set(this.failureMessage(err));
      },
    });
  }

  moduleCountLabel(plan: AdminPlan): string {
    return plan.moduleCount === null ? 'Every module' : `${plan.moduleCount} modules`;
  }

  monthsLabel(plan: AdminPlan): string {
    return plan.months === 1 ? '1 month' : `${plan.months} months`;
  }

  private load(): void {
    this.trainerService.getPricing().subscribe({
      next: (settings) => {
        this.apply(settings);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(this.failureMessage(err));
      },
    });
  }

  private apply(settings: PricingSettings): void {
    this.settings.set(settings);
    const draft: Record<string, string> = {};
    for (const key of Object.keys(settings.prices)) {
      draft[key] = (settings.prices[key as PriceKey] / 100).toFixed(2);
    }
    this.draft.set(draft);
  }

  setPrice(key: PriceKey, value: string): void {
    this.draft.update((d) => ({ ...d, [key]: value }));
    this.error.set(null);
  }

  /** Cedis as typed → whole pesewas, or null if it isn't a usable amount.
   *  Rounded rather than truncated so 399.999 doesn't quietly become 399.99. */
  private toPesewas(cedis: string): number | null {
    const trimmed = (cedis ?? '').trim();
    if (!trimmed) return null;
    const value = Number(trimmed);
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.round(value * 100);
  }

  isChangedFromDefault(key: PriceKey): boolean {
    const saved = this.settings();
    return !!saved && saved.prices[key] !== saved.defaults[key];
  }

  defaultLabel(key: PriceKey): string {
    const saved = this.settings();
    return saved ? this.cedis(saved.defaults[key]) : '—';
  }

  cedis(pesewas: number): string {
    return `GH₵${(pesewas / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
  }

  save(): void {
    const saved = this.settings();
    if (!saved || this.saving()) return;

    const prices: Partial<Record<PriceKey, number>> = {};
    for (const [key, value] of Object.entries(this.draft())) {
      const pesewas = this.toPesewas(value);
      if (pesewas === null) {
        this.error.set(`Enter ${key} as an amount in cedis, e.g. 399 or 399.50`);
        return;
      }
      if (pesewas !== saved.prices[key as PriceKey]) prices[key as PriceKey] = pesewas;
    }

    if (Object.keys(prices).length === 0) return;

    this.saving.set(true);
    this.error.set(null);
    this.trainerService.updatePricing(prices).subscribe({
      next: (settings) => {
        this.apply(settings);
        this.saving.set(false);
        this.savedAt.set(new Date());
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(this.failureMessage(err));
      },
    });
  }

  reset(key: PriceKey): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.trainerService.resetPrice(key).subscribe({
      next: (settings) => {
        this.apply(settings);
        this.saving.set(false);
        this.savedAt.set(new Date());
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(this.failureMessage(err));
      },
    });
  }

  /** The server's own message where there is one; otherwise something that
   *  says what to do, rather than "try again" on a problem retrying won't fix. */
  private failureMessage(err: unknown): string {
    const { status, error } = (err ?? {}) as { status?: number; error?: { message?: string } };
    if (error?.message) return error.message;
    if (status === 403) return 'Only an admin can change prices.';
    if (status === 404) return 'This server does not have the pricing settings endpoint — it needs restarting.';
    if (status === 0) return 'Could not reach the server. Check that the backend is running.';
    return `Could not save prices (error ${status ?? 'unknown'}).`;
  }
}
