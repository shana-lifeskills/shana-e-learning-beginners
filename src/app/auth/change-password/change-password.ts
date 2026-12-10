import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ROLE_HOME_PATH } from '../../core/models/user.model';

/**
 * Where a staff member lands the first time they sign in, holding the
 * temporary password the admin who created them has seen.
 *
 * Deliberately offers no way out but finishing: the API refuses every other
 * route while mustChangePassword is set, so a "skip" button would only
 * produce a confusing dead end. Signing out is the one alternative.
 */
@Component({
  selector: 'app-change-password',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './change-password.html',
  styleUrl: './change-password.scss',
})
export class ChangePassword {
  private auth = inject(AuthService);
  private router = inject(Router);

  readonly user = this.auth.currentUser;
  /** Forced on a temporary password; optional if they came here by choice. */
  readonly forced = computed(() => this.user()?.mustChangePassword ?? false);

  currentPassword = '';
  newPassword = '';
  confirmPassword = '';

  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly done = signal(false);

  /** Mirrors the backend's rule (validatePassword) so the failure is shown
   *  before a round-trip, not after. */
  readonly newPasswordProblem = computed(() => {
    const v = this.newPassword;
    if (!v) return null;
    if (v.length < 8) return 'At least 8 characters';
    if (!/[A-Za-z]/.test(v)) return 'Needs at least one letter';
    if (!/[0-9]/.test(v)) return 'Needs at least one number';
    if (v === this.currentPassword) return 'Must be different from your current password';
    return null;
  });

  readonly mismatch = computed(
    () => this.confirmPassword.length > 0 && this.newPassword !== this.confirmPassword
  );

  readonly canSubmit = computed(
    () =>
      !this.saving() &&
      this.currentPassword.length > 0 &&
      this.newPassword.length > 0 &&
      !this.newPasswordProblem() &&
      !this.mismatch()
  );

  submit(): void {
    if (!this.canSubmit()) return;
    this.saving.set(true);
    this.error.set(null);

    this.auth.changePassword(this.currentPassword, this.newPassword).subscribe({
      next: (user) => {
        this.saving.set(false);
        this.done.set(true);
        // Straight on rather than making them find the way themselves —
        // they came here to be let in, not to read a success message.
        this.router.navigate([ROLE_HOME_PATH[user.role]]);
      },
      error: (err: Error) => {
        this.saving.set(false);
        this.error.set(err.message);
      },
    });
  }

  signOut(): void {
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}
