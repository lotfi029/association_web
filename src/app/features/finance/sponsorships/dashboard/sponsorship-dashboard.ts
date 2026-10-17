import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateRange, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { SponsorDueRow, SponsorshipDashboard } from '@data/finance/models/sponsorship.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { telHref, waHref } from '@util/phone';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsPill } from '@ui/pill/pill';
import { NOT_IN_SCOPE, safeValue } from '../../shared/finance-errors';

interface Range {
  readonly from: string;
  readonly to: string;
  /** '' = every fund in the caller's scope. */
  readonly fundId: string;
}

/**
 * BS-W5b (BS-A9 D2–D6; Main.dc.html) — «لوحة الكفالات», the first tab of «الكفالات»: `GET
 * /api/finance/sponsorships/dashboard?from&to&fundId` (`Finance.Sponsorships.View`, fund-scoped: an out-of-scope fund is 404).
 * Every figure is the API's (one definition each, API CLAUDE.md `## BS`) — nothing is summed or recomputed here:
 * - «المطلوب هذا الشهر»: the installments due this month (required / collected — an advance for this month included — /
 *   remaining), with how many sponsorships and sponsors;
 * - «متأخرات الشهور السابقة»: late from earlier months (the server's late rule), linking to «الكفالات المتأخرة»;
 * - «الشهر الماضي» and «الفترة المختارة»: paid out to sponsored beneficiaries and collected from sponsors;
 * - the owing sponsors (Q1 (a)): the first 20 by total due, with «اتصال» / «واتساب» (`telHref` / `waHref`, «—» when the
 *   phone can't be dialled), «عرض 20 من N كفيل مستحق عليه» and «عرض الكل» → R-S2 for the same month and fund (W-R1: no
 *   footer row — the full totals are R-S2's).
 * The range defaults to 1 January → today (the API's own default); a range the API refuses (from > to, > 120 months)
 * shows its Arabic text. BS-W7 (C-4): the fund filter follows the header fund — every header switch moves both the form
 * and the applied filter — until the user picks a fund in the filter themselves; from then on it keeps their choice.
 * Only the select's own `valueChange` (user input: `ams-field`'s `model` emits on its own `set`, never when `[value]`
 * changes from code) marks the pick. The report cards and links appear only with `Finance.Reports.View`.
 */
@Component({
  selector: 'app-sponsorship-dashboard',
  imports: [AmsButton, AmsCard, AmsDate, AmsDateRange, AmsField, AmsPill, RouterLink],
  templateUrl: './sponsorship-dashboard.html',
  styleUrls: ['../../shared/finance.scss', './sponsorship-dashboard.scss'],
})
export class SponsorshipDashboardPage {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly telHref = telHref;
  protected readonly waHref = waHref;
  protected readonly formatDateRange = formatDateRange;
  protected readonly today = todayCairo();
  protected readonly canReports = computed(() => this.permissions.has(FinancePermissions.Reports.View));

  /** What the form shows, and what was applied («تطبيق»). The fund is the header fund until the user picks one (C-4). */
  protected readonly draft = signal<Range>({ from: `${this.today.slice(0, 4)}-01-01`, to: this.today, fundId: '' });
  protected readonly applied = signal<Range | null>(null);
  protected readonly formError = signal<string | null>(null);
  /** C-4: set only by the user's own pick in the fund filter (`pickFund`). */
  private readonly fundPicked = signal(false);

  constructor() {
    this.fundScope.ensureLoaded();
    effect(() => {
      if (!this.fundScope.ready()) return;
      const header = this.fundScope.fundIdParam() ?? '';
      untracked(() => {
        const applied = this.applied();
        if (!applied) {
          const first = { ...this.draft(), fundId: header };
          this.draft.set(first);
          this.applied.set(first);
          return;
        }
        if (this.fundPicked()) return;
        if (this.draft().fundId !== header) this.draft.update((d) => ({ ...d, fundId: header }));
        if (applied.fundId !== header) this.applied.set({ ...applied, fundId: header });
      });
    });
  }

  /** C-4: the fund filter's own `valueChange` — the user's pick; the header no longer moves the filter. */
  protected pickFund(fundId: string): void {
    this.fundPicked.set(true);
    this.setDraft('fundId', fundId);
  }

  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الصناديق' },
    ...this.fundScope.funds().map((f) => ({ value: f.id, label: f.nameAr })),
  ]);

  protected setDraft<K extends keyof Range>(key: K, value: Range[K]): void {
    this.draft.update((d) => ({ ...d, [key]: value }));
  }

  protected apply(): void {
    const d = this.draft();
    if (!d.from || !d.to) {
      this.formError.set('اختر تاريخي البداية والنهاية.');
      return;
    }
    if (d.to < d.from) {
      this.formError.set('تاريخ النهاية يجب أن يكون في تاريخ البداية أو بعده.');
      return;
    }
    this.formError.set(null);
    this.applied.set({ ...d });
  }

  protected readonly dashboard = httpResource<SponsorshipDashboard>(() => {
    const a = this.applied();
    if (!a) return undefined;
    const params: Record<string, string> = { from: a.from, to: a.to };
    if (a.fundId) params['fundId'] = a.fundId;
    return { url: '/api/finance/sponsorships/dashboard', params };
  });
  protected readonly data = computed(() => safeValue(this.dashboard));
  protected readonly loadError = computed(() => {
    const e = this.dashboard.error();
    if (!e) return null;
    if (e instanceof HttpErrorResponse) return e.status === 404 ? NOT_IN_SCOPE : this.errorDisplay.messageFor(e);
    return 'تعذّر تحميل لوحة الكفالات.';
  });

  /** «تم تحصيل n% من المطلوب» — the API's two figures, never above 100 on the bar. */
  protected readonly collectedPercent = computed(() => {
    const m = this.data()?.currentMonth;
    if (!m || m.required <= 0) return 0;
    return Math.round((m.collected / m.required) * 100);
  });
  protected readonly barPercent = computed(() => Math.min(100, Math.max(0, this.collectedPercent())));

  // ─── the report links (the hub reads month / fundId / from / to from the query string — W-R8) ─────────────────
  private readonly fundQuery = computed(() => ({ fundId: this.applied()?.fundId ?? '' }));
  protected readonly sponsorsDueQuery = computed(() => ({
    m: 'finance',
    r: 'rs2',
    month: (this.data()?.currentMonth.monthStart ?? this.today).slice(0, 7),
    ...this.fundQuery(),
  }));
  protected readonly agingQuery = computed(() => ({ m: 'finance', r: 'aging', ...this.fundQuery() }));
  protected readonly monthlyQuery = computed(() => ({ m: 'finance', r: 'rs1', from: this.applied()?.from ?? '', to: this.applied()?.to ?? '', ...this.fundQuery() }));
  protected readonly paidOutQuery = computed(() => ({ m: 'finance', r: 'rs3', from: this.applied()?.from ?? '', to: this.applied()?.to ?? '', ...this.fundQuery() }));

  protected readonly trackSponsor = (_: number, r: SponsorDueRow) => r.sponsorSupplierId;
}
