import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SidekickService } from '../../core/services/sidekick.service';
import { StudentService, RewardHighlights } from '../../core/services/student.service';
import { Student } from '../../core/models/user.model';
import { ModuleWithProgress } from '../../core/models/module.model';
import { RewardTotals } from '../../core/models/gamification.model';
import { PaymentModal } from '../../shared/components/payment-modal/payment-modal';
import { VerifyEmailBanner } from '../../shared/components/verify-email-banner/verify-email-banner';
import { SubscriptionBanner } from '../../shared/components/subscription-banner/subscription-banner';
import { LEVEL_ORDER, levelIndexOf } from '../../core/services/levels';
import { lessonsOnly } from '../lessons-only';

@Component({
  selector: 'app-dashboard-advanced',
  standalone: true,
  imports: [CommonModule, RouterLink, PaymentModal, VerifyEmailBanner, SubscriptionBanner],
  templateUrl: './dashboard-advanced.html',
  styleUrl: './dashboard-advanced.scss',
})
export class DashboardAdvanced implements OnInit {
  private auth = inject(AuthService);
  private sidekick = inject(SidekickService);
  private studentService = inject(StudentService);
  private router = inject(Router);

  readonly student = computed(() => this.auth.currentUser() as Student);
  readonly modules = signal<ModuleWithProgress[]>([]);
  /** Same list, sorted into Level order (untracked/game modules keep their
   *  relative position at the end) so Level 1 always renders before Level 2. */
  readonly sortedModules = computed(() =>
    [...this.modules()].sort((a, b) => {
      const aLevel = levelIndexOf(a.trackName);
      const bLevel = levelIndexOf(b.trackName);
      if (aLevel < 0 && bLevel < 0) return 0;
      if (aLevel < 0) return 1;
      if (bLevel < 0) return -1;
      return aLevel - bLevel;
    })
  );
  readonly totals = signal<RewardTotals>({ stars: 0, badges: 0, trophies: 0 });
  readonly highlights = signal<RewardHighlights>({ starsThisWeek: 0, badgesAlmostUnlocked: 0 });
  readonly loading = signal(true);
  /** The module a student just clicked "Pay to unlock" on — null when the modal is closed. */
  readonly payingModule = signal<ModuleWithProgress | null>(null);

  /** Every other module this student could buy — the pool the multi-module
   *  plans pick from. Deliberately NOT limited to the clicked module's Level:
   *  a 6-month plan asks for nine modules and a single Level holds three, so
   *  a Level-scoped pool would make the longer plans impossible to complete.
   *  Level order still decides when a module can be started. */
  readonly bundleCandidates = computed(() => {
    const module = this.payingModule();
    if (!module) return [];
    return this.modules()
      .filter((m) => m.id !== module.id && m.category !== 'game' && m.locked)
      .map((m) => ({ id: m.id, title: m.title }));
  });

  /** Each Level the student actually has modules in, with how far through it
   *  they are. Games and untracked modules are excluded — they're exempt from
   *  Level-gating, so counting them would make a Level look unfinishable. */
  readonly levelProgress = computed(() => {
    const tracked = this.modules().filter((m) => m.category !== 'game' && levelIndexOf(m.trackName) >= 0);
    return LEVEL_ORDER.map((trackName, index) => {
      const inLevel = tracked.filter((m) => m.trackName === trackName);
      return {
        number: index + 1,
        trackName,
        total: inLevel.length,
        completed: inLevel.filter((m) => m.status === 'completed').length,
      };
    }).filter((level) => level.total > 0);
  });

  /** The Level the student is on: the first one they haven't finished. Once
   *  everything is done they stay on the last Level rather than being shown a
   *  Level that doesn't exist. Null until modules have loaded. */
  readonly currentLevel = computed(() => {
    const levels = this.levelProgress();
    if (levels.length === 0) return null;
    return levels.find((level) => level.completed < level.total) ?? levels[levels.length - 1];
  });

