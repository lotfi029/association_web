import { Component, computed, effect, inject, input, model } from '@angular/core';
import { of } from 'rxjs';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import type { CaseLookupItem } from '@data/beneficiaries/models/case-data.model';
import { AmsField, type FieldOption } from '@ui/field/field';
import { safeRxResource } from '@util/safe-resource';

/** The standard address as the form holds it. */
export interface AddressDraft {
  readonly governorateId: string;
  readonly centerId: string;
  readonly villageId: string;
  readonly detail: string;
}

/**
 * FC W2 (ERD rule 4): the shared address block — governorate → centre → village (each list filtered by its parent; a new
 * choice must be active, a held inactive value stays shown) and the detail line. Changing a level clears the levels below
 * it. Used by the registration form and the family edit (the same component, never a copy).
 */
@Component({
  selector: 'app-address-block',
  imports: [AmsField],
  template: `
    <div class="formgrid" data-testid="address-block">
      <div>
        <ams-field label="المحافظة" kind="select" [optional]="!required()" [options]="governorateOptions()" [value]="value().governorateId" (valueChange)="setGovernorate($any($event) ?? '')" data-testid="address-governorate" />
        @if (governorateError(); as e) {
          <p class="inline-error">{{ e }}</p>
        }
      </div>
      <ams-field label="المركز / القسم" kind="select" [optional]="true" [disabled]="!value().governorateId" [options]="centerOptions()" [value]="value().centerId" (valueChange)="setCenter($any($event) ?? '')" data-testid="address-center" />
      <ams-field label="القرية / الشياخة" kind="select" [optional]="true" [disabled]="!value().centerId" [options]="villageOptions()" [value]="value().villageId" (valueChange)="set('villageId', $any($event) ?? '')" data-testid="address-village" />
      <ams-field label="العنوان التفصيلي" [optional]="true" [value]="value().detail" (valueChange)="set('detail', $any($event) ?? '')" data-testid="address-detail" />
    </div>
  `,
  styleUrl: '../family-shared.scss',
})
export class AddressBlock {
  private readonly api = inject(CaseDataApiService);

  readonly value = model.required<AddressDraft>();
  /** D6: required on registration only. */
  readonly required = input(false);
  readonly showErrors = input(false);
  /** The values the family already holds: an inactive one stays selectable. */
  readonly held = input<AddressDraft | null>(null);
  /** Names of held values the picker does not return (inactive): shown instead of an empty select. */
  readonly heldNames = input<{ readonly governorate?: string | null; readonly center?: string | null; readonly village?: string | null } | null>(null);

  private readonly governorates = safeRxResource({ stream: () => this.api.picker('governorates') });
  private readonly centers = safeRxResource({
    params: () => this.value().governorateId,
    stream: ({ params }) => (params ? this.api.picker('centers', params) : of([] as readonly CaseLookupItem[])),
  });
  private readonly villages = safeRxResource({
    params: () => this.value().centerId,
    stream: ({ params }) => (params ? this.api.picker('villages', params) : of([] as readonly CaseLookupItem[])),
  });

  protected readonly governorateOptions = computed(() => this.options(this.governorates.value(), this.held()?.governorateId, this.heldNames()?.governorate));
  protected readonly centerOptions = computed(() => this.options(this.centers.value(), this.held()?.centerId, this.heldNames()?.center));
  protected readonly villageOptions = computed(() => this.options(this.villages.value(), this.held()?.villageId, this.heldNames()?.village));
  protected readonly governorateError = computed(() =>
    this.showErrors() && this.required() && !this.value().governorateId ? 'اختر المحافظة.' : null,
  );

  constructor() {
    // A level whose parent disappeared (cleared) is cleared too.
    effect(() => {
      const v = this.value();
      if (!v.governorateId && (v.centerId || v.villageId)) this.value.set({ ...v, centerId: '', villageId: '' });
    });
  }

  private options(rows: readonly CaseLookupItem[] | undefined, held: string | undefined, heldName: string | null | undefined): readonly FieldOption[] {
    const list: FieldOption[] = (rows ?? []).map((r) => ({ value: r.id, label: r.nameAr }));
    if (held && !list.some((o) => o.value === held)) list.push({ value: held, label: `${heldName ?? '—'} (غير مفعّلة)` });
    return list;
  }

  protected setGovernorate(id: string): void {
    this.value.set({ ...this.value(), governorateId: id, centerId: '', villageId: '' });
  }

  protected setCenter(id: string): void {
    this.value.set({ ...this.value(), centerId: id, villageId: '' });
  }

  protected set(key: 'villageId' | 'detail', v: string): void {
    this.value.set({ ...this.value(), [key]: v });
  }
}
