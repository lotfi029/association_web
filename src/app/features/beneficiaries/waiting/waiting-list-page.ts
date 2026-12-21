import { HttpParams } from '@angular/common/http';
import { keepListState } from '@util/list-state';
import { Component, computed, DestroyRef, inject, signal, WritableSignal } from '@angular/core';
import { Router } from '@angular/router';
import { PagingQuery } from '@core/paging/paging-query';
import type { NeedPriority, WaitingItem, WaitingKind } from '@data/beneficiaries/models/need.model';
import { enumLabel } from '@util/enum-labels';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { type TabItem } from '@ui/tabs/tabs';
import { NARROW_QUERY, mediaSignal } from '@util/media';
import { formatDateOnly } from '@util/date';
import { totalCount } from '@util/server-paging';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';

const KIND_LABELS: Readonly<Record<WaitingKind, string>> = { family: 'المستفيدون', beneficiary: 'الأفراد', need: 'احتياجات غير متاحة' };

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
  need: [
    { key: 'needPriority', label: 'الأولوية' },
    { key: 'need', label: 'الاحتياج' },
    { key: 'category', label: 'التصنيف' },
    { key: 'family', label: 'المستفيد' },
    { key: 'person', label: 'الفرد' },
    { key: 'since', label: 'منذ' },
    { key: 'days', label: 'أيام الانتظار', numeric: true },
    { key: 'reason', label: 'السبب' },
  ],
};

/**
 * FC W3 (plan §5 «قائمة الانتظار»): one list, three kinds — families (status «قائمة انتظار»), persons (waiting on) and,
 * NWF (Q1), «احتياجات غير متاحة» (Draft inventory needs whose item is out of stock) — oldest first, server-paged (`page` 0-based, `X-Total-Count`), searchable by name or
 * number. A row opens the family (a need: its window on the family's needs tab). A sensitive (medical) need never reaches a caller without Health (the server drops it).
 */