  /** The line under the greeting — what's actually left, not an invented XP
   *  figure. (This banner previously hardcoded "Level 7 · 260 XP" for every
   *  student, including ones who hadn't finished Level 1.) */
  readonly levelSubtitle = computed(() => {
    const level = this.currentLevel();
    if (!level) return 'Pick a module to get started.';
    const left = level.total - level.completed;
    if (left === 0) return "You've finished every Level — nice work. Revisit anything you like.";
    if (level.completed === 0) return `${level.trackName} is up first. One module today gets you going.`;
    return `${left} ${left === 1 ? 'module' : 'modules'} left to finish Level ${level.number}.`;
  });

  ngOnInit(): void {
    const student = this.student();
    if (!student) return;

    this.studentService.getModulesForStudent(student.id).subscribe((modules) => {
      this.modules.set(lessonsOnly(modules));
      this.loading.set(false);
    });
    this.studentService.getRewardTotals(student.id).subscribe((totals) => this.totals.set(totals));
    this.studentService.getRewardHighlights(student.id).subscribe((highlights) => this.highlights.set(highlights));
  }

  openModule(module: ModuleWithProgress): void {
    if (module.lockReason === 'level') {
      const levelNumber = levelIndexOf(module.trackName); // previous Level's 1-based number
      this.sidekick.say(
        `Finish Level ${levelNumber} before starting "${module.title}" — you're almost there!`,
        'wave',
        4000
      );
      return;
    }
    if (module.locked) {
      this.payingModule.set(module);
      return;
    }
    this.router.navigate(['/student/module', module.id]);
  }

  /** "Level N" for a tracked module's category pill, or its raw category/trackName otherwise. */
  levelLabel(module: ModuleWithProgress): string {
    const levelNumber = levelIndexOf(module.trackName) + 1;
    return levelNumber > 0 ? `Level ${levelNumber}` : (module.trackName ?? module.category);
  }

  /** Re-asks the server what's unlocked. Entitlement changes outside this
   *  component's knowledge — a cancellation, a payment — and the card list
   *  was fetched once on load, so it has to be told to look again. */
  /** Opens checkout with no module behind it — a renewal buys a plan, not a
   *  particular lesson, so the student picks the whole allowance. */
  readonly renewing = signal(false);

  startRenewal(): void {
    this.renewing.set(true);
  }

  /** Every module they could spend a renewal on. Unlike bundleCandidates
   *  this isn't anchored to a clicked module, so nothing is excluded. */
  readonly renewalCandidates = computed(() =>
    this.modules()
      .filter((m) => m.category !== 'game' && m.locked)
      .map((m) => ({ id: m.id, title: m.title }))
  );

  onRenewed(): void {
    this.renewing.set(false);
    this.reloadModules();
  }

  reloadModules(): void {
    const student = this.student();
    if (!student) return;
    this.studentService.getModulesForStudent(student.id).subscribe((modules) => this.modules.set(lessonsOnly(modules)));
  }

  onPaymentSuccess(): void {
    const student = this.student();
    const module = this.payingModule();
    this.payingModule.set(null);
    this.studentService.getModulesForStudent(student.id).subscribe((modules) => this.modules.set(lessonsOnly(modules)));
    this.sidekick.say(`"${module?.title}" is unlocked, ${student.firstName}! 🎉`, 'wave', 4000);

    // The child-registration form is asked for here, once, straight after
    // the first payment — it's deliberately not part of signup any more.
    if (!student.hasCompletedOnboarding) {
      this.router.navigate(['/student/onboarding']);
    }
  }

  buttonLabel(module: ModuleWithProgress): string {
    if (module.status === 'completed') return 'Play again';
    if (module.status === 'in-progress') return 'Continue';
    return 'Start';
  }

  notifyComingSoon(): void {
    this.sidekick.say('That part is still on the way — check back soon!', 'wave', 4000);
  }
}
