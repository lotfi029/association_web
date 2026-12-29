import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  type TemplateRef,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsWholeRows } from '@ui/fit-rows/whole-rows';
import { AmsIcon, IconName } from '@ui/icon/icon';
import { AmsLoading } from '@ui/load-state/load-state';
import { AmsMetric } from '@ui/metric/metric';
import { AMS_PAGE_FRAME, givesFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPhoneFilters } from '@ui/phone-filters/phone-filters';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { CARD_BREAKPOINT_PX } from '@ui/table/table';
import { AmsTableGroup } from '@ui/table/table-group';
import { formatInstantCairo } from '@util/date';
import { mediaSignal, NARROW_QUERY, PHONE_QUERY } from '@util/media';
import { Paper } from '@util/paper';
import { ToastBus } from '@util/toast-bus';
import {
  ReadAllRows,
  ReportFilterEditorCtx,
  ReportFilterVm,
  ReportQueryState,
  ReportSortVm,
  ReportTableVm,
  ReportViewModel,
  missingRequired,
} from './report-view-model';

// The sizes the fit is worked out from, before there is a row to measure.
const ROW_HEIGHT = 56;
const DENSE_ROW_HEIGHT = 36;
const CARD_HEIGHT = 240;
/** What a report puts around its rows: the table's head, the footer and the page's end. Over cards there is the line of the table's button. */
const AROUND_ROWS = 173;
const TOOLS = 47;
const METRICS_HEIGHT = 130;
/** Over the rows: the column titles. */
const OVER_ROWS = 46;
/** On a page frame the count is of the frame's own room, which also holds the pager, and what the report is where that is not in the top. */
const AROUND_ROWS_IN_FRAME = OVER_ROWS + 75;
const ABOUT = 35;

export type ReportStatus = 'idle' | 'loading' | 'error' | 'ready';

/** What the Excel export (design B) prints above the table: the report title and the applied filters. */
export interface ReportExportInfo {
  readonly title: string;
  readonly meta: readonly { readonly key: string; readonly value: string }[];
}

/** One press of «طباعة» on a paged report: reading, then the whole tables on screen until the paper has them. */
interface PrintRun {
  /** The report, filters and order it was pressed on; the run is void on any other. */
  readonly view: string;
  readonly progress?: { readonly loaded: number; readonly total: number };
  readonly tables?: readonly ReportTableVm[];
  readonly error?: string;
}

/**
 * UIA-R (`docs/UI-REDESIGN-A-PLAN.md` §R.3): the one report view — breadcrumb, header (category icon, title `h2`,
 * description and the actions, in the same place on every report), the filters in a row (each a field, required ones
 * first, applied as soon as it changes; a bottom sheet on a phone), then metrics, tables, notes and the pager. The screen
 * owns the data (its registry, its fetch, its CSV loop); the shell owns the layout and drives `ReportQueryState`
 * (`f.<param>` in the URL). Nothing is fetched while a required filter is missing — the screen reads the same
 * `missingRequired()`.
 * A button of one report only is projected as `[reportActions]`, between «طباعة» and the exports; ready periods as
 * `[reportPeriod]`, above the filters.
 */
@Component({
  selector: 'ams-report-shell',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    AmsButton,
    AmsEmpty,
    AmsField,
    AmsFitRows,
    AmsIcon,
    AmsLoading,
    AmsMetric,
    AmsPager,
    AmsPhoneFilters,
    AmsPrintPage,
    AmsTableGroup,
    AmsWholeRows,
  ],
  templateUrl: './report-shell.html',
  styleUrl: './report-shell.scss',
  host: { class: 'ams-report-shell' },
})
export class AmsReportShell {
  private readonly toast = inject(ToastBus);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly vm = input.required<ReportViewModel>();
  readonly query = input.required<ReportQueryState>();
  readonly status = input<ReportStatus>('idle');
  readonly error = input<string | null>(null);
  /** A message shown instead of the report (a report the caller may not run) — no fetch happens. */
  readonly blocked = input<string | null>(null);
  readonly moduleId = input.required<string>();
  readonly moduleLabel = input.required<string>();
  readonly icon = input.required<IconName>();
  readonly canExport = input(false);
  readonly exporting = input(false);
  readonly exportProgress = input<{ readonly loaded: number; readonly total: number } | null>(null);
  readonly exportError = input<string | null>(null);
  /** INV3-W5: hosted on another page's tab («الأرصدة والحركة») - no reports-hub breadcrumb. */
  readonly embedded = input(false);
  /** FRD: the line under the description saying what the figures read («من الحركات المُرحّلة فقط»); none when null. */
  readonly basis = input<string | null>(null);
  /** A paged report's whole rows, for the paper; without it «طباعة» prints the page on screen and says which it is. */
  readonly readAll = input<ReadAllRows | null>(null);
  readonly exportCsv = output<void>();
  /** «تصدير Excel» (design B): the screen asks the server for the styled sheet, with the title and filters. */
  readonly exportXlsx = output<ReportExportInfo>();

