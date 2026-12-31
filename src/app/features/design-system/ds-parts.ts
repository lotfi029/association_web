import { Component, computed, inject, signal } from '@angular/core';
import { AmsActionTiles, ActionTile } from '@ui/action-tiles/action-tiles';
import { AmsButton } from '@ui/button/button';
import { AmsCheckList } from '@ui/check-list/check-list';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsDate } from '@ui/date/date';
import { AmsEffectBox } from '@ui/effect-box/effect-box';
import { AmsEntryRow } from '@ui/entry-row/entry-row';
import { AmsFacetChips } from '@ui/facet-panel/facet-chips';
import { AmsFacetPanel } from '@ui/facet-panel/facet-panel';
import { FacetGroup, FacetSelection } from '@ui/facet-panel/facet.model';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsField } from '@ui/field/field';
import { AmsFigureRow, type RowFigure } from '@ui/figure-row/figure-row';
import { AmsFundNote } from '@ui/fund-note/fund-note';
import { AmsFundPicker } from '@ui/fund-picker/fund-picker';
import { AmsFundOffer, type FundOfferShort } from '@ui/fund-offer/fund-offer';
import { AmsKpiRow, KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsMenuButton, MenuItem } from '@ui/menu-button/menu-button';
import { AmsNeedChips } from '@ui/need-chips/need-chips';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager, PageChange } from '@ui/pager/pager';
import { AmsPhoneFilters } from '@ui/phone-filters/phone-filters';
import { AmsPill } from '@ui/pill/pill';
import { AmsPinButton } from '@ui/pin-button/pin-button';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { AmsReceiveRows, ReceiveRow } from '@ui/receive-rows/receive-rows';
import { AmsReportShell } from '@ui/report-shell/report-shell';
import { ReportCellVm, ReportQueryState, ReportSortVm, ReportViewModel } from '@ui/report-shell/report-view-model';
import { AmsSavedViews, SavedView } from '@ui/saved-views/saved-views';
import { AmsChoiceCards } from '@ui/choice-cards/choice-cards';
import { AmsFilterChips } from '@ui/filter-chips/filter-chips';
import { AmsSegmented } from '@ui/segmented/segmented';
import { AmsSupplierLookupPicker, SupplierLookupOption, SupplierLookupQuery } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { AmsSelectionBar } from '@ui/selection-bar/selection-bar';
import { AmsSwitch } from '@ui/switch/switch';
import { AmsCellTemplateDirective, AmsTable, TableColumn, TableSort } from '@ui/table/table';
import { AmsToast } from '@ui/toast/toast';
import { sortRows } from '@util/sort-rows';
import { ToastBus } from '@util/toast-bus';

interface Row {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  readonly qty: string;
  readonly low: boolean;
}

const sortValue = (row: unknown, key: string): string | number => {
  const r = row as Row;
  return key === 'qty' ? Number(r.qty) : key === 'state' ? (r.low ? 'تحت الحد' : 'متوفر') : r.name;
};

/** The rows of the report of several pages, and how many it shows at first. */
const PAGED_FIT = 3;
const PAGED_ROWS: readonly Row[] = [
  { id: '1', name: 'عدس أصفر', code: 'A-101', qty: '18', low: true },
  { id: '2', name: 'سكر', code: 'A-102', qty: '120', low: false },
  { id: '3', name: 'أرز', code: 'A-103', qty: '75', low: false },
  { id: '4', name: 'زيت', code: 'A-104', qty: '9', low: true },
  { id: '5', name: 'فول', code: 'A-105', qty: '60', low: false },
];

const SUPPLIERS: readonly SupplierLookupOption[] = [
  { id: 's1', nameAr: 'مورد الحبوب', supplierType: 'Vendor', isActive: true },
  { id: 's2', nameAr: 'مورد الجملة', supplierType: 'Vendor', isActive: true },
];

