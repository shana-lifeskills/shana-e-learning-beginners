import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AuthService } from '../../core/services/auth.service';
import { MASCOT_IMAGE, avatarImage } from '../../shared/avatar-image';
import { Student } from '../../core/models/user.model';
import {
  Leaderboard,
  LeaderboardEntry,
  LeaderboardRange,
  StudentService,
} from '../../core/services/student.service';

const RANGE_TABS: { id: LeaderboardRange; label: string }[] = [
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: 'all', label: 'All time' },
];

/**
 * Where a student stands against the others in their own age group, ranked
 * by stars.
 *
 * Stars rather than an invented points score, so the number here is the same
 * number on their reward shelf. Names are shortened to a first name and an
 * initial by the server — this is a page children show each other.
 */
@Component({
  selector: 'app-leaderboard',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './leaderboard.html',
  styleUrl: './leaderboard.scss',
})
export class LeaderboardPage implements OnInit {
  private studentService = inject(StudentService);
  private auth = inject(AuthService);

  readonly rangeTabs = RANGE_TABS;
  readonly mascot = MASCOT_IMAGE;
  readonly range = signal<LeaderboardRange>('week');
  readonly board = signal<Leaderboard | null>(null);
  readonly loading = signal(true);

  readonly student = computed(() => this.auth.currentUser() as Student);

  /** The three podium places, in display order: 2nd, 1st, 3rd — the middle
   *  plinth is the tallest, so first place has to sit between the others. */
  readonly podium = computed(() => {
    const entries = this.board()?.entries ?? [];
    const [first, second, third] = entries;
    return [second, first, third].filter(Boolean) as LeaderboardEntry[];
  });

  /** Everyone from 4th down — the podium handles the top three. */
  readonly rest = computed(() => (this.board()?.entries ?? []).slice(3));

  /** Shown under the list when the student didn't make the visible rows, so
   *  they always learn their own standing. */
  readonly viewerBelowList = computed(() => {
    const board = this.board();
    if (!board?.viewerRank) return null;
    const shown = board.entries.some((e) => e.isViewer);
    return shown ? null : board.viewerRank;
  });

  readonly hasAnyStars = computed(() => (this.board()?.entries ?? []).some((e) => e.stars > 0));

  ngOnInit(): void {
    this.load();
  }

  setRange(range: LeaderboardRange): void {
    if (range === this.range()) return;
    this.range.set(range);
    this.load();
  }

  private load(): void {
    this.loading.set(true);
    this.studentService.getLeaderboard(this.range()).subscribe({
      next: (board) => {
        this.board.set(board);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  readonly avatarFor = avatarImage;

  /** The medal above each podium place. */
  medal(rank: number): string {
    return rank === 1 ? '👑' : rank === 2 ? '🥈' : '🥉';
  }

  /**
   * A short label for what a student is best at, worked out from the figures
   * we already hold rather than stored anywhere. Gives every child something
   * of their own on the board, not only the ones at the top.
   */
  trait(entry: LeaderboardEntry): string {
    const board = this.board();
    if (!board) return '';
    const entries = board.entries;
    const best = (pick: (e: LeaderboardEntry) => number) =>
      entries.reduce((a, b) => (pick(a) >= pick(b) ? a : b));

    if (entry.streakCount > 0 && best((e) => e.streakCount).id === entry.id) return 'Streak star';
    if (entry.modulesCompleted > 0 && best((e) => e.modulesCompleted).id === entry.id) return 'Module master';
    if (entry.stars > 0 && best((e) => e.stars).id === entry.id) return 'Star collector';
    if (entry.streakCount >= 5) return 'Shows up daily';
    if (entry.modulesCompleted >= 3) return 'Finishes what they start';
    if (entry.stars > 0) return 'On the climb';
    return 'Just getting started';
  }

  /** How many stars behind the next place up — the encouragement line's point. */
  readonly starsToNextRank = computed(() => {
    const board = this.board();
    const me = board?.viewerRank;
    if (!board || !me || me.rank === 1) return null;
    const above = board.entries.find((e) => e.rank === me.rank - 1);
    return above ? Math.max(0, above.stars - me.stars) : null;
  });

  /** Progress toward the place above, for the encouragement bar. */
  readonly progressToNext = computed(() => {
    const board = this.board();
    const me = board?.viewerRank;
    if (!board || !me) return 0;
    if (me.rank === 1) return 100;
    const above = board.entries.find((e) => e.rank === me.rank - 1);
    if (!above || above.stars === 0) return 100;
    return Math.min(100, Math.round((me.stars / above.stars) * 100));
  });

  /** Plinth heights, tallest in the middle. */
  plinthHeight(rank: number): number {
    return rank === 1 ? 150 : rank === 2 ? 110 : 85;
  }

  streakLabel(entry: LeaderboardEntry): string {
    return `${entry.streakCount}-day streak`;
  }

  modulesLabel(entry: LeaderboardEntry): string {
    return `${entry.modulesCompleted} ${entry.modulesCompleted === 1 ? 'module' : 'modules'}`;
  }
}
