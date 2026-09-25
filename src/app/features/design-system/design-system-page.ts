import { Component, signal, viewChild } from '@angular/core';
import { code, money, number, qty } from '@core/format/format';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsExpiry } from '@ui/expiry/expiry';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLinesEditor, LinesEditorColumn, LinesEditorRow } from '@ui/lines-editor/lines-editor';
import { AmsMetric } from '@ui/metric/metric';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPermissionMatrix, PermissionMatrixEntry, PermissionMatrixRow } from '@ui/permission-matrix/permission-matrix';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { AmsUseBy } from '@ui/use-by/use-by';
import type { TableColumn } from '@ui/table/table';
import { downloadCsv, rowsToCsv } from '@util/csv';

interface PagedTableDemoRow {
  readonly id: string;
  readonly name: string;
  readonly qty: number;
}

/**
 * G2's proof page — every ui/ component rendered, with a theme toggle so both light and dark can
 * be checked without leaving the page. Not routed behind a permission guard: it's a developer
 * tool, not part of the HR product surface.
 */
@Component({
  selector: 'app-design-system-page',
  imports: [
    AmsButton,
    AmsCard,
    AmsEmpty,
    AmsEntityPicker,
    AmsExpiry,
    AmsField,
    AmsFileDrop,
    AmsIcon,
    AmsLinesEditor,
    AmsMetric,
    AmsPagedTable,
    AmsPermissionMatrix,
    AmsPill,
    AmsReasonDialog,
    AmsStatusFlow,
    AmsUseBy,
  ],
  template: `
    <div style="padding: var(--s6); display: flex; flex-direction: column; gap: var(--s6)">
      <div style="display:flex; align-items:center; gap: var(--s3)">
        <h1 style="font-size:26px">نظام التصميم</h1>
        <ams-button variant="ghost" size="sm" (click)="toggleTheme()">
          {{ theme() === 'dark' ? 'فاتح' : 'داكن' }}
        </ams-button>
      </div>

      <ams-card heading="الأزرار">
        <div style="display:flex; gap: var(--s3); flex-wrap: wrap">
          <ams-button variant="primary">أساسي</ams-button>
          <ams-button variant="secondary">ثانوي</ams-button>
          <ams-button variant="ghost">شبح</ams-button>
          <ams-button variant="danger">خطر</ams-button>
          <ams-button variant="primary" size="sm">صغير</ams-button>
          <ams-button variant="secondary" [icon]="true"><ams-icon name="plus" /></ams-button>
        </div>
      </ams-card>

      <ams-card heading="الشارات">
        <div style="display:flex; gap: var(--s3); flex-wrap: wrap">
          <ams-pill variant="success">نشط</ams-pill>
          <ams-pill variant="accent">معلّق</ams-pill>
          <ams-pill variant="warning">تحذير</ams-pill>
          <ams-pill variant="danger">مرفوض</ams-pill>
          <ams-pill variant="info">معلومة</ams-pill>
          <ams-pill variant="archived">مؤرشف</ams-pill>
        </div>
      </ams-card>

      <ams-card heading="المقاييس">
        <div style="display:grid; grid-template-columns:repeat(4,1fr); gap: var(--s4)">
          <ams-metric label="إجمالي الموظفين" value="128" detail="120 نشط" />
          <ams-metric label="طلبات قيد المراجعة" value="4" detail="تحتاج قرارك" trend="warn" />
        </div>
      </ams-card>

      <ams-card heading="الحقول">
        <div style="display:grid; grid-template-columns:1fr 1fr; gap: var(--s4); max-width: 600px">
          <ams-field label="الاسم بالعربية" placeholder="محمد أحمد" />
          <ams-field label="تاريخ التعيين" kind="date" />
          <ams-field label="القسم" kind="select" [options]="selectDemoOptions" [value]="selectDemoValue()" (valueChange)="selectDemoValue.set($any($event) ?? '')" />
        </div>
      </ams-card>

      <ams-card heading="مصفوفة الصلاحيات (R3 minor — mounted here for both modes/themes/widths without a real employee)">
        <p style="font-size:13px; color:var(--text-2); margin:0 0 var(--s4)">وضع ثلاثي الحالة (H5):</p>
        <ams-permission-matrix
          [catalog]="permissionMatrixDemoCatalog"
          [rows]="permissionMatrixDemoRows"
          mode="tri"
          [explainable]="true"
        />
        <p style="font-size:13px; color:var(--text-2); margin:var(--s5) 0 var(--s4)">وضع منطقي (H4):</p>
        <ams-permission-matrix
          [catalog]="permissionMatrixDemoCatalog"
          [rows]="permissionMatrixDemoRows"
          mode="boolean"
        />
      </ams-card>

      <ams-card heading="الأيقونات">
        <div style="display:flex; gap: var(--s4); flex-wrap: wrap">
          @for (icon of icons; track icon) {
            <ams-icon [name]="icon" [size]="24" />
          }
        </div>
      </ams-card>

      <ams-card heading="حالة فارغة">
        <ams-empty message="لا توجد بيانات لعرضها" />
      </ams-card>

      <!-- M0 — the 9 new shared components, plan §3.5. None of these has a real data-backed
           consumer yet (no module screens exist), so every demo below uses static in-memory data,
           the same way the permission-matrix demo above already does for R3. -->

      <ams-card heading="جدول مقسم إلى صفحات (ams-paged-table)">
        <ams-paged-table
          [columns]="pagedTableColumns"
          [rows]="pagedTableRows()"
          [rowId]="pagedTableRowId"
          [cellText]="pagedTableCellText"
          [page]="pagedTablePage()"
          [pageSize]="pagedTablePageSize()"
          [totalCount]="pagedTableTotalCount"
          (pageChanged)="onPagedTableChange($event)"
        />
      </ams-card>

      <ams-card heading="منتقي كيان (ams-entity-picker)">
        <div style="max-width: 360px">
          <ams-entity-picker
            label="الصنف"
            placeholder="ابحث باسم الصنف…"
            [options]="entityPickerOptions()"
            [selectedLabel]="entityPickerSelectedLabel()"
            (searchChanged)="onEntityPickerSearch($event)"
            [value]="entityPickerValue()"
            (valueChange)="entityPickerValue.set($any($event))"
          />
        </div>
      </ams-card>

      <ams-card heading="محرر أسطر مستند (ams-lines-editor)">
        <ams-lines-editor
          [columns]="linesEditorColumns"
          [rows]="linesEditorRows()"
          [status]="linesEditorStatus()"
          (rowAdded)="onLinesEditorRowAdded()"
          (rowRemoved)="onLinesEditorRowRemoved($event)"
          (quantityChanged)="onLinesEditorQuantityChanged($event)"
        >
          <ng-template amsCellTemplate="product" let-row>{{ row.productName }}</ng-template>
        </ams-lines-editor>
        <div style="margin-top: var(--s3)">
          <ams-button variant="ghost" size="sm" (click)="linesEditorStatus.set(linesEditorStatus() === 'Draft' ? 'Confirmed' : 'Draft')">
            {{ linesEditorStatus() === 'Draft' ? 'تجربة وضع القراءة فقط (Confirmed)' : 'العودة إلى Draft' }}
          </ams-button>
        </div>
      </ams-card>

      <ams-card heading="مربع حوار السبب (ams-reason-dialog)">
        <ams-button (click)="openReasonDialog()">إلغاء بسبب…</ams-button>
        @if (lastReason() !== null) {
          <p style="font-size:13px; color:var(--text-2); margin-top: var(--s3)">آخر نتيجة: {{ lastReason() || 'تم الإلغاء (null)' }}</p>
        }
        <ams-reason-dialog #reasonDialog title="سبب الإلغاء" description="اذكر سبب إلغاء هذا المستند." confirmLabel="إلغاء المستند" />
      </ams-card>

      <ams-card heading="مسار الحالة (ams-status-flow) — و16 حالة مستند">
        <p style="font-size:13px; color:var(--text-2); margin:0 0 var(--s3)">مسار مستند عادي (إيصال استلام):</p>
        <ams-status-flow [steps]="['Draft', 'Confirmed']" current="Confirmed" />
        <p style="font-size:13px; color:var(--text-2); margin:var(--s5) 0 var(--s3)">مسار طلب مواد للمطبخ:</p>
        <ams-status-flow [steps]="['Draft', 'Submitted', 'PartiallyIssued', 'Issued']" current="Submitted" />
        <p style="font-size:13px; color:var(--text-2); margin:var(--s5) 0 var(--s3)">حالة خارج المسار (فرع جانبي):</p>
        <ams-status-flow [steps]="['Draft', 'Confirmed']" current="Cancelled" />
        <p style="font-size:13px; color:var(--text-2); margin:var(--s5) 0 var(--s3)">كل الحالات الـ16 (docStatusPill):</p>
        <div style="display:flex; gap: var(--s3); flex-wrap: wrap">
          @for (status of allDocStatuses; track status) {
            <ams-pill [variant]="statusPillFor(status).variant">{{ statusPillFor(status).label }}</ams-pill>
          }
        </div>
      </ams-card>

      <ams-card heading="رفع ملف إثبات (ams-file-drop)">
        <div style="max-width: 360px">
          <ams-file-drop (fileSelected)="onFileSelected($event)" (cleared)="fileDropResult.set(null)" />
        </div>
        @if (fileDropResult(); as result) {
          <p style="font-size:13px; color:var(--text-2); margin-top: var(--s3)">تم اختيار: {{ result }}</p>
        }
      </ams-card>

      <ams-card heading="العد التنازلي لصلاحية الوجبة (ams-use-by) وانتهاء الصلاحية (ams-expiry)">
        <div style="display:flex; gap: var(--s4); flex-wrap: wrap; align-items: center">
          <ams-use-by [useBy]="useBySoon" />
          <ams-use-by [useBy]="useByWarning" />
          <ams-use-by [useBy]="useByExpired" />
          <ams-expiry [expiryDate]="expiryFar" [expiryWarningDays]="7" />
          <ams-expiry [expiryDate]="expirySoon" [expiryWarningDays]="7" />
          <ams-expiry [expiryDate]="expiryPast" [expiryWarningDays]="7" />
        </div>
      </ams-card>

      <ams-card heading="تنسيقات core/format وتصدير CSV (util/csv)">
        <div style="display:grid; grid-template-columns: repeat(4, 1fr); gap: var(--s4); font-size: 14px">
          <div><b>qty</b><br />{{ formatQtyDemo }}</div>
          <div><b>money</b><br />{{ formatMoneyDemo }}</div>
          <div><b>money (—)</b><br />{{ formatMoneyNullDemo }}</div>
          <div><b>number</b><br />{{ formatNumberDemo }}</div>
          <div><b>code</b><br />{{ formatCodeDemo }}</div>
        </div>
        <div style="margin-top: var(--s4)">
          <ams-button (click)="downloadCsvDemo()">تنزيل CSV تجريبي (UTF-8 BOM)</ams-button>
        </div>
      </ams-card>
    </div>
  `,
})
export class DesignSystemPage {
  protected readonly theme = signal<'light' | 'dark'>('light');