/** DS: the shared parts that are not a window - choices, filters, figures, tables and the report frame - with sample data. */
@Component({
  selector: 'app-ds-parts',
  imports: [
    AmsActionTiles,
    AmsButton,
    AmsCellTemplateDirective,
    AmsCheckList,
    AmsContactLinks,
    AmsDate,
    AmsDateRange,
    AmsEffectBox,
    AmsEntryRow,
    AmsFacetChips,
    AmsFacetPanel,
    AmsField,
    AmsFilterChips,
    AmsFundNote,
    AmsFundOffer,
    AmsFundPicker,
    AmsFigureRow,
    AmsKpiRow,
    AmsMenuButton,
    AmsNeedChips,
    AmsPageFrame,
    AmsPager,
    AmsPhoneFilters,
    AmsPill,
    AmsSelectionBar,
    AmsPinButton,
    AmsPrintPage,
    AmsReceiveRows,
    AmsReportShell,
    AmsSavedViews,
    AmsChoiceCards,
    AmsSegmented,
    AmsSupplierLookupPicker,
    AmsSwitch,
    AmsTable,
    AmsToast,
  ],
  host: { style: 'display: contents' },
  styleUrl: './ds-demos.scss',
  template: `
    <section class="panel" data-testid="ds-choices">
      <h2>الاختيار والتاريخ</h2>
      <ams-segmented label="العرض" [options]="segments" [(value)]="segment" />
      <ams-filter-chips label="تصفية القائمة" [chips]="chips()" (pressed)="chosenChip.set(chosenChip() === $event ? '' : $event)" />
      <ams-choice-cards label="طريقة الاستلام" [options]="ways" [(value)]="way" />
      <ams-check-list label="أيام التوزيع" [options]="days" [(value)]="chosenDays" />
      <p>القائمة القصيرة في نافذة يظهر أولها، والباقي مع «عرض المزيد»، ورقم الجهاز لا ينقسم.</p>
      <ams-check-list label="الأجهزة" [options]="devices" [first]="2" [(value)]="chosenDevices" />
      <p>والتي قد تبلغ المئات يظهر منها عدد قليل مع ما اخترته، والبحث يصل إلى الباقي. والخيار المثبّت لا يُزال.</p>
      <ams-check-list label="السمات" [options]="traits" [atOnce]="3" [(value)]="chosenTraits" />
      <p>قائمة طويلة في نافذة تظهر كلها والنافذة وحدها تتحرك، وما اخترته يبقى في أسفلها. والخطأ تحتها.</p>
      <ams-check-list label="الصلاحيات" [options]="powers" [whole]="true" error="اختر صلاحية واحدة على الأقل." [(value)]="chosenPowers" />
      <ams-field label="تاريخ الاستلام" kind="date" [value]="day()" (valueChange)="day.set('' + ($event ?? ''))" />
      <div class="ds-demo__row"><ams-date-range [(from)]="from" [(to)]="to" /></div>
      <ams-supplier-lookup-picker label="المورد" [search]="findSupplier" [(value)]="supplier" />
      <p>ما يسري فور الضغط، دون «حفظ».</p>
      <div class="ds-demo__row"><ams-switch aria-label="وصول الإشعار" [on]="reaches()" (turned)="reaches.set($event)" /></div>
    </section>

    <section class="panel" data-testid="ds-sign-in-fields">
      <h2>حقول الدخول</h2>
      <ams-field label="اسم المستخدم" icon="user" autocomplete="off" />
      <ams-field label="الرقم السري" kind="password" icon="lock" autocomplete="off" hint="زر العين يُظهر المكتوب، وتظهر ملاحظة إذا كان زر الحروف الكبيرة مفعّلًا." />
      <p id="ds-refusal">رسالة واحدة عن أكثر من حقل: يُعلَّم الحقل وتُقرأ الرسالة معه.</p>
      <ams-field label="حقل مرفوض" icon="user" invalidBy="ds-refusal" />
    </section>

    <section class="panel" data-testid="ds-filters">
      <h2>التصفية والقوائم الجاهزة</h2>
      <ams-saved-views [views]="views" [counts]="{ all: 8, low: 3 }" current="" />
      <ams-facet-chips [groups]="facets" [selected]="chosen()" (selectedChange)="chosen.set($event)" />
      <ams-facet-panel [groups]="facets" [selected]="chosen()" [counts]="facetCounts" (selectedChange)="chosen.set($event)" />
      <ams-phone-filters><ams-field label="القسم" kind="select" [options]="groups" value="" /></ams-phone-filters>
    </section>

    <section class="panel panel--wide" data-testid="ds-table">
      <h2>الجدول والترقيم</h2>
      <ams-selection-bar [count]="2"><ams-button variant="secondary">تصدير</ams-button></ams-selection-bar>
      <ams-table label="أصناف للتجربة" [interactiveRows]="false" [columns]="columns" [rows]="sorted()" [rowId]="rowId" [cellText]="cellText" [sort]="sort()" (sortChanged)="sortTable($event)">
        <ng-template amsCellTemplate="state" let-row>
          <ams-pill [variant]="row.low ? 'warning' : 'success'">{{ row.low ? 'تحت الحد' : 'متوفر' }}</ams-pill>
        </ng-template>
      </ams-table>
      <ams-pager [page]="page()" [pageSize]="20" [totalCount]="47" (pageChanged)="page.set($event.page)" />
      <ams-pager
        label="ترقيم صفحات تقرير"
        [page]="rowsPage().page"
        [pageSize]="rowsPage().pageSize || 12"
        [totalCount]="248"
        [maxSize]="500"
        [fitSize]="12"
        [fitting]="rowsPage().pageSize === 0"
        (pageChanged)="rowsPage.set($event)"
      />
    </section>

    <section class="panel panel--wide" data-testid="ds-entry-row">
      <h2>الكتابة في الصفوف</h2>
      <ams-entry-row name="عدس أصفر" note="المخطط 5 كجم · المتاح 8 كجم">
        <ams-field label="المستهلك" kind="number" [value]="5" />
        <ams-field label="الهدر" kind="number" [value]="0" />
      </ams-entry-row>
    </section>

    <section class="panel panel--wide" data-testid="ds-receive-rows">
      <h2>الاستلام في الصفوف</h2>
      <ams-receive-rows #receipt [rows]="arriving" [number]="asText" [money]="asMoney" />
      <div class="ds-demo__row"><ams-button variant="primary" (click)="receipt.read() && toast.show('تم الاستلام.', 'success')">استلام</ams-button></div>
    </section>

    <section class="panel panel--wide" data-testid="ds-figures">
      <h2>الأفعال والأثر</h2>
      <ams-action-tiles [tiles]="tiles" (picked)="toast.show('اخترت: ' + $event)" />
      <ams-kpi-row [items]="kpis" />
      <ams-figure-row label="أرقام في سطر واحد" [figures]="rowFigures" />

      <ams-effect-box sentence="سيُصرف المبلغ من الخزينة." [figures]="effect" />
      <ams-fund-note [fund]="fund" [money]="asMoney" />
      <ams-fund-note [fund]="shortFund" [money]="asMoney" />
      <ams-fund-offer [short]="fundOffer" [money]="asMoney" />
      <ams-fund-picker [funds]="pickFunds" [value]="pickedFund()" (valueChange)="pickedFund.set($event)" />
    </section>

    <section class="panel" data-testid="ds-small">
      <h2>أجزاء صغيرة</h2>
      <div class="ds-demo__row">
        <ams-menu-button label="مستند جديد" [items]="menu" (selected)="toast.show('اخترت: ' + $event)" />
        <ams-button (click)="toast.show('تم الحفظ.', 'success')">إظهار رسالة</ams-button>
      </div>
      <div class="ds-demo__row"><ams-contact-links phone="01000000000" name="اسم للتجربة" /></div>
      <div class="ds-demo__row"><ams-need-chips [needs]="needs" /></div>
      <div class="ds-demo__row">دفتر حركة المخزون <ams-pin-button name="دفتر حركة المخزون" [on]="pinned()" (toggled)="pinned.set(!pinned())" /></div>
      <div class="ds-demo__row">قائمة مكتملة <ams-pin-button name="الأرصدة" [on]="false" [disabled]="true" note="الحد 5 صفحات" /></div>
      <p>تاريخ: <ams-date value="2026-12-23" /></p>
      <ams-toast />
    </section>

    <section class="panel" data-testid="ds-print">
      <h2>صفحة الطباعة</h2>
      <ams-print-page title="إذن صرف" subtitle="للتجربة" [signatures]="['المستلم']" [signers]="['سلَّم', 'استلم']">
        <p>يظهر المحتوى هنا كما هو. الترويسة والتوقيعات تظهر على الورق فقط.</p>
      </ams-print-page>
    </section>

    <section class="panel panel--wide" data-testid="ds-report">
      <h2>إطار التقرير</h2>
      <ams-report-shell [vm]="report" [query]="reportQuery" status="ready" moduleId="inventory" moduleLabel="المخزون" icon="box" [embedded]="true">
        <ams-segmented reportPeriod label="الفترة" [options]="periods" [value]="period()" (valueChange)="period.set($event)" />
      </ams-report-shell>
    </section>

    <section class="panel panel--wide ds-demo__framed" data-testid="ds-frame-report">
      <h2>تقرير على الإطار</h2>
      <p>الاسم والأزرار والتصفية وعناوين الأعمدة ثابتة، والصفوف وحدها تتحرك.</p>
      <div class="ds-demo__window">
        <ams-page-frame>
          <ams-report-shell [vm]="report" [query]="reportQuery" status="ready" moduleId="inventory" moduleLabel="المخزون" icon="box" />
        </ams-page-frame>
      </div>
    </section>

    <section class="panel panel--wide" data-testid="ds-report-paged">
      <h2>تقرير بصفحات</h2>
      <ams-report-shell [vm]="pagedReport()" [query]="pagedQuery" status="ready" moduleId="inventory" moduleLabel="المخزون" icon="box" [embedded]="true" />
    </section>
  `,
})
export class DsParts {
  protected readonly toast = inject(ToastBus);

