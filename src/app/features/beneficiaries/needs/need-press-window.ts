import { HttpErrorResponse } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, qty } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import type { NeedDto, NeedFundShort, NeedPressChoices, NeedPressDocument, NeedPressKind, NeedPressPlan, NeedPressPreview, NeedPressRefusal } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { readFundShort, type FundConsent } from '@data/finance/fund-short';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { AccountLookupItem } from '@data/finance/models/finance-lookup.model';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsFundOffer } from '@ui/fund-offer/fund-offer';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { docTypeAr, documentLink } from './need-actions';
import { NeedPressRunner, type NeedPressRequest } from './need-press';
import { type MadeRow, NeedPressFinish } from './need-press-finish';
import { curedBy, executePageLink, fileAsk, mayAttach, planKey, planNeedIds, pressGroups, takeFile } from './need-press-plan';
import { executeManyTitle } from './need-words';

type Stage = 'loading' | 'confirm' | 'running' | 'result';

type PlanLine = NonNullable<NeedPressPlan['lines']>[number];

interface PlanRow {
  readonly kind: NeedPressKind;
  readonly plan: NeedPressPlan;
}
interface LeftOut {
  readonly need: NeedDto | undefined;
  readonly needId: string;
  readonly detail: string;
  readonly cure: 'account' | 'warehouse' | null;
}

/**
 * The one confirmation of «تنفيذ» and «شراء», for one need or many (association_docs #17): the documents to be made with
 * their effect (free stock or balance, before → after), then the needs left out with the reason, then - in the same window -
 * the result. Only the warehouse or the account changes here; each change asks the server for the plan again, and the press
 * sends the same choices, so what is shown is what is made. A file a setting requires is chosen here: the press leaves a
 * Draft, the window uploads the file and finishes the document; without a file the Draft waits.
 * Mounted once, by the need window; opened through `NeedPressRunner.run`. With `need` set it is no window: the same plan of
 * «تنفيذ» for that one need, in place on the need's page, whose button calls `confirm()`; `finished` hands over the result.
 * `needs` does the same for many, on the confirmation's own page (`/beneficiaries/needs/execute?ids=`), which the window of
 * many needs opens with «فتح كصفحة».
 */
