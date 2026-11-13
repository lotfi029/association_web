import { HttpParams } from '@angular/common/http';
import { keepListState } from '@util/list-state';
import { Component, computed, DestroyRef, inject, signal, WritableSignal } from '@angular/core';
import { Router } from '@angular/router';
import { PagingQuery } from '@core/paging/paging-query';
import { NEED_PRIORITY_LABELS, type NeedPriority, type WaitingItem, type WaitingKind } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { type TabItem } from '@ui/tabs/tabs';
import { formatDateOnly } from '@util/date';
import { totalCount } from '@util/server-paging';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';

const KIND_LABELS: Readonly<Record<WaitingKind, string>> = { family: 'المستفيدون', beneficiary: 'الأفراد', line: 'بنود احتياج' };

const COLUMNS: Readonly<Record<WaitingKind, readonly TableColumn[]>> = {
  family: [
    { key: 'priority', label: 'الأولوية' },
    { key: 'familyNumber', label: 'رقم المستفيد' },
    { key: 'family', label: 'المستفيد' },
    { key: 'since', label: 'منذ' },
    { key: 'days', label: 'أيام الانتظار', numeric: true },
    { key: 'reason', label: 'السبب' },
  ],
  beneficiary: [
    { key: 'priority', label: 'الأولوية' },
    { key: 'person', label: 'الفرد' },
    { key: 'family', label: 'المستفيد' },
    { key: 'since', label: 'منذ' },
    { key: 'days', label: 'أيام الانتظار', numeric: true },
    { key: 'reason', label: 'السبب' },
  ],
  line: [
    { key: 'linePriority', label: 'الأولوية' },
    { key: 'need', label: 'الاحتياج' },
    { key: 'category', label: 'البند' },
    { key: 'family', label: 'المستفيد' },
    { key: 'person', label: 'الفرد' },
    { key: 'since', label: 'منذ' },
    { key: 'days', label: 'أيام الانتظار', numeric: true },
    { key: 'reason', label: 'السبب' },
  ],
};

/**
 * FC W3 (plan §5 «قائمة الانتظار»): one list, three kinds — families (status «قائمة انتظار»), persons (waiting on) and
 * need lines (status «انتظار») — oldest first, server-paged (`page` 0-based, `X-Total-Count`), searchable by name or
 * number. A row opens the family. A sensitive (medical) line never reaches a caller without Health (the server drops it).
 */
@Component({
  selector: 'app-waiting-list-page',
  imports: [AmsCard, AmsDate, AmsEmpty, AmsPagedTable, AmsCellTemplateDirective, AmsPill, AmsSegmented],
  template: `
    <div class="pagehead">
      <div>
        <h1>قائمة الانتظار</h1>
        <p>المستفيدون والأفراد وبنود الاحتياج المؤجلة، حسب الأولوية ثم الأقدم.</p>
      </div>
    </div>
    <ams-card [flush]="true">
      <div class="toolbar">
        <ams-segmented label="نوع الانتظار" [options]="kindSegments()" [value]="kind()" (valueChange)="kind.set($any($event))" data-testid="waiting-kinds" />
        <input class="ams-field searchbox" aria-label="بحث" placeholder="ابحث بالاسم أو الرقم" [value]="searchText()" (input)="typed($any($event.target).value)" data-testid="waiting-search" />
      </div>
      @if (list.isLoading() && !list.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (list.error()) {
        <ams-empty message="تعذّر تحميل قائمة الانتظار." data-testid="waiting-error" />
      } @else if (items().length === 0) {
        <ams-empty [message]="searchText().trim() ? 'لا نتائج للبحث.' : 'لا أحد في الانتظار.'" />
      } @else {
        <ams-paged-table
          [columns]="columns()"
          [rows]="items()"
          [page]="paging.page()"
          [pageSize]="paging.pageSize()"
          [totalCount]="total()"
          (pageChanged)="paging.changed($event)"
          [rowId]="rowId"
          [cellText]="cellText"
          (rowClicked)="open($event)"
          data-testid="waiting-table"
        >
          <ng-template amsCellTemplate="priority" let-row>
            @if (row.priority; as p) {
              <ams-pill [variant]="priorityVariant(p.colorToken)">{{ p.nameAr }}</ams-pill>
            } @else {
              —
            }
          </ng-template>
          <ng-template amsCellTemplate="linePriority" let-row>
            @if (row.linePriority; as lp) {
              <ams-pill [variant]="lp === 'Urgent' ? 'danger' : 'neutral'">{{ linePriorityLabel(lp) }}</ams-pill>
            } @else {
              —
            }
          </ng-template>
          <ng-template amsCellTemplate="familyNumber" let-row><span dir="ltr">{{ row.familyNumber }}</span></ng-template>
          <ng-template amsCellTemplate="need" let-row><span dir="ltr">{{ row.needNumber ?? '—' }}</span></ng-template>
          <ng-template amsCellTemplate="since" let-row><ams-date [value]="row.since" /></ng-template>
        </ams-paged-table>
      }
    </ams-card>
  `,
  styles: `
    .pagehead {
      display: flex;
      justify-content: space-between;
      margin-bottom: var(--s4);
      h1 {
        margin: 0;
        font-size: var(--fs-page);
        color: var(--heading);
      }
      p {
        margin: var(--s1) 0 0;
        color: var(--text-3);
      }
    }
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s3);
      padding: var(--s3) var(--s4);
      border-bottom: 1px solid var(--border);
    }
    .searchbox {
      flex: 1;
      min-width: 200px;
    }
    .loading {
      padding: var(--s5);
      color: var(--text-3);
    }
  `,
})
export class WaitingListPage {
  private readonly api = inject(NeedsApiService);
  private readonly router = inject(Router);