  protected readonly fund = { fundNameAr: 'الزكاة', balance: 1200, waiting: 300, missing: 0, enough: true };
  protected readonly fundOffer: FundOfferShort = {
    fundName: 'صندوق المطبخ', has: 300, needed: 1000, missing: 700, after: -700, canTakeRest: true, canGoBelowZero: true, reason: null,
    generalName: 'صندوق الخير العام', generalHas: 5000, generalAfter: 4300, generalBelowZero: false,
  };
  protected readonly pickFunds = [
    { id: 'gen', nameAr: 'صندوق الخير العام', isActive: true, parentFundId: null, balance: 5000 },
    { id: 'spo', nameAr: 'صندوق الكفالات', isActive: true, parentFundId: null, balance: 0 },
    { id: 'a', nameAr: 'كفالة أيتام', isActive: true, parentFundId: 'spo', balance: 650 },
  ];
  protected readonly pickedFund = signal<string | null>('a');
  protected readonly shortFund = { ...this.fund, missing: 450, enough: false };

  protected readonly chosenChip = signal('unread');
  protected readonly chips = computed(() =>
    [{ id: 'unread', label: 'غير مقروء (3)' }, { id: 'stock', label: 'المخزون' }, { id: 'kitchen', label: 'المطبخ' }].map((c) => ({ ...c, on: c.id === this.chosenChip() })),
  );
  protected readonly segments = [
    { value: 'all', label: 'الكل', count: 8 },
    { value: 'low', label: 'تحت الحد', count: 3 },
  ];
  protected readonly segment = signal('all');
  protected readonly ways = [
    { value: 'store', label: 'من المخزن', description: 'يحضر المستلم بنفسه ومعه بطاقته.' },
    { value: 'home', label: 'في المنزل', description: 'يوصّله المندوب خلال يومين.' },
  ];
  protected readonly way = signal('store');
  protected readonly pinned = signal(false);
  protected readonly days = [
    { value: 'sat', label: 'السبت' },
    { value: 'tue', label: 'الثلاثاء' },
    { value: 'thu', label: 'الخميس' },
  ];
  protected readonly chosenDays = signal<readonly string[]>(['tue']);
  protected readonly devices = [
    { value: '1', label: 'كرسي متحرك', codes: ['AST_000001', 'SN-2041'], note: 'جيد' },
    { value: '2', label: 'سرير طبي', codes: ['AST_000002'], note: 'تالف', disabled: true, mark: 'لا يُعار' },
    { value: '3', label: 'عكاز', codes: ['AST_000003'], note: 'جديد' },
  ];
  protected readonly chosenDevices = signal<readonly string[]>(['1']);
  protected readonly traits = [
    { value: 'size', label: 'المقاس', note: 'تستخدمه أصناف فرعية', locked: true },
    { value: 'color', label: 'اللون', note: '6 قيم' },
    { value: 'cloth', label: 'القماش', note: '4 قيم' },
    { value: 'season', label: 'الموسم', note: 'قيمتان' },
    { value: 'age', label: 'العمر', note: '5 قيم' },
  ];
  protected readonly chosenTraits = signal<readonly string[]>(['size']);
  protected readonly powers = [
    { value: 'view', label: 'عرض الأرصدة', note: 'المخزون' },
    { value: 'reverse', label: 'عكس حركة', note: 'الحسابات', mark: 'حساسة' },
  ];
  protected readonly chosenPowers = signal<readonly string[]>([]);
  protected readonly day = signal('2026-12-23');
  protected readonly from = signal('2026-12-01');
  protected readonly to = signal('2026-12-23');
  protected readonly supplier = signal<string | null>(null);
  protected readonly reaches = signal(true);
  protected readonly findSupplier = (q: SupplierLookupQuery): Promise<readonly SupplierLookupOption[]> =>
    Promise.resolve(SUPPLIERS.filter((s) => s.nameAr.includes(q.search.trim())));