  protected readonly selectDemoOptions: readonly FieldOption[] = [
    { value: '', label: 'بدون قسم' },
    { value: 'a', label: 'الإدارة العامة' },
    { value: 'b', label: 'تقنية المعلومات' },
  ];
  protected readonly selectDemoValue = signal('');

  /** A handful of entries across two modules/entities — enough to exercise grouping, the
   * dangerous marker and the implication link without needing the real 38-row catalog. */
  protected readonly permissionMatrixDemoCatalog: readonly PermissionMatrixEntry[] = [
    { permission: 'Settings.View', module: 'HR', entity: 'Settings', action: 'View', labelAr: 'عرض الإعدادات', isDangerous: false },
    { permission: 'Settings.Update', module: 'HR', entity: 'Settings', action: 'Update', labelAr: 'تعديل الإعدادات', isDangerous: false, impliedBy: 'Settings.View' },
    { permission: 'Identity.Roles.Delete', module: 'Identity', entity: 'Roles', action: 'Delete', labelAr: 'حذف دور', isDangerous: true },
    { permission: 'HR.Employees.AssignPermissions', module: 'HR', entity: 'Employees', action: 'AssignPermissions', labelAr: 'إسناد الصلاحيات', isDangerous: true },
  ];
  protected readonly permissionMatrixDemoRows: ReadonlyMap<string, PermissionMatrixRow> = new Map([
    ['Settings.View', { state: 'inherited', note: 'عبر: HR' }],
    ['Settings.Update', { state: 'granted', dirty: true }],
    ['Identity.Roles.Delete', { state: 'denied' }],
    [
      'HR.Employees.AssignPermissions',
      { state: 'inherited', grantLocked: true, lockedReason: 'لا تملك هذه الصلاحية بنفسك.' },
    ],
  ]);
  protected readonly icons = [
    'dashboard',
    'users',
    'building',
    'calendar',
    'shield',
    'list',
    'settings',
    'search',
    'plus',
    'download',
    'x',
    'chevronL',
    'sliders',
    'menu',
    'trending',
    'file',
    'key',
    'clock',
  ] as const;

