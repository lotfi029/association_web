import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, inject, input, output, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, qty } from '@core/format/format';
import { withParsedBlobError } from '@core/http/blob-error';
import { downloadFile } from '@core/http/download';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { BeneficiaryAttachmentsApiService } from '@data/beneficiaries/beneficiary-attachments-api.service';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { ATTACHMENT_EXTENSIONS, ATTACHMENT_MAX_MB } from '@data/beneficiaries/models/beneficiary.model';
import type { NeedDetail, NeedDocument, NeedDto } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { fundCheck } from '@data/finance/fund-check';
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDrawer, type DrawerChip } from '@ui/drawer/drawer';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsFundNote } from '@ui/fund-note/fund-note';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton, type MenuItem } from '@ui/menu-button/menu-button';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsStockLevels, type StockLevelRow } from '@ui/stock-levels/stock-levels';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { attachmentErrorText } from '../beneficiary-errors';
import { canBuy, canExecute, docTypeAr, documentLink, executeBlocked, executeKind, finishedAction, mayPress, moneyNeedsOnly } from './need-actions';
import { NeedPressRunner } from './need-press';
import type { MadeRow } from './need-press-finish';
import { NeedPressWindow } from './need-press-window';
import { NeedRelated } from './need-related';
import { NeedReturn } from './need-return';
import { canCancel, canEditAll, needState } from './need-rules';
import { NeedUndo } from './need-undo';

/** Every action but the main one; `need-<id>` is its button's test id in the window. */
type OtherAction = 'buy' | 'undo-open' | 'edit' | 'cancel' | 'delete';

/**
 * NWF (05 `need-window`): the need's side window (SFW drawer, `?open=<needId>`). The header band: the status, priority and
 * live tags; the family name as the title; «احتياج · <type> · <number> · لـ <person>». Then the facts card (item or
 * amount, quantity, warehouse or account, receiver / expense item), the details, «من المصروف: <type>» (opens the expense
 * window), «المستند» (the document made from it), the attachments, and the buttons of 01-product, each shown only with
 * its route's permission: «تعديل» (Update; a final need edits its notes only), «إلغاء» (`ui/reason-dialog`), «حذف»
 * (`Needs.Delete`, `ui/confirm-dialog`; a `Need.InUse` refusal shows the server's sentence as is). A hidden need (health)
 * answers 404 and the window says it can't be shown. Slice B: the 08 header (the family name as a link to the family,
 * the number chip «لـ <person>», then the pills), the stock card (free per warehouse, open orders), «المستندات» (every
 * document made from it, each with «فتح المستند» when the caller may read it), «تنفيذ» / «شراء» gated like their routes
 * («تنفيذ» disabled with its reason, e.g. the `missing[]` fields), and «فتح كصفحة كاملة» (`/beneficiaries/needs/<id>`).
 * On that page (`inPage`) it is the need's details page: `ams-record-top` with the main button and «المزيد», the steps, then the effect of «تنفيذ» in
 * place (no second window), the data and documents, and beside them the stock or balances and the family's other needs.
 */