@Component({
  selector: 'app-waiting-list-page',
  imports: [AmsCard, AmsDate, AmsEmpty, AmsFitRows, AmsPagedTable, AmsCellTemplateDirective, AmsPill],
  template: `
    <div class="pagehead">
      <div>
        <h1>قائمة الانتظار</h1>
        <p>المستفيدون والأفراد والاحتياجات غير المتاحة، حسب الأولوية ثم الأقدم.</p>
      </div>
    </div>
    <ams-card [flush]="true">
      <div class="toolbar">
        <input class="ams-field searchbox" aria-label="بحث" placeholder="ابحث بالاسم أو الرقم" [value]="searchText()" (input)="typed($any($event.target).value)" data-testid="waiting-search" />
      </div>
      <div class="chips" role="group" aria-label="نوع الانتظار" data-testid="waiting-kinds">
        @for (t of kindTabs(); track t.id) {
          <button type="button" class="chip" [class.is-on]="kind() === t.id" [attr.aria-pressed]="kind() === t.id" (click)="kind.set($any(t.id))" [attr.data-testid]="'waiting-kind-' + t.id">
            {{ t.label }}
            @if (t.count !== null && t.count !== undefined) {
              <span class="chip__n" dir="ltr">{{ t.count }}</span>
            }
          </button>
        }
        <span class="chips__count"><span dir="ltr">{{ total() }}</span> في الانتظار</span>
      </div>
      <div amsFitRows [rowHeight]="narrow() ? 132 : 58" [reserve]="narrow() ? 88 : 130" (fitRows)="fitSize.set($event)">
      @if ((list.isLoading() || !paging.sizeReady()) && !list.hasValue()) {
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
          [fitSize]="paging.fitSize()"
          [fitting]="paging.fitting()"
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
          <ng-template amsCellTemplate="needPriority" let-row>
            @if (row.needPriority; as lp) {
              <ams-pill [variant]="lp === 'Urgent' ? 'danger' : 'neutral'">{{ needPriorityLabel(lp) }}</ams-pill>
            } @else {
              —
            }
          </ng-template>
          <ng-template amsCellTemplate="familyNumber" let-row><span dir="ltr">{{ row.familyNumber }}</span></ng-template>
          <ng-template amsCellTemplate="need" let-row><span dir="ltr">{{ row.needNumber ?? '—' }}</span></ng-template>
          <ng-template amsCellTemplate="since" let-row><ams-date [value]="row.since" /></ng-template>
        </ams-paged-table>
      }
      </div>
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
      min-width: 0;
    }
    .chips {
      display: flex;
      align-items: center;
      gap: var(--s2);
      padding: var(--s3) var(--s4);
      overflow-x: auto;
      scrollbar-width: none;
    }
    .chips__count {
      margin-inline-start: auto;
      flex: none;
      color: var(--text-3);
      font-size: var(--fs-sm);
      white-space: nowrap;
    }
    .chip {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 32px;
      padding: 0 var(--s3);
      border: 1px solid var(--border);
      border-radius: var(--r-pill);
      background: var(--surface);
      color: var(--text-2);
      font: inherit;
      font-size: var(--fs-sm);
      white-space: nowrap;
      cursor: pointer;
      &:hover {
        background: var(--hover);
      }
      &.is-on {
        background: var(--accent-bg);
        border-color: var(--accent-bd);
        color: var(--accent-fg);
        font-weight: 700;
      }
    }
    .chip__n {
      opacity: 0.75;
      font-family: var(--font-num);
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
  protected readonly narrow = mediaSignal(NARROW_QUERY);
  /** Design A: how many rows fit the screen (`amsFitRows`) - the default page size. */
  protected readonly fitSize = signal<number | null>(null);
  protected readonly kindTabs = computed<readonly TabItem[]>(() => {
    const c = (this.counts.hasValue() ? this.counts.value() : undefined);
    const n = (k: WaitingKind): number | null => (c ? ((k === 'family' ? c.families : k === 'beneficiary' ? c.beneficiaries : c.needs) ?? null) : null);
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
  protected readonly paging = new PagingQuery(() => this.query(), { firstPage: 0, total: (): number => this.total(), fit: () => this.fitSize() });
  protected readonly list = safeHttpResource<readonly WaitingItem[]>(() => {
    const q = this.query();
    if (!this.paging.sizeReady()) return undefined;
    let params = new HttpParams({ fromObject: { kind: q.kind, ...this.paging.params() } });
    if (q.searchText) params = params.set('searchText', q.searchText);
    return { url: '/api/waiting-list', params };
  });
  protected readonly items = computed(() => (this.list.hasValue() ? this.list.value() : undefined) ?? []);
  protected readonly total = computed(() => totalCount(this.list.headers(), this.items().length));
  protected readonly columns = computed(() => COLUMNS[this.kind()]);

  protected readonly priorityVariant = priorityVariant;
  protected readonly needPriorityLabel = (p: NeedPriority): string => enumLabel('needPriority', p);
  protected readonly rowId = (row: WaitingItem): string => `${row.kind}:${row.needId ?? row.beneficiaryId ?? row.familyId}`;
  protected readonly cellText = (row: WaitingItem, key: string): string => {
    switch (key) {
      case 'priority':
        return row.priority?.nameAr ?? '—';
      case 'needPriority':
        return row.needPriority ? enumLabel('needPriority', row.needPriority) : '—';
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
    // FC-FIX-2 / NWF: a need opens its window on «الاحتياجات», a person «أفراد الأسرة», a family its page.
    const section = row.kind === 'need' ? 'needs' : row.kind === 'beneficiary' ? 'members' : null;
    // RD2 (P10, S3): the household page's own tab, with this list to come back to.
    const queryParams: Record<string, string> = { returnUrl: this.router.url };
    if (row.kind === 'need' && row.needId) queryParams['open'] = row.needId;
    void this.router.navigate(section ? ['/beneficiaries', row.familyId, section] : ['/beneficiaries', row.familyId], { queryParams });
  }
}
