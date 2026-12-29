import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { SuppliersPermissions } from '@core/permissions/permissions';
import { ReferenceStore } from '@data/reference/reference-store';
import type { SupplierProductItem } from '@data/suppliers/models/supplier.model';
import { SupplierProductsApiService } from '@data/suppliers/supplier-products-api.service';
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
  readonly supplierId: string | null;
  readonly sku: string;
  readonly price: number | null;
  readonly notes: string;
}
const EMPTY: LinkForm = { supplierId: null, sku: '', price: null, notes: '' };
/** The API's limits (`LinkSupplierProductValidator`). */
const SKU_MAX = 50;
const NOTES_MAX = 500;
/** How many suppliers the picker offers at once; typing narrows them. */
const MAX_OPTIONS = 50;

/**
 * «الموردون» of an item (association_docs#235): who supplies it, with the preferred one first. Linking opens a window, unlinking
 * asks first, and the preferred one is set in one press; each by its own permission (`Inventory.SupplierProducts.*`).
 */
@Component({
  selector: 'app-item-suppliers',
  imports: [AmsButton, AmsCellTemplateDirective, AmsConfirmDialog, AmsEntityPicker, AmsField, AmsLoadError, AmsLoading, AmsPill, AmsQuickCreate, AmsTable],
  template: `
    <section>
      <div class="head">
        <h2 class="section-h">من يورّد هذا الصنف</h2>
        @if (canLink()) {
          <ams-button (click)="startLink()" data-testid="item-supplier-add">ربط مورد</ams-button>
        }
      </div>
      @if (linksRes.error()) {
        <ams-load-error message="تعذّر تحميل موردي الصنف." (retried)="linksRes.reload()" />
      } @else if (!linksRes.hasValue()) {
        <ams-loading />
      } @else if (links().length === 0) {
        <p class="muted">لا مورد مرتبط بهذا الصنف بعد.</p>
      } @else {
        <ams-table data-testid="item-suppliers" label="موردو الصنف" [oneLine]="true" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="columns()" [rows]="links()" [rowId]="rowId" [cellText]="cellText">
          <ng-template amsCellTemplate="supplier" let-row>
            <strong class="ams-row__name" [title]="nameOf(row)">{{ nameOf(row) }}</strong>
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

    <ams-quick-create title="ربط مورد" saveLabel="ربط" formKey="item-supplier" testId="item-supplier-link" [(open)]="linking" [busy]="busy()" [dirty]="form() !== blank" (saved)="link()">
      <ams-entity-picker label="المورد" hint="اكتب جزءًا من اسم المورد" placeholder="ابحث عن مورد…" [options]="options()" [value]="form().supplierId" [selectedLabel]="chosen()" (valueChange)="patch({ supplierId: $event })" (searchChanged)="query.set($event)" />
      <div qcDetails class="fields">
        <ams-field label="كود الصنف عند المورد" [value]="form().sku" (valueChange)="patch({ sku: $event ?? '' })" />
        <ams-field label="آخر سعر للوحدة" kind="number" [step]="0.01" [minValue]="0" [value]="form().price" (valueChange)="patch({ price: $event })" />
        <ams-field class="wide" label="ملاحظات" kind="textarea" [value]="form().notes" (valueChange)="patch({ notes: $event ?? '' })" />
      </div>
      @if (linkRefusal(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
    </ams-quick-create>

    <ams-confirm-dialog [(open)]="unlinkOpen" title="فك ربط المورد" [description]="unlinkText()" confirmLabel="فك الربط" cancelLabel="رجوع" [busy]="busy()" (confirmed)="unlink()" />
  `,
  styleUrl: './item-parts.scss',
})
export class ItemSuppliers {
  private readonly api = inject(SupplierProductsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);

  readonly itemId = input.required<string>();

  protected readonly canLink = computed(() => this.permissions.has(SuppliersPermissions.SupplierProducts.Link));
  protected readonly canUnlink = computed(() => this.permissions.has(SuppliersPermissions.SupplierProducts.Unlink));
  protected readonly canSetPreferred = computed(() => this.permissions.has(SuppliersPermissions.SupplierProducts.SetPreferred));

  protected readonly linksRes = safeRxResource({ params: () => this.itemId(), stream: ({ params }) => this.api.byProduct(params) });
  protected readonly links = computed(() =>
    [...(this.linksRes.value() ?? [])].sort((a, b) => Number(b.isPreferred) - Number(a.isPreferred) || this.nameOf(a).localeCompare(this.nameOf(b), 'ar')),
  );

