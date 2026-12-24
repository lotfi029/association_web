import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { number } from '@core/format/format';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsField, type FieldOption } from '@ui/field/field';
import { safeRxResource } from '@util/safe-resource';
import { LineStore } from './line-store';

/** The meals the line made, and moving ready ones to a warehouse and back (opened from «المزيد»). */
@Component({
  selector: 'app-kitchen-line-batches',
  imports: [AmsButton, AmsCard, AmsDate, AmsField, RouterLink],
  template: `
    <ams-card heading="الدفعات">
      <div class="scroll">
        <table class="mini" data-testid="line-batches">
          <thead><tr><th>الدفعة</th><th class="n">منتج</th><th class="n">في المطبخ</th><th class="n">في المخازن</th><th>تنتهي</th></tr></thead>
          <tbody>
            @for (b of store.card()!.batches; track b.id) {
              <tr>
                <td><a routerLink="/kitchen/meals" [queryParams]="{ tab: 'batches', open: b.id }" dir="ltr">{{ b.number }}</a></td>
                <td class="n" dir="ltr">{{ number(b.produced) }}</td>
                <td class="n" dir="ltr">{{ number(b.remaining) }}</td>
                <td class="n" dir="ltr">{{ number(b.inWarehouse) }}</td>
                <td><ams-date [value]="b.useByUtc" time /></td>
              </tr>
            } @empty {
              <tr><td colspan="5" class="muted">لا دفعات بعد.</td></tr>
            }
          </tbody>
        </table>
      </div>
      @if (store.moving(); as way) {
        <section class="move no-print" data-testid="line-move">
          <h3 class="sechead">{{ way === 'out' ? 'نقل وجبات إلى مخزن' : 'إرجاع وجبات للمطبخ' }}</h3>
          <div class="row">
            <ams-field kind="number" label="عدد الحصص" [hint]="(way === 'out' ? 'الجاهز في المطبخ: ' : 'الموجود في المخازن: ') + number(max())" [step]="1" [minValue]="1" [value]="quantity()" (valueChange)="quantity.set($event)" />
            <ams-field kind="select" label="المخزن" emptyLabel="اختر المخزن" [options]="warehouseOptions()" [value]="warehouse()" (valueChange)="warehouse.set($event)" />
            <ams-field label="ملاحظات (اختياري)" [value]="notes()" (valueChange)="notes.set($event)" />
          </div>
          @if (problem() ?? store.failure(); as e) {
            <p class="error" role="alert">{{ e }}</p>
          }
          <div class="actions">
            <ams-button variant="primary" [disabled]="store.busy()" data-testid="line-move-save" (click)="save(way)">{{ way === 'out' ? 'نقل' : 'إرجاع' }}</ams-button>
            <ams-button [disabled]="store.busy()" (click)="store.moving.set(null)">إلغاء</ams-button>
          </div>
        </section>
      }
    </ams-card>
  `,
  styleUrl: '../kitchen-page.scss',
  styles: `.move { display: grid; gap: var(--s3); }`,
})
export class LineBatches {
  protected readonly store = inject(LineStore);
  private readonly api = inject(KitchenRunsApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  protected readonly number = number;

  protected readonly quantity = signal<number | null>(null);
  protected readonly warehouse = signal<string | null>(null);
  protected readonly notes = signal('');
  protected readonly problem = signal<string | null>(null);
  protected readonly max = computed(() => (this.store.moving() === 'out' ? this.store.readyInKitchen() : this.store.inWarehouse()));

  private readonly warehouses = safeRxResource({ params: () => (this.store.moving() ? true : undefined), stream: () => this.lookups.warehouses('Main') });
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    (this.warehouses.value() ?? []).filter((w) => w.isActive).map((w) => ({ value: w.id, label: w.nameAr })),
  );

  constructor() {
    effect(() => {
      if (!this.store.moving()) return;
      this.quantity.set(null);
      this.warehouse.set(null);
      this.notes.set('');
      this.problem.set(null);
    });
  }

  protected async save(way: 'out' | 'back'): Promise<void> {
    const [quantity, warehouseId, id] = [this.quantity(), this.warehouse(), this.store.id()!];
    if (!quantity || quantity < 1 || !Number.isInteger(quantity) || quantity > this.max()) {
      return this.problem.set(`أدخل عدد حصص صحيحًا من 1 إلى ${number(this.max())}.`);
    }
    if (!warehouseId) return this.problem.set('اختر المخزن.');
    this.problem.set(null);
    const body = { quantity, warehouseId, notes: this.notes().trim() || null };
    const moved = await this.store.act(
      () => (way === 'out' ? this.api.mealsToWarehouse(id, body) : this.api.mealsFromWarehouse(id, body)),
      way === 'out' ? 'نُقلت الحصص إلى المخزن.' : 'أُرجعت الحصص للمطبخ.',
    );
    if (moved) this.store.moving.set(null);
  }
}
