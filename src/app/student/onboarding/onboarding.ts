import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SidekickService } from '../../core/services/sidekick.service';
import { FriendlyAlert } from '../../shared/components/friendly-alert/friendly-alert';
import { AgeGroup, ROLE_HOME_PATH, Student } from '../../core/models/user.model';
import { calculateAge, deriveAgeGroup } from '../../auth/age-group';

const STEP_LABELS = ["Child's Info", 'Parent/Guardian', 'Program Interest', 'Tell Us More', 'Terms & Submit'] as const;

/** 10 digits starting with 0 (e.g. 0244090168), or the same number with
 *  the 233 country code in place of the leading 0 (12 digits) — no '+',
 *  no spaces. Mirrors the backend's isValidGhanaPhone exactly. */
const GHANA_PHONE_REGEX = /^(0\d{9}|233\d{9})$/;

function ghanaPhoneValidator(control: AbstractControl): ValidationErrors | null {
  const value = (control.value ?? '').trim();
  if (!value) return null; // required validator reports emptiness separately
  return GHANA_PHONE_REGEX.test(value) ? null : { ghanaPhone: true };
}

/** Angular's built-in Validators.email doesn't require a dot in the domain
 *  (e.g. "a@gmai" passes it) — this mirrors the backend's stricter
 *  isValidEmail regex instead, so both sides agree on what's valid. */
const STRICT_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function strictEmailValidator(control: AbstractControl): ValidationErrors | null {
  const value = (control.value ?? '').trim();
  if (!value) return null;
  return STRICT_EMAIL_REGEX.test(value) ? null : { email: true };
}

const HEAR_ABOUT_OPTIONS: { id: string; label: string }[] = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'family-friend', label: 'Family/Friend' },
  { id: 'other', label: 'Other' },
];

// Tech Skills, Language Skills, and Personal Coaching aren't built yet — only
// Soft Skills has real curriculum content, so it's the only program offered
// at signup for now. Re-add the others here once their content exists.
const ENROL_PROGRAMS: { id: string; label: string; description: string }[] = [
  { id: 'soft-skills', label: 'Soft Skills', description: 'Confidence, public speaking, empathy, integrity, etc.' },
];

/**
 * The child-registration form (child info, parent/guardian contact, program
 * interest, needs assessment, terms), collected *after* the student's first
 * payment rather than at signup — signup asks only for a name, email,
 * password and date of birth, so nobody fills in a long form before they've
 * decided to buy anything.
 *
 * It no longer creates the account, so there are no email/password fields
 * here; it completes the profile of whoever is already signed in. Name and
 * date of birth are prefilled from what signup captured.
 */
@Component({
  selector: 'app-onboarding',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FriendlyAlert],
  templateUrl: './onboarding.html',
  styleUrl: './onboarding.scss',
})
export class Onboarding {
  private fb = inject(FormBuilder);
  private auth = inject(AuthService);
  private router = inject(Router);
  private sidekick = inject(SidekickService);

  readonly stepLabels = STEP_LABELS;
  readonly hearAboutOptions = HEAR_ABOUT_OPTIONS;
  readonly enrolPrograms = ENROL_PROGRAMS;

  readonly currentStep = signal(0);
  readonly submitting = signal(false);
  readonly errorMessage = signal('');
  readonly selectedHearAbout = signal<Set<string>>(new Set());

  readonly form = this.fb.nonNullable.group({
    // Step 0 — Child's Information
    firstName: ['', [Validators.required, Validators.minLength(2)]],
    middleName: [''],
    surname: ['', [Validators.required, Validators.minLength(2)]],
    preferredName: [''],
    gender: ['', Validators.required],
    // Split across three boxes because a parent often knows the age but not
    // the exact date, and <input type="date"> is all-or-nothing: it cannot
    // hold a year on its own. These three feed the dateOfBirth control
    // below, which stays the single value everything downstream reads.
    dobDay: [null as number | null, [Validators.required, Validators.min(1), Validators.max(31)]],
    dobMonth: [null as number | null, [Validators.required, Validators.min(1), Validators.max(12)]],
    dobYear: [null as number | null, [Validators.required, Validators.min(1990), Validators.max(new Date().getFullYear())]],
    dateOfBirth: ['', Validators.required],
    age: [null as number | null, [Validators.required, Validators.min(3), Validators.max(17)]],
    school: ['', Validators.required],
    gradeClass: ['', Validators.required],
    country: ['', Validators.required],
    // Step 1 — Parent/Guardian (the login half moved to signup)
    parentGuardianName: ['', Validators.required],
    parentPhone: ['', [Validators.required, ghanaPhoneValidator]],
    parentWhatsapp: ['', [Validators.required, ghanaPhoneValidator]],
    // Step 2 — Program Interest — pre-selected since Soft Skills is the only
    // program on offer right now (see ENROL_PROGRAMS).
    enrolProgram: ['soft-skills', Validators.required],
    howDidYouHearOther: [''],
    // Step 3 — Tell Us More
    growthAreas: ['', Validators.required],
    desiredSkills: ['', Validators.required],
    // Step 4 — Terms & Submit
    termsAccepted: [false, Validators.requiredTrue],
  });

