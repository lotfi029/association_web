import { Component, computed, effect, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { money, number } from '@core/format/format';
import { KitchenPermissions } from '@core/permissions/permissions';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { enumLabel } from '@util/enum-labels';
import { kitchenPill } from '../../shared/kitchen-pill';
import { LineExtras } from '../line-extras';
import { LineMaterialsTab } from '../line-materials-tab';
import { LineStore } from './line-store';

const MATERIAL: Readonly<Record<string, { readonly label: string; readonly variant: PillVariant }>> = {
  Consumed: { label: 'استُهلك', variant: 'archived' },
  Enough: { label: 'كافٍ', variant: 'success' },
  Short: { label: 'ناقص', variant: 'warning' },
};
const SUPPLY: Readonly<Record<string, string>> = { Transfer: 'تحويل', Purchase: 'أمر شراء', Return: 'مرتجع' };

/** «المواد»: what the line needs, its balance, the extra materials and the supply. */
@Component({
  selector: 'app-kitchen-line-materials-pane',
  imports: [AmsCard, AmsDate, AmsPill, LineExtras, LineMaterialsTab, RouterLink],
  template: `
    @let c = store.card()!;
    @let d = store.detail()!;
    @if (store.tab() === 'materials') {
      <app-kitchen-line-materials-tab [lineId]="store.id()!" [version]="store.version()" />
      @if (seesExtras()) {
        <app-kitchen-line-extras [lineId]="store.id()!" [open]="store.isOpen()" [version]="store.version()" (changed)="store.reload()" />
      }
    }
    <ams-card heading="استهلاك المواد الإضافية">
      <div class="scroll">
        <table class="mini" data-testid="line-extras">
          <thead><tr><th>الصنف</th><th>الوحدة</th><th>الحالة</th><th class="n">المطلوب</th><th class="n">مستلم</th><th class="n">مستهلك</th><th class="n">محتفظ به</th><th class="n">قيمة الاستهلاك</th></tr></thead>
          <tbody>
            @for (m of extras(); track m.itemId) {
              <tr>
                <td>{{ m.itemNameAr ?? '—' }}</td>
                <td>{{ m.unitNameAr ?? '—' }}</td>
                <td>
                  @if (material(m.status); as s) { <ams-pill [variant]="s.variant">{{ s.label }}</ams-pill> } @else { — }
                </td>
                <td class="n" dir="ltr">{{ number(m.plannedTotal) }}</td>
                <td class="n" dir="ltr">{{ number(m.received) }}</td>
                <td class="n" dir="ltr">{{ number(m.consumed) }}</td>
                <td class="n" dir="ltr">{{ number(m.retained) }}</td>
                <td class="n">{{ money(m.consumedValue) }}</td>
              </tr>
            } @empty {
              <tr><td colspan="8" class="muted">لا مواد إضافية على هذا البند.</td></tr>
            }
          </tbody>
        </table>
      </div>
    </ams-card>

    <ams-card heading="رصيد المواد">
      <p class="muted">المستلم − المُرجَع − المستهلك − الهدر = المحتفظ به. صافي المنصرف = المستلم − المُرجَع.</p>
      <div class="scroll">
        <table class="mini" data-testid="line-materials">
          <thead>
            <tr>
              <th>الصنف</th><th>الوحدة</th><th>الحالة</th><th class="n">المطلوب</th><th class="n">مستلم</th><th class="n">من المشترك</th><th class="n">مُرجَع</th>
              <th class="n">صافي المنصرف</th><th class="n">مستهلك</th><th class="n">هدر</th><th class="n">أُفرج للمشترك</th>
              <th class="n">محتفظ به</th><th class="n">للحصة (فعلي)</th><th class="n">قيمة الاستهلاك</th>
            </tr>
          </thead>
          <tbody>
            @for (m of c.materials; track m.itemId) {
              <tr>
                <td>{{ m.itemNameAr ?? '—' }}@if (m.isExtra) { <span class="muted">(إضافي)</span> }</td>
                <td>{{ m.unitNameAr ?? '—' }}</td>
                <td>
                  @if (material(m.status); as s) { <ams-pill [variant]="s.variant">{{ s.label }}</ams-pill> } @else { — }
                </td>
                <td class="n" dir="ltr">{{ number(m.plannedTotal) }}</td>
                <td class="n" dir="ltr">{{ number(m.received) }}</td>
                <td class="n" dir="ltr">{{ number(m.fromShared) }}</td>
                <td class="n" dir="ltr">{{ number(m.returned) }}</td>
                <td class="n" dir="ltr">{{ number(m.netIssued) }}</td>
                <td class="n" dir="ltr">{{ number(m.consumed) }}</td>
                <td class="n" dir="ltr">{{ number(m.wasted) }}</td>
                <td class="n" dir="ltr">{{ number(m.released) }}</td>
                <td class="n" dir="ltr"><b>{{ number(m.retained) }}</b></td>
                <td class="n" dir="ltr">{{ number(m.actualPerServing) }} / {{ number(m.plannedPerServing) }}</td>
                <td class="n">{{ money(m.consumedValue) }}</td>
              </tr>
            } @empty {
              <tr><td colspan="14" class="muted">لا مواد بعد.</td></tr>
            }
          </tbody>
        </table>
      </div>
      @if (d.ingredients.length) {
        <h3 class="sechead">المتابعة الحالية</h3>
        <div class="scroll">
          <table class="mini">
            <thead><tr><th>الصنف</th><th class="n">المطلوب</th><th class="n">محتفظ به</th><th class="n">في الطريق</th></tr></thead>
            <tbody>
              @for (i of d.ingredients; track i.itemId) {
                <tr>
                  <td>{{ i.itemNameAr ?? '—' }}</td>
                  <td class="n" dir="ltr">{{ number(i.plannedTotal) }}</td>
                  <td class="n" dir="ltr">{{ number(i.retained) }}</td>
                  <td class="n" dir="ltr">{{ number(i.pending) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </ams-card>

    @if (c.oneServing.length) {
      <ams-card heading="الحصة الواحدة">
        <table class="mini" data-testid="line-one-serving">
          <thead><tr><th>الصنف</th><th class="n">في الوصفة</th><th class="n">الفعلي</th></tr></thead>
          <tbody>
            @for (m of c.oneServing; track m.itemId) {
              <tr>
                <td>{{ m.itemNameAr ?? '—' }}</td>
                <td class="n" dir="ltr">{{ number(m.plannedPerServing) }}</td>
                <td class="n" dir="ltr">{{ number(m.actualPerServing) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </ams-card>
    }

    <ams-card heading="التوريد">
      <div class="scroll">
        <table class="mini" data-testid="line-supply">
          <thead><tr><th>النوع</th><th>الرقم</th><th>الحالة</th><th class="n">مرسل</th><th class="n">مستلم</th><th class="n">فاقد النقل</th><th class="n">قيمة الفاقد</th></tr></thead>
          <tbody>
            @for (s of c.supply; track $index) {
              <tr>
                <td>{{ supplyKind(s.kind) }}</td>
                <td dir="ltr">{{ s.number }}</td>
                <td>{{ supplyStatus(s.kind, s.status) }}</td>
                <td class="n" dir="ltr">{{ number(s.sent) }}</td>
                <td class="n" dir="ltr">{{ number(s.received) }}</td>
                <td class="n" dir="ltr">{{ number(s.transitLoss) }}</td>
                <td class="n">{{ money(s.transitLossValue) }}</td>
              </tr>
            } @empty {
              <tr><td colspan="7" class="muted">لا توريد بعد.</td></tr>
            }
          </tbody>
        </table>
      </div>
      @if (d.materialRequests.length) {
        <h3 class="sechead">طلبات المواد</h3>
        <div class="scroll">
          <table class="mini" data-testid="line-material-requests">
            <thead><tr><th>الطلب</th><th>الحالة</th><th>التحويل</th><th>أمر الشراء</th><th>مطلوب قبل</th></tr></thead>
            <tbody>
              @for (r of d.materialRequests; track r.id) {
                @let rs = requestStatus(r.status);
                <tr>
                  <td><a routerLink="/kitchen/supply" [queryParams]="{ tab: 'material-requests', open: r.id }" dir="ltr">{{ r.number }}</a></td>
                  <td><ams-pill [variant]="rs.variant">{{ rs.label }}</ams-pill></td>
                  <td dir="ltr">{{ r.transferDocumentNumber ?? '—' }}</td>
                  <td dir="ltr">{{ r.purchaseOrderNumber ?? '—' }}</td>
                  <td><ams-date [value]="r.neededBy" /></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </ams-card>

    @if (d.movements.length) {
      <ams-card heading="حركات المواد">
        <div class="scroll">
          <table class="mini" data-testid="line-movements">
            <thead><tr><th>الوقت</th><th>الصنف</th><th>الحركة</th><th class="n">الكمية</th><th class="n">القيمة</th><th>المستند</th></tr></thead>
            <tbody>
              @for (m of d.movements; track m.id) {
                <tr>
                  <td><ams-date [value]="m.atUtc" time /></td>
                  <td>{{ itemName(m.itemId) }}</td>
                  <td>{{ enumLabel('lineMaterialKind', m.kind) }}</td>
                  <td class="n" dir="ltr">{{ number(m.qty) }}</td>
                  <td class="n">{{ money(m.value) }}</td>
                  <td dir="ltr">{{ m.invDocumentNumber ?? '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </ams-card>
    }
  `,
  styleUrl: '../kitchen-page.scss',
})
export class MaterialsTab {
  protected readonly store = inject(LineStore);
  private readonly reference = inject(ReferenceStore);
  protected readonly number = number;
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;

  /** The extras have a read of their own, which the seeded cook may not make; their use is on the card for everyone. */
  protected readonly seesExtras = computed(() => this.store.has(KitchenPermissions.Extras.View));
  protected readonly extras = computed(() => (this.store.card()?.materials ?? []).filter((m) => m.isExtra));

  private readonly itemNames = computed(() => new Map((this.store.detail()?.ingredients ?? []).map((i) => [i.itemId, i.itemNameAr])));
  constructor() {
    effect(() => {
      const unnamed = (this.store.detail()?.movements ?? []).map((m) => m.itemId).filter((id) => !this.itemNames().get(id));
      if (unnamed.length) this.reference.resolveItems(unnamed);
    });
  }
  protected itemName(id: string): string {
    return this.itemNames().get(id) ?? this.reference.items().get(id)?.nameAr ?? '—';
  }

  protected material(status: string | null) {
    return MATERIAL[status ?? ''] ?? null;
  }
  protected supplyKind(kind: string): string {
    return SUPPLY[kind] ?? 'توريد';
  }
  /** A transfer into the kitchen store is «مُستلم» once Submitted (not the inventory list's «مُرسل للمخزن»); a return is a
   * kitchen document; a purchase order keeps the shared PO words. */
  protected supplyStatus(kind: string, status: string | null): string {
    if (!status) return '—';
    if (kind === 'Transfer') return enumLabel('kitchenTransferStatus', status);
    if (kind === 'Return') return enumLabel('kitchenDocumentStatus', status);
    return docStatusPill(status).label;
  }
  protected requestStatus(status: string) {
    return kitchenPill('kitchenMaterialRequestStatus', status);
  }
}
