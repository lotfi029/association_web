import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { addDays, formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { DueRow, ProgramDetail, ProgramDueList } from '@data/finance/models/program.model';
import { ProgramsApiService } from '@data/finance/programs-api.service';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsPill, PillVariant, priorityVariant } from '@ui/pill/pill';
import { financeErrorMessage, safeValue } from '../shared/finance-errors';

const FUNDING_TONES: Readonly<Record<string, PillVariant>> = {
  Sponsor: 'success',
  Pool: 'info',
  PoolAdvance: 'warning',
  Stock: 'success',
  Held: 'danger',
};

function rowKey(r: Pick<DueRow, 'entryId' | 'dueDate'>): string {
  return `${r.entryId}|${r.dueDate}`;
}

/**
 * SE-2: «المستحقات» - every occurrence of the program's support entries in a range (≤ 366 days), in the API's order
 * (priority, urgent need lines, due date). Availability runs down that order: cash against the fund's accounts, goods per
 * item and warehouse. Every figure is the API's. SE-3: each row says where its money comes from (`funding`); rows of one kind
 * are picked into «أمر صرف» (`Programs.Orders`, Active program, ≤ 500). A «معلّق» row can't be funded now and is not
 * offered; a row already on a live order is refused by the API (409 `Program.OrderRowTaken`).
 */
@Component({
  selector: 'app-program-due',
  imports: [AmsButton, AmsDateRange, AmsPill],
  templateUrl: './program-due.html',
  styleUrl: '../shared/finance.scss',
})
export class ProgramDue {
  private readonly api = inject(ProgramsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly priorityVariant = priorityVariant;

  readonly program = input.required<ProgramDetail>();
  /** SE-3: an order was prepared - the drawer opens «أوامر الصرف». */
  readonly ordered = output<string>();

  protected readonly canOrder = computed(
    () => this.permissions.has(FinancePermissions.Programs.Orders) && this.program().status === 'Active',
  );
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly from = signal(todayCairo());
  protected readonly to = signal(addDays(todayCairo(), 30));
  protected readonly listedOnly = signal(false);

  protected readonly due = safeHttpResource<ProgramDueList>(() => {
    const from = this.from();
    const to = this.to();
    if (!from || !to) return undefined;
    return {
      url: `/api/finance/programs/${this.program().id}/due`,
      params: { from, to, listedOnly: this.listedOnly() },
    };
  });
  protected readonly list = computed(() => safeValue(this.due));
  protected readonly rows = computed(() => this.list()?.rows ?? []);
  protected readonly loadError = computed(() => this.due.error() !== undefined && this.due.error() !== null);

  constructor() {
    effect(() => {
      void this.program().id;
      untracked(() => {
        this.from.set(todayCairo());
        this.to.set(addDays(todayCairo(), 30));
        this.listedOnly.set(false);
        this.selected.set(new Set());
        this.error.set(null);
      });
    });
    // A new list (range, filter, reload) drops picks that are no longer on it.
    effect(() => {
      const keys = new Set(this.rows().map(rowKey));
      untracked(() => {
        const kept = [...this.selected()].filter((k) => keys.has(k));
        if (kept.length !== this.selected().size) this.selected.set(new Set(kept));
      });
    });
  }

  protected readonly selectedRows = computed(() => {
    const picked = this.selected();
    return this.rows().filter((r) => picked.has(rowKey(r)));
  });
  /** The kind of the picked rows - an order holds one kind. */
  protected readonly selectedKind = computed(() => this.selectedRows()[0]?.kind ?? null);

  protected isSelected(r: DueRow): boolean {
    return this.selected().has(rowKey(r));
  }

  protected canPick(r: DueRow): boolean {
    const kind = this.selectedKind();
    return r.funding !== 'Held' && (kind === null || kind === r.kind || this.isSelected(r));
  }

  protected toggle(r: DueRow, on: boolean): void {
    const next = new Set(this.selected());
    if (on) next.add(rowKey(r));
    else next.delete(rowKey(r));
    this.selected.set(next);
  }

  protected fundingPill(r: DueRow): { readonly variant: PillVariant; readonly label: string } {
    return { variant: FUNDING_TONES[r.funding] ?? 'neutral', label: enumLabel('lineFunding', r.funding) };
  }

  protected async prepareOrder(): Promise<void> {
    const rows = this.selectedRows();
    const kind = this.selectedKind();
    if (!kind || rows.length === 0) return;
    if (rows.length > 500) {
      this.error.set('الأمر الواحد يحمل 500 صف على الأكثر.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const created = await firstValueFrom(
        this.api.createOrder(this.program().id, kind, rows.map((r) => ({ entryId: r.entryId, dueDate: r.dueDate }))),
      );
      this.toast.show('أُعدّ أمر الصرف - يعتمده شخص آخر.', 'success');
      this.selected.set(new Set());
      this.due.reload();
      this.ordered.emit(created.id);
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  protected whatText(r: DueRow): string {
    return r.kind === 'Cash' ? money(r.amount ?? 0) : `${number(r.quantity ?? 0)} ${r.itemNameAr ?? ''}`.trim();
  }

  protected availabilityText(r: DueRow): string {
    if (r.shortage <= 0) return 'متاح';
    return r.kind === 'Cash' ? `عجز ${money(r.shortage)}` : `عجز ${number(r.shortage)}`;
  }
}
