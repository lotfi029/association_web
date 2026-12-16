import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnNeedSummary, SpnPendingItem } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { PagingQuery } from '@core/paging/paging-query';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { queryValue, useOpenParam } from '../spn-open-param';
import { httpError, needStatusVariant, options, recipientText, spnLabel } from '../spn-shared';
import { SpnLookupPicker } from '../spn-lookup-picker';
import { SpnSearches } from '../spn-searches';
import { SpnNeedForm } from './spn-need-form';
import { SpnNeedWindow } from './spn-need-window';

/** SPN «الاحتياجات» (`/api/spn/needs`): the decisions waiting for the caller, the needs list, the form and the need window. */
@Component({
  selector: 'app-spn-needs-tab',
  imports: [AmsButton, AmsCard, AmsCellTemplateDirective, AmsEmpty, AmsField, AmsFitRows, AmsPagedTable, AmsPill, AmsTable, AmsReasonDialog, SpnLookupPicker, SpnNeedForm, SpnNeedWindow],
  template: `
    @if (canActivatePending() && pending.value()?.length) {
      <ams-card heading="بانتظار التفعيل">
        <ams-table
          data-testid="spn-pending"
          label="بانتظار التفعيل"
          [stack]="true"
          [customizable]="false"
          [columns]="pendingColumns"
          [rows]="pending.value() ?? []"
          [rowId]="pendingId"
          [cellText]="pendingText"
          (rowClicked)="open.show($event.needId)"
        >
          <ng-template amsCellTemplate="need" let-row><span dir="ltr">{{ row.needNumber }}</span> {{ row.titleAr }}</ng-template>
          <ng-template amsCellTemplate="actions" let-row>
            <span class="btnrow">
              @if (row.canDecide) {
                <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="$event.stopPropagation(); decide(row, true)" (keydown.enter)="$event.stopPropagation()">{{ row.costId ? 'تطبيق' : 'تفعيل' }}</ams-button>
                <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="$event.stopPropagation(); refusing.set(row)" (keydown.enter)="$event.stopPropagation()">{{ row.costId ? 'سحب' : 'إرجاع' }}</ams-button>
              }
            </span>
          </ng-template>
        </ams-table>
      </ams-card>
    }

    <ams-card class="board" [flush]="true">
      <div class="toolbar">
        <ams-field label="بحث" placeholder="الرقم، العنوان، المستفيد" [value]="search()" (valueChange)="setSearch($event)" />
        <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="status.set($event)" />
        <ams-field kind="select" label="الطبيعة" [options]="natureOptions" [value]="nature()" (valueChange)="nature.set($event)" />
        <app-spn-lookup-picker label="مستفيد كفيل" [search]="searches.sponsor" [(value)]="supplierId" [(selectedLabel)]="supplierLabel" data-testid="spn-needs-recipient-sponsor" />
        <label class="check"><input type="checkbox" [checked]="unassigned()" (change)="unassigned.set($any($event.target).checked)" /> بلا كفيل فقط</label>
        <span class="spacer"></span>
        @if (canManage()) {
          <ams-button variant="primary" (click)="openCreate()" data-testid="spn-need-new">احتياج جديد</ams-button>
        }
      </div>

      <div class="rows" amsFitRows [rowHeight]="56" [reserve]="150" (fitRows)="fitSize.set($event)">
        @if (list.value(); as l) {
          @if (l.items.length) {
            <ams-paged-table
              data-testid="spn-needs"
              label="الاحتياجات"
              [stack]="true"
              [customizable]="false"
              [columns]="columns"
              [rows]="l.items"
              [page]="paging.page()"
              [pageSize]="paging.pageSize()"
              [fitSize]="paging.fitSize()"
              [fitting]="paging.fitting()"
              [totalCount]="l.totalCount"
              (pageChanged)="paging.changed($event)"
              [rowId]="rowId"
              [cellText]="cellText"
              (rowClicked)="open.show($event.id)"
            >
              <ng-template amsCellTemplate="number" let-row><span dir="ltr">{{ row.number }}</span></ng-template>
              <ng-template amsCellTemplate="sponsorship" let-row>
                @if (row.sponsorshipNumber) { <span dir="ltr">{{ row.sponsorshipNumber }}</span> } @else { — }
              </ng-template>
              <ng-template amsCellTemplate="status" let-row>
                <ams-pill [variant]="statusVariant(row.status)">{{ label('spnNeedStatus', row.status) }}</ams-pill>
              </ng-template>
            </ams-paged-table>
          } @else {
            <ams-empty message="لا احتياجات مطابقة." />
          }
        } @else if (list.error()) {
          <p class="error" role="alert">تعذّر تحميل الاحتياجات. <button class="linkbtn" (click)="list.reload()">إعادة المحاولة</button></p>
        } @else {
          <div class="loading">جارٍ التحميل…</div>
        }
      </div>
    </ams-card>

    <app-spn-need-form [(open)]="formOpen" [needId]="formNeedId()" [presetFamilyId]="presetFamily" (saved)="afterSave($event)" />
    <app-spn-need-window [open]="!!open.id()" (openChange)="!$event && open.close()" [needId]="open.id()" (changed)="refresh()" (edit)="editNeed($event)" />
    <ams-reason-dialog [open]="!!refusing()" (openChange)="!$event && refusing.set(null)" [title]="refusing()?.costId ? 'سحب التكلفة المقترحة' : 'إرجاع الاحتياج'" fieldLabel="السبب" confirmLabel="تأكيد" (confirmed)="refuse($event)" />
  `,
  styleUrl: '../spn.scss',
})
export class SpnNeedsTab {
  private readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly statusVariant = needStatusVariant;
  protected readonly canManage = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Manage));
  protected readonly canActivatePending = this.canManage;

  protected readonly open = useOpenParam();
  protected readonly presetFamily = queryValue('familyId');
  protected readonly searches = inject(SpnSearches);
  /** SPN-R: needs whose recipient is this sponsor (`?supplierId=` opens it pre-filtered). */
  protected readonly supplierId = signal<string | null>(queryValue('supplierId'));
  protected readonly supplierLabel = signal<string | null>(null);

  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...options('spnNeedStatus', ['Draft', 'PendingApproval', 'Approved', 'Sponsored', 'Ended', 'Cancelled'])];
  protected readonly natureOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...options('spnNature', ['Cash', 'Goods'])];
  protected readonly search = signal<string | null>('');
  protected readonly status = signal<string | null>('');
  protected readonly nature = signal<string | null>('');
  protected readonly unassigned = signal(false);
  private readonly searchDebounced = signal<string | null>('');
  private timer: ReturnType<typeof setTimeout> | undefined;

  private readonly filters = computed(() => ({
    search: this.searchDebounced(),
    status: this.status(),
    nature: this.nature(),
    unassigned: this.unassigned() || null,
    familyId: this.presetFamily,
    supplierId: this.supplierId(),
  }));
  protected readonly fitSize = signal<number | null>(null);
  protected readonly paging: PagingQuery = new PagingQuery(() => this.filters(), { firstPage: 0, total: (): number => this.list.value()?.totalCount ?? 0, fit: () => this.fitSize() });
  protected readonly list = safeRxResource({
    params: () => (this.paging.sizeReady() ? { ...this.filters(), ...this.paging.params() } : undefined),
    stream: ({ params }) => this.api.needs(params),
  });

  protected readonly columns: readonly TableColumn[] = [
    { key: 'number', label: 'الرقم', stackRole: 'end' },
    { key: 'title', label: 'العنوان', stackRole: 'main' },
    { key: 'family', label: 'المستفيد' },
    { key: 'person', label: 'الفرد', hideAt: 'drawer' },
    { key: 'kind', label: 'النوع', hideAt: 'tablet' },
    { key: 'nature', label: 'الطبيعة', hideAt: 'drawer' },
    { key: 'due', label: 'الاستحقاق', hideAt: 'tablet' },
    { key: 'amount', label: 'التكلفة', numeric: true },
    { key: 'sponsorship', label: 'الكفالة', hideAt: 'tablet' },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
  ];
  protected readonly rowId = (r: SpnNeedSummary): string => r.id;
  protected readonly cellText = (r: SpnNeedSummary, key: string): string => {
    switch (key) {
      case 'number':
        return r.number;
      case 'title':
        return r.titleAr;
      case 'family':
        return recipientText(r.recipient);
      case 'person':
        return r.beneficiaryNameAr ?? '—';
      case 'kind':
        return spnLabel('spnNeedKind', r.kind) + (r.durationNameAr ? ` (${r.durationNameAr})` : '');
      case 'nature':
        return spnLabel('spnNature', r.nature);
      case 'due':
        return formatDateOnly(r.dueDate);
      case 'amount':
        return r.currentAmount === null ? '—' : money(r.currentAmount);
      case 'sponsorship':
        return r.sponsorshipNumber ?? '—';
      case 'status':
        return spnLabel('spnNeedStatus', r.status);
      default:
        return '';
    }
  };

  protected readonly pendingColumns: readonly TableColumn[] = [
    { key: 'need', label: 'الاحتياج', stackRole: 'main' },
    { key: 'family', label: 'المستفيد' },
    { key: 'request', label: 'الطلب' },
    { key: 'amount', label: 'المبلغ', numeric: true },
    { key: 'from', label: 'يسري من', hideAt: 'tablet' },
    { key: 'actions', label: 'إجراءات', stackRole: 'action' },
  ];
  protected readonly pendingId = (p: SpnPendingItem): string => p.needId + (p.costId ?? '');
  protected readonly pendingText = (p: SpnPendingItem, key: string): string => {
    switch (key) {
      case 'need':
        return `${p.needNumber} ${p.titleAr}`;
      case 'family':
        return recipientText(p.recipient);
      case 'request':
        return (p.costId ? 'تغيير ' + spnLabel('spnCostKind', p.costKind) : 'احتياج جديد') + (p.reason ? ` — ${p.reason}` : '');
      case 'amount':
        return p.amount === null ? '—' : money(p.amount);
      case 'from':
        return p.effectiveFrom ? formatDateOnly(p.effectiveFrom) : '—';
      default:
        return '';
    }
  };
  protected readonly pending = safeRxResource({ params: () => ({ on: this.canActivatePending() }), stream: () => this.api.pending() });

  protected readonly formOpen = signal(false);
  protected readonly formNeedId = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly refusing = signal<SpnPendingItem | null>(null);

  constructor() {
    openOnNewParam(() => this.canManage(), () => true, () => this.openCreate(), ['familyId']);
    const preset = this.supplierId();
    if (preset) void this.searches.sponsorLabel(preset).then((label) => this.supplierLabel.set(label));
  }

  protected setSearch(value: string | null): void {
    this.search.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.searchDebounced.set(value), 300);
  }

  protected openCreate(): void {
    this.formNeedId.set(null);
    this.formOpen.set(true);
  }

  protected editNeed(id: string): void {
    this.formNeedId.set(id);
    this.formOpen.set(true);
  }

  protected afterSave(id: string): void {
    this.refresh();
    this.open.show(id);
  }

  protected refresh(): void {
    this.list.reload();
    if (this.canActivatePending()) this.pending.reload();
  }

  protected decide(p: SpnPendingItem, approve: boolean, note: string | null = null): void {
    this.busy.set(true);
    const call: Observable<unknown> = p.costId
      ? approve
        ? this.api.applyCost(p.costId)
        : this.api.withdrawCost(p.costId, note ?? '')
      : approve
        ? this.api.submitNeed(p.needId)
        : this.api.returnNeed(p.needId, note ?? '');
    firstValueFrom(call)
      .then(() => {
        this.toast.show(approve ? (p.costId ? 'طُبّقت التكلفة.' : 'فُعّل الاحتياج.') : p.costId ? 'سُحبت التكلفة.' : 'أُرجع الاحتياج مسودةً.', 'success');
        this.refresh();
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        this.toast.show(http ? this.errors.messageFor(http) : 'تعذّر تنفيذ الإجراء.', 'danger');
      })
      .finally(() => this.busy.set(false));
  }

  protected refuse(reason: string): void {
    const p = this.refusing();
    this.refusing.set(null);
    if (p) this.decide(p, false, reason);
  }
}
