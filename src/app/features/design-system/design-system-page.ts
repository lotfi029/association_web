import { AmsCardHeader } from '@ui/card-header/card-header';
import { AmsConnectionsGrid } from '@ui/connections-grid/connections-grid';
import { AmsFlowStrip } from '@ui/flow-strip/flow-strip';
import { AmsOrderCell } from '@ui/order-cell/order-cell';
import { AmsStockLevels } from '@ui/stock-levels/stock-levels';
import { AmsConversionPair } from '@ui/conversion-pair/conversion-pair';
import { Component, signal, viewChild } from '@angular/core';
import { code, money, number, qty } from '@core/format/format';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsExpiry } from '@ui/expiry/expiry';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsIcon, ICON_PATHS, IconName } from '@ui/icon/icon';
import { DsTokens } from './ds-tokens';
import { AmsLinesEditor, LinesEditorColumn, LinesEditorRow } from '@ui/lines-editor/lines-editor';
import { AmsMetric } from '@ui/metric/metric';
import { AmsListFrame, ReadyList } from '@ui/list-frame/list-frame';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsModuleHome } from '@ui/module-home/module-home';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsSettingsCard } from '@ui/settings-card/settings-card';
import { AmsMeter } from '@ui/meter/meter';
import { AmsPageHeader } from '@ui/page-header/page-header';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { AmsStepper, StepperStep } from '@ui/stepper/stepper';
import { AmsTabs, TabItem } from '@ui/tabs/tabs';
import { AmsAttentionList, AttentionItem } from '@ui/attention-list/attention-list';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPermissionMatrix, PermissionMatrixEntry, PermissionMatrixRow } from '@ui/permission-matrix/permission-matrix';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { AmsUseBy } from '@ui/use-by/use-by';
import type { TableColumn } from '@ui/table/table';
import { downloadCsv, toCsv } from '@core/csv/csv';
import { AmsRovingRadio } from '@ui/roving/roving-radio';

interface PagedTableDemoRow {
  readonly id: string;
  readonly name: string;
  readonly qty: number;
}

/**
 * D0 (design v2): the DesignSystem artboard rebuilt from the live tokens and components, followed by every ui/ component
 * demo (G2/M0). Light only (D-6). Not routed behind a permission guard: it's a developer
 * tool, not part of the HR product surface.
 */
