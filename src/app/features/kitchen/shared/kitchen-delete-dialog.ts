import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import type { Permission } from '@core/permissions/permissions';
import { KITCHEN_DELETABLE, KitchenDeleteApiService, type KitchenDeletable } from '@data/kitchen/kitchen-delete-api.service';
import type { DeletePreview, DeletionResult } from '@data/kitchen/models/kv2.model';
import { RecordCalls } from '@util/record-calls';
import { ToastBus } from '@util/toast-bus';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';

/** KW8 (BRD §19): the Arabic name of each table a delete reaches (`DeletePlan.Order`). */
const TABLE_AR: Readonly<Record<string, string>> = {
  MealDistributionAllocations: 'تخصيصات الصرف',
  MealDistributionLines: 'سطور الصرف',
  MealTransactions: 'حركات الوجبات',
  MealWaste: 'هدر الوجبات',
  MealDistributions: 'أذون صرف الوجبات',
  MealBatches: 'دفعات الوجبات',
  ProductionRunLines: 'سطور التشغيل',
  ProductionRuns: 'دفعات التشغيل',
  LineMaterialMovements: 'حركات مواد البنود',
  LineSnapshots: 'بطاقات البنود المجمدة',
  ProductionLineStatusHistory: 'سجل حالات البنود',
  ProductionExtraStatusHistory: 'سجل المواد الإضافية',
  ProductionExtras: 'المواد الإضافية',
  ProductionLineIngredients: 'مكونات البنود',
  MaterialRequestLines: 'سطور طلبات المواد',
  MaterialRequests: 'طلبات المواد',
  KitchenReturnLines: 'سطور المرتجعات',
  KitchenReturns: 'المرتجعات',
  MaterialWriteOffLines: 'سطور الإتلاف',
  MaterialWriteOffs: 'أذون الإتلاف',
  ProductionLines: 'بنود الإنتاج',
  ProductionRequests: 'طلبات الإنتاج',
  RecipeVersionIngredients: 'مكونات الوصفات',
  RecipeVersions: 'نسخ الوصفات',
  Meals: 'الوجبات',
  MealCategories: 'تصنيفات الوجبات',
  SeasonSponsors: 'كفلاء المواسم',
  SeasonReportSnapshots: 'تقارير المواسم المجمدة',
  Seasons: 'المواسم',
  KitchenStaff: 'طاقم المطابخ',
  Kitchens: 'المطابخ',
};

/** The Arabic word of a `DeleteInvDoc.docType` (V3 document types). */
/** The delete engine's recalculation and note codes (API KitchenDeleteEngine / KitchenDeletePlanner). */
const RECALC_AR: Readonly<Record<string, string>> = {
  LineMaterialsAndProduced: 'مواد البنود وكميات إنتاجها',
  Readiness: 'جاهزية البنود',
  SeasonSnapshotStale: 'تقرير الموسم المحفوظ',
};
const NOTE_AR: Readonly<Record<string, string>> = {
  PurchaseReceiptKept: 'استلامات أوامر الشراء تبقى في المخزن ولا تُلغى.',
};

const DOC_AR: Readonly<Record<string, string>> = {
  StockIssue: 'إذن صرف',
  StockTransfer: 'تحويل',
  StockAdjustment: 'تسوية',
  PurchaseReceipt: 'استلام',
  OpeningBalance: 'رصيد افتتاحي',
};

/**
 * KW8 (BRD §19, ADR-KV2-2): the one kitchen delete dialog. Opening it reads the preview (what the delete takes with it, the
 * stock documents it cancels, the blockers); «حذف» sends the reason and the preview's token. A 409 `Delete.PlanChanged`
 * reloads the preview. Shown only with the resource's delete permission (PNK: no cascade or «حذف مع آثار» permission).
 */
