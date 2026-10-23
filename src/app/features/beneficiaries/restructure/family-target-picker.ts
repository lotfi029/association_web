import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';

/**
 * FAM-W2: the target family of a move or a merge — the server's family search (`searchText`, one page of 20, active
 * families only), never the whole list (V4). A merged family and the source itself are not offered; the server still
 * decides (409 `Family.TargetInactive` / `AlreadyMerged`, 400 `SameFamily`).
 */
@Component({
  selector: 'app-family-target-picker',
  imports: [AmsEntityPicker],
  template: `
    <ams-entity-picker
      label="الأسرة المستهدفة"
      hint="ابحث بالاسم أو رقم الأسرة أو اسم/رقم أي فرد — الأسر النشطة غير المدمجة فقط"
      placeholder="ابحث عن أسرة…"
      [loading]="loading()"
      [options]="options()"
      [selectedLabel]="selected() ? label(selected()!) : null"
      [value]="selected()?.id ?? null"
      (valueChange)="pick($any($event))"
      (cleared)="pick(null)"
      (searchChanged)="search($event)"
      data-testid="family-target-picker"
    />
  `,
})
export class FamilyTargetPicker {
  private readonly api = inject(BeneficiariesApiService);
  readonly excludeId = input.required<string>();
  readonly picked = output<BeneficiarySummary | null>();

  protected readonly results = signal<readonly BeneficiarySummary[]>([]);
  protected readonly selected = signal<BeneficiarySummary | null>(null);
  protected readonly loading = signal(false);
  protected readonly options = computed<readonly EntityPickerOption[]>(() =>
    this.results()
      .filter((f) => f.id !== this.excludeId() && f.mergedInto === null && f.isActive)
      .map((f) => ({ id: f.id, label: this.label(f) })),
  );

  protected label(f: BeneficiarySummary): string {
    return `${f.fullNameAr} — ${f.beneficiaryNumber} — رب الأسرة: ${f.head?.fullNameAr ?? '—'}`;
  }

  protected async search(text: string): Promise<void> {
    if (!text.trim()) {
      this.results.set([]);
      return;
    }
    this.loading.set(true);
    try {
      const { items } = await firstValueFrom(
        this.api.page({ includeInactive: false, searchText: text, page: 0, pageSize: 20 }),
      );
      this.results.set(items);
    } catch {
      this.results.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  protected pick(id: string | null): void {
    const f = id ? (this.results().find((r) => r.id === id) ?? null) : null;
    this.selected.set(f);
    this.picked.emit(f);
  }
}