  protected toggleTheme(): void {
    const next = this.theme() === 'dark' ? 'light' : 'dark';
    this.theme.set(next);
    document.documentElement.setAttribute('data-theme', next);
  }

  // ─── M0 demo state — ams-paged-table ────────────────────────────────────────────────────────

  private readonly pagedTableAllRows: readonly PagedTableDemoRow[] = Array.from({ length: 47 }, (_, i) => ({
    id: `p${i + 1}`,
    name: `صنف تجريبي ${i + 1}`,
    qty: (i + 1) * 3,
  }));
  protected readonly pagedTableColumns: readonly TableColumn[] = [
    { key: 'name', label: 'الصنف' },
    { key: 'qty', label: 'الكمية', numeric: true },
  ];
  protected readonly pagedTablePage = signal(1);
  protected readonly pagedTablePageSize = signal(20);
  protected readonly pagedTableTotalCount = this.pagedTableAllRows.length;
  protected readonly pagedTableRows = signal<readonly PagedTableDemoRow[]>(this.pagedTableAllRows.slice(0, 20));
  protected readonly pagedTableRowId = (row: PagedTableDemoRow) => row.id;
  protected readonly pagedTableCellText = (row: PagedTableDemoRow, key: string) => (key === 'qty' ? number(row.qty) : row.name);

