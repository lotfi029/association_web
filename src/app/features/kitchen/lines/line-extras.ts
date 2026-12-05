import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService, type ProductLookupItem } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { ProductionExtraPreview, ProductionExtraSummary } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { ENUM_LABELS, enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

const CHARGE_OPTIONS: readonly FieldOption[] = Object.entries(ENUM_LABELS.extraCharge).map(([value, label]) => ({ value, label }));

/**
 * KL-B (owner 2026-12-05): «المواد الإضافية» of one production line. An extra goes straight onto the line - no request and
 * no approval - and is edited or removed until the line is produced (the API's `editable` / `cancellable`). Adding it runs
 * the materials check again, so the line may go back to «بانتظار المواد». No reason box (owner comment).
 */
@Component({
  selector: 'app-kitchen-line-extras',
  imports: [AmsButton, AmsCard, AmsDialog, AmsEntityPicker, AmsField, AmsQuickCreate],
  template: `
    <ams-card heading="المواد الإضافية">
      <div class="head no-print">
        <p class="muted">مواد تُضاف إلى البند فوق الوصفة - تُحسب في تكلفة الوجبة، ويمكن تعديلها أو إزالتها حتى «تم الإنتاج».</p>
        @if (canCreate()) {
          <ams-button data-testid="extra-add" (click)="startAdd()">+ مادة إضافية</ams-button>
        }
      </div>
      @if (res.error()) {
        <p class="note note--danger" role="status">تعذّر تحميل المواد الإضافية. <button type="button" class="linklike" (click)="reload()">إعادة المحاولة</button></p>
      } @else if (res.hasValue()) {
        <div class="scroll">
          <table class="mini" data-testid="line-extras-table">
            <thead>
              <tr>
                <th>المادة</th>
                <th class="n">الكمية</th>
                <th>على حساب</th>
                @if (showMoney()) {
                  <th class="n">القيمة التقديرية</th>
                }
                @if (canEdit() || canRemove()) {
                  <th><span class="sr-only">إجراء</span></th>
                }
              </tr>
            </thead>
            <tbody>
              @for (x of extras(); track x.id) {
                <tr>
                  <td>{{ x.itemNameAr ?? '—' }} <span class="muted small" dir="ltr">{{ x.number }}</span></td>
                  <td class="n" dir="ltr">{{ number(x.quantity) }}</td>
                  <td>{{ chargeLabel(x.charge) }}</td>
                  @if (showMoney()) {
                    <td class="n">{{ x.estimatedValue === null ? '—' : money(x.estimatedValue) }}</td>
                  }
                  @if (canEdit() || canRemove()) {
                    <td class="actions">
                      @if (canEdit() && x.editable) {
                        <button type="button" class="linklike" [attr.data-testid]="'extra-edit-' + x.id" (click)="startEdit(x)">تعديل</button>
                      }
                      @if (canRemove() && x.cancellable) {
                        <button type="button" class="linklike" [attr.data-testid]="'extra-remove-' + x.id" (click)="startRemove(x)">إزالة</button>
                      }
                    </td>
                  }
                </tr>
              } @empty {
                <tr><td [attr.colspan]="cols()" class="muted">لا مواد إضافية على هذا البند.</td></tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <div class="loading">جارٍ التحميل…</div>
      }
    </ams-card>

    <ams-quick-create
      [(open)]="formOpen"
      [title]="editing() ? 'تعديل مادة إضافية' : 'مادة إضافية'"
      subtitle="تُضاف إلى البند مباشرة وتُحسب في تكلفة الوجبة"
      [showMore]="false"
      [busy]="busy()"
      [dirty]="dirty()"
      testId="extra-form"
      (saved)="save()"
    >
      <div class="rows">
        @if (editing(); as e) {
          <p><strong>المادة:</strong> {{ e.itemNameAr ?? '—' }}</p>
        } @else {
          <ams-entity-picker label="المادة" placeholder="ابحث عن صنف…" [options]="productOptions()" [selectedLabel]="itemLabel()" [value]="itemId()" (valueChange)="pickItem($event)" (searchChanged)="searchProducts($event)" />
        }
        <div class="two">
          <ams-field kind="number" label="الكمية" [minValue]="0" [step]="0.001" [value]="quantity()" (valueChange)="quantity.set($any($event)); preview.set(null); dirty.set(true)" />
          <ams-field kind="select" label="على حساب" [options]="chargeOptions" [value]="charge()" (valueChange)="charge.set($any($event)); dirty.set(true)" />
        </div>
        @if (showMoney() && !editing()) {
          <div>
            <ams-button variant="secondary" [disabled]="previewing()" data-testid="extra-preview" (click)="loadPreview()">معاينة القيمة</ams-button>
          </div>
          @if (preview(); as p) {
            <dl class="deflist" data-testid="extra-preview-result">
              <dt>قيمة الوحدة</dt>
              <dd>{{ p.unitValue === null ? '—' : money(p.unitValue) }}</dd>
              <dt>القيمة</dt>
              <dd>{{ p.value === null ? '—' : money(p.value) }}</dd>
              <dt>تكلفة الوجبة الآن</dt>
              <dd>{{ p.estPerServing === null ? '—' : money(p.estPerServing) }}</dd>
              <dt>بعد الإضافة</dt>
              <dd>{{ p.newPerServing === null ? '—' : money(p.newPerServing) }}</dd>
            </dl>
          }
        }
        @if (error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-quick-create>

    <ams-dialog [(open)]="removeOpen" title="إزالة مادة إضافية" [subtitle]="removing()?.itemNameAr ?? null" size="sm" saveLabel="إزالة" [busy]="busy()" (saved)="remove()">
      <div class="rows">
        <p class="muted">تُزال المادة من البند ويُعاد ما حُجز لها إلى المخزن.</p>
        @if (error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styleUrl: './kitchen-page.scss',
  styles: `
    .scroll { overflow-x: auto; position: relative; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); flex-wrap: wrap; margin-bottom: var(--s2); }
    .head p { margin: 0; }
    .small { font-size: 0.85em; }
    .actions { white-space: nowrap; display: flex; gap: var(--s2); }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s3); }
    @media (max-width: 760px) { .two { grid-template-columns: 1fr; } }
  `,
})
export class LineExtras {
  private readonly api = inject(KitchenProductionApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly chargeOptions = CHARGE_OPTIONS;

  readonly lineId = input.required<string>();
  /** A produced, closed or cancelled line takes no new extra. */
  readonly open = input(true);
  readonly version = input(0);
  /** An extra changed - the page reloads the line. */
  readonly changed = output<void>();

  private readonly tick = signal(0);
  protected readonly res = safeRxResource({
    params: () => ({ line: this.lineId(), v: this.version(), t: this.tick() }),
    stream: ({ params }) => this.api.extras({ lineId: params.line }),
  });
  protected readonly extras = computed<readonly ProductionExtraSummary[]>(() =>
    (this.res.hasValue() ? (this.res.value() ?? []) : []).filter((x) => x.status !== 'Cancelled' && x.status !== 'Rejected'),
  );
  readonly count = computed(() => this.extras().length);

  protected readonly showMoney = computed(() => this.permissions.has(KitchenPermissions.Costing.View));
  protected readonly canCreate = computed(() => this.open() && this.permissions.has(KitchenPermissions.Extras.Create));
  protected readonly canEdit = computed(() => this.permissions.has(KitchenPermissions.Extras.Create));
  protected readonly canRemove = computed(() => this.permissions.has(KitchenPermissions.Extras.Cancel));
  protected readonly cols = computed(() => 3 + (this.showMoney() ? 1 : 0) + (this.canEdit() || this.canRemove() ? 1 : 0));

  reload(): void {
    this.tick.update((t) => t + 1);
  }
  protected chargeLabel(c: string): string {
    return enumLabel('extraCharge', c);
  }

  // ─── the form ────────────────────────────────────────────────────────────────────────────────
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<ProductionExtraSummary | null>(null);
  protected readonly itemId = signal<string | null>(null);
  protected readonly itemLabel = signal<string | null>(null);
  protected readonly quantity = signal<number | null>(null);
  protected readonly charge = signal<string>('Production');
  protected readonly preview = signal<ProductionExtraPreview | null>(null);
  protected readonly previewing = signal(false);
  protected readonly dirty = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly products = signal<readonly ProductLookupItem[]>([]);
  protected readonly productOptions = computed<readonly EntityPickerOption[]>(() =>
    this.products().map((p) => ({ id: p.id, label: `${p.nameAr} (${p.unitNameAr})` })),
  );
  private searchNo = 0;

  /** Opens the add window - also called by the line page («+ مادة إضافية» in its actions). */
  startAdd(): void {
    this.editing.set(null);
    this.itemId.set(null);
    this.itemLabel.set(null);
    this.quantity.set(null);
    this.charge.set('Production');
    this.preview.set(null);
    this.dirty.set(false);
    this.error.set(null);
    this.formOpen.set(true);
  }
  protected startEdit(x: ProductionExtraSummary): void {
    this.editing.set(x);
    this.itemId.set(x.itemId);
    this.itemLabel.set(x.itemNameAr);
    this.quantity.set(x.quantity);
    this.charge.set(x.charge);
    this.preview.set(null);
    this.dirty.set(false);
    this.error.set(null);
    this.formOpen.set(true);
  }

  protected async searchProducts(text: string): Promise<void> {
    const mine = ++this.searchNo;
    try {
      const rows = await firstValueFrom(this.lookups.searchProducts(text.trim()));
      if (mine === this.searchNo) this.products.set(rows.filter((r) => r.isActive && !r.isTemplate));
    } catch {
      if (mine === this.searchNo) this.products.set([]);
    }
  }
  protected pickItem(id: string | null): void {
    this.itemId.set(id);
    const p = this.products().find((x) => x.id === id);
    this.itemLabel.set(p ? p.nameAr : null);
    this.preview.set(null);
    this.dirty.set(true);
  }

  protected async loadPreview(): Promise<void> {
    const itemId = this.itemId();
    const qty = this.quantity();
    if (!itemId || !qty || qty <= 0) return this.error.set('اختر المادة والكمية أولًا.');
    this.previewing.set(true);
    this.error.set(null);
    try {
      this.preview.set(await firstValueFrom(this.api.previewExtra(this.lineId(), itemId, qty)));
    } catch (e) {
      this.preview.set(null);
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر حساب المعاينة.');
    } finally {
      this.previewing.set(false);
    }
  }

  protected async save(): Promise<void> {
    const itemId = this.itemId();
    const qty = this.quantity();
    if (!itemId) return this.error.set('اختر المادة.');
    if (!qty || qty <= 0) return this.error.set('الكمية يجب أن تكون أكبر من صفر.');
    const quantity = Math.round(qty * 1000) / 1000;
    const x = this.editing();
    await this.call(
      async () => {
        if (x) await firstValueFrom(this.api.editExtra(x.id, { quantity, kind: x.kind, reasonCategory: null, reasonText: null, charge: this.charge() }));
        else
          await firstValueFrom(
            this.api.createExtra({ lineId: this.lineId(), itemId, quantity, kind: null, reasonCategory: null, reasonText: null, charge: this.charge() }),
          );
      },
      x ? 'حُفظت المادة الإضافية.' : 'أُضيفت المادة إلى البند.',
      () => this.formOpen.set(false),
    );
  }

  // ─── remove ──────────────────────────────────────────────────────────────────────────────────
  protected readonly removeOpen = signal(false);
  protected readonly removing = signal<ProductionExtraSummary | null>(null);

  protected startRemove(x: ProductionExtraSummary): void {
    this.removing.set(x);
    this.error.set(null);
    this.removeOpen.set(true);
  }
  protected async remove(): Promise<void> {
    const x = this.removing();
    if (!x) return;
    await this.call(() => firstValueFrom(this.api.cancelExtra(x.id)), 'أُزيلت المادة الإضافية.', () => this.removeOpen.set(false));
  }

  private async call(fn: () => Promise<unknown>, ok: string, close: () => void): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
      this.toast.show(ok, 'success');
      close();
      this.reload();
      this.changed.emit();
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.');
    } finally {
      this.busy.set(false);
    }
  }
}
