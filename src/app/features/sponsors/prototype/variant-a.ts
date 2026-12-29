// PROTOTYPE - throwaway. (أ) «القائمة»: find a sponsor. One full-width table, ready lists, a row opens the side window.
import { Component, computed, signal } from '@angular/core';
import { money } from '@core/format/format';
import type { SponsorListItem } from '@data/sponsors/sponsors-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { seesMoney, sponsors, wouldDo } from './prototype-data';
import { SponsorFile } from './sponsor-file';

const LISTS: readonly { key: string; label: string; money?: boolean; has: (s: SponsorListItem) => boolean }[] = [
  { key: 'all', label: 'الكل', has: () => true },
  { key: 'late', label: 'متأخرات', money: true, has: (s) => (s.lateEarlierMonths ?? 0) > 0 },
  { key: 'due', label: 'مطلوب هذا الشهر', money: true, has: (s) => (s.remainingThisMonth ?? 0) > 0 },
  { key: 'advance', label: 'لهم رصيد', money: true, has: (s) => (s.advance ?? 0) > 0 },
  { key: 'kitchen', label: 'يرعون المطبخ', has: (s) => !!s.sponsorsKitchen },
  { key: 'inactive', label: 'غير نشط', has: (s) => !s.isActive },
];

@Component({
  selector: 'app-sponsors-variant-a',
  imports: [AmsButton, AmsCellTemplateDirective, AmsContactLinks, AmsDrawer, AmsListFrame, AmsPagedTable, AmsPageFrame, AmsPill, SponsorFile],
  template: `
    <ams-page-frame>
      <ams-list-frame heading="الكفلاء" testId="proto-a" searchLabel="بحث" searchPlaceholder="ابحث بالاسم أو الهاتف أو مسؤول التواصل" [search]="search()" [hasFilters]="true"
        [lists]="lists()" [rowCount]="found().length" emptyTitle="لا نتائج." (searchTyped)="search.set($event); page.set(1)" (listPicked)="list.set($event); page.set(1)"
        (filtersOpened)="wouldDo('نافذة «تصفية» كما هي اليوم')" (fitRows)="fit.set($event)">
        <span listSummary><span dir="ltr">{{ found().length }}</span> كفيل</span>
        <ams-button listCreate variant="primary" (click)="wouldDo('نافذة «كفيل جديد» كما هي اليوم')">كفيل جديد</ams-button>
        <ams-paged-table label="الكفلاء" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns()" [rows]="rows()" [page]="page()" [pageSize]="size()" [fitSize]="fit()" [fitting]="chosen() === null"
          [totalCount]="found().length" [rowId]="rowId" [cellText]="cell" (pageChanged)="paged($event)" (rowClicked)="open.set($event)">
          <ng-template amsCellTemplate="name" let-row>
            <span class="ams-row__name" [title]="row.nameAr">{{ row.nameAr }}</span>
            <span class="ams-row__sub">{{ type(row.supplierType) }}@if (row.contactPerson) { · {{ row.contactPerson }} }</span>
          </ng-template>
          <ng-template amsCellTemplate="status" let-row>
            <ams-pill [variant]="row.isLate ? 'danger' : row.isActive ? 'success' : 'archived'">{{ row.isLate ? 'متأخر' : row.isActive ? 'نشط' : 'غير نشط' }}</ams-pill>
          </ng-template>
          <ng-template amsCellTemplate="due" let-row><b [class.neg]="row.isLate">{{ money(row.totalDue) }}</b></ng-template>
          <ng-template amsCellTemplate="contact" let-row><ams-contact-links [phone]="row.phone" [name]="row.nameAr" [compact]="true" /></ng-template>
        </ams-paged-table>
      </ams-list-frame>
    </ams-page-frame>
    <ams-drawer sizeKey="proto-sponsor" [open]="open() !== null" [title]="open()?.nameAr ?? ''" [meta]="open() ? type(open()!.supplierType) : null" (closed)="open.set(null)">
      @if (open(); as s) {
        <ams-contact-links [phone]="s.phone" [email]="s.email" [name]="s.nameAr" />
        <app-sponsor-file class="file" [s]="s" />
      }
      <span amsDrawerFoot>
        <ams-button variant="primary" (click)="wouldDo('نافذة «تسجيل دفعة» لهذا الكفيل')">تسجيل دفعة</ams-button>
        <ams-button (click)="wouldDo('نافذة «كفالة جديدة» لهذا الكفيل')">كفالة جديدة</ams-button>
      </span>
    </ams-drawer>
  `,
  styles: `
    .neg { color: var(--danger); }
    .file { display: block; margin-top: var(--s4); }
    [amsDrawerFoot] { display: flex; gap: var(--s2); }
    ams-contact-links ::ng-deep .ams-contact--compact { flex-wrap: nowrap; }
  `,
})
export class VariantA {
  protected readonly wouldDo = wouldDo;
  protected readonly money = money;
  protected readonly type = (t: string) => enumLabel('supplierType', t);
  protected readonly search = signal('');
  protected readonly list = signal('all');
  protected readonly page = signal(1);
  protected readonly fit = signal(5);
  protected readonly chosen = signal<number | null>(null);
  protected readonly size = computed(() => this.chosen() ?? this.fit());
  protected readonly open = signal<SponsorListItem | null>(null);

  protected readonly lists = computed(() => LISTS.filter((l) => !l.money || seesMoney()).map((l) => ({ key: l.key, label: l.label, on: l.key === this.list(), count: sponsors().filter(l.has).length })));
  protected readonly found = computed(() => {
    const has = LISTS.find((l) => l.key === this.list())?.has ?? (() => true);
    const q = this.search().trim();
    return sponsors().filter((s) => has(s) && (!q || `${s.nameAr} ${s.phone ?? ''} ${s.contactPerson ?? ''}`.includes(q)));
  });
  protected readonly rows = computed(() => this.found().slice((this.page() - 1) * this.size(), this.page() * this.size()));
  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'name', label: 'الكفيل', stackRole: 'main' },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
    ...(seesMoney()
      ? [
          { key: 'monthly', label: 'الالتزام الشهري', numeric: true, drops: 2 },
          { key: 'due', label: 'المستحق الآن', numeric: true },
          { key: 'advance', label: 'الرصيد', numeric: true, drops: 1 },
          { key: 'last', label: 'آخر دفعة', drops: 3 },
        ]
      : []),
    { key: 'contact', label: 'التواصل', stackRole: 'action' },
  ]);
  protected readonly rowId = (s: SponsorListItem) => s.id;
  protected readonly cell = (s: SponsorListItem, key: string): string =>
    key === 'monthly' ? money(s.monthlyCommitment) : key === 'advance' ? money(s.advance) : key === 'last' ? (s.lastPaymentDate ? formatDateOnly(s.lastPaymentDate) : '—') : s.nameAr;
  protected paged(e: { page: number; pageSize: number }): void {
    if (e.pageSize !== this.size()) this.chosen.set(e.pageSize === this.fit() ? null : e.pageSize);
    this.page.set(e.page);
  }
}
