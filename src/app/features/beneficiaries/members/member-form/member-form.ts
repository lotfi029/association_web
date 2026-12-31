import { Component, computed, input, model } from '@angular/core';
import { TERMS } from '@core/terms/terms';
import { RouterLink } from '@angular/router';
import { GENDER_LABELS, ID_TYPE_LABELS, NON_HEAD_RELATIONS, RELATION_LABELS, type IdType } from '@data/beneficiaries/models/family-member.model';
import type { FamilyLookupItem } from '@data/beneficiaries/models/beneficiary.model';
import { AmsField, FieldOption } from '@ui/field/field';
import { hasTabs } from '@util/apple-device';
import { formatDateOnly, todayCairo } from '@util/date';
import { checkedOf } from '@util/dom';
import { parseNationalId } from '@util/national-id';
import { type MemberDraft, type MemberField, type MemberRules, memberErrors } from './member-form-model';

/** A server conflict placed under the national-id field (409 `FamilyMember.NationalIdTaken`): the API's own sentence,
 * plus a link to the other family when the caller may open it (V3) and its id is known. */
export interface NationalIdConflict {
  readonly detail: string;
  readonly familyNumber: string;
  readonly familyId: string | null;
  readonly canOpen: boolean;
}

/** RD2: the steps of the person wizard - البيانات الأساسية · الهوية · التعليم والعمل · الصحة. */
/** BRD: `short` = the name and the national id alone (the short new-family window). */
export type MemberFormPart = 'all' | 'short' | 'basic' | 'identity' | 'eduwork' | 'health';

/** Which part each client-side error belongs to (the wizard marks that step «ناقص»). */
export const MEMBER_FIELD_PART: Readonly<Partial<Record<MemberField, Exclude<MemberFormPart, 'all' | 'short'>>>> = {
  fullNameAr: 'basic',
  relation: 'basic',
  relationOther: 'basic',
  nationalId: 'identity',
  dateOfBirth: 'identity',
  gender: 'identity',
};

/** Lookup options, keyed by kind; each list may hold inactive rows (a value the member already holds stays pickable). */
export interface MemberLookups {
  readonly education: readonly FamilyLookupItem[];
  readonly work: readonly FamilyLookupItem[];
  readonly health: readonly FamilyLookupItem[];
  /** FC A1 (S1): the social statuses (personal). */
  readonly social?: readonly FamilyLookupItem[];
}

/**
 * FAM-W1 / FC W1. The one person form — used by the family registration (head + others), «فرد جديد» and «تعديل». A
 * controlled component: `draft` is two-way; nothing is cleared on an error. The three health fields render only with
 * `canHealth` (`Inventory.Beneficiaries.Members.Health`) — never from whether a value is present.
 */
