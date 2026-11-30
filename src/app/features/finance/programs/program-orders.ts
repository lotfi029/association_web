import { HttpClient } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { downloadFile } from '@core/http/download';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { AccountLookupItem, CategoryLookupItem } from '@data/finance/models/finance-lookup.model';
import type {
  ProgramDetail,
  ProgramEnrollment,
  ProgramNeedLineOption,
  ProgramOrderDetail,
  ProgramOrderLine,
  ProgramOrderSummary,
} from '@data/finance/models/program.model';
import { ProgramsApiService } from '@data/finance/programs-api.service';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';

/** The expense categories a hand-picked payout may not use (API `TransactionRules.ReservedCodes` + the system-only kinds). */
const RESERVED_EXPENSE_CODES = new Set(['RECON-OUT', 'WRITE-OFF', 'SETTLE-PAY', 'LOAN-PAYOUT']);
const ORDER_TONES: Readonly<Record<string, PillVariant>> = { Prepared: 'info', Approved: 'warning', Completed: 'success', Cancelled: 'archived' };
const FUNDING_TONES: Readonly<Record<string, PillVariant>> = { Sponsor: 'success', Pool: 'info', PoolAdvance: 'warning', Stock: 'success', Held: 'danger' };
const DELIVERY_TONES: Readonly<Record<string, PillVariant>> = { Pending: 'neutral', Delivered: 'success', NotReceived: 'danger' };

/** A V3 stock issue's status (the inventory document words). */
const ISSUE_STATUS: Readonly<Record<string, string>> = { Draft: 'مسودة', Submitted: 'مُرسل', Cancelled: 'ملغى' };

/** D-FIN-22: cash needs a cash account; transfer, cheque and card a bank account; a wallet either. */
const METHODS_BY_ACCOUNT: Readonly<Record<string, readonly string[]>> = {
  Cash: ['Cash', 'MobileWallet'],
  Bank: ['BankTransfer', 'Cheque', 'Card', 'MobileWallet'],
};

interface EmergencyForm {
  readonly enrollmentId: string | null;
  readonly kind: string;
  readonly amount: number | null;
  readonly programItemId: string | null;
  readonly quantity: number | null;
  readonly needLineId: string | null;
  readonly reason: string;
}

interface DeliveryForm {
  readonly lineId: string;
  readonly state: 'Delivered' | 'NotReceived';
  readonly note: string;
  readonly file: File | null;
}

export function programOrderPill(status: string): { readonly variant: PillVariant; readonly label: string } {
  return { variant: ORDER_TONES[status] ?? 'neutral', label: enumLabel('programOrderStatus', status) };
}

/**
 * SE-3: «أوامر الصرف». An order is prepared from the due list (or here, as an emergency order for one enrolled family), then
 * approved by a different person (`Programs.Approve`): a cash order picks the account, the expense category and the method
 * and becomes one pending expense per line; a goods order may edit each line's unit value and becomes Draft stock issues.
 * Each line is then confirmed delivered (a proof file) or not received (a note); the order completes when every line is
 * confirmed. Cancel only while Prepared. Every figure, funding word and refusal is the API's.
 */
@Component({
  selector: 'app-program-orders',
  imports: [AmsButton, AmsField, AmsFileDrop, AmsPill],
  templateUrl: './program-orders.html',
  styleUrl: '../shared/finance.scss',
})
export class ProgramOrders {
  private readonly api = inject(ProgramsApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly http = inject(HttpClient);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly orderPill = programOrderPill;
  protected readonly statusFilters: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...enumOptions('programOrderStatus')];

  readonly program = input.required<ProgramDetail>();
  readonly enrollments = input.required<readonly ProgramEnrollment[]>();
  /** The order to open first (one just prepared from «المستحقات»). */
  readonly openOrderId = input<string | null>(null);

  protected readonly canOrder = computed(() => this.permissions.has(FinancePermissions.Programs.Orders));
  protected readonly canApprove = computed(() => this.permissions.has(FinancePermissions.Programs.Approve));
  protected readonly isActive = computed(() => this.program().status === 'Active');

