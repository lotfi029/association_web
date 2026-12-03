import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { ProductionRequestSummary, SeasonSummary } from '@data/kitchen/models/kv2.model';
import { ActiveSeasonStore } from '@data/reference/active-season.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { formatDateOnly, todayCairo } from '@util/date';
import { ENUM_LABELS } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenWriteGate } from '../shared/kitchen-write-gate';
import { SeasonBanner } from '../shared/season-banner';
import { KitchenListShell, countBy, matchesSearch, statusChips } from '../shared/kitchen-list-shell';
import { LineInput, lineDraftError, lineDraftName, type LineDraft } from './line-input';
import { KitchenRecordWindow } from '../shared/kitchen-record-window';
import { ProductionRequestPage } from './production-request-page';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الطلب', stackRole: 'main' },
  { key: 'code', label: 'الرقم' },
  { key: 'date', label: 'التاريخ' },
  { key: 'kitchen', label: 'المطبخ · الموسم' },
  { key: 'sponsor', label: 'الراعي' },
  { key: 'lines', label: 'البنود', numeric: true },
  { key: 'planned', label: 'مطلوب', numeric: true },
  { key: 'produced', label: 'منتج', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

const emptyLine = (): LineDraft => ({ mealId: null, servings: null, plannedDate: todayCairo() });

/**
 * KW3 (BRD §9 PQ-1/PQ-2/PQ-8, prototype `reqs`): production requests of the header kitchen - filters (season, status),
 * client paging (the API answers the whole list), a row opens `/kitchen/requests/:id`. «طلب إنتاج» (`?new=1`,
 * `Kitchen.Production.Create`, the write gate) is the quick window: kitchen, then one or more lines (meal, servings,
 * date); sponsor, dates, notes and the operational plan per line under «المزيد من التفاصيل». The season is the kitchen's
 * Active one (the API refuses a request without one).
 */
@Component({
  selector: 'app-kitchen-production-requests-list',
  imports: [KitchenRecordWindow, ProductionRequestPage, 
    AmsButton,
    AmsEmpty,
    AmsField,
    AmsPagedTable,
    AmsPill,
    AmsQuickCreate,
    AmsSupplierLookupPicker,
    AmsCellTemplateDirective,
    LineInput,
    SeasonBanner,
    KitchenListShell,
  ],
  template: `
    <div class="pagehead">
      <div>
        <h1>طلبات الإنتاج</h1>
        <p>المستند الأساسي: عدة وجبات بكمية لكل منها. المطبخ والموسم إلزاميان؛ الراعي على الطلب وبنوده.</p>
      </div>
      @if (canCreate()) {
        <div class="pagehead__actions">
          <ams-button variant="primary" data-testid="request-new" (click)="startCreate()">+ طلب إنتاج</ams-button>
        </div>
      }
    </div>
    <app-season-banner />
    <app-kitchen-list-shell
      testId="requests"
      searchPlaceholder="ابحث باسم الطلب أو رقمه أو الراعي"
      [(search)]="search"
      [chips]="chips()"
      [(chip)]="chip"
      [hasFilters]="canSeasons()"
      [filtersChosen]="seasonId() ? 1 : 0"
      [total]="filtered().length"
      unit="طلب"
      (cleared)="seasonId.set(null)"
    >
      <div shellFilters>
        @if (canSeasons()) {
          <ams-field kind="select" label="الموسم" [options]="seasonOptions()" emptyLabel="كل المواسم" [value]="seasonId()" (valueChange)="seasonId.set($any($event))" />
        }
      </div>
      @if (requests.isLoading() && !requests.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (requests.error()) {
        <p class="error" role="alert">تعذّر تحميل الطلبات. <button type="button" class="linklike" (click)="requests.reload()">إعادة المحاولة</button></p>
      } @else if (filtered().length === 0) {
        <ams-empty [message]="rows().length ? 'لا نتائج لهذه الفلاتر.' : 'لا توجد طلبات إنتاج.'" />
      } @else {
        <ams-paged-table
          label="طلبات الإنتاج"
          [stack]="true"
          [customizable]="false"
          [columns]="columns"
          [rows]="page().rows"
          [page]="paging.page()"
          [pageSize]="paging.pageSize()"
          [totalCount]="page().totalCount"
          (pageChanged)="paging.changed($event)"
          [rowId]="rowId"
          [cellText]="cellText"
          (rowClicked)="openRecord($event.id)"
        >
          <ng-template amsCellTemplate="number" let-row><strong>{{ row.nameAr || '—' }}</strong></ng-template>
          <ng-template amsCellTemplate="code" let-row><span dir="ltr" class="muted">{{ row.number }}</span></ng-template>
          <ng-template amsCellTemplate="status" let-row>
            @let p = pill(row.status);
            <ams-pill [variant]="p.variant">{{ p.label }}</ams-pill>
          </ng-template>
        </ams-paged-table>
      }
    </app-kitchen-list-shell>

    <ams-quick-create [(open)]="createOpen" [(detailed)]="detailed" title="طلب إنتاج جديد" [busy]="busy()" [showMore]="true" testId="request-create" (saved)="submit()">
      <ams-field
        kind="text"
        label="اسم الطلب"
        data-testid="request-name"
        [placeholder]="(kitchenName() ?? 'المطبخ') + ' — التاريخ'"
        hint="اسم يعرفه الناس، مثل «إفطار رمضان - الأسبوع الأول». يُترك فارغًا فيُسمّى باسم المطبخ والتاريخ."
        [value]="nameAr()"
        (valueChange)="nameAr.set($any($event) ?? '')"
      />
      @if (!headerKitchen()) {
        <ams-field kind="select" label="المطبخ" [options]="kitchenOptions()" [value]="kitchenId()" (valueChange)="kitchenId.set($any($event))" />
      }
      @if (kitchenId() && !season()) {
        <p class="error">لا يوجد موسم نشط لهذا المطبخ - لا يُنشأ طلب إنتاج.</p>
      } @else if (season(); as s) {
        <p class="muted">الموسم: {{ s.nameAr }}</p>
      }
      @for (line of lines(); track $index; let i = $index) {
        <div class="row">
          <app-kitchen-line-input [value]="line" (valueChange)="setLine(i, $event)" />
          @if (lines().length > 1) {
            <ams-button variant="ghost" (click)="removeLine(i)">حذف البند</ams-button>
          }
        </div>
      }
      <ams-button variant="secondary" (click)="addLine()">+ بند</ams-button>
      @if (error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
      <div qcDetails class="rows">
        <ams-supplier-lookup-picker label="المورد (اختياري)" type="Vendor" [search]="searchSuppliers" [selectedLabel]="supplierLabel()" [value]="supplierId()" (valueChange)="supplierId.set($event)" />
        <ams-supplier-lookup-picker label="الراعي (اختياري)" [search]="searchSuppliers" [selectedLabel]="sponsorLabel()" [value]="sponsorId()" (valueChange)="sponsorId.set($event)" />
        <div class="formgrid">
          <ams-field kind="date" label="تاريخ الطلب" [value]="requestedOn()" (valueChange)="requestedOn.set($any($event))" />
          <span></span>
          <ams-field kind="date" label="فترة الإنتاج من (اختياري)" [value]="periodFrom()" (valueChange)="periodFrom.set($any($event))" />
          <ams-field kind="date" label="إلى (اختياري)" [value]="periodTo()" (valueChange)="periodTo.set($any($event))" />
        </div>
        <ams-field kind="textarea" label="الوصف (اختياري)" [value]="notes()" (valueChange)="notes.set($any($event) ?? '')" />
      </div>
    </ams-quick-create>
    <app-kitchen-record-window [recordId]="openId()" title="طلب الإنتاج" route="/kitchen/requests" (closed)="closeRecord()">
      @if (openId(); as rid) {
        <app-kitchen-production-request-page [recordId]="rid" (left)="closeRecord()" />
      }
    </app-kitchen-record-window>
  `,
  styleUrl: '../lines/kitchen-page.scss',
})
export class ProductionRequestsList {
  /** K-R3 (record A): the row opened in its floating window. */
  protected readonly openId = signal<string | null>(null);
  protected openRecord(id: string): void {
    this.openId.set(id);
  }
  protected closeRecord(): void {
    this.openId.set(null);
    this.requests.reload();
  }
  private readonly api = inject(KitchenProductionApiService);
  private readonly scope = inject(ScopeStore);
  private readonly seasons = inject(ActiveSeasonStore);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  private readonly gate = inject(KitchenWriteGate);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  protected readonly columns = COLUMNS;
  protected readonly seasonId = signal<string | null>(null);
  protected readonly search = signal('');
  protected readonly chip = signal('all');

  protected readonly canSeasons = computed(() => this.permissions.has(KitchenPermissions.Seasons.View));
  private readonly seasonList = safeHttpResource<readonly SeasonSummary[]>(() => {
    if (!this.canSeasons()) return undefined;
    const kitchenId = this.scope.selectedKitchenId();
    const params: Record<string, string> = kitchenId ? { kitchenId } : {};
    return { url: '/api/kitchen/seasons', params };
  });
  protected readonly seasonOptions = computed<readonly FieldOption[]>(() => (this.seasonList.value() ?? []).map((s) => ({ value: s.id, label: s.nameAr })));

  protected readonly requests = safeHttpResource<readonly ProductionRequestSummary[]>(() => {
    const params: Record<string, string> = {};
    const kitchenId = this.scope.selectedKitchenId();
    if (kitchenId) params['kitchenId'] = kitchenId;
    if (this.seasonId()) params['seasonId'] = this.seasonId()!;
    return { url: '/api/kitchen/production-requests', params };
  });
  protected readonly rows = computed(() => this.requests.value() ?? []);
  protected readonly filtered = computed(() =>
    this.rows().filter(
      (r) =>
        (this.chip() === 'all' || r.status === this.chip()) &&
        matchesSearch(this.search(), r.number, r.nameAr, r.sponsorSupplierId ? this.reference.suppliers().get(r.sponsorSupplierId)?.nameAr : null),
    ),
  );
  protected readonly chips = computed(() =>
    statusChips(Object.keys(ENUM_LABELS.kitchenRequestStatus), ENUM_LABELS.kitchenRequestStatus, this.requests.hasValue() ? countBy(this.rows(), (r) => r.status) : null, this.chip()),
  );
  protected readonly paging = new PagingQuery(() => [this.scope.selectedKitchenId(), this.seasonId(), this.chip(), this.search()], { total: () => this.filtered().length });
  protected readonly page = computed(() => clientPage(this.filtered(), this.paging.page(), this.paging.pageSize()));

  protected readonly rowId = (r: ProductionRequestSummary) => r.id;
  protected readonly cellText = (r: ProductionRequestSummary, key: string): string => {
    switch (key) {
      case 'number':
        return r.nameAr || '—';
      case 'code':
        return r.number;
      case 'date':
        return formatDateOnly(r.requestedOn);
      case 'kitchen':
        return `${r.kitchenNameAr ?? '—'} · ${r.seasonNameAr ?? '—'}`;
      case 'sponsor':
        return r.sponsorSupplierId ? (this.reference.suppliers().get(r.sponsorSupplierId)?.nameAr ?? '—') : 'بلا راعٍ';
      case 'lines':
        return number(r.lineCount);
      case 'planned':
        return number(r.plannedServings);
      case 'produced':
        return number(r.producedServings);
      case 'status':
        return kitchenPill('kitchenRequestStatus', r.status).label;
      default:
        return '';
    }
  };

  constructor() {
    effect(() => {
      const ids = this.rows().map((r) => r.sponsorSupplierId).filter((x): x is string => !!x);
      if (ids.length) this.reference.resolveSuppliers(ids);
    });
    openOnNewParam(() => this.canCreate(), () => true, () => this.startCreate());
  }

  protected pill(status: string) {
    return kitchenPill('kitchenRequestStatus', status);
  }

  // ─── create ─────────────────────────────────────────────────────────────────────────────────
  protected readonly canCreate = computed(() => this.permissions.has(KitchenPermissions.Production.Create) && this.gate.canCreate());
  protected readonly headerKitchen = computed(() => this.scope.selectedKitchenId());
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scope.kitchenScope().kitchens.filter((k) => k.isActive).map((k) => ({ value: k.id, label: k.nameAr })),
  );
  protected readonly createOpen = signal(false);
  protected readonly detailed = signal(false);
  protected readonly kitchenId = signal<string | null>(null);
  protected readonly season = computed(() => this.seasons.of(this.kitchenId()) ?? null);
  protected readonly lines = signal<readonly LineDraft[]>([emptyLine()]);
  protected readonly sponsorId = signal<string | null>(null);
  protected readonly supplierId = signal<string | null>(null);
  protected readonly supplierLabel = computed(() => {
    const id = this.supplierId();
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? null) : null;
  });
  protected readonly requestedOn = signal<string | null>(todayCairo());
  protected readonly periodFrom = signal<string | null>(null);
  protected readonly periodTo = signal<string | null>(null);
  protected readonly notes = signal('');
  protected readonly nameAr = signal('');
  protected readonly kitchenName = computed(() => this.scope.kitchenScope().kitchens.find((k) => k.id === this.kitchenId())?.nameAr ?? null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly searchSuppliers = this.reference.searchSuppliers;
  protected readonly sponsorLabel = computed(() => {
    const id = this.sponsorId();
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? null) : null;
  });

  protected startCreate(): void {
    this.kitchenId.set(this.headerKitchen());
    this.lines.set([emptyLine()]);
    this.sponsorId.set(null);
    this.supplierId.set(null);
    this.requestedOn.set(todayCairo());
    this.periodFrom.set(null);
    this.periodTo.set(null);
    this.notes.set('');
    this.nameAr.set('');
    this.error.set(null);
    this.createOpen.set(true);
  }
  protected setLine(index: number, value: LineDraft): void {
    this.lines.update((ls) => ls.map((l, i) => (i === index ? value : l)));
  }
  protected addLine(): void {
    this.lines.update((ls) => [...ls, emptyLine()]);
  }
  protected removeLine(index: number): void {
    this.lines.update((ls) => ls.filter((_, i) => i !== index));
  }

  protected async submit(): Promise<void> {
    const kitchenId = this.kitchenId();
    if (!kitchenId) return this.error.set('اختر المطبخ.');
    for (const l of this.lines()) {
      const e = lineDraftError(l);
      if (e) return this.error.set(e);
    }
    const from = this.periodFrom();
    const to = this.periodTo();
    if (this.nameAr().trim().length > 120) return this.error.set('اسم الطلب لا يزيد عن 120 حرفًا.');
    if (from && to && to < from) return this.error.set('نهاية فترة الإنتاج يجب أن تكون في يوم بدايتها أو بعده.');
    this.busy.set(true);
    this.error.set(null);
    try {
      const sponsor = this.sponsorId();
      const { id } = await firstValueFrom(
        this.api.createRequest({
          kitchenId,
          seasonId: this.season()?.id ?? null,
          sponsorSupplierId: sponsor,
          supplierId: this.supplierId(),
          requestedOn: this.requestedOn(),
          periodFrom: from,
          periodTo: to,
          responsibleEmployeeId: null,
          notes: this.notes().trim() || null,
          nameAr: this.nameAr().trim() || null,
          lines: this.lines().map((l) => ({
            mealId: l.mealId!,
            servings: l.servings!,
            plannedDate: l.plannedDate!,
            sponsorSupplierId: sponsor,
            recipeVersionId: null,
            nameAr: lineDraftName(l),
          })),
        }),
      );
      this.toast.show('أُنشئ طلب الإنتاج.', 'success');
      this.createOpen.set(false);
      this.openId.set(id);
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر إنشاء الطلب.');
    } finally {
      this.busy.set(false);
    }
  }
}
