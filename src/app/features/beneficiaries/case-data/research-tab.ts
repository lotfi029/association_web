import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { RESEARCHER_OPINIONS, type ResearchRequest } from '@data/beneficiaries/models/case-data.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsFormWizard, AmsWizardStep, type WizardStep } from '@ui/form-wizard/form-wizard';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { todayCairo } from '@util/date';
import { checkedOf } from '@util/dom';
import { ToastBus } from '@util/toast-bus';
import { safeRxResource } from '@util/safe-resource';

const EMPTY: ResearchRequest = {
  researcherName: null, researchDate: null, researcherOpinion: null, aidInKind: false, aidCash: false,
  researcherNotes: null, reviewerName: null, reviewDate: null, reviewerNotes: null,
};

/** FC W2 (plan §5 «رأي الباحث والمراجع»): information only — saving it changes no status. */
@Component({
  selector: 'app-family-research-tab',
  imports: [AmsButton, AmsCard, AmsDate, AmsField, AmsFormWizard, AmsLoadError, AmsLoading, AmsWizardStep],
  template: `
    <ams-card heading="رأي الباحث والمراجع" data-testid="research-card">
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
        <ams-loading />
      } @else if (research.error()) {
        <ams-load-error message="تعذّر تحميل بيانات الأسرة." (retried)="research.reload()" />
      }
      @if (canEdit()) {
        <div class="form-actions">
          <ams-button variant="secondary" (click)="startEdit()" data-testid="research-edit">تعديل</ams-button>
        </div>
      }
    </ams-card>

    <!-- RD2 (§5b.2, M6 edit, no review): رأي الباحث · توصية المراجع; «حفظ الآن» from either step. -->
    <ams-form-wizard
      [open]="editing()"
      (openChange)="editing.set($event)"
      mode="edit"
      title="رأي الباحث والمراجع"
      [steps]="steps"
      [busy]="busy()"
      [dirty]="dirty()"
      testId="research-form"
      (saved)="save()"
    >
      <ng-template amsWizardStep="researcher">
        <div class="case-grid">
          <ams-field label="اسم الباحث" [optional]="true" [value]="draft().researcherName ?? ''" (valueChange)="patch('researcherName', $event || null)" />
          <ams-field label="تاريخ البحث" kind="date" [optional]="true" [maxDate]="today" [value]="draft().researchDate ?? ''" (valueChange)="patch('researchDate', $event || null)" />
          <ams-field label="رأي الباحث في استحقاق الحالة" kind="select" [optional]="true" [options]="opinions" [value]="draft().researcherOpinion ?? ''" (valueChange)="patch('researcherOpinion', $event || null)" data-testid="research-opinion-select" />
        </div>
        <div class="case-grid">
          <label class="checkbox-row">
            <input type="checkbox" [checked]="draft().aidInKind" (change)="patch('aidInKind', checkedOf($event))" data-testid="research-aid-kind" />
            مساعدة عينية
          </label>
          <label class="checkbox-row">
            <input type="checkbox" [checked]="draft().aidCash" (change)="patch('aidCash', checkedOf($event))" data-testid="research-aid-cash" />
            قيمة مالية / نقدي
          </label>
        </div>
        <ams-field label="ملاحظات الباحث" kind="textarea" [optional]="true" [value]="draft().researcherNotes ?? ''" (valueChange)="patch('researcherNotes', $event || null)" />
      </ng-template>
      <ng-template amsWizardStep="reviewer">
        <div class="case-grid">
          <ams-field label="اسم المراجع" [optional]="true" [value]="draft().reviewerName ?? ''" (valueChange)="patch('reviewerName', $event || null)" />
          <ams-field label="تاريخ المراجعة" kind="date" [optional]="true" [maxDate]="today" [value]="draft().reviewDate ?? ''" (valueChange)="patch('reviewDate', $event || null)" />
        </div>
        <ams-field label="ملاحظات المراجع / اللجنة" kind="textarea" [optional]="true" [value]="draft().reviewerNotes ?? ''" (valueChange)="patch('reviewerNotes', $event || null)" />
        @if (error(); as e) {
          <p class="inline-error" role="alert" data-testid="research-error">{{ e }}</p>
        }
      </ng-template>
    </ams-form-wizard>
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
  protected readonly research = safeRxResource({ params: () => this.familyId(), stream: ({ params }) => this.api.research(params) });

  protected readonly editing = signal(false);
  protected readonly steps: readonly WizardStep[] = [
    { key: 'researcher', title: 'رأي الباحث', optional: true },
    { key: 'reviewer', title: 'توصية المراجع', optional: true },
  ];
  private initial = '';
  protected readonly dirty = computed(() => this.editing() && JSON.stringify(this.draft()) !== this.initial);
  protected readonly draft = signal<ResearchRequest>(EMPTY);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  /** `?do=edit`, as a notification opens the research: its form opens once what is saved has come, and the address is cleaned. */
  private readonly asked = drawerParam('do');

  constructor() {
    effect(() => {
      if (this.asked.id() !== 'edit' || this.research.isLoading()) return;
      this.asked.close();
      if (this.research.hasValue() && this.canEdit()) untracked(() => this.startEdit());
    });
  }

  protected aidText(kind: boolean, cash: boolean): string {
    return kind && cash ? 'عينية ونقدية' : kind ? 'عينية' : cash ? 'نقدية' : '—';
  }

  protected patch<K extends keyof ResearchRequest>(key: K, value: ResearchRequest[K]): void {
    this.draft.set({ ...this.draft(), [key]: value });
  }

  protected readonly checkedOf = checkedOf;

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
    this.initial = JSON.stringify(this.draft());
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
