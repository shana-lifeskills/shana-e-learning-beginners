import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { WordBuilderGameStep } from '../../core/models/module.model';

interface Tile {
  /** Position-stable id, so repeated letters stay distinguishable. */
  id: number;
  letter: string;
}

@Component({
  selector: 'app-word-builder-game-step-view',
  standalone: true,
  templateUrl: './word-builder-game-step-view.html',
  styleUrl: './word-builder-game-step-view.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WordBuilderGameStepView {
  readonly step = input.required<WordBuilderGameStep>();
  readonly continued = output<void>();

  readonly roundIndex = signal(0);
  /** Tile ids placed into the slots, in order. */
  readonly placed = signal<number[]>([]);
  readonly wrong = signal(false);

  readonly round = computed(() => this.step().rounds[this.roundIndex()] ?? null);
  readonly total = computed(() => this.step().rounds.length);
  readonly solvedCount = computed(() => this.roundIndex());
  readonly finished = computed(() => this.roundIndex() >= this.total());

  readonly target = computed(() => (this.round()?.word ?? '').toUpperCase());

  /**
   * The tray for this round: the word's own letters plus any distractors,
   * shuffled deterministically off the round id so the arrangement doesn't
   * reshuffle on every change-detection pass (which would make tiles jump
   * around mid-tap).
   */
  readonly tiles = computed<Tile[]>(() => {
    const round = this.round();
    if (!round) return [];
    const letters = [...round.word.toUpperCase(), ...(round.distractors ?? []).map((d) => d.toUpperCase())];
    return this.shuffle(letters, round.id).map((letter, id) => ({ id, letter }));
  });

  /** Slots rendered left to right; null where nothing has been placed yet. */
  readonly slots = computed<(Tile | null)[]>(() => {
    const placed = this.placed();
    const tiles = this.tiles();
    return Array.from({ length: this.target().length }, (_, i) => {
      const tileId = placed[i];
      return tileId === undefined ? null : (tiles.find((t) => t.id === tileId) ?? null);
    });
  });

  readonly isFull = computed(() => this.placed().length === this.target().length);

  isUsed(tileId: number): boolean {
    return this.placed().includes(tileId);
  }

  placeTile(tile: Tile): void {
    if (this.isUsed(tile.id) || this.isFull() || this.wrong()) return;
    this.placed.update((ids) => [...ids, tile.id]);
    if (this.placed().length === this.target().length) this.check();
  }

  /** Tapping a filled slot returns that letter to the tray. */
  clearSlot(index: number): void {
    if (this.wrong()) return;
    this.placed.update((ids) => ids.filter((_, i) => i !== index));
  }

  private check(): void {
    const spelled = this.slots()
      .map((t) => t?.letter ?? '')
      .join('');
    if (spelled === this.target()) {
      this.advance();
      return;
    }
    // Hold the wrong word visible for a beat before clearing, so the learner
    // sees what they spelled rather than it vanishing under their finger.
    this.wrong.set(true);
    setTimeout(() => {
      this.wrong.set(false);
      this.placed.set([]);
    }, 700);
  }

  private advance(): void {
    this.placed.set([]);
    this.roundIndex.update((i) => i + 1);
  }

  finish(): void {
    if (this.finished()) this.continued.emit();
  }

  /** Seeded Fisher-Yates, so a given round always shuffles the same way. */
  private shuffle(letters: string[], seed: string): string[] {
    const out = [...letters];
    let hash = 0;
    for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    for (let i = out.length - 1; i > 0; i -= 1) {
      hash = (hash * 1103515245 + 12345) >>> 0;
      const j = hash % (i + 1);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }
}
