import { Component, inject, output, signal, viewChild } from '@angular/core';
import { AmsDrawer, type DrawerTab } from '@ui/drawer/drawer';
import { NotificationDaysForEveryone } from './days-for-everyone';
import { KindNumbers } from './kind-numbers';
import { MyNotificationKinds } from './my-kinds';
import { PushThisDevice } from './this-device';

const TABS: readonly DrawerTab[] = [
  { id: 'mine', label: 'ما يصلني' },
  { id: 'days', label: 'المواعيد للجميع' },
];

/** «إعدادات الإشعارات» (association_docs#296), over the list: this device, what reaches the person, and, for who may set them, the days for everyone. */
@Component({
  selector: 'app-notification-settings',
  imports: [AmsDrawer, MyNotificationKinds, NotificationDaysForEveryone, PushThisDevice],
  providers: [KindNumbers],
  template: `
    <ams-drawer
      title="إعدادات الإشعارات"
      sizeKey="notification-settings"
      [open]="true"
      [tallOnPhone]="true"
      [tabs]="tabs"
      [dirty]="days()?.unsaved() ?? false"
      [(activeTabId)]="tab"
      (closed)="closed.emit()"
      data-testid="notification-settings-window"
    >
      @if (tab() === 'days') {
        <app-notification-days />
      } @else {
        <app-push-this-device />
        <app-my-notification-kinds />
      }
    </ams-drawer>
  `,
  host: { style: 'display: contents' },
})
export class NotificationSettingsWindow {
  readonly closed = output<void>();
  protected readonly tabs = inject(KindNumbers).allowed() ? TABS : [];
  protected readonly tab = signal('mine');
  protected readonly days = viewChild(NotificationDaysForEveryone);
}
