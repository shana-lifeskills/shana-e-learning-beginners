import { inject } from '@angular/core';
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';
import { Router } from '@angular/router';
import { SidekickService } from '../services/sidekick.service';

/**
 * Turns a 402 into a renewal prompt instead of a dead end. The backend
 * returns one whenever entitlement has lapsed — including mid-session, once
 * a subscription expires under a student who already had a module open — and
 * without this the only thing they'd see is a silent failure.
 */
export const subscriptionInterceptor: HttpInterceptorFn = (req, next) => {
  // Injected here, in the interceptor's own injection context — resolving
  // these inside catchError would run outside it and throw.
  const sidekick = inject(SidekickService);
  const router = inject(Router);

  return next(req).pipe(
    catchError((err: unknown) => {
      if (err instanceof HttpErrorResponse && err.status === 402) {
        sidekick.say(err.error?.message ?? 'Your subscription has ended — renew to keep going!', 'oops', 5000);
        router.navigate(['/student']);
      }
      return throwError(() => err);
    })
  );
};