  protected readonly noMatchText = 'لا توجد نتائج بهذه التصفية';
  protected readonly noMatchHint = 'غيّر الاختيارات أو امسحها.';

  private readonly filterRow = viewChild<ElementRef<HTMLElement>>('filterRow');

  /** The page is on a page frame (association_docs#254): the filters, the column titles and the pager stay, and the rows scroll. */
  protected readonly frame = inject(AMS_PAGE_FRAME, { optional: true });
  protected readonly underTitle = computed(() => !!this.frame?.named());
  private readonly phone = mediaSignal(PHONE_QUERY);
  private readonly narrow = mediaSignal(NARROW_QUERY);
  protected readonly aboutAtTop = computed(() => !!this.frame && !this.embedded() && !this.narrow());
  private readonly onPaper = inject(Paper).on;
  protected readonly figuresStay = computed(() => !!this.frame && this.status() === 'ready' && !this.phone() && !this.onPaper());
  private readonly ends = viewChild<TemplateRef<unknown>>('ends');

  /** Required first (plan §R.3), each group in registry order. */
  protected readonly fields = computed(() => {
    const visible = this.vm().filters.filter((f) => f.visible !== false);
    return [...visible.filter((f) => f.required), ...visible.filter((f) => !f.required)];
  });
  private readonly clears = signal(0);
  /** New fields for another report and after «مسح التصفية»: a date's unfinished text is in no value, so it goes with them. */
  protected readonly fieldSet = computed(() => `${this.vm().key} ${this.clears()}`);
  protected readonly setCount = computed(() => this.query().setParams().length);

  protected readonly missingMessage = computed(() => {
    const missing = missingRequired(this.vm().filters, this.query().applied());
    return missing.length ? `اختر ${missing.map((f) => f.label).join(' و')} لعرض التقرير.` : null;
  });

  /** A total with no rows is a page past the end, on its way back to the last one. */
  protected readonly noMatch = computed(
    () =>
      this.status() === 'ready' &&
      this.setCount() > 0 &&
      !this.vm().totalCount &&
      !this.vm().sections?.length &&
      this.vm().tables.every((t) => t.rows.length === 0),
  );

  /** Each section with the place of its first table among the report's tables: the sort in the address counts them all. */
  protected readonly sections = computed(() => {
    let first = this.vm().tables.length;
    return (this.vm().sections ?? []).map((section) => {
      const at = first;
      first += section.tables.length;
      return { ...section, first: at };
    });
  });

  /** The columns the server sorts a paged report by; null for one that is not paged (the browser sorts it) or not sorted. */
  protected readonly serverSort = computed(() => (this.vm().totalCount === undefined ? null : this.query().sortKeys()));
  /** A title was pressed and the server's rows are on their way: the table goes meanwhile, and the focus with it. */
  private titlePressed = false;

  protected sortBy(table: number, key: string): void {
    this.titlePressed = !!this.serverSort();
    this.query().sortBy(table, key);
  }

  protected sortIn(first: number): ReportSortVm | null {
    const sort = this.inCards() ? null : this.query().sort();
    return sort && { ...sort, table: sort.table - first };
  }

  /** The report and the filters on screen. */
  private readonly filterKey = computed(() => JSON.stringify([this.vm().key, this.query().applied()]));
  /** The last known count of the report and filters on screen: another page, size or order keeps the footer, and the focus in
   * it, while its rows load. */
  private readonly knownTotal = linkedSignal<{ readonly view: string; readonly total: number | null }, { readonly view: string; readonly total: number }>({
    source: () => ({ view: this.filterKey(), total: this.status() === 'ready' ? (this.vm().totalCount ?? 0) : null }),
    computation: ({ view, total }, previous) => ({ view, total: total ?? (previous?.value.view === view ? previous.value.total : 0) }),
  });
  /** What the footer pages through; 0 (no footer) for a report that is not paged, that has no rows or that did not run. */
  protected readonly footerTotal = computed(() => {
    const runs = !this.blocked() && !this.missingMessage() && this.status() !== 'error';
    return runs && this.vm().totalCount !== undefined ? this.knownTotal().total : 0;
  });

