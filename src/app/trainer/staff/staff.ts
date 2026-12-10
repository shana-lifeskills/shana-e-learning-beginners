import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { AuthService } from '../../core/services/auth.service';
import {
  CreateStaffPayload,
  StaffCredentials,
  StaffMember,
  StaffRole,
  StaffService,
} from '../../core/services/staff.service';

const ROLE_LABELS: Record<StaffRole, string> = { admin: 'Admin', instructor: 'Trainer' };

/** The role cards in the create form — copy lives here so the template
 *  stays a layout, not a place where role meanings are re-described. */
const ROLE_CHOICES: { role: StaffRole; label: string; blurb: string }[] = [
  { role: 'instructor', label: 'Trainer', blurb: 'Reviews submissions and tracks progress.' },
  { role: 'admin', label: 'Admin', blurb: 'Also manages plans, prices and staff.' },
];

type RoleFilter = 'all' | StaffRole;

function emptyDraft(): CreateStaffPayload {
  return { firstName: '', lastName: '', email: '', role: 'instructor' };
}

/**
 * Staff back office. Creating an account here replaces running
 * scripts/create-staff.js against production.
 *
 * The temporary password is shown in a panel that has to be dismissed
 * deliberately, because it cannot be retrieved afterwards — it is hashed on
 * save, and the only alternative is issuing a new one. Closing it is the
 * admin confirming they have passed it on.
 */
@Component({
  selector: 'app-staff-admin',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './staff.html',
  styleUrl: './staff.scss',
})
export class StaffAdmin {
  private staffService = inject(StaffService);
  private auth = inject(AuthService);

  readonly staff = signal<StaffMember[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);

  readonly showForm = signal(false);
  readonly draft = signal<CreateStaffPayload>(emptyDraft());
  readonly saving = signal(false);

  /** Set after a create or a reset; the one chance to read the password. */
  readonly credentials = signal<StaffCredentials | null>(null);
  readonly copied = signal(false);

  /** Which row has a request in flight, so only that row's buttons disable. */
  readonly busyId = signal<string | null>(null);

  readonly search = signal('');
  readonly roleFilter = signal<RoleFilter>('all');

  readonly roleChoices = ROLE_CHOICES;
  readonly roles: StaffRole[] = ['instructor', 'admin'];
  readonly roleLabel = (role: StaffRole) => ROLE_LABELS[role];

  readonly myId = computed(() => this.auth.currentUser()?.id ?? null);

  readonly totalStaff = computed(() => this.staff().length);
  readonly adminCount = computed(() => this.staff().filter((s) => s.isActive && s.role === 'admin').length);
  readonly trainerCount = computed(() => this.staff().filter((s) => s.isActive && s.role === 'instructor').length);
  readonly inactiveCount = computed(() => this.staff().filter((s) => !s.isActive).length);

  /** Active first, then by name — a deactivated account is reference material,
   *  not something an admin is looking for when they open this page. */
  readonly visibleStaff = computed(() => {
    const term = this.search().trim().toLowerCase();
    const role = this.roleFilter();
    return this.staff()
      .filter((s) => (role === 'all' ? true : s.role === role))
      .filter((s) =>
        term.length === 0
          ? true
          : `${s.firstName} ${s.lastName} ${s.email}`.toLowerCase().includes(term)
      )
      .sort((a, b) => {
        if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
        return `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
      });
  });

  /** Mirrors the backend guard so the button is disabled rather than the
   *  click returning an error the admin has to read. */
  readonly lastActiveAdmin = (member: StaffMember) =>
    member.isActive && member.role === 'admin' && this.adminCount() <= 1;

  readonly canSubmit = computed(() => {
    const d = this.draft();
    return (
      !this.saving() &&
      d.firstName.trim().length > 0 &&
      d.lastName.trim().length > 0 &&
      /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim())
    );
  });

  constructor() {
    this.load();
  }

  initials(member: StaffMember): string {
    return `${member.firstName.charAt(0)}${member.lastName.charAt(0)}`.toUpperCase();
  }

  load(): void {
    this.loading.set(true);
    this.staffService.list().subscribe({
      next: (rows) => {
        this.staff.set(rows);
        this.loading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.error.set(this.message(err, "We couldn't load the staff list."));
        this.loading.set(false);
      },
    });
  }

  openForm(): void {
    this.draft.set(emptyDraft());
    this.error.set(null);
    this.showForm.set(true);
  }

  closeForm(): void {
    this.showForm.set(false);
  }

  updateDraft(field: keyof CreateStaffPayload, value: string): void {
    this.draft.update((d) => ({ ...d, [field]: value }));
  }

  chooseRole(role: StaffRole): void {
    this.draft.update((d) => ({ ...d, role }));
  }

  create(): void {
    if (!this.canSubmit()) return;
    const d = this.draft();
    this.saving.set(true);
    this.error.set(null);

    this.staffService
      .create({
        firstName: d.firstName.trim(),
        lastName: d.lastName.trim(),
        email: d.email.trim().toLowerCase(),
        role: d.role,
      })
      .subscribe({
        next: (result) => {
          this.saving.set(false);
          this.showForm.set(false);
          this.credentials.set(result);
          this.copied.set(false);
          this.load();
        },
        error: (err: HttpErrorResponse) => {
          this.saving.set(false);
          this.error.set(this.message(err, "We couldn't create that account."));
        },
      });
  }

  setRole(member: StaffMember, role: StaffRole): void {
    if (member.role === role) return;
    this.patch(member, { role });
  }

  setActive(member: StaffMember, isActive: boolean): void {
    this.patch(member, { isActive });
  }

  resetPassword(member: StaffMember): void {
    this.busyId.set(member.id);
    this.error.set(null);
    this.staffService.resetPassword(member.id).subscribe({
      next: (result) => {
        this.busyId.set(null);
        this.credentials.set(result);
        this.copied.set(false);
        this.load();
      },
      error: (err: HttpErrorResponse) => {
        this.busyId.set(null);
        this.error.set(this.message(err, "We couldn't reset that password."));
      },
    });
  }

  dismissCredentials(): void {
    this.credentials.set(null);
  }

  async copyPassword(): Promise<void> {
    const pw = this.credentials()?.tempPassword;
    if (!pw) return;
    try {
      await navigator.clipboard.writeText(pw);
      this.copied.set(true);
    } catch {
      // Clipboard access is refused in some browsers and over plain http;
      // the password is on screen either way, so this is not an error worth
      // interrupting the admin for.
      this.copied.set(false);
    }
  }

  private patch(member: StaffMember, changes: Partial<StaffMember>): void {
    this.busyId.set(member.id);
    this.error.set(null);
    this.staffService.update(member.id, changes).subscribe({
      next: (updated) => {
        this.busyId.set(null);
        this.staff.update((rows) => rows.map((r) => (r.id === updated.id ? updated : r)));
        this.notice.set(`${updated.firstName} ${updated.lastName} updated.`);
      },
      error: (err: HttpErrorResponse) => {
        this.busyId.set(null);
        this.error.set(this.message(err, "We couldn't save that change."));
      },
    });
  }

  private message(err: HttpErrorResponse, fallback: string): string {
    return (err?.error?.message as string | undefined) ?? fallback;
  }
}
