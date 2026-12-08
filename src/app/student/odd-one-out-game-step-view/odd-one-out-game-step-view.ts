import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { OddOneOutGameStep } from '../../core/models/module.model';

@Component({
  selector: 'app-odd-one-out-game-step-view',
  standalone: true,
  templateUrl: './odd-one-out-game-step-view.html',
  styleUrl: './odd-one-out-game-step-view.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OddOneOutGameStepView {
  readonly step = input.required<OddOneOutGameStep>();
  readonly continued = output<void>();

  readonly roundIndex = signal(0);
  /** Option id that was just picked wrongly — drives the shake. */
  readonly wrongId = signal<string | null>(null);
  /** Set once the round is answered, so the reason can be read before moving on. */
  readonly revealed = signal(false);

  readonly round = computed(() => this.step().rounds[this.roundIndex()] ?? null);
  readonly total = computed(() => this.step().rounds.length);
  readonly solvedCount = computed(() => this.roundIndex());
  readonly finished = computed(() => this.roundIndex() >= this.total());

  choose(optionId: string): void {
    if (this.revealed()) return;
    const round = this.round();
    if (!round) return;

    if (optionId === round.oddOptionId) {
      this.revealed.set(true);
      return;
    }

    this.wrongId.set(optionId);
    setTimeout(() => this.wrongId.set(null), 600);
  }

  /** Only shown once answered, so this always moves forward. */
  next(): void {
    this.revealed.set(false);
    this.wrongId.set(null);
    this.roundIndex.update((i) => i + 1);
  }

  finish(): void {
    if (this.finished()) this.continued.emit();
  }
}
