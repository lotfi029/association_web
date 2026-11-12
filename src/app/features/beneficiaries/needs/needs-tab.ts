import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { withParsedBlobError } from '@core/http/blob-error';
import { downloadFile } from '@core/http/download';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, InventoryPermissions } from '@core/permissions/permissions';
import type { NeedLineLendingLink } from '@data/inventory/models/lending.model';
import { BeneficiaryAttachmentsApiService } from '@data/beneficiaries/beneficiary-attachments-api.service';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import type { Need, NeedDocument, NeedLine } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import type { BeneficiarySummary } from '@data/reference/models/master-data.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill } from '@ui/pill/pill';
import { ToastBus } from '@util/toast-bus';
import { attachmentErrorText } from '../beneficiary-errors';
import { NeedDrawer, type NeedDrawerMode } from './need-drawer';
import { needStatusVariant } from './need-view';
import { SponsorshipNeedsSection } from './sponsorship-needs-section';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';

/**
 * FC W3 (plan §5 «الاحتياجات»): the family's needs — one card per need (`NED_` number, root, «الأسرة» or the person, the
 * status derived from its lines, priority, the one-time and monthly cost of its open lines), its lines and documents.
 * «+ بند احتياج» joins the open need of (family, person, root) or opens a new one (the server decides). Writes need
 * `Inventory.Beneficiaries.Update`; documents `Attachments.View` / `Manage`. A sensitive (medical) need never reaches a
 * caller without Health — the server drops it.
 */