  protected readonly views: readonly SavedView[] = [
    { id: 'all', label: 'كل الأصناف', query: '' },
    { id: 'low', label: 'تحت الحد', query: 'low=1' },
  ];
  protected readonly facets: readonly FacetGroup[] = [
    { key: 'group', label: 'القسم', options: [{ value: 'grain', label: 'بقوليات وحبوب' }, { value: 'oil', label: 'زيوت وسكر' }] },
  ];
  protected readonly facetCounts = { group: { grain: 5, oil: 3 } };
  protected readonly chosen = signal<FacetSelection>({ group: ['grain'] });
  protected readonly groups = [
    { value: '', label: 'كل الأقسام' },
    { value: 'grain', label: 'بقوليات وحبوب' },
  ];

  protected readonly columns: readonly TableColumn[] = [
    { key: 'name', label: 'الصنف', sortable: true },
    { key: 'qty', label: 'الرصيد', numeric: true, sortable: true },
    { key: 'state', label: 'الحالة' },
  ];
  protected readonly rows: readonly Row[] = [
    { id: '1', name: 'عدس أصفر', code: 'A-101', qty: '18', low: true },
    { id: '2', name: 'سكر', code: 'A-102', qty: '120', low: false },
  ];
  protected readonly rowId = (r: Row): string => r.id;
  protected readonly cellText = (r: Row, key: string): string => (key === 'qty' ? r.qty : r.name);
  protected readonly sort = signal<TableSort | null>({ key: 'name', descending: false });
  protected readonly sorted = computed(() => {
    const sort = this.sort();
    return sort ? sortRows(this.rows, (r) => sortValue(r, sort.key), sort.descending) : this.rows;
  });
  protected sortTable(key: string): void {
    this.sort.update((s) => ({ key, descending: s?.key === key && !s.descending }));
  }
  protected readonly arriving: readonly ReceiveRow[] = [
    { id: '1', nameAr: 'عدس أصفر', unitAr: 'كجم', remaining: 20, price: 45 },
    { id: '2', nameAr: 'سكر', unitAr: 'كجم', remaining: 50, price: null },
  ];
  protected readonly asText = (value: number): string => String(value);
  protected readonly asMoney = (value: number): string => `${value} ج.م.`;
  protected readonly page = signal(1);
  /** The rows-per-page footer of a report; size 0 is «حسب الشاشة». */
  protected readonly rowsPage = signal<PageChange>({ page: 1, pageSize: 0 });

