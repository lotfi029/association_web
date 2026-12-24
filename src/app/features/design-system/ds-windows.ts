import { Component, signal } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { AmsFormWizard, AmsWizardStep } from '@ui/form-wizard/form-wizard';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';

type Demo = 'record' | 'long' | 'create' | 'wizard' | 'dialog' | 'confirm';

/** DS: every kind of window, each opened from its own button. */
@Component({
  selector: 'app-ds-windows',
  imports: [AmsButton, AmsConfirmDialog, AmsDialog, AmsDrawer, AmsField, AmsFormWizard, AmsLeaveConfirm, AmsQuickCreate, AmsWizardStep],
  host: { style: 'display: contents' },
  styleUrl: './ds-demos.scss',
  template: `
    <section class="panel" data-testid="ds-windows">
      <h2>النوافذ</h2>
      <div class="ds-demo__row">
        @for (d of demos; track d.id) {
          <ams-button (click)="open.set(d.id)" [attr.data-testid]="'ds-open-' + d.id">{{ d.label }}</ams-button>
        }
        <ams-button (click)="leave.mayLeave({ saving: false, changed: true })" data-testid="ds-open-leave">خروج بلا حفظ</ams-button>
      </div>
      <p>نافذة السجل والإنشاء تفتح في الجانب ويتغير عرضها بالسحب من الحافة.</p>
    </section>

    <ams-drawer [open]="open() === 'record'" title="عدس أصفر" sizeKey="ds-demo" [band]="true" [chips]="[{ label: 'نشط', tone: 'success' }]" meta="بقوليات وحبوب" pageLink="/design-system" (closed)="close()">
      <p>الرصيد <bdi dir="ltr">18</bdi> كجم والحد <bdi dir="ltr">40</bdi> كجم.</p>
    </ams-drawer>

    <ams-drawer [open]="open() === 'long'" title="أمر شراء" sizeKey="ds-demo-long" [fullOnPhone]="true" (closed)="close()">
      <p>نموذج طويل: على الهاتف يملأ الشاشة، وزره الرئيسي ثابت أسفلها.</p>
      <ams-button amsDrawerFoot variant="primary" (click)="close()">إنشاء أمر الشراء</ams-button>
    </ams-drawer>

    <ams-quick-create [open]="open() === 'create'" title="صنف جديد" saveLabel="حفظ الصنف" placement="side" formKey="ds-demo" (saved)="close()" (closed)="close()">
      <ams-field label="اسم الصنف" />
      <div qcDetails><ams-field label="الوصف" [optional]="true" /></div>
    </ams-quick-create>

    <ams-form-wizard [open]="open() === 'wizard'" title="تسجيل بخطوات" saveLabel="حفظ التسجيل" [steps]="steps" (saved)="close()" (closed)="close()">
      <ng-template amsWizardStep="base"><ams-field label="الاسم" /></ng-template>
      <ng-template amsWizardStep="more"><ams-field label="العنوان" [optional]="true" /></ng-template>
    </ams-form-wizard>

    <ams-dialog [open]="open() === 'dialog'" title="تغيير الحالة" saveLabel="حفظ الحالة" (saved)="close()" (closed)="close()">
      <ams-field label="السبب" />
    </ams-dialog>

    <ams-confirm-dialog [open]="open() === 'confirm'" title="إيقاف عدس أصفر؟" description="لن يظهر الصنف في المستندات الجديدة. رصيده وحركاته تبقى كما هي." confirmLabel="إيقاف الصنف" cancelLabel="إلغاء" (confirmed)="close()" (dismissed)="close()" />

    <ams-leave-confirm #leave />
  `,
})
export class DsWindows {
  protected readonly demos: readonly { readonly id: Demo; readonly label: string }[] = [
    { id: 'record', label: 'نافذة سجل' },
    { id: 'long', label: 'نافذة تملأ الهاتف' },
    { id: 'create', label: 'نافذة إنشاء' },
    { id: 'wizard', label: 'نموذج بخطوات' },
    { id: 'dialog', label: 'نموذج صغير' },
    { id: 'confirm', label: 'تأكيد' },
  ];
  protected readonly open = signal<Demo | null>(null);
  protected readonly steps = [
    { key: 'base', title: 'الأساس' },
    { key: 'more', title: 'التفاصيل', optional: true },
  ];

  protected close(): void {
    this.open.set(null);
  }
}
