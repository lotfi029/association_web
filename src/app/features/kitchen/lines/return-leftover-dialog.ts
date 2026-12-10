import { HttpErrorResponse } from '@angular/common/http';
import { Component, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { number } from '@core/format/format';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { LineCardMaterial } from '@data/kitchen/models/kv2.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { ToastBus } from '@util/toast-bus';

/** KLF: the line card's materials, or a closed line's leftovers from the «مخازن المطبخ» tab. */
export type LeftoverMaterial = Pick<LineCardMaterial, 'itemId' | 'itemNameAr' | 'retained'>;

interface LeftoverRow {
  readonly material: LeftoverMaterial;
  qty: number | null;
}

/**
 * KPW-3 (owner decision 1): «إرجاع للمخزن» is manual. A produced line still holding materials shows them here; the user
 * types how much of each goes back to the kitchen store (shared stock again). Nothing is returned on its own when a line
 * finishes. `Kitchen.Production.Produce`.
 */
@Component({
  selector: 'app-kitchen-return-leftover-dialog',
  imports: [AmsDialog],
  template: `
    <ams-dialog
      [(open)]="open"
      title="إرجاع للمخزن"
      subtitle="ما بقي من مواد البند يعود لمخزنه ويصبح متاحًا لبنود أخرى"
      size="md"
      saveLabel="إرجاع"
      [busy]="busy()"
      testId="kitchen-return-leftover"
      (saved)="submit()"
    >
      @if (rows().length) {
        <div class="scroll">
          <table class="mini" data-testid="kitchen-leftover-rows">
            <thead><tr><th>الصنف</th><th class="n">متبقٍ مع البند</th><th class="n">يُرجَع</th></tr></thead>
            <tbody>
              @for (r of rows(); track r.material.itemId; let i = $index) {
                <tr>
                  <td>{{ r.material.itemNameAr ?? '—' }}</td>
                  <td class="n" dir="ltr">{{ number(r.material.retained) }}</td>
                  <td class="n">
                    <input
                      type="number"
                      dir="ltr"
                      min="0"
                      step="0.001"
                      [max]="r.material.retained"
                      [value]="r.qty ?? ''"
                      (input)="setQty(i, $event)"
                      [attr.aria-label]="'الكمية المرجعة من ' + (r.material.itemNameAr ?? 'الصنف')"
                    />
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="muted">لا يحتفظ البند بأي مواد.</p>
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
    </ams-dialog>
  `,
  styles: `
    .scroll { overflow-x: auto; position: relative; }
    .muted { color: var(--text-2); font-size: var(--fs-sm); }
    .error { color: var(--danger); font-size: var(--fs-sm); }
    .mini { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .mini th, .mini td { padding: var(--s2); border-bottom: 1px solid var(--border); text-align: start; }
    .mini th { color: var(--text-2); font-weight: 500; }
    .mini .n { text-align: end; }
    .mini input { width: 7rem; max-width: 100%; padding: 4px 6px; border: 1px solid var(--border); border-radius: var(--r-sm); font: inherit; }
  `,
})
export class ReturnLeftoverDialog {
  private readonly api = inject(KitchenRunsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly lineId = input.required<string>();
  /** The card's materials; only those the line still retains are listed. */
  readonly materials = input<readonly LeftoverMaterial[]>([]);
  readonly returned = output<void>();

  protected readonly rows = signal<LeftoverRow[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly number = number;

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const materials = this.materials();
      untracked(() => {
        this.rows.set(materials.filter((m) => m.retained > 0).map((material) => ({ material, qty: material.retained })));
        this.error.set(null);
      });
    });
  }

  protected setQty(index: number, event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    const qty = raw === '' ? null : Number(raw);
    this.rows.update((rs) => rs.map((r, i) => (i === index ? { ...r, qty } : r)));
  }

  protected async submit(): Promise<void> {
    const rows = this.rows();
    for (const r of rows) {
      if (r.qty === null || !Number.isFinite(r.qty) || r.qty < 0 || r.qty > r.material.retained) {
        this.error.set(`كمية «${r.material.itemNameAr ?? 'الصنف'}» بين صفر و${number(r.material.retained)}.`);
        return;
      }
    }
    const items = rows.filter((r) => (r.qty ?? 0) > 0).map((r) => ({ itemId: r.material.itemId, qty: Math.round(r.qty! * 1000) / 1000 }));
    if (!items.length) {
      this.error.set('أدخل كمية لصنف واحد على الأقل.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.returnLeftover(this.lineId(), { items }));
      this.toast.show('أُرجعت المواد للمخزن.', 'success');
      this.open.set(false);
      this.returned.emit();
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الإرجاع.');
    } finally {
      this.busy.set(false);
    }
  }
}
