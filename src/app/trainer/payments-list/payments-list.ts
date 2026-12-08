import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgSelectComponent } from '@ng-select/ng-select';
import { AdminPayment, PaymentKind, PaymentStatus, TrainerService } from '../../core/services/trainer.service';
import { TablePagination } from '../../shared/components/table-pagination/table-pagination';
import { CsvColumn, datedFilename, downloadCsv } from '../../shared/utils/csv-export';

const PAGE_SIZE = 20;

type StatusFilter = 'all' | PaymentStatus;

const KIND_LABELS: Record<PaymentKind, string> = {
  module: 'Single module',
  bundle: 'Module bundle',
  monthly: '1 month access',
  quarterly: '3 months access',
  annual: '1 year access',
};

@Component({
  selector: 'app-payments-list',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule, NgSelectComponent, TablePagination],
  templateUrl: './payments-list.html',
  styleUrl: './payments-list.scss',
})
export class PaymentsList implements OnInit {
  private trainerService = inject(TrainerService);

  readonly payments = signal<AdminPayment[]>([]);
  readonly loading = signal(true);

  readonly statusFilterOptions = [
    { value: 'all', label: 'All statuses' },
    { value: 'success', label: '✓ Success' },
    { value: 'pending', label: '⏳ Pending' },
    { value: 'failed', label: '✕ Failed' },
  ];

  readonly searchTerm = signal('');
  readonly statusFilter = signal<StatusFilter>('all');
  readonly fromDate = signal('');
  readonly toDate = signal('');

  readonly filteredPayments = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const status = this.statusFilter();
    const from = this.fromDate() ? new Date(this.fromDate()) : null;
    const to = this.toDate() ? new Date(this.toDate() + 'T23:59:59') : null;

    return this.payments().filter((p) => {
      if (term) {
        const haystack = `${p.student?.firstName ?? ''} ${p.student?.lastName ?? ''} ${p.student?.email ?? ''} ${p.moduleTitle ?? ''} ${p.reference}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      if (status !== 'all' && p.status !== status) return false;
      if (from || to) {
        const created = new Date(p.createdAt);
        if (from && created < from) return false;
        if (to && created > to) return false;
      }
      return true;
    });
  });

  /** Revenue only ever counts successful payments — pending/failed never collected. */
  readonly totalRevenuePesewas = computed(() =>
    this.filteredPayments()
      .filter((p) => p.status === 'success')
      .reduce((sum, p) => sum + p.amountPesewas, 0)
  );

  readonly successCount = computed(() => this.filteredPayments().filter((p) => p.status === 'success').length);

  readonly page = signal(1);
  readonly pageSize = PAGE_SIZE;

  readonly pagedPayments = computed(() => {
    const start = (this.page() - 1) * PAGE_SIZE;
    return this.filteredPayments().slice(start, start + PAGE_SIZE);
  });

  /** Row number continuous across pages, so page 2 starts at 21 rather than
   *  restarting at 1 — matching the "Showing 21-38" summary under the table. */
  rowNumber(indexOnPage: number): number {
    return (this.page() - 1) * PAGE_SIZE + indexOnPage + 1;
  }

  setPage(page: number): void {
    this.page.set(page);
  }

  /** Any filter change has to send you back to page 1 — otherwise narrowing
   *  the results while on a later page leaves you staring at an empty table
   *  that still says there are matches. */
  private resetPage(): void {
    this.page.set(1);
  }

  ngOnInit(): void {
    this.trainerService.getPayments().subscribe((payments) => {
      this.payments.set(payments);
      this.loading.set(false);
    });
  }

  updateSearch(value: string): void {
    this.searchTerm.set(value);
    this.resetPage();
  }

  setStatusFilter(value: StatusFilter): void {
    this.statusFilter.set(value);
    this.resetPage();
  }

  updateFromDate(value: string): void {
    this.fromDate.set(value);
    this.resetPage();
  }

  updateToDate(value: string): void {
    this.toDate.set(value);
    this.resetPage();
  }

  amountLabel(payment: AdminPayment): string {
    return `${payment.currency} ${(payment.amountPesewas / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
  }

  dateLabel(value: string | null): string {
    if (!value) return '—';
    return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  channelLabel(payment: AdminPayment): string {
    if (payment.channel === 'card') return 'Card / Paystack';
    if (payment.channel === 'manual') return 'Recorded by admin';
    const providerLabels: Record<string, string> = { mtn: 'MTN MoMo', vod: 'Telecel Cash', atl: 'AirtelTigo Money' };
    return providerLabels[payment.provider ?? ''] ?? 'Mobile Money';
  }

  /** What the payment bought. A subscription has no module at all, so showing
   *  `moduleTitle` alone left those rows with an empty cell. */
  purchaseLabel(payment: AdminPayment): string {
    if (payment.kind === 'module') return payment.moduleTitle ?? 'Single module';
    return KIND_LABELS[payment.kind] ?? payment.kind;
  }

  /** The full filtered result, not just the page on screen — see csv-export. */
  exportCsv(): void {
    const columns: CsvColumn<AdminPayment>[] = [
      { header: 'Student', value: (p) => (p.student ? `${p.student.firstName} ${p.student.lastName}` : 'Unknown student') },
      { header: 'Email', value: (p) => p.student?.email ?? '' },
      { header: 'Paid for', value: (p) => this.purchaseLabel(p) },
      { header: 'Plan', value: (p) => KIND_LABELS[p.kind] ?? p.kind },
      // Raw numeric amount in GHS: a spreadsheet can sum this column, which it
      // can't do with the "GHS 399.00" string the table shows.
      { header: 'Amount (GHS)', value: (p) => (p.amountPesewas / 100).toFixed(2) },
      { header: 'Method', value: (p) => this.channelLabel(p) },
      { header: 'Status', value: (p) => p.status },
      { header: 'Date', value: (p) => this.dateLabel(p.paidAt ?? p.createdAt) },
      { header: 'Access expires', value: (p) => this.dateLabel(p.expiresAt) },
      { header: 'Reference', value: (p) => p.reference },
      { header: 'Recorded by', value: (p) => (p.recordedBy ? `${p.recordedBy.firstName} ${p.recordedBy.lastName}` : '') },
      { header: 'Note', value: (p) => p.note ?? '' },
    ];
    downloadCsv(datedFilename('shana-payments'), columns, this.filteredPayments());
  }
}
