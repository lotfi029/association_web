import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import type { FamilyTimelineEvent } from '@data/finance/models/program.model';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { safeHttpResource } from '@util/safe-resource';

const KIND_TEXT: Readonly<Record<string, string>> = {
  Enrolled: 'سُجّلت في البرنامج',
  Waitlisted: 'أُضيفت إلى الانتظار',
  Exited: 'خرجت من البرنامج',
  EntryStarted: 'بدأ بند دعم',
  EntryEnded: 'انتهى بند دعم',
  Support: 'صرف',
};
const STATE_PILL: Readonly<Record<string, { readonly variant: PillVariant; readonly label: string }>> = {
  Pending: { variant: 'warning', label: 'لم يؤكَّد' },
  Delivered: { variant: 'success', label: 'سُلّم' },
  NotReceived: { variant: 'danger', label: 'لم يُستلم' },
};

/**
 * SE-4: «سجل البرامج» on the household's «الكفالات» tab - `GET /api/finance/programs/families/{id}/timeline`
 * (`Finance.Programs.View`, fund-scoped; the page renders it only then), newest first: enrollments, waiting, exits, support
 * entries and every order line with its delivery state. The program number opens the program in Finance.
 */
@Component({
  selector: 'app-family-program-timeline',
  imports: [AmsPill, RouterLink],
  template: `
    <h3 class="pt-title">سجل البرامج</h3>
    @if (list.isLoading() && !list.hasValue()) {
      <div class="pt-muted">جارٍ التحميل…</div>
    } @else if (loadError(); as msg) {
      <p class="pt-error">{{ msg }}</p>
    } @else {
      <div class="pt-wrap">
        <table class="pt-table" data-testid="family-program-timeline">
          <thead>
            <tr>
              <th>التاريخ</th>
              <th>البرنامج</th>
              <th>الحدث</th>
              <th>التفاصيل</th>
              <th class="num">القيمة</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            @for (e of rows(); track $index) {
              <tr>
                <td>{{ formatDateOnly(e.date) }}</td>
                <td>
                  <a class="pt-link" routerLink="/finance/sponsorships" [queryParams]="{ tab: 'programs', open: e.programId }">
                    <span dir="ltr">{{ e.programNumber }}</span>
                  </a>
                  {{ e.programNameAr }}
                </td>
                <td>{{ kindText(e) }}</td>
                <td>{{ detail(e) }}</td>
                <td class="num">{{ e.value !== null ? money(e.value) : e.amount !== null ? money(e.amount) : '—' }}</td>
                <td>
                  @if (state(e); as st) {
                    <ams-pill [variant]="st.variant">{{ st.label }}</ams-pill>
                  } @else {
                    —
                  }
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="6" class="pt-muted">لا تسجيل في برامج.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: var(--s2); width: 100%; min-width: 0; margin-top: var(--s4); }
    .pt-title { margin: 0; font-size: var(--fs-md); }
    .pt-wrap { overflow-x: auto; max-width: 100%; }
    .pt-table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .pt-table th, .pt-table td { padding: var(--s2) var(--s3); border-bottom: 1px solid var(--border); text-align: start; }
    .pt-table th { color: var(--text-2); font-weight: 600; }
    .pt-table .num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .pt-muted { text-align: center; color: var(--text-3); padding: var(--s3) 0; }
    .pt-error { color: var(--danger); font-size: 13px; }
    .pt-link { color: var(--accent); text-decoration: underline; }
  `,
})
export class FamilyProgramTimeline {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;

  readonly familyId = input.required<string>();

  protected readonly list = safeHttpResource<readonly FamilyTimelineEvent[]>(() => `/api/finance/programs/families/${this.familyId()}/timeline`);
  protected readonly rows = computed(() => (this.list.hasValue() ? this.list.value() : []));
  protected readonly loadError = computed(() => {
    const error = this.list.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
  });

  protected kindText(e: FamilyTimelineEvent): string {
    if (e.kind === 'Support') return e.supportKind === 'Goods' ? 'صرف عيني' : 'صرف نقدي';
    return KIND_TEXT[e.kind] ?? e.kind;
  }

  protected detail(e: FamilyTimelineEvent): string {
    const parts: string[] = [];
    if (e.itemNameAr) parts.push(e.quantity !== null ? `${e.itemNameAr} × ${number(e.quantity)}` : e.itemNameAr);
    if (e.reference) parts.push(e.reference);
    if (e.note) parts.push(e.note);
    return parts.length ? parts.join(' · ') : '—';
  }

  protected state(e: FamilyTimelineEvent): { readonly variant: PillVariant; readonly label: string } | null {
    return e.state ? (STATE_PILL[e.state] ?? null) : null;
  }
}
