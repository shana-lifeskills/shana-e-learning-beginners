import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  OnDestroy,
  ViewContainerRef,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Exercise } from '../../core/models/module.model';
import { ExerciseAnswer } from '../exercise-view/exercise-view';
import { STEP_VIEWS } from './step-view-registry';

/**
 * Renders whichever step view the current exercise calls for, loading it on
 * demand.
 *
 * The player used to name all 236 step views inline in one template, which
 * cost 356 seconds of every build in template type-checking and bundled them
 * into a single 2.9 MB chunk. Here the component class is fetched only when
 * a student actually reaches that kind of step, so each one is its own small
 * chunk and the player's own template stays tiny.
 *
 * `ViewContainerRef.createComponent` rather than `NgComponentOutlet` because
 * the step views have varied outputs (`continued` / `submitted` /
 * `completed` / `answered`) and the outlet has no way to subscribe to them.
 * Creating the component by hand gives access to the instance, at the cost
 * of wiring inputs and outputs explicitly — which is what the registry
 * describes.
 */
@Component({
  selector: 'app-step-view-host',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // No wrapper element here: the player decides between .story-shell and the
  // shared .exercise-shell (which carries a `flush` modifier for a few
  // types), and nesting another div inside those would change the layout.
  template: `
    @if (unknownType()) {
      <p class="step-view-error">
        This activity type ({{ unknownType() }}) isn't available yet. Please tell your trainer.
      </p>
    }
    <ng-container #outlet />
  `,
  styles: [`
    :host { display: contents; }
    .step-view-error {
      padding: 1rem;
      border-radius: 0.85rem;
      background: #fff4e5;
      font-weight: 600;
      color: #7a4a00;
    }
  `],
})
export class StepViewHost implements OnDestroy {
  private readonly viewContainer = viewChild.required('outlet', { read: ViewContainerRef });
  private readonly destroyRef = inject(DestroyRef);

  /** The exercise to render. Its `type` selects the component. Typed as the
   *  app's Exercise union, the same thing the player's activeExercise()
   *  produces, so a step the player can hold is one this can be handed. */
  readonly step = input.required<Exercise>();
  readonly studentId = input<string>('');
  readonly moduleId = input<string>('');
  readonly lessonId = input<string>('');

  /** Forwarded from whichever of the step view's outputs fired. `continueAs`
   *  from the registry travels with it so the player knows which of its two
   *  continue handlers to run — that distinction used to live in the markup. */
  readonly continued = output<{ continueAs: 'step' | 'card' | 'storyTabs'; payload: unknown }>();
  /** Payload shapes match the player's existing handlers exactly — the step
   *  views already emitted these, the old template just bound them directly. */
  readonly submitted = output<Record<string, string>>();
  readonly answered = output<ExerciseAnswer>();

  readonly unknownType = signal<string | null>(null);

  /** Guards against a slow import resolving after the student has already
   *  moved on — without this, an earlier step can appear over a later one. */
  private renderToken = 0;

  constructor() {
    effect(() => {
      const step = this.step();
      const container = this.viewContainer();
      void this.render(step, container);
    });
  }

  private async render(step: Exercise, container: ViewContainerRef): Promise<void> {
    const token = ++this.renderToken;
    const entry = STEP_VIEWS[step.type];

    container.clear();
    this.unknownType.set(entry ? null : step.type);
    if (!entry) return;

    const componentType = await entry.load();
    if (token !== this.renderToken) return;

    const ref = container.createComponent(componentType);

    ref.setInput(entry.inputKey ?? 'step', step);
    for (const key of entry.context ?? []) {
      // A lookup rather than a ternary chain: adding another context key
      // shouldn't mean re-reading a nested conditional to see what the
      // fall-through case silently became.
      const value = { studentId: this.studentId(), moduleId: this.moduleId(), lessonId: this.lessonId() }[key];
      ref.setInput(key, value);
    }

    const continueAs = entry.continueAs ?? 'step';
    const instance = ref.instance as Record<string, unknown>;

    // The step views emit different things depending on what they are, so
    // subscribe to whichever of the four exist rather than assuming one.
    this.subscribe(instance, 'continued', (payload) => this.continued.emit({ continueAs, payload }));
    this.subscribe(instance, 'completed', (payload) => this.continued.emit({ continueAs, payload }));
    this.subscribe(instance, 'submitted', (payload) => this.submitted.emit(payload as Record<string, string>));
    this.subscribe(instance, 'answered', (payload) => this.answered.emit(payload as ExerciseAnswer));

    ref.changeDetectorRef.markForCheck();
  }

  /** Works for both `output()` and the older `EventEmitter`, since the step
   *  views are a mix of the two and both expose `subscribe`. */
  private subscribe(instance: Record<string, unknown>, name: string, handler: (payload: unknown) => void): void {
    const emitter = instance[name] as EventEmitter<unknown> | undefined;
    if (!emitter || typeof emitter.subscribe !== 'function') return;
    const sub = emitter.subscribe(handler);
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  ngOnDestroy(): void {
    this.renderToken += 1;
  }
}
