import { inject } from '@angular/core';
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';
import { Router } from '@angular/router';
import { SidekickService } from '../services/sidekick.service';
import { AuthService } from '../services/auth.service';

/**
 * Turns a 402 into a renewal prompt instead of a dead end. The backend
 * returns one whenever entitlement has lapsed — including mid-session, once
 * a subscription expires under a student who already had a module open — and
 * without this the only thing they'd see is a silent failure.
 *
 * Students only. Staff have no subscription, so any 402 they trigger is
 * about a student's entitlement or about staff touching a paid route — never
 * about their own account. Telling an admin to renew is nonsense, and the
 * redirect below is worse: it throws them out of the admin portal into
 * /student, which their own guard immediately bounces back.
 */
export const subscriptionInterceptor: HttpInterceptorFn = (req, next) => {
  // Injected here, in the interceptor's own injection context — resolving
  // these inside catchError would run outside it and throw.
  const sidekick = inject(SidekickService);
  const router = inject(Router);
  const auth = inject(AuthService);

  return next(req).pipe(
    catchError((err: unknown) => {
      const isStudent = auth.currentUser()?.role === 'student';
      if (isStudent && err instanceof HttpErrorResponse && err.status === 402) {
        sidekick.say(err.error?.message ?? 'Your subscription has ended — renew to keep going!', 'oops', 5000);
        router.navigate(['/student']);
      }
      return throwError(() => err);
    })
  );
};
