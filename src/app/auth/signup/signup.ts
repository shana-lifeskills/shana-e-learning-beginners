import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AbstractControl, ReactiveFormsModule, FormBuilder, ValidationErrors, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { FriendlyAlert } from '../../shared/components/friendly-alert/friendly-alert';
import { AuthHero } from '../../shared/components/auth-hero/auth-hero';
import { AccountType, AccountTypePicker } from '../../shared/components/account-type-picker/account-type-picker';
import { ROLE_HOME_PATH } from '../../core/models/user.model';
import { calculateAge, deriveAgeGroup } from '../age-group';

/** A real, past date that puts the child in the 3–17 range the programme is
 *  built for — a typo'd year is otherwise silently accepted and decides the
 *  wrong tier. */
function dateOfBirthValidator(control: AbstractControl): ValidationErrors | null {
  const value = (control.value ?? '').trim();
  if (!value) return null;
  const age = calculateAge(value);
  if (age === null) return { dateOfBirth: true };
  if (age < 3 || age > 17) return { ageRange: true };
  return null;
}

@Component({
  selector: 'app-signup',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, FriendlyAlert, AuthHero],
  templateUrl: './signup.html',
  styleUrl: './signup.scss',
})
export class Signup {
  private fb = inject(FormBuilder);
  private auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  readonly errorMessage = signal('');
  readonly submitting = signal(false);
  readonly showPassword = signal(false);
  /** Beginner/Advanced is no longer chosen by hand — it's derived from the
   *  date of birth below. This only drives which illustration the hero shows
   *  and which tab the "Sign in" link lands on, and follows the derived tier
   *  as soon as there is one. */
  readonly accountType = computed<AccountType>(() => this.derivedAgeGroup() ?? this.initialAccountType());
  private readonly initialAccountType = signal<AccountType>('beginner');

  readonly form = this.fb.nonNullable.group({
    fullName: ['', [Validators.required, Validators.minLength(2)]],
    // Date of birth stays on signup even though the rest of the child's
    // details moved to onboarding: it decides Beginner vs Advanced, and the
    // tier has to be settled before checkout because it decides what's on
    // sale. Everything else can wait until after they've paid.
    dateOfBirth: ['', [Validators.required, dateOfBirthValidator]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(4)]],
  });

  /** The date control's value as a signal, so the derived tier recomputes as
   *  the parent types rather than only on submit. */
  private readonly dateOfBirthValue = signal('');

  constructor() {
    this.form.controls.dateOfBirth.valueChanges.subscribe((value) => this.dateOfBirthValue.set(value ?? ''));

    const queryType = this.route.snapshot.queryParamMap.get('accountType');
    if (queryType === 'beginner' || queryType === 'advanced') {
      this.initialAccountType.set(queryType);
    }
  }

  togglePasswordVisibility(): void {
    this.showPassword.update((show) => !show);
  }

  /** The tier the entered date of birth puts the child in — null until a
   *  valid in-range date is typed. Shown back to the parent so the choice is
   *  visible rather than silent. */
  readonly derivedAgeGroup = computed(() => {
    const dob = this.dateOfBirthValue();
    if (!dob) return null;
    const age = calculateAge(dob);
    return age !== null && age >= 3 && age <= 17 ? deriveAgeGroup(age) : null;
  });

  submit(): void {
    if (this.form.invalid) {
      this.errorMessage.set("Almost there! Let's fill in every box first.");
      this.form.markAllAsTouched();
      return;
    }

    this.errorMessage.set('');
    this.submitting.set(true);

    const { fullName, dateOfBirth, email, password } = this.form.getRawValue();
    const [firstName, ...rest] = fullName.trim().split(/\s+/);
    // A single-word name leaves nothing for the surname, and the backend
    // requires one. Onboarding asks for the full legal name properly; this
    // only has to be non-empty until then.
    const lastName = rest.join(' ') || firstName;
    this.auth
      .register({
        firstName,
        lastName,
        email,
        password,
        role: 'student',
        dateOfBirth,
        ageGroup: this.derivedAgeGroup() ?? 'beginner',
      })
      .subscribe({
        next: (user) => {
          this.submitting.set(false);
          this.router.navigate([ROLE_HOME_PATH[user.role]]);
        },
        error: (err: Error) => {
          this.submitting.set(false);
          this.errorMessage.set(err.message);
        },
      });
  }

  friendlyFieldMessage(field: 'fullName' | 'dateOfBirth' | 'email' | 'password'): string | null {
    const control = this.form.controls[field];
    if (!control.touched || control.valid) return null;

    switch (field) {
      case 'fullName':
        return 'This one needs at least 2 letters.';
      case 'dateOfBirth':
        return control.hasError('ageRange')
          ? 'Shana is for children aged 3 to 17 right now.'
          : 'Please pick the date they were born.';
      case 'email':
        return 'That email doesn’t look quite right yet.';
      case 'password':
        return 'Passwords need at least 4 characters.';
    }
  }
}
