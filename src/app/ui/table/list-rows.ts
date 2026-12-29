import { InjectionToken, type Signal, type TemplateRef, type WritableSignal } from '@angular/core';

/** What a list has to know of the table in it, before there is a row to measure. */
export interface ListTable {
  /** The table is the list (`asList`). */
  readonly asList: Signal<boolean>;
  /** One row's height; a card's, about, while the rows are cards. */
  readonly rowHeight: Signal<number>;
  /** The height over the rows: the column titles, which cards have not, and the line of the table's own button. */
  readonly head: Signal<number>;
}

/** The list a table stands in (`ams-list-frame`): it scrolls the rows and counts how many fit, so the table does neither. */
export interface ListRows {
  readonly table: WritableSignal<ListTable | null>;
  /** The pager of a table that brings its own (`ams-paged-table`): it stays under the rows. */
  readonly pager: WritableSignal<TemplateRef<unknown> | null>;
}
export const AMS_LIST_ROWS = new InjectionToken<ListRows | null>('AMS_LIST_ROWS');