  // ─── rows that fit the window ────────────────────────────────────────────────────────────────────────────────────
  private readonly fitter = viewChild.required(AmsFitRows);
  /** The tables turn into cards at the width `ams-table` does, whatever else is on the page. */
  private readonly cards = window.matchMedia(`screen and (max-width: ${CARD_BREAKPOINT_PX}px)`);
  protected readonly inCards = signal(this.cards.matches);
  protected readonly rowHeight = computed(() => {
    if (this.inCards()) return CARD_HEIGHT;
    // Inventory and Kitchen pages draw their tables closer (`styles/_j.scss`).
    return this.host.closest('[data-density="compact"]') ? DENSE_ROW_HEIGHT : ROW_HEIGHT;
  });
  protected readonly reserve = computed(() => (this.frame ? AROUND_ROWS_IN_FRAME + (this.aboutAtTop() ? 0 : ABOUT) : AROUND_ROWS) + (this.inCards() ? TOOLS : 0) + (this.vm().hasMetrics && !(this.frame && !this.phone()) ? METRICS_HEIGHT : 0));
  /** As many bars stand where the rows will be. */
  protected readonly fitted = signal(5);
  protected readonly overRows = OVER_ROWS;
  /** What the measure in use was taken for. */
  private fittedFor = '';

  /**
   * Rows already on screen are measured again only for another report, window or row height: a message, or «مسح التصفية»
   * on a line of its own, also moves the table, and must not ask for the page again (or change it under a print).
   */
  protected onFit(rows: number): void {
    const measuredFor = [this.vm().key, window.innerWidth, window.innerHeight, this.fitter().rowHeight()].join(' ');
    const run = this.currentRun();
    if (this.status() === 'ready' && (measuredFor === this.fittedFor || run?.progress || run?.tables)) return;
    this.fittedFor = measuredFor;
    this.fitted.set(rows);
    this.query().fit(rows);
  }

  private readonly pageCount = computed(() =>
    Math.max(1, Math.ceil((this.vm().totalCount ?? 0) / this.query().pageSize())),
  );

  /** The title and applied filters, as the Excel sheet's information rows. */
  protected readonly exportInfo = computed<ReportExportInfo>(() => {
    const applied = this.query().applied();
    return {
      title: this.vm().title,
      meta: this.vm()
        .filters.filter((f) => f.visible !== false && applied[f.param])
        .map((f) => ({ key: f.label, value: f.display(applied[f.param]) })),
    };
  });

  // ─── print ───────────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly printedAt = signal('');
  private readonly printRun = signal<PrintRun | null>(null);
  private runs = 0;
  /** What a print is of: the report, its filters and its order. A sort just pressed is in `sort` before the request has it, so
   * both count: neither rows asked for before it nor rows of the old order reach the paper. */
  private readonly viewKey = computed(() => JSON.stringify([this.filterKey(), this.query().sort(), this.query().wireSort()]));
  private readonly currentRun = computed(() => {
    const run = this.printRun();
    return run?.view === this.viewKey() ? run : null;
  });
  protected readonly printing = computed(() => this.currentRun()?.progress ?? null);
  protected readonly printError = computed(() => this.currentRun()?.error ?? null);
  /** Every row, in place of the page on screen while the paper is made. */
  protected readonly wholeTables = computed(() => this.currentRun()?.tables ?? null);

  /** Under the printed title: the applied filters, the page when it is not the whole report, and the time. */
  protected readonly printLine = computed(() => {
    const parts = this.exportInfo().meta.map((m) => `${m.key}: ${m.value}`);
    if (this.pageCount() > 1 && !this.wholeTables()) parts.push(`صفحة ${this.query().page()} من ${this.pageCount()}`);
    if (this.printedAt()) parts.push(`طُبع في ${this.printedAt()}`);
    return parts.join(' · ');
  });

