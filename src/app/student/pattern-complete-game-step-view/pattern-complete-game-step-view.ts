import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { PatternCompleteGameStep } from '../../core/models/module.model';

@Component({
  selector: 'app-pattern-complete-game-step-view',
  standalone: true,
  templateUrl: './pattern-complete-game-step-view.html',
  styleUrl: './pattern-complete-game-step-view.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PatternCompleteGameStepView {
  readonly step = input.required<PatternCompleteGameStep>();
  readonly continued = output<void>();

  readonly roundIndex = signal(0);
  /** The option just picked wrongly — drives the shake. */
  readonly wrongChoice = signal<string | null>(null);
  /** The accepted answer, shown dropped into the gap before moving on. */
  readonly filled = signal<string | null>(null);

  readonly round = computed(() => this.step().rounds[this.roundIndex()] ?? null);
  readonly total = computed(() => this.step().rounds.length);
  readonly solvedCount = computed(() => this.roundIndex());
  readonly finished = computed(() => this.roundIndex() >= this.total());

  choose(option: string): void {
    if (this.filled()) return;
    const round = this.round();
    if (!round) return;

    if (option === round.answer) {
      this.filled.set(option);
      // Let the completed pattern sit on screen for a beat — seeing it whole
      // is what makes the pattern click, so it shouldn't vanish instantly.
      setTimeout(() => {
        this.filled.set(null);
        this.roundIndex.update((i) => i + 1);
      }, 900);
      return;
    }

    this.wrongChoice.set(option);
    setTimeout(() => this.wrongChoice.set(null), 600);
  }

  finish(): void {
    if (this.finished()) this.continued.emit();
  }
}