  constructor() {
    effect(() => this.reference.resolveSuppliers((this.linksRes.value() ?? []).map((l) => l.supplierId)));
    // Another item: nothing typed or refused in the one before follows it.
    effect(() => {
      this.itemId();
      this.refusal.set(null);
      this.linking.set(false);
      this.unlinkOpen.set(false);
    });
  }

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'supplier', label: 'المورد', stackRole: 'main', rowHeader: true },
    ...(this.links().some((l) => l.lastKnownUnitValue !== null) ? [{ key: 'price', label: 'آخر سعر' }] : []),
    { key: 'state', label: 'المفضّل' },
    ...(this.canUnlink() || this.canSetPreferred() ? [{ key: 'action', label: 'الإجراء', stackRole: 'action' as const }] : []),
  ]);
  protected readonly rowId = (l: SupplierProductItem): string => l.id;
  protected readonly cellText = (l: SupplierProductItem, key: string): string => (key === 'price' ? money(l.lastKnownUnitValue) : '');
  protected nameOf(l: Pick<SupplierProductItem, 'supplierId'>): string {
    return this.reference.suppliers().get(l.supplierId)?.nameAr ?? '—';
  }

  // ─── the actions ─────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly busy = signal(false);
  protected readonly refusal = signal<string | null>(null);

  /** Runs one call; the list is read again whatever the answer, because a lost one may still have been done. */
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
    }
  }

  protected async setPreferred(l: SupplierProductItem): Promise<void> {
    this.refusal.set(await this.run(this.api.setPreferred(l.id), 'صار المورد المفضّل.'));
  }

  protected readonly unlinkOpen = signal(false);
  private readonly unlinking = signal<SupplierProductItem | null>(null);
  protected readonly unlinkText = computed(() => {
    const l = this.unlinking();
    return l ? `لن يظهر «${this.nameOf(l)}» بين موردي هذا الصنف. أوامر الشراء السابقة لا تتغير.` : '';
  });
  protected askUnlink(l: SupplierProductItem): void {
    this.unlinking.set(l);
    this.unlinkOpen.set(true);
  }
  protected async unlink(): Promise<void> {
    const l = this.unlinking();
    if (!l) return;
    this.refusal.set(await this.run(this.api.unlink(l.id), 'فُك الربط.'));
    this.unlinkOpen.set(false);
  }

  protected readonly blank = EMPTY;
  protected readonly linking = signal(false);
  protected readonly form = signal<LinkForm>(EMPTY);
  protected readonly query = signal('');
  protected readonly linkRefusal = signal<string | null>(null);
  protected readonly chosen = computed(() => {
    const supplierId = this.form().supplierId;
    return supplierId ? this.nameOf({ supplierId }) : null;
  });
  /** Active suppliers; one already linked is shown and cannot be picked. */
  protected readonly options = computed<readonly EntityPickerOption[]>(() => {
    const typed = this.query().trim();
    const linked = new Set(this.links().map((l) => l.supplierId));
    return [...this.reference.activeSuppliers().values()]
      .filter((s) => !typed || s.nameAr.includes(typed))
      .sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'))
      .slice(0, MAX_OPTIONS)
      .map((s) => ({ id: s.id, label: linked.has(s.id) ? `${s.nameAr} — مرتبط بالفعل` : s.nameAr, disabled: linked.has(s.id) }));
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
    const wrong = !f.supplierId
      ? 'اختر المورد أولًا.'
      : sku.length > SKU_MAX
        ? `كود الصنف عند المورد لا يتجاوز ${SKU_MAX} حرفًا.`
        : f.price !== null && f.price < 0
          ? 'آخر سعر رقم لا يقل عن صفر.'
          : notes.length > NOTES_MAX
            ? `الملاحظات لا تتجاوز ${NOTES_MAX} حرف.`
            : null;
    this.linkRefusal.set(wrong);
    if (wrong || !f.supplierId) return;
    const refused = await this.run(
      this.api.link({ supplierId: f.supplierId, productId: this.itemId(), supplierSku: sku || null, lastKnownUnitValue: f.price, notes: notes || null }),
      'رُبط المورد بالصنف.',
    );
    this.linkRefusal.set(refused);
    if (!refused) this.linking.set(false);
  }
}
