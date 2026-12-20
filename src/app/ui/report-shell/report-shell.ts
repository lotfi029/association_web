import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsIcon, IconName } from '@ui/icon/icon';
import { AmsMetric } from '@ui/metric/metric';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { AmsPager } from '@ui/pager/pager';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { AmsTableGroup } from '@ui/table/table-group';
import { formatInstantCairo } from '@util/date';
import { dateRangeRoles } from '@util/date-filters';
import { ToastBus } from '@util/toast-bus';
import {
  ReportFilterEditorCtx,
  ReportFilterVm,
  ReportQueryState,
  ReportViewModel,
  missingRequired,
} from './report-view-model';

export type ReportStatus = 'idle' | 'loading' | 'error' | 'ready';

/** What the Excel export (design B) prints above the table: the report title and the applied filters. */
export interface ReportExportInfo {
  readonly title: string;
  readonly meta: readonly { readonly key: string; readonly value: string }[];
}

/** One chip of the filter bar: a filter, or a من/إلى pair shown as one «الفترة» chip. */
interface Chip {
  readonly id: string;
  readonly label: string;
  readonly filters: readonly ReportFilterVm[];
  readonly required: boolean;
}

const RANGE_LABEL = 'الفترة';

/**
 * UIA-R (`docs/UI-REDESIGN-A-PLAN.md` §R.3): the one report view — breadcrumb, header (category icon, title `h2`,
 * description, «نسخ الرابط» / «طباعة» / «تصدير CSV» in the same place on every report), the filter chips (pending until
 * «تطبيق», required ones first on `--warning-bg`), then metrics, tables, notes and the pager. The screen owns the data
 * (its registry, its fetch, its CSV loop); the shell owns the layout and drives `ReportQueryState` (`f.<param>` in the
 * URL). Nothing is fetched while a required filter is missing — the screen reads the same `missingRequired()`.
 */