  protected onPagedTableChange(event: { page: number; pageSize: number }): void {
    this.pagedTablePage.set(event.page);
    this.pagedTablePageSize.set(event.pageSize);
    const start = (event.page - 1) * event.pageSize;
    this.pagedTableRows.set(this.pagedTableAllRows.slice(start, start + event.pageSize));
  }

  // ─── M0 demo state — ams-entity-picker ──────────────────────────────────────────────────────

  private readonly entityPickerCatalog: readonly EntityPickerOption[] = [
    { id: 'p1', label: 'أرز أبيض' },
    { id: 'p2', label: 'عدس أحمر' },
    { id: 'p3', label: 'زيت عباد الشمس' },
    { id: 'p4', label: 'سكر' },
    { id: 'p5', label: 'دقيق' },
  ];
  protected readonly entityPickerValue = signal<string | null>(null);
  protected readonly entityPickerOptions = signal<readonly EntityPickerOption[]>(this.entityPickerCatalog);
  protected readonly entityPickerSelectedLabel = () =>
    this.entityPickerCatalog.find((option) => option.id === this.entityPickerValue())?.label ?? null;

  protected onEntityPickerSearch(text: string): void {
    const needle = text.trim();
    this.entityPickerOptions.set(
      needle ? this.entityPickerCatalog.filter((option) => option.label.includes(needle)) : this.entityPickerCatalog,
    );
  }

