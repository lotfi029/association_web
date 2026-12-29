import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, input, model, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { recordPageLink } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions, InventoryPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { ReferenceStore } from '@data/reference/reference-store';
import type { SupplierSummary } from '@data/suppliers/models/supplier.model';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, type DrawerTab } from '@ui/drawer/drawer';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { enumLabel } from '@util/enum-labels';
import { RecordCalls } from '@util/record-calls';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { SupplierForm } from './supplier-form';
import { SupplierItems } from './supplier-items';
import { SupplierMoney } from './supplier-money';
import { SupplierNow } from './supplier-now';
import { SupplierOrders } from './supplier-orders';
import { SupplierReceipts } from './supplier-receipts';
import { SupplierSponsorships } from './supplier-sponsorships';

/**
 * One supplier (association_docs#246), the same content in its side window (`?open=<id>`) and, `inPage`, on its own page. The API has
 * no read of one supplier, so it takes its own from the whole list. The page around it may keep `tab` in the address. Stopping a
 * supplier happens at once, and the same button undoes it.
 */
@Component({
  selector: 'app-supplier-window',
  imports: [
    AmsButton, AmsDrawer, AmsLoadError, AmsLoading, AmsPill, AmsRecordTop, NgTemplateOutlet, SupplierForm, SupplierItems, SupplierMoney, SupplierNow, SupplierOrders, SupplierReceipts,
    SupplierSponsorships,
  ],
  template: `
    <ng-template #status let-s>
      <ams-pill [variant]="s.isActive ? 'success' : 'archived'">{{ s.isActive ? 'نشط' : 'موقوف' }}</ams-pill>
    </ng-template>
    <ng-template #actions let-s>
      @if (canEdit()) {
        <ams-button [disabled]="busy()" (click)="editing.set(true)" data-testid="supplier-edit">تعديل</ams-button>
      }
      @if (canStop()) {
        <ams-button [disabled]="busy()" (click)="toggleActive(s)" data-testid="supplier-active">{{ s.isActive ? 'إيقاف' : 'إعادة التشغيل' }}</ams-button>
      }
      @if (refusal(); as e) {
        <p class="refusal" role="alert" data-testid="supplier-refusal">{{ e }}</p>
      }
    </ng-template>

    @if (inPage()) {
      <ams-record-top [heading]="s()?.nameAr ?? ''" backLabel="الموردون" backLink="/suppliers">
        @if (s(); as s) {
          <ng-container recordStatus [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: s }" />
        }
        @if (s()) {
          <span recordMeta>{{ typeName() }}</span>
        }
        @if (s(); as s) {
          <ng-container recordActions [ngTemplateOutlet]="actions" [ngTemplateOutletContext]="{ $implicit: s }" />
        }
      </ams-record-top>
    }

    <ams-drawer sizeKey="supplier" [open]="!!supplierId()" [title]="s()?.nameAr ?? 'مورد'" [band]="true" [tallOnPhone]="true" [pageLink]="pageLink()" [tabs]="tabs()" [activeTabId]="shown()" (activeTabIdChange)="tab.set($event)" (closed)="closed.emit()">
      @if (s(); as s) {
        <div amsDrawerSub class="head">
          <ng-container [ngTemplateOutlet]="status" [ngTemplateOutletContext]="{ $implicit: s }" />
          <span>{{ typeName() }}</span>
        </div>
      }
      <div class="parts" data-testid="supplier-window">
        @if (s(); as s) {
          @switch (shown()) {
            @case ('now') {
              @if (canSeeOrders()) {
                <app-supplier-orders [supplierId]="s.id" [waiting]="true" />
              }
              <app-supplier-now [supplier]="s" />
            }
            @case ('items') {
              <app-supplier-items [supplierId]="s.id" (changed)="changed.emit()" />
            }
            @case ('orders') {
              <app-supplier-orders [supplierId]="s.id" />
            }
            @case ('receipts') {
              <app-supplier-receipts [supplier]="s" [vendor]="takes('PurchaseOrderSupplier')" />
            }
            @case ('money') {
              <app-supplier-money [supplierId]="s.id" />
            }
            @case ('sponsorships') {
              <app-supplier-sponsorships [supplierId]="s.id" />
            }
          }
        } @else if (all.isLoading()) {
          <ams-loading />
        } @else if (all.error()) {
          <ams-load-error message="تعذّر تحميل المورد." (retried)="all.reload()" />
        } @else {
          <p class="note" data-testid="supplier-missing">المورد غير موجود.</p>
        }
      </div>
      @if (!inPage() && s(); as s) {
        <div amsDrawerFoot class="foot">
          <ng-container [ngTemplateOutlet]="actions" [ngTemplateOutletContext]="{ $implicit: s }" />
        </div>
      }
    </ams-drawer>
    @if (s(); as s) {
      <app-supplier-form [(open)]="editing" [supplier]="s" (changed)="reread()" />
    }
  `,
  styleUrl: './supplier-window.scss',
})
export class SupplierWindow {
  private readonly api = inject(SuppliersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly destroyed = inject(DestroyRef);
  private readonly has = (permission: string): boolean => this.permissions.has(permission);

  readonly supplierId = input<string | null>(null);
  /** Rendered on the supplier's own page (inside `amsDrawerPage`). */
  readonly inPage = input(false);
  readonly tab = model<string | null>(null);
  readonly closed = output<void>();
  /** Something was tried here: the list reads itself again. */
  readonly changed = output<void>();
  /** The id is a sponsor's, who is no vendor: it has a page of its own. */
  readonly sponsorFound = output<string>();

  protected readonly all = safeRxResource({ params: () => (this.supplierId() ? {} : undefined), stream: () => this.api.list(true) });
  protected readonly s = computed(() => (this.all.value() ?? []).find((s) => s.id === this.supplierId()) ?? null);
  protected readonly typeName = computed(() => this.s()?.supplierTypeNameAr || enumLabel('supplierType', this.s()?.supplierType ?? ''));

  /** What a type is used for is a rule the association sets, so it is read, never guessed from the type's code. */
  private readonly types = safeRxResource({ params: () => (this.supplierId() ? {} : undefined), stream: () => this.api.types(true) });
  protected takes(feature: string): boolean {
    return !!this.types.value()?.find((t) => t.id === this.s()?.supplierTypeId)?.allowedFor.includes(feature);
  }

  protected readonly canSeeOrders = computed(() => this.has(InventoryPermissions.PurchaseOrders.View));
  protected readonly tabs = computed<readonly DrawerTab[]>(() => {
    if (!this.s()) return [];
    const offered: readonly (DrawerTab & { readonly on: boolean })[] = [
      { id: 'now', label: 'الآن', on: true },
      { id: 'items', label: 'الأصناف', on: this.has(SuppliersPermissions.SupplierProducts.View) },
      { id: 'orders', label: 'أوامر الشراء', on: this.canSeeOrders() },
      { id: 'receipts', label: 'الاستلامات', on: this.has(InventoryPermissions.StockEntries.View) },
      { id: 'money', label: 'المستندات المالية', on: this.has(FinancePermissions.Transactions.View) },
      { id: 'sponsorships', label: 'الكفالات', on: this.has(BeneficiariesPermissions.Sponsorships.View) && this.takes('Sponsorship') },
    ];
    return offered.filter((t) => t.on).map(({ id, label }) => ({ id, label }));
  });
  /** The tab on screen: the first one when none, or one the person may not read, is asked for. */
  protected readonly shown = computed(() => this.tabs().find((t) => t.id === this.tab())?.id ?? 'now');
  protected readonly pageLink = computed(() => {
    const link = this.inPage() ? null : recordPageLink('supplier', this.supplierId(), this.has);
    return link && this.shown() !== 'now' ? `${link}?section=${this.shown()}` : link;
  });

  constructor() {
    // Another supplier: nothing refused or typed in the one before follows it.
    effect(() => {
      this.supplierId();
      this.refusal.set(null);
      this.editing.set(false);
    });
    effect(() => {
      const s = this.s();
      if (s && this.takes('Sponsorship') && !this.takes('PurchaseOrderSupplier')) this.sponsorFound.emit(s.id);
    });
  }

  // ─── the actions ─────────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly calls = new RecordCalls(() => this.supplierId());
  protected readonly busy = this.calls.busy;
  protected readonly refusal = signal<string | null>(null);
  protected readonly editing = signal(false);
  protected readonly canEdit = computed(() => this.has(SuppliersPermissions.Suppliers.Update));
  /** «الجمعية» stays on: the API refuses to stop it. */
  protected readonly canStop = computed(() => this.has(SuppliersPermissions.Suppliers.ChangeStatus) && !this.s()?.isSystem);

  protected async toggleActive(s: SupplierSummary): Promise<void> {
    if (this.busy()) return;
    await this.calls.run(async (here) => {
      this.refusal.set(null);
      try {
        await firstValueFrom(this.api.setActive(s.id, !s.isActive));
        this.toast.show(s.isActive ? 'أُوقف المورد، وبقيت أوامره وسجله.' : 'عاد المورد إلى العمل.', 'success');
      } catch (e) {
        if (here()) this.refusal.set(e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الحفظ.');
      }
    });
    this.reread();
  }

  /** Whatever the answer was: a lost one may still have been done. */
  protected reread(): void {
    this.all.reload();
    this.reference.invalidateAll();
    if (!this.destroyed.destroyed) this.changed.emit();
  }
}
