import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { InventorySettingsApiService } from '@data/inventory/inventory-settings-api.service';
import type { InventorySettingItem } from '@data/inventory/models/inventory.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsSettingsCard } from '@ui/settings-card/settings-card';
import { checkedOf } from '@util/dom';
import { draftOver } from '@util/draft-over';
import { readSetting, type SettingGroup, settingProblem, type SettingValue, writeSetting } from './inventory-settings';

/**
 * One card of the inventory's settings (association_docs#247): the fields of `group`, saved by one button. The API saves one
 * setting a call, so the card sends the changed ones after each other and says `stored` of each.
 */
@Component({
  selector: 'app-inventory-setting-card',
  imports: [AmsField, AmsSettingsCard],
  template: `
    <ams-settings-card
      [heading]="group().heading"
      [saveLabel]="group().saveLabel"
      [changed]="edit.changed()"
      [saving]="saving()"
      [error]="refusal()"
      (saved)="save()"
      [attr.data-setting-group]="group().id"
    >
      @for (f of group().fields; track f.key) {
        @switch (f.kind) {
          @case ('bool') {
            <label class="tick" [attr.data-setting]="f.key">
              <input type="checkbox" [checked]="form()[f.key] === true" [disabled]="saving()" (change)="set(f.key, checkedOf($event))" />
              {{ f.label }}
            </label>
          }
          @case ('warehouse') {
            <ams-field
              kind="select"
              [label]="f.label"
              [hint]="f.hint ?? ''"
              [optional]="true"
              emptyLabel="بدون (الأكثر رصيدًا)"
              [options]="optionsOf(f.key)"
              [disabled]="saving()"
              [value]="textOf(f.key)"
              (valueChange)="set(f.key, $event ?? '')"
              [attr.data-setting]="f.key"
            />
          }
          @default {
            <ams-field
              kind="number"
              [label]="f.label"
              [hint]="f.hint ?? ''"
              [step]="f.kind === 'money' ? 0.01 : 1"
              [minValue]="0"
              [disabled]="saving()"
              [value]="numberOf(f.key)"
              (valueChange)="set(f.key, $event)"
              [attr.data-setting]="f.key"
            />
          }
        }
      }
    </ams-settings-card>
  `,
  styleUrl: './inventory-settings-page.scss',
})
export class InventorySettingCard {
  private readonly api = inject(InventorySettingsApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);

  readonly group = input.required<SettingGroup>();
  readonly items = input.required<readonly InventorySettingItem[]>();
  /** The API took this value: the page keeps it as the saved one. */
  readonly stored = output<{ readonly key: string; readonly value: string }>();

  protected readonly checkedOf = checkedOf;
  protected readonly edit = draftOver<Record<string, SettingValue>>(() => {
    const stored = new Map(this.items().map((i) => [i.key, i.value]));
    return Object.fromEntries(this.group().fields.map((f) => [f.key, readSetting(f, stored.get(f.key) ?? '')]));
  });
  protected readonly form = computed(() => this.edit.form() ?? {});
  readonly saving = signal(false);
  readonly changed = this.edit.changed;

  protected readonly refusal = signal('');

  protected readonly warehouses = computed<readonly FieldOption[]>(() => [...this.reference.activeWarehouses().values()].map((w) => ({ value: w.id, label: w.nameAr })));

  /** The ones to choose from, and the chosen one when it is no longer one of them: it must not read as «بدون». */
  protected optionsOf(key: string): readonly FieldOption[] {
    const [options, chosen] = [this.warehouses(), this.textOf(key)];
    if (!chosen || options.some((o) => o.value === chosen)) return options;
    const known = this.reference.warehouses().get(chosen);
    return [{ value: chosen, label: known ? (known.isActive ? known.nameAr : `${known.nameAr} (غير نشط)`) : '—' }, ...options];
  }

  protected set(key: string, value: SettingValue): void {
    this.edit.set(key, value);
    this.refusal.set('');
  }

  protected numberOf(key: string): number | null {
    const value = this.form()[key];
    return typeof value === 'number' ? value : null;
  }

  protected textOf(key: string): string {
    const value = this.form()[key];
    return typeof value === 'string' ? value : '';
  }

  protected async save(): Promise<void> {
    const draft = this.edit.draft();
    const saved = new Map(this.items().map((i) => [i.key, i.value]));
    const changed = this.group().fields.filter((f) => f.key in draft && (draft[f.key] ?? '') !== (readSetting(f, saved.get(f.key) ?? '') ?? ''));
    const problem = changed.map((f) => settingProblem(f, draft[f.key] ?? null)).find(Boolean);
    this.refusal.set(problem ?? '');
    if (problem) return;
    this.saving.set(true);
    try {
      for (const f of changed) {
        const value = writeSetting(draft[f.key] ?? null);
        await firstValueFrom(this.api.update(f.key, value));
        this.stored.emit({ key: f.key, value });
      }
      this.edit.clear();
    } catch (e) {
      // The ones before it are saved, and the page shows them so. This one and those after it stay typed.
      this.refusal.set(e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'حدث خطأ.');
    } finally {
      this.saving.set(false);
    }
  }
}
