import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { formatDateOnly } from '@core/date/date';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { AccountLookupItem } from '@data/finance/models/finance-lookup.model';
import type { GoodsContribution, ProgramDetail, ProgramFunding as ProgramFundingModel } from '@data/finance/models/program.model';
import { ProgramsApiService } from '@data/finance/programs-api.service';
import { enumOptions } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';

/** D-FIN-22: cash needs a cash account; transfer, cheque and card a bank account; a wallet either. */
const METHODS_BY_ACCOUNT: Readonly<Record<string, readonly string[]>> = {
  Cash: ['Cash', 'MobileWallet'],
  Bank: ['BankTransfer', 'Cheque', 'Card', 'MobileWallet'],
};

interface GoodsForm {
  readonly supplierId: string | null;
  readonly programItemId: string | null;
  readonly quantity: number | null;
  readonly unitValue: number | null;
  readonly date: string;
  readonly notes: string;
}

const GOODS_TONES: Readonly<Record<string, 'success' | 'warning' | 'archived'>> = { Counted: 'success', Pending: 'warning', Void: 'archived' };
const GOODS_LABELS: Readonly<Record<string, string>> = { Counted: 'محتسب', Pending: 'بانتظار الاستلام', Void: 'ملغي' };

interface ContributionForm {
  readonly supplierId: string | null;
  readonly accountId: string | null;
  readonly amount: number | null;
  readonly date: string;
  readonly paymentMethod: string | null;
  readonly reference: string;
  readonly notes: string;
}

/**
 * SE-3: «التمويل» - the program's money, every figure the API's (`GET …/funding`, computed on read): money in (approved,
 * unreversed contributions), money out (cash lines still counting), the pool, and each sponsor's contributed / charged /
 * balance / debt (what the pool advanced for a late earmarked sponsor). «تسجيل مساهمة» records a sponsor's money into the
 * program as a pending income (`Programs.Manage` + `Transactions.Create`); it counts once approved.
 * SE-4: «التبرعات العينية» - a sponsor's in-kind supply (`Programs.Manage`): Inventory makes a draft donation receipt into
 * the item's warehouse, and the goods count toward the sponsor once that receipt is submitted (the API's `status`).
 */