@Component({
  selector: 'app-member-form',
  imports: [AmsField, RouterLink],
  template: `
    <div class="formgrid" [class.formgrid--one]="part() === 'short'" [attr.data-testid]="testId()">
      @if (shows('basic') || part() === 'short') {
      <ams-field [label]="nameLabel()" hint="الاسم رباعي كما في البطاقة" [value]="draft().fullNameAr" [error]="error('fullNameAr')" (valueChange)="set('fullNameAr', $event)" />
      }
      @if (shows('basic')) {
      @if (rules().head && rules().mode === 'edit') {
        <ams-field label="صلة القرابة" kind="select" [options]="headRelation" [value]="'Head'" [disabled]="true" />
      } @else if (!rules().head) {
        <ams-field [label]="T.relationToHead" kind="select" [options]="relationOptions" [value]="draft().relation" [error]="error('relation')" (valueChange)="set('relation', $event ?? '')" />
      }
      @if (!rules().head && draft().relation === 'Other') {
        <ams-field label="صلة القرابة (أخرى)" [value]="draft().relationOther" [error]="error('relationOther')" (valueChange)="set('relationOther', $event)" />
      }
      <ams-field label="اسم الشهرة" [optional]="true" [value]="draft().nickname" (valueChange)="set('nickname', $event)" />
      }
      @if (shows('identity')) {
      <ams-field label="نوع الهوية" kind="select" [options]="idTypeOptions" [value]="draft().idType" (valueChange)="set('idType', $event ?? 'NationalId')" data-testid="member-id-type" />
      }
      @if (shows('identity') || part() === 'short') {
      <div>
        <ams-field
          [label]="draft().idType === 'NationalId' ? 'الرقم القومي' : 'رقم الهوية'"
          [hint]="draft().idType === 'NationalId' ? '14 رقمًا — تُقبل الأرقام العربية' : ''"
          [value]="draft().nationalId"
          (valueChange)="set('nationalId', $event)"
          data-testid="member-nid"
        />
        @if (conflict(); as c) {
          <p class="inline-error" role="alert" data-testid="nid-conflict">
            {{ c.detail }}
            @if (c.canOpen && c.familyId && !hasTabs) {
              المستفيد <span dir="ltr">{{ c.familyNumber }}</span>
            } @else if (c.canOpen && c.familyId) {
              <a class="chip-link" [routerLink]="['/beneficiaries', c.familyId]" target="_blank">فتح المستفيد <span dir="ltr">{{ c.familyNumber }}</span></a>
            }
          </p>
        } @else if (error('nationalId'); as e) {
          <p class="inline-error" role="alert" data-testid="nid-error">{{ e }}</p>
        } @else if (nidLive(); as live) {
          @if (live.error) {
            <p class="field-warning" data-testid="nid-live-error">الرقم القومي غير صحيح: {{ live.error }}</p>
          } @else if (live.parts; as p) {
            <p class="field-hint" data-testid="nid-derived">تاريخ الميلاد {{ dob(p.dateOfBirth) }} — السن {{ p.ageYears }} — النوع {{ genderLabels[p.gender] }}</p>
          }
        }
      </div>
      }
      @if (shows('identity')) {
      @if (draft().idType !== 'NationalId') {
        <ams-field label="تاريخ الميلاد" kind="date" startView="year" [value]="draft().dateOfBirth" [error]="error('dateOfBirth')" (valueChange)="set('dateOfBirth', $event ?? '')" />
        <ams-field label="النوع" kind="select" [options]="genderOptions" [value]="draft().gender" [error]="error('gender')" (valueChange)="set('gender', $event ?? '')" />
      }
      @if (showPhone()) {
        <ams-field label="الهاتف" [optional]="true" [value]="draft().phone" (valueChange)="set('phone', $event)" />
      }
      }
      @if (shows('eduwork')) {
      <ams-field label="الحالة الاجتماعية" kind="select" [optional]="true" [options]="options(lookups().social ?? [], draft().socialStatusId)" [value]="draft().socialStatusId" (valueChange)="set('socialStatusId', $event ?? '')" />
      <label class="checkbox-row">
        <input type="checkbox" [checked]="draft().isOrphan" (change)="set('isOrphan', checkedOf($event))" />
        يتيم
      </label>
      <ams-field label="الحالة التعليمية" kind="select" [optional]="true" [options]="options(lookups().education, draft().educationStatusId)" [value]="draft().educationStatusId" (valueChange)="set('educationStatusId', $event ?? '')" />
      <ams-field label="تفاصيل التعليم" [optional]="true" [value]="draft().educationDetail" (valueChange)="set('educationDetail', $event)" />
      <ams-field label="حالة العمل" kind="select" [optional]="true" [options]="options(lookups().work, draft().workStatusId)" [value]="draft().workStatusId" (valueChange)="set('workStatusId', $event ?? '')" />
      <ams-field label="المهنة" [optional]="true" [value]="draft().occupation" (valueChange)="set('occupation', $event)" />
      }
      @if (shows('health') && canHealth()) {
        <ams-field
          label="الحالة الصحية"
          kind="select"
          [optional]="true"
          [options]="options(lookups().health, draft().healthStatusId)"
          [value]="draft().healthStatusId"
          (valueChange)="set('healthStatusId', $event ?? '')"
          data-testid="member-health"
        />
        <label class="checkbox-row">
          <input type="checkbox" [checked]="draft().hasDisability" (change)="set('hasDisability', checkedOf($event))" />
          إعاقة
        </label>
        <ams-field class="span-all" label="ملاحظات صحية" kind="textarea" [optional]="true" [value]="draft().healthNotes" (valueChange)="set('healthNotes', $event)" />
      }
      @if (part() === 'health' && !canHealth()) {
        <p class="muted span-all" data-testid="member-health-hidden">البيانات الصحية مخفية — يمكنك تخطي هذه الخطوة.</p>
      }
      @if (shows('eduwork')) {
      <ams-field class="span-all" label="ملاحظات" kind="textarea" [optional]="true" [value]="draft().notes" (valueChange)="set('notes', $event)" />
      }
    </div>
  `,
  styles: `
    .formgrid--one {
      grid-template-columns: minmax(0, 1fr);
    }
  `,
  styleUrl: '../../family-shared.scss',
})
export class MemberForm {
  protected readonly hasTabs = hasTabs();
  protected readonly T = TERMS;
  readonly draft = model.required<MemberDraft>();
  readonly rules = input.required<MemberRules>();
  readonly canHealth = input(false);
  readonly lookups = input<MemberLookups>({ education: [], work: [], health: [] });
  /** Show the client-side messages (after a first submit), and the server's per-field ones at any time. */
  readonly showErrors = input(false);
  readonly serverErrors = input<Partial<Record<MemberField, string>>>({});
  readonly conflict = input<NationalIdConflict | null>(null);
  readonly testId = input('member-form');
  /** RD2 (A6 / M6): the part a wizard step shows (`all` = the whole form, as before). */
  readonly part = input<MemberFormPart>('all');

