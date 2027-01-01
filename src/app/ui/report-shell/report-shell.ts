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
  viewChildren,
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
import { AmsTableGroup, printedTables } from '@ui/table/table-group';
import { formatInstantCairo } from '@util/date';
import { mediaSignal, NARROW_QUERY, PHONE_QUERY } from '@util/media';
import { Paper } from '@util/paper';
import type { PrintedReport } from '@util/printed-report';
import { ToastBus } from '@util/toast-bus';
import { AMS_PRINT_REPORT } from './report-print';
import {
  ReadAllRows,
  ReportFilterEditorCtx,
  ReportFilterVm,
  ReportMetricVm,
  ReportQueryState,
  ReportSortVm,
  ReportTableVm,
  ReportViewModel,
  missingRequired,
} from './report-view-model';

// The sizes the fit is worked out from, before there is a row to measure.
const ROW_HEIGHT = 56;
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

/** One press of «طباعة»: a paged report is read, then its whole tables are on screen until the paper has them. Where a PDF is printed instead
 * (`Paper`), the report is sent and the file waited for, and the page stays as it is. */
interface PrintRun {
  /** The report, filters and order it was pressed on; the run is void on any other. */
  readonly view: string;
  readonly progress?: { readonly loaded: number; readonly total: number };
  readonly tables?: readonly ReportTableVm[];
  readonly sending?: true;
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
  /** Hosted inside another page - no reports-hub breadcrumb. */
  readonly embedded = input(false);
  /** The report is a page of its own on a page frame: its title is the page's `h1`. */
  readonly asPage = input(false);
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
  private readonly paper = inject(Paper);
  private readonly sendReport = inject(AMS_PRINT_REPORT);
  private readonly groups = viewChildren(AmsTableGroup);
  private readonly onPaper = this.paper.on;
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
  protected readonly rowHeight = computed(() => (this.inCards() ? CARD_HEIGHT : ROW_HEIGHT));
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
    if (this.status() === 'ready' && (measuredFor === this.fittedFor || run?.progress || run?.tables || run?.sending)) return;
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
  protected readonly sending = computed(() => !!this.currentRun()?.sending);
  protected readonly printError = computed(() => this.currentRun()?.error ?? null);
  /** Every row, in place of the page on screen while the paper is made. */
  protected readonly wholeTables = computed(() => this.currentRun()?.tables ?? null);

  private readonly pageOf = computed(() => `${this.query().page()} من ${this.pageCount()}`);
  /** Under the printed title: the applied filters, the page when it is not the whole report, and the time. */
  protected readonly printLine = computed(() => {
    const parts = this.exportInfo().meta.map((m) => `${m.key}: ${m.value}`);
    if (this.pageCount() > 1 && !this.wholeTables()) parts.push(`صفحة ${this.pageOf()}`);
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

  protected print(): void {
    this.paper.print(() => void this.sendToPrint(), (print) => void this.printHere(print));
  }

  /** The rows on screen are not all of them, and the others can be read. */
  private readsAll(): boolean {
    const { tables, totalCount: total = 0 } = this.vm();
    return !!this.readAll() && total > tables.reduce((n, t) => n + t.rows.length, 0);
  }

  /** `last`: no print was started after this one. `current`: and what it prints is still on screen. */
  private startRun(): { readonly view: string; readonly last: () => boolean; readonly current: () => boolean } {
    const run = ++this.runs;
    const view = this.viewKey();
    const last = (): boolean => run === this.runs;
    return { view, last, current: () => last() && view === this.viewKey() };
  }

  /** Every row, or null: the reading failed, which is said, or the view changed meanwhile. */
  private async readWhole({ view, last, current }: ReturnType<AmsReportShell['startRun']>): Promise<readonly ReportTableVm[] | null> {
    const readAll = this.readAll();
    if (!readAll) return null;
    this.printRun.set({ view, progress: { loaded: 0, total: this.vm().totalCount ?? 0 } });
    const result = await readAll((loaded, of) => {
      if (!current()) return false;
      this.printRun.set({ view, progress: { loaded, total: of } });
      return true;
    });
    if (!current()) {
      if (last()) this.printRun.set(null);
      return null;
    }
    if (!('error' in result) && result.loaded >= result.total) return result.tables;
    this.printRun.set({
      view,
      error: 'error' in result ? result.error : `لم تتم الطباعة: قُرئ ${result.loaded} صف من ${result.total}. ضيّق التصفية ثم اطبع مرة أخرى.`,
    });
    return null;
  }

  private async printHere(print: () => void): Promise<void> {
    if (!this.readsAll()) {
      this.printRun.set(null);
      this.printNow(() => true, print);
      return;
    }
    const run = this.startRun();
    const tables = await this.readWhole(run);
    if (!tables) return;
    this.printRun.set({ view: run.view, tables });
    this.printNow(run.current, print);
  }

  /** Prints once the header's time and the rows are in the page. */
  private printNow(still: () => boolean, print: () => void): void {
    this.printedAt.set(formatInstantCairo(new Date().toISOString()));
    afterNextRender(
      () => {
        if (!still()) return;
        window.addEventListener('afterprint', () => this.printRun.set(null), { once: true });
        // After this redraw, not inside it: the tables are drawn once more for the paper (`Paper`).
        queueMicrotask(print);
      },
      { injector: this.injector },
    );
  }

  /** What the paper would show goes to the server, which makes the PDF to print (association_docs#260). */
  private async sendToPrint(): Promise<void> {
    const run = this.startRun();
    const page = this.query().page();
    const reads = this.readsAll();
    const whole = reads ? await this.readWhole(run) : null;
    if (reads && !whole) return;
    // The browser's own «back» changes the page too, with no press on the pager.
    const wanted = (): boolean => run.current() && page === this.query().page();
    if (!wanted()) return this.printRun.set(null);
    this.printRun.set({ view: run.view, sending: true });
    const refused = await this.sendReport(this.printedReport(whole), wanted);
    if (run.last()) this.printRun.set(refused && wanted() ? { view: run.view, error: refused } : null);
  }

  private printedReport(whole: readonly ReportTableVm[] | null): PrintedReport {
    const { title, metrics, notes, tables, totalCount } = this.vm();
    const figures = (of: readonly ReportMetricVm[] = []) => of.map((m) => ({ label: m.label, value: m.value, detail: m.detail ?? null }));
    const sortable = totalCount === undefined;
    // With no row that matches, one message stands in place of the report's own tables: only the sections have a group then.
    const groups = this.groups();
    const own = this.noMatch() ? 0 : 1;
    return {
      title,
      fileName: title,
      meta: [...this.exportInfo().meta, ...(this.pageCount() > 1 && !whole ? [{ key: 'صفحة', value: this.pageOf() }] : [])],
      metrics: figures(metrics),
      notes: notes ?? [],
      tables: printedTables(whole ?? tables, { sortable, serverSort: this.serverSort(), sort: this.sortIn(0) }, own ? groups[0] : undefined),
      sections: this.sections().map((s, i) => ({
        title: s.title,
        metrics: figures(s.metrics),
        notes: s.notes ?? [],
        tables: printedTables(s.tables, { sortable, serverSort: null, sort: this.sortIn(s.first) }, groups[own + i]),
      })),
    };
  }
}