  protected readonly tiles: readonly ActionTile[] = [
    { id: 'قبض', icon: 'download', title: 'قبض', line: 'مال يدخل', tone: 'in' },
    { id: 'صرف', icon: 'wallet', title: 'صرف', line: 'مال يخرج', tone: 'out' },
  ];
  protected readonly kpis: readonly KpiItem[] = [
    { key: 'items', label: 'الأصناف', value: '8' },
    { key: 'low', label: 'تحت الحد', value: '3', tone: 'warn' },
  ];
  protected readonly rowFigures: readonly RowFigure[] = [
    { key: 'late', label: 'متأخرة', value: 3, tone: 'danger' },
    { key: 'soon', label: 'قرب الموعد', value: 2, tone: 'warning' },
    { key: 'out', label: 'لدى الأسر', value: 14 },
    { key: 'unknown', label: 'في الصيانة', value: null },
  ];
  protected readonly effect = [
    { label: 'الرصيد الآن', value: '12,450.00' },
    { label: 'بعد الصرف', value: '9,950.00', tone: 'out' as const },
  ];
  protected readonly menu: readonly MenuItem[] = [
    { id: 'استلام', label: 'استلام', path: null, query: null },
    { id: 'صرف', label: 'صرف', path: null, query: null },
  ];
  protected readonly needs = [
    { id: null, number: null, hidden: true },
  ];

