import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnNeedSummary, SpnPendingItem } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { PagingQuery } from '@core/paging/paging-query';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { checkedOf } from '@util/dom';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { queryValue, useOpenParam } from '../spn-open-param';
import { httpError, needStatusVariant, options, recipientText, spnLabel } from '../spn-shared';
import { SpnRecipientName } from '../spn-recipient-name';
import { SpnLookupPicker } from '../spn-lookup-picker';
import { SpnSearches } from '../spn-searches';
import { SpnNeedForm } from './spn-need-form';
import { SpnNeedWindow } from './spn-need-window';

/** SPN «الاحتياجات» (`/api/spn/needs`): the needs list, the form and the need window. The decisions waiting for the caller
 * («بانتظار التفعيل») are its second ready list, there while something waits. */
@Component({
  selector: 'app-spn-needs-tab',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsMenuButton, AmsPageFrame, AmsPagedTable, AmsPill, AmsTable, AmsReasonDialog, SpnLookupPicker, SpnNeedForm, SpnNeedWindow, SpnRecipientName],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="الاحتياجات"
      testId="spn-needs"
      searchLabel="بحث"
      searchPlaceholder="الرقم، العنوان، المستفيد"
      [search]="search() ?? ''"
      (searchTyped)="setSearch($event)"
      [lists]="lists()"
      (listPicked)="pickedList.set($event)"
      [hasFilters]="true"
      [filtersChosen]="filtersChosen()"
      [loading]="!onWaiting() && loading()"
      [failed]="!onWaiting() && !!list.error()"
      [rowCount]="onWaiting() ? waiting().length : (list.value()?.items?.length ?? 0)"
      errorMessage="تعذّر تحميل الاحتياجات."
      emptyTitle="لا احتياجات مطابقة."
      (filtersOpened)="filtersOpen.set(true)"
      (retried)="list.reload()"
      (fitRows)="paging.fitTo($event)"
    >
      @if (canManage()) {
        <ams-button listCreate variant="primary" (click)="openCreate()" data-testid="spn-need-new">احتياج جديد</ams-button>
      }
      @if (onWaiting()) {
        <ams-table
          class="even"
          data-testid="spn-pending"
          label="بانتظار التفعيل"
          [asList]="true"
          [stack]="true"
          [customizable]="false"
          [columns]="pendingColumns"
          [rows]="waiting()"
          [rowId]="pendingId"
          [cellText]="pendingText"
          (rowClicked)="open.show($event.needId)"
        >
          <ng-template amsCellTemplate="need" let-row>
            <span class="ams-row__name" [title]="row.titleAr">{{ row.titleAr }}</span>
            <span class="ams-row__sub"><bdi dir="ltr">{{ row.needNumber }}</bdi></span>
          </ng-template>
          <ng-template amsCellTemplate="actions" let-row>
            @if (row.canDecide) {
              <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="$event.stopPropagation(); decide(row, true)" (keydown.enter)="$event.stopPropagation()">{{ row.costId ? 'تطبيق' : 'تفعيل' }}</ams-button>
              <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="$event.stopPropagation(); refusing.set(row)" (keydown.enter)="$event.stopPropagation()">{{ row.costId ? 'سحب' : 'إرجاع' }}</ams-button>
            }
          </ng-template>
        </ams-table>
      } @else {
      <ams-paged-table
        data-testid="spn-needs"
        label="الاحتياجات"
        [asList]="true"
        [stack]="true"
        [customizable]="false"
        [columns]="columns"
        [rows]="list.value()?.items ?? []"
        [page]="paging.page()"
        [pageSize]="paging.pageSize()"
        [fitSize]="paging.fitSize()"
        [fitting]="paging.fitting()"
        [totalCount]="list.value()?.totalCount ?? 0"
        (pageChanged)="paging.changed($event)"
        [rowId]="rowId"
        [cellText]="cellText"
        (rowClicked)="open.show($event.id)"
        [selectable]="true"
        [(selectedIds)]="selected"
      >
        <ams-menu-button amsTableBulkActions label="تصدير" icon="download" variant="secondary" testId="spn-needs-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run(selected(), $event)" />
        <ng-template amsCellTemplate="title" let-row>
          <span class="ams-row__name" [title]="row.titleAr">{{ row.titleAr }}</span>
          <span class="ams-row__sub"><bdi dir="ltr">{{ row.number }}</bdi></span>
        </ng-template>
        <ng-template amsCellTemplate="family" let-row>
          <span class="ams-cell" [title]="cellText(row, 'family')"><app-spn-recipient-name [of]="row.recipient" /></span>
          @if (row.beneficiaryNameAr) { <span class="ams-row__sub" [title]="row.beneficiaryNameAr">{{ row.beneficiaryNameAr }}</span> }
        </ng-template>
        <ng-template amsCellTemplate="kind" let-row>
          <span class="ams-cell">{{ cellText(row, 'kind') }}</span>
          <span class="ams-row__sub">{{ label('spnNature', row.nature) }}</span>
        </ng-template>
        <ng-template amsCellTemplate="sponsorship" let-row>
          @if (row.sponsorshipNumber) { <bdi dir="ltr">{{ row.sponsorshipNumber }}</bdi> } @else { — }
        </ng-template>
        <ng-template amsCellTemplate="status" let-row>
          <ams-pill [variant]="statusVariant(row.status)">{{ label('spnNeedStatus', row.status) }}</ams-pill>
        </ng-template>
      </ams-paged-table>
      }
    </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="spn-needs-filters">
      <div class="grid2">
        <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="status.set($event)" />
        <ams-field kind="select" label="الطبيعة" [options]="natureOptions" [value]="nature()" (valueChange)="nature.set($event)" />
        <app-spn-lookup-picker class="full" label="مستفيد كفيل" [search]="searches.sponsor" [(value)]="supplierId" [(selectedLabel)]="supplierLabel" data-testid="spn-needs-recipient-sponsor" />
        <label class="check"><input type="checkbox" [checked]="unassigned()" (change)="unassigned.set(checkedOf($event))" /> بلا كفيل فقط</label>
      </div>
    </ams-dialog>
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
  protected readonly checkedOf = checkedOf;
  protected readonly filtersOpen = signal(false);
  protected readonly filtersChosen = computed(() => [this.status(), this.nature(), this.unassigned(), this.supplierId()].filter(Boolean).length);
  protected readonly paging: PagingQuery = new PagingQuery(() => this.filters(), { firstPage: 0, total: (): number => this.list.value()?.totalCount ?? 0, fit: true });
  protected readonly list = safeRxResource({
    params: () => (this.paging.sizeReady() ? { ...this.filters(), ...this.paging.params() } : undefined),
    stream: ({ params }) => this.api.needs(params),
  });

  protected readonly loading = computed(() => this.list.isLoading() || !this.paging.sizeReady());
  /** EXP-B: «تصدير» of the ticked rows; another page or filter starts the choice again. */
  protected readonly selected = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.filters(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly exporting = injectDocumentsExport('spn-needs');

  protected readonly columns: readonly TableColumn[] = [
    { key: 'title', label: 'العنوان', stackRole: 'main' },
    { key: 'family', label: 'المستفيد' },
    { key: 'kind', label: 'النوع', hideAt: 'tablet' },
    { key: 'due', label: 'الاستحقاق', hideAt: 'tablet' },
    { key: 'amount', label: 'التكلفة', numeric: true },
    { key: 'sponsorship', label: 'الكفالة', hideAt: 'tablet' },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
  ];
  protected readonly rowId = (r: SpnNeedSummary): string => r.id;
  protected readonly cellText = (r: SpnNeedSummary, key: string): string => {
    switch (key) {
      case 'title':
        return r.titleAr;
      case 'family':
        return recipientText(r.recipient);
      case 'kind':
        return spnLabel('spnNeedKind', r.kind) + (r.durationNameAr ? ` (${r.durationNameAr})` : '');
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
  /** What waits for the caller, all of it: this list has no pages. */
  protected readonly waiting = computed<readonly SpnPendingItem[]>(() => (this.canActivatePending() ? (this.pending.value() ?? []) : []));
  protected readonly pickedList = signal<'all' | 'waiting'>('all');
  protected readonly onWaiting = computed(() => this.pickedList() === 'waiting' && this.waiting().length > 0);
  protected readonly lists = computed<readonly ReadyList<'all' | 'waiting'>[]>(() =>
    this.waiting().length
      ? [
          { key: 'all', label: 'الكل', count: this.list.value()?.totalCount ?? null, on: !this.onWaiting() },
          { key: 'waiting', label: 'بانتظار التفعيل', count: this.waiting().length, on: this.onWaiting() },
        ]
      : [],
  );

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