  protected readonly kind = signal<WaitingKind>('family');
  protected readonly searchText = signal('');
  /** FC-FIX-1: the search the list asks with - 300 ms after the last keystroke (one request, one page reset). */
  private readonly appliedSearch = signal('');
  // RVF: the filters come back after «رجوع» (util/list-state).
  private readonly keptState = keepListState('waiting', {
    kind: this.kind as WritableSignal<unknown>,
    searchText: this.searchText as WritableSignal<unknown>,
    appliedSearch: this.appliedSearch as WritableSignal<unknown>,
  });
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly counts = safeRxResource({ stream: () => this.api.waitingCounts() });
  /** RD2 (R5.4): the three kinds as segments, each with its count. */
  protected readonly kindSegments = computed<readonly SegmentOption[]>(() => this.kindTabs().map((t) => ({ value: t.id, label: t.count === null ? t.label : `${t.label} (${t.count})` })));
  protected readonly kindTabs = computed<readonly TabItem[]>(() => {
    const c = (this.counts.hasValue() ? this.counts.value() : undefined);
    const n = (k: WaitingKind): number | null => (c ? (k === 'family' ? c.families : k === 'beneficiary' ? c.beneficiaries : c.lines) : null);
    return (Object.keys(KIND_LABELS) as WaitingKind[]).map((k) => ({ id: k, label: KIND_LABELS[k], count: n(k) }));
  });

  private readonly query = computed(() => ({ kind: this.kind(), searchText: this.appliedSearch().trim() }));

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
  }

  protected typed(value: string): void {
    this.searchText.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.appliedSearch.set(value), 300);
  }
  protected readonly paging = new PagingQuery(() => this.query(), { firstPage: 0, total: (): number => this.total() });
  protected readonly list = safeHttpResource<readonly WaitingItem[]>(() => {
    const q = this.query();
    let params = new HttpParams({ fromObject: { kind: q.kind, ...this.paging.params() } });
    if (q.searchText) params = params.set('searchText', q.searchText);
    return { url: '/api/waiting-list', params };
  });
  protected readonly items = computed(() => (this.list.hasValue() ? this.list.value() : undefined) ?? []);
  protected readonly total = computed(() => totalCount(this.list.headers(), this.items().length));
  protected readonly columns = computed(() => COLUMNS[this.kind()]);

  protected readonly priorityVariant = priorityVariant;
  protected readonly linePriorityLabel = (p: NeedPriority): string => NEED_PRIORITY_LABELS[p];
  protected readonly rowId = (row: WaitingItem): string => `${row.kind}:${row.needLineId ?? row.beneficiaryId ?? row.familyId}`;
  protected readonly cellText = (row: WaitingItem, key: string): string => {
    switch (key) {
      case 'priority':
        return row.priority?.nameAr ?? '—';
      case 'linePriority':
        return row.linePriority ? NEED_PRIORITY_LABELS[row.linePriority] : '—';
      case 'familyNumber':
        return row.familyNumber;
      case 'family':
        return `${row.familyNameAr} (${row.familyNumber})`;
      case 'person':
        return row.beneficiaryNameAr ?? '—';
      case 'need':
        return row.needNumber ?? '—';
      case 'category':
        return row.categoryAr ?? '—';
      case 'since':
        return row.since ? formatDateOnly(row.since) : '—';
      case 'days':
        return String(row.daysWaiting);
      case 'reason':
        return row.reason ?? '—';
      default:
        return '';
    }
  };

  protected open(row: WaitingItem): void {
    // FC-FIX-2: a line opens «الاحتياجات», a person «أفراد الأسرة», a family its page.
    const section = row.kind === 'line' ? 'needs' : row.kind === 'beneficiary' ? 'members' : null;
    // RD2 (P10, S3): the household page's own tab, with this list to come back to.
    void this.router.navigate(section ? ['/beneficiaries', row.familyId, section] : ['/beneficiaries', row.familyId], { queryParams: { returnUrl: this.router.url } });
  }
}