  readonly isLastStep = computed(() => this.currentStep() === this.stepLabels.length - 1);
  readonly isFirstStep = computed(() => this.currentStep() === 0);

  /** null once age isn't yet filled in / valid — no verdict to show yet. */
  readonly derivedAgeGroup = computed(() => {
    const age = this.form.controls.age.value;
    return age && age >= 3 && age <= 17 ? deriveAgeGroup(age) : null;
  });

  constructor() {
    // Day/month/year are what the parent edits; dateOfBirth is what the rest
    // of the app reads. Rebuilt on every change so the two can never drift.
    for (const control of [this.form.controls.dobDay, this.form.controls.dobMonth, this.form.controls.dobYear]) {
      control.valueChanges.subscribe(() => this.syncDateOfBirth());
    }

    // Prefill Age from the entered Date of birth — still freely editable
    // afterward in case the exact birthdate isn't known.
    this.form.controls.dateOfBirth.valueChanges.subscribe((dob) => {
      const age = calculateAge(dob);
      if (age !== null) this.form.controls.age.setValue(age);
    });

    // Age narrows the birth year to two candidates — this year minus the
    // age, or one less if the birthday hasn't come round yet. Filling the
    // likelier one saves the parent a box while leaving it editable, which
    // is the honest version of "work out the date from the age": the day
    // and month are still theirs to give, because nothing can infer them.
    this.form.controls.age.valueChanges.subscribe((age) => {
      if (age === null || age < 3 || age > 17) return;
      if (this.form.controls.dobYear.value !== null) return; // never overwrite a typed year
      this.form.controls.dobYear.setValue(new Date().getFullYear() - age, { emitEvent: false });
      this.syncDateOfBirth();
    });

    // Signup already took a name and a date of birth; asking for them again
    // on the next screen reads as the form having lost them. The name is
    // still editable here, since signup splits one free-text field on the
    // first space and that isn't always the real first name/surname.
    const user = this.auth.currentUser();
    if (user) {
      this.form.patchValue({
        firstName: user.firstName ?? '',
        surname: user.lastName ?? '',
      });
      const dob = (user as Student).dateOfBirth ?? '';
      const [y, m, d] = dob.split('-').map((part) => Number(part));
      if (y && m && d) {
        this.form.patchValue({ dobYear: y, dobMonth: m, dobDay: d });
      }
    }
  }

  /**
   * Assembles the three boxes into the yyyy-mm-dd the backend stores.
   *
   * Blank unless all three are present AND describe a real date, so 31
   * February fails the required check rather than silently becoming 3 March
   * the way `new Date(2016, 1, 31)` would.
   */
  private syncDateOfBirth(): void {
    const d = this.form.controls.dobDay.value;
    const m = this.form.controls.dobMonth.value;
    const y = this.form.controls.dobYear.value;

    if (!d || !m || !y) {
      this.form.controls.dateOfBirth.setValue('');
      return;
    }
    const candidate = new Date(y, m - 1, d);
    const isRealDate =
      candidate.getFullYear() === y && candidate.getMonth() === m - 1 && candidate.getDate() === d;
    if (!isRealDate || candidate > new Date()) {
      this.form.controls.dateOfBirth.setValue('');
      return;
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    this.form.controls.dateOfBirth.setValue(`${y}-${pad(m)}-${pad(d)}`);
  }

  readonly currentYear = new Date().getFullYear();

  readonly MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];