  constructor() {
    givesFrame(this.frame?.ends, () => this.ends(), () => this.underTitle());
    const onCards = (event: MediaQueryListEvent) => this.inCards.set(event.matches);
    this.cards.addEventListener('change', onCards);
    inject(DestroyRef).onDestroy(() => {
      this.runs++;
      this.cards.removeEventListener('change', onCards);
    });
    afterRenderEffect(() => {
      if (this.status() !== 'ready' || !this.titlePressed) return;
      this.titlePressed = false;
      // Not taken from a control the user moved to meanwhile.
      if (document.activeElement === document.body) this.host.querySelector<HTMLElement>('.ams-sort--on')?.focus();
    });
  }

  protected onField(f: ReportFilterVm, value: string | number | null): void {
    const text = value === null ? '' : String(value);
    // An empty date is unfinished or invalid text; one really emptied comes through `onTextCleared`.
    if ((f.kind === 'date' || f.kind === 'month') && !text) return;
    if (f.kind === 'text' || f.kind === 'number') this.query().type(f.param, text);
    else this.query().set(f.param, text);
  }

  protected onTextCleared(f: ReportFilterVm): void {
    this.query().set(f.param, '');
  }

  protected onTick(f: ReportFilterVm, event: Event): void {
    this.query().set(f.param, (event.target as HTMLInputElement).checked ? 'true' : '');
  }

  protected editorCtx(f: ReportFilterVm): ReportFilterEditorCtx {
    const value = this.query().values()[f.param] ?? '';
    return {
      $implicit: value,
      value,
      label: f.label,
      set: (v: string | null) => this.query().set(f.param, v),
    };
  }

  /** The pressed button goes away with the filters, so focus moves to the first field (a phone's closed sheet hides the
   * fields: then to the button that opens it). */
  protected clearFilters(): void {
    this.query().reset();
    this.clears.update((n) => n + 1);
    afterNextRender(() => this.focusFilters(), { injector: this.injector });
  }

  private focusFilters(): void {
    const row = this.filterRow()?.nativeElement;
    for (const target of [
      row?.querySelector<HTMLElement>('[data-filter] :is(select, input, button)'),
      row?.querySelector<HTMLElement>('[data-testid="phone-filters-open"]'),
    ]) {
      target?.focus();
      if (target && document.activeElement === target) return;
    }
  }

  protected async copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.query().link());
      this.toast.show('تم نسخ الرابط', 'success');
    } catch {
      this.toast.show('تعذّر نسخ الرابط', 'danger');
    }
  }

  protected changePage(event: { readonly page: number; readonly pageSize: number }): void {
    this.runs++;
    this.printRun.set(null);
    this.query().changePage(event);
  }

  protected async print(): Promise<void> {
    const { tables, totalCount: total = 0 } = this.vm();
    const onScreen = tables.reduce((n, t) => n + t.rows.length, 0);
    const readAll = this.readAll();
    if (!readAll || total <= onScreen) {
      this.printRun.set(null);
      this.printNow(() => true);
      return;
    }
    const run = ++this.runs;
    const view = this.viewKey();
    const current = () => run === this.runs && view === this.viewKey();
    this.printRun.set({ view, progress: { loaded: 0, total } });
    const result = await readAll((loaded, of) => {
      if (!current()) return false;
      this.printRun.set({ view, progress: { loaded, total: of } });
      return true;
    });
    if (!current()) return;
    if ('error' in result) {
      this.printRun.set({ view, error: result.error });
    } else if (result.loaded < result.total) {
      this.printRun.set({
        view,
        error: `لم تتم الطباعة: قُرئ ${result.loaded} صف من ${result.total}. ضيّق التصفية ثم اطبع مرة أخرى.`,
      });
    } else {
      this.printRun.set({ view, tables: result.tables });
      this.printNow(current);
    }
  }

  /** Prints once the header's time and the rows are in the page. */
  private printNow(still: () => boolean): void {
    this.printedAt.set(formatInstantCairo(new Date().toISOString()));
    afterNextRender(
      () => {
        if (!still()) return;
        window.addEventListener('afterprint', () => this.printRun.set(null), { once: true });
        // After this redraw, not inside it: the tables are drawn once more for the paper (`Paper`).
        queueMicrotask(() => window.print());
      },
      { injector: this.injector },
    );
  }
}
