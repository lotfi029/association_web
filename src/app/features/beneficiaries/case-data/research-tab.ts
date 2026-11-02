import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { RESEARCHER_OPINIONS, type ResearchRequest } from '@data/beneficiaries/models/case-data.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsField, type FieldOption } from '@ui/field/field';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';

const EMPTY: ResearchRequest = {
  researcherName: null, researchDate: null, researcherOpinion: null, aidInKind: false, aidCash: false,
  researcherNotes: null, reviewerName: null, reviewDate: null, reviewerNotes: null,
};

/** FC W2 (plan §5 «رأي الباحث والمراجع»): information only — saving it changes no status. */
@Component({
  selector: 'app-family-research-tab',
  imports: [AmsButton, AmsCard, AmsDate, AmsField],
  template: `
    <ams-card heading="رأي الباحث والمراجع" data-testid="research-card">
      @if (!editing()) {
        @if (research.value(); as r) {
          <dl class="deflist" data-testid="research-view">
            <dt>اسم الباحث</dt>
            <dd>{{ r.researcherName || '—' }}</dd>
            <dt>تاريخ البحث</dt>
            <dd><ams-date [value]="r.researchDate" /></dd>
            <dt>رأي الباحث</dt>
            <dd data-testid="research-opinion">{{ r.researcherOpinionAr ?? '—' }}</dd>
            <dt>نوع المساعدة المقترحة</dt>
            <dd>{{ aidText(r.aidInKind, r.aidCash) }}</dd>
            <dt>ملاحظات الباحث</dt>
            <dd>{{ r.researcherNotes || '—' }}</dd>
            <dt>اسم المراجع</dt>
            <dd>{{ r.reviewerName || '—' }}</dd>
            <dt>تاريخ المراجعة</dt>
            <dd><ams-date [value]="r.reviewDate" /></dd>
            <dt>ملاحظات المراجع</dt>
            <dd>{{ r.reviewerNotes || '—' }}</dd>
          </dl>
        } @else if (research.isLoading()) {
          <p class="muted">جارٍ التحميل…</p>
        }
        @if (canEdit()) {
          <div class="form-actions">
            <ams-button variant="secondary" size="sm" (click)="startEdit()" data-testid="research-edit">تعديل</ams-button>
          </div>
        }
      } @else {
        <div class="case-grid">
          <ams-field label="اسم الباحث" [optional]="true" [value]="draft().researcherName ?? ''" (valueChange)="patch('researcherName', $any($event) || null)" />
          <ams-field label="تاريخ البحث" kind="date" [optional]="true" [maxDate]="today" [value]="draft().researchDate ?? ''" (valueChange)="patch('researchDate', $any($event) || null)" />
          <ams-field label="رأي الباحث في استحقاق الحالة" kind="select" [optional]="true" [options]="opinions" [value]="draft().researcherOpinion ?? ''" (valueChange)="patch('researcherOpinion', $any($event) || null)" data-testid="research-opinion-select" />
        </div>
        <div class="case-grid">
          <label class="checkbox-row">
            <input type="checkbox" [checked]="draft().aidInKind" (change)="patch('aidInKind', $any($event.target).checked)" data-testid="research-aid-kind" />
            مساعدة عينية
          </label>
          <label class="checkbox-row">
            <input type="checkbox" [checked]="draft().aidCash" (change)="patch('aidCash', $any($event.target).checked)" data-testid="research-aid-cash" />
            قيمة مالية / نقدي
          </label>
        </div>
        <ams-field label="ملاحظات الباحث" kind="textarea" [optional]="true" [value]="draft().researcherNotes ?? ''" (valueChange)="patch('researcherNotes', $any($event) || null)" />
        <div class="case-grid">
          <ams-field label="اسم المراجع" [optional]="true" [value]="draft().reviewerName ?? ''" (valueChange)="patch('reviewerName', $any($event) || null)" />
          <ams-field label="تاريخ المراجعة" kind="date" [optional]="true" [maxDate]="today" [value]="draft().reviewDate ?? ''" (valueChange)="patch('reviewDate', $any($event) || null)" />
        </div>
        <ams-field label="ملاحظات المراجع / اللجنة" kind="textarea" [optional]="true" [value]="draft().reviewerNotes ?? ''" (valueChange)="patch('reviewerNotes', $any($event) || null)" />
        @if (error(); as e) {
          <p class="inline-error" role="alert" data-testid="research-error">{{ e }}</p>
        }
        <div class="form-actions">
          <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="save()" data-testid="research-save">حفظ</ams-button>
          <ams-button variant="ghost" size="sm" (click)="editing.set(false)">إلغاء</ams-button>
        </div>
      }
    </ams-card>
  `,
  styleUrls: ['../family-shared.scss', './case-data.scss'],
})
export class FamilyResearchTab {
  private readonly api = inject(CaseDataApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly familyId = input.required<string>();
  readonly readOnly = input(false);
  readonly changed = output<void>();

  protected readonly today = todayCairo();
  protected readonly opinions: readonly FieldOption[] = RESEARCHER_OPINIONS.map(([value, label]) => ({ value, label }));
  protected readonly canEdit = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));
  protected readonly research = rxResource({ params: () => this.familyId(), stream: ({ params }) => this.api.research(params) });

  protected readonly editing = signal(false);
  protected readonly draft = signal<ResearchRequest>(EMPTY);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected aidText(kind: boolean, cash: boolean): string {
    return kind && cash ? 'عينية ونقدية' : kind ? 'عينية' : cash ? 'نقدية' : '—';
  }

  protected patch<K extends keyof ResearchRequest>(key: K, value: ResearchRequest[K]): void {
    this.draft.set({ ...this.draft(), [key]: value });
  }

  protected startEdit(): void {
    const r = this.research.value();
    if (r) {
      this.draft.set({
        researcherName: r.researcherName, researchDate: r.researchDate, researcherOpinion: r.researcherOpinion,
        aidInKind: r.aidInKind, aidCash: r.aidCash, researcherNotes: r.researcherNotes, reviewerName: r.reviewerName,
        reviewDate: r.reviewDate, reviewerNotes: r.reviewerNotes,
      });
    } else {
      this.draft.set(EMPTY);
    }

    this.error.set(null);
    this.editing.set(true);
  }

  protected async save(): Promise<void> {
    const d = this.draft();
    const trim = (s: string | null): string | null => s?.trim() || null;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.saveResearch(this.familyId(), {
        ...d, researcherName: trim(d.researcherName), researcherNotes: trim(d.researcherNotes),
        reviewerName: trim(d.reviewerName), reviewerNotes: trim(d.reviewerNotes),
      }));
      this.editing.set(false);
      this.research.reload();
      this.toast.show('تم الحفظ.', 'success');
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }
}