@Component({
  selector: 'app-program-funding',
  imports: [AmsButton, AmsField, AmsPill],
  templateUrl: './program-funding.html',
  styleUrl: '../shared/finance.scss',
})
export class ProgramFunding {
  private readonly api = inject(ProgramsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly formatDateOnly = formatDateOnly;

  readonly program = input.required<ProgramDetail>();
  readonly changed = output<void>();

  protected readonly canContribute = computed(
    () =>
      this.permissions.has(FinancePermissions.Programs.Manage) &&
      this.permissions.has(FinancePermissions.Transactions.Create) &&
      this.program().status !== 'Closed',
  );
  protected readonly funding = safeHttpResource<ProgramFundingModel>(() => `/api/finance/programs/${this.program().id}/funding`);
  protected readonly data = computed(() => safeValue(this.funding));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = signal<ContributionForm | null>(null);

  protected readonly sponsorOptions = computed<readonly FieldOption[]>(() =>
    (this.data()?.sponsors ?? []).map((s) => ({ value: s.sponsorSupplierId, label: s.sponsorNameAr })),
  );
  protected readonly accounts = safeHttpResource<readonly AccountLookupItem[]>(() =>
    this.form() ? { url: '/api/finance/lookups/accounts', params: { fundId: this.program().fundId } } : undefined,
  );
  protected readonly accountOptions = computed<readonly FieldOption[]>(() =>
    (safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: a.nameAr })),
  );
  protected readonly methodOptions = computed<readonly FieldOption[]>(() => {
    const account = (safeValue(this.accounts) ?? []).find((a) => a.id === this.form()?.accountId);
    const allowed = account ? (METHODS_BY_ACCOUNT[account.type] ?? []) : [];
    return enumOptions('paymentMethod').filter((o) => allowed.includes(String(o.value)));
  });

  // SE-4: in-kind supply.
  protected readonly canSupply = computed(
    () => this.permissions.has(FinancePermissions.Programs.Manage) && this.program().supportsGoods && this.program().status !== 'Closed',
  );
  protected readonly goods = safeHttpResource<readonly GoodsContribution[]>(() =>
    this.program().supportsGoods ? `/api/finance/programs/${this.program().id}/goods-contributions` : undefined,
  );
  protected readonly goodsRows = computed(() => safeValue(this.goods) ?? []);
  protected readonly goodsForm = signal<GoodsForm | null>(null);
  protected readonly itemOptions = computed<readonly FieldOption[]>(() =>
    this.program().items.map((i) => ({ value: i.id, label: `${i.itemNameAr} — ${i.warehouseNameAr}` })),
  );
  protected readonly goodsPrice = computed(() => {
    const id = this.goodsForm()?.programItemId;
    return this.program().items.find((i) => i.id === id)?.price ?? null;
  });

  protected goodsTone(status: string): 'success' | 'warning' | 'archived' {
    return GOODS_TONES[status] ?? 'warning';
  }

  protected goodsLabel(status: string): string {
    return GOODS_LABELS[status] ?? status;
  }

  protected newGoods(supplierId: string | null = null): void {
    this.error.set(null);
    this.form.set(null);
    this.goodsForm.set({ supplierId, programItemId: null, quantity: null, unitValue: null, date: todayCairo(), notes: '' });
  }

  protected patchGoods(patch: Partial<GoodsForm>): void {
    this.goodsForm.update((f) => (f ? { ...f, ...patch } : f));
  }

  protected async saveGoods(): Promise<void> {
    const f = this.goodsForm();
    if (!f) return;
    if (!f.supplierId || !f.programItemId) {
      this.error.set('اختر الكافل والصنف.');
      return;
    }
    if (!f.quantity || f.quantity <= 0) {
      this.error.set('اكتب الكمية.');
      return;
    }
    if (f.unitValue !== null && f.unitValue <= 0) {
      this.error.set('سعر الوحدة غير صحيح.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        this.api.recordGoods(this.program().id, {
          supplierId: f.supplierId,
          programItemId: f.programItemId,
          quantity: f.quantity,
          unitValue: f.unitValue,
          date: f.date,
          notes: f.notes.trim() || null,
        }),
      );
      this.toast.show('سُجّل التبرع العيني - يُحتسب للكافل بعد استلامه في المخزن.', 'success');
      this.goodsForm.set(null);
      this.goods.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  constructor() {
    effect(() => {
      void this.program().id;
      untracked(() => {
        this.form.set(null);
        this.goodsForm.set(null);
        this.error.set(null);
      });
    });
  }

  protected balanceVariant(balance: number): 'success' | 'danger' | 'neutral' {
    return balance > 0 ? 'success' : balance < 0 ? 'danger' : 'neutral';
  }

  protected newContribution(supplierId: string | null = null): void {
    this.error.set(null);
    this.goodsForm.set(null);
    this.form.set({ supplierId, accountId: null, amount: null, date: todayCairo(), paymentMethod: null, reference: '', notes: '' });
  }

  protected patch(patch: Partial<ContributionForm>): void {
    this.form.update((f) => (f ? { ...f, ...patch } : f));
  }

  protected pickAccount(id: string | null): void {
    const account = (safeValue(this.accounts) ?? []).find((a) => a.id === id);
    const allowed = account ? (METHODS_BY_ACCOUNT[account.type] ?? []) : [];
    const method = this.form()?.paymentMethod ?? null;
    this.patch({ accountId: id, paymentMethod: method && allowed.includes(method) ? method : (allowed[0] ?? null) });
  }

  protected toNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isNaN(n) ? null : n;
  }

  protected async save(): Promise<void> {
    const f = this.form();
    if (!f) return;
    if (!f.supplierId || !f.accountId) {
      this.error.set('اختر الكافل والحساب.');
      return;
    }
    if (!f.amount || f.amount <= 0) {
      this.error.set('اكتب المبلغ.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(
        this.api.contribute(this.program().id, {
          supplierId: f.supplierId,
          accountId: f.accountId,
          amount: f.amount,
          date: f.date,
          paymentMethod: f.paymentMethod,
          reference: f.reference.trim() || null,
          notes: f.notes.trim() || null,
        }),
      );
      this.toast.show('سُجّلت المساهمة - تُحتسب بعد اعتمادها.', 'success');
      this.form.set(null);
      this.funding.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}
