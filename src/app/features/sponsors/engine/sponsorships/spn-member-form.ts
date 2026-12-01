import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnMemberItem } from '@data/sponsors/models/spn.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsSegmented } from '@ui/segmented/segmented';
import { isMoney } from '@util/money';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker } from '../spn-lookup-picker';
import { SpnSearches } from '../spn-searches';
import { httpError, options } from '../spn-shared';

/**
 * SPN: «إضافة عضو» (`POST /sponsorships/{id}/members`) and «تعديل العضو» (`PUT /sponsorship-members/{id}`). A batch member is
 * Fixed (an amount into the sponsorship's pool every duration) or Responsible (the actual cost of the needs assigned to him).
 * An edit changes only how he pays, his end date and notes; the amount changes through «تغيير المبلغ».
 */
@Component({
  selector: 'app-spn-member-form',
  imports: [AmsDialog, AmsField, AmsSegmented, SpnLookupPicker],
  template: `
    <ams-dialog [(open)]="open" [title]="member() ? 'تعديل العضو' : 'إضافة عضو'" size="md" saveLabel="حفظ" [busy]="busy()" (saved)="save()" testId="spn-member-form">
      <div class="grid2">
        @if (!member()) {
          <app-spn-lookup-picker class="full" label="الكفيل" [search]="searches.sponsor" [(value)]="supplierId" [(selectedLabel)]="supplierLabel" />
          <ams-segmented class="full" label="المشاركة" [options]="shareOptions" [(value)]="share" />
          @if (share() === 'Fixed') {
            <ams-field kind="number" label="المبلغ" [(value)]="amount" />
            <ams-field kind="select" label="كل" [options]="durationOptions()" [(value)]="durationTypeId" />
          }
          <ams-field kind="date" label="تاريخ البداية" [minDate]="today" [(value)]="startDate" />
        } @else {
          <p class="full muted">{{ member()!.supplierNameAr }}</p>
        }
        <ams-segmented label="يدفع" [options]="paysInOptions" [(value)]="paysIn" />
        <ams-field kind="date" label="تاريخ النهاية (اختياري)" [minDate]="startDate() ?? today" [(value)]="endDate" />
        <ams-field class="full" kind="textarea" label="ملاحظات" [(value)]="notes" />
      </div>
      @if (!member()) {
        <p class="muted">{{ share() === 'Fixed' ? 'يدفع مبلغًا ثابتًا في رصيد الكفالة، يُصرف منه على الاحتياجات غير المسندة لمسؤول.' : 'يتحمل التكلفة الفعلية للاحتياجات التي تُسند إليه.' }}</p>
      }
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    </ams-dialog>
  `,
  styleUrl: '../spn.scss',
})
export class SpnMemberForm {
  private readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly searches = inject(SpnSearches);

  readonly open = model(false);
  readonly sponsorshipId = input.required<string>();
  /** The member to edit, or null to add one. */
  readonly member = input<SpnMemberItem | null>(null);
  readonly saved = output<void>();

  protected readonly today = todayCairo();
  protected readonly shareOptions = options('spnShare', ['Fixed', 'Responsible']);
  protected readonly paysInOptions = options('spnPaysIn', ['Cash', 'Goods']);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly supplierId = signal<string | null>(null);
  protected readonly supplierLabel = signal<string | null>(null);
  protected readonly share = signal<string>('Fixed');
  protected readonly paysIn = signal<string>('Cash');
  protected readonly amount = signal<number | null>(null);
  protected readonly durationTypeId = signal<string | null>(null);
  protected readonly startDate = signal<string | null>(this.today);
  protected readonly endDate = signal<string | null>(null);
  protected readonly notes = signal<string | null>('');
  private readonly durations = signal<readonly FieldOption[]>([]);
  protected readonly durationOptions = computed(() => this.durations());

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => void this.init());
    });
  }

  private async init(): Promise<void> {
    this.error.set('');
    const m = this.member();
    this.supplierId.set(null);
    this.supplierLabel.set(null);
    this.share.set('Fixed');
    this.paysIn.set(m?.paysIn ?? 'Cash');
    this.amount.set(null);
    this.startDate.set(m?.startDate ?? this.today);
    this.endDate.set(m?.endDate ?? null);
    this.notes.set(m?.notes ?? '');
    if (m) return;
    try {
      const rows = await firstValueFrom(this.api.durationTypes());
      this.durations.set(rows.filter((d) => d.isActive).map((d) => ({ value: d.id, label: d.nameAr })));
      this.durationTypeId.set(rows.find((d) => d.isActive && d.unit === 'Month' && d.every === 1)?.id ?? rows.find((d) => d.isActive)?.id ?? null);
    } catch (e) {
      const http = httpError(e);
      this.error.set(http ? this.errors.messageFor(http) : 'تعذّر تحميل المدد.');
    }
  }

  protected save(): void {
    const m = this.member();
    const paysIn = this.paysIn() === 'Goods' ? 'Goods' : 'Cash';
    const notes = (this.notes() ?? '').trim() || null;
    if (m) {
      this.run(this.api.updateMember(m.id, { paysIn, endDate: this.endDate() || null, notes }), 'حُفظ العضو.');
      return;
    }
    const fixed = this.share() === 'Fixed';
    const amount = this.amount();
    const start = this.startDate();
    this.error.set(
      !this.supplierId() ? 'اختر الكفيل.'
      : !start ? 'اختر تاريخ البداية.'
      : fixed && (amount === null || amount <= 0 || amount > 10_000_000 || !isMoney(amount)) ? 'اكتب مبلغًا صحيحًا أكبر من صفر.'
      : fixed && !this.durationTypeId() ? 'اختر المدة.'
      : '',
    );
    if (this.error() || !start) return;
    this.run(
      this.api.addMember(this.sponsorshipId(), {
        supplierId: this.supplierId() as string,
        share: fixed ? 'Fixed' : 'Responsible',
        paysIn,
        durationTypeId: fixed ? this.durationTypeId() : null,
        amount: fixed ? amount : null,
        startDate: start,
        endDate: this.endDate() || null,
        notes,
      }),
      'أُضيف العضو.',
    );
  }

  private run(call: Observable<unknown>, done: string): void {
    this.busy.set(true);
    firstValueFrom(call)
      .then(() => {
        this.toast.show(done, 'success');
        this.open.set(false);
        this.saved.emit();
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        this.error.set(http ? this.errors.messageFor(http) : 'تعذّر الحفظ.');
      })
      .finally(() => this.busy.set(false));
  }
}
