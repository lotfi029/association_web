import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer } from '@core/errors/lost-answer';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { KITCHEN_NUMBER_BOUNDS as BOUNDS, type ProductionSettings } from '@data/kitchen/models/kv2.model';
import { AmsField } from '@ui/field/field';
import { AmsSettingsCard } from '@ui/settings-card/settings-card';
import { draftOver } from '@util/draft-over';
import { ToastBus } from '@util/toast-bus';

/** The numbers of the kitchen's settings. */
const FIELDS = [
  { key: 'mealsExpiringHours', label: 'التنبيه قبل انتهاء صلاحية الوجبات (ساعة)', unit: 'عدد الساعات' },
  { key: 'draftOrderDays', label: 'التنبيه بعد بقاء أمر الشراء دون تأكيد (يوم)', unit: 'عدد الأيام' },
  { key: 'lineShortDays', label: 'التنبيه قبل موعد بند إنتاج تنقصه المواد (يوم)', unit: 'عدد الأيام' },
  { key: 'lineFinishDays', label: 'التنبيه بعد بدء بند إنتاج لم يُنهَ (يوم)', unit: 'عدد الأيام' },
] as const;
type FieldKey = (typeof FIELDS)[number]['key'];
type Times = Record<FieldKey, number | null>;

/** «مواعيد المتابعة» (association_docs#300, #301): when the kitchen's pages and its notifications count something as waiting. Saved by its own
 * button; its page asks `changed` and `saving` before it is left. An API without these numbers has no card. */
@Component({
  selector: 'app-kitchen-follow-up-times',
  imports: [AmsField, AmsSettingsCard],
  template: `
    @if (edit.form(); as form) {
      <ams-settings-card
        data-testid="kitchen-times"
        heading="مواعيد المتابعة"
        hint="تتبعها صفحات المطبخ وإشعاراته."
        saveLabel="حفظ المواعيد"
        [canEdit]="canEdit()"
        [changed]="changed()"
        [saving]="saving()"
        [error]="refusal()"
        (saved)="save()"
      >
        @for (f of fields; track f.key) {
          <ams-field
            kind="number"
            [label]="f.label"
            [step]="1"
            [minValue]="bounds[f.key].min"
            [maxValue]="bounds[f.key].max"
            [disabled]="!canEdit() || saving()"
            [error]="wrong().includes(f.key) ? f.unit + ' من ' + bounds[f.key].min + ' إلى ' + bounds[f.key].max + '.' : null"
            [value]="form[f.key]"
            (valueChange)="set(f.key, $event)"
          />
        }
      </ams-settings-card>
    }
  `,
})
export class FollowUpTimes {
  private readonly api = inject(KitchenProductionApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly destroyed = inject(DestroyRef);

  readonly settings = input.required<ProductionSettings>();
  readonly canEdit = input.required<boolean>();
  readonly saved = output<ProductionSettings>();

  protected readonly fields = FIELDS;
  protected readonly bounds = BOUNDS;
  protected readonly edit = draftOver<Times>(() => {
    const { mealsExpiringHours, draftOrderDays, lineShortDays, lineFinishDays } = this.settings();
    return mealsExpiringHours && draftOrderDays && lineShortDays && lineFinishDays ? { mealsExpiringHours, draftOrderDays, lineShortDays, lineFinishDays } : null;
  });
  readonly changed = computed(() => this.edit.changed());
  readonly saving = signal(false);
  protected readonly refusal = signal('');
  /** The fields the last save found out of their bounds, until they are edited. */
  protected readonly wrong = signal<readonly FieldKey[]>([]);

  protected set(key: FieldKey, value: number | null): void {
    this.edit.set(key, value);
    this.refusal.set('');
    this.wrong.update((keys) => keys.filter((k) => k !== key));
  }

  protected async save(): Promise<void> {
    const form = this.edit.form();
    if (!form) return;
    this.wrong.set(FIELDS.filter((f) => !Number.isInteger(form[f.key]) || form[f.key]! < BOUNDS[f.key].min || form[f.key]! > BOUNDS[f.key].max).map((f) => f.key));
    if (this.wrong().length) return;
    this.refusal.set('');
    this.saving.set(true);
    try {
      const now = await firstValueFrom(this.api.updateSettings({ defaultWarehouseId: null, ...form }));
      this.show(now);
      this.edit.clear();
    } catch (e) {
      if (noAnswer(e)) await this.lost(form);
      else this.say(e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'حدث خطأ.');
    } finally {
      this.saving.set(false);
    }
  }

  /** The numbers are read again: they are saved when they are the ones that were sent. */
  private async lost(sent: Times): Promise<void> {
    const now = await firstValueFrom(this.api.settings()).catch(() => null);
    if (now) this.show(now);
    if (now && FIELDS.every((f) => now[f.key] === sent[f.key])) return this.edit.clear();
    this.say(mayBeDone('حفظ المواعيد تم'));
  }
  private show(now: ProductionSettings): void {
    if (!this.destroyed.destroyed) this.saved.emit(now);
  }
  /** In the card, or in a toast once the page was left. */
  private say(text: string): void {
    if (this.destroyed.destroyed) this.toast.show(text, 'danger');
    else this.refusal.set(text);
  }
}
