/**
 * Vestigial. Browsers are no longer seeded with curriculum content — the
 * backend is the only runtime source — so nothing checks this flag at
 * startup any more and there is nothing to bump when content changes.
 *
 * It survives only because `seedIfNeeded()` still guards on it, and
 * `scripts/export-curriculum.mjs` runs that same method against an in-memory
 * stand-in to generate curriculum.json. The flag is always unset there, so
 * the guard never fires.
 *
 * To publish a content change: `npm run export:curriculum`, then
 * `node scripts/seed-curriculum.js` in the backend.
 */
export const SEED_FLAG = 'seeded_v469';
