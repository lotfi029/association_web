import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ItemSummary } from '@data/inventory/models/item.model';
import type { LowStockRow } from '@data/inventory/models/stock-report.model';
import { StockReportsApiService } from '@data/inventory/stock-reports-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { RecordCalls } from '@util/record-calls';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { ItemLevelsDialog } from '../edit/item-levels-dialog';
import { ItemBuy, itemBuying } from '../item-buy';
import { ItemLending } from '../page/item-lending';
import { ItemData } from './item-data';
import { ItemMoves } from './item-moves';
import { ItemNow } from './item-now';
import { ItemSuppliers } from './item-suppliers';
import { itemTabOf, itemTabs } from './item-tabs';
import { ItemVariants } from './item-variants';

/**
 * One item (association_docs#235), the same content in its side window (`?open=<id>`) and, `inPage`, on its own page. It opens on
 * its balance in each warehouse; the tab on screen is in the address (`?section=<tab>`), and the old section names still open theirs.
 * Stopping it happens at once, and the same button undoes it.
 */
@Component({
  selector: 'app-item-window',
  imports: [
    AmsButton, AmsDrawer, AmsLoadError, AmsLoading, AmsOpener, AmsPill, AmsRecordTop, ItemBuy, ItemData, ItemLending, ItemLevelsDialog, ItemMoves, ItemNow, ItemSuppliers, ItemVariants,
    NgTemplateOutlet,
  ],
  template: `
    <ng-template #status let-it>
      <ams-pill [variant]="pill().variant">{{ pill().label }}</ams-pill>
      @if (it.isLendable) {
        <ams-pill variant="info">صنف عهدة</ams-pill>
      }
    </ng-template>
    <ng-template #meta let-it>
      <bdi dir="ltr">{{ it.code }}</bdi> · {{ reference.categoryPath(it.itemGroupId) }}
      @if (it.variantOfId; as template) {
        · متغير من <ams-opener testId="item-template" (click)="openItem(template)">{{ reference.items().get(template)?.nameAr ?? '—' }}</ams-opener>
      }
    </ng-template>
    <ng-template #mainAction>
      @if (toBuy().length) {
        <ams-button variant="primary" (click)="buyingRows.set(toBuy())" data-testid="item-buy">شراء</ams-button>
      }
      @if (refusal(); as e) {
        <p class="refusal" role="alert" data-testid="item-refusal">{{ e }}</p>
      }
    </ng-template>
    <ng-template #otherActions let-it>
      @if (canLend()) {
        <ams-button (click)="lend()" data-testid="item-lend">إعارة</ams-button>
      }
      @if (canStop()) {
        <ams-button [disabled]="busy()" (click)="toggleActive(it)" data-testid="item-active">{{ it.isActive ? 'إيقاف' : 'إعادة التشغيل' }}</ams-button>
      }
    </ng-template>

    @if (inPage()) {
      <ams-record-top [heading]="it()?.nameAr ?? ''" backLabel="الأصناف" backLink="/inventory/items">
        @if (it(); as it) {
          <ng-container recordStatus [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: it }" />
        }
        @if (it(); as it) {
          <span recordMeta><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: it }" /></span>
        }
        @if (it()) {
          <ng-container recordMain [ngTemplateOutlet]="mainAction" />
        }
        @if (it(); as it) {
          <ng-container recordActions [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: it }" />
        }
      </ams-record-top>
    }

    <ams-drawer sizeKey="item" [open]="!!itemId()" [title]="it()?.nameAr ?? 'صنف'" [band]="true" [tallOnPhone]="true" [pageLink]="pageLink()" [tabs]="tabs()" [activeTabId]="tab()" (activeTabIdChange)="section.open($event)" (closed)="closed.emit()">
      @if (it(); as it) {
        <div amsDrawerSub class="head">
          <ng-container [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: it }" />
          <span><ng-container [ngTemplateOutlet]="meta" [ngTemplateOutletContext]="{ $implicit: it }" /></span>
        </div>
      }
      <div data-testid="item-window">
        @if (it(); as it) {
          @switch (tab()) {
            @case ('now') {
              <app-item-now [item]="it" [unit]="unit()" [shortages]="shortages()" [checked]="checked()" [buying]="orders" [version]="version()" (bought)="buyingRows.set($event)" (levelsAsked)="levelsOpen.set(true)" (itemAsked)="openItem($event)" />
            }
            @case ('moves') {
              <app-item-moves [item]="it" [version]="version()" />
            }
            @case ('data') {
              <app-item-data [detail]="detail.value()!" [version]="version()" (changed)="reread()" (levelsAsked)="levelsOpen.set(true)" />
            }
            @case ('suppliers') {
              <app-item-suppliers [itemId]="it.id" />
            }
            @case ('lending') {
              <app-item-lending [itemId]="it.id" />
            }
            @case ('variants') {
              <app-item-variants [item]="it" [attributes]="detail.value()!.templateAttributes" [shortages]="shortages()" (opened)="openItem($event)" (created)="reread()" />
            }
          }
        } @else if (detail.isLoading()) {
          <ams-loading />
        } @else if (notFound()) {
          <p class="note" data-testid="item-missing">الصنف غير موجود أو خارج صلاحياتك.</p>
        } @else if (detail.error()) {
          <ams-load-error message="تعذّر تحميل الصنف." (retried)="detail.reload()" />
        }
      </div>
      @if (!inPage() && it(); as it) {
        <div amsDrawerFoot class="foot">
          <ng-container [ngTemplateOutlet]="mainAction" />
          <ng-container [ngTemplateOutlet]="otherActions" [ngTemplateOutletContext]="{ $implicit: it }" />
        </div>
      }
    </ams-drawer>

    <app-item-buy [rows]="buyingRows()" [stores]="orders.stores()" (closed)="bought()" />
    @if (it(); as it) {
      <app-item-levels-dialog [(open)]="levelsOpen" [item]="it" [unit]="unit()" (changed)="reread()" />
    }
  `,
  styleUrl: './item-window.scss',
})
export class ItemWindow {
  private readonly api = inject(ItemsApiService);
  private readonly reports = inject(StockReportsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly destroyed = inject(DestroyRef);
  protected readonly reference = inject(ReferenceStore);
  protected readonly section = drawerParam('section');

  readonly itemId = input<string | null>(null);
  /** Rendered on the item's own page (inside `amsDrawerPage`). */
  readonly inPage = input(false);
  readonly closed = output<void>();
  /** Something was tried here: the list reads itself again. */
  readonly changed = output<void>();
  /** Another item is to open in its place: a variant, or the item it is a variant of. */
  readonly otherAsked = output<string>();

  private readonly P = InventoryPermissions;
  private readonly has = (permission: string): boolean => this.permissions.has(permission);

  protected readonly detail = safeRxResource({ params: () => this.itemId() ?? undefined, stream: ({ params }) => this.api.get(params) });
  protected readonly it = computed<ItemSummary | null>(() => this.detail.value()?.item ?? null);
  protected readonly unit = computed(() => this.reference.units().get(this.it()?.stockUomId ?? '')?.nameAr ?? '—');
  protected readonly notFound = computed(() => {
    const e = this.detail.error();
    return e instanceof HttpErrorResponse && [400, 403, 404].includes(e.status);
  });
  protected readonly pageLink = computed(() => {
    const id = this.itemId();
    return this.inPage() || !id ? null : `/inventory/items/${id}${this.section.id() ? `?section=${this.section.id()}` : ''}`;
  });

  protected readonly tabs = computed(() => {
    const it = this.it();
    return it ? itemTabs(it, this.has) : [];
  });
  protected readonly tab = computed(() => (this.tabs().length ? itemTabOf(this.section.id(), this.tabs()) : ''));

  // ─── what it needs ───────────────────────────────────────────────────────────────────────────────────────────────────
  /** Changes when something was done: every part that shows the stock reads it again. */
  protected readonly version = signal(0);
  private readonly shortagesRes = safeRxResource({
    params: () => (this.itemId() && this.permissions.hasAny([this.P.Stock.View, this.P.Reports.View]) ? { id: this.itemId()!, version: this.version() } : undefined),
    stream: ({ params }) => (params ? this.reports.lowStock({ itemIds: [params.id], page: 0, pageSize: 500 }) : of({ items: [], totalCount: 0 })),
  });
  protected readonly shortages = computed<readonly LowStockRow[]>(() => this.shortagesRes.value()?.items ?? []);
  protected readonly checked = computed(() => (this.shortagesRes.hasValue() ? 'yes' : this.shortagesRes.error() ? 'failed' : 'loading'));
  protected readonly orders = itemBuying(() => this.shortages());
  protected readonly toBuy = computed(() => (this.it()?.isActive ? this.orders.buyable(this.shortages()) : []));
  /** The shortages whose order is being written; null = none. */
  protected readonly buyingRows = signal<readonly LowStockRow[] | null>(null);
  protected readonly pill = computed(() => {
    if (!this.it()?.isActive) return { variant: 'archived', label: 'موقوف' } as const;
    return this.shortages().length ? ({ variant: 'warning', label: 'تحت حد الطلب' } as const) : ({ variant: 'success', label: 'نشط' } as const);
  });

  constructor() {
    // Another item: nothing refused in the one before follows it.
    effect(() => {
      this.itemId();
      this.refusal.set(null);
      this.buyingRows.set(null);
      this.levelsOpen.set(false);
    });
  }

  /** «حد الطلب» of every warehouse is being set, from «الآن» or «البيانات». */
  protected readonly levelsOpen = signal(false);

  protected bought(): void {
    this.buyingRows.set(null);
    this.version.update((v) => v + 1);
  }

  // ─── the actions ─────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly canLend = computed(() => !!this.it()?.isLendable && !!this.it()?.isActive && this.has(this.P.Lending.Manage));
  protected readonly canStop = computed(() => this.has(this.P.Products.ChangeStatus));
  private readonly calls = new RecordCalls(() => this.itemId());
  protected readonly busy = this.calls.busy;
  protected readonly refusal = signal<string | null>(null);

  protected lend(): void {
    void this.router.navigate(['/inventory/lending'], { queryParams: { tab: 'lendings', new: 1 } });
  }

  protected async toggleActive(it: ItemSummary): Promise<void> {
    if (this.busy()) return;
    await this.calls.run(async (here) => {
      this.refusal.set(null);
      try {
        await firstValueFrom(this.api.setActive(it.id, !it.isActive));
        this.toast.show(it.isActive ? 'أُوقف الصنف، وبقيت أرصدته وسجله.' : 'عاد الصنف إلى العمل.', 'success');
      } catch (e) {
        if (here()) this.refusal.set(e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الحفظ.');
      }
    });
    this.reread();
  }

  /** Whatever the answer was: a lost one may still have been done. */
  protected reread(): void {
    this.detail.reload();
    this.version.update((v) => v + 1);
    this.reference.invalidateItems();
    if (!this.destroyed.destroyed) this.changed.emit();
  }

  protected openItem(id: string): void {
    this.otherAsked.emit(id);
  }
}
