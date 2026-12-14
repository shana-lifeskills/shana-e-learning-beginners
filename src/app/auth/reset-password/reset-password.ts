import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

/**
 * Sets a new password from an emailed link.
 *
 * No session is issued on success: using the link proves someone can read
 * the inbox, not that they are at a device the owner trusts. They sign in
 * with the new password like anyone else.
 */
@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './reset-password.html',
  styleUrl: './reset-password.scss',
})
export class ResetPassword {
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  readonly token = this.route.snapshot.queryParamMap.get('token') ?? '';
  readonly hasToken = computed(() => this.token.length > 0);

  newPassword = '';
  confirmPassword = '';

  readonly saving = signal(false);
  readonly done = signal(false);
  readonly error = signal<string | null>(null);

  /** Mirrors the backend rule so a failure shows before a round-trip. */
  readonly problem = computed(() => {
    const v = this.newPassword;
    if (!v) return null;
    if (v.length < 8) return 'At least 8 characters';
    if (!/[A-Za-z]/.test(v)) return 'Needs at least one letter';
    if (!/[0-9]/.test(v)) return 'Needs at least one number';
    return null;
  });

  readonly mismatch = computed(
    () => this.confirmPassword.length > 0 && this.newPassword !== this.confirmPassword
  );

  readonly canSubmit = computed(
    () =>
      !this.saving() &&
      this.hasToken() &&
      this.newPassword.length > 0 &&
      !this.problem() &&
      !this.mismatch()
  );

  submit(): void {
    if (!this.canSubmit()) return;
    this.saving.set(true);
    this.error.set(null);

    this.auth.resetPassword(this.token, this.newPassword).subscribe({
      next: () => {
        this.saving.set(false);
        this.done.set(true);
      },
      error: (err: Error) => {
        this.saving.set(false);
        this.error.set(err.message);
      },
    });
  }

  goToLogin(): void {
    this.router.navigate(['/login']);
  }
}
