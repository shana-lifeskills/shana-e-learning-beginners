import { Component, OnDestroy, computed, inject, input, output, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { TimedQuizStep } from '../../core/models/module.model';
import { environment } from '../../../environments/environment';

/** Points for a right answer before the clock is taken into account. */
const BASE_POINTS = 100;
/** The most the clock can add on top, for an instant answer. */
const SPEED_BONUS = 100;

interface QuizBest {
  score: number;
  correct: number;
  total: number;
  elapsedMs: number;
  playedAt: string;
}

/**
 * A single-player timed quiz — the part of Kahoot that makes it fun,
 * without the parts that need a server session.
 *
 * One question at a time against a countdown. A right answer is worth
 * BASE_POINTS plus up to SPEED_BONUS scaled by the time left, so answering
 * fast is worth more than answering last. Running out of time scores zero
 * for that question but does not end the round — a child who freezes on one
 * question should still finish the quiz.
 *
 * The personal best is read from and written to the student's own
 * submission for this exercise; the server decides whether a run beat the
 * old one, so the figure can't be edited from the browser.
 */
@Component({
  selector: 'app-timed-quiz-step-view',
  standalone: true,
  templateUrl: './timed-quiz-step-view.html',
  styleUrl: './timed-quiz-step-view.scss',
})
export class TimedQuizStepView implements OnDestroy {
  private http = inject(HttpClient);

  readonly step = input.required<TimedQuizStep>();
  readonly studentId = input<string>();
  readonly moduleId = input<string>();
  readonly lessonId = input<string>();
  readonly continued = output<void>();

  readonly phase = signal<'intro' | 'question' | 'feedback' | 'results'>('intro');
  readonly index = signal(0);
  readonly score = signal(0);
  readonly correctCount = signal(0);
  readonly chosenOptionId = signal<string | null>(null);
  readonly timedOut = signal(false);
  readonly msLeft = signal(0);
  readonly best = signal<QuizBest | null>(null);
  readonly isNewBest = signal(false);
  readonly lastPoints = signal(0);

  private ticker: ReturnType<typeof setInterval> | null = null;
  private questionStartedAt = 0;
  private runStartedAt = 0;

  readonly total = computed(() => this.step().questions.length);
  readonly current = computed(() => this.step().questions[this.index()]);
  readonly questionNumber = computed(() => this.index() + 1);

  readonly totalMs = computed(() => this.step().secondsPerQuestion * 1000);
  readonly secondsLeft = computed(() => Math.ceil(this.msLeft() / 1000));
  readonly timePercent = computed(() => Math.max(0, Math.round((this.msLeft() / this.totalMs()) * 100)));
  /** Turns the bar red near the end — the only cue a child watching the
   *  question rather than the clock will notice. */
  readonly urgent = computed(() => this.timePercent() <= 25);

  readonly wasCorrect = computed(() => {
    const chosen = this.chosenOptionId();
    return chosen !== null && chosen === this.current()?.correctOptionId;
  });

  /** The best possible score, so the results read as a fraction not a
   *  number without a scale. */
  readonly maxScore = computed(() => this.total() * (BASE_POINTS + SPEED_BONUS));

  constructor() {
    // Loaded up front so the intro can show something to beat.
    queueMicrotask(() => this.loadBest());
  }

  ngOnDestroy(): void {
    this.stopTimer();
  }

  private loadBest(): void {
    const moduleId = this.moduleId();
    // No student means this is staff previewing the module: show the quiz
    // exactly as a child sees it, but never read or write anyone's score.
    if (!moduleId || !this.studentId()) return;
    this.http
      .get<{ exerciseId: string; values: { quiz?: { best?: QuizBest } } }[]>(
        `${environment.apiUrl}/progress/${moduleId}/my-submissions`,
        { withCredentials: true }
      )
      .subscribe({
        next: (rows) => {
          const mine = rows.find((r) => r.exerciseId === this.step().id);
          this.best.set(mine?.values?.quiz?.best ?? null);
        },
        // A missing best is not worth an error: the quiz plays fine without
        // one, and a child does not need to hear about a failed GET.
        error: () => this.best.set(null),
      });
  }

  start(): void {
    this.index.set(0);
    this.score.set(0);
    this.correctCount.set(0);
    this.isNewBest.set(false);
    this.runStartedAt = Date.now();
    this.askQuestion();
  }

  private askQuestion(): void {
    this.chosenOptionId.set(null);
    this.timedOut.set(false);
    this.lastPoints.set(0);
    this.msLeft.set(this.totalMs());
    this.questionStartedAt = Date.now();
    this.phase.set('question');
    this.startTimer();
  }

  private startTimer(): void {
    this.stopTimer();
    this.ticker = setInterval(() => {
      const remaining = this.totalMs() - (Date.now() - this.questionStartedAt);
      if (remaining <= 0) {
        this.msLeft.set(0);
        this.stopTimer();
        this.timedOut.set(true);
        this.phase.set('feedback');
        return;
      }
      this.msLeft.set(remaining);
    }, 100);
  }

  private stopTimer(): void {
    if (this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
  }

  answer(optionId: string): void {
    if (this.phase() !== 'question') return;
    this.stopTimer();
    this.chosenOptionId.set(optionId);

    if (optionId === this.current().correctOptionId) {
      // Scaled by time remaining, so a fast answer is worth more than a
      // slow one — the whole reason the clock is there.
      const bonus = Math.round(SPEED_BONUS * (this.msLeft() / this.totalMs()));
      const points = BASE_POINTS + bonus;
      this.lastPoints.set(points);
      this.score.update((s) => s + points);
      this.correctCount.update((c) => c + 1);
    }
    this.phase.set('feedback');
  }

  next(): void {
    if (this.index() + 1 >= this.total()) {
      this.finish();
      return;
    }
    this.index.update((i) => i + 1);
    this.askQuestion();
  }

  private finish(): void {
    this.stopTimer();
    this.phase.set('results');
    this.submitRun();
  }

  /** Replay without leaving — a personal best only means something if
   *  beating it is one tap away. */
  playAgain(): void {
    this.start();
  }

  /**
   * Saves the run on its own route, not through completeStep: that one
   * derives module status from `moduleCompleted`, so saving a replay
   * through it would flip a finished module back to 'in-progress'. The
   * player still reports completion normally when the student leaves.
   */
  private submitRun(): void {
    const moduleId = this.moduleId();
    const lessonId = this.lessonId();
    if (!moduleId || !lessonId || !this.studentId()) return;

    this.http
      .post<{ quiz?: { best?: QuizBest; isNewBest?: boolean } }>(
        `${environment.apiUrl}/progress/${moduleId}/quiz/${this.step().id}`,
        {
          lessonId,
          score: this.score(),
          correct: this.correctCount(),
          total: this.total(),
          elapsedMs: Date.now() - this.runStartedAt,
        },
        { withCredentials: true }
      )
      .subscribe({
        next: (res) => {
          if (res?.quiz?.best) this.best.set(res.quiz.best);
          this.isNewBest.set(Boolean(res?.quiz?.isNewBest));
        },
        // The run still shows its own score; only the saved best is lost,
        // and saying so mid-celebration helps nobody.
        error: () => {},
      });
  }

  finishGame(): void {
    this.continued.emit();
  }
}
