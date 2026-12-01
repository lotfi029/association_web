import { Component, computed, inject, signal } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { safeRxResource } from '@util/safe-resource';
import { queryValue, useOpenParam } from '../spn-open-param';
import { PAGE_SIZE, options, spnLabel, sponsorshipStatusVariant } from '../spn-shared';
import { SpnSponsorshipForm } from './spn-sponsorship-form';
import { SpnSponsorshipWindow } from './spn-sponsorship-window';

/** SPN «الكفالات» (`/api/spn/sponsorships`): the list, the create / edit form and the sponsorship window. */
@Component({
  selector: 'app-spn-sponsorships-tab',
  imports: [AmsButton, AmsDate, AmsEmpty, AmsField, AmsPager, AmsPill, SpnSponsorshipForm, SpnSponsorshipWindow],
  template: `
    <div class="toolbar">
      <ams-field label="بحث" placeholder="الرقم، الاسم، الكفيل" [value]="search()" (valueChange)="setSearch($event)" />
      <ams-field kind="select" label="النوع" [options]="typeOptions" [value]="type()" (valueChange)="setFilter(type, $event)" />
      <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="setFilter(status, $event)" />
      <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [value]="fundId()" (valueChange)="setFilter(fundId, $event)" />
      <span class="spacer"></span>
      @if (canManage()) {
        <ams-button variant="primary" (click)="openCreate()" data-testid="spn-sponsorship-new">كفالة جديدة</ams-button>
      }
    </div>

    @if (list.value(); as l) {
      @if (l.items.length) {
        <div class="table-wrap">
          <table class="sp-table" data-testid="spn-sponsorships">
            <thead><tr><th>الرقم</th><th>الاسم</th><th>النوع</th><th>الصندوق</th><th>الكفلاء</th><th>الأسر</th><th>الاحتياجات</th><th>البداية</th><th>الحالة</th></tr></thead>
            <tbody>
              @for (s of l.items; track s.id) {
                <tr>
                  <td><button class="linkbtn" (click)="open.show(s.id)" dir="ltr">{{ s.number }}</button></td>
                  <td>{{ s.nameAr }}</td>
                  <td>{{ label('spnSponsorshipType', s.type) }}</td>
                  <td>{{ s.fundNameAr ?? '—' }}</td>
                  <td>{{ s.sponsorsAr ?? '—' }}</td>
                  <td class="num">{{ s.activeFamilies }}@if (s.targetFamilies) { / {{ s.targetFamilies }} }</td>
                  <td class="num">{{ s.activeNeeds }}</td>
                  <td><ams-date [value]="s.startDate" /></td>
                  <td><ams-pill [variant]="statusVariant(s.status)">{{ label('spnSponsorshipStatus', s.status) }}</ams-pill></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <ams-pager [page]="page()" [pageSize]="pageSize()" [totalCount]="l.totalCount" (pageChanged)="page.set($event.page); pageSize.set($event.pageSize)" />
      } @else {
        <ams-empty message="لا كفالات مطابقة." />
      }
    } @else if (list.error()) {
      <p class="error" role="alert">تعذّر تحميل الكفالات. <button class="linkbtn" (click)="list.reload()">إعادة المحاولة</button></p>
    } @else {
      <p class="muted">جارٍ التحميل…</p>
    }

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
  protected readonly page = signal(1);
  protected readonly pageSize = signal(PAGE_SIZE);
  private readonly searchDebounced = signal<string | null>('');
  private timer: ReturnType<typeof setTimeout> | undefined;

  protected readonly list = safeRxResource({
    params: () => ({
      search: this.searchDebounced(),
      type: this.type(),
      status: this.status(),
      fundId: this.fundId(),
      supplierId: this.presetSupplier,
      familyId: this.presetFamily,
      page: this.page() - 1,
      pageSize: this.pageSize(),
    }),
    stream: ({ params }) => this.api.sponsorships(params),
  });

  protected readonly formOpen = signal(false);
  protected readonly formId = signal<string | null>(null);

  constructor() {
    openOnNewParam(() => this.canManage(), () => true, () => this.openCreate(), ['supplierId']);
  }

  protected setSearch(value: string | null): void {
    this.search.set(value);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.searchDebounced.set(value);
      this.page.set(1);
    }, 300);
  }

  protected setFilter(target: { set(v: string | null): void }, value: string | null): void {
    target.set(value);
    this.page.set(1);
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
