import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { PagingQuery } from '@core/paging/paging-query';
import type { SpnSponsorshipSummary } from '@data/sponsors/models/spn.model';
import { safeRxResource } from '@util/safe-resource';
import { queryValue, useOpenParam } from '../spn-open-param';
import { options, spnLabel, sponsorshipStatusVariant } from '../spn-shared';
import { SpnSponsorshipForm } from './spn-sponsorship-form';
import { SpnSponsorshipWindow } from './spn-sponsorship-window';

/** SPN «الكفالات» (`/api/spn/sponsorships`): the list, the create / edit form and the sponsorship window. */
@Component({
  selector: 'app-spn-sponsorships-tab',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsMenuButton, AmsPageFrame, AmsPagedTable, AmsPill, SpnSponsorshipForm, SpnSponsorshipWindow],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="الكفالات"
      testId="spn-sponsorships"
      searchLabel="بحث"
      searchPlaceholder="الرقم، الاسم، الكفيل"
      [search]="search() ?? ''"
      (searchTyped)="setSearch($event)"
      [hasFilters]="true"
      [filtersChosen]="filtersChosen()"
      [loading]="loading()"
      [failed]="!!list.error()"
      [rowCount]="list.value()?.items?.length ?? 0"
      errorMessage="تعذّر تحميل الكفالات."
      emptyTitle="لا كفالات مطابقة."
      (filtersOpened)="filtersOpen.set(true)"
      (retried)="list.reload()"
      (fitRows)="paging.fitTo($event)"
    >
      @if (canManage()) {
        <ams-button listCreate variant="primary" (click)="openCreate()" data-testid="spn-sponsorship-new">كفالة جديدة</ams-button>
      }
      <ams-paged-table
        data-testid="spn-sponsorships"
        label="الكفالات"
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
        <ams-menu-button amsTableBulkActions label="تصدير" icon="download" variant="secondary" testId="spn-sponsorships-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run(selected(), $event)" />
        <ng-template amsCellTemplate="number" let-row><bdi dir="ltr">{{ row.number }}</bdi></ng-template>
        <ng-template amsCellTemplate="status" let-row>
          <ams-pill [variant]="statusVariant(row.status)">{{ label('spnSponsorshipStatus', row.status) }}</ams-pill>
        </ng-template>
      </ams-paged-table>
    </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="spn-sponsorships-filters">
      <div class="grid2">
        <ams-field kind="select" label="النوع" [options]="typeOptions" [value]="type()" (valueChange)="type.set($event)" />
        <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="status.set($event)" />
      </div>
    </ams-dialog>
    <app-spn-sponsorship-form [(open)]="formOpen" [sponsorshipId]="formId()" [presetSupplierId]="presetSupplier" (saved)="afterSave($event)" />
    <app-spn-sponsorship-window [open]="!!open.id()" (openChange)="!$event && open.close()" [sponsorshipId]="open.id()" (changed)="list.reload()" (edit)="edit($event)" />
  `,
  styleUrl: '../spn.scss',
})
export class SpnSponsorshipsTab {
  private readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  protected readonly label = spnLabel;
  protected readonly statusVariant = sponsorshipStatusVariant;
  protected readonly canManage = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Manage));

  protected readonly open = useOpenParam();
  protected readonly presetSupplier = queryValue('supplierId');
  protected readonly presetFamily = queryValue('familyId');

  protected readonly typeOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...options('spnSponsorshipType', ['Direct', 'Batch'])];
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...options('spnSponsorshipStatus', ['Draft', 'Active', 'Suspended', 'Closed'])];

  protected readonly search = signal<string | null>('');
  protected readonly type = signal<string | null>('');
  protected readonly status = signal<string | null>('');
  private readonly searchDebounced = signal<string | null>('');
  private timer: ReturnType<typeof setTimeout> | undefined;

  private readonly filters = computed(() => ({
    search: this.searchDebounced(),
    type: this.type(),
    status: this.status(),
    supplierId: this.presetSupplier,
    familyId: this.presetFamily,
  }));
  protected readonly filtersOpen = signal(false);
  protected readonly filtersChosen = computed(() => [this.type(), this.status()].filter(Boolean).length);
  protected readonly paging: PagingQuery = new PagingQuery(() => this.filters(), { firstPage: 0, total: (): number => this.list.value()?.totalCount ?? 0, fit: true });
  protected readonly list = safeRxResource({
    params: () => (this.paging.sizeReady() ? { ...this.filters(), ...this.paging.params() } : undefined),
    stream: ({ params }) => this.api.sponsorships(params),
  });

  protected readonly loading = computed(() => this.list.isLoading() || !this.paging.sizeReady());
  /** EXP-B: «تصدير» of the ticked rows; another page or filter starts the choice again. */
  protected readonly selected = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.filters(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly exporting = injectDocumentsExport('spn-sponsorships');

  protected readonly columns: readonly TableColumn[] = [
    { key: 'number', label: 'الرقم', stackRole: 'end' },
    { key: 'name', label: 'الاسم', stackRole: 'main' },
    { key: 'type', label: 'النوع', hideAt: 'tablet' },
    { key: 'sponsors', label: 'الكفلاء' },
    { key: 'families', label: 'الأسر', numeric: true },
    { key: 'needs', label: 'الاحتياجات', numeric: true, hideAt: 'tablet' },
    { key: 'start', label: 'البداية', hideAt: 'drawer' },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
  ];
  protected readonly rowId = (r: SpnSponsorshipSummary): string => r.id;
  protected readonly cellText = (r: SpnSponsorshipSummary, key: string): string => {
    switch (key) {
      case 'number':
        return r.number;
      case 'name':
        return r.nameAr;
      case 'type':
        return spnLabel('spnSponsorshipType', r.type);
      case 'sponsors':
        return r.sponsorsAr ?? '—';
      case 'families':
        return r.targetFamilies ? `${r.activeFamilies} / ${r.targetFamilies}` : String(r.activeFamilies);
      case 'needs':
        return String(r.activeNeeds);
      case 'start':
        return formatDateOnly(r.startDate);
      case 'status':
        return spnLabel('spnSponsorshipStatus', r.status);
      default:
        return '';
    }
  };

  protected readonly formOpen = signal(false);
  protected readonly formId = signal<string | null>(null);

  constructor() {
    openOnNewParam(() => this.canManage(), () => true, () => this.openCreate(), ['supplierId']);
  }

  protected setSearch(value: string | null): void {
    this.search.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.searchDebounced.set(value), 300);
  }

  protected openCreate(): void {
    this.formId.set(null);
    this.formOpen.set(true);
  }

  protected edit(id: string): void {
    this.formId.set(id);
    this.formOpen.set(true);
  }

  protected afterSave(id: string): void {
    this.list.reload();
    this.open.show(id);
  }
}
