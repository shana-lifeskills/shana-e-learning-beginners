import { ErrorHandler, Injectable } from '@angular/core';

/** Set once before a reload, so a chunk that is genuinely missing can't put
 *  the page into a refresh loop. Session-scoped: a later deploy in a new tab
 *  still gets its one recovery attempt. */
const RELOAD_MARKER = 'shana:reloaded-for-stale-deploy';

/**
 * Recovers a tab left open across a deploy.
 *
 * Angular splits routes into hashed chunks, and a deploy renames every one.
 * A tab opened before the deploy is still running the old main bundle, so
 * the moment it lazy-loads a route it asks for a filename that no longer
 * exists. Netlify's SPA catch-all answers *every* unknown path with
 * index.html, so instead of a 404 the browser gets HTML where it expected
 * JavaScript and refuses it on MIME grounds. The screen simply stops
 * working, with nothing to tell the person why.
 *
 * Reloading fetches the current index.html and its matching chunk names,
 * which fixes it. Doing that automatically is safe because the only state
 * at risk is the route they were navigating to — the navigation never
 * completed.
 */
@Injectable()
export class StaleDeployErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    if (this.isStaleChunkError(error) && !this.alreadyReloaded()) {
      this.markReloaded();
      location.reload();
      return;
    }
    // Everything else keeps Angular's own behaviour: logged, not swallowed.
    console.error(error);
  }

  /**
   * Matched on message text because there is no error code for this. The
   * three phrasings cover Chrome/Edge, Firefox and Safari, which word the
   * same failure differently.
   */
  private isStaleChunkError(error: unknown): boolean {
    const message = String((error as Error)?.message ?? error ?? '');
    return (
      message.includes('Failed to fetch dynamically imported module') ||
      message.includes('error loading dynamically imported module') ||
      message.includes('Importing a module script failed')
    );
  }

  private alreadyReloaded(): boolean {
    try {
      return sessionStorage.getItem(RELOAD_MARKER) === '1';
    } catch {
      // Private mode or blocked storage: better to skip the reload than risk
      // looping with no way to remember we tried.
      return true;
    }
  }

  private markReloaded(): void {
    try {
      sessionStorage.setItem(RELOAD_MARKER, '1');
    } catch {
      /* handled by alreadyReloaded returning true */
    }
  }
}
