import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { ReferenceStore } from '@data/reference/reference-store';
import type { SupplierProductItem } from '@data/suppliers/models/supplier.model';
import { SupplierProductsApiService } from '@data/suppliers/supplier-products-api.service';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

interface LinkForm {
  readonly productId: string | null;
  readonly sku: string;
  readonly price: number | null;
  readonly notes: string;
}
const EMPTY: LinkForm = { productId: null, sku: '', price: null, notes: '' };
/** The API's limits (`LinkSupplierProductValidator`). */
const SKU_MAX = 50;
const NOTES_MAX = 500;
/** How many items the picker offers at once; typing narrows them. */
const MAX_OPTIONS = 50;

/**
 * «الأصناف» of a supplier (association_docs#246): what it sells, those it is preferred for first. Linking opens a window, unlinking asks
 * first, and being preferred is set in one press; each by its own permission (`Inventory.SupplierProducts.*`). The item's «الموردون» is
 * the other side of the same links.
 */
@Component({
  selector: 'app-supplier-items',
  imports: [
    AmsButton, AmsCellTemplateDirective, AmsConfirmDialog, AmsEntityPicker, AmsField, AmsLoadError, AmsLoading, AmsPill, AmsQuickCreate, AmsTable, RouterLink,
  ],
  template: `
    <section>
      <div class="head">
        <h2 class="section-h">ما يورّده</h2>
        @if (canLink()) {
          <ams-button (click)="startLink()" data-testid="supplier-item-add">ربط صنف</ams-button>
        }
      </div>
      @if (linksRes.error()) {
        <ams-load-error message="تعذّر تحميل أصناف المورد." (retried)="linksRes.reload()" />
      } @else if (!linksRes.hasValue()) {
        <ams-loading />
      } @else if (links().length === 0) {
        <p class="muted">لا صنف مرتبط بهذا المورد بعد.</p>
      } @else {
        <ams-table data-testid="supplier-items" label="أصناف المورد" [oneLine]="true" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="columns()" [rows]="links()" [rowId]="rowId" [cellText]="cellText">
          <ng-template amsCellTemplate="item" let-row>
            @if (canOpenItem()) {
              <a class="ams-row__name" [routerLink]="['/inventory/items', row.productId]" [title]="nameOf(row)">{{ nameOf(row) }}</a>
            } @else {
              <strong class="ams-row__name" [title]="nameOf(row)">{{ nameOf(row) }}</strong>
            }
            @if (row.supplierSku) {
              <span class="ams-row__sub"><bdi dir="ltr">{{ row.supplierSku }}</bdi></span>
            }
          </ng-template>
          <ng-template amsCellTemplate="state" let-row>
            @if (row.isPreferred) {
              <ams-pill variant="success">المفضّل</ams-pill>
            }
          </ng-template>
          <ng-template amsCellTemplate="action" let-row>
            <div class="ams-table__acts">
              @if (!row.isPreferred && canSetPreferred()) {
                <ams-button [disabled]="busy()" (click)="setPreferred(row)">جعله المفضّل</ams-button>
              }
              @if (canUnlink()) {
                <ams-button variant="ghost" [disabled]="busy()" (click)="askUnlink(row)">فك الربط</ams-button>
              }
            </div>
          </ng-template>
        </ams-table>
      }
      @if (refusal(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </section>

    <ams-quick-create title="ربط صنف" saveLabel="ربط" formKey="supplier-item" testId="supplier-item-link" [(open)]="linking" [busy]="busy()" [dirty]="form() !== blank" (saved)="link()">
      <ams-entity-picker label="الصنف" hint="اكتب جزءًا من اسم الصنف" placeholder="ابحث عن صنف…" [options]="options()" [value]="form().productId" [selectedLabel]="chosen()" (valueChange)="patch({ productId: $event })" (searchChanged)="query.set($event)" />
      <div qcDetails class="fields">
        <ams-field label="كود الصنف عند المورد" [value]="form().sku" (valueChange)="patch({ sku: $event ?? '' })" />
        <ams-field label="آخر سعر للوحدة" kind="number" [step]="0.01" [minValue]="0" [value]="form().price" (valueChange)="patch({ price: $event })" />
        <ams-field class="wide" label="ملاحظات" kind="textarea" [value]="form().notes" (valueChange)="patch({ notes: $event ?? '' })" />
      </div>
      @if (linkRefusal(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ams-quick-create>

    <ams-confirm-dialog [(open)]="unlinkOpen" title="فك ربط الصنف" [description]="unlinkText()" confirmLabel="فك الربط" cancelLabel="رجوع" [busy]="busy()" (confirmed)="unlink()" />
  `,
  styleUrl: './supplier-parts.scss',
})
export class SupplierItems {
  private readonly api = inject(SuppliersApiService);
  private readonly linksApi = inject(SupplierProductsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);

  readonly supplierId = input.required<string>();
  /** A link was tried: how many items the supplier sells may have changed. */
  readonly changed = output<void>();

  protected readonly canOpenItem = computed(() => this.permissions.has(InventoryPermissions.Products.View));
  /** The items to pick from are read by who may see them. */
  protected readonly canLink = computed(() => this.canOpenItem() && this.permissions.has(SuppliersPermissions.SupplierProducts.Link));
  protected readonly canUnlink = computed(() => this.permissions.has(SuppliersPermissions.SupplierProducts.Unlink));
  protected readonly canSetPreferred = computed(() => this.permissions.has(SuppliersPermissions.SupplierProducts.SetPreferred));

