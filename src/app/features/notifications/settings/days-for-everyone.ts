import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer, wasDone } from '@core/errors/lost-answer';
import { AmsField } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { kindGroups } from './kind-groups';
import { KindNumbers, type KindNumber } from './kind-numbers';
import { KIND_WORDS } from './notification-words';

/** «المواعيد للجميع»: how many days each kind follows (or hours, where the row says so), for every user. A number is saved when its field is left, or on Enter. */
@Component({
  selector: 'app-notification-days',
  imports: [AmsField, AmsIcon, AmsLoadError, AmsLoading],
  template: `
    <p class="ns__note">هذه المواعيد تسري على كل المستخدمين.</p>
    @if (numbers.error()) {
      <ams-load-error message="تعذّر تحميل المواعيد." (retried)="numbers.reload()" />
    } @else if (!numbers.hasValue()) {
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
                  <span class="ns__when">{{ words[row.kind].when(row.value) }}</span>
                  @if (refused()[row.kind]; as why) {
                    <span class="ns__error" [id]="'ns-error-' + row.kind" role="alert">{{ why }}</span>
                  }
                </span>
                <span class="ns__number">
                  <ams-field
                    kind="number"
                    [aria-label]="words[row.kind].name + (row.inHours ? '، بالساعات' : '، بالأيام')"
                    [minValue]="row.least"
                    [maxValue]="row.most"
                    [step]="1"
                    [value]="shown(row)"
                    [invalidBy]="refused()[row.kind] ? 'ns-error-' + row.kind : null"
                    (valueChange)="type(row.kind, $event)"
                    (focusout)="save(row)"
                    (keydown.enter)="save(row)"
                  />
                </span>
              </li>
            }
          </ul>
        </section>
      }
    }
  `,
  styleUrl: './settings-rows.scss',
})
export class NotificationDaysForEveryone {
  private readonly store = inject(KindNumbers);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  protected readonly words = KIND_WORDS;
  protected readonly numbers = safeRxResource<readonly KindNumber[], unknown>({ stream: () => this.store.all() });
  protected readonly groups = computed(() => kindGroups(this.numbers.value() ?? []));
  /** What is written in a field and not saved: null is an empty field. */
  protected readonly typed = signal<Readonly<Record<number, number | null | undefined>>>({});
  readonly unsaved = computed(() => Object.values(this.typed()).some((value) => value !== undefined));
  /** Why a number was not saved, under its name. */
  protected readonly refused = signal<Readonly<Record<number, string | null>>>({});
  private readonly saving = new Set<number>();
  /** Left again while its save was on the way. */
  private readonly leftAgain = new Set<number>();
  private closed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.closed = true));
  }

  protected shown(row: KindNumber): number | null {
    const typed = this.typed()[row.kind];
    return typed === undefined ? row.value : typed;
  }

  protected type(kind: number, value: number | null): void {
    this.typed.update((t) => ({ ...t, [kind]: value }));
    this.refuse(kind, null);
  }

  /** Nothing is sent for a number that is as it was, or not a whole one within its limits. */
  protected save(row: KindNumber): void {
    const { kind, least, most } = row;
    const value = this.typed()[kind];
    if (value === undefined) return;
    if (this.saving.has(kind)) {
      this.leftAgain.add(kind);
      return;
    }
    if (value === row.value) return this.forget(kind);
    if (value === null || !Number.isInteger(value) || value < least || value > most) return this.refuse(kind, `اكتب رقمًا من ${least} إلى ${most}.`);
    this.saving.add(kind);
    // A window closed before the answer does not stop it: a refusal is then said in a toast.
    this.store.save(kind, value).subscribe({
      next: () => this.saved(row, value, 'حُفظ'),
      error: (error: HttpErrorResponse) => {
        if (noAnswer(error)) this.lost(row, value);
        else this.notSaved(kind, this.errors.refusalFor(error));
      },
    });
  }

  private saved(row: KindNumber, value: number, said: string): void {
    const { kind } = row;
    this.saving.delete(kind);
    this.numbers.value.update((rows) => rows?.map((r) => (r.kind === kind ? { ...r, value } : r)));
    this.refuse(kind, null);
    this.toast.show(said, 'success');
    if (this.typed()[kind] === value) this.forget(kind);
    if (this.leftAgain.delete(kind)) this.save({ ...row, value });
  }

  private notSaved(kind: number, why: string): void {
    this.saving.delete(kind);
    this.leftAgain.delete(kind);
    if (this.closed) this.toast.show(why, 'danger');
    else this.refuse(kind, why);
  }

  /** The answer was lost: the numbers are read again, and this one is saved when it is what was sent. */
  private lost(row: KindNumber, value: number): void {
    const may = (): void => this.notSaved(row.kind, mayBeDone('الرقم حُفظ'));
    this.store.all().subscribe({
      next: (rows) => (rows.some((r) => r.kind === row.kind && r.value === value) ? this.saved(row, value, wasDone('الرقم حُفظ')) : may()),
      error: may,
    });
  }

  private forget(kind: number): void {
    this.typed.update((t) => ({ ...t, [kind]: undefined }));
  }

  private refuse(kind: number, why: string | null): void {
    this.refused.update((r) => ({ ...r, [kind]: why }));
  }
}
