import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmsDialog } from '@ui/dialog/dialog';

/**
 * K-R3 (record A): a kitchen record (a line, a request, a run, a distribution) opened from its list in a floating window,
 * never a side panel. The record's own page component is projected inside (it takes `recordId`), so the window and the
 * full page are one screen; «فتح كصفحة كاملة» goes to the record's route (bookmarks and links still land there).
 */
@Component({
  selector: 'app-kitchen-record-window',
  imports: [AmsDialog, RouterLink],
  template: `
    <ams-dialog [open]="!!recordId()" [title]="title()" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="record-window" (closed)="closed.emit()">
      @if (recordId(); as id) {
        <p class="record-window__full">
          <a [routerLink]="[route(), id]" data-testid="record-window-full">فتح كصفحة كاملة</a>
        </p>
        <ng-content />
      }
    </ams-dialog>
  `,
  styles: `
    .record-window__full {
      margin: 0 0 var(--s3);
      font-size: var(--fs-sm);
      text-align: end;
    }
  `,
})
export class KitchenRecordWindow {
  readonly recordId = input<string | null>(null);
  readonly title = input.required<string>();
  /** The record's full-page route, e.g. `/kitchen/lines`. */
  readonly route = input.required<string>();
  readonly closed = output<void>();
}