  protected readonly linksRes = safeRxResource({ params: () => this.supplierId(), stream: ({ params }) => this.api.products(params) });
  protected readonly links = computed(() =>
    [...(this.linksRes.value() ?? [])].sort((a, b) => Number(b.isPreferred) - Number(a.isPreferred) || this.nameOf(a).localeCompare(this.nameOf(b), 'ar')),
  );
  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'item', label: 'الصنف', stackRole: 'main', rowHeader: true },
    ...(this.links().some((l) => l.lastKnownUnitValue !== null) ? [{ key: 'price', label: 'آخر سعر' }] : []),
    { key: 'state', label: 'المفضّل' },
    ...(this.canUnlink() || this.canSetPreferred() ? [{ key: 'action', label: 'الإجراء', stackRole: 'action' as const }] : []),
  ]);

  constructor() {
    effect(() => this.reference.resolveItems((this.linksRes.value() ?? []).map((l) => l.productId)));
    // Another supplier: nothing typed or refused in the one before follows it.
    effect(() => {
      this.supplierId();
      this.refusal.set(null);
      this.linking.set(false);
      this.unlinkOpen.set(false);
    });
  }

  protected readonly rowId = (l: SupplierProductItem): string => l.id;
  protected readonly cellText = (l: SupplierProductItem, key: string): string => (key === 'price' ? money(l.lastKnownUnitValue) : '');
  protected nameOf(l: Pick<SupplierProductItem, 'productId'>): string {
    return this.reference.items().get(l.productId)?.nameAr ?? '—';
  }

  // ─── the actions ─────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly busy = signal(false);
  protected readonly refusal = signal<string | null>(null);

  /** Runs one call; the links are read again whatever the answer, because a lost one may still have been done. */
  private async run(call: Observable<unknown>, done: string): Promise<string | null> {
    this.busy.set(true);
    try {
      await firstValueFrom(call);
      this.toast.show(done, 'success');
      return null;
    } catch (e) {
      return e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الحفظ.';
    } finally {
      this.busy.set(false);
      this.linksRes.reload();
      this.changed.emit();
    }
  }

  protected async setPreferred(l: SupplierProductItem): Promise<void> {
    this.refusal.set(await this.run(this.linksApi.setPreferred(l.id), 'صار المورد المفضّل للصنف.'));
  }

  protected readonly unlinkOpen = signal(false);
  private readonly unlinking = signal<SupplierProductItem | null>(null);
  protected readonly unlinkText = computed(() => {
    const l = this.unlinking();
    return l ? `لن يظهر «${this.nameOf(l)}» بين أصناف هذا المورد. أوامر الشراء السابقة لا تتغير.` : '';
  });
  protected askUnlink(l: SupplierProductItem): void {
    this.unlinking.set(l);
    this.unlinkOpen.set(true);
  }
  protected async unlink(): Promise<void> {
    const l = this.unlinking();
    if (!l) return;
    this.refusal.set(await this.run(this.linksApi.unlink(l.id), 'فُك الربط.'));
    this.unlinkOpen.set(false);
  }

  protected readonly blank = EMPTY;
  protected readonly linking = signal(false);
  protected readonly form = signal<LinkForm>(EMPTY);
  protected readonly query = signal('');
  protected readonly linkRefusal = signal<string | null>(null);
  protected readonly chosen = computed(() => {
    const productId = this.form().productId;
    return productId ? this.nameOf({ productId }) : null;
  });
  /** Active items; one already linked is shown and cannot be picked. */
  protected readonly options = computed<readonly EntityPickerOption[]>(() => {
    if (!this.linking()) return [];
    const typed = this.query().trim();
    const linked = new Set(this.links().map((l) => l.productId));
    return [...this.reference.activeItems().values()]
      .filter((i) => !typed || i.nameAr.includes(typed))
      .sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'))
      .slice(0, MAX_OPTIONS)
      .map((i) => ({ id: i.id, label: linked.has(i.id) ? `${i.nameAr} — مرتبط بالفعل` : i.nameAr, disabled: linked.has(i.id) }));
  });

  protected startLink(): void {
    this.form.set(EMPTY);
    this.query.set('');
    this.linkRefusal.set(null);
    this.linking.set(true);
  }
  protected patch(change: Partial<LinkForm>): void {
    this.form.update((f) => ({ ...f, ...change }));
  }
  protected async link(): Promise<void> {
    const f = this.form();
    const [sku, notes] = [f.sku.trim(), f.notes.trim()];
    const wrong = !f.productId
      ? 'اختر الصنف أولًا.'
      : sku.length > SKU_MAX
        ? `كود الصنف عند المورد لا يتجاوز ${SKU_MAX} حرفًا.`
        : f.price !== null && f.price < 0
          ? 'آخر سعر رقم لا يقل عن صفر.'
          : notes.length > NOTES_MAX
            ? `الملاحظات لا تتجاوز ${NOTES_MAX} حرف.`
            : null;
    this.linkRefusal.set(wrong);
    if (wrong || !f.productId) return;
    const refused = await this.run(
      this.linksApi.link({ supplierId: this.supplierId(), productId: f.productId, supplierSku: sku || null, lastKnownUnitValue: f.price, notes: notes || null }),
      'رُبط الصنف بالمورد.',
    );
    this.linkRefusal.set(refused);
    if (!refused) this.linking.set(false);
  }
}
