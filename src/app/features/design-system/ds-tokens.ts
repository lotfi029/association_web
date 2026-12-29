import { Component } from '@angular/core';
import { number } from '@core/format/format';
import { AmsBrandMark } from '@ui/brand-mark/brand-mark';
import { AmsPill } from '@ui/pill/pill';
import { DsRules } from './ds-rules';

/** D0: the DesignSystem artboard's token panels (surfaces, identity, tones, type, radii/spacing), read from the live
 * CSS variables — a child of the design-system page so each stylesheet stays inside the component-style budget. */
@Component({
  selector: 'app-ds-tokens',
  imports: [AmsBrandMark, AmsPill, DsRules],
  styleUrl: './ds-tokens.scss',
  host: { style: 'display: contents' },
  template: `
        <section class="panel">
          <h2>الأسطح والنصوص</h2>
          <div class="ds__swatches ds__swatches--5">
            @for (sw of surfaceSwatches; track sw.token) {
              <div class="ds__swatch">
                <div class="ds__chip" [style.background]="'var(' + sw.token + ')'"></div>
                <b><bdi dir="ltr">{{ sw.token }}</bdi></b>
                <span>{{ sw.role }}</span>
              </div>
            }
          </div>
          <div class="ds__swatches ds__swatches--3">
            @for (sw of textSwatches; track sw.token) {
              <div class="ds__textsw">
                <div class="ds__dot" [style.background]="'var(' + sw.token + ')'"></div>
                <div><b><bdi dir="ltr">{{ sw.token }}</bdi></b><span>{{ sw.role }}</span></div>
              </div>
            }
          </div>
        </section>

        <section class="panel">
          <h2>اللون الأساسي والهوية</h2>
          <div class="ds__swatches ds__swatches--4">
            @for (sw of accentSwatches; track sw.token) {
              <div class="ds__swatch">
                <div class="ds__chip" [style.background]="'var(' + sw.token + ')'"></div>
                <b><bdi dir="ltr">{{ sw.token }}</bdi></b>
                <span>{{ sw.role }}</span>
              </div>
            }
          </div>
          <div class="ds__brand">
            <ams-brand-mark class="ds__mark" />
            <div><b>رواد</b><span>للأعمال الخيرية</span></div>
            <span class="ds__mark-dark"><ams-brand-mark [height]="72" /></span>
            <span class="ds__brand-note">الشعار رسم واحد يأخذ لون النص حوله: داكن في القائمة، وأبيض على الأرضية الداكنة. عناصر الواجهة التفاعلية تستخدم اللون الأساسي.</span>
          </div>
        </section>

        <section class="panel panel--wide">
          <div class="ds__title-row"><h2>ألوان الحالات</h2><span>خلفية · نص · حد. اللون يعبّر عن الحالة فقط.</span></div>
          <div class="ds__swatches ds__swatches--6">
            @for (tone of tones; track tone.variant) {
              <div class="ds__tone" [class]="'ds__tone ds__tone--' + tone.variant">
                <ams-pill [variant]="tone.variant">{{ tone.label }}</ams-pill>
                <b><bdi dir="ltr">{{ tone.variant }}</bdi></b>
              </div>
            }
          </div>
        </section>

        <section class="panel">
          <h2>الخطوط</h2>
          <div class="ds__type"><span dir="ltr">26 / 700</span><span class="ds__t-page">عنوان الصفحة</span></div>
          <div class="ds__type"><span dir="ltr">18 / 700</span><span class="ds__t-card">عنوان البطاقة</span></div>
          <div class="ds__type"><span dir="ltr">16 / 700</span><span class="ds__t-name">اسم السجل في القائمة</span></div>
          <div class="ds__type"><span dir="ltr">14 / 400</span><span>النص كله: الجداول والنماذج والأزرار</span></div>
          <div class="ds__type"><span dir="ltr">13 / 400</span><span class="ds__t-small">السطر الصغير تحت الاسم</span></div>
          <div class="ds__type"><span dir="ltr">12 / 700</span><span class="ds__t-label">رؤوس الأعمدة والتسميات</span></div>
          <div class="ds__type"><span dir="ltr">28 / 700</span><span class="ds__t-kpi num">{{ kpiDemo }}</span></div>
          <app-ds-rules of="text" />
        </section>

        <section class="panel">
          <h2>الزوايا والظلال والمسافات</h2>
          <div class="ds__radii">
            @for (r of radii; track r.token) {
              <div class="ds__radius"><div [style.border-radius]="'var(' + r.token + ')'"></div><span>{{ r.role }}</span></div>
            }
          </div>
          <div class="ds__spacing">
            @for (sp of spacing; track sp) {
              <div><i [style.width]="'var(' + sp + ')'"></i><span dir="ltr">{{ sp }}</span></div>
            }
          </div>
          <app-ds-rules of="space" />
        </section>
  `,
})
export class DsTokens {
  protected readonly surfaceSwatches = [
    { token: '--surface', role: 'البطاقات' },
    { token: '--bg', role: 'خلفية الصفحة' },
    { token: '--subsurface', role: 'سطح ثانوي' },
    { token: '--border', role: 'الحدود' },
    { token: '--border-2', role: 'حدود الحقول' },
  ] as const;
  protected readonly textSwatches = [
    { token: '--text', role: 'العناوين والمحتوى' },
    { token: '--text-2', role: 'الوصف ورؤوس الجداول' },
    { token: '--text-4', role: 'للزخرفة فقط، لا للنص' },
  ] as const;
  protected readonly accentSwatches = [
    { token: '--accent', role: 'الأساسي' },
    { token: '--accent-h', role: 'عند المرور' },
    { token: '--accent-bg', role: 'خلفية فاتحة' },
    { token: '--heading', role: 'العناوين والشعار' },
  ] as const;
  protected readonly tones = [
    { variant: 'success', label: 'نشط · معتمد' },
    { variant: 'warning', label: 'قيد المراجعة' },
    { variant: 'danger', label: 'مرفوض · متأخر' },
    { variant: 'info', label: 'إذن بالساعات' },
    { variant: 'accent', label: 'مُرسل للمخزن' },
    { variant: 'neutral', label: 'مسودة · مؤرشف' },
  ] as const;
  protected readonly radii = [
    { token: '--r-input', role: '10 · حقول وأزرار' },
    { token: '--r-card', role: '16 · بطاقات' },
    { token: '--r-modal', role: '20 · نوافذ' },
    { token: '--r-pill', role: '999 · شارات' },
  ] as const;
  protected readonly spacing = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s7', '--s8'] as const;
  protected readonly kpiDemo = number(12450);
}
