import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsField } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsTabs } from '@ui/tabs/tabs';

/** The part a rule is about: its rules stand in the panel that shows the part. */
export type RulesOf = 'text' | 'space' | 'button' | 'place' | 'field' | 'tab' | 'row' | 'card' | 'window' | 'page';

interface Rule {
  readonly id: string;
  /** The number of the rule, as `e2e/cloud/rules/measure.mjs` and `scripts/ds-gate.sh` hold it. */
  readonly number: string;
  readonly says: string;
}

/** The hard design rules (association_docs#232). This page is the one place where they are read. */
const RULES: Readonly<Record<RulesOf, readonly Rule[]>> = {
  text: [
    { id: 'size', number: '26 · 18 · 16 · 14 · 13 · 12 · 28', says: 'عنوان الصفحة، البطاقة، اسم السجل، النص، الصغير، التسمية، الرقم. لا مقاس غيرها. على الهاتف: عنوان الصفحة 20 ونص الحقل 16.' },
    { id: 'weight', number: '400 · 500 · 700', says: 'ثلاثة أوزان فقط.' },
    { id: 'cut', number: '0', says: 'عدد الكلمات المقصوصة في الأزرار والتبويبات والقوائم والعناوين وأسماء الحقول: صفر.' },
    { id: 'contrast', number: '4.5 : 1', says: 'أقل تباين بين النص وخلفيته.' },
    { id: 'line-length', number: '80', says: 'فقرة النص وحدها محدودة العرض: نحو 80 حرفًا في السطر. غيرها يأخذ عرض الشاشة كله.' },
    { id: 'numbers', number: '0', says: 'أرقام العمود كلها عند حافة واحدة، بلا أي فرق. النص يبدأ من اليمين، ولا يتوسط إلا في الزر والتبويب والشارة والرسالة الفارغة.' },
  ],
  space: [{ id: 'space', number: '4 · 8 · 12 · 16 · 24 · 32 · 40 · 48', says: 'كل مسافة من هذه الأرقام: 16 بين البطاقات، و16 أو 24 داخل البطاقة. لا 20.' }],
  button: [
    { id: 'height', number: '38 · 32 · 44', says: 'ارتفاع كل زر 38. داخل صف الجدول والترقيم 32. وعلى كل عرض حتى 900 يصير 44.' },
    { id: 'letters', number: '1.5', says: 'حروف الزر في وسطه: لا تبعد أكثر من 1.5 لأعلى أو لأسفل، ولا أكثر من 1 لجانب.' },
    { id: 'icon', number: '18 · 8', says: 'الأيقونة 18 وبينها وبين الكلمة 8. زر الأيقونة وحدها مربع وله اسم لقارئ الشاشة.' },
    { id: 'sides', number: '16 · 12', says: 'على كل جانب 16، وفي زر الصف 12. الزر بعرض كلمته، ولا يملأ العرض إلا أسفل شاشة الهاتف.' },
    { id: 'one-main', number: '1', says: 'زر أساسي واحد في الصفحة أو النافذة.' },
    { id: 'busy', number: '0', says: 'يتغير حجم الزر بصفر عند المرور والتركيز والتعطيل وأثناء العمل.' },
  ],
  place: [
    { id: 'page-main', number: '0', says: 'الزر الأساسي في آخر صف العنوان، وبعده عن الحافة اليسرى صفر. وحتى عرض 900 يثبت فوق الشريط السفلي. الزر الخطر آخر الأزرار.' },
    { id: 'row-buttons', number: '32', says: 'أزرار الصف في العمود الأخير، في وسط ارتفاعه، وتبدأ في كل الصفوف عند خط واحد.' },
  ],
  field: [
    { id: 'line', number: '38 · 44', says: 'الحقل والزر بجانبه بارتفاع واحد وعلى خط واحد، ويبقيان عليه إذا ظهر خطأ تحت الحقل.' },
    { id: 'name', number: '4 · 4', says: 'الاسم فوق الحقل بـ 4، والخطأ أو الملاحظة تحته بـ 4.' },
    { id: 'columns', number: '1 : 1', says: 'أعمدة الحقول متساوية، وعمود واحد على الهاتف وفي النافذة الضيقة.' },
  ],
  tab: [{ id: 'tab', number: '44 · 40', says: 'التبويب 44 وعنصر القائمة 40: ليسا زرين، فلا يأخذان ارتفاع الزر.' }],
  row: [
    { id: 'row-height', number: '1', says: 'ارتفاع واحد لكل صفوف القائمة، والمحتوى في وسطه.' },
    { id: 'row-name', number: '1', says: 'الاسم الطويل سطر واحد ينتهي بـ «…»، ويظهر كاملًا في السجل.' },
    { id: 'rows-fit', number: '5', says: 'تظهر الصفوف التي تتسع لها النافذة. إذا اتسعت لأقل من 5، أو طُلب أكثر، تحركت الصفوف وحدها داخل القائمة.' },
    { id: 'titles', number: '0', says: 'عناوين الأعمدة ثابتة فوق الصفوف المتحركة: تتحرك بصفر.' },
    { id: 'loading', number: '0', says: 'التحميل يأخذ مكان البيانات نفسه: لا يتحرك شيء حين تصل.' },
  ],
  card: [
    { id: 'cards', number: '1', says: 'البطاقات المتجاورة بعرض واحد وتبدأ عند خط واحد. أكبر فرق 1.' },
    { id: 'card-save', number: '1', says: 'زر الحفظ في البطاقة أسفلها، في أول السطر.' },
    { id: 'figures', number: '3', says: 'صناديق الأرقام متساوية، ولا أكثر من 3 في الصف على الهاتف.' },
  ],
  window: [
    { id: 'fixed', number: '0', says: 'العنوان في أعلى النافذة والأزرار في أسفلها: يتحركان بصفر، والمحتوى وحده يتحرك.' },
    { id: 'foot', number: '1 · 2 · 3', says: 'الزر الأساسي أولًا، ثم غيره، ثم «إلغاء» أو «إغلاق» في الآخر.' },
    { id: 'danger', number: '0', says: 'عدد الأزرار الخطرة في مكان الزر الأساسي صفر: يبقى المكان الأول خاليًا، ويقف هو بجانب «إلغاء».' },
    { id: 'narrow', number: '0', says: 'ما يُقص حين تضيق النافذة: صفر. ما كان متجاورًا يصير تحت بعضه.' },
  ],
  page: [
    { id: 'fit', number: '100%', says: 'الصفحة بطول النافذة وعرضها تمامًا، ولا تتحرك في أي اتجاه.' },
    { id: 'home', number: '3 · 2 · 1', says: 'الصفحة الأولى في نافذة صغيرة: أعمدة أكثر إن اتسع العرض، ثم صفوف أقل في كل قسم مع «عرض الكل»، ثم تتحرك الأقسام داخل مساحتها.' },
    { id: 'one-scroll', number: '1', says: 'منطقة واحدة تتحرك تحت المؤشر، ولا منطقة متحركة داخل أخرى.' },
  ],
};

