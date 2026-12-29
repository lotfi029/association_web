import { Component, computed, forwardRef, signal, type TemplateRef, viewChild } from '@angular/core';
import type { AttentionItem } from '@ui/attention-list/attention-list';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDrawer, AmsDrawerPage } from '@ui/drawer/drawer';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsMenuButton, type MenuItem } from '@ui/menu-button/menu-button';
import { AmsMetric } from '@ui/metric/metric';
import { AmsModuleHome } from '@ui/module-home/module-home';
import { AMS_PAGE_AROUND, AmsPageFrame, type PageAround } from '@ui/page-frame/page-frame';
import { AmsPageHeader } from '@ui/page-header/page-header';
import { AmsPager } from '@ui/pager/pager';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { AmsTableCards } from '@ui/table/table-cards';

interface Item {
  readonly id: string;
  readonly name: string;
  readonly code: string;
  readonly group: string;
  readonly qty: number;
}

const NAMES = ['عدس أصفر', 'سكر', 'أرز مصري', 'زيت عباد الشمس', 'كرتونة مواد غذائية متكاملة للأسر الأولى بالرعاية'];
const ITEMS: readonly Item[] = Array.from({ length: 60 }, (_, i) => ({ id: String(i), name: NAMES[i % NAMES.length], code: `A-${100 + i}`, group: 'بقوليات وحبوب', qty: 18 + i * 7 }));

/** A list under the title of the page around it, as a hub's tabs are. The person may not do the list's own main button, so the page's
 * menu stands in its place, at the edge. */
@Component({
  selector: 'app-ds-under-title',
  imports: [AmsListFrame, AmsMenuButton, AmsPageFrame, AmsPageHeader],
  providers: [{ provide: AMS_PAGE_AROUND, useExisting: forwardRef(() => DsUnderTitle) }],
  host: { style: 'display: contents' },
  template: `
    <ng-template #title><ams-page-header heading="المخازن" /></ng-template>
    <ng-template #menu let-main><ams-menu-button label="جديد" [items]="items" [variant]="main ? 'primary' : 'secondary'" /></ng-template>
    <ams-page-frame>
      <ams-list-frame heading="كل المخازن" testId="ds-frame-under" searchLabel="ابحث في المخازن" [rowCount]="0" emptyTitle="لا مخازن بعد." />
    </ams-page-frame>
  `,
})
export class DsUnderTitle implements PageAround {
  readonly title = viewChild<TemplateRef<unknown>>('title');
  readonly menu = viewChild<TemplateRef<{ $implicit: boolean }>>('menu');
  readonly aside = signal(undefined);
  readonly tabs = signal(undefined);
  readonly side = signal(undefined);
  readonly panelId = signal(null);
  readonly frames = signal(0);
  protected readonly items: readonly MenuItem[] = [
    { id: 'store', label: 'مخزن', path: null, query: null },
    { id: 'group', label: 'مجموعة مخازن', path: null, query: null },
  ];
}

