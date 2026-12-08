import { AgeGroup } from '../core/models/user.model';

/**
 * Shared by signup (which derives the tier from a date of birth so checkout
 * knows what to sell) and the post-payment onboarding form (which asks for
 * the same date again as part of the child's profile). Kept in one place so
 * the two can never disagree about who counts as a Beginner.
 */

/** 3–9 → beginner, 10–17 → advanced — matches the ranges in AGE_GROUPS. */
export function deriveAgeGroup(age: number): AgeGroup {
  return age <= 9 ? 'beginner' : 'advanced';
}

/** Age in whole years as of today, accounting for whether this year's
 *  birthday has happened yet — null for an unparseable/future date. */
export function calculateAge(dateOfBirth: string): number | null {
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return null;

  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const hasHadBirthdayThisYear =
    today.getMonth() > dob.getMonth() || (today.getMonth() === dob.getMonth() && today.getDate() >= dob.getDate());
  if (!hasHadBirthdayThisYear) age -= 1;

  return age >= 0 ? age : null;
}
