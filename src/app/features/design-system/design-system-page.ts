import { Component, signal } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsMetric } from '@ui/metric/metric';
import { AmsPill } from '@ui/pill/pill';

/**
 * G2's proof page — every ui/ component rendered, with a theme toggle so both light and dark can
 * be checked without leaving the page. Not routed behind a permission guard: it's a developer
 * tool, not part of the HR product surface.
 */
@Component({
  selector: 'app-design-system-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsIcon, AmsMetric, AmsPill],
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
        </div>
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
    </div>
  `,
})
export class DesignSystemPage {
  protected readonly theme = signal<'light' | 'dark'>('light');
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
}
