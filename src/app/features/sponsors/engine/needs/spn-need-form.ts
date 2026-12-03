import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnCostInput, SpnNeedRequest, SpnNature } from '@data/sponsors/models/spn.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsSegmented } from '@ui/segmented/segmented';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker } from '../spn-lookup-picker';
import { SpnSearches } from '../spn-searches';
import { httpError, options } from '../spn-shared';

/**
 * SPN «احتياج جديد» / «تعديل الاحتياج» (`POST /families/{id}/needs`, `POST /sponsors/{id}/needs` - SPN-R, a need for a
 * sponsor, no person - and `PUT /needs/{id}`): the household (or the sponsor), the person, what
 * is needed and how often, and its proposed cost (cash: an amount; goods: an item, a quantity and a price - typed or from
 * stock), with an optional cash alternative for goods. Edits apply while the need is a draft.
 */
@Component({
  selector: 'app-spn-need-form',
  imports: [AmsDialog, AmsField, AmsSegmented, SpnLookupPicker],
  template: `
    <ams-dialog [(open)]="open" [title]="needId() ? 'تعديل الاحتياج' : 'احتياج جديد'" size="lg" saveLabel="حفظ" [busy]="busy()" (saved)="save()" testId="spn-need-form">
      @if (loading()) {
        <p class="muted">جارٍ التحميل…</p>
      } @else {
        <div class="grid2">
          @if (!needId() && !presetFamilyId() && !presetSupplierId()) {
            <ams-segmented class="full" label="الاحتياج لـ" [options]="recipientOptions" [(value)]="recipientKind" />
          }
          @if (recipientKind() === 'Sponsor') {
            <app-spn-lookup-picker class="full" label="الكفيل" [search]="searches.sponsor" [disabled]="!!needId() || !!presetSupplierId()" [(value)]="supplierId" [(selectedLabel)]="supplierLabel" />
          } @else {
            <app-spn-lookup-picker class="full" label="الأسرة" [search]="searches.family" [disabled]="!!needId()" [(value)]="familyId" [(selectedLabel)]="familyLabel" />
            <ams-field kind="select" label="الفرد (اختياري)" [options]="memberOptions()" [(value)]="beneficiaryId" />
          }
          <ams-field label="عنوان الاحتياج" [(value)]="title" />
          <ams-segmented label="النوع" [options]="kindOptions" [(value)]="kind" />
          <ams-segmented label="الطبيعة" [options]="natureOptions" [(value)]="nature" />
          @if (kind() === 'Repeating') {
            <ams-field kind="select" label="يتكرر كل" [options]="durationOptions()" [(value)]="durationTypeId" />
          }
          <ams-field kind="date" label="تاريخ الاستحقاق" [(value)]="dueDate" />
          @if (kind() === 'Repeating') {
            <ams-field kind="date" label="تاريخ الانتهاء (اختياري)" [minDate]="dueDate()" [(value)]="endDate" />
          }
        </div>

        @if (nature() === 'Goods') {
          <h3 class="sec">الصنف والتكلفة</h3>
          <div class="grid2">
            <app-spn-lookup-picker label="الصنف" [search]="searches.item" [(value)]="itemId" [(selectedLabel)]="itemLabel" />
            <ams-field kind="select" label="المخزن" [options]="warehouseOptions()" [(value)]="warehouseId" />
            <ams-field kind="number" label="الكمية" [(value)]="quantity" />
            <ams-segmented label="مصدر السعر" [options]="priceOptions" [(value)]="priceSource" />
            @if (priceSource() === 'Manual') {
              <ams-field kind="number" label="سعر الوحدة" [(value)]="unitPrice" />
            } @else {
              <p class="muted">{{ rateText() }}</p>
            }
          </div>
          <label class="check"><input type="checkbox" [checked]="withAlternative()" (change)="withAlternative.set($any($event.target).checked)" /> بديل نقدي إن لم يتوفر الصنف</label>
          @if (withAlternative()) {
            <ams-field kind="number" label="مبلغ البديل النقدي" [(value)]="altAmount" />
          }
        } @else {
          <h3 class="sec">التكلفة</h3>
          <div class="grid2">
            <ams-field kind="number" label="المبلغ (جنيه)" [(value)]="amount" />
          </div>
        }
        <ams-field kind="textarea" label="ملاحظات" [(value)]="notes" />
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
      }
    </ams-dialog>
  `,
  styleUrl: '../spn.scss',
})
export class SpnNeedForm {
  private readonly api = inject(SpnApiService);
  private readonly members = inject(FamilyMembersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly searches = inject(SpnSearches);

  readonly open = model(false);
  readonly needId = input<string | null>(null);
  readonly presetFamilyId = input<string | null>(null);
  /** SPN-R: open the form for a need of this sponsor (the sponsor page's «احتياجات له»). */
  readonly presetSupplierId = input<string | null>(null);
  readonly saved = output<string>();

  protected readonly recipientOptions = options('spnRecipientKind', ['Family', 'Sponsor']);
  protected readonly kindOptions = options('spnNeedKind', ['OneTime', 'Repeating']);
  protected readonly natureOptions = options('spnNature', ['Cash', 'Goods']);
  protected readonly priceOptions = options('spnPriceSource', ['Manual', 'Inventory']);

  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly recipientKind = signal<string>('Family');
  protected readonly supplierId = signal<string | null>(null);
  protected readonly supplierLabel = signal<string | null>(null);
  protected readonly familyId = signal<string | null>(null);
  protected readonly familyLabel = signal<string | null>(null);
  protected readonly beneficiaryId = signal<string | null>('');
  protected readonly needLineId = signal<string | null>(null);
  protected readonly title = signal<string | null>('');
  protected readonly kind = signal<string>('OneTime');
  protected readonly nature = signal<string>('Cash');
  protected readonly durationTypeId = signal<string | null>('');
  protected readonly dueDate = signal<string | null>(todayCairo());
  protected readonly endDate = signal<string | null>(null);
  protected readonly itemId = signal<string | null>(null);
  protected readonly itemLabel = signal<string | null>(null);
  protected readonly warehouseId = signal<string | null>('');
  protected readonly priceSource = signal<string>('Manual');
  protected readonly quantity = signal<number | null>(null);
  protected readonly unitPrice = signal<number | null>(null);
  protected readonly amount = signal<number | null>(null);
  protected readonly withAlternative = signal(false);
  protected readonly altAmount = signal<number | null>(null);
  protected readonly notes = signal<string | null>('');

  private readonly memberRows = signal<readonly FieldOption[]>([]);
  protected readonly memberOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'الأسرة كلها' }, ...this.memberRows()]);
  private readonly durations = signal<readonly FieldOption[]>([]);
  protected readonly durationOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'اختر المدة' }, ...this.durations()]);
  private readonly warehouses = signal<readonly FieldOption[]>([]);
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => [{ value: '', label: 'اختر المخزن' }, ...this.warehouses()]);
  protected readonly rate = signal<{ rate: number; available: number } | null>(null);
  protected readonly rateText = computed(() => {
    const r = this.rate();
    if (!this.itemId() || !this.warehouseId()) return 'اختر الصنف والمخزن ليُقرأ سعر المخزون.';
    return r ? `سعر المخزون ${money(r.rate)} للوحدة — المتاح ${r.available}` : 'جارٍ قراءة سعر المخزون…';
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => void this.init());
    });
    effect(() => {
      const id = this.familyId();
      untracked(() => void this.loadMembers(id));
    });
    effect(() => {
      const item = this.itemId();
      const wh = this.warehouseId();
      const inv = this.priceSource() === 'Inventory' && this.nature() === 'Goods';
      untracked(() => {
        this.rate.set(null);
        if (inv && item && wh) {
          firstValueFrom(this.api.inventoryRate(item, wh))
            .then((r) => this.rate.set(r))
            .catch(() => this.rate.set({ rate: 0, available: 0 }));
        }
      });
    });
  }

  private async init(): Promise<void> {
    this.error.set('');
    this.loading.set(true);
    try {
      const [durations, warehouses] = await Promise.all([firstValueFrom(this.api.durationTypes(false)), firstValueFrom(this.api.warehouses())]);
      this.durations.set(durations.map((d) => ({ value: d.id, label: d.nameAr })));
      this.warehouses.set(warehouses.filter((w) => w.isActive).map((w) => ({ value: w.id, label: w.nameAr })));
      const id = this.needId();
      if (id) await this.fill(id);
      else await this.reset();
    } catch (e) {
      const http = httpError(e);
      this.error.set(http ? this.errors.messageFor(http) : 'تعذّر تحميل النموذج.');
    } finally {
      this.loading.set(false);
    }
  }

  private async reset(): Promise<void> {
    const family = this.presetFamilyId();
    const supplier = this.presetSupplierId();
    this.recipientKind.set(supplier ? 'Sponsor' : 'Family');
    this.supplierId.set(supplier);
    this.supplierLabel.set(supplier ? await this.searches.sponsorLabel(supplier) : null);
    this.familyId.set(family);
    this.familyLabel.set(family ? await this.searches.familyLabel(family) : null);
    this.beneficiaryId.set('');
    this.needLineId.set(null);
    this.title.set('');
    this.kind.set('OneTime');
    this.nature.set('Cash');
    this.durationTypeId.set('');
    this.dueDate.set(todayCairo());
    this.endDate.set(null);
    this.itemId.set(null);
    this.itemLabel.set(null);
    this.warehouseId.set('');
    this.priceSource.set('Manual');
    this.quantity.set(null);
    this.unitPrice.set(null);
    this.amount.set(null);
    this.withAlternative.set(false);
    this.altAmount.set(null);
    this.notes.set('');
  }

  private async fill(id: string): Promise<void> {
    const d = await firstValueFrom(this.api.need(id));
    const n = d.need;
    const sponsor = n.recipient.kind === 'Sponsor';
    this.recipientKind.set(sponsor ? 'Sponsor' : 'Family');
    this.supplierId.set(sponsor ? n.recipient.id : null);
    this.supplierLabel.set(sponsor ? n.recipient.nameAr : null);
    this.familyId.set(n.familyId);
    this.familyLabel.set(n.familyId ? `${n.familyNumber} — ${n.familyNameAr}` : null);
    this.beneficiaryId.set(n.beneficiaryId ?? '');
    this.needLineId.set(d.needLineId);
    this.title.set(n.titleAr);
    this.kind.set(n.kind);
    this.nature.set(n.nature);
    this.durationTypeId.set(n.durationTypeId ?? '');
    this.dueDate.set(n.dueDate);
    this.endDate.set(n.endDate);
    this.itemId.set(n.itemId);
    this.itemLabel.set(n.itemId ? await this.searches.itemLabel(n.itemId) : null);
    this.warehouseId.set(n.warehouseId ?? '');
    this.priceSource.set(d.priceSource);
    this.notes.set(d.notes ?? '');
    const live = (kind: string) => d.costs.filter((c) => c.kind === kind && c.status !== 'Rejected').at(-1) ?? null;
    const cost = live('Cost');
    this.quantity.set(cost?.quantity ?? n.quantity ?? null);
    this.unitPrice.set(cost?.unitPrice ?? null);
    this.amount.set(cost?.amount ?? null);
    const alt = live('CashAlternative');
    this.withAlternative.set(!!alt);
    this.altAmount.set(alt?.amount ?? null);
  }

  private async loadMembers(familyId: string | null): Promise<void> {
    this.memberRows.set([]);
    if (!familyId) return;
    try {
      const rows = await firstValueFrom(this.members.list(familyId));
      this.memberRows.set(rows.filter((m) => m.status === 'Active' || m.id === this.beneficiaryId()).map((m) => ({ value: m.id, label: `${m.fullNameAr} (${m.relationAr})` })));
    } catch {
      this.memberRows.set([]);
    }
  }

  protected save(): void {
    const problem = this.check();
    this.error.set(problem);
    if (problem) return;
    const nature = this.nature() as SpnNature;
    const goods = nature === 'Goods';
    const forSponsor = this.recipientKind() === 'Sponsor';
    const cost: SpnCostInput = goods
      ? { quantity: this.quantity(), unitPrice: this.priceSource() === 'Manual' ? this.unitPrice() : null, amount: null }
      : { quantity: null, unitPrice: null, amount: this.amount() };
    const body: SpnNeedRequest = {
      need: {
        beneficiaryId: forSponsor ? null : this.beneficiaryId() || null,
        needLineId: forSponsor ? null : this.needLineId(),
        titleAr: (this.title() ?? '').trim(),
        kind: this.kind() === 'Repeating' ? 'Repeating' : 'OneTime',
        nature,
        durationTypeId: this.kind() === 'Repeating' ? this.durationTypeId() || null : null,
        dueDate: this.dueDate() ?? todayCairo(),
        endDate: this.kind() === 'Repeating' ? this.endDate() || null : null,
        itemId: goods ? this.itemId() : null,
        warehouseId: goods ? this.warehouseId() || null : null,
        priceSource: goods ? (this.priceSource() === 'Inventory' ? 'Inventory' : 'Manual') : 'Manual',
        notes: (this.notes() ?? '').trim() || null,
      },
      cost,
      cashAlternative: goods && this.withAlternative() ? { quantity: null, unitPrice: null, amount: this.altAmount() } : null,
    };
    this.busy.set(true);
    const id = this.needId();
    const create = forSponsor ? this.api.createSponsorNeed(this.supplierId() as string, body) : this.api.createNeed(this.familyId() as string, body);
    const call = id ? firstValueFrom(this.api.updateNeed(id, body)).then(() => id) : firstValueFrom(create).then((r) => r.id);
    call
      .then((savedId) => {
        this.toast.show(id ? 'حُفظ الاحتياج.' : 'أُضيف الاحتياج مسودةً.', 'success');
        this.open.set(false);
        this.saved.emit(savedId);
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        this.error.set(http ? this.errors.messageFor(http) : 'تعذّر الحفظ.');
      })
      .finally(() => this.busy.set(false));
  }

  private check(): string {
    if (this.recipientKind() === 'Sponsor') {
      if (!this.supplierId()) return 'اختر الكفيل.';
    } else if (!this.familyId()) return 'اختر الأسرة.';
    if ((this.title() ?? '').trim().length < 2) return 'اكتب عنوان الاحتياج.';
    if (!this.dueDate()) return 'اختر تاريخ الاستحقاق.';
    if (this.kind() === 'Repeating' && !this.durationTypeId()) return 'اختر مدة التكرار.';
    if (this.nature() === 'Goods') {
      if (!this.itemId()) return 'اختر الصنف.';
      if (!this.warehouseId()) return 'اختر المخزن.';
      if (!this.quantity() || (this.quantity() ?? 0) <= 0) return 'اكتب الكمية.';
      if (this.priceSource() === 'Manual' && (this.unitPrice() === null || (this.unitPrice() ?? -1) < 0)) return 'اكتب سعر الوحدة.';
      if (this.withAlternative() && !((this.altAmount() ?? 0) > 0)) return 'اكتب مبلغ البديل النقدي.';
    } else if (!((this.amount() ?? 0) > 0)) {
      return 'اكتب المبلغ.';
    }
    return '';
  }
}
