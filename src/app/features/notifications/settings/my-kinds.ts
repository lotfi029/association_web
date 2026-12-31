import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer, wasDone } from '@core/errors/lost-answer';
import type { MyNotificationKind } from '@data/notifications/notification.model';
import { NotificationsApiService } from '@data/notifications/notifications-api.service';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsSwitch } from '@ui/switch/switch';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { kindGroups } from './kind-groups';
import { KindNumbers } from './kind-numbers';
import { KIND_WORDS } from './notification-words';

/** «ما يصلني»: the kinds the person can receive, each on or off for them alone. */
@Component({
  selector: 'app-my-notification-kinds',
  imports: [AmsEmpty, AmsIcon, AmsLoadError, AmsLoading, AmsSwitch],
  template: `
    <p class="ns__note">أوقف ما لا تريده. يسري ذلك عليك وحدك.</p>
    @if (kinds.error()) {
      <ams-load-error message="تعذّر تحميل أنواع الإشعارات." (retried)="kinds.reload()" />
    } @else if (!kinds.hasValue()) {
      <ams-loading />
    } @else {
      @for (group of groups(); track group.id) {
        <section class="ns__group" [attr.data-module]="group.id">
          <h3 class="ns__module"><ams-icon [name]="group.icon" [size]="18" />{{ group.label }}</h3>
          <ul>
            @for (row of group.rows; track row.kind) {
              <li class="ns__row" [attr.data-kind]="row.kind">
                <span class="ns__words">
                  <span class="ns__name">{{ words[row.kind].name }}</span>
                  <span class="ns__when">{{ words[row.kind].when(row.number) }}</span>
                </span>
                <ams-switch [on]="row.isOn" [busy]="saving().has(row.kind)" [aria-label]="words[row.kind].name" (turned)="turn(row.kind, $event)" />
              </li>
            }
          </ul>
        </section>
      } @empty {
        <ams-empty message="لا إشعارات تصلك بصلاحياتك الحالية." />
      }
    }
  `,
  styleUrl: './settings-rows.scss',
})
export class MyNotificationKinds {
  private readonly api = inject(NotificationsApiService);
  private readonly numbers = inject(KindNumbers);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  protected readonly words = KIND_WORDS;
  protected readonly kinds = safeRxResource<readonly MyNotificationKind[], unknown>({ stream: () => this.numbers.afterSaves(() => this.api.myKinds()) });
  protected readonly groups = computed(() => kindGroups(this.kinds.value() ?? []));
  protected readonly saving = signal<ReadonlySet<number>>(new Set());

  /** The switch moves when the change is in. A window closed before that does not stop it. */
  protected turn(kind: number, isOn: boolean): void {
    this.saving.update((s) => new Set([...s, kind]));
    const done = (): void => this.saving.update((s) => new Set([...s].filter((k) => k !== kind)));
    this.api.turn(kind, isOn).subscribe({
      next: () => {
        done();
        this.kinds.value.update((rows) => rows?.map((r) => (r.kind === kind ? { ...r, isOn } : r)));
        this.toast.show(isOn ? 'سيصلك هذا الإشعار' : 'لن يصلك هذا الإشعار بعد الآن', 'success');
      },
      error: (error: HttpErrorResponse) => {
        if (noAnswer(error)) return this.lost(kind, isOn, done);
        done();
        this.errors.toastFor(error);
      },
    });
  }

  /** The kinds are read again, and the switch shows what the API holds. */
  private lost(kind: number, isOn: boolean, done: () => void): void {
    const say = (isDone: boolean): void => {
      done();
      this.toast.show(isDone ? wasDone('التغيير حُفظ') : mayBeDone('التغيير حُفظ'), isDone ? 'success' : 'danger');
    };
    this.api.myKinds().subscribe({
      next: (rows) => {
        const now = rows.find((r) => r.kind === kind);
        if (now) this.kinds.value.update((shown) => shown?.map((r) => (r.kind === kind ? now : r)));
        say(now?.isOn === isOn);
      },
      error: () => say(false),
    });
  }
}
