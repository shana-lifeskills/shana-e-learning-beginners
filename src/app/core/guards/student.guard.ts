import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { toObservable } from '@angular/core/rxjs-interop';
import { filter, map, take } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { ROLE_HOME_PATH, Student } from '../models/user.model';

const ONBOARDING_PATH = '/student/onboarding';

export const studentGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return toObservable(auth.ready).pipe(
    filter((ready) => ready),
    take(1),
    map(() => {
      const user = auth.currentUser();
      if (!user) return router.createUrlTree(['/login']);
      // Still on a temporary password: everything behind this guard would
      // 403 anyway, so send them to the one screen that can clear it.
      if (user.mustChangePassword) return router.createUrlTree(['/change-password']);
      if (user.role !== 'student') return router.createUrlTree([ROLE_HOME_PATH[user.role]]);

      // A student who has paid but never filled in the child-registration
      // form gets sent to it, wherever in the app they were heading.
      //
      // The payment-success handler also routes there, but only in the
      // browser that completed the payment — which misses a student unlocked
      // by an admin recording an offline payment, and one who closed the tab
      // mid-checkout. Keying off the state ("paid, no profile") rather than
      // the event means they're asked at their next page load instead of
      // never.
      const student = user as Student;
      const owesOnboarding = student.hasPaid && !student.hasCompletedOnboarding;
      if (owesOnboarding && !state.url.startsWith(ONBOARDING_PATH)) {
        return router.createUrlTree([ONBOARDING_PATH]);
      }

      return true;
    })
  );
};
