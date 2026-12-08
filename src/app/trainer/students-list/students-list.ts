import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgSelectComponent } from '@ng-select/ng-select';
import { TrainerService } from '../../core/services/trainer.service';
import { Student } from '../../core/models/user.model';
import { AVATAR_EMOJI } from '../../shared/avatar-emoji';
import { TablePagination } from '../../shared/components/table-pagination/table-pagination';
import { ManualUnlockModal } from '../manual-unlock-modal/manual-unlock-modal';
import { CsvColumn, datedFilename, downloadCsv } from '../../shared/utils/csv-export';

const PAGE_SIZE = 20;

type PaymentFilter = 'all' | 'paid' | 'unpaid';
type TypeFilter = 'all' | 'beginner' | 'advanced';

@Component({
  selector: 'app-students-list',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule, NgSelectComponent, TablePagination, ManualUnlockModal],
  templateUrl: './students-list.html',
  styleUrl: './students-list.scss',
})
export class StudentsList implements OnInit {
  private trainerService = inject(TrainerService);
  private router = inject(Router);

  readonly students = signal<Student[]>([]);
  readonly loading = signal(true);
  readonly avatarEmoji = AVATAR_EMOJI;

  /** ng-select takes its options as data rather than <option> markup. */
  readonly paymentFilterOptions = [
    { value: 'all', label: 'All subscription states' },
    { value: 'paid', label: '✓ Subscribed' },
    { value: 'unpaid', label: '⏳ Not subscribed' },
  ];
  readonly typeFilterOptions = [
    { value: 'all', label: 'All types' },
    { value: 'beginner', label: 'Beginner' },
    { value: 'advanced', label: 'Advanced' },
  ];

  readonly searchTerm = signal('');
  readonly paymentFilter = signal<PaymentFilter>('all');
  readonly typeFilter = signal<TypeFilter>('all');

  readonly filteredStudents = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const payment = this.paymentFilter();
    const type = this.typeFilter();

    return this.students().filter((s) => {
      if (term) {
        const haystack = `${s.firstName} ${s.lastName} ${s.email}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      // "Paid" now means a live subscription rather than "paid at some point":
      // staff are asking who is covered today, not who once bought something.
      const subscribed = s.subscription?.state === 'active' || s.subscription?.state === 'grace';
      if (payment === 'paid' && !subscribed) return false;
      if (payment === 'unpaid' && subscribed) return false;
      if (type !== 'all' && s.ageGroup !== type) return false;
      return true;
    });
  });

  readonly page = signal(1);
  readonly pageSize = PAGE_SIZE;

  readonly pagedStudents = computed(() => {
    const start = (this.page() - 1) * PAGE_SIZE;
    return this.filteredStudents().slice(start, start + PAGE_SIZE);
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
    this.trainerService.getStudents().subscribe((students) => {
      // Most recently created first, so a freshly signed-up student is
      // immediately visible at the top instead of buried alphabetically.
      const sorted = [...students].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      this.students.set(sorted);
      this.loading.set(false);
    });
  }

  updateSearch(value: string): void {
    this.searchTerm.set(value);
    this.resetPage();
  }

  setPaymentFilter(value: PaymentFilter): void {
    this.paymentFilter.set(value);
    this.resetPage();
  }

  setTypeFilter(value: TypeFilter): void {
    this.typeFilter.set(value);
    this.resetPage();
  }

  /** Takes anything with a `createdAt`, so the same short date format serves
   *  both the Joined column and a subscription's expiry. */
  joinedLabel(student: { createdAt: string }): string {
    if (!student.createdAt) return '—';
    return new Date(student.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  /** The student whose offline payment is being recorded, or null when the
   *  modal is closed. */
  readonly unlockingStudent = signal<Student | null>(null);

  /** The whole row opens the student. The name is still a real link inside
   *  it, so middle-click and "open in new tab" keep working — a row handler
   *  alone would quietly break both. */
  openStudent(studentId: string): void {
    this.router.navigate(['/admin/students', studentId]);
  }

  openUnlock(student: Student): void {
    this.unlockingStudent.set(student);
  }

  closeUnlock(): void {
    this.unlockingStudent.set(null);
  }

  /** The row's "No payment yet" badge is stale the moment an unlock is
   *  recorded, so the list is re-read rather than patched locally. */
  onUnlockRecorded(): void {
    this.trainerService.getStudents().subscribe((students) => {
      const sorted = [...students].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      this.students.set(sorted);
    });
  }

  /** The full filtered result, not just the page on screen — see csv-export. */
  exportCsv(): void {
    const columns: CsvColumn<Student>[] = [
      { header: 'First name', value: (s) => s.firstName },
      { header: 'Last name', value: (s) => s.lastName },
      { header: 'Email', value: (s) => s.email },
      { header: 'Type', value: (s) => (s.ageGroup === 'advanced' ? 'Advanced' : 'Beginner') },
      { header: 'Subscription', value: (s) => s.subscription?.name ?? '' },
      { header: 'Subscription state', value: (s) => s.subscription?.state ?? 'none' },
      { header: 'Access until', value: (s) => (s.subscription ? this.joinedLabel({ createdAt: s.subscription.expiresAt }) : '') },
      { header: 'Has ever paid', value: (s) => (s.hasPaid ? 'Yes' : 'No') },
      { header: 'Email verified', value: (s) => (s.emailVerified ? 'Yes' : 'No') },
      { header: 'Day streak', value: (s) => s.streakCount },
      { header: 'Joined', value: (s) => this.joinedLabel(s) },
    ];
    downloadCsv(datedFilename('shana-students'), columns, this.filteredStudents());
  }
}