@Component({
  selector: 'app-need-window',
  imports: [AmsButton, AmsConfirmDialog, AmsDate, AmsDialog, AmsDrawer, AmsField, AmsFileDrop, AmsFundNote, AmsLoadError, AmsLoading, AmsMenuButton, AmsOpener, AmsPill, AmsReasonDialog, AmsRecordTop, AmsStockLevels, NeedPressWindow, NeedRelated, NeedReturn, NeedUndo, NgTemplateOutlet, RouterLink],
  template: `
    <!-- The need's one main button. The others stand beside it in the window's footer, and in «المزيد» at the page's top. -->
    <ng-template #mainAction let-n>
      @if (waitingDocument(n); as doc) {
        <ams-button variant="primary" (click)="openWaiting(doc)" data-testid="need-finish-doc">إكمال المستند</ams-button>
      } @else if (pressExecute(n)) {
        <ams-button
          variant="primary"
          [disabled]="!!blocked(n) || press.busy() || (showsPlan(n) && !plan()?.ready())"
          [attr.title]="blocked(n)"
          (click)="execute(n)"
          data-testid="need-execute"
          >تنفيذ</ams-button
        >
        @if (blocked(n); as why) {
          <small class="need-why" data-testid="need-execute-why">{{ why }}</small>
        }
      }
      @switch (finished(n)) {
        @case ('return') {
          @if (openLending(); as id) {
            <ams-button variant="primary" (click)="taking.open(id)" data-testid="need-return-open">استلام</ams-button>
          }
        }
        @case ('again') {
          <ams-button variant="primary" (click)="copyRequested.emit(n)" data-testid="need-again">احتياج جديد بنفس البيانات</ams-button>
        }
      }
      <!-- With the main button, so on a phone the reason is beside the fixed button that was pressed. -->
      @if (refusal(); as r) {
        <small class="need-why need-why--danger" role="alert" data-testid="need-press-refused">{{ r }}</small>
      }
    </ng-template>
    @if (inPage()) {
      <ams-record-top [heading]="need()?.familyNameAr ?? ''" [headingLink]="familyLink()" backLabel="الاحتياجات" backLink="/beneficiaries/needs" [attr.data-testid]="need() ? 'need-pagehead' : null">
        @if (need()) {
          <span recordStatus class="need-head">
            @for (c of chips(); track $index) {
              <ams-pill [variant]="c.tone ?? 'neutral'">{{ c.label }}</ams-pill>
            }
          </span>
        }
        @if (need(); as n) {
          <span recordMeta><span dir="ltr">{{ n.number }}</span> · {{ forWhom(n) }}</span>
        }
        @if (need(); as n) {
          <ng-container recordMain [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: n }" />
        }
        @if (menu().length) {
          <ams-menu-button recordActions label="المزيد" icon="menu" variant="secondary" testId="need-more" [items]="menu()" (selected)="choose($event)" />
        }
      </ams-record-top>
    }
    <ams-drawer
      sizeKey="need"
      [open]="!!needId()"
      [title]="title()"
      [titleLink]="familyLink()"
      [band]="true"
      [tallOnPhone]="true"
      [pageLink]="pageLink()"
      (closed)="closed.emit()"
    >
      @if (need(); as n) {
        <div amsDrawerSub class="need-head" data-testid="need-head">
          <span class="need-head__num" data-testid="need-head-number"><span dir="ltr">{{ n.number }}</span> · {{ forWhom(n) }}</span>
          @for (c of chips(); track $index) {
            <ams-pill [variant]="c.tone ?? 'neutral'">{{ c.label }}</ams-pill>
          }
        </div>
      }
      <div class="need-win" [class.need-win--page]="inPage()" data-testid="need-window">
        @if (detail.isLoading() && !detail.hasValue()) {
          <ams-loading />
        } @else if (loadError(); as msg) {
          <ams-load-error [message]="msg" hint="" (retried)="detail.reload()" data-testid="need-window-error" />
        } @else if (need(); as n) {
          @if (inPage() && step(n); as at) {
            <ol class="need-steps" aria-label="مراحل الاحتياج" data-testid="need-steps">
              @for (label of steps(n); track label; let i = $index) {
                <li [class.is-done]="i < at" [attr.aria-current]="i === at - 1 ? 'step' : null">{{ label }}</li>
              }
            </ol>
          }
          <div class="need-main">
          @if (showsPlan(n)) {
            <section aria-label="ماذا سيحدث عند التنفيذ؟" data-testid="need-plan">
              <h2 class="need-h">ماذا سيحدث عند التنفيذ؟</h2>
              <app-need-press-window #plan [need]="n" (finished)="onFinished($event.made, $event.failed)" />
            </section>
          }
          <section class="need-card" aria-label="بيانات الاحتياج">
            <dl class="deflist" data-testid="need-facts">
              <dt>التصنيف</dt>
              <dd>{{ n.categoryPathAr }}</dd>
              @if (n.kind === 'Finance') {
                <dt>المبلغ</dt>
                <dd class="num" data-testid="need-amount">{{ fmtMoney(n.amount) }}</dd>
                <dt>الحساب</dt>
                <dd>{{ accountName(n) }}</dd>
                <dt>بند المصروف</dt>
                <dd>{{ expenseCategoryName(n) }}</dd>
              } @else {
                <dt>الصنف</dt>
                <dd>{{ n.itemNameAr ?? '—' }}</dd>
                <dt>الكمية</dt>
                <dd class="num">{{ fmtQty(n.quantity, n.unitNameAr) }}</dd>
                <dt>المخزن</dt>
                <dd>{{ warehouseName(n) }}</dd>
                @if (n.kind === 'Lending') {
                  <dt>المستلم</dt>
                  <dd>{{ n.receiverName ?? '—' }}@if (n.receiverPhone) { · <span dir="ltr">{{ n.receiverPhone }}</span> }</dd>
                  <dt>المدة</dt>
                  <dd>{{ periodLabel(n.periodType) }}</dd>
                }
              }
            </dl>
            @if (fund(); as f) {
              <ams-fund-note [fund]="f" [money]="fmtMoney" />
            }
            @if (n.missing.length && n.status === 'Draft') {
              <p class="note note--warning" data-testid="need-missing">بيانات ناقصة: {{ n.missing.join('، ') }}</p>
            }
          </section>

          <dl class="deflist" data-testid="need-details">
            <dt>الأولوية</dt>
            <dd>{{ n.priorityAr }}</dd>
            <dt>مطلوب قبل</dt>
            <dd>@if (n.neededBy) { <ams-date [value]="n.neededBy" /> } @else { — }</dd>
            <dt>الوصف</dt>
            <dd>{{ n.description || '—' }}</dd>
            <dt>ملاحظات</dt>
            <dd>{{ n.notes || '—' }}</dd>
            <dt>الحالة</dt>
            <dd>{{ n.statusAr }} · <ams-date [value]="n.statusDate" />@if (n.statusReason) { · {{ n.statusReason }} }</dd>
            <dt>سُجِّل في</dt>
            <dd><ams-date [value]="n.createdAtUtc" /></dd>
          </dl>

          @if (n.sourceExpenseLine; as src) {
            <p class="need-source">
              من المصروف:
              @if (seesFamily()) {
                <ams-opener (click)="expenseRequested.emit(src.id)" testId="need-source-expense">{{ src.typeNameAr }}</ams-opener>
              } @else {
                {{ src.typeNameAr }}
              }
            </p>
          }

          <section aria-label="المستندات">
            <h3 class="need-h">المستندات</h3>
            @for (d of madeDocuments(); track d.id) {
              <div class="doc-row" [attr.data-testid]="'need-made-' + d.number">
                <span><span dir="ltr">{{ d.number }}</span> · {{ docTypeLabel(d.docType) }} · {{ docStatus(d.status) }}</span>
                @if (docLink(d.docType, d.id); as link) {
                  <a class="linklike" [routerLink]="link.path" [queryParams]="link.query" data-testid="need-open-doc">فتح المستند</a>
                }
              </div>
            } @empty {
              @if (n.completedByDocNumber) {
                <p data-testid="need-document"><span dir="ltr">{{ n.completedByDocNumber }}</span> · {{ docTypeLabel(n.completedByDocType) }}</p>
              } @else {
                <p class="muted">لم يُنفَّذ بعد.</p>
              }
            }
          </section>

          @if (canSeeDocs()) {
            <section aria-label="المرفقات">
              <h3 class="need-h">المرفقات</h3>
              @for (d of documents(); track d.id) {
                <div class="doc-row" [attr.data-testid]="'need-doc-' + d.id">
                  <span><b>{{ d.title }}</b> · {{ d.documentTypeAr }}@if (d.documentDate) { · <ams-date [value]="d.documentDate" /> }</span>
                  <span class="end">
                    <ams-button variant="ghost" [disabled]="downloadingId() === d.id" (click)="download(n, d)">تنزيل</ams-button>
                    @if (canManageDocs()) {
                      <ams-button variant="ghost" (click)="askDeleteDoc(n, d)">حذف</ams-button>
                    }
                  </span>
                </div>
              } @empty {
                <p class="muted">لا توجد مرفقات.</p>
              }
              @if (canManageDocs()) {
                <ams-button variant="secondary" (click)="uploadOpen.set(true)" data-testid="need-doc-add">+ مستند</ams-button>
              }
            </section>
          }
          </div>
          <div class="need-side">
          @if (stockRows(); as rows) {
            <section aria-label="المخزون" data-testid="need-stock">
              <h3 class="need-h">المتاح في المخازن</h3>
              <ams-stock-levels [rows]="rows" [format]="fmtNumber" />
              @if (openOrders().length) {
                <p class="muted" data-testid="need-open-orders">أوامر شراء مفتوحة: @for (number of openOrders(); track number) {<bdi dir="ltr">{{ number }}</bdi>{{ $last ? '' : '، ' }}}</p>
              }
            </section>
          }
          @if (inPage()) {
            <app-need-related [need]="n" [showsFamily]="seesFamily()" />
          }
          </div>
        }
      </div>
      @if (!inPage() && need(); as n) {
        <div amsDrawerFoot class="need-foot">
          <ng-container [ngTemplateOutlet]="mainAction" [ngTemplateOutletContext]="{ $implicit: n }" />
          @for (a of others(); track a.id) {
            @if (a.id !== 'delete') {
              <ams-button variant="secondary" [disabled]="a.disabled" (click)="choose(a.id)" [attr.data-testid]="'need-' + a.id">{{ a.label }}</ams-button>
            }
          }
          <ams-menu-button label="تصدير" icon="download" variant="secondary" testId="need-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run([n.id], $event)" />
          @if (canDelete()) {
            <span class="need-danger"><ams-button variant="danger" (click)="choose('delete')" data-testid="need-delete">حذف</ams-button></span>
          }
          <span class="need-close"><ams-button variant="secondary" (click)="closed.emit()" data-testid="need-close">إغلاق</ams-button></span>
        </div>
      }
    </ams-drawer>

    <app-need-press-window />
    <app-need-undo (done)="reread()" />
    <app-need-return #taking (done)="reread()" />

    <ams-reason-dialog
      [(open)]="cancelOpen"
      title="إلغاء الاحتياج"
      description="يُلغى الاحتياج المسودة ويبقى في السجل."
      fieldLabel="سبب الإلغاء"
      confirmLabel="إلغاء الاحتياج"
      (confirmed)="cancel($event)"
    />
    <ams-confirm-dialog
      [open]="confirmOpen()"
      [title]="confirmTitle()"
      [description]="confirmText()"
      confirmLabel="حذف"
      [busy]="busy()"
      (confirmed)="confirm()"
      (dismissed)="confirmOpen.set(false)"
    />
    <ams-dialog
      [(open)]="uploadOpen"
      title="إضافة مستند للاحتياج"
      size="md"
      saveLabel="رفع"
      [busy]="busy()"
      [dirty]="!!file()"
      testId="need-document-dialog"
      (saved)="upload()"
      (closed)="resetUpload()"
    >
      <div class="dlg-form">
        <ams-file-drop [allowedExtensions]="extensions" [maxMb]="maxMb" (fileSelected)="file.set($event)" (cleared)="file.set(null)" data-testid="need-doc-file" />
        <ams-field label="نوع المستند" kind="select" [options]="documentTypeOptions()" [value]="documentTypeId()" (valueChange)="documentTypeId.set($event ?? '')" data-testid="need-doc-type" />
        <ams-field label="العنوان" [optional]="true" [value]="docTitle()" (valueChange)="docTitle.set($event ?? '')" />
        <ams-field label="تاريخ المستند" kind="date" [optional]="true" [value]="docDate()" (valueChange)="docDate.set($event ?? '')" />
        <ams-field label="ملاحظة" [optional]="true" [value]="docNote()" (valueChange)="docNote.set($event ?? '')" />
        @if (uploadError(); as e) {
          <p class="inline-error" role="alert" data-testid="need-doc-error">{{ e }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styleUrls: ['../family-shared.scss', './needs.scss'],
})
export class NeedWindow {
  private readonly api = inject(NeedsApiService);
  private readonly caseApi = inject(CaseDataApiService);
  private readonly attachmentsApi = inject(BeneficiaryAttachmentsApiService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly financeNames = inject(FinanceNamesStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly needId = input<string | null>(null);
  readonly readOnly = input(false);
  readonly closed = output<void>();
  /** A write happened (edit, cancel, delete, a document): the host re-reads its list and figures. */
  readonly changed = output<void>();
  readonly deleted = output<void>();
  readonly editRequested = output<NeedDto>();
  /** «احتياج جديد بنفس البيانات» of a reversed need: the host opens the form filled from it. */
  readonly copyRequested = output<NeedDto>();
  readonly expenseRequested = output<string>();
  /** The window is shown inside the need's full page (no «فتح كصفحة كاملة»). */
  readonly inPage = input(false);

  protected readonly press = inject(NeedPressRunner);
  protected readonly refusal = signal<string | null>(null);

  protected readonly detail = safeHttpResource<NeedDetail>(() => {
    const id = this.needId();
    return id ? `/api/needs/${id}` : undefined;
  });
  protected readonly need = computed(() => (this.detail.hasValue() ? this.detail.value().need : null));
  /** association_docs#138: does the fund cover a money need that is still a draft? A warning only. */
  protected readonly fund = fundCheck(() => {
    const n = this.need();
    return n?.kind === 'Finance' && n.status === 'Draft' ? { url: `/api/needs/${n.id}`, record: n } : null;
  });
  protected readonly documents = computed(() => (this.detail.hasValue() ? this.detail.value().documents : []));
  protected readonly madeDocuments = computed(() => (this.detail.hasValue() ? (this.detail.value().madeDocuments ?? []) : []));
  protected readonly openOrders = computed(() => (this.detail.hasValue() ? (this.detail.value().stock?.openOrderNumbers ?? []) : []));
  /** The stock card (a Draft inventory need with an item): free stock per warehouse, in the need's unit. */
  protected readonly stockRows = computed<readonly StockLevelRow[] | null>(() => {
    const stock = this.detail.hasValue() ? this.detail.value().stock : null;
    const n = this.need();
    if (!stock || !n) return null;
    return stock.warehouses.map((w) => {
      const free = n.kind === 'Lending' ? w.freeUnits : w.freeQty;
      return { warehouseNameAr: w.warehouseNameAr, onHand: free, reserved: 0, inTransit: 0, onOrder: 0, minimum: null, projected: free, belowMinimum: free < (n.quantity ?? 0) };
    });
  });
  protected readonly fmtNumber = (v: number): string => qty(v, null);
  protected readonly loadError = computed(() => {
    const e = this.detail.error();
    if (!e) return null;
    const status = e instanceof HttpErrorResponse ? e.status : (e as { status?: number }).status;
    return status === 404 ? 'هذا الاحتياج غير موجود أو لا يمكن عرضه.' : 'تعذّر تحميل الاحتياج.';
  });

  protected readonly title = computed(() => this.need()?.familyNameAr ?? 'احتياج');
  /** The shown need's family (the full page opens «من المصروف» on it). */
  readonly familyId = computed(() => this.need()?.familyId ?? null);
  /** Finance staff read the money need, never the family behind it. */
  protected readonly seesFamily = computed(() => !moneyNeedsOnly((p) => this.permissions.has(p)));
  /** 08: the family name opens the family's needs tab. */
  protected readonly familyLink = computed(() => {
    const n = this.need();
    return n && this.seesFamily() ? `/beneficiaries/${n.familyId}/needs` : null;
  });
  /** «فتح كصفحة كاملة»: the need's own page (off on that page itself). */
  protected readonly pageLink = computed(() => (this.inPage() || !this.needId() ? null : `/beneficiaries/needs/${this.needId()}`));
  protected forWhom(n: NeedDto): string {
    return `${n.kindAr} · ${n.beneficiaryNameAr ? `لـ ${n.beneficiaryNameAr}` : 'للأسرة كلها'}`;
  }
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const n = this.need();
    if (!n) return [];
    return [
      needState(n),
      { label: n.priorityAr, tone: n.priority === 'Urgent' ? 'danger' : 'neutral' },
      ...(n.tags.includes('PartlyReturned') ? [{ label: enumLabel('needTag', 'PartlyReturned'), tone: 'neutral' as const }] : []),
    ];
  });

  protected readonly canUpdate = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));
  protected readonly canDelete = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Needs.Delete));
  protected readonly canSeeDocs = computed(() => this.permissions.has(BeneficiariesPermissions.Attachments.View));
  protected readonly canManageDocs = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Attachments.Manage));

  protected fmtMoney(v: number | null): string {
    return money(v);
  }
  protected fmtQty(v: number | null, unit: string | null): string {
    return qty(v, unit);
  }
  protected warehouseName(n: NeedDto): string {
    return n.warehouseId ? (this.reference.warehouses().get(n.warehouseId)?.nameAr ?? '—') : 'لم يُحدَّد';
  }
  protected accountName(n: NeedDto): string {
    return n.accountId ? (this.financeNames.accounts().get(n.accountId)?.nameAr ?? '—') : 'لم يُحدَّد';
  }
  protected expenseCategoryName(n: NeedDto): string {
    return n.expenseCategoryId ? (this.financeNames.categories().get(n.expenseCategoryId)?.nameAr ?? '—') : 'لم يُحدَّد';
  }
  protected periodLabel(p: string | null): string {
    return p ? enumLabel('lendingPeriodType', p) : '—';
  }
  protected docTypeLabel(t: string | null): string {
    return docTypeAr(t);
  }
  protected docStatus(s: string): string {
    return enumLabel('needDocStatus', s);
  }
  protected docLink(docType: string, id: string | null) {
    return documentLink(docType, id, (p) => this.permissions.has(p));
  }

  // ─── «تنفيذ» / «شراء» (gated like their routes; the reason when «تنفيذ» can't run) ─────────────────────────────
  private readonly has = (p: string): boolean => this.permissions.has(p);
  protected pressExecute(n: NeedDto): boolean {
    return !this.readOnly() && n.status === 'Draft' && mayPress(executeKind(n), this.has);
  }
  protected pressBuy(n: NeedDto): boolean {
    return !this.readOnly() && canBuy(n) && mayPress('buy', this.has);
  }
  /** The Draft document the need waits for, when the caller may open it. */
  protected waitingDocument(n: NeedDto): { readonly path: string; readonly query: Record<string, string> | null } | null {
    if (n.status !== 'Draft' || n.turn !== 'Step' || !n.tags.includes('AwaitingCompletion')) return null;
    const doc = this.madeDocuments().find((d) => d.docType !== 'PurchaseOrder' && (d.status === 'Draft' || d.status === 'PendingApproval'));
    return doc ? documentLink(doc.docType, doc.id, this.has) : null;
  }
  protected openWaiting(link: { readonly path: string; readonly query: Record<string, string> | null }): void {
    void this.router.navigate([link.path], { queryParams: link.query ?? {} });
  }
  protected finished(n: NeedDto) {
    return this.readOnly() ? null : finishedAction(n, this.has);
  }
  /** The need's lending while devices of it are still with the family. */
  protected readonly openLending = computed(() => this.madeDocuments().find((d) => d.docType === 'Lending' && (d.status === 'Active' || d.status === 'PartiallyReturned'))?.id ?? null);
  protected blocked(n: NeedDto): string | null {
    return canExecute(n, this.has) ? null : executeBlocked(n, this.has);
  }
  // ─── every action but the main one: the window's buttons, and «المزيد» on the page ─────────────────────────────
  protected readonly others = computed<readonly { readonly id: OtherAction; readonly label: string; readonly disabled: boolean }[]>(() => {
    const n = this.need();
    if (!n) return [];
    const all: readonly { id: OtherAction; label: string; on: boolean; disabled: boolean }[] = [
      { id: 'buy', label: 'شراء', on: this.pressBuy(n), disabled: this.press.busy() },
      { id: 'undo-open', label: 'عكس', on: this.finished(n) === 'undo', disabled: false },
      { id: 'edit', label: canEditAll(n) ? 'تعديل' : 'تعديل الملاحظات', on: this.canUpdate(), disabled: false },
      { id: 'cancel', label: 'إلغاء الاحتياج', on: this.canUpdate() && canCancel(n), disabled: false },
      { id: 'delete', label: 'حذف', on: this.canDelete(), disabled: false },
    ];
    return all.filter((a) => a.on);
  });
  /** EXP-B: this need as one file. On the page its formats are in «المزيد», beside the main button. */
  protected readonly exporting = injectDocumentsExport('needs', true);
  protected readonly menu = computed<readonly MenuItem[]>(() => [
    ...this.others().map(({ id, label, disabled }) => ({ id, label, disabled, path: null, query: null })),
    ...(this.need() ? this.exporting.items().map((i) => ({ ...i, disabled: this.exporting.busy(), group: 'تصدير' })) : []),
  ]);
  private readonly undo = viewChild.required(NeedUndo);

  protected choose(id: string): void {
    const n = this.need();
    if (!n) return;
    if (this.exporting.items().some((i) => i.id === id)) return void this.exporting.run([n.id], id);
    switch (id as OtherAction) {
      case 'buy':
        return void this.runPress(n, 'buy');
      case 'undo-open':
        return void this.undo().open(n);
      case 'edit':
        return this.editRequested.emit(n);
      case 'cancel':
        return this.cancelOpen.set(true);
      case 'delete':
        return this.askDelete(n);
    }
  }

  // ─── the need's page: the effect in place, and how far the need went ───────────────────────────────────────────
  protected readonly plan = viewChild<NeedPressWindow>('plan');
  protected showsPlan(n: NeedDto): boolean {
    return this.inPage() && !this.readOnly() && n.turn === 'Now';
  }
  protected steps(n: NeedDto): readonly string[] {
    return ['سُجِّل', n.kind === 'Finance' ? 'جاهز للصرف' : 'متاح', 'اكتمل المستند'];
  }
  /** How many steps are behind the need; 0 for a cancelled or reversed one (no steps shown). */
  protected step(n: NeedDto): number {
    if (n.status === 'Completed' || n.status === 'Returned') return 3;
    if (n.status !== 'Draft') return 0;
    const ready = n.kind === 'Finance' ? !n.missing.some((m) => m !== 'الحساب') : n.tags.includes('Available');
    return ready || n.tags.includes('AwaitingCompletion') ? 2 : 1;
  }

  /** On the page the effect is already shown, so «تنفيذ» runs it; the window asks for the one confirmation. */
  protected execute(n: NeedDto): void {
    if (this.showsPlan(n)) void this.plan()?.confirm();
    else void this.runPress(n, 'execute');
  }
  protected onFinished(made: readonly MadeRow[], failed: readonly string[]): void {
    this.refusal.set(made.find((m) => m.problem)?.problem ?? failed[0] ?? null);
    const names = made.map((m) => `${docTypeAr(m.doc.docType)} ${m.doc.number}`).join('، ');
    const waits = made.some((m) => m.doc.status === 'Draft');
    if (made.length) this.toast.show(waits ? `أُنشئ ${names} مسودة، وينتظر الإكمال.` : `تم التنفيذ: ${names}.`, waits ? 'info' : 'success');
    this.reread();
  }
  /** The need closes a moment after its document (the outbox), so it is read twice. */
  protected reread(): void {
    this.detail.reload();
    this.changed.emit();
    clearTimeout(this.late);
    this.late = setTimeout(() => {
      this.detail.reload();
      this.changed.emit();
    }, 2000);
  }
  private late: ReturnType<typeof setTimeout> | undefined;
  private readonly stop = inject(DestroyRef).onDestroy(() => clearTimeout(this.late));

  protected async runPress(n: NeedDto, mode: 'execute' | 'buy'): Promise<void> {
    this.refusal.set(null);
    const r = await this.press.run(mode, [n]);
    if (!r) return;
    this.refusal.set(r.refused[n.id] ?? null);
    this.reread();
  }

  // ─── cancel / delete ──────────────────────────────────────────────────────────────────────────────
  protected readonly cancelOpen = signal(false);
  protected readonly confirmOpen = signal(false);
  protected readonly confirmTitle = signal('');
  protected readonly confirmText = signal('');
  protected readonly busy = signal(false);
  private pending: { run: () => Promise<unknown>; done: string; deletesNeed: boolean } | null = null;

  protected async cancel(reason: string): Promise<void> {
    const n = this.need();
    if (!n) return;
    await this.run(() => firstValueFrom(this.api.cancel(n.id, reason)), `تم إلغاء الاحتياج ${n.number}.`, false);
  }

  protected askDelete(n: NeedDto): void {
    this.confirmTitle.set('حذف الاحتياج');
    this.confirmText.set(`حذف الاحتياج ${n.number} نهائيًا مع مرفقاته؟ لا يُحذف احتياج يشير إليه مستند في وحدة أخرى.`);
    this.pending = { run: () => firstValueFrom(this.api.delete(n.id)), done: `تم حذف الاحتياج ${n.number}.`, deletesNeed: true };
    this.confirmOpen.set(true);
  }

  protected askDeleteDoc(n: NeedDto, d: NeedDocument): void {
    this.confirmTitle.set('حذف المستند');
    this.confirmText.set(`حذف «${d.title}»؟`);
    this.pending = { run: () => firstValueFrom(this.api.deleteDocument(n.id, d.id)), done: 'تم حذف المستند.', deletesNeed: false };
    this.confirmOpen.set(true);
  }

  protected async confirm(): Promise<void> {
    const p = this.pending;
    if (!p) return;
    await this.run(p.run, p.done, p.deletesNeed);
    this.confirmOpen.set(false);
    this.pending = null;
  }

  private async run(action: () => Promise<unknown>, done: string, deletesNeed: boolean): Promise<void> {
    this.busy.set(true);
    try {
      await action();
      this.toast.show(done, 'success');
      this.changed.emit();
      if (deletesNeed) this.deleted.emit();
      else this.detail.reload();
    } catch (e: unknown) {
      this.toast.show(e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.', 'danger');
    } finally {
      this.busy.set(false);
    }
  }

  /** The host re-reads after an edit made in the create window. */
  reload(): void {
    this.detail.reload();
  }

  // ─── attachments ──────────────────────────────────────────────────────────────────────────────────
  protected readonly extensions = ATTACHMENT_EXTENSIONS;
  protected readonly maxMb = ATTACHMENT_MAX_MB;
  protected readonly downloadingId = signal<string | null>(null);
  protected readonly uploadOpen = signal(false);
  protected readonly file = signal<File | null>(null);
  protected readonly documentTypeId = signal('');
  protected readonly docTitle = signal('');
  protected readonly docDate = signal('');
  protected readonly docNote = signal('');
  protected readonly uploadError = signal<string | null>(null);
  private readonly documentTypes = safeRxResource({
    params: () => (this.uploadOpen() ? true : undefined),
    stream: () => this.caseApi.picker('document-types'),
  });
  protected readonly documentTypeOptions = computed<readonly FieldOption[]>(() =>
    (this.documentTypes.hasValue() ? this.documentTypes.value() : []).map((t) => ({ value: t.id, label: t.nameAr })),
  );

  protected resetUpload(): void {
    this.file.set(null);
    this.documentTypeId.set('');
    this.docTitle.set('');
    this.docDate.set('');
    this.docNote.set('');
    this.uploadError.set(null);
  }

  protected async upload(): Promise<void> {
    const n = this.need();
    const f = this.file();
    if (!n) return;
    if (!f) {
      this.uploadError.set('اختر ملفًا.');
      return;
    }
    if (!this.documentTypeId()) {
      this.uploadError.set('اختر نوع المستند.');
      return;
    }
    const form = new FormData();
    form.append('file', f, f.name);
    form.append('documentTypeId', this.documentTypeId());
    if (this.docDate()) form.append('documentDate', this.docDate());
    if (this.docTitle().trim()) form.append('title', this.docTitle().trim());
    if (this.docNote().trim()) form.append('note', this.docNote().trim());
    this.busy.set(true);
    this.uploadError.set(null);
    try {
      await firstValueFrom(this.api.uploadDocument(n.id, form));
      this.toast.show('تم رفع المستند.', 'success');
      this.uploadOpen.set(false);
      this.resetUpload();
      this.detail.reload();
      this.changed.emit();
    } catch (e: unknown) {
      this.uploadError.set(e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }

  protected async download(n: NeedDto, d: NeedDocument): Promise<void> {
    this.downloadingId.set(d.id);
    try {
      await downloadFile(this.http, this.attachmentsApi.contentUrl(n.familyId, d.attachmentId), { fallbackName: d.originalName });
    } catch (error: unknown) {
      this.toast.show(attachmentErrorText(await withParsedBlobError(error), this.errorDisplay), 'danger');
    } finally {
      this.downloadingId.set(null);
    }
  }
}