  toggleHearAbout(id: string): void {
    const next = new Set(this.selectedHearAbout());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selectedHearAbout.set(next);
  }

  isHearAboutSelected(id: string): boolean {
    return this.selectedHearAbout().has(id);
  }

  private stepControlNames(step: number): string[] {
    switch (step) {
      case 0:
        return ['firstName', 'surname', 'gender', 'dobDay', 'dobMonth', 'dobYear', 'dateOfBirth', 'age', 'school', 'gradeClass', 'country'];
      case 1:
        return ['parentGuardianName', 'parentPhone', 'parentWhatsapp'];
      case 2:
        return ['enrolProgram'];
      case 3:
        return ['growthAreas', 'desiredSkills'];
      case 4:
        return ['termsAccepted'];
      default:
        return [];
    }
  }

  isStepValid(step: number): boolean {
    const controlsValid = this.stepControlNames(step).every((name) => this.form.controls[name as keyof typeof this.form.controls].valid);
    if (step === 2) {
      const hearAboutValid =
        this.selectedHearAbout().size > 0 &&
        (!this.selectedHearAbout().has('other') || !!this.form.controls.howDidYouHearOther.value.trim());
      return controlsValid && hearAboutValid;
    }
    return controlsValid;
  }

  /** Whether "Next" should even be clickable for the current step — used
   *  to disable the button outright, not just reject the click, so a
   *  flagged problem (a field error, or step 0's age/tab mismatch) can't
   *  be clicked past. */
  canAdvance(step: number): boolean {
    return this.isStepValid(step);
  }

  next(): void {
    if (!this.isStepValid(this.currentStep())) {
      this.stepControlNames(this.currentStep()).forEach((name) => this.form.controls[name as keyof typeof this.form.controls].markAsTouched());
      this.errorMessage.set('A few boxes still need filling in before moving on.');
      return;
    }
    this.errorMessage.set('');
    this.currentStep.update((s) => Math.min(s + 1, this.stepLabels.length - 1));
  }

  back(): void {
    this.errorMessage.set('');
    this.currentStep.update((s) => Math.max(s - 1, 0));
  }

  fieldInvalid(name: keyof typeof this.form.controls): boolean {
    const control = this.form.controls[name];
    return control.touched && control.invalid;
  }

  submit(): void {
    if (!this.isStepValid(4)) {
      this.form.controls.termsAccepted.markAsTouched();
      this.errorMessage.set('Please accept the Terms and Conditions to continue.');
      return;
    }

    this.errorMessage.set('');
    this.submitting.set(true);
    const raw = this.form.getRawValue();
    const age = raw.age!;
    const hearAbout = [...this.selectedHearAbout()];

    this.auth
      .completeOnboarding({
        firstName: raw.firstName,
        lastName: raw.surname,
        // The date of birth may have been corrected here, so the tier is
        // re-derived rather than left at whatever signup worked out.
        ageGroup: deriveAgeGroup(age),
        profile: {
          middleName: raw.middleName || undefined,
          preferredName: raw.preferredName || undefined,
          gender: raw.gender as 'male' | 'female',
          dateOfBirth: raw.dateOfBirth,
          age,
          school: raw.school,
          gradeClass: raw.gradeClass,
          country: raw.country,
          parentGuardianName: raw.parentGuardianName,
          parentPhone: raw.parentPhone,
          parentWhatsapp: raw.parentWhatsapp,
          enrolProgram: raw.enrolProgram as 'soft-skills' | 'tech-skills' | 'language-skills' | 'personal-coaching',
          howDidYouHear: hearAbout,
          howDidYouHearOther: raw.howDidYouHearOther || undefined,
          growthAreas: raw.growthAreas,
          desiredSkills: raw.desiredSkills,
          termsAccepted: raw.termsAccepted,
        },
      })
      .subscribe({
        next: (user) => {
          this.submitting.set(false);
          this.sidekick.say(`All set, ${user.firstName}! Let's get started. 🎉`, 'wave', 4000);
          this.router.navigate([ROLE_HOME_PATH[user.role]]);
        },
        error: (err: Error) => {
          this.submitting.set(false);
          this.errorMessage.set(err.message);
          this.sidekick.say('Hmm, that didn’t work. Want to try again?', 'oops', 3500);
        },
      });
  }
}
