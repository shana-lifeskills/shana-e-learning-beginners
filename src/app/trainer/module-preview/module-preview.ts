import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Module } from '../../core/models/module.model';
import { ModuleService } from '../../core/services/module.service';
import { StepViewHost } from '../../student/module-player/step-view-host';

/**
 * Lets staff walk a module the way a child does.
 *
 * Deliberately not the student player with a flag: that component is welded
 * to progress — it calls startOrResumeModule, writes StudentModuleProgress
 * rows and awards stars, badges and trophies. A trainer clicking through to
 * check one question would appear on the leaderboard holding a trophy, and
 * staff rows in the progress tables would quietly skew the analytics the
 * same screens report.
 *
 * So this renders the identical step views with identical styling, and
 * nothing else: no progress call, no reward, no submission. Navigation is
 * by position rather than by completion, because staff need to jump to the
 * exercise a student asked about, not earn their way to it.
 *
 * studentId is passed as empty on purpose. The step views that talk to the
 * API read it, and treat its absence as "preview — don't record anything".
 */
@Component({
  selector: 'app-module-preview',
  standalone: true,
  imports: [RouterLink, StepViewHost],
  templateUrl: './module-preview.html',
  styleUrl: './module-preview.scss',
})
export class ModulePreview {
  private route = inject(ActivatedRoute);
  private moduleService = inject(ModuleService);

  readonly module = signal<Module | null>(null);
  readonly loading = signal(true);
  readonly notFound = signal(false);

  readonly lessonIndex = signal(0);
  readonly exerciseIndex = signal(0);

  readonly lessons = computed(() => this.module()?.lessons ?? []);
  readonly lesson = computed(() => this.lessons()[this.lessonIndex()] ?? null);
  readonly exercises = computed(() => this.lesson()?.exercises ?? []);
  readonly exercise = computed(() => this.exercises()[this.exerciseIndex()] ?? null);

  readonly exerciseCount = computed(() => this.exercises().length);
  readonly lessonCount = computed(() => this.lessons().length);

  /** Position across the whole module, so staff can say "step 12 of 40"
   *  rather than counting lessons in their head. */
  readonly stepNumber = computed(() => {
    let n = 0;
    for (let i = 0; i < this.lessonIndex(); i++) n += this.lessons()[i].exercises.length;
    return n + this.exerciseIndex() + 1;
  });
  readonly totalSteps = computed(() =>
    this.lessons().reduce((sum, l) => sum + l.exercises.length, 0)
  );

  readonly isFirst = computed(() => this.lessonIndex() === 0 && this.exerciseIndex() === 0);
  readonly isLast = computed(
    () =>
      this.lessonIndex() === this.lessonCount() - 1 &&
      this.exerciseIndex() === this.exerciseCount() - 1
  );

  constructor() {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.notFound.set(true);
      this.loading.set(false);
      return;
    }
    this.moduleService.getModuleById(id).subscribe({
      next: (mod) => {
        if (!mod) this.notFound.set(true);
        this.module.set(mod ?? null);
        this.loading.set(false);
      },
      error: () => {
        this.notFound.set(true);
        this.loading.set(false);
      },
    });
  }

  goToLesson(index: number): void {
    this.lessonIndex.set(index);
    this.exerciseIndex.set(0);
  }

  next(): void {
    if (this.exerciseIndex() + 1 < this.exerciseCount()) {
      this.exerciseIndex.update((i) => i + 1);
      return;
    }
    if (this.lessonIndex() + 1 < this.lessonCount()) {
      this.lessonIndex.update((i) => i + 1);
      this.exerciseIndex.set(0);
    }
  }

  previous(): void {
    if (this.exerciseIndex() > 0) {
      this.exerciseIndex.update((i) => i - 1);
      return;
    }
    if (this.lessonIndex() > 0) {
      const target = this.lessonIndex() - 1;
      this.lessonIndex.set(target);
      this.exerciseIndex.set(Math.max(0, this.lessons()[target].exercises.length - 1));
    }
  }

  /** A step view saying "I'm done" moves the preview on, exactly as
   *  Continue does for a child — but without recording anything. */
  onStepContinue(): void {
    this.next();
  }
}