/**
 * The rules of one part, beside it: the number, the sentence, how it looks right and how it looks wrong. The right one is the
 * shared part itself. The wrong one is the same part with one size changed; it is only a picture (`inert`, hidden from a screen
 * reader), so the browser check does not measure it.
 */
@Component({
  selector: 'app-ds-rules',
  imports: [AmsButton, AmsField, AmsIcon, AmsTabs, NgTemplateOutlet],
  styleUrl: './ds-rules.scss',
  template: `
    @for (r of rules(); track r.id) {
      <div class="rule" [attr.data-rule]="r.id">
        <p class="rule__says"><b>{{ r.number }}</b>{{ r.says }}</p>
        <div class="rule__side">
          <span class="rule__tag">صحيح</span>
          <div class="rule__box"><ng-container [ngTemplateOutlet]="sample" [ngTemplateOutletContext]="{ $implicit: r.id, wrong: false }" /></div>
        </div>
        <div class="rule__side rule__side--wrong">
          <span class="rule__tag">خطأ</span>
          <div class="rule__box" inert aria-hidden="true"><ng-container [ngTemplateOutlet]="sample" [ngTemplateOutletContext]="{ $implicit: r.id, wrong: true }" /></div>
        </div>
      </div>
    }

    <ng-template #sample let-id let-wrong="wrong">
      @switch (id) {
        @case ('size') {
          <span class="s-title" [style.font-size.px]="wrong ? 23 : null">الأصناف</span>
          <span [style.font-size.px]="wrong ? 15 : null">بقوليات وحبوب</span>
        }
        @case ('weight') {
          <span class="s-line"><span class="s-bold" [style.font-weight]="wrong ? 600 : null">عدس أصفر</span><span [style.font-weight]="wrong ? 300 : null">بقوليات وحبوب</span></span>
        }
        @case ('cut') {
          <span [style.overflow]="wrong ? 'hidden' : null" [style.inline-size.px]="wrong ? 88 : null"><ams-button>إضافة مستند جديد</ams-button></span>
        }
        @case ('contrast') {
          <span [style.color]="wrong ? 'var(--text-4)' : 'var(--text-2)'">آخر حركة أمس</span>
        }
        @case ('line-length') {
          <span class="s-lines" [class.s-lines--wrong]="wrong"><i></i><i></i><i></i></span>
        }
        @case ('numbers') {
          <span class="s-numbers num" [class.s-numbers--wrong]="wrong" dir="ltr"><span>1,250.00</span><span>75.50</span><span>9.00</span></span>
        }
        @case ('space') {
          <span class="s-cards" [style.gap.px]="wrong ? 20 : null"><i></i><i></i></span>
        }
        @case ('height') {
          <span class="s-line">
            <ams-button variant="primary">حفظ</ams-button>
            <span class="s-bare" [style.--ctl-h]="wrong ? '50px' : null" [style.--ctl-h-touch]="wrong ? '56px' : null"><ams-button>إلغاء</ams-button></span>
          </span>
        }
        @case ('letters') {
          <span class="s-bare" [style.--letters-drop]="wrong ? '14px' : null"><ams-button>حفظ</ams-button></span>
        }
        @case ('icon') {
          <span class="s-bare" [style.--s2]="wrong ? '0px' : null"><ams-button><ams-icon name="download" />تصدير</ams-button></span>
        }
        @case ('sides') {
          <span class="s-bare" [style.--s4]="wrong ? '2px' : null"><ams-button>استلام</ams-button></span>
        }
        @case ('one-main') {
          <span class="s-line"><ams-button variant="primary">حفظ</ams-button><ams-button [variant]="wrong ? 'primary' : 'secondary'">طباعة</ams-button></span>
        }
        @case ('busy') {
          <span class="s-line"><ams-button variant="primary">حفظ التعديل</ams-button><ams-button variant="primary" [busy]="!wrong">{{ wrong ? '…' : 'حفظ التعديل' }}</ams-button></span>
        }
        @case ('page-main') {
          <span class="s-line s-line--wide"><b class="s-title">الأصناف</b>@if (!wrong) {<span class="s-push"></span>}<ams-button variant="primary">صنف جديد</ams-button></span>
        }
        @case ('row-buttons') {
          <ul class="s-rows">
            @for (n of names; track n) {
              <li><span [class.s-name]="!wrong">{{ n }}</span><ams-button size="sm">فتح</ams-button></li>
            }
          </ul>
        }
        @case ('line') {
          <div class="ams-field-line s-wide" [class.s-low]="wrong">
            <ams-field label="رقم الفاتورة" error="هذا الحقل مطلوب." />
            <ams-button>بحث</ams-button>
          </div>
        }
        @case ('name') {
          <div class="s-wide" [style.--s1]="wrong ? '16px' : null"><ams-field label="رقم الفاتورة" hint="كما في الورقة" /></div>
        }
        @case ('columns') {
          <div class="formgrid s-wide" [style.grid-template-columns]="wrong ? '1fr 3fr' : null"><ams-field label="الكمية" /><ams-field label="السعر" /></div>
        }
        @case ('tab') {
          <span class="s-bare" [style.--ctl-h-touch]="wrong ? '26px' : null"><ams-tabs label="مثال على التبويب" [idPrefix]="wrong ? 'ds-rule-wrong-' : 'ds-rule-'" [tabs]="tabs" active="now" /></span>
        }
        @case ('row-height') {
          <ul class="s-rows">
            @for (n of names; track n) {
              <li [style.block-size.px]="wrong && !$first ? 72 : null" [style.align-items]="wrong ? 'start' : null">{{ n }}</li>
            }
          </ul>
        }
        @case ('row-name') {
          <ul class="s-rows s-rows--narrow">
            <li [style.block-size]="wrong ? 'auto' : null"><span [class.ams-row__name]="!wrong">مخزن المواد الجافة والبقوليات والحبوب والزيوت بقرية سنورس الجديدة بجوار المسجد الكبير</span></li>
          </ul>
        }
        @case ('rows-fit') {
          <span class="s-screen s-list"><b></b>@for (n of five; track n) {<i></i>}@if (wrong) {<i></i><i></i>}<u></u></span>
        }
        @case ('titles') {
          <span class="s-screen s-list">@if (!wrong) {<b></b>}<i></i><i></i><i></i>@if (wrong) {<i></i>}</span>
        }
        @case ('loading') {
          <span class="s-screen s-list"><b></b>@if (wrong) {<i class="s-short"></i>} @else {<i></i><i></i><i></i>}</span>
        }
        @case ('card-save') {
          <span class="s-card"><ams-field label="الحد الأدنى" />@if (wrong) {<span class="s-line"><span class="s-push"></span><ams-button variant="primary">حفظ</ams-button></span>} @else {<ams-button variant="primary">حفظ</ams-button>}</span>
        }
        @case ('cards') {
          <span class="s-cards"><i></i><i [style.flex]="wrong ? '2 1 0' : null" [style.margin-block-start.px]="wrong ? 14 : null"></i></span>
        }
        @case ('figures') {
          <span class="s-cards"><i>8</i><i [style.flex]="wrong ? '3 1 0' : null">120</i><i>3</i></span>
        }
        @case ('fixed') {
          <span class="s-window"><b>صنف جديد</b><i></i><i></i>@if (wrong) {<u>حفظ</u><i></i>} @else {<i></i><u>حفظ</u>}</span>
        }
        @case ('foot') {
          <span class="s-line">
            @if (wrong) {
              <ams-button>إلغاء</ams-button><ams-button variant="ghost">المزيد من التفاصيل</ams-button><ams-button variant="primary">حفظ</ams-button>
            } @else {
              <ams-button variant="primary">حفظ</ams-button><ams-button variant="ghost">المزيد من التفاصيل</ams-button><ams-button>إلغاء</ams-button>
            }
          </span>
        }
        @case ('danger') {
          <span class="s-line s-line--wide">@if (!wrong) {<span class="s-push"></span>}<ams-button variant="danger">حذف</ams-button><ams-button>إلغاء</ams-button></span>
        }
        @case ('narrow') {
          <span class="s-narrow" [class.s-narrow--wrong]="wrong"><i></i><i></i></span>
        }
        @case ('fit') {
          <span class="s-screen" [class.s-screen--long]="wrong"><i></i></span>
        }
        @case ('home') {
          <span class="s-screen" [class.s-screen--long]="wrong"><span class="s-home"><i></i><i></i>@if (wrong) {<i></i><i></i><i></i>}</span></span>
        }
        @case ('one-scroll') {
          <span class="s-screen"><i class="s-bar">@if (wrong) {<i class="s-bar"></i>}</i></span>
        }
      }
    </ng-template>
  `,
})
export class DsRules {
  readonly of = input.required<RulesOf>();
  protected readonly rules = computed(() => RULES[this.of()]);
  protected readonly names = ['سكر', 'زيت عباد الشمس'] as const;
  protected readonly five = [1, 2, 3, 4, 5] as const;
  protected readonly tabs = [
    { id: 'now', label: 'الآن' },
    { id: 'log', label: 'السجل' },
  ];
}