@Component({
  selector: 'app-family-needs-tab',
  imports: [AmsButton, AmsCard, AmsConfirmDialog, AmsDate, AmsEmpty, AmsPill, NeedDrawer, RouterLink, SponsorshipNeedsSection],
  template: `
    <app-sponsorship-needs-section
      [familyId]="family().id"
      [familyName]="family().nameAr"
      [people]="people.value() ?? []"
      [readOnly]="readOnly()"
      [refresh]="refreshTick()"
      (changed)="onSponsorshipChanged()"
    />
    <h2 class="needs-title">الاحتياجات الأخرى</h2>
    @if (canEdit()) {
      <div class="form-actions needs-actions">
        <ams-button variant="primary" size="sm" (click)="mode.set({ kind: 'add' })" data-testid="need-add">+ بند احتياج</ams-button>
      </div>
    }
    @if (hiddenMedical() > 0) {
      <p class="muted" data-testid="need-hidden-medical">{{ hiddenMedical() }} احتياج طبي مخفي</p>
    }
    @for (n of needs.hasValue() ? needs.value() : []; track n.id) {
      <ams-card [heading]="n.needNumber + ' — ' + n.rootAr" [subheading]="n.beneficiaryNameAr ?? 'المستفيد'" [attr.data-testid]="'need-card-' + n.needNumber">
        <div class="need-head">
          <ams-pill [variant]="statusVariant(n.status)" [attr.data-testid]="'need-status-' + n.needNumber">{{ n.statusAr }}</ams-pill>
          <ams-pill [variant]="n.priority === 'Urgent' ? 'danger' : 'neutral'">{{ n.priorityAr }}</ams-pill>
          @if (n.isSensitive) {
            <ams-pill variant="danger">بيانات صحية</ams-pill>
          }
          <span class="muted-inline">منذ <ams-date [value]="n.requestedOn" /></span>
          <span class="muted-inline">مرة واحدة: <b class="num">{{ fmt(n.oneTimeCost) }}</b> · شهريًا: <b class="num">{{ fmt(n.monthlyCost) }}</b></span>
          <span class="muted-inline">البنود المفتوحة {{ n.openLinesCount }} من {{ n.linesCount }}</span>
        </div>
        <div class="table-scroll">
        <table class="need-table">
          <thead>
            <tr><th>البند</th><th>الوصف</th><th>الكمية</th><th>الإجمالي</th><th>التكرار</th><th>الحالة</th><th>إجراءات</th></tr>
          </thead>
          <tbody>
            @for (l of n.lines; track l.id) {
              <tr [attr.data-testid]="'need-line-' + l.id">
                <td>{{ l.categoryPathAr }}</td>
                <td>{{ l.description || '—' }}</td>
                <td class="num">{{ l.quantity }} {{ l.unit ?? '' }}</td>
                <td class="num">{{ fmt(l.totalCost) }}</td>
                <td>{{ l.frequencyAr }}</td>
                <td>
                  <ams-pill [variant]="statusVariant(l.status)">{{ l.statusAr }}</ams-pill>
                  @if (l.statusNote) {
                    <div class="muted-inline">{{ l.statusNote }}</div>
                  }
                  @for (k of linksOf(l.id); track k.lendingId) {
                    <div class="muted-inline" [attr.data-testid]="'need-line-lending-' + l.id">
                      إعارة
                      @if (canOpenLending()) {
                        <a [routerLink]="['/inventory/lending']" [queryParams]="{ tab: 'lendings', open: k.lendingId }" dir="ltr">{{ k.number }}</a>
                      } @else {
                        <span dir="ltr">{{ k.number }}</span>
                      }
                      · {{ k.statusAr }}
                    </div>
                  }
                </td>
                <td class="line-actions">
                  @if (canLend() && (l.status === 'Open' || l.status === 'Waiting' || l.status === 'InProgress')) {
                    <a class="lend-link" [routerLink]="['/inventory/lending']" [queryParams]="lendFor(n, l)" [attr.data-testid]="'need-line-lend-' + l.id">إعارة</a>
                  }
                  @if (canEdit()) {
                    <ams-button variant="ghost" size="sm" (click)="mode.set({ kind: 'status', need: n, line: l })" [attr.data-testid]="'need-line-status-' + l.id">الحالة</ams-button>
                    <ams-button variant="ghost" size="sm" (click)="mode.set({ kind: 'edit', need: n, line: l })">تعديل</ams-button>
                    @if (l.status === 'Open') {
                      <!-- FC-FIX-1: the API deletes only an Open line nothing refers to; a closed one is cancelled instead -->
                      <ams-button variant="ghost" size="sm" (click)="askDelete(l)">حذف</ams-button>
                    }
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
        </div>
        @if (canEdit()) {
          <ams-button variant="secondary" size="sm" (click)="mode.set({ kind: 'add', rootId: n.rootId, beneficiaryId: n.beneficiaryId })" [attr.data-testid]="'need-add-line-' + n.needNumber">+ بند</ams-button>
        }
        @if (canSeeDocs()) {
          <h4 class="docs-title">المستندات</h4>
          @for (d of n.documents; track d.id) {
            <div class="doc-row" [attr.data-testid]="'need-doc-' + d.id">
              <span><b>{{ d.title }}</b> · {{ d.documentTypeAr }}@if (d.documentDate) { · <ams-date [value]="d.documentDate" /> }</span>
              <span class="end">
                <ams-button variant="ghost" size="sm" [disabled]="downloadingId() === d.id" (click)="download(d)">تنزيل</ams-button>
                @if (canManageDocs()) {
                  <ams-button variant="ghost" size="sm" (click)="askDeleteDoc(n, d)">حذف</ams-button>
                }
              </span>
            </div>
          } @empty {
            <p class="muted-inline">لا توجد مستندات.</p>
          }
          @if (canManageDocs()) {
            <ams-button variant="secondary" size="sm" (click)="mode.set({ kind: 'document', need: n })" [attr.data-testid]="'need-doc-add-' + n.needNumber">+ مستند</ams-button>
          }
        }
      </ams-card>
    } @empty {
      @if (needs.error()) {
        <p class="muted" role="alert">
          تعذّر تحميل الاحتياجات.
          <button type="button" class="linklike" (click)="needs.reload()">إعادة المحاولة</button>
        </p>
      } @else if (!needs.isLoading()) {
        <ams-empty message="لا توجد احتياجات مسجَّلة لهذا المستفيد." />
      }
    }

    <app-need-drawer
      [familyId]="family().id"
      [familyActive]="family().status === 'Active'"
      [people]="people.value() ?? []"
      [mode]="mode()"
      (closed)="mode.set(null)"
      (saved)="onSaved()"
    />
    <ams-confirm-dialog
      [open]="confirmOpen()"
      [title]="confirmTitle()"
      [description]="confirmText()"
      confirmLabel="حذف"
      [busy]="busy()"
      (confirmed)="confirmDelete()"
      (dismissed)="confirmOpen.set(false)"
    />
  `,
  styleUrls: ['../family-shared.scss', './needs.scss'],
})
export class FamilyNeedsTab {
  private readonly api = inject(NeedsApiService);
  private readonly membersApi = inject(FamilyMembersApiService);
  private readonly attachmentsApi = inject(BeneficiaryAttachmentsApiService);
  private readonly http = inject(HttpClient);
  private readonly permissions = inject(PermissionService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly family = input.required<BeneficiarySummary>();
  readonly readOnly = input(false);
  readonly changed = output<void>();

  /** FC-FIX-2 (W-M2, plan §5): «n احتياج طبي مخفي» - the stored totals count medical needs (D-9) the list never shows
   *  without Health, so the difference is told rather than left to look like a wrong count. */
  protected readonly hiddenMedical = computed(() => {
    if (this.permissions.has(BeneficiariesPermissions.Members.Health) || !this.needs.hasValue()) return 0;
    const visible = (this.needs.value() ?? []).filter((n) => n.status !== 'Cancelled').length;
    return Math.max(0, (this.family().totals?.totalNeedsCount ?? 0) - visible);
  });
  protected readonly canEdit = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));
  protected readonly canSeeDocs = computed(() => this.permissions.has(BeneficiariesPermissions.Attachments.View));
  protected readonly canManageDocs = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Attachments.Manage));

  protected readonly needs = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.api.familyNeeds(params) });
  /** LR W4: the lendings each need line was met by (`/lendings/need-links`), and «إعارة» on an open line (plan §7.3). */
  private readonly needLinks = safeHttpResource<readonly NeedLineLendingLink[]>(() => `/api/families/${this.family().id}/lendings/need-links`);
  protected linksOf(lineId: string): readonly NeedLineLendingLink[] {
    return this.needLinks.hasValue() ? this.needLinks.value().filter((l) => l.needLineId === lineId) : [];
  }
  protected readonly canLend = computed(() => !this.readOnly() && this.permissions.has(InventoryPermissions.Lending.Manage));
  protected readonly canOpenLending = computed(() => this.permissions.has(InventoryPermissions.Lending.View));
  protected lendFor(n: Need, l: NeedLine): Record<string, string> {
    return { tab: 'lendings', new: '1', familyId: this.family().id, needLineId: l.id, ...(n.beneficiaryId ? { memberId: n.beneficiaryId } : {}) };
  }

  protected readonly people = safeRxResource({ params: () => this.family().id, stream: ({ params }) => this.membersApi.list(params) });

  protected readonly mode = signal<NeedDrawerMode | null>(null);
  /** FC-FIX-1 (M5): a drawer open on one family never stays open on the next (Back / Forward keeps this component). */
  /** FC-FIX-2 (W-M6): the id alone - a reload after a save is a new object with the same id and must not close the drawer. */
  private readonly familyId = computed(() => this.family().id);
  private readonly resetOnFamily = effect(() => {
    if (!this.familyId()) return;
    untracked(() => this.mode.set(null));
  });
  protected readonly busy = signal(false);
  protected readonly downloadingId = signal<string | null>(null);
  protected readonly confirmOpen = signal(false);
  private pending: (() => Promise<unknown>) | null = null;
  protected readonly confirmTitle = signal('');
  protected readonly confirmText = signal('');

  protected statusVariant = needStatusVariant;

  protected fmt(value: number): string {
    return money(value);
  }

  /** SPM: a sponsorship line is a need line too - the list below re-reads. */
  protected onSponsorshipChanged(): void {
    this.needs.reload();
    this.changed.emit();
  }

  protected readonly refreshTick = signal(0);

  protected onSaved(): void {
    this.refreshTick.update((n) => n + 1);
    this.mode.set(null);
    this.needs.reload();
    this.changed.emit();
  }

  protected askDelete(l: NeedLine): void {
    this.confirmTitle.set('حذف بند الاحتياج');
    this.confirmText.set(`حذف «${l.categoryPathAr}»؟ يُحذف البند لخطأ في الإدخال فقط؛ البند المرتبط بدخل أو مصروف أو مستند لا يُحذف — غيّر حالته إلى «ملغى».`);
    this.pending = () => firstValueFrom(this.api.deleteLine(l.id));
    this.confirmOpen.set(true);
  }

  protected askDeleteDoc(n: Need, d: NeedDocument): void {
    this.confirmTitle.set('حذف المستند');
    this.confirmText.set(`حذف «${d.title}»؟`);
    this.pending = () => firstValueFrom(this.api.deleteDocument(n.id, d.id));
    this.confirmOpen.set(true);
  }

  protected async confirmDelete(): Promise<void> {
    const action = this.pending;
    if (!action) return;
    this.busy.set(true);
    try {
      await action();
      this.toast.show('تم الحذف.', 'success');
      this.needs.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.busy.set(false);
      this.confirmOpen.set(false);
      this.pending = null;
    }
  }

  protected async download(d: NeedDocument): Promise<void> {
    this.downloadingId.set(d.id);
    try {
      await downloadFile(this.http, this.attachmentsApi.contentUrl(this.family().id, d.attachmentId), { fallbackName: d.originalName });
    } catch (error: unknown) {
      this.toast.show(attachmentErrorText(await withParsedBlobError(error), this.errorDisplay), 'danger');
    } finally {
      this.downloadingId.set(null);
    }
  }
}
