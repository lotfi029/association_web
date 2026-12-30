import { Component, computed, input } from '@angular/core';

/** The names of records as the server writes them: a document number among the Arabic words («PO-000012 · شركة النور») is read left to
 * right, on its own. */
@Component({
  selector: 'app-notification-text',
  template: `@for (part of parts(); track $index) {@if ($odd) {<bdi dir="ltr">{{ part }}</bdi>} @else {{{ part }}}}`,
  host: { style: 'display: contents' },
})
export class NotificationText {
  readonly text = input.required<string>();

  /** Words between the codes, and the codes at the odd places. */
  protected readonly parts = computed(() => this.text().split(/([A-Za-z][A-Za-z0-9]*(?:[-_/.][A-Za-z0-9]+)*)/));
}
