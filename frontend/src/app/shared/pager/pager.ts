import { Component, computed, input, model } from '@angular/core';

/** Page numbers shown on each side of the current page. */
const NEIGHBOURS = 1;

/** A page number, or null for a gap in the numbers (shown as "…"). */
type PageItem = number | null;

/** How many pages `total` items fill, at least 1. */
export function pageCountOf(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** The items on one page (pages start at 1). */
export function pageOf<T>(
  items: readonly T[],
  page: number,
  size: number,
): T[] {
  const start = (page - 1) * size;
  return items.slice(start, start + size);
}

/**
 * "Showing 11–20 of 34" with Previous, page numbers, and Next. Hidden when
 * everything fits on one page. Bind `[(page)]`; the list does the slicing
 * with pageOf().
 */
@Component({
  selector: 'app-pager',
  templateUrl: './pager.html',
  styleUrl: './pager.scss',
})
export class Pager {
  /** The current page, starting at 1. */
  readonly page = model.required<number>();
  readonly total = input.required<number>();
  readonly pageSize = input.required<number>();
  /** What is being listed, for screen readers, e.g. "job postings". */
  readonly label = input.required<string>();

  protected readonly pageCount = computed(() =>
    pageCountOf(this.total(), this.pageSize()),
  );
  protected readonly first = computed(
    () => (this.page() - 1) * this.pageSize() + 1,
  );
  protected readonly last = computed(() =>
    Math.min(this.page() * this.pageSize(), this.total()),
  );

  /** e.g. 1 … 4 5 6 … 12: both ends and the pages around this one. */
  protected readonly items = computed(() => {
    const count = this.pageCount();
    const current = this.page();
    const items: PageItem[] = [];
    for (let n = 1; n <= count; n++) {
      const isNear = Math.abs(n - current) <= NEIGHBOURS;
      if (n === 1 || n === count || isNear) {
        items.push(n);
      } else if (items.at(-1) !== null) {
        items.push(null);
      }
    }
    return items;
  });

  protected go(page: number): void {
    this.page.set(Math.min(Math.max(page, 1), this.pageCount()));
  }
}
