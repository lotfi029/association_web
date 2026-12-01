import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnMemberItem } from '@data/sponsors/models/spn.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { isMoney } from '@util/money';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker, type SpnSearch } from '../spn-lookup-picker';
import { httpError, spnLabel } from '../spn-shared';

/**
 * SPN «تسجيل دفعة» (`POST /sponsorships/{id}/payments`): money a member paid into his sponsorship's fund. It waits for a
 * second person's approval; only then it counts. From a sponsorship window the sponsorship (and maybe the member) is fixed.
 */
@Component({
  selector: 'app-spn-payment-form',
  imports: [AmsDialog, AmsField, SpnLookupPicker],
  template: `
    <ams-dialog [(open)]="open" title="تسجيل دفعة" size="md" saveLabel="تسجيل" [busy]="busy()" (saved)="save()" testId="spn-payment-form">
      <div class="grid2">
        @if (!sponsorshipId()) {
          <app-spn-lookup-picker class="full" label="الكفالة" [search]="sponsorshipSearch" [(value)]="pickedSponsorship" [(selectedLabel)]="pickedLabel" />
        }
        <ams-field class="full" kind="select" label="العضو (الكفيل)" [options]="memberOptions()" [disabled]="!memberOptions().length" [(value)]="memberId" />
        <ams-field kind="number" label="المبلغ" [(value)]="amount" />
        <ams-field kind="date" label="تاريخ الدفع" [maxDate]="today" [(value)]="paidOn" />
        <ams-field label="المرجع (اختياري)" placeholder="رقم إيصال أو تحويل" [(value)]="reference" />
        <ams-field class="full" kind="textarea" label="ملاحظات" [(value)]="notes" />
      </div>
      <p class="muted">تُحتسب الدفعة بعد اعتمادها من شخص آخر.</p>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    </ams-dialog>
  `,
  styleUrl: '../spn.scss',
})
export class SpnPaymentForm {
  private readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly sponsorshipId = input<string | null>(null);
  readonly presetMemberId = input<string | null>(null);
  readonly presetSupplierId = input<string | null>(null);
  readonly saved = output<string>();

  protected readonly today = todayCairo();
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly pickedSponsorship = signal<string | null>(null);
  protected readonly pickedLabel = signal<string | null>(null);
  protected readonly memberId = signal<string | null>(null);
  protected readonly amount = signal<number | null>(null);
  protected readonly paidOn = signal<string | null>(this.today);
  protected readonly reference = signal<string | null>('');
  protected readonly notes = signal<string | null>('');
  private readonly members = signal<readonly SpnMemberItem[]>([]);
  private readonly target = computed(() => this.sponsorshipId() ?? this.pickedSponsorship());

  protected readonly memberOptions = computed<readonly FieldOption[]>(() =>
    this.members()
      .filter((m) => m.status === 'Active')
      .map((m) => ({ value: m.id, label: `${m.supplierNameAr ?? '—'} — ${spnLabel('spnShare', m.share)}` })),
  );

  protected readonly sponsorshipSearch: SpnSearch = async (text) => {
    const page = await firstValueFrom(this.api.sponsorships({ search: text || null, supplierId: this.presetSupplierId(), page: 0, pageSize: 20 }));
    return page.items.filter((s) => s.status !== 'Closed').map((s) => ({ id: s.id, label: `${s.number} — ${s.nameAr}` }));
  };

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => this.reset());
    });
    effect(() => {
      const id = this.target();
      if (this.open()) untracked(() => void this.loadMembers(id));
    });
  }

  private reset(): void {
    this.error.set('');
    this.pickedSponsorship.set(null);
    this.pickedLabel.set(null);
    this.amount.set(null);
    this.paidOn.set(this.today);
    this.reference.set('');
    this.notes.set('');
  }

  private async loadMembers(id: string | null): Promise<void> {
    this.members.set([]);
    this.memberId.set(null);
    if (!id) return;
    try {
      const d = await firstValueFrom(this.api.sponsorship(id));
      this.members.set(d.members);
      const active = d.members.filter((m) => m.status === 'Active');
      const preset = this.presetMemberId() ?? active.find((m) => m.supplierId === this.presetSupplierId())?.id ?? null;
      this.memberId.set(preset ?? (active.length === 1 ? active[0].id : null));
    } catch (e) {
      const http = httpError(e);
      this.error.set(http ? this.errors.messageFor(http) : 'تعذّر تحميل أعضاء الكفالة.');
    }
  }

  protected save(): void {
    const sponsorship = this.target();
    const member = this.memberId();
    const amount = this.amount();
    const paidOn = this.paidOn();
    this.error.set(
      !sponsorship ? 'اختر الكفالة.'
      : !member ? 'اختر العضو.'
      : amount === null || amount <= 0 || !isMoney(amount) ? 'اكتب مبلغًا صحيحًا أكبر من صفر.'
      : !paidOn ? 'اختر تاريخ الدفع.'
      : '',
    );
    if (this.error() || !sponsorship || !member || amount === null || !paidOn) return;
    this.busy.set(true);
    firstValueFrom(
      this.api.recordPayment(sponsorship, {
        memberId: member,
        amount,
        paidOn,
        reference: (this.reference() ?? '').trim() || null,
        notes: (this.notes() ?? '').trim() || null,
      }),
    )
      .then((r) => {
        this.toast.show('سُجّلت الدفعة وهي بانتظار الاعتماد.', 'success');
        this.open.set(false);
        this.saved.emit(r.id);
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        this.error.set(http ? this.errors.messageFor(http) : 'تعذّر تسجيل الدفعة.');
      })
      .finally(() => this.busy.set(false));
  }
}