@Component({
  selector: 'app-design-system-page',
  imports: [AmsRovingRadio, AmsOrderCell, AmsCardHeader, AmsFlowStrip, AmsConnectionsGrid, AmsStockLevels, AmsConversionPair, 
    DsTokens,
    AmsButton,
    AmsCard,
    AmsEmpty,
    AmsEntityPicker,
    AmsExpiry,
    AmsField,
    AmsFileDrop,
    AmsIcon,
    AmsLinesEditor,
    AmsListFrame,
    AmsLoadError,
    AmsLoading,
    AmsModuleHome,
    AmsRecordTop,
    AmsSettingsCard,
    AmsMetric,
    AmsMeter,
    AmsPageHeader,
    AmsStatCard,
    AmsStepper,
    AmsTabs,
    AmsAttentionList,
    AmsPagedTable,
    AmsPermissionMatrix,
    AmsPill,
    AmsReasonDialog,
    AmsStatusFlow,
    AmsUseBy,
  ],
  styleUrl: './design-system-page.scss',
  template: `
    <div class="ds">
      <header class="ds__head">
        <img class="ds__logo" src="brand/rowad-logo.png" alt="شعار رواد للأعمال الخيرية" width="84" height="118" />
        <div class="ds__intro">
          <h1>نظام التصميم — هوية الجمعية</h1>
          <p>الرموز والمكوّنات المستخدمة في كل شاشات نظام رواد، من <code dir="ltr">_tokens.scss</code> — لا لون داخل المكوّنات إلا عبر هذه الرموز.</p>
        </div>
        <div class="ds__facts">
          <span>الخط والأرقام: <span dir="ltr">IBM Plex Sans Arabic</span></span>
          <span>الشبكة: 8 بكسل · من اليمين لليسار</span>
        </div>
      </header>

      <div class="ds__grid">
        <app-ds-tokens />

        <section class="panel panel--wide" data-testid="ds-list">
          <h2>القائمة</h2>
          <ams-list-frame
            heading="الأصناف"
            testId="ds-items"
            searchLabel="ابحث عن صنف"
            searchPlaceholder="اكتب اسم الصنف أو رمزه"
            [hasFilters]="true"
            [lists]="readyLists"
            [rowCount]="listRows.length"
          >
            <ams-button listActions variant="secondary">تصدير</ams-button>
            <table class="ams-rows" aria-label="الأصناف">
              <thead>
                <tr><th scope="col">الصنف</th><th scope="col">القسم</th><th scope="col">ما يحتاجه الآن</th></tr>
              </thead>
              <tbody>
                @for (r of listRows; track r.code) {
                  <tr>
                    <th scope="row"><button type="button" class="ams-row__name">{{ r.name }}</button><span class="ams-row__sub"><bdi dir="ltr">{{ r.code }}</bdi></span></th>
                    <td>{{ r.group }}</td>
                    <td><span class="ams-row__now" [class.is-mine]="!!r.now" [class.is-none]="!r.now">{{ r.now || 'لا شيء' }}</span></td>
                  </tr>
                }
              </tbody>
            </table>
          </ams-list-frame>
        </section>

        <section class="panel panel--wide" data-testid="ds-record">
          <h2>أعلى صفحة السجل</h2>
          <ams-record-top heading="عدس أصفر" backLabel="الأصناف" backLink="/design-system">
            <ams-pill recordStatus variant="success">نشط</ams-pill>
            <bdi recordMeta dir="ltr">ITM-0012</bdi>
            <span recordMeta>بقوليات وحبوب</span>
            <ams-button recordMain variant="primary">شراء</ams-button>
            <ams-button recordActions variant="secondary">تعديل</ams-button>
            <ams-button recordActions variant="danger">إيقاف</ams-button>
          </ams-record-top>
        </section>

        <section class="panel panel--wide" data-testid="ds-home">
          <h2>الصفحة الأولى للوحدة</h2>
          <ams-module-home heading="المخزون" subheading="الأربعاء، 23 ديسمبر" [tasks]="homeTasks" (acted)="lastAction.set($event.item.title)">
            <ams-button homeCreate variant="primary">مستند جديد</ams-button>
            <ams-stat-card label="قيمة المخزون" value="184,320" unit="ج.م" caption="بمتوسط التكلفة" />
            <ams-stat-card label="قيمة مخازن المطابخ" value="22,750" unit="ج.م" caption="خارج المخزون الرئيسي" />
            <ams-stat-card label="تبرعات هذا الشهر" value="14" caption="بقيمة 31,400 ج.م" />
            <ams-stat-card label="أجهزة معارة" value="27" caption="منها واحد متأخر" />
          </ams-module-home>
        </section>

        <section class="panel panel--wide" data-testid="ds-settings">
          <h2>بطاقة الإعدادات</h2>
          <ams-settings-card
            heading="بيانات الجمعية"
            hint="تظهر في رأس كل ملف يُصدَّر."
            saveLabel="حفظ بيانات الجمعية"
            [changed]="settingName() !== savedName()"
            (saved)="savedName.set(settingName())"
          >
            <ams-field label="اسم الجمعية" [value]="settingName()" (valueChange)="settingName.set('' + ($event ?? ''))" />
            <ams-field label="الهاتف" [optional]="true" />
          </ams-settings-card>
        </section>

        <section class="panel" data-testid="ds-loading">
          <h2>أثناء التحميل</h2>
          <ams-loading />
        </section>
        <section class="panel" data-testid="ds-load-error">
          <h2>عند الفشل</h2>
          <ams-load-error message="تعذّر تحميل الأصناف." />
        </section>

        <section class="panel panel--wide" data-testid="ds-j">
          <h2>تصميم J — المخزون والمطبخ</h2>
          <div data-density="compact" class="j-demo">
            <ams-card-header heading="الارتباطات" [count]="12"><a href="#">عرض الكل</a></ams-card-header>
            <ams-flow-strip [stages]="jStages" />
            <ams-connections-grid [columns]="jColumns" />
            <ams-stock-levels [rows]="jLevels" />
            <ams-conversion-pair data-testid="ds-conversion" fromName="شوال - 50" [toQty]="50" toName="كيلو" [reverse]="true" />
            <ams-conversion-pair fromName="KG 5" [toQty]="5" toName="كيلو" />
            <span>الترتيب: <ams-order-cell [order]="2" [index]="1" [count]="3" [canEdit]="true" /></span>
            <span class="j-count">44</span>
          </div>
        </section>
        <section class="panel">
          <h2>الأزرار</h2>
          <div class="ds__row">
            <ams-button variant="primary"><ams-icon name="plus" [size]="16" />إضافة موظف</ams-button>
            <ams-button variant="secondary"><ams-icon name="download" [size]="16" />تصدير</ams-button>
            <ams-button variant="ghost">إلغاء</ams-button>
            <ams-button variant="danger">رفض</ams-button>
          </div>
          <div class="ds__row">
            <ams-button variant="primary" size="sm">اعتماد</ams-button>
            <ams-button variant="secondary" size="sm">فتح</ams-button>
            <ams-button variant="ghost" [icon]="true" aria-label="بحث"><ams-icon name="search" [size]="18" /></ams-button>
            <ams-button variant="primary" [disabled]="true">معطّل</ams-button>
          </div>
          <p class="ds__note">زر أساسي واحد في الشاشة، في طرف رأس الصفحة.</p>
        </section>

        <section class="panel">
          <h2>الحقول والاختيار</h2>
          <div class="ds__fields">
            <ams-field label="الاسم بالعربية" placeholder="اكتب الاسم الكامل" hint="كما في بطاقة الرقم القومي" />
            <ams-field label="القسم" kind="select" [options]="selectDemoOptions" [value]="selectDemoValue()" (valueChange)="selectDemoValue.set($any($event) ?? '')" />
          </div>
          <div class="ds__seg" role="radiogroup" amsRovingRadio aria-label="الفترة">
            @for (opt of segOptions; track opt.id) {
              <button type="button" role="radio" [attr.aria-checked]="seg() === opt.id" (click)="seg.set(opt.id)">{{ opt.label }}</button>
            }
          </div>
        </section>

        <section class="panel panel--wide">
          <h2>التبويبات والمؤشرات</h2>
          <ams-tabs label="مثال" [tabs]="tabsDemo" [(active)]="tabDemo" />
          <div class="ds__kpis">
            <ams-stat-card label="طلبات قيد المراجعة" value="4" caption="تحتاج قرارك" tone="warning" icon="clock" />
            <ams-stat-card label="رصيد الصندوق" value="12,450.00" unit="ج.م" caption="بعد آخر اعتماد" tone="success" icon="wallet" />
            <ams-metric label="إجمالي الموظفين" value="128" detail="120 نشط" />
            <div class="ds__meter"><ams-meter [used]="7" [total]="21" unit="يوم" /></div>
          </div>
        </section>

        <section class="panel panel--wide">
          <h2>قائمة «بحاجة إلى إجراء»</h2>
          <ams-attention-list [items]="attentionDemo" (acted)="lastAction.set($event.action + ' · ' + $event.item.title)" />
          @if (lastAction()) {
            <p class="ds__note">آخر إجراء: {{ lastAction() }}</p>
          }
        </section>

        <section class="panel">
          <h2>المراحل</h2>
          <ams-stepper label="مراحل الخطة" [steps]="stepsDemo" />
        </section>

        <section class="panel">
          <h2>التنبيهات</h2>
          <div class="ds__alert ds__alert--info" role="note"><ams-icon name="info" [size]="18" />تُحسب الأرصدة من المستندات المؤكدة فقط.</div>
          <div class="ds__alert ds__alert--warning" role="note"><ams-icon name="alert" [size]="18" />يوجد إذن استلام مسودة مرتبط بأمر الشراء.</div>
          <div class="ds__alert ds__alert--danger" role="alert"><ams-icon name="circleX" [size]="18" />تعذّر الحفظ، أعد المحاولة.</div>
        </section>

        <section class="panel panel--wide">
          <ams-page-header heading="رأس الصفحة" subheading="العنوان والوصف والإجراءات — الزر الأساسي في الطرف.">
            <ams-button variant="secondary"><ams-icon name="download" [size]="16" />تصدير</ams-button>
            <ams-button variant="primary"><ams-icon name="plus" [size]="16" />إضافة</ams-button>
          </ams-page-header>
        </section>
      </div>

      <ams-card heading="الشارات">
        <div class="ds__row">
          <ams-pill variant="success">نشط</ams-pill>
          <ams-pill variant="accent">مُرسل للمخزن</ams-pill>
          <ams-pill variant="warning">قيد المراجعة</ams-pill>
          <ams-pill variant="danger">مرفوض</ams-pill>
          <ams-pill variant="info">إذن بالساعات</ams-pill>
          <ams-pill variant="archived">مؤرشف</ams-pill>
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
            <span class="ds__icon" [title]="icon"><ams-icon [name]="icon" [size]="24" /></span>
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
        <ams-paged-table [interactiveRows]="false"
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

      <ams-card heading="تنسيقات core/format وتصدير CSV (core/csv)">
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
  protected readonly readyLists: readonly ReadyList[] = [
    { key: 'all', label: 'كل الأصناف', count: 2, on: true },
    { key: 'low', label: 'تحتاج شراء', count: 1, on: false },
  ];
  protected readonly listRows = [
    { code: 'ITM-0012', name: 'عدس أصفر', group: 'بقوليات وحبوب', now: 'شراء 22 كجم' },
    { code: 'ITM-0005', name: 'سكر', group: 'زيوت وسكر', now: '' },
  ];
  protected readonly homeTasks: readonly AttentionItem[] = [
    { id: 'low', title: '3 أصناف تحت حد الطلب', meta: 'عدس أصفر، زيت عباد الشمس، بطانية شتوية', actions: [{ id: 'buy', label: 'شراء', variant: 'primary' }] },
    { id: 'in', title: 'تحويلان ينتظران الاستلام', meta: 'إلى مخزن سنورس، أقدمهما منذ يومين', actions: [{ id: 'receive', label: 'استلام', variant: 'secondary' }] },
    { id: 'late', title: 'إعارة متأخرة', meta: 'سرير طبي، كان موعده منذ 6 أيام', link: '/design-system', linkLabel: 'متابعة' },
  ];
  protected readonly savedName = signal('رواد للأعمال الخيرية');
  protected readonly settingName = signal('رواد للأعمال الخيرية');
  protected readonly segOptions = [
    { id: 'd', label: 'يومي' },
    { id: 'w', label: 'أسبوعي' },
    { id: 'm', label: 'شهري' },
  ] as const;
  protected readonly seg = signal('d');
  protected readonly tabsDemo: readonly TabItem[] = [
    { id: 'review', label: 'قيد المراجعة', count: 4 },
    { id: 'all', label: 'كل الطلبات', count: 11 },
    { id: 'archive', label: 'الأرشيف' },
  ];
  protected readonly tabDemo = signal('review');
  protected readonly attentionDemo: readonly AttentionItem[] = [
    {
      id: 'a1',
      icon: 'calendar',
      title: 'طلب إجازة اعتيادية',
      meta: 'ثلاثة أيام · من قسم الإدارة',
      tag: 'قيد المراجعة',
      tagTone: 'warning',
      actions: [
        { id: 'reject', label: 'رفض', variant: 'danger' },
        { id: 'approve', label: 'اعتماد', variant: 'primary' },
      ],
    },
    { id: 'a2', icon: 'package', title: 'إذن استلام مسودة', meta: 'بانتظار التأكيد', tag: 'مسودة', tagTone: 'neutral', link: '/design-system' },
  ];
  protected readonly lastAction = signal('');
  protected readonly stepsDemo: readonly StepperStep[] = [
    { label: 'إعداد', state: 'done' },
    { label: 'إصدار', state: 'done' },
    { label: 'الطلب', state: 'current' },
    { label: 'الإنتاج', state: 'todo' },
    { label: 'الإغلاق', state: 'todo' },
  ];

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
  protected readonly icons = Object.keys(ICON_PATHS) as IconName[];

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

  // ─── M0 demo state — core/format + core/csv ─────────────────────────────────────────────────

  protected readonly formatQtyDemo = qty(4.5, 'كجم');
  protected readonly formatMoneyDemo = money(1234.5);
  protected readonly formatMoneyNullDemo = money(null);
  protected readonly formatNumberDemo = number(12345.678);
  protected readonly formatCodeDemo = code('RCV_000087');

  // ─── J (W2) demo data ───
  protected readonly jStages = [
    { label: 'خطط', count: 3 },
    { label: 'بانتظار المواد', count: 5 },
    { label: 'جاهز', count: 2 },
    { label: 'أُنتج اليوم', count: 140 },
    { label: 'وجبات جاهزة', count: 220 },
    { label: 'صُرف', count: null },
  ];
  protected readonly jColumns = [
    { heading: 'الحركة', rows: [{ label: 'الاستلام', count: 4 }, { label: 'الصرف', count: 9 }, { label: 'التحويل', count: 1 }] },
    { heading: 'المطبخ', rows: [{ label: 'طلبات المواد', count: 2 }] },
    { heading: 'المصادر والاحتياج', rows: [{ label: 'أوامر الشراء', count: 1 }, { label: 'الوحدات', count: 0 }] },
  ];
  protected readonly jLevels = [
    { warehouseNameAr: 'المخزن الرئيسي', onHand: 120, reserved: 20, inTransit: 10, onOrder: 40, minimum: 150, projected: 150, belowMinimum: true },
    { warehouseNameAr: 'مخزن الفرع', onHand: 45, reserved: 0, inTransit: 0, onOrder: 0, minimum: null, projected: 45, belowMinimum: false },
  ];

  protected downloadCsvDemo(): void {
    const csv = toCsv(this.pagedTableAllRows.slice(0, 5), [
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