@Component({
  selector: 'ams-report-shell',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    AmsButton,
    AmsDateRange,
    AmsEmpty,
    AmsField,
    AmsIcon,
    AmsMetric,
    AmsPager,
    AmsPrintPage,
    AmsTableGroup,
  ],
  templateUrl: './report-shell.html',
  styleUrl: './report-shell.scss',
  host: {
    class: 'ams-report-shell',
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class AmsReportShell {
  private readonly toast = inject(ToastBus);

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
  /** FRD: the line under the description saying what the figures read («من الحركات المعتمدة فقط»); none when null. */
  readonly basis = input<string | null>(null);
  readonly exportCsv = output<void>();
  /** «تصدير Excel» (design B): the screen asks the server for the styled sheet, with the title and filters. */
  readonly exportXlsx = output<ReportExportInfo>();

  protected readonly openChip = signal<string | null>(null);
  protected readonly added = signal<ReadonlySet<string>>(new Set());
  protected readonly addOpen = signal(false);
  protected readonly printedAt = signal('');
  private readonly addOverlay = useOverlay(() => this.addOpen(), 'report-add-filter');

  private readonly ranges = computed(() => dateRangeRoles(this.vm().filters));

  private readonly allChips = computed<readonly Chip[]>(() => {
    const ranges = this.ranges();
    const filters = this.vm().filters.filter((f) => f.visible !== false);
    const chips: Chip[] = [];
    for (const f of filters) {
      const role = ranges[f.param];
      if (role?.role === 'to') continue;
      if (role?.role === 'from') {
        const to = filters.find((x) => x.param === role.toParam);
        const pair = to ? [f, to] : [f];
        chips.push({
          id: f.param,
          label: RANGE_LABEL,
          filters: pair,
          required: pair.some((x) => x.required),
        });
      } else {
        chips.push({ id: f.param, label: f.label, filters: [f], required: f.required });
      }
    }
    // Required first (plan §R.3), each group in registry order.
    return [...chips.filter((c) => c.required), ...chips.filter((c) => !c.required)];
  });

  /** A chip shows when it is required, has a value (pending or applied), or was added through «+ فلتر». */
  protected readonly chips = computed(() => {
    const values = this.query().values();
    const added = this.added();
    return this.allChips().filter(
      (c) => c.required || added.has(c.id) || c.filters.some((f) => !!values[f.param]),
    );
  });

  /** «+ فلتر»: the optional filters not on the bar yet. */
  protected readonly addable = computed(() => {
    const shown = new Set(this.chips().map((c) => c.id));
    return this.allChips().filter((c) => !shown.has(c.id));
  });

  protected readonly openChipDef = computed(
    () => this.chips().find((c) => c.id === this.openChip()) ?? null,
  );

  /** Required filters still empty in the pending values — «تطبيق» waits for them. */
  protected readonly pendingMissing = computed(() =>
    missingRequired(this.vm().filters, this.query().values()),
  );
  /** Required filters empty in the URL — the report is not run. */
  protected readonly appliedMissing = computed(() =>
    missingRequired(this.vm().filters, this.query().applied()),
  );
  protected readonly missingMessage = computed(() => {
    const missing = this.appliedMissing();
    return missing.length ? `اختر ${missing.map((f) => f.label).join(' و')} لعرض التقرير.` : null;
  });

  protected readonly canApply = computed(
    () => this.query().dirty() && this.pendingMissing().length === 0,
  );

  protected readonly paged = computed(() => this.vm().totalCount !== undefined);
  protected readonly pageCount = computed(() =>
    Math.max(1, Math.ceil((this.vm().totalCount ?? 0) / this.query().pageSize())),
  );

  /** The applied filters as one line — printed under the title. */
  protected readonly filtersLine = computed(() => {
    const applied = this.query().applied();
    return this.vm()
      .filters.filter((f) => f.visible !== false && applied[f.param])
      .map((f) => `${f.label}: ${f.display(applied[f.param])}`)
      .join(' · ');
  });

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

  protected readonly printLine = computed(() => {
    const parts = [this.filtersLine()];
    if (this.paged()) parts.push(`صفحة ${this.query().page()} من ${this.pageCount()}`);
    if (this.printedAt()) parts.push(`طُبع في ${this.printedAt()}`);
    return parts.filter(Boolean).join(' · ');
  });

  constructor() {
    // A new report: forget the previous one's open / added chips, and open its first missing required filter.
    let key: string | undefined;
    effect(() => {
      const next = this.vm().key;
      if (next === key) return;
      key = next;
      untracked(() => {
        this.added.set(new Set());
        this.addOpen.set(false);
        this.openChip.set(this.appliedMissing()[0]?.param ?? null);
      });
    });
  }

  protected chipText(chip: Chip): string {
    const values = this.query().values();
    if (chip.filters.length === 2) {
      const [from, to] = chip.filters.map((f) => values[f.param]);
      if (!from && !to) return '—';
      if (!to) return `من ${chip.filters[0].display(from)}`;
      if (!from) return `حتى ${chip.filters[1].display(to)}`;
      return `من ${chip.filters[0].display(from)} إلى ${chip.filters[1].display(to)}`;
    }
    const f = chip.filters[0];
    const value = values[f.param] ?? '';
    return value ? f.display(value) : f.required ? '—' : f.display('');
  }

  protected chipMissing(chip: Chip): boolean {
    const values = this.query().values();
    return chip.filters.some((f) => f.required && !values[f.param]);
  }

  /** Only an optional chip with a value can be cleared (a required one is changed, never removed). */
  protected chipClearable(chip: Chip): boolean {
    const values = this.query().values();
    return !chip.required && chip.filters.some((f) => !!values[f.param]);
  }

  protected toggleChip(id: string): void {
    this.openChip.set(this.openChip() === id ? null : id);
  }

  protected clearChip(chip: Chip): void {
    for (const f of chip.filters) this.query().clear(f.param);
    this.added.update((s) => new Set([...s].filter((x) => x !== chip.id)));
    if (this.openChip() === chip.id) this.openChip.set(null);
  }

  protected addChip(chip: Chip): void {
    this.added.update((s) => new Set([...s, chip.id]));
    this.addOpen.set(false);
    this.openChip.set(chip.id);
  }

  protected set(param: string, value: string | null | undefined): void {
    this.query().set(param, value ?? '');
  }

  protected apply(): void {
    if (!this.canApply()) return;
    this.query().apply();
    this.openChip.set(null);
  }

  protected editorCtx(f: ReportFilterVm): ReportFilterEditorCtx {
    const value = this.query().values()[f.param] ?? '';
    return {
      $implicit: value,
      value,
      label: f.label,
      set: (v: string | null) => this.set(f.param, v),
    };
  }

  protected async copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(location.href);
      this.toast.show('تم نسخ الرابط', 'success');
    } catch {
      this.toast.show('تعذّر نسخ الرابط', 'danger');
    }
  }

  protected print(): void {
    this.printedAt.set(formatInstantCairo(new Date().toISOString()));
    // Let the print header render its date before the dialog opens.
    setTimeout(() => window.print());
  }

  protected onDocumentClick(event: MouseEvent): void {
    if (!this.addOpen()) return;
    const target = event.target as Element | null;
    if (!target?.closest('.rshell__add')) this.addOpen.set(false);
  }

  protected toggleAdd(): void {
    this.addOpen.set(!this.addOpen());
  }

  protected onEscape(): void {
    if (this.addOpen() && this.addOverlay.isTop()) this.addOpen.set(false);
  }
}
