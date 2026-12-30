import { Component, computed, effect, inject, input, linkedSignal, output, untracked } from '@angular/core';
import { NotificationNumber } from '@core/notifications/notification-number';
import type { NotificationDetail, NotificationKind } from '@data/notifications/notification.model';
import { NotificationsApiService } from '@data/notifications/notifications-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';

/** One notification with the records that still wait, each with its button (association_docs#293). It is read again each time the
 * number of the bell is, so what is finished meanwhile leaves it. */
@Component({
  selector: 'app-notification-records',
  imports: [AmsButton, AmsDrawer],
  template: `
    <ams-drawer [title]="kind()?.pageLabel ?? detail().titleAr" sizeKey="notifications" [open]="true" [tallOnPhone]="true" (closed)="closed.emit()" data-testid="notification-window">
      <div amsDrawerLead class="ntf-one__lead">
        @if (kind()) {
          <p>من الإشعار: {{ detail().titleAr }}</p>
        }
        @if (left(); as left) {
          <strong>{{ left }}</strong>
        }
      </div>
      <ul class="ntf-one">
        @for (r of now().records; track r.recordId) {
          <li [attr.data-record]="r.recordId">
            <strong>{{ r.nameAr }}</strong>
            @if (action(); as kind) {
              <ams-button variant="primary" [aria-label]="kind.action + ': ' + r.nameAr" (click)="acted.emit(r.recordId)">{{ kind.action }}</ams-button>
            }
          </li>
        } @empty {
          <li>تم، ولا شيء ينتظر هنا.</li>
        }
      </ul>
    </ams-drawer>
  `,
  styles: `
    .ntf-one__lead { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--s2); padding: var(--s3) var(--s4); border-bottom: 1px solid var(--border); font-size: var(--fs-sm); }
    .ntf-one__lead p { margin: 0; color: var(--text-2); }
    .ntf-one { margin: 0; padding: 0; list-style: none; }
    .ntf-one li { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); min-height: 60px; padding: var(--s2) 0; border-bottom: 1px solid var(--border); }
    .ntf-one strong { min-width: 0; overflow-wrap: anywhere; }
  `,
  host: { style: 'display: contents' },
})
export class NotificationRecordsWindow {
  private readonly api = inject(NotificationsApiService);
  private readonly number = inject(NotificationNumber);

  /** As it was read when it was opened. */
  readonly detail = input.required<NotificationDetail>();
  /** Null for a kind this app does not know. */
  readonly kind = input<NotificationKind | null>(null);
  /** The button of this record was pressed. */
  readonly acted = output<string>();
  readonly closed = output<void>();

  protected readonly now = linkedSignal(() => this.detail());
  protected readonly action = computed(() => (this.kind()?.allowed() ? this.kind() : null));
  protected readonly left = computed(() => {
    const { total, records } = this.now();
    return records.length > 0 && records.length < total ? `بقي ${records.length} من ${total}` : null;
  });

  constructor() {
    const opened = this.number.answers();
    effect((onCleanup) => {
      if (this.number.answers() === opened) return;
      // One that fails changes nothing on screen; the next answer asks again.
      const reading = this.api.get(untracked(this.detail).id).subscribe({ next: (now) => this.now.set(now), error: () => undefined });
      onCleanup(() => reading.unsubscribe());
    });
  }
}
