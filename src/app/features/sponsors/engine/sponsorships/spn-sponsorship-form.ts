import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnSponsorshipRequest } from '@data/sponsors/models/spn.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsSegmented } from '@ui/segmented/segmented';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker } from '../spn-lookup-picker';
import { SpnSearches } from '../spn-searches';
import { httpError, options } from '../spn-shared';

const NEW_FUND = '__new__';

/**
 * SPN «كفالة جديدة» / «تعديل الكفالة» (`POST /sponsorships`, `PUT /sponsorships/{id}`). A direct sponsorship names its one
 * sponsor here (he carries the actual cost of the needs assigned to him); a batch one gets its members in its window. Every
 * sponsorship has a fund: an existing one, or a new one created for it.
 */
@Component({
  selector: 'app-spn-sponsorship-form',
  imports: [AmsDialog, AmsField, AmsSegmented, SpnLookupPicker],
  template: `
    <ams-dialog [(open)]="open" [title]="sponsorshipId() ? 'تعديل الكفالة' : 'كفالة جديدة'" size="md" saveLabel="حفظ" [busy]="busy()" (saved)="save()" testId="spn-sponsorship-form">
      @if (!sponsorshipId()) {
        <ams-segmented label="نوع الكفالة" [options]="typeOptions" [(value)]="type" />
        <p class="muted">{{ type() === 'Direct' ? 'كفيل واحد يتحمل التكلفة الفعلية لمن يكفلهم.' : 'عدة أعضاء: مبلغ ثابت في رصيد الكفالة، أو مسؤول عن مستفيدين بعينهم.' }}</p>
      }
      <div class="grid2">
        <ams-field class="full" label="اسم الكفالة" [(value)]="name" />
        <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [(value)]="fundId" />
        <ams-field kind="number" label="عدد الأسر المستهدف (اختياري)" [(value)]="target" />
        <ams-field kind="date" label="تاريخ البداية" [(value)]="startDate" />
        <ams-field kind="date" label="تاريخ النهاية (اختياري)" [minDate]="startDate()" [(value)]="endDate" />
      </div>
      @if (!sponsorshipId() && type() === 'Direct') {
        <h3 class="sec">الكفيل</h3>
        <div class="grid2">
          <app-spn-lookup-picker class="full" label="الكفيل" [search]="searches.sponsor" [(value)]="supplierId" [(selectedLabel)]="supplierLabel" />
          <ams-segmented label="يدفع" [options]="paysInOptions" [(value)]="paysIn" />
        </div>
      }
      <ams-field kind="textarea" label="ملاحظات" [(value)]="notes" />
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    </ams-dialog>
  `,
  styleUrl: '../spn.scss',
})
export class SpnSponsorshipForm {
  private readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly searches = inject(SpnSearches);

  readonly open = model(false);
  readonly sponsorshipId = input<string | null>(null);
  readonly presetSupplierId = input<string | null>(null);
  readonly saved = output<string>();

  protected readonly typeOptions = options('spnSponsorshipType', ['Direct', 'Batch']);
  protected readonly paysInOptions = options('spnPaysIn', ['Cash', 'Goods']);
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly type = signal<string>('Direct');
  protected readonly name = signal<string | null>('');
  protected readonly fundId = signal<string | null>(NEW_FUND);
  protected readonly target = signal<number | null>(null);
  protected readonly startDate = signal<string | null>(todayCairo());
  protected readonly endDate = signal<string | null>(null);
  protected readonly notes = signal<string | null>('');
  protected readonly supplierId = signal<string | null>(null);
  protected readonly supplierLabel = signal<string | null>(null);
  protected readonly paysIn = signal<string>('Cash');

  private readonly funds = signal<readonly FieldOption[]>([]);
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    ...(this.sponsorshipId() ? [] : [{ value: NEW_FUND, label: 'صندوق جديد باسم الكفالة' }]),
    ...this.funds(),
  ]);

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => void this.init());
    });
  }

  private async init(): Promise<void> {
    this.error.set('');
    try {
      const funds = await firstValueFrom(this.api.funds(true));
      this.funds.set(funds.map((f) => ({ value: f.id, label: f.nameAr })));
      const id = this.sponsorshipId();
      if (id) {
        const d = await firstValueFrom(this.api.sponsorship(id));
        const s = d.sponsorship;
        if (!funds.some((f) => f.id === s.fundId)) this.funds.update((rows) => [...rows, { value: s.fundId, label: s.fundNameAr ?? '—' }]);
        this.type.set(s.type);
        this.name.set(s.nameAr);
        this.fundId.set(s.fundId);
        this.target.set(s.targetFamilies);
        this.startDate.set(s.startDate);
        this.endDate.set(s.endDate);
        this.notes.set(d.notes ?? '');
      } else {
        this.type.set('Direct');
        this.name.set('');
        this.fundId.set(NEW_FUND);
        this.target.set(null);
        this.startDate.set(todayCairo());
        this.endDate.set(null);
        this.notes.set('');
        const supplier = this.presetSupplierId();
        this.supplierId.set(supplier);
        this.supplierLabel.set(supplier ? await this.searches.sponsorLabel(supplier) : null);
        this.paysIn.set('Cash');
      }
    } catch (e) {
      const http = httpError(e);
      this.error.set(http ? this.errors.messageFor(http) : 'تعذّر تحميل النموذج.');
    }
  }

  protected save(): void {
    const name = (this.name() ?? '').trim();
    const start = this.startDate();
    const direct = this.type() === 'Direct';
    const id = this.sponsorshipId();
    this.error.set(
      name.length < 2 ? 'اكتب اسم الكفالة.'
      : !start ? 'اختر تاريخ البداية.'
      : !this.fundId() ? 'اختر الصندوق.'
      : !id && direct && !this.supplierId() ? 'اختر الكفيل.'
      : '',
    );
    if (this.error() || !start) return;
    const fund = this.fundId() === NEW_FUND ? null : this.fundId();
    const notes = (this.notes() ?? '').trim() || null;
    const target = this.target() || null;
    this.busy.set(true);
    const call = id
      ? firstValueFrom(this.api.updateSponsorship(id, { nameAr: name, fundId: fund as string, targetFamilies: target, startDate: start, endDate: this.endDate() || null, notes })).then(() => id)
      : firstValueFrom(this.api.createSponsorship(this.request(name, fund, target, start, notes, direct))).then((r) => r.id);
    call
      .then((savedId) => {
        this.toast.show(id ? 'حُفظت الكفالة.' : 'أُنشئت الكفالة مسودةً.', 'success');
        this.open.set(false);
        this.saved.emit(savedId);
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        this.error.set(http ? this.errors.messageFor(http) : 'تعذّر الحفظ.');
      })
      .finally(() => this.busy.set(false));
  }

  private request(name: string, fund: string | null, target: number | null, start: string, notes: string | null, direct: boolean): SpnSponsorshipRequest {
    return {
      type: direct ? 'Direct' : 'Batch',
      sponsorship: { nameAr: name, fundId: fund, createFund: fund === null, targetFamilies: target, startDate: start, endDate: this.endDate() || null, notes },
      sponsor: direct
        ? { supplierId: this.supplierId() as string, share: 'Full', paysIn: this.paysIn() === 'Goods' ? 'Goods' : 'Cash', durationTypeId: null, amount: null, startDate: start, endDate: null, notes: null }
        : null,
    };
  }
}
