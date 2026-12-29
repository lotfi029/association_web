// PROTOTYPE - throwaway. (ج) «الملف»: one sponsor at a time. A narrow list to pick from, and the sponsor's file open beside it.
import { Component, computed, signal } from '@angular/core';
import { money } from '@core/format/format';
import type { SponsorListItem } from '@data/sponsors/sponsors-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';
import { seesMoney, sponsors, wouldDo } from './prototype-data';
import { SponsorFile } from './sponsor-file';

@Component({
  selector: 'app-sponsors-variant-c',
  imports: [AmsButton, AmsContactLinks, AmsPageFrame, AmsPill, SponsorFile],
  template: `
    <ams-page-frame>
      <h1 frameTitle>الكفلاء</h1>
      <ams-button frameMain variant="primary" (click)="wouldDo('نافذة «كفيل جديد» كما هي اليوم')">كفيل جديد</ams-button>
      <div class="two" [class.two--file]="onFile()">
        <aside>
          <label class="find"><span class="sr-only">بحث</span><input type="search" placeholder="ابحث بالاسم أو الهاتف" [value]="search()" (input)="search.set($any($event.target).value)" /></label>
          <ul>
            @for (s of found(); track s.id) {
              <li>
                <button type="button" [class.on]="s.id === current()?.id" [attr.aria-current]="s.id === current()?.id" (click)="pick(s.id)">
                  <span class="who"><b class="ams-row__name">{{ s.nameAr }}</b><span class="ams-row__sub">{{ type(s.supplierType) }}</span></span>
                  @if ((s.totalDue ?? 0) > 0) { <span class="due" [class.due--late]="s.isLate">{{ money(s.totalDue) }}</span> }
                  @else if (!s.isActive) { <span class="off">غير نشط</span> }
                </button>
              </li>
            } @empty { <li class="none">لا نتائج.</li> }
          </ul>
        </aside>
        @if (current(); as s) {
          <section [attr.aria-label]="s.nameAr">
            <header>
              <span class="back"><ams-button size="sm" (click)="onFile.set(false)">كل الكفلاء</ams-button></span>
              <div class="head">
                <h2>{{ s.nameAr }}</h2>
                <ams-pill [variant]="s.isLate ? 'danger' : s.isActive ? 'success' : 'archived'">{{ s.isLate ? 'متأخر' : s.isActive ? 'نشط' : 'غير نشط' }}</ams-pill>
                <span class="sub">{{ type(s.supplierType) }}@if (s.contactPerson) { · مسؤول التواصل: {{ s.contactPerson }} }</span>
              </div>
              <div class="acts">
                <ams-contact-links [phone]="s.phone" [name]="s.nameAr" />
                <ams-button variant="primary" (click)="wouldDo('نافذة «تسجيل دفعة» من ' + s.nameAr)">تسجيل دفعة</ams-button>
                <ams-button (click)="wouldDo('نافذة «كفالة جديدة» لهذا الكفيل')">كفالة جديدة</ams-button>
                <ams-button variant="ghost" (click)="wouldDo('نافذة «تعديل» كما هي اليوم')">تعديل</ams-button>
              </div>
            </header>
            <div class="body"><app-sponsor-file [s]="s" /></div>
          </section>
        }
      </div>
    </ams-page-frame>
  `,
  styles: `
    h1 { margin: 0; font-size: var(--fs-page); }
    .two { display: grid; grid-template-columns: 340px minmax(0, 1fr); gap: var(--s4); height: var(--proto-c, calc(100dvh - 152px)); }
    aside, section { display: flex; flex-direction: column; min-height: 0; border: 1px solid var(--border-card); border-radius: var(--r-card); background: var(--surface); overflow: hidden; }
    .find { padding: var(--s3); border-bottom: 1px solid var(--border); }
    .find input { width: 100%; height: var(--ctl-h-auto); padding: 0 var(--s4); border: 1px solid var(--border-2); border-radius: var(--r-pill); font: inherit; background: var(--surface); }
    ul { flex: 1; min-height: 0; margin: 0; padding: 0 0 var(--s7); list-style: none; overflow: hidden auto; }
    li button { display: flex; align-items: center; justify-content: space-between; gap: var(--s2); width: 100%; min-height: 60px; padding: var(--s2) var(--s4); border: 0; border-bottom: 1px solid var(--border); border-inline-start: 4px solid transparent; background: transparent; font: inherit; text-align: start; cursor: pointer; }
    li button:hover { background: var(--row-hover); }
    li button.on { background: var(--accent-bg); border-inline-start-color: var(--accent); }
    .who { min-width: 0; }
    .who b { font-size: var(--fs-body); }
    .due { white-space: nowrap; font-weight: 700; color: var(--text-2); font-size: var(--fs-sm); }
    .due--late { color: var(--danger); }
    .off, .none { color: var(--text-3); font-size: var(--fs-sm); white-space: nowrap; }
    .none { padding: var(--s4); }
    header { padding: var(--s4) var(--s5); border-bottom: 1px solid var(--border); display: grid; gap: var(--s3); }
    .head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s1) var(--s3); }
    h2 { margin: 0; font-size: var(--fs-card); color: var(--heading); }
    .sub { flex-basis: 100%; color: var(--text-3); }
    .acts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
    .body { flex: 1; min-height: 0; overflow: hidden auto; padding: var(--s4) var(--s5) var(--s8); }
    .back { display: none; }
    @media (max-width: 900px) {
      .two { grid-template-columns: minmax(0, 1fr); height: auto; }
      .two:not(.two--file) section, .two--file aside { display: none; }
      .back { display: block; justify-self: start; }
      ul, .body { overflow: visible; }
    }
  `,
})
export class VariantC {
  protected readonly wouldDo = wouldDo;
  protected readonly money = money;
  protected readonly seesMoney = seesMoney;
  protected readonly type = (t: string) => enumLabel('supplierType', t);
  protected readonly search = signal('');
  private readonly picked = signal<string | null>(null);
  /** A phone shows the list, then the file. */
  protected readonly onFile = signal(false);
  protected readonly found = computed(() => sponsors().filter((s) => `${s.nameAr} ${s.phone ?? ''} ${s.contactPerson ?? ''}`.includes(this.search().trim())));
  protected readonly current = computed<SponsorListItem | null>(() => sponsors().find((s) => s.id === this.picked()) ?? this.found()[0] ?? null);
  protected pick(id: string): void {
    this.picked.set(id);
    this.onFile.set(true);
  }
}
