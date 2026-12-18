import {
  ApplicationConfig,
  ErrorHandler,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';

import { routes } from './app.routes';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { subscriptionInterceptor } from './core/interceptors/subscription.interceptor';
import { AuthService } from './core/services/auth.service';
import { StaleDeployErrorHandler } from './core/stale-deploy-error-handler';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // A tab left open across a deploy asks for chunk filenames that no
    // longer exist; this reloads it once rather than leaving a dead screen.
    { provide: ErrorHandler, useClass: StaleDeployErrorHandler },
    provideRouter(routes),
    provideHttpClient(withFetch(), withInterceptors([authInterceptor, subscriptionInterceptor])),
    // No curriculum seeding happens here any more. Content used to be written
    // into each browser's local store from seed-data.service.ts, which meant
    // a module opened from local storage could disagree with the same module
    // listed from the backend — and an edit published to the backend wouldn't
    // reach a browser that already held a copy. The backend is now the only
    // runtime source of curriculum; seed-data.service.ts stays purely as the
    // authoring input to `npm run export:curriculum`, and is no longer
    // referenced by the running app at all.
    //
    // Tries to restore a session from the httpOnly refresh cookie before the
    // router activates any guarded route, so guards never fire on a stale null user.
    provideAppInitializer(() => inject(AuthService).init()),
  ],
};
