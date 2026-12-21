import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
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
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDrawer, type DrawerChip } from '@ui/drawer/drawer';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { attachmentErrorText } from '../beneficiary-errors';
import { canCancel, canEditAll, needStatusVariant, needTagVariant } from './need-rules';

/**
 * NWF (05 `need-window`): the need's side window (SFW drawer, `?open=<needId>`). The header band: the status, priority and
 * live tags; the family name as the title; «احتياج · <type> · <number> · لـ <person>». Then the facts card (item or
 * amount, quantity, warehouse or account, receiver / expense item), the details, «من المصروف: <type>» (opens the expense
 * window), «المستند» (the document made from it), the attachments, and the buttons of 01-product, each shown only with
 * its route's permission: «تعديل» (Update; a final need edits its notes only), «إلغاء» (`ui/reason-dialog`), «حذف»
 * (`Needs.Delete`, `ui/confirm-dialog`; a `Need.InUse` refusal shows the server's sentence as is). A hidden need (health)
 * answers 404 and the window says it can't be shown. Slice B adds the stock card, the one-press buttons, «فتح المستند»
 * and the full-page link.
 */
@Component({
  selector: 'app-need-window',
  imports: [AmsButton, AmsConfirmDialog, AmsDate, AmsDialog, AmsDrawer, AmsField, AmsFileDrop, AmsReasonDialog],
  template: `
    <ams-drawer
      sizeKey="need"
      [open]="!!needId()"
      [title]="title()"
      [chips]="chips()"
      [meta]="meta()"
      [pageLink]="null"
      (closed)="closed.emit()"
    >
      <div class="need-win" data-testid="need-window">
        @if (detail.isLoading() && !detail.hasValue()) {
          <div class="drawer-loading">جارٍ التحميل…</div>
        } @else if (loadError(); as msg) {
          <p class="note note--danger" role="alert" data-testid="need-window-error">{{ msg }}</p>
        } @else if (need(); as n) {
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
              <button type="button" class="linklike" (click)="expenseRequested.emit(src.id)" data-testid="need-source-expense">{{ src.typeNameAr }}</button>
            </p>
          }

          <section aria-label="المستند">
            <h3 class="need-h">المستند</h3>
            @if (n.completedByDocNumber) {
              <p data-testid="need-document"><span dir="ltr">{{ n.completedByDocNumber }}</span> · {{ docTypeLabel(n.completedByDocType) }}</p>
            } @else {
              <p class="muted">لم يُنفَّذ بعد.</p>
            }
          </section>

          @if (canSeeDocs()) {
            <section aria-label="المرفقات">
              <h3 class="need-h">المرفقات</h3>
              @for (d of documents(); track d.id) {
                <div class="doc-row" [attr.data-testid]="'need-doc-' + d.id">
                  <span><b>{{ d.title }}</b> · {{ d.documentTypeAr }}@if (d.documentDate) { · <ams-date [value]="d.documentDate" /> }</span>
                  <span class="end">
                    <ams-button variant="ghost" size="sm" [disabled]="downloadingId() === d.id" (click)="download(n, d)">تنزيل</ams-button>
                    @if (canManageDocs()) {
                      <ams-button variant="ghost" size="sm" (click)="askDeleteDoc(n, d)">حذف</ams-button>
                    }
                  </span>
                </div>
              } @empty {
                <p class="muted">لا توجد مرفقات.</p>
              }
              @if (canManageDocs()) {
                <ams-button variant="secondary" size="sm" (click)="uploadOpen.set(true)" data-testid="need-doc-add">+ مستند</ams-button>
              }
            </section>
          }
        }
      </div>
      @if (need(); as n) {
        <div amsDrawerFoot class="need-foot">
          @if (canUpdate()) {
            <ams-button variant="secondary" size="sm" (click)="editRequested.emit(n)" data-testid="need-edit">{{ editAll(n) ? 'تعديل' : 'تعديل الملاحظات' }}</ams-button>
            @if (cancellable(n)) {
              <ams-button variant="secondary" size="sm" (click)="cancelOpen.set(true)" data-testid="need-cancel">إلغاء الاحتياج</ams-button>
            }
          }
          @if (canDelete()) {
            <ams-button variant="danger" size="sm" (click)="askDelete(n)" data-testid="need-delete">حذف</ams-button>
          }
        </div>
      }
    </ams-drawer>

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
        <ams-field label="نوع المستند" kind="select" [options]="documentTypeOptions()" [value]="documentTypeId()" (valueChange)="documentTypeId.set($any($event) ?? '')" data-testid="need-doc-type" />
        <ams-field label="العنوان" [optional]="true" [value]="docTitle()" (valueChange)="docTitle.set($any($event) ?? '')" />
        <ams-field label="تاريخ المستند" kind="date" [optional]="true" [value]="docDate()" (valueChange)="docDate.set($any($event) ?? '')" />
        <ams-field label="ملاحظة" [optional]="true" [value]="docNote()" (valueChange)="docNote.set($any($event) ?? '')" />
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
  readonly expenseRequested = output<string>();

  protected readonly detail = safeHttpResource<NeedDetail>(() => {
    const id = this.needId();
    return id ? `/api/needs/${id}` : undefined;
  });
  protected readonly need = computed(() => (this.detail.hasValue() ? this.detail.value().need : null));
  protected readonly documents = computed(() => (this.detail.hasValue() ? this.detail.value().documents : []));
  protected readonly loadError = computed(() => {
    const e = this.detail.error();
    if (!e) return null;
    const status = e instanceof HttpErrorResponse ? e.status : (e as { status?: number }).status;
    return status === 404 ? 'هذا الاحتياج غير موجود أو لا يمكن عرضه.' : 'تعذّر تحميل الاحتياج.';
  });

  protected readonly title = computed(() => this.need()?.familyNameAr ?? 'احتياج');
  protected readonly meta = computed(() => {
    const n = this.need();
    if (!n) return null;
    return `احتياج · ${n.kindAr} · ${n.number}${n.beneficiaryNameAr ? ` · لـ ${n.beneficiaryNameAr}` : ' · للأسرة كلها'}`;
  });
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const n = this.need();
    if (!n) return [];
    return [
      { label: n.statusAr, tone: needStatusVariant(n.status) },
      { label: n.priorityAr, tone: n.priority === 'Urgent' ? 'danger' : 'neutral' },
      ...n.tags.map((t) => ({ label: enumLabel('needTag', t), tone: needTagVariant(t) })),
    ];
  });

  protected readonly canUpdate = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));
  protected readonly canDelete = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Needs.Delete));
  protected readonly canSeeDocs = computed(() => this.permissions.has(BeneficiariesPermissions.Attachments.View));
  protected readonly canManageDocs = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Attachments.Manage));
  protected editAll = canEditAll;
  protected cancellable = canCancel;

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
    switch (t) {
      case 'StockIssue':
        return 'إذن صرف';
      case 'Lending':
        return 'إعارة';
      case 'Expense':
        return 'مصروف مالي';
      default:
        return 'مستند';
    }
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
