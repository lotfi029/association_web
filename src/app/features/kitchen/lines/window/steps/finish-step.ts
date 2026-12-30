import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, forwardRef, inject, linkedSignal, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number, qty } from '@core/format/format';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { RunPreview } from '@data/kitchen/models/kv2.model';
import { AmsEntryRow } from '@ui/entry-row/entry-row';
import { AmsField } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { LineState } from '../line-state';
import { LINE_STEP, LineStore, type LineStep } from '../line-store';
import { SERVINGS_REFUSED, finishProblem, isServings, needsReason, type FinishProblem, type FinishRow } from './finish-rules';

type Typed = Partial<Pick<FinishRow, 'used' | 'wasted' | 'reason'>>;

/**
 * In production: the servings and each material's used and wasted quantities, filled as the API plans them (`/run-preview`).
 * «إنهاء الإنتاج» checks them, then the same button takes one confirmation, in place. What is left of the materials stays on
 * the line until it is returned by hand (`return-step.ts`).
 */
@Component({
  selector: 'app-kitchen-finish-step',
  imports: [AmsEntryRow, AmsField, AmsLoadError, AmsLoading, LineState],
  providers: [{ provide: LINE_STEP, useExisting: forwardRef(() => FinishStep) }],
  template: `
    <div aria-live="polite">
      @if (store.asking()) {
        <app-kitchen-line-state heading="راجع ثم أكّد" [text]="checkText()" />
      } @else {
        <app-kitchen-line-state heading="الإنتاج جارٍ" [text]="store.action() ? 'الكميات مملوءة كما خُطط لها. عدّل ما اختلف فقط.' : null" />
      }
    </div>
    @if (store.action()) {
      @if (loadError(); as message) {
        <ams-load-error [message]="message" hint="" [compact]="true" (retried)="read()" />
      }
      @if (store.asking()) {
        <ul data-testid="line-finish-check">
          @for (r of rows(); track r.item.itemId) {
            <li>
              <strong>{{ r.item.itemNameAr ?? '—' }}</strong>
              <span>استُهلك {{ qty(r.used, r.unit) }}@if (r.wasted) { · هدر {{ qty(r.wasted, r.unit) }}}</span>
              @if (r.asksWhy) {
                <span class="why">سبب الفرق: {{ r.reason }}</span>
              }
            </li>
          }
          @if (notes().trim()) {
            <li class="why">{{ notes() }}</li>
          }
        </ul>
      } @else if (preview(); as p) {
        <ams-field
          kind="number"
          label="عدد الحصص المنتجة"
          [hint]="'الممكن بالمواد المتاحة ' + number(p.maxProducible) + ' حصة'"
          [step]="1"
          [minValue]="1"
          [disabled]="store.busy()"
          [error]="refusalOf(null, 'servings')"
          [value]="servings()"
          (valueChange)="typeServings($event)"
        />
        <div>
          @for (r of rows(); track r.item.itemId) {
            <ams-entry-row [name]="r.item.itemNameAr ?? '—'" [note]="r.note">
              <ams-field
                kind="number"
                label="المستهلك"
                [step]="0.001"
                [minValue]="0"
                [disabled]="store.busy()"
                [error]="refusalOf(r.item.itemId, 'used')"
                [value]="r.used"
                (valueChange)="type(r.item.itemId, { used: $event })"
              />
              <ams-field
                kind="number"
                label="الهدر"
                [step]="0.001"
                [minValue]="0"
                [disabled]="store.busy()"
                [error]="refusalOf(r.item.itemId, 'wasted')"
                [value]="r.wasted"
                (valueChange)="type(r.item.itemId, { wasted: $event })"
              />
              @if (r.asksWhy) {
                <ams-field
                  class="wide"
                  label="سبب الفرق (مطلوب)"
                  [disabled]="store.busy()"
                  [error]="refusalOf(r.item.itemId, 'reason')"
                  [value]="r.reason"
                  (valueChange)="type(r.item.itemId, { reason: $event })"
                />
              }
            </ams-entry-row>
          }
        </div>
        <ams-field kind="textarea" label="ملاحظات (اختياري)" [disabled]="store.busy()" [error]="refusalOf(null, 'notes')" [value]="notes()" (valueChange)="typeNotes($event)" />
      } @else if (!loadError()) {
        <ams-loading [compact]="true" />
      }
    }
  `,
  styles: `
    :host { display: grid; gap: var(--s3); }
    .wide { grid-column: 1 / -1; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: grid; gap: var(--s1); padding: var(--s2) 0; border-block-end: 1px solid var(--border); overflow-wrap: anywhere; }
    .why { color: var(--text-2); }
  `,
})
export class FinishStep implements LineStep {
  readonly filled = true;
  protected readonly store = inject(LineStore);
  private readonly api = inject(KitchenRunsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly destroyed = inject(DestroyRef);
  protected readonly number = number;
  protected readonly qty = qty;

  protected readonly preview = signal<RunPreview | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly problem = signal<FinishProblem | null>(null);

  // ─── what was typed, over what was planned ──────────────────────────────────────────────────
  private readonly typedServings = signal<number | null | undefined>(undefined);
  private readonly typed = signal<Readonly<Record<string, Typed>>>({});
  protected readonly notes = signal('');
  protected readonly servings = computed(() => {
    const typed = this.typedServings();
    return typed === undefined ? (this.preview()?.servings ?? null) : typed;
  });
  private readonly units = computed(() => new Map((this.store.card()?.materials ?? []).map((m) => [m.itemId, m.unitNameAr])));
  protected readonly rows = computed(() =>
    (this.preview()?.items ?? []).map((item) => {
      const row = { item, used: item.planned, wasted: 0, reason: '', ...this.typed()[item.itemId] };
      const unit = this.units().get(item.itemId) ?? null;
      const note = `المخطط ${qty(item.planned, unit)} · المتاح ${qty(item.available, unit)}${item.isExtra ? ' · مادة إضافية' : ''}`;
      return { ...row, unit, note, asksWhy: needsReason(item.planned, row.used) };
    }),
  );
  protected readonly checkText = computed(() => {
    const [made, planned] = [this.servings(), this.preview()?.openServings];
    return `أُنتجت ${number(made)} حصة${made === planned ? '' : `، والمخطط ${number(planned)}`}. بعد التأكيد يكتمل البند، ولا يُسجَّل له إنتاج آخر.`;
  });

  protected typeServings(value: number | null): void {
    this.typedServings.set(value);
    this.problem.set(null);
  }
  protected type(itemId: string, change: Typed): void {
    this.typed.update((all) => ({ ...all, [itemId]: { ...all[itemId], ...change } }));
    this.problem.set(null);
  }
  protected typeNotes(value: string): void {
    this.notes.set(value);
    this.problem.set(null);
  }

  // ─── the plan ───────────────────────────────────────────────────────────────────────────────
  /** The servings the rows are planned for: the last whole number typed; null = what the line still has to make. */
  private readonly planFor = linkedSignal<number | null | undefined, number | null>({
    source: this.typedServings,
    computation: (typed, before) => (typed !== undefined && isServings(typed) ? typed : (before?.value ?? null)),
  });
  /** The finish was sent: the line is over, so its plan is not read again. */
  private sent = false;

  constructor() {
    effect(() => {
      if (!this.store.action()) return;
      this.planFor();
      this.store.version();
      if (!this.sent) untracked(() => void this.read());
    });
  }

  private reads = 0;
  /** Reads the plan; true when this answer is the one on screen. */
  protected async read(): Promise<boolean> {
    const mine = ++this.reads;
    try {
      const plan = await firstValueFrom(this.api.runPreview(this.store.id()!, this.planFor()));
      if (mine !== this.reads) return false;
      this.preview.set(plan);
      this.loadError.set(null);
      return true;
    } catch (e) {
      if (mine === this.reads) this.loadError.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر حساب الكميات.');
      return false;
    }
  }

  // ─── the main button: check, then confirm ───────────────────────────────────────────────────
  async run(): Promise<void> {
    if (this.store.asking()) return this.finish();
    this.problem.set(null);
    if (this.preview() && !isServings(this.servings())) return this.refuse(SERVINGS_REFUSED);
    // What is available moves with the store's shared stock: only a fresh plan may refuse.
    const fresh = await this.store.calls.run(async (here) => (await this.read()) && here());
    const [plan, servings] = [this.preview(), this.servings()];
    if (!fresh || !plan || servings === null || this.destroyed.destroyed) return;
    const problem = finishProblem(servings, plan.maxProducible, this.rows(), this.notes());
    if (problem) return this.refuse(problem);
    this.store.asking.set(`تأكيد: أُنتجت ${number(servings)} حصة`);
  }

  private async finish(): Promise<void> {
    const request = {
      servings: this.servings()!,
      ingredients: this.rows().map((r) => ({ itemId: r.item.itemId, consumed: r.used ?? 0, wasted: r.wasted ?? 0, varianceReason: r.asksWhy ? r.reason.trim() : null })),
      notes: this.notes().trim() || null,
    };
    const known = new Set((this.store.card()?.runs ?? []).map((r) => r.id));
    this.sent = true;
    await this.store.act(() => this.api.finish(this.store.id()!, request), 'سُجّل الإنتاج.', 'الإنتاج سُجّل', {
      plain: 'finish',
      reread: () => !!this.store.card()?.runs.some((r) => !known.has(r.id) && r.servings === request.servings),
      refused: () => {
        this.sent = false;
        this.store.asking.set(null);
        void this.read();
      },
    });
  }

  protected refusalOf(itemId: string | null, field: FinishProblem['field']): string | null {
    const problem = this.problem();
    return problem?.itemId === itemId && problem.field === field ? problem.text : null;
  }
  /** Says it at its field, and goes there: on a phone the row may be far from the button. */
  private refuse(problem: FinishProblem): void {
    this.problem.set(problem);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), { injector: this.injector });
  }
}
