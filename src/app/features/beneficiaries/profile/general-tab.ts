import { Component, input } from '@angular/core';
import { TERMS } from '@core/terms/terms';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { caseTypeNames } from '../family/case-type-names';
import { familyStatusLabel, familyStatusVariant } from '../family/family-status';
import { addressText, yesNoText } from './profile-text';

/**
 * RD2 (R5.2): «البيانات العامة» of the household page - the read-only details the old drawer's «info» tab showed (its
 * edit is the «تعديل بيانات المستفيد» wizard, its status the «تغيير الحالة» dialog, both in the page header).
 */
@Component({
  selector: 'app-family-general-tab',
  imports: [AmsCard, AmsDate, AmsPill],
  template: `
    @let d = family();
    <ams-card [heading]="T.householdData">
    <dl class="deflist" data-testid="family-general">
      <dt>{{ T.householdNumber }}</dt>
      <dd><span dir="ltr">{{ d.familyNumber }}</span></dd>
      <dt>{{ T.head }}</dt>
      <dd data-testid="ben-head">
        @if (d.head; as h) {
          {{ h.fullNameAr }} · <span dir="ltr">{{ h.beneficiaryNumber }}</span>
          @if (h.nationalId) {
            · <span dir="ltr">{{ h.nationalId }}</span>
          }
        } @else {
          —
        }
      </dd>
      <dt>الأفراد (المسجَّلون / المعلن)</dt>
      <dd data-testid="ben-members-count">{{ d.membersCount }} / {{ d.declaredHouseholdSize ?? '—' }}</dd>
      <dt>الهاتف</dt>
      <dd><span dir="ltr">{{ d.phone || '—' }}</span></dd>
      <dt>{{ T.householdStatus }}</dt>
      <dd data-testid="ben-family-status">
        <ams-pill [variant]="statusVariant(d.status)" data-testid="ben-status-pill">{{ statusLabel(d.status) }}</ams-pill>
        @if (d.statusSince) {
          <span class="muted"> منذ <ams-date [value]="d.statusSince" /></span>
        }
        @if (d.statusReason) {
          <span class="muted"> — {{ d.statusReason }}</span>
        }
      </dd>
      <dt>الحالة الاجتماعية للعائل</dt>
      <dd>{{ d.head?.socialStatusAr || '—' }}</dd>
      <dt>نوع الحالة</dt>
      <dd data-testid="ben-case-types">{{ caseTypes(d) }}</dd>
      <dt>الأولوية</dt>
      <dd data-testid="ben-priority">
        @if (d.priority; as p) {
          <ams-pill [variant]="priorityVariant(p.colorToken)">{{ p.nameAr }}</ams-pill>
        } @else {
          —
        }
      </dd>
      <dt>حالة الدخل</dt>
      <dd>{{ d.incomeStatus?.nameAr ?? '—' }}</dd>
      <dt>الدخل الشهري</dt>
      <dd>{{ d.monthlyIncome === null ? '—' : d.monthlyIncome + ' ج.م' }}</dd>
      <dt>مصادر الدخل</dt>
      <dd>{{ d.incomeSources || '—' }}</dd>
      <dt>العنوان</dt>
      <dd data-testid="ben-address">{{ address(d) }}</dd>
      <dt>يستفيد من بنك الطعام</dt>
      <dd>{{ yesNo(d.benefitsFromFoodBank) }}</dd>
      <dt>لديه بطاقة تموين</dt>
      <dd>{{ yesNo(d.hasRationCard) }}</dd>
      <dt>رأي الباحث</dt>
      <dd data-testid="ben-researcher-opinion">{{ d.researcherOpinionAr ?? '—' }}</dd>
      <dt>ملاحظات</dt>
      <dd>{{ d.notes || '—' }}</dd>
      <dt>تاريخ التسجيل</dt>
      <dd><ams-date [value]="d.registeredOn" /></dd>
    </dl>
    </ams-card>
  `,
  styleUrls: ['./profile-tabs.scss', '../family-shared.scss'],
})
export class FamilyGeneralTab {
  protected readonly T = TERMS;
  readonly family = input.required<BeneficiarySummary>();
  protected readonly priorityVariant = priorityVariant;
  protected readonly statusVariant = familyStatusVariant;
  protected readonly statusLabel = familyStatusLabel;
  protected readonly caseTypes = caseTypeNames;
  protected readonly address = addressText;
  protected readonly yesNo = yesNoText;
}
