import { Component, signal } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEntryRow } from '@ui/entry-row/entry-row';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsField } from '@ui/field/field';
import { AmsFormWizard, AmsWizardStep } from '@ui/form-wizard/form-wizard';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { DsRules } from './ds-rules';

type Demo = 'record' | 'long' | 'create' | 'centre' | 'wizard' | 'dialog' | 'delete' | 'confirm' | 'reason';

const STEPS = [
  { key: 'base', title: 'الأساس' },
  { key: 'more', title: 'التفاصيل', optional: true },
];

/** The same confirmation and steps in the side window, where a page's route asks for it (`AMS_WINDOW_PLACEMENT`). */
@Component({
  selector: 'app-ds-side-windows',
  imports: [AmsButton, AmsConfirmDialog, AmsField, AmsFormWizard, AmsWizardStep],
  providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }],
  host: { style: 'display: contents' },
  template: `
    <ams-button (click)="open.set('wizard')" data-testid="ds-open-side-wizard">خطوات في الجانب</ams-button>
    <ams-button (click)="open.set('confirm')" data-testid="ds-open-side-confirm">تأكيد في الجانب</ams-button>

    <ams-form-wizard [open]="open() === 'wizard'" title="تسجيل بخطوات" saveLabel="حفظ التسجيل" [steps]="steps" (saved)="open.set(null)" (closed)="open.set(null)">
      <ng-template amsWizardStep="base"><ams-field label="الاسم" /></ng-template>
      <ng-template amsWizardStep="more"><ams-field label="العنوان" [optional]="true" /></ng-template>
    </ams-form-wizard>
    <ams-confirm-dialog [open]="open() === 'confirm'" title="إيقاف عدس أصفر؟" description="لن يظهر الصنف في المستندات الجديدة." confirmLabel="إيقاف الصنف" cancelLabel="إلغاء" (confirmed)="open.set(null)" (dismissed)="open.set(null)" />
  `,
})
export class DsSideWindows {
  protected readonly open = signal<'wizard' | 'confirm' | null>(null);
  protected readonly steps = STEPS;
}