@Component({
  selector: 'app-need-press-window',
  imports: [NgTemplateOutlet, AmsButton, AmsCellTemplateDirective, AmsDialog, AmsEntityPicker, AmsFileDrop, AmsFundOffer, AmsPill, AmsTable],
  templateUrl: './need-press-window.html',
  styleUrl: './need-press-window.scss',
  host: { '[class.press--page]': '!!needs()' },
})
export class NeedPressWindow {
  private readonly api = inject(NeedsApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly finisher = inject(NeedPressFinish);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly runner = inject(NeedPressRunner);
  private readonly has = (p: string): boolean => this.permissions.has(p);

  /** The need of the page this is shown in place on (else it is the window). */
  readonly need = input<NeedDto | null>(null);
  /** The needs of the confirmation's own page (else it is the window). */
  readonly needs = input<readonly NeedDto[] | null>(null);
  protected readonly inline = computed<readonly NeedDto[] | null>(() => {
    const one = this.need();
    return this.needs() ?? (one ? [one] : null);
  });
  readonly finished = output<{ readonly made: readonly MadeRow[]; readonly failed: readonly string[] }>();
  /** There is something to execute and its figures are up to date. */
  readonly ready = computed(() => this.stage() === 'confirm' && !this.refreshing() && this.short() === null && this.rows().length > 0);

  protected readonly open = signal(false);
  protected readonly stage = signal<Stage>('loading');
  protected readonly refreshing = signal(false);
  private readonly request = signal<NeedPressRequest | null>(null);
  protected readonly rows = signal<readonly PlanRow[]>([]);
  private readonly refusals = signal<Readonly<Partial<Record<NeedPressKind | 'skipped', readonly NeedPressRefusal[]>>>>({});
  protected readonly warehouses = signal<readonly { readonly id: string; readonly nameAr: string }[]>([]);
  private readonly warehouseOf = signal<Readonly<Record<string, string>>>({});
  /** The planned expense whose account field was emptied: its account still stands until another is chosen. */
  protected readonly cleared = signal<string | null>(null);
  private readonly accountOf = signal<Readonly<Record<string, string>>>({});
  protected readonly files = signal<ReadonlyMap<string, File>>(new Map());
  protected readonly made = signal<readonly MadeRow[]>([]);
  protected readonly failed = signal<readonly LeftOut[]>([]);
  /** association_docs#157: the fund lacks money for the expenses together. One answer for all of them, asked before anything is made. */
  protected readonly short = signal<NeedFundShort | null>(null);
  private planNo = 0;

  protected readonly buying = computed(() => this.request()?.mode === 'buy');
  private readonly many = computed(() => (this.buying() ? 0 : (this.request()?.needs.length ?? 0)));
  protected readonly title = computed(() => {
    if (this.stage() === 'result') return 'النتيجة';
    if (this.buying()) return 'تأكيد الشراء';
    return this.many() > 1 ? executeManyTitle(this.many()) : 'تأكيد التنفيذ';
  });
  protected readonly subtitle = computed(() => (this.many() > 1 && this.stage() !== 'result' ? 'راجع ما سيحدث، ثم أكّد مرة واحدة.' : null));
  /** The confirmation of many needs has its own page; a window that is running or done stays a window. */
  protected readonly pageLink = computed(() => {
    const asked = this.request();
    if (!asked || this.many() < 2 || (this.stage() !== 'loading' && this.stage() !== 'confirm')) return null;
    return executePageLink(asked.needs.map((n) => n.id));
  });
  protected readonly saveLabel = computed(() => {
    if (this.stage() === 'running') return 'جارٍ التنفيذ…';
    const n = this.rows().length;
    return `${this.buying() ? 'إنشاء أمر الشراء' : 'تأكيد التنفيذ'}${n > 1 ? ` (${n} مستندات)` : ''}`;
  });
  protected readonly leftOut = computed<readonly LeftOut[]>(() => this.describe(Object.values(this.refusals()).flatMap((r) => r ?? [])));

  constructor() {
    effect(() => {
      const inline = this.inline();
      const asked: NeedPressRequest | null = inline ? { mode: 'execute', needs: inline, answer: () => undefined } : this.runner.request();
      untracked(() => (asked ? this.start(asked) : null));
    });
  }

  private start(asked: NeedPressRequest): void {
    this.request.set(asked);
    this.rows.set([]);
    this.warehouses.set([]);
    this.warehouseOf.set({});
    this.accountOf.set({});
    this.cleared.set(null);
    this.files.set(new Map());
    this.short.set(null);
    this.made.set([]);
    this.failed.set([]);
    const { groups, skipped } = pressGroups(asked.mode, asked.needs, this.has);
    this.refusals.set({ skipped: Object.entries(skipped).map(([needId, detail]) => ({ needId, number: null, code: 'Skipped', detail })) });
    this.stage.set('loading');
    this.open.set(true);
    if (groups.has('spend')) void this.searchAccounts('');
    void this.plan([...groups.keys()]);
  }

  // ─── the plan ─────────────────────────────────────────────────────────────────────────────────────────────────
  private ids(kind: NeedPressKind): readonly string[] {
    const asked = this.request();
    return asked ? (pressGroups(asked.mode, asked.needs, this.has).groups.get(kind) ?? []) : [];
  }

  private choices(kind: NeedPressKind): NeedPressChoices {
    const ids = this.ids(kind);
    const pick = (from: Readonly<Record<string, string>>): [string, string][] => Object.entries(from).filter(([needId]) => ids.includes(needId));
    if (kind === 'spend') {
      const accounts = pick(this.accountOf()).map(([needId, accountId]) => ({ needId, accountId }));
      return accounts.length ? { accounts } : {};
    }
    const warehouses = pick(this.warehouseOf()).map(([needId, warehouseId]) => ({ needId, warehouseId }));
    return warehouses.length ? { warehouses } : {};
  }

  private async plan(kinds: readonly NeedPressKind[]): Promise<void> {
    const mine = ++this.planNo;
    this.refreshing.set(true);
    const answers = await Promise.all(
      kinds.map(async (kind): Promise<{ readonly kind: NeedPressKind; readonly preview: NeedPressPreview }> => {
        try {
          return { kind, preview: await firstValueFrom(this.api.preview(kind, this.ids(kind), this.choices(kind))) };
        } catch (e: unknown) {
          const detail = this.message(e);
          return { kind, preview: { planned: [], refused: this.ids(kind).map((needId) => ({ needId, number: null, code: 'Failed', detail })), warehouses: null } };
        }
      }),
    );
    if (mine !== this.planNo) return;
    this.rows.update((rows) => [...rows.filter((r) => !kinds.includes(r.kind)), ...answers.flatMap((a) => a.preview.planned.map((plan) => ({ kind: a.kind, plan })))]);
    this.refusals.update((r) => ({ ...r, ...Object.fromEntries(answers.map((a) => [a.kind, a.preview.refused])) }));
    const money = answers.find((a) => a.kind === 'spend');
    if (money) this.short.set(money.preview.fundShort ?? null);
    const warehouses = answers.find((a) => a.preview.warehouses?.length)?.preview.warehouses;
    if (warehouses) this.warehouses.set(warehouses);
    // A file stays with its document only while that document is still planned.
    const keys = new Set(this.rows().map((r) => planKey(r.plan)));
    this.files.update((m) => new Map([...m].filter(([k]) => keys.has(k))));
    this.refreshing.set(false);
    this.stage.set('confirm');
  }

  protected chooseWarehouse(needIds: readonly string[], event: Event): void {
    const id = event.target instanceof HTMLSelectElement ? event.target.value : '';
    if (!id) return;
    this.warehouseOf.update((m) => ({ ...m, ...Object.fromEntries(needIds.map((n) => [n, id])) }));
    void this.replan(needIds);
  }

  protected chooseAccount(needIds: readonly string[], id: string | null): void {
    if (!id) return;
    this.cleared.set(null);
    this.accountOf.update((m) => ({ ...m, ...Object.fromEntries(needIds.map((n) => [n, id])) }));
    void this.replan(needIds);
  }

  private replan(needIds: readonly string[]): Promise<void> {
    const kinds = (['issue', 'lend', 'buy', 'spend'] as const).filter((k) => this.ids(k).some((id) => needIds.includes(id)));
    return this.plan(kinds);
  }

  // ─── accounts ─────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly accounts = signal<readonly AccountLookupItem[]>([]);
  private accountsNo = 0;
  protected readonly accountOptions = computed<readonly EntityPickerOption[]>(() => this.accounts().map((a) => ({ id: a.id, label: `${a.nameAr} (${a.number})` })));

  protected async searchAccounts(text: string): Promise<void> {
    const mine = ++this.accountsNo;
    try {
      const rows = await firstValueFrom(this.lookups.accounts({ search: text.trim() || null }));
      if (mine === this.accountsNo) this.accounts.set(rows);
    } catch {
      if (mine === this.accountsNo) this.accounts.set([]);
    }
  }

  // ─── files ────────────────────────────────────────────────────────────────────────────────────────────────────
  protected asksFile(p: NeedPressPlan): boolean {
    return mayAttach(p, this.has);
  }

  protected fileLabel(p: NeedPressPlan): string {
    return fileAsk(p);
  }

  protected setFile(p: NeedPressPlan, file: File | null): void {
    this.files.update((m) => {
      const next = new Map(m);
      if (file) next.set(planKey(p), file);
      else next.delete(planKey(p));
      return next;
    });
  }

  // ─── the press ────────────────────────────────────────────────────────────────────────────────────────────────
  /** «ليس الآن»: the money needs stay as they were; what else was planned waits for «تأكيد التنفيذ». */
  protected withoutMoney(): void {
    const spend = this.rows().filter((r) => r.kind === 'spend').flatMap((r) => planNeedIds(r.plan));
    this.short.set(null);
    if (this.rows().every((r) => r.kind === 'spend')) {
      // On the need's own page the plan stays, to press again.
      if (!this.inline()) this.openChanged(false);
      return;
    }
    const detail = 'رصيد الصندوق لا يكفي، وبقي الاحتياج كما هو.';
    this.rows.update((rows) => rows.filter((r) => r.kind !== 'spend'));
    this.refusals.update((r) => ({ ...r, spend: [...(r.spend ?? []), ...spend.map((needId) => ({ needId, number: null, code: 'Finance.FundShort', detail }))] }));
  }

  async confirm(consent: FundConsent | null = null): Promise<void> {
    const asked = this.request();
    if (!asked || this.stage() !== 'confirm' || this.refreshing() || !this.rows().length || (this.short() && !consent)) return;
    this.stage.set('running');
    this.runner.busy.set(true);
    const plans = this.rows();
    const files = new Map(this.files());
    const made: MadeRow[] = [];
    const refused: NeedPressRefusal[] = [];
    try {
      // The money first: when its fund turns out short, nothing else is made before the user answers.
      for (const kind of new Set(plans.map((r) => r.kind).sort((a, b) => Number(b === 'spend') - Number(a === 'spend')))) {
        const own = plans.filter((r) => r.kind === kind).map((r) => r.plan);
        const ids = [...new Set(own.flatMap((p) => planNeedIds(p)))];
        const { warehouses, accounts } = this.choices(kind);
        const choices: NeedPressChoices = {
          ...(warehouses ? { warehouses: warehouses.filter((w) => ids.includes(w.needId)) } : {}),
          ...(accounts ? { accounts: accounts.filter((a) => ids.includes(a.needId)) } : {}),
          ...(kind === 'spend' && consent ? { consent } : {}),
        };
        try {
          const r = await firstValueFrom(this.api.press(kind, ids, choices));
          refused.push(...r.refused);
          for (const doc of r.made) made.push(await this.finisher.finish(doc, doc.status === 'Draft' ? takeFile(doc, own, files) : null));
        } catch (e: unknown) {
          const short = kind === 'spend' ? readFundShort(e) : null;
          if (short) {
            this.short.set(short);
            this.stage.set('confirm');
            return;
          }
          const detail = this.message(e);
          refused.push(...ids.map((needId) => ({ needId, number: null, code: 'Failed', detail })));
        }
      }
    } finally {
      this.runner.busy.set(false);
    }
    const left = [...this.leftOut(), ...this.describe(refused)];
    this.made.set(made);
    this.failed.set(left);
    this.stage.set('result');
    asked.answer({ made: made.length, refused: Object.fromEntries(left.map((l) => [l.needId, l.detail])) });
    if (this.inline()) this.finished.emit({ made, failed: left.map((l) => l.detail) });
  }

  protected openChanged(open: boolean): void {
    this.open.set(open);
    if (open) return;
    this.planNo++;
    this.request()?.answer(null); // no effect after the result was answered
    this.request.set(null);
    this.runner.request.set(null);
  }

  protected openDocument(doc: NeedPressDocument): void {
    const link = documentLink(doc.docType, doc.id, this.has);
    if (!link) return;
    this.openChanged(false);
    void this.router.navigate([link.path], { queryParams: link.query ?? {} });
  }

  // ─── text ─────────────────────────────────────────────────────────────────────────────────────────────────────
  private describe(refused: readonly NeedPressRefusal[]): readonly LeftOut[] {
    return refused.map((r) => {
      const need = this.needOf(r.needId);
      return { need, needId: r.needId, detail: r.detail, cure: curedBy(need, r) };
    });
  }

  private message(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
  }

  protected needOf(id: string): NeedDto | undefined {
    return this.request()?.needs.find((n) => n.id === id);
  }
  protected needIds(p: NeedPressPlan): readonly string[] {
    return planNeedIds(p);
  }
  protected needsOf(ids: readonly string[]): readonly NeedDto[] {
    return ids.map((id) => this.needOf(id)).filter((n): n is NeedDto => !!n);
  }
  /** The recipients: one family on every document but a purchase order. */
  protected families(ids: readonly string[]): string {
    return [...new Set(this.needsOf(ids).map((n) => n.familyNameAr))].join('، ');
  }
  protected what(n: NeedDto): string {
    return n.itemNameAr ?? n.description ?? n.categoryAr;
  }
  protected key(p: NeedPressPlan): string {
    return planKey(p);
  }
  protected docName(t: string): string {
    return docTypeAr(t);
  }
  protected readonly lineId = (l: PlanLine): string => l.needId;
  protected readonly lineColumns = computed<readonly TableColumn[]>(() => [
    { key: 'item', label: 'الصنف', stackRole: 'main' },
    { key: 'qty', label: this.buying() ? 'الناقص' : 'الكمية' },
    ...(this.buying() ? [] : [{ key: 'before', label: 'المتاح قبل' }, { key: 'after', label: 'بعد' }]),
  ]);
  protected readonly lineText = (l: PlanLine, key: string): string =>
    this.quantity(key === 'before' ? l.before : key === 'after' ? l.after : l.qty, this.needOf(l.needId));
  protected quantity(value: number | null | undefined, n: NeedDto | undefined): string {
    return qty(value, n?.unitNameAr);
  }
  /** For a part that takes the function itself. */
  protected readonly money = money;
  protected amount(value: number | null | undefined): string {
    return money(value);
  }
  /** What becomes of the document, in the words of who it waits for. */
  protected state(p: NeedPressPlan): string {
    if (p.docType === 'PurchaseOrder') return 'مسودة أمر شراء';
    if (p.finishes || this.files().has(planKey(p))) return 'يُنهى الآن';
    if (p.requiredFile) return 'يبقى مسودة بلا الملف';
    return p.docType === 'Expense' ? 'مسودة بانتظار المالية' : 'مسودة بانتظار المخزن';
  }
  protected madeState(m: MadeRow): string {
    if (m.doc.docType === 'PurchaseOrder') return 'مسودة أمر شراء';
    if (m.doc.status !== 'Draft') return 'تم';
    return m.doc.docType === 'Expense' ? 'مسودة بانتظار المالية' : 'مسودة بانتظار المخزن';
  }
  protected mayOpen(doc: NeedPressDocument): boolean {
    return documentLink(doc.docType, doc.id, this.has) !== null;
  }
}
