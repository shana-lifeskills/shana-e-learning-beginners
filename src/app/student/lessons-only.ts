import { ModuleWithProgress } from '../core/models/module.model';

/**
 * Drops game modules from a student's module list.
 *
 * Games belong in the arcade (/student/games), not alongside the curriculum:
 * they're free, they're never Level-gated, and they earn no stars — so on a
 * dashboard of payable, sequenced lessons they read as modules that are
 * mysteriously already unlocked.
 *
 * `getModulesForStudent` deliberately still returns them, because the arcade
 * page is built from that same call and filters the other way.
 */
export function lessonsOnly(modules: ModuleWithProgress[]): ModuleWithProgress[] {
  return modules.filter((module) => module.category !== 'game');
}