  // ─── M0 demo state — ams-lines-editor ───────────────────────────────────────────────────────

  protected readonly linesEditorColumns: readonly LinesEditorColumn[] = [{ key: 'product', label: 'الصنف' }];
  protected readonly linesEditorStatus = signal('Draft');
  protected readonly linesEditorRows = signal<readonly (LinesEditorRow & { productName: string })[]>([
    { id: 'l1', productName: 'أرز أبيض', quantity: 10, allowsFractions: false },
    { id: 'l2', productName: 'زيت عباد الشمس', quantity: 4.5, allowsFractions: true },
  ]);
  private nextLineId = 3;

  protected onLinesEditorRowAdded(): void {
    this.linesEditorRows.update((rows) => [
      ...rows,
      { id: `l${this.nextLineId++}`, productName: 'صنف جديد', quantity: null, allowsFractions: true },
    ]);
  }

  protected onLinesEditorRowRemoved(id: string): void {
    this.linesEditorRows.update((rows) => rows.filter((row) => row.id !== id));
  }

  protected onLinesEditorQuantityChanged(change: { id: string; quantity: number | null }): void {
    this.linesEditorRows.update((rows) => rows.map((row) => (row.id === change.id ? { ...row, quantity: change.quantity } : row)));
  }

  // ─── M0 demo state — ams-reason-dialog ──────────────────────────────────────────────────────

  private readonly reasonDialog = viewChild.required<AmsReasonDialog>('reasonDialog');
  protected readonly lastReason = signal<string | null | undefined>(undefined);

  protected async openReasonDialog(): Promise<void> {
    const reason = await this.reasonDialog().request();
    this.lastReason.set(reason);
  }

  // ─── M0 demo state — ams-status-flow / docStatusPill ────────────────────────────────────────

  protected readonly allDocStatuses = [
    'Draft',
    'Confirmed',
    'Cancelled',
    'Dispatched',
    'Received',
    'Pending',
    'Submitted',
    'PartiallyIssued',
    'Issued',
    'Rejected',
    'Closed',
    'Produced',
    'Approved',
    'Active',
    'Paused',
    'Completed',
  ] as const;
  protected readonly statusPillFor = docStatusPill;

  // ─── M0 demo state — ams-file-drop ──────────────────────────────────────────────────────────

  protected readonly fileDropResult = signal<string | null>(null);

  protected onFileSelected(file: File): void {
    this.fileDropResult.set(`${file.name} (${Math.round(file.size / 1024)} KB)`);
  }

  // ─── M0 demo state — ams-use-by / ams-expiry ────────────────────────────────────────────────

  protected readonly useBySoon = new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString();
  protected readonly useByWarning = new Date(Date.now() + 45 * 60 * 1000).toISOString();
  protected readonly useByExpired = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  protected readonly expiryFar = addDaysToToday(30);
  protected readonly expirySoon = addDaysToToday(3);
  protected readonly expiryPast = addDaysToToday(-2);

  // ─── M0 demo state — core/format + util/csv ─────────────────────────────────────────────────

  protected readonly formatQtyDemo = qty(4.5, 'كجم');
  protected readonly formatMoneyDemo = money(1234.5);
  protected readonly formatMoneyNullDemo = money(null);
  protected readonly formatNumberDemo = number(12345.678);
  protected readonly formatCodeDemo = code('RCV_000087');

  protected downloadCsvDemo(): void {
    const csv = rowsToCsv(this.pagedTableAllRows.slice(0, 5), [
      { header: 'المعرّف', value: (row) => row.id },
      { header: 'الصنف', value: (row) => row.name },
      { header: 'الكمية', value: (row) => row.qty },
    ]);
    downloadCsv('design-system-demo.csv', csv);
  }
}

function addDaysToToday(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
