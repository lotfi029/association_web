import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import type { DestinationItem } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';

const COLUMNS: readonly TableColumn[] = [
  { key: 'type', label: 'النوع' },
  { key: 'name', label: 'الجهة' },
  { key: 'address', label: 'العنوان' },
  { key: 'contact', label: 'التواصل' },
  { key: 'status', label: 'الحالة' },
  { key: 'actions', label: '' },
];

interface DestinationForm {
  readonly type: string;
  readonly nameAr: string;
  readonly address: string;
  readonly contact: string;
}

const EMPTY: DestinationForm = { type: '', nameAr: '', address: '', contact: '' };

/**
 * KW1 (BRD §14, MD destinations): «جهات الصرف» — the branches, schools, hospitals… a meal distribution in Destination mode
 * goes to. List `Kitchen.Destinations.View` (search, type, inactive); add / edit / activate `Kitchen.Destinations.Manage`
 * (`?new=1` opens the add window: type and name, address and contact under «المزيد»); delete `Kitchen.Masters.Delete`
 * through the kitchen delete dialog (kind `destination`).
 */
@Component({
  selector: 'app-kitchen-destinations-tab',
  imports: [
    AmsButton,
    AmsCard,
    AmsEmpty,
    AmsField,
    AmsPager,
    AmsPill,
    AmsQuickCreate,
    AmsTable,
    AmsCellTemplateDirective,
    KitchenDeleteDialog,
  ],
  styleUrl: './kw-page.scss',
  template: `
    <div class="pagehead">
      <div>
        <h1>جهات الصرف</h1>
        <p>
          الجهات التي تُصرف لها الوجبات في وضع «جهة صرف» (فرع، مدرسة، مستشفى…). الجهة غير النشطة لا
          تُختار لصرف جديد.
        </p>
      </div>
      @if (canManage()) {
        <div class="pagehead__actions">
          <ams-button variant="primary" data-testid="kdest-new" (click)="openForm(null)"
            >جهة جديدة</ams-button
          >
        </div>
      }
    </div>

    <div class="filters">
      <ams-field
        label="بحث"
        placeholder="اسم الجهة"
        [value]="searchInput()"
        (valueChange)="onSearch($any($event) ?? '')"
      />
      <ams-field
        label="النوع"
        kind="select"
        [options]="typeFilterOptions"
        [value]="type()"
        (valueChange)="type.set($any($event) ?? '')"
      />
      <label class="check">
        <input
          type="checkbox"
          [checked]="includeInactive()"
          (change)="includeInactive.set($any($event.target).checked)"
        />
        إظهار غير النشطة
      </label>
    </div>

    <ams-card [flush]="true">
      @if (res.isLoading() && !res.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (res.error()) {
        <div class="missing" role="alert">
          تعذّر تحميل جهات الصرف.
          <ams-button size="sm" (click)="res.reload()">إعادة المحاولة</ams-button>
        </div>
      } @else if (rows().length === 0) {
        <ams-empty message="لا توجد جهات صرف." />
      } @else {
        <ams-table
          [columns]="columns"
          [rows]="page().rows"
          [rowId]="rowId"
          [cellText]="cellText"
          [interactiveRows]="false"
        >
          <ng-template amsCellTemplate="status" let-row>
            <ams-pill [variant]="row.isActive ? 'success' : 'archived'">{{
              row.isActive ? 'نشطة' : 'غير نشطة'
            }}</ams-pill>
          </ng-template>
          <ng-template amsCellTemplate="actions" let-row>
            <div class="actions">
              @if (canManage()) {
                <ams-button variant="ghost" size="sm" (click)="openForm(row)">تعديل</ams-button>
                <ams-button
                  variant="ghost"
                  size="sm"
                  [disabled]="busyId() === row.id"
                  (click)="toggle(row)"
                >
                  {{ row.isActive ? 'إلغاء التفعيل' : 'تفعيل' }}
                </ams-button>
              }
              @if (canDelete()) {
                <ams-button variant="ghost" size="sm" (click)="askDelete(row)">حذف</ams-button>
              }
            </div>
          </ng-template>
        </ams-table>
        <ams-pager
          [page]="paging.page()"
          [pageSize]="paging.pageSize()"
          [totalCount]="page().totalCount"
          (pageChanged)="paging.changed($event)"
        />
      }
    </ams-card>

    <ams-quick-create
      [title]="editing() ? 'تعديل جهة الصرف' : 'جهة صرف جديدة'"
      saveLabel="حفظ"
      [startDetailed]="!!editing()"
      [(open)]="formOpen"
      [busy]="saving()"
      testId="kdest-form"
      (saved)="save()"
    >
      <div class="formgrid">
        <ams-field
          label="النوع"
          kind="select"
          emptyLabel="اختر النوع"
          [options]="typeOptions"
          [value]="form().type"
          (valueChange)="patch({ type: $any($event) ?? '' })"
        />
        <ams-field
          label="اسم الجهة"
          [value]="form().nameAr"
          (valueChange)="patch({ nameAr: $any($event) ?? '' })"
        />
      </div>
      <div qcDetails class="formgrid">
        <ams-field
          label="العنوان"
          [value]="form().address"
          (valueChange)="patch({ address: $any($event) ?? '' })"
        />
        <ams-field
          label="التواصل"
          hint="اسم المسؤول أو رقم الهاتف"
          [value]="form().contact"
          (valueChange)="patch({ contact: $any($event) ?? '' })"
        />
      </div>
      @if (formError(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>

    <app-kitchen-delete-dialog
      kind="destination"
      [id]="deleting()?.id ?? null"
      [label]="'جهة الصرف ' + (deleting()?.nameAr ?? '')"
      (deleted)="res.reload()"
    />
  `,
})
export class DestinationsTab {
  private readonly api = inject(KitchenMastersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild(KitchenDeleteDialog);
  protected readonly columns = COLUMNS;
  protected readonly typeOptions = enumOptions('destinationType');
  protected readonly typeFilterOptions: readonly FieldOption[] = [
    { value: '', label: 'كل الأنواع' },
    ...enumOptions('destinationType'),
  ];

  protected readonly canManage = computed(() =>
    this.permissions.has(KitchenPermissions.Destinations.Manage),
  );
  protected readonly canDelete = computed(() =>
    KitchenDeleteDialog.allowed(this.permissions, 'destination'),
  );

  protected readonly searchInput = signal('');
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly type = signal('');
  protected readonly includeInactive = signal(false);

  protected onSearch(value: string): void {
    this.searchInput.set(value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search.set(value.trim()), 300);
  }

  protected readonly res = safeRxResource({
    params: () => ({
      search: this.search(),
      type: this.type(),
      includeInactive: this.includeInactive(),
    }),
    stream: ({ params }) =>
      this.api.destinations({
        search: params.search || null,
        type: params.type || null,
        includeInactive: params.includeInactive,
      }),
  });
  protected readonly rows = computed<readonly DestinationItem[]>(() => this.res.value() ?? []);
  protected readonly paging = new PagingQuery(
    () => [this.search(), this.type(), this.includeInactive()],
    { total: () => this.rows().length },
  );
  protected readonly page = computed(() =>
    clientPage(this.rows(), this.paging.page(), this.paging.pageSize()),
  );

  protected readonly rowId = (row: DestinationItem) => row.id;
  protected readonly cellText = (row: DestinationItem, key: string): string => {
    switch (key) {
      case 'type':
        return enumLabel('destinationType', row.type);
      case 'name':
        return row.nameAr;
      case 'address':
        return row.address || '—';
      case 'contact':
        return row.contact || '—';
      case 'status':
        return row.isActive ? 'نشطة' : 'غير نشطة';
      default:
        return '';
    }
  };

  constructor() {
    openOnNewParam(
      () => this.canManage(),
      () => true,
      () => this.openForm(null),
    );
  }

  protected readonly formOpen = signal(false);
  protected readonly editing = signal<DestinationItem | null>(null);
  protected readonly form = signal<DestinationForm>(EMPTY);
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly busyId = signal<string | null>(null);
  protected readonly deleting = signal<DestinationItem | null>(null);

  protected patch(p: Partial<DestinationForm>): void {
    this.form.update((f) => ({ ...f, ...p }));
  }

  protected openForm(d: DestinationItem | null): void {
    this.editing.set(d);
    this.form.set(
      d
        ? { type: d.type, nameAr: d.nameAr, address: d.address ?? '', contact: d.contact ?? '' }
        : EMPTY,
    );
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected async save(): Promise<void> {
    const f = this.form();
    if (!f.type || !f.nameAr.trim()) {
      this.formError.set('النوع واسم الجهة حقلان مطلوبان.');
      return;
    }
    const body = {
      type: f.type,
      nameAr: f.nameAr.trim(),
      address: f.address.trim() || null,
      contact: f.contact.trim() || null,
    };
    const d = this.editing();
    this.saving.set(true);
    this.formError.set(null);
    try {
      if (d) await firstValueFrom(this.api.updateDestination(d.id, body));
      else await firstValueFrom(this.api.createDestination(body));
      this.toast.show(d ? 'حُفظت الجهة.' : 'أُضيفت الجهة.', 'success');
      this.formOpen.set(false);
      this.res.reload();
    } catch (e) {
      this.formError.set(this.text(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected async toggle(d: DestinationItem): Promise<void> {
    this.busyId.set(d.id);
    try {
      await firstValueFrom(this.api.setDestinationActive(d.id, !d.isActive));
      this.res.reload();
    } catch (e) {
      this.toast.show(this.text(e), 'danger');
    } finally {
      this.busyId.set(null);
    }
  }

  protected askDelete(d: DestinationItem): void {
    this.deleting.set(d);
    afterNextRender(() => void this.dialog()?.start(), { injector: this.injector });
  }

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
  }
}
