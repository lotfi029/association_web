import { Component, computed, inject, signal } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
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
  imports: [AmsButton, AmsCard, AmsCellTemplateDirective, AmsEmpty, AmsField, AmsFitRows, AmsPagedTable, AmsPill, SpnSponsorshipForm, SpnSponsorshipWindow],
  template: `
    <ams-card class="board" [flush]="true">
      <div class="toolbar">
        <ams-field label="بحث" placeholder="الرقم، الاسم، الكفيل" [value]="search()" (valueChange)="setSearch($event)" />
        <ams-field kind="select" label="النوع" [options]="typeOptions" [value]="type()" (valueChange)="type.set($event)" />
        <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="status.set($event)" />
        <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [value]="fundId()" (valueChange)="fundId.set($event)" />
        <span class="spacer"></span>
        @if (canManage()) {
          <ams-button variant="primary" (click)="openCreate()" data-testid="spn-sponsorship-new">كفالة جديدة</ams-button>
        }
      </div>

      <div class="rows" amsFitRows [rowHeight]="56" [reserve]="150" (fitRows)="fitSize.set($event)">
        @if (list.value(); as l) {
          @if (l.items.length) {
            <ams-paged-table
              data-testid="spn-sponsorships"
              label="الكفالات"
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
              <ng-template amsCellTemplate="status" let-row>
                <ams-pill [variant]="statusVariant(row.status)">{{ label('spnSponsorshipStatus', row.status) }}</ams-pill>
              </ng-template>
            </ams-paged-table>
          } @else {
            <ams-empty message="لا كفالات مطابقة." />
          }
        } @else if (list.error()) {
          <p class="error" role="alert">تعذّر تحميل الكفالات. <button class="linkbtn" (click)="list.reload()">إعادة المحاولة</button></p>
        } @else {
          <div class="loading">جارٍ التحميل…</div>
        }
      </div>
    </ams-card>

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
  private readonly funds = safeRxResource({ params: () => ({}), stream: () => this.api.funds(false) });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الصناديق' },
    ...(this.funds.value() ?? []).map((f) => ({ value: f.id, label: f.nameAr })),
  ]);

  protected readonly search = signal<string | null>('');
  protected readonly type = signal<string | null>('');
  protected readonly status = signal<string | null>('');
  protected readonly fundId = signal<string | null>('');
  private readonly searchDebounced = signal<string | null>('');
  private timer: ReturnType<typeof setTimeout> | undefined;

  private readonly filters = computed(() => ({
    search: this.searchDebounced(),
    type: this.type(),
    status: this.status(),
    fundId: this.fundId(),
    supplierId: this.presetSupplier,
    familyId: this.presetFamily,
  }));
  protected readonly fitSize = signal<number | null>(null);
  protected readonly paging: PagingQuery = new PagingQuery(() => this.filters(), { firstPage: 0, total: (): number => this.list.value()?.totalCount ?? 0, fit: () => this.fitSize() });
  protected readonly list = safeRxResource({
    params: () => (this.paging.sizeReady() ? { ...this.filters(), ...this.paging.params() } : undefined),
    stream: ({ params }) => this.api.sponsorships(params),
  });

  protected readonly columns: readonly TableColumn[] = [
    { key: 'number', label: 'الرقم', stackRole: 'end' },
    { key: 'name', label: 'الاسم', stackRole: 'main' },
    { key: 'type', label: 'النوع', hideAt: 'tablet' },
    { key: 'fund', label: 'الصندوق', hideAt: 'drawer' },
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
      case 'fund':
        return r.fundNameAr ?? '—';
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