  private reportCell(row: unknown, key: string): ReportCellVm {
    const r = row as Row;
    if (key === 'state') return { text: r.low ? 'تحت الحد' : 'متوفر', tone: r.low ? 'warning' : 'success' };
    if (key === 'qty') return { text: r.qty };
    return { text: r.name, code: r.code, open: () => this.toast.show('فتحت: ' + r.name) };
  }
  protected readonly report: ReportViewModel = {
    key: 'ds-demo',
    title: 'أرصدة الأصناف',
    description: 'تقرير للتجربة.',
    filters: [
      { param: 'name', label: 'اسم الصنف', required: false, kind: 'text', display: (v) => v },
      { param: 'group', label: 'القسم', required: false, kind: 'select', options: this.groups, display: (v) => this.groups.find((g) => g.value === v)?.label ?? '—' },
      { param: 'from', label: 'من تاريخ', required: false, kind: 'date', display: (v) => v },
      { param: 'to', label: 'إلى تاريخ', required: false, kind: 'date', display: (v) => v },
      { param: 'low', label: 'تحت الحد فقط', required: false, kind: 'checkbox', display: () => 'نعم' },
    ],
    metrics: [{ label: 'عدد الأصناف', value: '2' }],
    tables: [
      {
        columns: [{ key: 'name', label: 'الصنف' }, { key: 'qty', label: 'الرصيد', numeric: true }, { key: 'state', label: 'الحالة' }],
        rows: this.rows,
        cell: (row, key) => this.reportCell(row, key),
        sortValue,
      },
    ],
    sections: [
      {
        key: 'late',
        title: 'قسم من التقرير',
        metrics: [{ label: 'أوامر مفتوحة', value: '1', detail: 'حتى الآن' }],
        notes: ['لكل قسم أرقامه وملاحظاته وجداوله.'],
        tables: [
          {
            title: 'أوامر الشراء',
            columns: [{ key: 'number', label: 'الأمر' }, { key: 'days', label: 'مفتوح منذ (يوم)', numeric: true }],
            rows: [{ number: 'PO-000012', days: '3' }],
            link: { label: 'كل التقارير', path: '/reports' },
            cell: (row, key) => {
              const text = (row as Record<string, string>)[key];
              return key === 'number' ? { text, ltr: true, open: () => this.toast.show('فتحت أمر الشراء') } : { text };
            },
          },
        ],
      },
    ],
  };
  protected readonly periods = [
    { value: 'last7', label: 'آخر 7 أيام' },
    { value: 'last30', label: 'آخر 30 يومًا' },
  ];
  protected readonly period = signal('last7');
  private readonly reportFilters = signal<Readonly<Record<string, string>>>({});
  private readonly setReportFilter = (param: string, value: string | null) => this.reportFilters.update((f) => ({ ...f, [param]: value ?? '' }));
  private readonly reportSort = signal<ReportSortVm | null>(null);
  protected readonly reportQuery: ReportQueryState = {
    sort: this.reportSort,
    sortBy: (table, key) =>
      this.reportSort.update((s) => ({ table, key, descending: s?.table === table && s.key === key && !s.descending })),
    sortKeys: signal(null),
    wireSort: () => ({}),
    applied: this.reportFilters,
    values: this.reportFilters,
    setParams: computed(() => Object.entries(this.reportFilters()).filter(([, v]) => !!v).map(([p]) => p)),
    page: signal(1),
    pageSize: signal(20),
    fitting: signal(true),
    fitSize: signal(20),
    maxPageSize: signal(500),
    fit: () => undefined,
    set: this.setReportFilter,
    type: this.setReportFilter,
    flush: () => undefined,
    reset: () => this.reportFilters.set({}),
    changePage: () => undefined,
    link: () => location.href,
  };

