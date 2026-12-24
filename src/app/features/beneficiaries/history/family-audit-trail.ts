import { Component, computed, input } from '@angular/core';
import { AmsDate } from '@ui/date/date';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { safeHttpResource } from '@util/safe-resource';

/** `GET /api/families/{id}/history` (FC A1 F2): one audited change. */
export interface FamilyHistoryItem {
  readonly atUtc: string;
  readonly action: string;
  readonly entity: string;
  readonly entityId: string | null;
  readonly entityNumber: string | null;
  readonly changedColumns: readonly string[];
  readonly userId: string | null;
  readonly userNameAr: string | null;
}

/** The API's canonical entity names → Arabic (an unknown name reads «سجل»; a stored name never reaches the screen). */
export const AUDIT_ENTITY_LABELS: Readonly<Record<string, string>> = {
  Family: 'المستفيد',
  Beneficiary: 'فرد',
  FamilyCaseType: 'نوع الحالة',
  Attachment: 'مرفق',
  FamilyHousing: 'السكن',
  FamilyResearch: 'رأي الباحث والمراجع',
  FamilyIncome: 'دخل',
  FamilyExpense: 'مصروف',
  Need: 'احتياج',
  // NWF: need lines are gone; the label stays for their pre-NWF audit rows.
  NeedLine: 'بند احتياج',
  NeedDocument: 'مستند احتياج',
};
export const AUDIT_ACTION_LABELS: Readonly<Record<string, string>> = { Create: 'إضافة', Update: 'تعديل', Delete: 'حذف' };

/** F4: the server's label for a sensitive need's row without `Members.Health`. */
export const HEALTH_REDACTED = 'بيانات صحية مخفية';

/**
 * FC W3 (F2/F4): «سجل التغييرات» — the family's audit trail under the canonical names (rows written before the rename
 * included), newest first: when, who, what, and how many fields changed (column names are never shown — they are code).
 * A sensitive need's row without Health is only «بيانات صحية مخفية».
 */
@Component({
  selector: 'app-family-audit-trail',
  imports: [AmsDate, AmsLoadError, AmsLoading],
  template: `
    <section class="audit" data-testid="family-audit">
      <h3>سجل التغييرات</h3>
      @if (history.isLoading() && !history.hasValue()) {
        <ams-loading />
      } @else if (history.error()) {
        <ams-load-error message="تعذّر تحميل سجل التغييرات." (retried)="history.reload()" />
      } @else {
        <ol class="audit__list">
          @for (r of rows(); track $index) {
            <li class="audit__item" data-testid="audit-row">
              <span class="muted"><ams-date [value]="r.atUtc" [time]="true" /> · {{ r.userNameAr ?? 'النظام' }}</span>
              <span>
                <b>{{ actionAr(r.action) }}</b> {{ entityAr(r.entity) }}
                @if (r.entityNumber === redacted) {
                  — <span class="redacted" data-testid="audit-redacted">{{ redacted }}</span>
                } @else if (r.entityNumber) {
                  <span dir="ltr">{{ r.entityNumber }}</span>
                }
                @if (r.changedColumns.length && r.entityNumber !== redacted) {
                  <span class="muted"> · الحقول المتغيرة: {{ r.changedColumns.length }}</span>
                }
              </span>
            </li>
          } @empty {
            <li class="muted">لا تغييرات مسجَّلة.</li>
          }
        </ol>
      }
    </section>
  `,
  styleUrls: ['../family-shared.scss'],
  styles: `
    .audit {
      margin-top: var(--s6);
      h3 {
        margin: 0 0 var(--s3);
        font-size: var(--fs-card);
        color: var(--heading);
      }
    }
    .audit__list {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .audit__item {
      display: flex;
      flex-direction: column;
      gap: var(--s1);
      padding: var(--s2) 0;
      border-bottom: 1px solid var(--border);
      font-size: var(--fs-sm);
    }
    .redacted {
      color: var(--text-3);
      font-style: italic;
    }
  `,
})
export class FamilyAuditTrail {
  readonly familyId = input.required<string>();

  protected readonly redacted = HEALTH_REDACTED;
  protected readonly history = safeHttpResource<readonly FamilyHistoryItem[]>(() => `/api/families/${this.familyId()}/history`);
  protected readonly rows = computed(() => [...(this.history.value() ?? [])].sort((a, b) => b.atUtc.localeCompare(a.atUtc)));

  protected entityAr(entity: string): string {
    return AUDIT_ENTITY_LABELS[entity] ?? 'سجل';
  }

  protected actionAr(action: string): string {
    return AUDIT_ACTION_LABELS[action] ?? 'تغيير';
  }
}
