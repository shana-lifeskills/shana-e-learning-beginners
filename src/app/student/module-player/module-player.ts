import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ModuleService } from '../../core/services/module.service';
import { ProgressService } from '../../core/services/progress.service';
import { StudentService } from '../../core/services/student.service';
import { SidekickService } from '../../core/services/sidekick.service';
import { Student } from '../../core/models/user.model';
import { Exercise, Lesson, Module } from '../../core/models/module.model';
import { StudentProgress } from '../../core/models/progress.model';
import { OllieMascot } from '../../shared/components/ollie-mascot/ollie-mascot';
import { LessonViewComponent, LessonStatus } from '../lesson-view/lesson-view';
import { LessonWelcomeView } from '../lesson-welcome-view/lesson-welcome-view';
import { ExerciseAnswer } from '../exercise-view/exercise-view';
import { StepViewHost } from './step-view-host';
import { STEP_VIEWS } from './step-view-registry';

type PlayerView = 'map' | 'lesson-welcome' | 'exercise' | 'module-complete';

@Component({
  selector: 'app-module-player',
  standalone: true,
  imports: [
    CommonModule,
    OllieMascot,
    LessonViewComponent,
    LessonWelcomeView,
    StepViewHost,
  ],
  templateUrl: './module-player.html',
  styleUrl: './module-player.scss',
})
export class ModulePlayer implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private auth = inject(AuthService);
  private moduleService = inject(ModuleService);
  private progressService = inject(ProgressService);
  private studentService = inject(StudentService);
  private sidekick = inject(SidekickService);

  readonly loading = signal(true);
  readonly module = signal<Module | null>(null);
  readonly progress = signal<StudentProgress | null>(null);
  readonly view = signal<PlayerView>('map');
  readonly activeLessonId = signal<string | null>(null);
  readonly activeExerciseId = signal<string | null>(null);
  readonly completedLessonTitle = signal('');
  /** True while the "lesson complete" congratulations modal is showing, on top of whatever view was active. */
  readonly showCompletionModal = signal(false);
  /** Holds an already-committed advance result for a card-download step until the student clicks Continue. */
  private pendingAdvance: { progress: StudentProgress; lessonCompleted: boolean; moduleCompleted: boolean } | null = null;

  readonly student = computed(() => this.auth.currentUser() as Student);
  readonly sortedLessons = computed<Lesson[]>(() => [...(this.module()?.lessons ?? [])].sort((a, b) => a.order - b.order));

  readonly activeLesson = computed<Lesson | null>(() => this.sortedLessons().find((l) => l.id === this.activeLessonId()) ?? null);

  readonly activeExercise = computed<Exercise | null>(() => {
    const lesson = this.activeLesson();
    return lesson?.exercises.find((e) => e.id === this.activeExerciseId()) ?? null;
  });

  /** The lesson the "Proceed to Week N" button in the completion modal will open, if any. */
  readonly nextLesson = computed<Lesson | null>(() => {
    const progress = this.progress();
    if (!progress?.currentLessonId) return null;
    return this.sortedLessons().find((l) => l.id === progress.currentLessonId) ?? null;
  });

  /** True when the welcome screen is for a week the student has already finished — the CTA should move them forward, not restart it. */
  readonly isCompletedLessonWelcome = computed<boolean>(() => {
    const lesson = this.activeLesson();
    const progress = this.progress();
    if (!lesson || !progress) return false;
    return progress.completedLessonIds.includes(lesson.id) && progress.currentLessonId !== lesson.id;
  });


  constructor() {
    // Safety net: if a step's id ever stops matching anything in the lesson (e.g. content
    // was restructured while a student had it open, or a saved id is stale), don't render a
    // blank page — bounce back to the module map instead.
    effect(() => {
      if (!this.loading() && this.view() === 'exercise' && !this.activeExercise()) {
        this.backToMap();
      }
    });
  }

  ngOnInit(): void {
    const moduleId = this.route.snapshot.paramMap.get('id');
    const student = this.auth.currentUser() as Student;
    if (!moduleId || !student) return;

    this.moduleService.getModuleById(moduleId).subscribe((module) => {
      if (!module) {
        this.router.navigate(['/student']);
        return;
      }

      // Pay-as-you-go: games are always free; every other module needs its
      // own successful payment — the dashboard's lock icon shouldn't be the
      // only thing stopping a direct URL visit from skipping payment.
      if (module.category === 'game') {
        this.loadModule(student, module);
        return;
      }
      this.studentService.getUnlockedModuleIds(student.id).subscribe((unlockedIds) => {
        if (!unlockedIds.includes(moduleId)) {
          this.sidekick.say('Pay to unlock this module first!', 'oops', 4000);
          this.router.navigate(['/student']);
          return;
        }
        this.loadModule(student, module);
      });
    });
  }

  private loadModule(student: Student, module: Module): void {
    this.module.set(module);
    this.progressService.startModule(student.id, module).subscribe((progress) => {
      this.progress.set(progress);
      this.loading.set(false);
    });
  }

  /** Strips a leading "STAGE: " label off a lesson title, e.g. `MASTERY: "I Am Proud of Me"` → `"I Am Proud of Me"`. */
  lessonQuotedTitle(lesson: Lesson): string {
    return lesson.title.replace(/^[^:]+:\s*/, '');
  }

  /** A short, friendly name for the current step — used in the breadcrumb trail. */
  stepLabel(exercise: Exercise): string {
    switch (exercise.type) {
      case 'feelings-match':
      case 'picture-feelings-quiz':
      case 'warmup-quiz':
      case 'warmup-voice-check':
      case 'challenge-pick-say':
      case 'brave-or-shy-warmup':
      case 'brave-body-challenge':
      case 'fast-or-clear-warmup':
      case 'slow-talk-challenge':
      case 'what-can-i-share':
      case 'final-challenge':
      case 'warmup-what-should-i-do':
      case 'warmup-finish-sentence':
      case 'feelings-explorer':
      case 'polite-or-not':
      case 'yes-no-quiz':
      case 'sorting-game':
      case 'place-sort-game':
      case 'same-or-different-quiz':
      case 'warmup-chat':
      case 'warmup-game':
      case 'etiquette-warmup-quiz':
      case 'creative-choice-warmup':
      case 'smart-choices-warmup':
      case 'spot-the-difference-warmup':
      case 'problem-scenario-warmup':
      case 'memory-test-warmup':
      case 'if-then-warmup':
      case 'think-it-through-warmup':
      case 'strategy-match-warmup':
      case 'step-order-warmup':
      case 'fact-check-warmup':
      case 'solution-match-game':
      case 'sequence-order-game':
      case 'responsibility-circuit':
      case 'screen-truth-check':
      case 'kind-words-fill-blank':
      case 'privacy-match':
      case 'behaviour-match':
      case 'true-false-warmup':
      case 'fill-blank-warmup':
      case 'warmup-picker':
      case 'warmup-scenario':
      case 'warmup-parade':
      case 'what-would-you-do-quiz':
      case 'plan-relay':
      case 'goal-matchup':
      case 'mirror-talk':
      case 'victory-dance':
      case 'memory-game-intro':
      case 'memory-game-setup':
      case 'mission-briefing':
      case 'yes-no-checklist':
      case 'feelings-picture-choice':
      case 'trade-off-quiz':
      case 'discipline-warmup-quiz':
      case 'savings-warmup-quiz':
      case 'savings-match-warmup':
      case 'service-warmup-quiz':
      case 'teamwork-warmup-quiz':
      case 'hygiene-warmup-quiz':
      case 'wellness-warmup-quiz':
      case 'nutrition-warmup-quiz':
      case 'nutrition-food-match':
      case 'nutrition-tf-warmup':
      case 'nutrition-fill-blank':
      case 'wellness-habit-match':
      case 'wellness-tf-warmup':
      case 'wellness-fill-blank':
      case 'teamwork-match-warmup':
      case 'teamwork-tf-warmup':
      case 'teamwork-fill-blank':
      case 'service-place-match':
      case 'service-tf-warmup':
      case 'service-fill-blank':
      case 'discipline-tf-warmup':
      case 'discipline-match-warmup':
      case 'discipline-sequence-warmup':
      case 'money-match':
      case 'money-myth-buster':
      case 'step-sequence':
      case 'two-truths-and-a-twist':
      case 'strength-snapshot':
      case 'risk-or-reward':
      case 'pick-your-power':
      case 'this-or-that-warmup':
      case 'pass-the-dream-warmup':
      case 'plan-or-panic-warmup':
      case 'goal-detective-warmup':
      case 'planning-relay-warmup':
        return 'Warm-Up';
      case 'plan-recap-reflection':
      case 'savings-recap':
        return 'Recap';
      case 'story':
      case 'story-tabs':
      case 'story-carousel':
      case 'late-project-story':
        return 'Story Time';
      case 'video-reflect':
      case 'goal-video-reflect':
        return 'Watch & Reflect';
      case 'share-prompt':
      case 'day-planner':
      case 'proud-moment':
      case 'identity-planner':
      case 'sharing-circle':
      case 'confidence-badge':
      case 'activity-steps':
      case 'day-checklist-planner':
      case 'weekly-task-planner':
      case 'photo-upload-activity':
      case 'sticker-poster':
      case 'diversity-poster':
      case 'temperament-quiz':
      case 'choices-board':
      case 'opinion-corners':
      case 'strength-map':
      case 'confidence-ladder':
      case 'time-reflection-worksheet':
      case 'day-planner-grid':
      case 'priority-planner-challenge':
      case 'smart-goal-table':
      case 'personal-growth-map':
        return 'My Activity';
      case 'reflection':
      case 'discussion-mcq':
      case 'discussion-quiz':
      case 'discussion-match':
      case 'discussion-true-false':
      case 'discussion-fill-blank':
      case 'discussion-sequence':
      case 'discussion-prompt-samples':
      case 'reflection-prompt-answers':
      case 'story-talk':
        return 'Discussion Points';
      case 'challenge':
      case 'challenge-checklist':
      case 'challenge-banner':
      case 'challenge-confidence':
      case 'challenge-tracker':
      case 'challenge-minimal':
      case 'weekly-challenge':
      case 'challenge-of-the-week':
      case 'identity-snapshot-challenge':
      case 'choice-journal-challenge':
      case 'share-your-plan-challenge':
      case 'challenge-confidence-week':
      case 'detective-challenge':
      case 'goal-challenge-tracker':
      case 'daily-feelings-checkin':
      case 'kind-watch-challenge':
      case 'kind-words-challenge':
      case 'kind-action-challenge':
      case 'believe-in-yourself-challenge':
      case 'kindness-corner-challenge':
      case 'weekly-challenge-showcase':
      case 'kindness-banner-challenge':
      case 'listening-body-tracker':
      case 'challenge-feeling-report':
      case 'listening-promise-tracker':
      case 'clear-sentence-practice':
      case 'feelings-tracker':
      case 'idea-presentation':
      case 'polite-message-challenge':
      case 'kind-comment-challenge':
      case 'pause-before-posting':
      case 'think-before-click-challenge':
      case 'privacy-protector-challenge':
      case 'screen-time-plan-challenge':
      case 'creative-object-challenge':
      case 'imagine-create-challenge':
      case 'solve-it-differently-challenge':
      case 'first-strategy-challenge':
      case 'pause-plan-challenge':
      case 'strategy-detective-challenge':
      case 'weekly-attention-challenge':
      case 'thinking-steps-challenge':
      case 'memory-gym-challenge':
      case 'trade-off-tracker-challenge':
      case 'simple-budget-challenge':
      case 'think-ahead-challenge':
      case 'service-act-tracker':
      case 'service-environment-tracker':
      case 'service-kindness-plan':
      case 'hygiene-detective-challenge':
      case 'hygiene-checklist-challenge':
      case 'wellness-feelings-journal':
      case 'plan-it-better-challenge':
      case 'pattern-spotter-challenge':
      case 'stay-smart-challenge':
      case 'share-reflect-challenge':
      case 'budget-plan-tracker-challenge':
      case 'savings-jar-challenge':
      case 'save-or-spend-challenge':
      case 'needs-first-budget-challenge':
      case 'shopping-planner-challenge':
        return 'Challenge of the Week';
      case 'digital-etiquette-tracker':
      case 'digital-responsibility-tracker':
      case 'creative-project-challenge':
      case 'strategy-plan-challenge':
      case 'smart-thinker-plan-challenge':
      case 'financial-audit-challenge':
      case 'service-project-final':
      case 'teamwork-reflection-mission':
      case 'hygiene-final-challenge':
      case 'seven-day-planning-project':
      case 'confidence-contract':
        return 'Final Challenge';
      case 'confidence-link':
      case 'strategic-thinker-link':
      case 'try-another-plan-link':
      case 'small-steps-link':
      case 'confidence-planner':
      case 'confidence-plan':
      case 'confidence-goal-tracker':
      case 'trade-off-confidence-link':
      case 'service-confidence-link':
      case 'budget-confidence-link':
      case 'consequence-confidence-link':
      case 'module-outcome-confidence-link':
      case 'hygiene-confidence-link':
      case 'plan-confidence-link':
      case 'time-confidence-link':
      case 'voice-confidence-link':
      case 'growth-confidence-link':
      case 'trophy-confidence-link':
      case 'promise-confidence-link':
      case 'reflection-confidence-link':
      case 'budget-plan-confidence-link':
      case 'savings-confidence-link':
      case 'savings-choice-confidence-link':
      case 'needs-first-confidence-link':
      case 'shopping-planner-confidence-link':
        return 'Confidence Link';
      case 'matching-game':
      case 'plan-it-race':
      case 'hygiene-habit-match':
      case 'hygiene-tf-warmup':
      case 'hygiene-fill-blank':
        return 'Game';
      case 'multiple-choice':
        return 'Question';
      case 'smart-goals-lesson':
      case 'big-question':
        return 'Lesson';
      case 'smart-goal-builder':
        return 'My Activity';
      default:
        return 'Step';
    }
  }

  lessonStatus(lesson: Lesson): LessonStatus {
    // A "coming soon" lesson always stays locked, whatever the student's progress.
    if (lesson.comingSoon) return 'locked';
    const progress = this.progress();
    if (!progress) return 'locked';
    if (progress.status === 'completed' || progress.completedLessonIds.includes(lesson.id)) return 'completed';
    if (progress.currentLessonId === lesson.id) return 'current';
    return 'locked';
  }

  /** Clicking a lesson card opens its welcome/briefing screen first, not the steps directly. */
  enterLesson(lesson: Lesson): void {
    if (this.lessonStatus(lesson) === 'locked') return;
    this.activeLessonId.set(lesson.id);
    this.view.set('lesson-welcome');
  }

  beginLesson(): void {
    const lesson = this.activeLesson();
    const progress = this.progress();
    if (!lesson || !progress) return;

    const sortedExercises = [...lesson.exercises].sort((a, b) => a.order - b.order);
    // Resume at the first exercise not yet completed, rather than trusting the saved
    // `currentExerciseId` cursor directly — if a lesson's steps were restructured (an
    // exercise inserted/reordered) after progress was saved, that cursor can still point at
    // a step that exists but is no longer the right one to resume at, silently skipping
    // whatever now comes before it.
    const isCurrentLesson = progress.currentLessonId === lesson.id;
    const firstIncomplete = isCurrentLesson
      ? sortedExercises.find((e) => !progress.completedExerciseIds.includes(e.id))
      : undefined;
    this.activeExerciseId.set(firstIncomplete?.id ?? sortedExercises[0]?.id ?? null);
    this.view.set('exercise');
  }

  backToMap(): void {
    this.view.set('map');
    this.activeLessonId.set(null);
    this.activeExerciseId.set(null);
  }

  onAnswered(answer: ExerciseAnswer): void {
    const student = this.student();
    const module = this.module();
    const lessonId = this.activeLessonId();
    const exerciseId = this.activeExerciseId();
    if (!student || !module || !lessonId || !exerciseId) return;

    if (!answer.correct) {
      this.sidekick.say('So close! You can do this — try again!', 'thinking', 2500);
      return;
    }

    this.progressService.submitAnswer(student.id, module, lessonId, exerciseId, answer.optionId).subscribe((result) => {
      this.handleAdvance(result);
    });
  }

  onShared(values: Record<string, string>): void {
    const student = this.student();
    const module = this.module();
    const lessonId = this.activeLessonId();
    const exerciseId = this.activeExerciseId();
    const exercise = this.activeExercise();
    if (!student || !module || !lessonId || !exerciseId) return;

    // A card the student can preview/download shouldn't auto-advance out from under them —
    // hold the already-committed result until they explicitly hit Continue.
    const holdForCard =
      (exercise?.type === 'share-prompt' && exercise.offerCardDownload) ||
      exercise?.type === 'day-planner' ||
      exercise?.type === 'confidence-badge' ||
      exercise?.type === 'confidence-plan' ||
      exercise?.type === 'activity-steps' ||
      exercise?.type === 'identity-snapshot-challenge' ||
      exercise?.type === 'choice-journal-challenge' ||
      exercise?.type === 'share-your-plan-challenge' ||
      exercise?.type === 'this-or-that-warmup' ||
      exercise?.type === 'strength-snapshot' ||
      exercise?.type === 'opinion-corners' ||
      exercise?.type === 'strength-map' ||
      exercise?.type === 'confidence-ladder' ||
      exercise?.type === 'risk-or-reward' ||
      exercise?.type === 'pass-the-dream-warmup' ||
      exercise?.type === 'time-reflection-worksheet' ||
      exercise?.type === 'plan-it-better-challenge' ||
      exercise?.type === 'plan-recap-reflection' ||
      exercise?.type === 'day-planner-grid' ||
      exercise?.type === 'video-reflect' ||
      exercise?.type === 'priority-planner-challenge' ||
      exercise?.type === 'pattern-spotter-challenge' ||
      exercise?.type === 'goal-video-reflect' ||
      exercise?.type === 'smart-goal-table' ||
      exercise?.type === 'stay-smart-challenge' ||
      exercise?.type === 'personal-growth-map' ||
      exercise?.type === 'share-reflect-challenge' ||
      exercise?.type === 'seven-day-planning-project' ||
      exercise?.type === 'confidence-contract';

    this.progressService
      .submitShare(student.id, `${student.firstName} ${student.lastName}`, module, lessonId, exerciseId, values)
      .subscribe((result) => {
        this.sidekick.say('Thanks for sharing! ⭐ You earned a star.', 'cheer', 2500);
        if (holdForCard) {
          this.pendingAdvance = result;
        } else {
          setTimeout(() => this.handleAdvance(result), 900);
        }
      });
  }

  /** Whether this exercise type renders in .story-shell rather than the
   *  shared .exercise-shell — the distinction the old template encoded by
   *  which half of the chain a branch sat in. */
  usesStoryShell(type: string): boolean {
    return !!STEP_VIEWS[type]?.shell;
  }

  /** One entry point for every step view's "I'm done" signal. The registry
   *  says which of the three continue handlers a given type wants, which the
   *  markup used to say by naming the handler per branch. */
  onStepViewContinue(event: { continueAs: 'step' | 'card' | 'storyTabs'; payload: unknown }): void {
    if (event.continueAs === 'card') return this.onCardContinue();
    if (event.continueAs === 'storyTabs') return this.onStoryTabsContinue(event.payload as Record<string, string>);
    this.onStepContinue();
  }

  /** Continues past a card-download step once the student is done previewing/downloading. */
  onCardContinue(): void {
    if (!this.pendingAdvance) return;
    this.handleAdvance(this.pendingAdvance);
    this.pendingAdvance = null;
  }

  /** The Discussion Points tab inside a story-tabs step submits the same way a share-prompt does. */
  onStoryTabsContinue(values: Record<string, string>): void {
    this.onShared(values);
  }

  /** Shared "Continue" handler for steps with nothing to type or grade — reflection, challenge, confidence link. */
  onStepContinue(): void {
    const student = this.student();
    const module = this.module();
    const lessonId = this.activeLessonId();
    const exerciseId = this.activeExerciseId();
    if (!student || !module || !lessonId || !exerciseId) return;

    this.progressService.completeStep(student.id, module, lessonId, exerciseId).subscribe((result) => {
      this.handleAdvance(result);
    });
  }

  private handleAdvance(result: { progress: StudentProgress; lessonCompleted: boolean; moduleCompleted: boolean }): void {
    const student = this.student();
    this.progress.set(result.progress);

    if (result.moduleCompleted) {
      this.sidekick.say(`Incredible, ${student.firstName}! You finished the whole module!`, 'cheer', 5000);
      this.view.set('module-complete');
      return;
    }

    if (result.lessonCompleted) {
      const lesson = this.activeLesson();
      this.completedLessonTitle.set(lesson?.title ?? 'this lesson');
      this.sidekick.say('Lesson complete — you earned a badge!', 'cheer', 4000);
      this.showCompletionModal.set(true);
      return;
    }

    this.activeExerciseId.set(result.progress.currentExerciseId);
  }

  continueToNextLesson(): void {
    this.showCompletionModal.set(false);
    const lesson = this.nextLesson();
    if (!lesson) {
      this.backToMap();
      return;
    }
    this.activeLessonId.set(lesson.id);
    this.view.set('lesson-welcome');
  }

  goToDashboard(): void {
    this.router.navigate(['/student']);
  }
}
