import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgSelectComponent } from '@ng-select/ng-select';
import { StudentOverview, StudentModuleRow, StudentRegistration, TrainerService } from '../../core/services/trainer.service';
import { AuthService } from '../../core/services/auth.service';
import { AVATAR_EMOJI } from '../../shared/avatar-emoji';
import { CsvColumn, datedFilename, downloadCsv } from '../../shared/utils/csv-export';

type StatusFilter = 'all' | StudentModuleRow['status'];

const STATUS_LABELS: Record<StudentModuleRow['status'], string> = {
  'not-started': 'Not started',
  'in-progress': 'In progress',
  completed: 'Completed',
};

const PROGRAM_LABELS: Record<string, string> = {
  'soft-skills': 'Soft Skills',
  'tech-skills': 'Tech Skills',
  'language-skills': 'Language Skills',
  'personal-coaching': 'Personal Coaching',
};

const HEAR_ABOUT_LABELS: Record<string, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
  'family-friend': 'Family or friend',
  other: 'Other',
};

const SUBSCRIPTION_LABELS: Record<string, string> = {
  cancelled: 'Cancelled',
  active: 'Active',
  grace: 'Just expired — read-only',
  expired: 'Expired',
  none: 'No subscription',
};

/**
 * One student's standing, for staff on either portal.
 *
 * The question this exists to answer is the third number: how much a student
 * has paid for and not yet done. Paid-for and completed on their own don't
 * say who needs chasing.
 */