  protected readonly status = signal('');
  protected readonly orders = safeHttpResource<readonly ProgramOrderSummary[]>(() => {
    const url = `/api/finance/programs/${this.program().id}/orders`;
    const status = this.status();
    return status ? { url, params: { status } } : { url };
  });
  protected readonly rows = computed(() => safeValue(this.orders) ?? []);

  protected readonly selectedId = signal<string | null>(null);
  protected readonly detail = safeHttpResource<ProgramOrderDetail>(() => {
    const id = this.selectedId();
    return id ? `/api/finance/programs/${this.program().id}/orders/${id}` : undefined;
  });
  protected readonly order = computed(() => safeValue(this.detail));

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      void this.program().id;
      const open = this.openOrderId();
      untracked(() => {
        this.selectedId.set(open);
        this.status.set('');
        this.resetForms();
        this.emergency.set(null);
      });
    });
  }

  private resetForms(): void {
    this.approving.set(false);
    this.cancelling.set(false);
    this.cancelReason.set('');
    this.delivery.set(null);
    this.error.set(null);
  }

  protected open(o: ProgramOrderSummary): void {
    this.selectedId.set(this.selectedId() === o.id ? null : o.id);
    this.resetForms();
  }

  protected fundingPill(l: ProgramOrderLine): { readonly variant: PillVariant; readonly label: string } {
    return { variant: FUNDING_TONES[l.funding] ?? 'neutral', label: enumLabel('lineFunding', l.funding) };
  }

  protected deliveryPill(l: ProgramOrderLine): { readonly variant: PillVariant; readonly label: string } {
    return { variant: DELIVERY_TONES[l.delivery] ?? 'neutral', label: enumLabel('deliveryState', l.delivery) };
  }

  protected whatText(l: ProgramOrderLine): string {
    return l.kind === 'Cash' ? money(l.amount ?? 0) : `${number(l.quantity ?? 0)} ${l.itemNameAr ?? ''}`.trim();
  }

  protected paymentText(l: ProgramOrderLine): string {
    if (l.transactionNumber) return `${l.transactionNumber} — ${enumLabel('transactionStatus', l.transactionStatus ?? '')}`;
    if (l.issueNumber) return `${l.issueNumber} — ${(ISSUE_STATUS[l.issueStatus ?? ''] ?? '—')}`;
    return '—';
  }

  protected chargesText(l: ProgramOrderLine): string {
    if (l.charges.length === 0) return '';
    return l.charges
      .map((c) => (c.debtAmount > 0 ? `${c.sponsorNameAr} ${money(c.amount)} (منها سُلفة ${money(c.debtAmount)})` : `${c.sponsorNameAr} ${money(c.amount)}`))
      .join('، ');
  }

  // ─── approve ──────────────────────────────────────────────────────────────────────────────
  protected readonly approving = signal(false);
  protected readonly accountId = signal<string | null>(null);
  protected readonly categoryId = signal<string | null>(null);
  protected readonly paymentMethod = signal<string | null>(null);
  protected readonly unitValues = signal<Readonly<Record<string, number | null>>>({});

  protected readonly accounts = safeHttpResource<readonly AccountLookupItem[]>(() =>
    this.approving() && this.order()?.order.kind === 'Cash'
      ? { url: '/api/finance/lookups/accounts', params: { fundId: this.program().fundId } }
      : undefined,
  );
  protected readonly accountOptions = computed<readonly FieldOption[]>(() =>
    (safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} — ${money(a.balance)}` })),
  );
  protected readonly categories = safeHttpResource<readonly CategoryLookupItem[]>(() =>
    this.approving() && this.order()?.order.kind === 'Cash'
      ? { url: '/api/finance/lookups/categories', params: { direction: 'Expense', fundId: this.program().fundId } }
      : undefined,
  );
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() =>
    (safeValue(this.categories) ?? []).filter((c) => !RESERVED_EXPENSE_CODES.has(c.code)).map((c) => ({ value: c.id, label: c.nameAr })),
  );
  protected readonly methodOptions = computed<readonly FieldOption[]>(() => {
    const account = (safeValue(this.accounts) ?? []).find((a) => a.id === this.accountId());
    const allowed = account ? (METHODS_BY_ACCOUNT[account.type] ?? []) : [];
    return enumOptions('paymentMethod').filter((o) => allowed.includes(String(o.value)));
  });

  protected startApprove(): void {
    const d = this.order();
    if (!d) return;
    this.resetForms();
    this.accountId.set(null);
    this.categoryId.set(null);
    this.paymentMethod.set(null);
    const values: Record<string, number | null> = {};
    for (const l of d.lines) values[l.id] = l.unitValue;
    this.unitValues.set(values);
    this.approving.set(true);
  }

  protected pickAccount(id: string | null): void {
    this.accountId.set(id);
    const account = (safeValue(this.accounts) ?? []).find((a) => a.id === id);
    const allowed = account ? (METHODS_BY_ACCOUNT[account.type] ?? []) : [];
    if (!allowed.includes(this.paymentMethod() ?? '')) this.paymentMethod.set(allowed[0] ?? null);
  }

  protected setUnitValue(lineId: string, value: unknown): void {
    this.unitValues.update((v) => ({ ...v, [lineId]: this.toNumber(value) }));
  }

  protected async approve(): Promise<void> {
    const d = this.order();
    if (!d) return;
    const cash = d.order.kind === 'Cash';
    if (cash && (!this.accountId() || !this.categoryId())) {
      this.error.set('اختر الحساب والتصنيف للصرف منهما.');
      return;
    }
    const unitValues = cash
      ? null
      : Object.entries(this.unitValues())
          .filter(([, v]) => v !== null && v !== undefined)
          .map(([lineId, unitValue]) => ({ lineId, unitValue: unitValue as number }));
    await this.run(async () => {
      await firstValueFrom(
        this.api.approveOrder(this.program().id, d.order.id, {
          accountId: cash ? this.accountId() : null,
          categoryId: cash ? this.categoryId() : null,
          paymentMethod: cash ? this.paymentMethod() : null,
          unitValues,
        }),
      );
      this.toast.show(cash ? 'اعتُمد الأمر - أُنشئت مصروفاته بانتظار الاعتماد المالي.' : 'اعتُمد الأمر - أُنشئت أذون الصرف المخزنية.', 'success');
      this.approving.set(false);
    });
  }

  // ─── cancel ───────────────────────────────────────────────────────────────────────────────
  protected readonly cancelling = signal(false);
  protected readonly cancelReason = signal('');

  protected async cancel(): Promise<void> {
    const d = this.order();
    if (!d) return;
    const reason = this.cancelReason().trim();
    if (reason.length < 3) {
      this.error.set('السبب مطلوب.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.cancelOrder(this.program().id, d.order.id, reason));
      this.toast.show('أُلغي الأمر وعادت صفوفه إلى المستحقات.', 'success');
      this.cancelling.set(false);
    });
  }

  // ─── delivery ─────────────────────────────────────────────────────────────────────────────
  protected readonly delivery = signal<DeliveryForm | null>(null);

  protected startDelivery(l: ProgramOrderLine, state: 'Delivered' | 'NotReceived'): void {
    this.error.set(null);
    this.delivery.set({ lineId: l.id, state, note: '', file: null });
  }

  protected patchDelivery(patch: Partial<DeliveryForm>): void {
    this.delivery.update((f) => (f ? { ...f, ...patch } : f));
  }

  protected async confirmDelivery(): Promise<void> {
    const d = this.order();
    const f = this.delivery();
    if (!d || !f) return;
    if (f.state === 'Delivered' && !f.file) {
      this.error.set('السطر المسلَّم يحتاج ملف إثبات.');
      return;
    }
    if (f.state === 'NotReceived' && !f.note.trim()) {
      this.error.set('السطر غير المستلَم يحتاج ملاحظة.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.confirmLine(this.program().id, d.order.id, f.lineId, f.state, f.note.trim() || null, f.file));
      this.toast.show(f.state === 'Delivered' ? 'أُكّد التسليم.' : 'سُجّل أن السطر لم يُستلم.', 'success');
      this.delivery.set(null);
    });
  }

  protected async downloadProof(l: ProgramOrderLine): Promise<void> {
    const d = this.order();
    if (!d) return;
    try {
      await downloadFile(this.http, `/api/finance/programs/${this.program().id}/orders/${d.order.id}/lines/${l.id}/proof`, {
        fallbackName: l.proofFileName ?? 'إثبات',
      });
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    }
  }

  // ─── emergency ────────────────────────────────────────────────────────────────────────────
  protected readonly emergency = signal<EmergencyForm | null>(null);
  protected readonly needLines = signal<readonly ProgramNeedLineOption[]>([]);
  private needRequest = 0;

  protected readonly enrollmentOptions = computed<readonly FieldOption[]>(() =>
    this.enrollments()
      .filter((e) => e.status === 'Active')
      .map((e) => ({ value: e.id, label: e.beneficiaryNameAr ? `${e.familyNameAr} — ${e.beneficiaryNameAr}` : `${e.familyNameAr} (${e.familyNumber})` })),
  );
  protected readonly kindOptions = computed<readonly FieldOption[]>(() => {
    const p = this.program();
    const options: FieldOption[] = [];
    if (p.supportsCash) options.push({ value: 'Cash', label: enumLabel('supportKind', 'Cash') });
    if (p.supportsGoods) options.push({ value: 'Goods', label: enumLabel('supportKind', 'Goods') });
    return options;
  });
  protected readonly itemOptions = computed<readonly FieldOption[]>(() =>
    this.program().items.map((i) => ({ value: i.id, label: `${i.itemNameAr} — ${i.warehouseNameAr}` })),
  );
  protected readonly needLineOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'بدون بند احتياج' },
    ...this.needLines().map((l) => ({ value: l.id, label: `${l.needNumber} — ${l.categoryNameAr ?? '—'}${l.isUrgent ? ' (عاجل)' : ''}` })),
  ]);

  protected startEmergency(): void {
    this.resetForms();
    this.selectedId.set(null);
    this.needLines.set([]);
    this.emergency.set({
      enrollmentId: null,
      kind: String(this.kindOptions()[0]?.value ?? 'Cash'),
      amount: null,
      programItemId: null,
      quantity: null,
      needLineId: null,
      reason: '',
    });
  }

  protected patchEmergency(patch: Partial<EmergencyForm>): void {
    this.emergency.update((f) => (f ? { ...f, ...patch } : f));
  }

  protected async pickEnrollment(id: string | null): Promise<void> {
    this.patchEmergency({ enrollmentId: id, needLineId: null });
    this.needLines.set([]);
    if (!id) return;
    const no = ++this.needRequest;
    try {
      const rows = await firstValueFrom(this.api.needLines(this.program().id, id));
      if (no === this.needRequest) this.needLines.set(rows);
    } catch {
      if (no === this.needRequest) this.needLines.set([]);
    }
  }

  protected async saveEmergency(): Promise<void> {
    const f = this.emergency();
    if (!f) return;
    if (!f.enrollmentId) {
      this.error.set('اختر المستفيد.');
      return;
    }
    if (f.kind === 'Cash' && (!f.amount || f.amount <= 0)) {
      this.error.set('اكتب المبلغ.');
      return;
    }
    if (f.kind === 'Goods' && (!f.programItemId || !f.quantity || f.quantity <= 0)) {
      this.error.set('اختر الصنف واكتب الكمية.');
      return;
    }
    if (f.reason.trim().length < 3) {
      this.error.set('السبب مطلوب.');
      return;
    }
    await this.run(async () => {
      const created = await firstValueFrom(
        this.api.createEmergencyOrder(this.program().id, {
          enrollmentId: f.enrollmentId!,
          kind: f.kind,
          amount: f.kind === 'Cash' ? f.amount : null,
          programItemId: f.kind === 'Goods' ? f.programItemId : null,
          quantity: f.kind === 'Goods' ? f.quantity : null,
          needLineId: f.needLineId || null,
          reason: f.reason.trim(),
        }),
      );
      this.toast.show('أُعدّ أمر الصرف الطارئ - يعتمده شخص آخر.', 'success');
      this.emergency.set(null);
      this.selectedId.set(created.id);
    });
  }

  protected toNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isNaN(n) ? null : n;
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.orders.reload();
      this.detail.reload();
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}
