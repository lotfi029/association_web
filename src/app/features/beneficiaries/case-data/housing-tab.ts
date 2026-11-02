import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { HOUSING_CHOICES, type Housing, type HousingRequest } from '@data/beneficiaries/models/case-data.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField, type FieldOption } from '@ui/field/field';
import { ToastBus } from '@util/toast-bus';

type Choice = keyof typeof HOUSING_CHOICES;

const CHOICE_FIELDS: readonly { readonly key: Choice; readonly label: string }[] = [
  { key: 'dwellingType', label: 'نوع المسكن' },
  { key: 'tenure', label: 'الحيازة' },
  { key: 'bathroom', label: 'دورة المياه' },
  { key: 'roof', label: 'السقف' },
  { key: 'walls', label: 'الحوائط' },
  { key: 'flooring', label: 'الأرضية' },
  { key: 'paint', label: 'الدهان' },
  { key: 'overallCondition', label: 'الوصف العام للمسكن' },
];

const EMPTY: HousingRequest = {
  dwellingType: null, tenure: null, floorsCount: null, roomsCount: null, bathroom: null, roof: null, walls: null,
  flooring: null, paint: null, overallCondition: null, notes: null,
};

/** FC W2 (plan §5 «السكن»): the family's dwelling — every field optional; the Arabic words come from the API on reads. */
@Component({
  selector: 'app-family-housing-tab',
  imports: [AmsButton, AmsCard, AmsField],
  template: `
    <ams-card heading="السكن" data-testid="housing-card">
      @if (!editing()) {
        @if (housing.value(); as h) {
          <dl class="deflist" data-testid="housing-view">
            @for (f of fields; track f.key) {
              <dt>{{ f.label }}</dt>
              <dd>{{ arabic(h, f.key) ?? '—' }}</dd>
            }
            <dt>عدد الطوابق</dt>
            <dd class="num">{{ h.floorsCount ?? '—' }}</dd>
            <dt>عدد الحجرات</dt>
            <dd class="num">{{ h.roomsCount ?? '—' }}</dd>
            <dt>ملاحظات</dt>
            <dd>{{ h.notes || '—' }}</dd>
          </dl>
        } @else if (housing.isLoading()) {
          <p class="muted">جارٍ التحميل…</p>
        }
        @if (canEdit()) {
          <div class="form-actions">
            <ams-button variant="secondary" size="sm" (click)="startEdit()" data-testid="housing-edit">تعديل</ams-button>
          </div>
        }
      } @else {
        <div class="case-grid">
          @for (f of fields; track f.key) {
            <ams-field [label]="f.label" kind="select" [optional]="true" [options]="options(f.key)" [value]="draft()[f.key] ?? ''" (valueChange)="patch(f.key, $any($event) || null)" [attr.data-testid]="'housing-' + f.key" />
          }
          <ams-field label="عدد الطوابق" kind="number" [step]="1" [minValue]="0" [maxValue]="50" [value]="draft().floorsCount" (valueChange)="patch('floorsCount', $any($event))" />
          <ams-field label="عدد الحجرات" kind="number" [step]="1" [minValue]="0" [maxValue]="50" [value]="draft().roomsCount" (valueChange)="patch('roomsCount', $any($event))" data-testid="housing-rooms" />
        </div>
        <ams-field label="ملاحظات" kind="textarea" [optional]="true" [value]="draft().notes ?? ''" (valueChange)="patch('notes', $any($event) || null)" />
        @if (error(); as e) {
          <p class="inline-error" role="alert" data-testid="housing-error">{{ e }}</p>
        }
        <div class="form-actions">
          <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="save()" data-testid="housing-save">حفظ</ams-button>
          <ams-button variant="ghost" size="sm" (click)="editing.set(false)">إلغاء</ams-button>
        </div>
      }
    </ams-card>
  `,
  styleUrls: ['../family-shared.scss', './case-data.scss'],
})
export class FamilyHousingTab {
  private readonly api = inject(CaseDataApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly familyId = input.required<string>();
  readonly readOnly = input(false);

  protected readonly fields = CHOICE_FIELDS;
  protected readonly canEdit = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));
  protected readonly housing = rxResource({ params: () => this.familyId(), stream: ({ params }) => this.api.housing(params) });

  protected readonly editing = signal(false);
  protected readonly draft = signal<HousingRequest>(EMPTY);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected options(key: Choice): readonly FieldOption[] {
    return HOUSING_CHOICES[key].map(([value, label]) => ({ value, label }));
  }

  protected arabic(h: Housing, key: Choice): string | null {
    return (h as unknown as Record<string, string | null>)[`${key}Ar`] ?? null;
  }

  protected patch<K extends keyof HousingRequest>(key: K, value: HousingRequest[K]): void {
    this.draft.set({ ...this.draft(), [key]: value });
  }

  protected startEdit(): void {
    const h = this.housing.value();
    this.draft.set(h ? {
      dwellingType: h.dwellingType, tenure: h.tenure, floorsCount: h.floorsCount, roomsCount: h.roomsCount,
      bathroom: h.bathroom, roof: h.roof, walls: h.walls, flooring: h.flooring, paint: h.paint,
      overallCondition: h.overallCondition, notes: h.notes,
    } : EMPTY);
    this.error.set(null);
    this.editing.set(true);
  }

  protected async save(): Promise<void> {
    const d = this.draft();
    for (const n of [d.floorsCount, d.roomsCount]) {
      if (n !== null && (!Number.isInteger(n) || n < 0 || n > 50)) {
        this.error.set('عدد الطوابق والغرف رقم صحيح من 0 إلى 50.');
        return;
      }
    }

    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.saveHousing(this.familyId(), { ...d, notes: d.notes?.trim() || null }));
      this.editing.set(false);
      this.housing.reload();
      this.toast.show('تم الحفظ.', 'success');
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }
}