  /** A report of several pages: the server sorts it by the columns in `sortKeys`. This page plays the server. */
  private readonly pagedSort = signal<ReportSortVm | null>(null);
  private readonly pagedPage = signal<PageChange>({ page: 1, pageSize: 0 });
  protected readonly pagedQuery: ReportQueryState = {
    ...this.reportQuery,
    applied: signal({}),
    values: signal({}),
    setParams: signal([]),
    sort: this.pagedSort,
    sortKeys: signal(['name', 'qty']),
    sortBy: (table, key) => {
      this.pagedSort.update((s) => ({ table, key, descending: s?.key === key && !s.descending }));
      this.pagedPage.update((p) => ({ ...p, page: 1 }));
    },
    page: computed(() => this.pagedPage().page),
    pageSize: computed(() => this.pagedPage().pageSize || PAGED_FIT),
    fitting: computed(() => this.pagedPage().pageSize === 0),
    fitSize: signal(PAGED_FIT),
    changePage: (event) => this.pagedPage.set(event),
  };
  protected readonly pagedReport = computed<ReportViewModel>(() => {
    const sort = this.pagedSort();
    const all = sort ? sortRows(PAGED_ROWS, (r) => sortValue(r, sort.key), sort.descending) : PAGED_ROWS;
    const size = this.pagedQuery.pageSize();
    const from = (this.pagedQuery.page() - 1) * size;
    return {
      key: 'ds-demo-paged',
      title: 'أرصدة كل الأصناف',
      description: 'يُرتَّب التقرير بكل صفوفه، لا بالصفحة المعروضة. العنوان بلا علامة لا يُرتِّب.',
      filters: [],
      tables: [
        {
          columns: [{ key: 'name', label: 'الصنف' }, { key: 'qty', label: 'الرصيد', numeric: true }, { key: 'state', label: 'الحالة' }],
          rows: all.slice(from, from + size),
          cell: (row, key) => this.reportCell(row, key),
        },
      ],
      totalCount: PAGED_ROWS.length,
      printable: false,
    };
  });
}
