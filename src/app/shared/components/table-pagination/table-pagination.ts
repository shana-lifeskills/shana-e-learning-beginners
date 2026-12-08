import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

/**
 * Prev/next pager for the admin tables. Pure presentation — the parent owns
 * the current page and does the slicing, so this stays usable by any table.
 *
 * Hidden entirely when everything fits on one page, so short lists don't
 * carry a control that can't do anything.
 */
@Component({
  selector: 'app-table-pagination',
  standalone: true,
  templateUrl: './table-pagination.html',
  styleUrl: './table-pagination.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TablePagination {
  readonly page = input.required<number>();
  readonly totalItems = input.required<number>();
  readonly pageSize = input(20);
  /** What this page of rows is called in the summary, e.g. "students". */
  readonly itemLabel = input('records');
  readonly pageChange = output<number>();

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.totalItems() / this.pageSize())));
  readonly rangeStart = computed(() => (this.totalItems() === 0 ? 0 : (this.page() - 1) * this.pageSize() + 1));
  readonly rangeEnd = computed(() => Math.min(this.page() * this.pageSize(), this.totalItems()));

  readonly canPrev = computed(() => this.page() > 1);
  readonly canNext = computed(() => this.page() < this.totalPages());

  prev(): void {
    if (this.canPrev()) this.pageChange.emit(this.page() - 1);
  }

  next(): void {
    if (this.canNext()) this.pageChange.emit(this.page() + 1);
  }
}
