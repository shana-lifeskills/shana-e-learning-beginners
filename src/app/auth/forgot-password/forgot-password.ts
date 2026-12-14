import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

/**
 * Asks for a reset link.
 *
 * The confirmation never says whether the address had an account, matching
 * the API: a form that answers "no account with that email" is a way to
 * test which of a list of children's addresses are registered here.
 */
@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './forgot-password.html',
  styleUrl: './forgot-password.scss',
})
export class ForgotPassword {
  private auth = inject(AuthService);

  email = '';
  readonly sending = signal(false);
  readonly sent = signal(false);
  readonly message = signal('');
  readonly error = signal<string | null>(null);

  readonly canSubmit = computed(
    () => !this.sending() && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(this.email.trim())
  );

  submit(): void {
    if (!this.canSubmit()) return;
    this.sending.set(true);
    this.error.set(null);

    this.auth.requestPasswordReset(this.email).subscribe({
      next: (message) => {
        this.sending.set(false);
        this.message.set(message);
        this.sent.set(true);
      },
      error: (err: Error) => {
        this.sending.set(false);
        this.error.set(err.message);
      },
    });
  }
}
