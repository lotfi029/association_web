import { HttpResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { AssetsApiService } from '@data/finance/assets-api.service';
import type { AssetRegister, DepreciationRunResult } from '@data/finance/models/asset.model';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { assetErrorMessage } from './asset-errors';

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = (year: number, month: number) => `${MONTHS_AR[month - 1]} ${year}`;

interface MonthOption {
  readonly value: string;
  readonly label: string;
  readonly disabled: boolean;
}

/**
 * R2W7 — tab `fasset.depreciation` «نقص القيمة الشهري». No read of past runs exists (C14), so «آخر شهر محسوب» = the
 * latest `lastYear/lastMonth` over the asset register in the caller's funds (paged 200 at a time until `X-Total-Count`).
 * «تشغيل شهر» (`Finance.Assets.Depreciate`, `POST /assets/depreciation {year, month}`) writes every missing month up to
 * the chosen one; only completed months — the current month is listed but disabled («الشهر الحالي لم يكتمل»,
 * `Asset.MonthNotClosed` server-side). «إلغاء آخر تشغيل» (`DELETE /assets/depreciation/{y}/{m}`) asks first; only the
 * latest month can be undone (`Asset.NotLatestRun`).
 */
@Component({
  selector: 'app-depreciation-tab',
  imports: [AmsButton, AmsCard],
  templateUrl: './depreciation-tab.html',
  styleUrls: ['../shared/finance.scss', './assets.scss'],
})
export class DepreciationTab {
  private readonly api = inject(AssetsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly monthName = monthName;
  protected readonly canRun = computed(() => this.permissions.has(FinancePermissions.Assets.Depreciate));

  protected readonly months: readonly MonthOption[];
  protected readonly chosen = signal('');
  protected readonly last = signal<{ year: number; month: number } | null | undefined>(undefined);
  protected readonly result = signal<DepreciationRunResult | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly confirmUndo = signal(false);

  constructor() {
    const [y, m] = todayCairo().split('-').map(Number);
    const list: MonthOption[] = [{ value: `${y}-${m}`, label: `${monthName(y, m)} — الشهر الحالي لم يكتمل`, disabled: true }];
    for (let i = 1; i <= 24; i++) {
      const d = new Date(Date.UTC(y, m - 1 - i, 1));
      const yy = d.getUTCFullYear();
      const mm = d.getUTCMonth() + 1;
      list.push({ value: `${yy}-${mm}`, label: monthName(yy, mm), disabled: false });
    }
    this.months = list;
    this.chosen.set(list[1].value);
    void this.loadLast();
  }

  /** The latest month run over every asset in scope (C14). */
  private async loadLast(): Promise<void> {
    let best: { year: number; month: number } | null = null;
    try {
      for (let page = 0; page < 50; page++) {
        const res: HttpResponse<AssetRegister> = await firstValueFrom(this.api.register({ page, pageSize: 200 }));
        const items = res.body?.items ?? [];
        for (const a of items) {
          if (a.lastYear && a.lastMonth && (!best || a.lastYear * 12 + a.lastMonth > best.year * 12 + best.month)) best = { year: a.lastYear, month: a.lastMonth };
        }
        const total = Number(res.headers.get('X-Total-Count') ?? items.length);
        if ((page + 1) * 200 >= total || items.length === 0) break;
      }
      this.last.set(best);
    } catch (error: unknown) {
      this.last.set(null);
      this.error.set(assetErrorMessage(error, this.errorDisplay));
    }
  }

  protected async run(): Promise<void> {
    const [year, month] = this.chosen().split('-').map(Number);
    this.busy.set(true);
    this.error.set(null);
    this.result.set(null);
    try {
      const r = await firstValueFrom(this.api.runDepreciation(year, month));
      this.result.set(r);
      this.toast.show(r.rows ? `حُسب نقص القيمة حتى ${monthName(year, month)}.` : 'لا شهور ناقصة حتى هذا الشهر.', 'success');
      await this.loadLast();
    } catch (error: unknown) {
      this.error.set(assetErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  protected async undo(): Promise<void> {
    const l = this.last();
    if (!l) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.undoDepreciation(l.year, l.month));
      this.toast.show(`أُلغي نقص القيمة لشهر ${monthName(l.year, l.month)}.`, 'success');
      this.confirmUndo.set(false);
      this.result.set(null);
      await this.loadLast();
    } catch (error: unknown) {
      this.error.set(assetErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}
