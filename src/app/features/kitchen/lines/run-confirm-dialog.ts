import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { number } from '@core/format/format';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { ProductionRunSummary, RunPreview, RunPreviewItem } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { cairoEndOfDayInstant, todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';

/** API `RunRules.VariancePercent` - above it a consumed quantity needs a reason (the server decides again). */
const VARIANCE_PERCENT = 10;

interface IngredientRow {
  readonly item: RunPreviewItem;
  consumed: number | null;
  wasted: number | null;
  reason: string;
}

/** «HH:mm[:ss]» of `date` (Cairo wall clock) as a UTC instant, without `Intl`: the API-side day end minus the seconds left. */
function cairoInstant(date: string, time: string): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time.trim());
  if (!m) return null;
  const secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0);
  if (secs > 86_399) return null;
  const end = Date.parse(cairoEndOfDayInstant(date));
  return new Date(end - (86_399 - secs) * 1000).toISOString();
}

/** A quantity with at most 3 decimals (API `PrecisionScale(18, 3)`). */
function threeDecimals(v: number): boolean {
  return Math.abs(Math.round(v * 1000) - v * 1000) < 1e-6;
}

/**
 * KW4 (BRD §11, PR-1..PR-5): confirm one run. The preview (`/run-preview?servings`) names the maximum producible servings
 * and each ingredient's planned quantity for them; the cook enters servings (≤ max), the date, start and end time, and the
 * actual consumed / wasted per ingredient (3 decimals). A consumed quantity more than 10 % off the plan needs a reason.
 */
@Component({
  selector: 'app-kitchen-run-confirm-dialog',
  imports: [AmsButton, AmsDialog, AmsField],
  template: `
    <ams-dialog [(open)]="open" title="تأكيد تشغيلة إنتاج" size="lg" saveLabel="تأكيد التشغيلة" [busy]="busy()" testId="kitchen-run-confirm" (saved)="submit()">
      @if (preview(); as p) {
        <p class="muted">
          المفتوح {{ number(p.openServings) }} حصة · الممكن الآن بالمواد المتاحة <b dir="ltr">{{ number(p.maxProducible) }}</b> حصة.
        </p>
        <div class="formgrid">
          <ams-field kind="number" label="عدد الحصص" [step]="1" [minValue]="1" [maxValue]="p.maxProducible" [value]="servings()" (valueChange)="servings.set($any($event))" />
          <div class="recalc">
            <ams-button variant="secondary" [disabled]="loading()" (click)="loadPreview()">إعادة حساب الكميات</ams-button>
          </div>
          <ams-field kind="date" label="تاريخ التشغيلة" [value]="runDate()" (valueChange)="runDate.set($any($event))" />
          <span></span>
          <ams-field kind="time" label="وقت البداية" [value]="start()" (valueChange)="start.set($any($event) ?? '')" />
          <ams-field kind="time" label="وقت النهاية" [value]="end()" (valueChange)="end.set($any($event) ?? '')" />
        </div>
        <table class="mini" data-testid="kitchen-run-ingredients">
          <thead>
            <tr><th>الصنف</th><th class="n">المخطط</th><th class="n">المتاح</th><th>المستهلك</th><th>الهدر</th><th>سبب الفرق</th></tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.item.itemId; let i = $index) {
              <tr>
                <td>{{ r.item.itemNameAr ?? '—' }}@if (r.item.isExtra) { <span class="muted">(إضافي)</span> }</td>
                <td class="n" dir="ltr">{{ number(r.item.planned) }}</td>
                <td class="n" dir="ltr">{{ number(r.item.available) }}</td>
                <td><input type="number" step="0.001" min="0" dir="ltr" [value]="r.consumed ?? ''" (input)="setQty(i, 'consumed', $event)" aria-label="المستهلك" /></td>
                <td><input type="number" step="0.001" min="0" dir="ltr" [value]="r.wasted ?? ''" (input)="setQty(i, 'wasted', $event)" aria-label="الهدر" /></td>
                <td>
                  @if (needsReason(r)) {
                    <input type="text" [value]="r.reason" (input)="setReason(i, $event)" aria-label="سبب الفرق" placeholder="مطلوب" />
                  } @else {
                    <span class="muted">—</span>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
        <ams-field kind="textarea" label="ملاحظات (اختياري)" [value]="notes()" (valueChange)="notes.set($any($event) ?? '')" />
      } @else if (loading()) {
        <p class="muted">جارٍ حساب الممكن…</p>
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
    </ams-dialog>
  `,
  styles: `
    .muted { color: var(--text-2); font-size: var(--fs-sm); }
    .error { color: var(--danger); font-size: var(--fs-sm); }
    .recalc { display: flex; align-items: flex-end; }
    .mini { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); margin-block: var(--s3); }
    .mini th, .mini td { padding: var(--s2); border-bottom: 1px solid var(--border); text-align: start; }
    .mini th { color: var(--text-2); font-weight: 500; }
    .mini .n { text-align: end; }
    .mini input { width: 100%; max-width: 120px; }
  `,
})
export class RunConfirmDialog {
  private readonly api = inject(KitchenRunsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly lineId = input.required<string>();
  readonly confirmed = output<ProductionRunSummary>();

  protected readonly preview = signal<RunPreview | null>(null);
  protected readonly rows = signal<IngredientRow[]>([]);
  protected readonly servings = signal<number | null>(null);
  protected readonly runDate = signal<string | null>(todayCairo());
  protected readonly start = signal('');
  protected readonly end = signal('');
  protected readonly notes = signal('');
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly number = number;
  private readonly maxProducible = computed(() => this.preview()?.maxProducible ?? 0);

  constructor() {
    effect(() => {
      if (this.open()) {
        untracked(() => {
          this.preview.set(null);
          this.servings.set(null);
          this.runDate.set(todayCairo());
          this.start.set('');
          this.end.set('');
          this.notes.set('');
          this.error.set(null);
          void this.loadPreview();
        });
      }
    });
  }

  async loadPreview(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const p = await firstValueFrom(this.api.runPreview(this.lineId(), this.servings()));
      this.preview.set(p);
      if (this.servings() === null) this.servings.set(p.servings);
      this.rows.set(p.items.map((item) => ({ item, consumed: item.planned, wasted: 0, reason: '' })));
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر حساب الممكن.');
    } finally {
      this.loading.set(false);
    }
  }