/** DS: every kind of window, each opened from its own button. */
@Component({
  selector: 'app-ds-windows',
  imports: [
    AmsButton, AmsConfirmDialog, AmsDateRange, AmsDialog, AmsDrawer, AmsEntryRow, AmsField, AmsFormWizard, AmsLeaveConfirm, AmsQuickCreate, AmsReasonDialog,
    AmsWizardStep, DsRules, DsSideWindows,
  ],
  host: { style: 'display: contents' },
  styleUrl: './ds-demos.scss',
  template: `
    <section class="panel panel--wide" data-testid="ds-windows">
      <h2>النوافذ</h2>
      <div class="ds-demo__row">
        @for (d of demos; track d.id) {
          <ams-button (click)="open.set(d.id)" [attr.data-testid]="'ds-open-' + d.id">{{ d.label }}</ams-button>
        }
        <app-ds-side-windows />
        <ams-button (click)="leave.mayLeave({ saving: false, changed: true })" data-testid="ds-open-leave">خروج بلا حفظ</ams-button>
      </div>
      <p>نافذة السجل والإنشاء تفتح في الجانب ويتغير عرضها بالسحب من الحافة.</p>
      <app-ds-rules of="window" />
    </section>

    <ams-drawer [open]="open() === 'record'" title="عدس أصفر" sizeKey="ds-demo" [band]="true" [chips]="[{ label: 'نشط', tone: 'success' }]" meta="بقوليات وحبوب" pageLink="/design-system" (closed)="close()">
      <p>الرصيد <bdi dir="ltr">18</bdi> كجم والحد <bdi dir="ltr">40</bdi> كجم.</p>
    </ams-drawer>

    <ams-drawer [open]="open() === 'long'" title="أمر شراء" sizeKey="ds-demo-long" [fullOnPhone]="true" (closed)="close()">
      <p>نموذج طويل: على الهاتف يملأ الشاشة، وأزراره ثابتة أسفلها.</p>
      <div class="formgrid">
        <ams-field label="المورد" />
        <ams-field label="المخزن" />
        <ams-date-range [(from)]="from" [(to)]="to" />
        <ams-field label="رقم الفاتورة" hint="كما في الورقة" />
        <ams-field label="الهاتف" [optional]="true" />
      </div>
      @for (item of items; track item) {
        <ams-entry-row [name]="item" note="المتاح 8 كجم">
          <ams-field label="الكمية" kind="number" [value]="5" />
          <ams-field label="السعر" kind="number" [value]="45" />
        </ams-entry-row>
      }
      <ng-container amsDrawerFoot>
        <ams-button variant="primary" (click)="close()">إنشاء أمر الشراء</ams-button>
        <ams-button (click)="close()">حفظ كمسودة</ams-button>
        <ams-button (click)="close()">إلغاء</ams-button>
      </ng-container>
    </ams-drawer>

    <ams-quick-create [open]="open() === 'create'" title="صنف جديد" saveLabel="حفظ الصنف" placement="side" formKey="ds-demo" [dirty]="!!group()" (saved)="save()" (closed)="close()">
      <ams-field label="اسم الصنف" [error]="refused()" [value]="name()" (valueChange)="name.set('' + ($event ?? ''))" />
      <div class="formgrid">
        <ams-field label="القسم" [value]="group()" (valueChange)="group.set('' + ($event ?? ''))" />
        <ams-field label="الوحدة" [error]="refused()" />
      </div>
      <div class="ds-demo__row"><ams-button (click)="group.set('بقوليات وحبوب')" data-testid="ds-create-more">اختيار القسم</ams-button></div>
      <div qcDetails><ams-field label="الوصف" [optional]="true" /></div>
    </ams-quick-create>

    <ams-quick-create [open]="open() === 'centre'" title="إذن صرف جديد" saveLabel="حفظ" secondLabel="حفظ وصرف" placement="centre" (saved)="close()" (second)="close()" (closed)="close()">
      <ams-field label="المستلم" />
      <div qcDetails><ams-field label="ملاحظة" [optional]="true" /></div>
    </ams-quick-create>

    <ams-form-wizard [open]="open() === 'wizard'" title="تسجيل بخطوات" saveLabel="حفظ التسجيل" [steps]="steps" (saved)="close()" (closed)="close()">
      <ng-template amsWizardStep="base"><ams-field label="الاسم" /></ng-template>
      <ng-template amsWizardStep="more"><ams-field label="العنوان" [optional]="true" /></ng-template>
    </ams-form-wizard>

    <ams-dialog [open]="open() === 'dialog'" title="تغيير الحالة" saveLabel="حفظ الحالة" (saved)="close()" (closed)="close()">
      <ams-field label="السبب" />
    </ams-dialog>

    <ams-dialog [open]="open() === 'delete'" title="حذف المرفق" [danger]="true" (saved)="close()" (closed)="close()">
      <p>لا يمكن استرجاع الملف بعد حذفه.</p>
    </ams-dialog>

    <ams-confirm-dialog [open]="open() === 'confirm'" title="إيقاف عدس أصفر؟" description="لن يظهر الصنف في المستندات الجديدة. رصيده وحركاته تبقى كما هي." confirmLabel="إيقاف الصنف" cancelLabel="إلغاء" (confirmed)="close()" (dismissed)="close()" />

    <ams-reason-dialog [open]="open() === 'reason'" title="سبب الإلغاء" description="اذكر سبب إلغاء هذا المستند." confirmLabel="إلغاء المستند" (confirmed)="close()" (dismissed)="close()" />

    <ams-leave-confirm #leave />
  `,
})
export class DsWindows {
  protected readonly demos: readonly { readonly id: Demo; readonly label: string }[] = [
    { id: 'record', label: 'نافذة سجل' },
    { id: 'long', label: 'نافذة تملأ الهاتف' },
    { id: 'create', label: 'نافذة إنشاء' },
    { id: 'centre', label: 'إنشاء في الوسط' },
    { id: 'wizard', label: 'نموذج بخطوات' },
    { id: 'dialog', label: 'نموذج صغير' },
    { id: 'delete', label: 'حذف' },
    { id: 'confirm', label: 'تأكيد' },
    { id: 'reason', label: 'إلغاء بسبب' },
  ];
  protected readonly open = signal<Demo | null>(null);
  protected readonly steps = STEPS;
  protected readonly items = ['عدس أصفر', 'سكر', 'أرز', 'زيت', 'فول'] as const;
  protected readonly from = signal('2026-12-01');
  protected readonly to = signal('2026-12-23');
  protected readonly name = signal('');
  protected readonly group = signal('');
  protected readonly refused = signal<string | null>(null);

  /** The create window refuses an empty name, so that a form with errors can be seen (and is measured). */
  protected save(): void {
    if (this.name().trim()) this.close();
    else this.refused.set('هذا الحقل مطلوب.');
  }

  protected close(): void {
    this.open.set(null);
    this.refused.set(null);
    this.name.set('');
    this.group.set('');
  }
}