/** DS (association_docs#254): the shared parts on a page frame, each in a box that stands for the window. */
@Component({
  selector: 'app-ds-frames',
  imports: [AmsButton, AmsCard, AmsCellTemplateDirective, AmsDrawer, AmsDrawerPage, AmsListFrame, AmsMetric, AmsModuleHome, AmsPageFrame, AmsPager, AmsRecordTop, AmsStatCard, AmsTable, AmsTableCards, DsUnderTitle],
  host: { style: 'display: contents' },
  styleUrl: './ds-demos.scss',
  template: `
    <section class="panel panel--wide" data-testid="ds-side-by-side">
      <h2>الأرقام والبطاقات المتجاورة</h2>
      <p>الأرقام مربعات متساوية، اثنان في الصف على الهاتف. البطاقات بعرض واحد وتبدأ من سطر واحد.</p>
      <div class="ams-figures">
        <ams-stat-card label="أصناف ناقصة" value="3" caption="تحتاج شراء" />
        <ams-stat-card label="كل الأصناف" value="248" />
        <ams-metric label="قيمة المخزون" value="184,320.00 ج.م." detail="بمتوسط التكلفة" />
        <ams-metric label="المخازن" value="6" />
      </div>
      <div class="ams-cards">
        <ams-card heading="المخزن الرئيسي"><p>بقوليات وحبوب</p></ams-card>
        <ams-card heading="مخزن المطبخ"><p>بقوليات وحبوب</p><p>زيوت وسكر</p></ams-card>
      </div>
    </section>

    <section class="panel" data-testid="ds-hand-table">
      <h2>جدول داخل سجل</h2>
      <p>إذا ضاق المكان صار كل صف بطاقة، ولا يتحرك الجدول إلى الجانب.</p>
      <!-- The same table twice: with room, and in a narrow place. -->
      @for (place of ['wide', 'narrow']; track place) {
        <div class="ds-demo__hand" [class.ds-demo__hand--narrow]="place === 'narrow'">
          <table amsCards>
            <thead><tr><th scope="col">الصنف</th><th scope="col">القسم</th><th scope="col">المستلم</th><th scope="col">المتبقي</th></tr></thead>
            <tbody>
              @for (r of few; track r.id) {
                <tr><td>{{ r.name }}</td><td>{{ r.group }}</td><td>{{ r.qty }}</td><td>{{ r.qty }}</td></tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <section class="panel panel--wide ds-demo__framed" data-testid="ds-frame-list">
      <h2>قائمة على الإطار</h2>
      <p>الصفوف بطول واحد، وعددها ما تتسع له النافذة. إذا زادت تحركت وحدها تحت عناوين الأعمدة.</p>
      <div class="ds-demo__window">
        <ams-page-frame>
          <ams-list-frame heading="الأصناف" testId="ds-frame-items" searchLabel="ابحث في أصناف الإطار" searchPlaceholder="اكتب اسم الصنف أو رمزه" [rowCount]="rows().length" (fitRows)="fit.set($event)">
            <ams-button listCreate variant="primary">صنف جديد</ams-button>
            <ams-table label="أصناف الإطار" [asList]="true" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText">
              <ng-template amsCellTemplate="name" let-row>
                <strong class="ams-row__name">{{ row.name }}</strong>
                <span class="ams-row__sub"><bdi dir="ltr">{{ row.code }}</bdi></span>
              </ng-template>
              <ng-template amsCellTemplate="do" let-row><ams-button variant="secondary" size="sm" [aria-label]="'صرف ' + row.name">صرف</ams-button></ng-template>
            </ams-table>
            <ams-pager listPager label="ترقيم أصناف الإطار" [page]="page()" [pageSize]="fit()" [totalCount]="total" [fitSize]="fit()" [fitting]="true" (pageChanged)="page.set($event.page)" />
          </ams-list-frame>
        </ams-page-frame>
      </div>
    </section>

    <section class="panel panel--wide ds-demo__framed" data-testid="ds-frame-loading">
      <h2>القائمة أثناء التحميل</h2>
      <p>تأخذ مكان الصفوف نفسه، فلا يتحرك شيء حين تصل.</p>
      <div class="ds-demo__window">
        <ams-page-frame>
          <ams-list-frame heading="المخازن" testId="ds-frame-stores" searchLabel="ابحث عن مخزن" [loading]="true" [rowCount]="0" />
        </ams-page-frame>
      </div>
    </section>

    <section class="panel panel--wide ds-demo__framed" data-testid="ds-frame-under-title">
      <h2>قائمة بلا زر أساسي</h2>
      <p>من لا يملك زر القائمة يجد «جديد» في مكانه، عند حافة الصفحة تمامًا.</p>
      <div class="ds-demo__window"><app-ds-under-title /></div>
    </section>

    <section class="panel panel--wide ds-demo__framed" data-testid="ds-frame-record">
      <h2>صفحة سجل من نافذته</h2>
      <p>العنوان والأزرار والتبويبات ثابتة، والمحتوى وحده يتحرك.</p>
      <div class="ds-demo__window">
        <ams-page-frame>
          <div amsDrawerPage>
            <ams-record-top heading="زيت عباد الشمس" backLabel="الأصناف" backLink="/design-system">
              <bdi recordMeta dir="ltr">A-103</bdi>
              <ams-button recordMain variant="primary">شراء</ams-button>
              <ams-button recordActions variant="secondary">تعديل</ams-button>
            </ams-record-top>
            <ams-drawer sizeKey="ds-demo-page" title="زيت عباد الشمس" [open]="true" [tabs]="tabs" [(activeTabId)]="tab">
              @for (n of lines; track n) {
                <p class="ds-demo__line">حركة رقم <bdi dir="ltr">{{ n }}</bdi></p>
              }
            </ams-drawer>
          </div>
        </ams-page-frame>
      </div>
    </section>

    <section class="panel panel--wide ds-demo__framed" data-testid="ds-frame-home">
      <h2>الصفحة الأولى على الإطار</h2>
      <p>إذا قصرت النافذة ظهرت مهام أقل، و«عرض الكل» يظهرها كلها. الأرقام مربعات متساوية.</p>
      <div class="ds-demo__window">
        <ams-module-home heading="المشتريات" [tasks]="tasks" [tasksCount]="tasks.length">
          <ams-button homeCreate variant="primary">أمر شراء جديد</ams-button>
          <ams-stat-card label="أوامر مفتوحة" value="12" caption="منها 3 متأخرة" />
          <ams-stat-card label="تصل هذا الأسبوع" value="5" />
          <ams-stat-card label="قيمة المفتوح" value="184,320" unit="ج.م" caption="قبل الاستلام" />
          <ams-stat-card label="أصناف تحت الحد" value="3" caption="تحتاج شراء" tone="warning" />
        </ams-module-home>
      </div>
    </section>
  `,
})
export class DsFrames {
  protected readonly columns: readonly TableColumn[] = [
    { key: 'name', label: 'الصنف', stackRole: 'main' },
    { key: 'group', label: 'القسم' },
    { key: 'qty', label: 'الرصيد', numeric: true },
    { key: 'do', label: 'الإجراء', stackRole: 'action' },
  ];
  protected readonly few = ITEMS.slice(0, 3);
  protected readonly total = ITEMS.length;
  protected readonly fit = signal(5);
  protected readonly page = signal(1);
  protected readonly rows = computed(() => ITEMS.slice((this.page() - 1) * this.fit(), this.page() * this.fit()));
  protected readonly rowId = (r: Item): string => r.id;
  protected readonly cellText = (r: Item, key: string): string => (key === 'qty' ? String(r.qty) : r.group);

  protected readonly tabs = [
    { id: 'moves', label: 'الحركات' },
    { id: 'stores', label: 'المخازن' },
  ];
  protected readonly tab = signal('moves');
  protected readonly lines = Array.from({ length: 24 }, (_, i) => i + 1);

  protected readonly tasks: readonly AttentionItem[] = ['عدس أصفر', 'سكر', 'أرز مصري', 'زيت', 'فول', 'مكرونة', 'شاي'].map((name, i) => ({
    id: `task-${i}`,
    title: `${name} تحت الحد`,
    meta: 'بقوليات وحبوب',
    actions: [{ id: 'buy', label: 'شراء', variant: 'primary' }],
  }));
}