@Component({
  selector: 'app-kitchen-delete-dialog',
  imports: [AmsDialog, AmsField],
  template: `
    <ams-dialog
      [(open)]="open"
      [title]="'حذف ' + (label() || '')"
      [subtitle]="preview()?.number ?? null"
      size="md"
      [danger]="true"
      saveLabel="حذف"
      [busy]="busy()"
      [showSave]="canDelete()"
      testId="kitchen-delete-dialog"
      (saved)="confirm()"
      (closed)="reset()"
    >
      @if (loading()) {
        <p class="muted">جارٍ حساب أثر الحذف…</p>
      } @else if (loadError(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      } @else if (preview(); as p) {
        <div class="kdel" data-testid="kitchen-delete-preview">
          @if (p.rows.length) {
            <h3 class="kdel__h">سيُحذف معه</h3>
            <ul class="kdel__list">
              @for (r of p.rows; track r.table) {
                <li>{{ tableAr(r.table) }}: {{ r.count }}</li>
              }
            </ul>
          }
          @if (p.invDocs.length) {
            <h3 class="kdel__h">مستندات مخزون ستُلغى (تُعكس بالكامل)</h3>
            <ul class="kdel__list">
              @for (d of p.invDocs; track d.id) {
                <li>{{ docAr(d.docType) }} <span dir="ltr">{{ d.number }}</span></li>
              }
            </ul>
          }
          @if (p.servingsRestored > 0) {
            <p>تعود {{ p.servingsRestored }} حصة إلى دفعاتها (أو إلى الهدر إن انتهت صلاحيتها).</p>
          }
          @if (p.recalculated.length) {
            <p>يُعاد حساب: {{ recalcAr(p.recalculated) }}</p>
          }
          @for (n of p.notes; track $index) {
            <p class="muted">{{ noteAr(n) }}</p>
          }
          @if (p.blockers.length) {
            <div class="kdel__blockers" role="alert" data-testid="kitchen-delete-blockers">
              <h3 class="kdel__h">لا يمكن الحذف الآن</h3>
              @for (b of p.blockers; track $index) {
                <p>
                  إلغاء <span dir="ltr">{{ b.documentNumber }}</span> يحتاج {{ b.needed }} من «{{ b.itemNameAr ?? '—' }}» والمتاح
                  {{ b.available }}@if (b.lineNumber) {؛ استُهلكت في البند <span dir="ltr">{{ b.lineNumber }}</span> — احذف تشغيله أو اعكسه أولًا}.
                </p>
              }
            </div>
          }
          @if (!p.blockers.length) {
            <ams-field kind="textarea" label="سبب الحذف" [(value)]="reason" data-testid="kitchen-delete-reason" />
          }
          @if (error(); as e) {
            <p class="error" role="alert">{{ e }}</p>
          }
        </div>
      }
    </ams-dialog>
  `,
  styles: `
    .kdel__h { font-size: var(--fs-sm); margin: var(--s3) 0 var(--s1); }
    .kdel__list { margin: 0; padding-inline-start: var(--s5); }
    .kdel__blockers { border: 1px solid var(--danger-bd); background: var(--danger-bg); border-radius: var(--r-sm); padding: var(--s2) var(--s3); margin-block: var(--s2); }
    .muted { color: var(--text-2); }
    .error { color: var(--danger); }
  `,
})
export class KitchenDeleteDialog {
  private readonly api = inject(KitchenDeleteApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly kind = input.required<KitchenDeletable>();
  readonly id = input<string | null>(null);
  /** What is being deleted, in the title («حذف بند الإنتاج»). */
  readonly label = input<string>('');
  readonly deleted = output<DeletionResult>();

  protected readonly preview = signal<DeletePreview | null>(null);
  protected readonly loading = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  private readonly calls = new RecordCalls(this.id);
  protected readonly busy = this.calls.busy;
  protected readonly reason = signal('');

  constructor() {
    // Another record: what was asked about the one before is not asked about this one.
    effect(() => {
      this.id();
      untracked(() => {
        this.open.set(false);
        this.reset();
      });
    });
  }

  protected readonly canDelete = computed(() => {
    const p = this.preview();
    return !!p && !p.blockers.length;
  });

  /** Whether the caller holds the delete permission of `kind` (hosts show «حذف» only with it). */
  static allowed(permissions: PermissionService, kind: KitchenDeletable): boolean {
    return permissions.has(KITCHEN_DELETABLE[kind].permission as Permission);
  }

  protected tableAr(table: string): string {
    return TABLE_AR[table] ?? 'سجلات أخرى';
  }

  protected recalcAr(codes: readonly string[]): string {
    return codes.map((c) => RECALC_AR[c] ?? 'أرقام أخرى').join('، ');
  }

  protected noteAr(code: string): string {
    return NOTE_AR[code] ?? 'ملاحظة أخرى من النظام.';
  }

  protected docAr(type: string): string {
    return DOC_AR[type] ?? 'مستند مخزون';
  }

  /** Opens the dialog and loads the preview. */
  async start(): Promise<void> {
    const id = this.id();
    if (!id) return;
    this.reset();
    this.open.set(true);
    await this.load(id);
  }

  private async load(id: string): Promise<void> {
    const here = this.calls.watch();
    this.loading.set(true);
    this.loadError.set(null);
    try {
      const preview = await firstValueFrom(this.api.preview(this.kind(), id));
      if (here()) this.preview.set(preview);
    } catch (e) {
      if (here()) this.loadError.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر حساب أثر الحذف.');
    } finally {
      if (here()) this.loading.set(false);
    }
  }

  protected async confirm(): Promise<void> {
    const p = this.preview();
    const id = this.id();
    if (!p || !id) return;
    if (!this.reason().trim()) {
      this.error.set('اكتب سبب الحذف.');
      return;
    }
    await this.calls.run(async (here) => {
      this.error.set(null);
      try {
        const result = await firstValueFrom(
          this.api.delete(this.kind(), id, { reason: this.reason().trim(), token: p.token }),
        );
        this.toast.show(`تم الحذف${result.number ? ` (${result.number})` : ''}.`, 'success');
        // Its host closes the window on `deleted`: by now that may be another record's.
        if (!here()) return;
        this.open.set(false);
        this.deleted.emit(result);
      } catch (e) {
        if (!here()) return;
        // FIX-K5: the API requires the preview's token - a missing one (Delete.TokenRequired) reloads the preview like a stale one.
        if (e instanceof HttpErrorResponse && (e.error?.title === 'Delete.PlanChanged' || e.error?.title === 'Delete.TokenRequired')) {
          this.error.set('تغيّر أثر الحذف منذ المعاينة — راجع المعاينة الجديدة.');
          await this.load(id);
        } else {
          this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحذف.');
        }
      }
    });
  }

  protected reset(): void {
    this.preview.set(null);
    this.loading.set(false);
    this.loadError.set(null);
    this.error.set(null);
    this.reason.set('');
  }
}