@Component({
  selector: 'app-student-detail',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule, NgSelectComponent],
  templateUrl: './student-detail.html',
  styleUrl: './student-detail.scss',
})
export class StudentDetail implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private trainerService = inject(TrainerService);
  private auth = inject(AuthService);

  readonly overview = signal<StudentOverview | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly statusFilter = signal<StatusFilter>('all');
  readonly avatarEmoji = AVATAR_EMOJI;
  readonly statusLabels = STATUS_LABELS;

  /** Admins came from /admin/students; trainers from the coach dashboard.
   *  One component, so the back link has to follow whoever is looking. */
  readonly backLink = computed(() => (this.auth.currentUser()?.role === 'coach' ? '/coach' : '/admin/students'));

  /** True only while the print dialog is being prepared. */
  readonly printing = signal(false);

  readonly visibleModules = computed(() => {
    const data = this.overview();
    if (!data) return [];
    // The status filter is a convenience for reading the page on screen. A
    // printed report gets handed to someone who can't see what was filtered
    // out, so it always carries the full list.
    const filter = this.printing() ? 'all' : this.statusFilter();
    return filter === 'all' ? data.modules : data.modules.filter((m) => m.status === filter);
  });

  /** Share of paid-for modules finished — 0 when nothing has been bought,
   *  rather than a division by zero. */
  readonly completionPercent = computed(() => {
    const counts = this.overview()?.counts;
    if (!counts || counts.paidFor === 0) return 0;
    return Math.round((counts.completed / counts.paidFor) * 100);
  });

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.router.navigate([this.backLink()]);
      return;
    }

    this.trainerService.getStudentOverview(id).subscribe({
      next: (overview) => {
        this.overview.set(overview);
        this.loading.set(false);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(this.failureMessage(err));
      },
    });
  }

  /** Built from the counts so each option carries its own tally. */
  statusFilterOptions(counts: StudentOverview['counts']): { value: StatusFilter; label: string }[] {
    return [
      { value: 'all', label: `All ${counts.paidFor} paid modules` },
      { value: 'completed', label: `✓ Completed (${counts.completed})` },
      { value: 'in-progress', label: `▶ In progress (${counts.inProgress})` },
      { value: 'not-started', label: `○ Not opened (${counts.notStarted})` },
    ];
  }

  setStatusFilter(value: string): void {
    this.statusFilter.set(value as StatusFilter);
  }

  subscriptionLabel(state: string): string {
    return SUBSCRIPTION_LABELS[state] ?? state;
  }

  dateLabel(value: string | null): string {
    if (!value) return '—';
    return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  /** How the family found Shana, in words rather than slugs. */
  hearAboutLabel(profile: StudentRegistration): string {
    const named = (profile.howDidYouHear ?? []).map((id) => HEAR_ABOUT_LABELS[id] ?? id);
    if (profile.howDidYouHearOther) named.push(profile.howDidYouHearOther);
    return named.length ? named.join(', ') : '—';
  }

  programLabel(profile: StudentRegistration): string {
    return PROGRAM_LABELS[profile.enrolProgram] ?? profile.enrolProgram;
  }

  genderLabel(profile: StudentRegistration): string {
    return profile.gender === 'female' ? 'Female' : profile.gender === 'male' ? 'Male' : profile.gender;
  }

  /** The registration details as a one-row CSV — what a trainer wants when
   *  they need a parent's number off a laptop that isn't theirs. */
  exportRegistration(): void {
    const data = this.overview();
    const profile = data?.profile;
    if (!data || !profile) return;

    const columns: CsvColumn<StudentRegistration>[] = [
      { header: 'First name', value: () => data.student.firstName },
      { header: 'Middle name', value: (p) => p.middleName ?? '' },
      { header: 'Surname', value: () => data.student.lastName },
      { header: 'Preferred name', value: (p) => p.preferredName ?? '' },
      { header: 'Gender', value: (p) => this.genderLabel(p) },
      { header: 'Date of birth', value: (p) => this.dateLabel(p.dateOfBirth) },
      { header: 'Age', value: (p) => p.age },
      { header: 'School', value: (p) => p.school },
      { header: 'Grade/Class', value: (p) => p.gradeClass },
      { header: 'Country', value: (p) => p.country },
      { header: 'Parent/Guardian', value: (p) => p.parentGuardianName },
      { header: 'Phone', value: (p) => p.parentPhone },
      { header: 'WhatsApp', value: (p) => p.parentWhatsapp },
      { header: 'Email', value: () => data.student.email },
      { header: 'Programme', value: (p) => this.programLabel(p) },
      { header: 'Heard about us via', value: (p) => this.hearAboutLabel(p) },
      { header: 'Growth areas', value: (p) => p.growthAreas },
      { header: 'Desired skills', value: (p) => p.desiredSkills },
      { header: 'Terms accepted', value: (p) => this.dateLabel(p.termsAcceptedAt) },
      { header: 'Registered', value: (p) => this.dateLabel(p.submittedAt) },
    ];
    const name = `${data.student.firstName}-${data.student.lastName}`.toLowerCase().replace(/[^a-z0-9-]/g, '');
    downloadCsv(datedFilename(`shana-${name}-registration`), columns, [profile]);
  }

  /** Today's date for the printed letterhead. */
  readonly printedOn = computed(() =>
    new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  );

  /**
   * Hands the page to the browser's print dialog, where "Save as PDF" is the
   * destination.
   *
   * Deliberately not html2canvas/jsPDF: this page styles its tiles and badges
   * with color-mix(), which canvas rasterisers don't support, so those would
   * print with the wrong colours — and as a bitmap, with unselectable, fuzzy
   * text. Printing uses the real stylesheet, so the sheet matches the screen
   * and the text stays vector.
   */
  printPage(): void {
    this.printing.set(true);

    const restore = () => {
      this.printing.set(false);
      window.removeEventListener('afterprint', restore);
    };
    // Fires on cancel as well as on save, so the screen filter always comes
    // back rather than being silently cleared.
    window.addEventListener('afterprint', restore);

    // window.print() blocks the thread, so the full list has to be painted
    // before it's called — a timeout lets Angular flush the change first.
    setTimeout(() => window.print(), 0);
  }

  exportCsv(): void {
    const data = this.overview();
    if (!data) return;
    const columns: CsvColumn<StudentModuleRow>[] = [
      { header: 'Module', value: (m) => m.title },
      { header: 'Track', value: (m) => m.trackName ?? '' },
      { header: 'Status', value: (m) => STATUS_LABELS[m.status] },
    ];
    const name = `${data.student.firstName}-${data.student.lastName}`.toLowerCase().replace(/[^a-z0-9-]/g, '');
    downloadCsv(datedFilename(`shana-${name}-modules`), columns, this.visibleModules());
  }

  private failureMessage(err: unknown): string {
    const { status, error } = (err ?? {}) as { status?: number; error?: { message?: string } };
    if (error?.message) return error.message;
    if (status === 404) return 'That student could not be found.';
    if (status === 0) return 'Could not reach the server. Check that the backend is running.';
    return `Could not load this student (error ${status ?? 'unknown'}).`;
  }
}
