import { rxResource } from '@angular/core/rxjs-interop';
import { Component, computed, effect, inject, model, output, signal, untracked } from '@angular/core';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { AmsCheckList, type CheckListOption } from '@ui/check-list/check-list';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { useFamilyInfoLookups } from '../family/family-info-lookups';
import { CASE_TYPES_MAX, CASE_TYPES_MIN } from '../family/family-info-model';

/** FW: what the quick window chose; the register wizard opens with them already filled. */
export interface FamilyPreset {
  nameAr: string;
  governorateId: string;
  caseTypeIds: readonly string[];
}

/**
 * FW (pattern B): «تسجيل مستفيد» opens this window first - the household's name, its governorate and its case types.
 * «متابعة» opens the one register wizard with them filled; the wizard asks the head and the rest and saves.
 */
@Component({
  selector: 'app-family-quick-start',
  imports: [AmsQuickCreate, AmsField, AmsCheckList],
  template: `
    <ams-quick-create [(open)]="open" title="تسجيل مستفيد جديد" saveLabel="متابعة" [showMore]="false" testId="family-quick-start" (saved)="go()">
      <ams-field label="اسم المستفيد" [value]="nameAr()" (valueChange)="nameAr.set($any($event) ?? '')" />
      <ams-field label="المحافظة" kind="select" [options]="governorateOptions()" [value]="governorateId()" (valueChange)="governorateId.set($any($event) ?? '')" />
      <ams-check-list label="نوع الحالة" [options]="caseTypeOptions()" [value]="caseTypeIds()" (valueChange)="caseTypeIds.set($event)" />
      <p class="qs-hint">العائل وبقية الأفراد والعنوان التفصيلي في الخطوات التالية.</p>
      @if (error(); as msg) {
        <p class="inline-error" role="alert">{{ msg }}</p>
      }
    </ams-quick-create>
  `,
  styles: `
    .qs-hint {
      margin: 0;
      font-size: 13px;
      color: var(--text-2);
    }
  `,
})
export class FamilyQuickStart {
  private readonly caseData = inject(CaseDataApiService);
  private readonly lookups = useFamilyInfoLookups();

  readonly open = model(false);
  readonly continued = output<FamilyPreset>();

  protected readonly nameAr = signal('');
  protected readonly governorateId = signal('');
  protected readonly caseTypeIds = signal<readonly string[]>([]);
  protected readonly error = signal<string | null>(null);

  private readonly governorates = rxResource({ stream: () => this.caseData.picker('governorates') });
  protected readonly governorateOptions = computed<readonly FieldOption[]>(() => (this.governorates.value() ?? []).map((g) => ({ value: g.id, label: g.nameAr })));
  protected readonly caseTypeOptions = computed<readonly CheckListOption[]>(() =>
    (this.lookups.caseTypes.value() ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.nameAr })),
  );

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.nameAr.set('');
        this.governorateId.set('');
        this.caseTypeIds.set([]);
        this.error.set(null);
      });
    });
  }

  protected go(): void {
    if (!this.nameAr().trim()) return void this.error.set('اسم المستفيد مطلوب.');
    if (!this.governorateId()) return void this.error.set('اختر المحافظة.');
    const n = this.caseTypeIds().length;
    if (n < CASE_TYPES_MIN) return void this.error.set('اختر نوع حالة واحدًا على الأقل.');
    if (n > CASE_TYPES_MAX) return void this.error.set(`أنواع الحالة ${CASE_TYPES_MAX} على الأكثر.`);
    this.open.set(false);
    this.continued.emit({ nameAr: this.nameAr().trim(), governorateId: this.governorateId(), caseTypeIds: this.caseTypeIds() });
  }
}