  protected setQty(index: number, key: 'consumed' | 'wasted', event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    const value = raw === '' ? null : Number(raw);
    this.rows.update((rs) => rs.map((r, i) => (i === index ? { ...r, [key]: value } : r)));
  }

  protected setReason(index: number, event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.rows.update((rs) => rs.map((r, i) => (i === index ? { ...r, reason: value } : r)));
  }

  protected needsReason(r: IngredientRow): boolean {
    const planned = r.item.planned;
    return planned > 0 && Math.abs((r.consumed ?? 0) - planned) > (planned * VARIANCE_PERCENT) / 100;
  }

  protected async submit(): Promise<void> {
    const servings = this.servings();
    const date = this.runDate();
    if (!servings || servings < 1 || !Number.isInteger(servings)) return this.fail('عدد الحصص يجب أن يكون عددًا صحيحًا أكبر من صفر.');
    if (servings > this.maxProducible()) return this.fail(`الحد الأقصى الممكن الآن ${this.maxProducible()} حصة.`);
    if (!date) return this.fail('اختر تاريخ التشغيلة.');
    const startAt = cairoInstant(date, this.start());
    const endAt = cairoInstant(date, this.end());
    if (!startAt || !endAt) return this.fail('أدخل وقتي البداية والنهاية.');
    if (endAt <= startAt) return this.fail('وقت النهاية يجب أن يكون بعد وقت البداية.');
    // The rows hold the preview's quantities: a servings change must be recalculated first, or the API would plan them itself
    // and drop what was entered here.
    if (this.preview()?.servings !== servings) return this.fail('غيّرت عدد الحصص — اضغط «إعادة حساب الكميات» ثم راجع الكميات قبل التأكيد.');
    for (const r of this.rows()) {
      const c = r.consumed ?? 0;
      const w = r.wasted ?? 0;
      if (c < 0 || w < 0) return this.fail('الكميات لا تكون سالبة.');
      if (!threeDecimals(c) || !threeDecimals(w)) return this.fail('الكمية بثلاثة أرقام عشرية على الأكثر.');
      if (this.needsReason(r) && !r.reason.trim()) return this.fail(`اكتب سبب الفرق في «${r.item.itemNameAr ?? '—'}».`);
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const run = await firstValueFrom(
        this.api.confirmRun({
          lineId: this.lineId(),
          runDate: date,
          startAtUtc: startAt,
          endAtUtc: endAt,
          servings,
          ingredients: this.rows().map((r) => ({ itemId: r.item.itemId, consumed: r.consumed ?? 0, wasted: r.wasted ?? 0, varianceReason: r.reason.trim() || null })),
          notes: this.notes().trim() || null,
        }),
      );
      this.toast.show(`تأكدت التشغيلة ${run.number}.`, 'success');
      this.open.set(false);
      this.confirmed.emit(run);
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تأكيد التشغيلة.');
    } finally {
      this.busy.set(false);
    }
  }

  private fail(message: string): void {
    this.error.set(message);
  }
}
