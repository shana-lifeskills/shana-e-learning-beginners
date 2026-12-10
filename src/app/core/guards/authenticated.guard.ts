import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { toObservable } from '@angular/core/rxjs-interop';
import { filter, map, take } from 'rxjs';
import { AuthService } from '../services/auth.service';

/**
 * Signed in, any role. Used by /change-password, which has to be reachable
 * by an account the role guards would bounce — one still holding a temporary
 * password can't be sent to its role home, because the API refuses every
 * route there until the password is replaced.
 */
export const authenticatedGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return toObservable(auth.ready).pipe(
    filter((ready) => ready),
    take(1),
    map(() => (auth.currentUser() ? true : router.createUrlTree(['/login'])))
  );
};