  readonly nameLabel = input('الاسم');
  /** Off where the family's own phone is asked beside the head. */
  readonly showPhone = input(true);

  protected shows(part: Exclude<MemberFormPart, 'all' | 'short'>): boolean {
    return this.part() === 'all' || this.part() === part;
  }

  protected readonly headRelation: readonly FieldOption[] = [{ value: 'Head', label: RELATION_LABELS.Head }];
  protected readonly relationOptions: readonly FieldOption[] = NON_HEAD_RELATIONS.map((r) => ({ value: r, label: RELATION_LABELS[r] }));
  protected readonly genderOptions: readonly FieldOption[] = (['Male', 'Female'] as const).map((g) => ({ value: g, label: GENDER_LABELS[g] }));
  protected readonly idTypeOptions: readonly FieldOption[] = (Object.keys(ID_TYPE_LABELS) as IdType[]).map((t) => ({ value: t, label: ID_TYPE_LABELS[t] }));
  protected readonly genderLabels = GENDER_LABELS;

  private readonly clientErrors = computed(() => (this.showErrors() ? memberErrors(this.draft(), this.rules()) : {}));
  /** FC A1: the live read-out under the national id - the derived date of birth, age and gender, or the failing part. */
  protected readonly nidLive = computed(() => (this.draft().idType === 'NationalId' ? parseNationalId(this.draft().nationalId, todayCairo()) : null));
  protected readonly dob = formatDateOnly;

  protected error(field: MemberField): string | null {
    return this.serverErrors()[field] ?? this.clientErrors()[field] ?? null;
  }

  protected set<K extends MemberField>(key: K, value: MemberDraft[K]): void {
    this.draft.set({ ...this.draft(), [key]: value });
  }

  protected readonly checkedOf = checkedOf;

  /** Active lookups, plus the inactive one the member already holds (marked) — the BS-A2 rule. */
  protected options(items: readonly FamilyLookupItem[], current: string): readonly FieldOption[] {
    return items
      .filter((i) => i.isActive || i.id === current)
      .map((i) => ({ value: i.id, label: i.isActive ? i.nameAr : `${i.nameAr} (غير مفعّل)` }));
  }
}
