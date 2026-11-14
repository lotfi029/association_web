import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@util/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type { BeneficiarySummary } from '@data/reference/models/master-data.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { CONDITION_OPTIONS } from './lending-shared';

/**
 * LR-FIX-1 «قرض قائم» (M1): devices already with a household when the system started. The API creates the units directly on
 * loan - no stock movement - and hands the lending over at the given date. Manager only (Lending.Manage + Retirement.Approve);
 * the gate lives with the caller's button.
 */
@Component({
  selector: 'app-opening-loan-dialog',
  imports: [AmsDialog, AmsField, AmsSupplierLookupPicker],
  template: `
    <ams-dialog
      [(open)]="open"
      title="قرض قائم"
      subtitle="جهاز كان مع المستفيد قبل بدء النظام — لا يتحرك الرصيد"
      [busy]="busy()"
      [dirty]="!!family()"
      saveLabel="حفظ وتسليم"
      size="lg"
      testId="lnd-opening"
      (saved)="save()"
    >
      <div class="formgrid">
        @if (family(); as f) {
          <p class="full">
            المستفيد: <b>{{ f.nameAr }}</b> · <span class="ltr">{{ f.familyNumber }}</span>
            <button type="button" class="linklike" (click)="changeFamily()">تغيير</button>
          </p>
          <ams-field
            label="الفرد المستفيد (اختياري)"
            kind="select"
            emptyLabel="المستفيد كله"
            [optional]="true"
            [options]="memberOptions()"
            [value]="memberId()"
            (valueChange)="memberId.set($any($event) ?? '')"
          />
        } @else {
          <ams-field
            class="full"
            label="ابحث عن المستفيد"
            placeholder="الاسم أو رقم المستفيد"
            [value]="search()"
            (valueChange)="search.set($any($event) ?? '')"
          />
          <div class="pickable full" role="list" data-testid="lnd-opening-families">
            @for (r of results(); track r.id) {
              <label role="listitem">
                <input type="radio" name="lnd-opening-family" (change)="pick(r)" />
                <span
                  >{{ r.nameAr }} · <span class="ltr">{{ r.familyNumber }}</span> ·
                  {{ r.statusAr }}</span
                >
              </label>
            }
          </div>
        }
        <ams-field
          label="المخزن (يعود إليه عند الإرجاع)"
          kind="select"
          [options]="warehouseOptions()"
          [value]="warehouseId()"
          (valueChange)="warehouseId.set($any($event) ?? '')"
        />
        <ams-field
          label="الصنف"
          kind="select"
          emptyLabel="اختر"
          [options]="productOptions()"
          [value]="productId()"
          (valueChange)="productId.set($any($event) ?? '')"
        />
        @if (canPickDonor()) {
          <ams-supplier-lookup-picker
            label="المتبرع (اختياري)"
            hint="الجهة التي تبرعت بالجهاز إن كانت معروفة"
            placeholder="ابحث عن متبرع…"
            [search]="searchSuppliers"
            [selectedLabel]="donorLabel()"
            [value]="supplierId()"
            (valueChange)="supplierId.set($event)"
          />
        }
        <ams-field
          label="عدد الأجهزة"
          kind="number"
          [value]="count()"
          (valueChange)="count.set($any($event) ?? '')"
        />
        <ams-field
          label="الحالة الفنية"
          kind="select"
          [options]="conditionOptions"
          [value]="condition()"
          (valueChange)="condition.set($any($event) ?? 'Good')"
        />
        <ams-field
          class="full"
          label="الأرقام التسلسلية (اختياري، رقم لكل جهاز)"
          kind="textarea"
          [value]="serials()"
          (valueChange)="serials.set($any($event) ?? '')"
        />
        <ams-field
          class="full"
          label="الغرض"
          [value]="purpose()"
          (valueChange)="purpose.set($any($event) ?? '')"
        />
        <ams-field
          label="تاريخ الإعارة"
          kind="date"
          [maxDate]="today"
          [value]="lentOn()"
          (valueChange)="lentOn.set($any($event) ?? '')"
        />
        <ams-field
          label="نوع المدة"
          kind="select"
          [options]="periodOptions"
          [value]="periodType()"
          (valueChange)="periodType.set($any($event) ?? 'Fixed')"
        />
        @if (periodType() === 'Fixed') {
          <ams-field
            label="تاريخ الإرجاع المتوقع"
            kind="date"
            [value]="expected()"
            (valueChange)="expected.set($any($event) ?? '')"
          />
        }
        <ams-field
          label="اسم المستلم"
          [value]="receiverName()"
          (valueChange)="receiverName.set($any($event) ?? '')"
        />
        <ams-field
          label="هاتف المستلم (اختياري)"
          [value]="receiverPhone()"
          (valueChange)="receiverPhone.set($any($event) ?? '')"
        />
      </div>
      @if (error(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-dialog>
  `,
  styleUrl: './lending.scss',
})
export class OpeningLoanDialog {
  private readonly api = inject(LendingApiService);
  private readonly families = inject(BeneficiariesApiService);
  private readonly members = inject(FamilyMembersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly ref = inject(ReferenceStore);
  private readonly scope = inject(ScopeStore);

  readonly open = model(false);
  readonly created = output<string>();

  protected readonly today = todayCairo();
  protected readonly conditionOptions = CONDITION_OPTIONS;
  protected readonly periodOptions: readonly FieldOption[] = [
    { value: 'Fixed', label: 'محددة بتاريخ' },
    { value: 'Open', label: 'مفتوحة حتى الإرجاع' },
  ];
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly search = signal('');
  protected readonly results = signal<readonly BeneficiarySummary[]>([]);
  protected readonly family = signal<BeneficiarySummary | null>(null);
  protected readonly memberList = signal<readonly FamilyMemberDto[]>([]);
  protected readonly memberId = signal('');
  protected readonly supplierId = signal<string | null>(null);
  protected readonly searchSuppliers = this.ref.searchSuppliers;
  protected readonly canPickDonor = this.ref.canLookupSuppliers;
  protected readonly donorLabel = computed(() => {
    const id = this.supplierId();
    return id ? (this.ref.suppliers().get(id)?.nameAr ?? null) : null;
  });
  protected readonly warehouseId = signal('');
  protected readonly productId = signal('');
  protected readonly count = signal('1');
  protected readonly condition = signal('Good');
  protected readonly serials = signal('');
  protected readonly purpose = signal('');
  protected readonly lentOn = signal(todayCairo());
  protected readonly periodType = signal('Open');
  protected readonly expected = signal('');
  protected readonly receiverName = signal('');
  protected readonly receiverPhone = signal('');

  protected readonly memberOptions = computed<readonly FieldOption[]>(() =>
    this.memberList()
      .filter((m) => m.status === 'Active')
      .map((m) => ({ value: m.id, label: `${m.fullNameAr} — ${m.relationAr}` })),
  );
  protected readonly productOptions = computed<readonly FieldOption[]>(() =>
    [...this.ref.items().values()]
      .filter((p) => p.isActive && p.isLendable === true)
      .map((p) => ({ value: p.id, label: p.nameAr })),
  );
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scope
      .warehouseScope()
      .warehouses.filter(
        (w) => w.isActive && !w.isKitchenStore && this.scope.canOperateWarehouse(w.id),
      )
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  private seq = 0;
  private pickSeq = 0;

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => this.reset());
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
      const text = this.search().trim();
      clearTimeout(timer);
      if (!this.open() || text.length < 2) {
        untracked(() => this.results.set([]));
        return;
      }
      timer = setTimeout(() => void this.find(text), 300);
    });
  }

  private reset(): void {
    this.error.set(null);
    this.search.set('');
    this.results.set([]);
    this.family.set(null);
    this.memberList.set([]);
    this.memberId.set('');
    this.supplierId.set(null);
    this.productId.set('');
    this.count.set('1');
    this.condition.set('Good');
    this.serials.set('');
    this.purpose.set('');
    this.lentOn.set(todayCairo());
    this.periodType.set('Open');
    this.expected.set('');
    this.receiverName.set('');
    this.receiverPhone.set('');
    const selected = this.scope.selectedWarehouseId();
    this.warehouseId.set(
      selected && this.warehouseOptions().some((o) => o.value === selected)
        ? selected
        : (this.warehouseOptions()[0]?.value ?? ''),
    );
  }

  private async find(text: string): Promise<void> {
    const seq = ++this.seq;
    try {
      const page = await firstValueFrom(
        this.families.pageWith({ searchText: text, page: 0, pageSize: 10 }),
      );
      if (seq === this.seq) this.results.set(page.items);
    } catch {
      if (seq === this.seq) this.results.set([]);
    }
  }

  protected async pick(f: BeneficiarySummary): Promise<void> {
    const seq = ++this.pickSeq;
    this.family.set(f);
    this.results.set([]);
    this.memberList.set([]);
    this.memberId.set('');
    if (!this.receiverName()) this.receiverName.set(f.head?.fullNameAr ?? f.nameAr);
    if (!this.receiverPhone() && f.phone) this.receiverPhone.set(f.phone);
    const list = await firstValueFrom(this.members.list(f.id)).catch(
      () => [] as readonly FamilyMemberDto[],
    );
    // LR-FIX-2: a slower answer for a household picked earlier never overwrites the current one.
    if (seq === this.pickSeq && this.family()?.id === f.id) this.memberList.set(list);
  }

  /** «تغيير»: the person and the member list belong to the household being replaced. */
  protected changeFamily(): void {
    ++this.pickSeq;
    this.family.set(null);
    this.memberList.set([]);
    this.memberId.set('');
    this.search.set('');
    this.results.set([]);
  }

  private problem(): string | null {
    const n = Number(this.count());
    const serials = this.serialList();
    if (!this.family()) return 'اختر المستفيد.';
    if (!this.warehouseId()) return 'اختر المخزن.';
    if (!this.productId()) return 'اختر الصنف.';
    if (!Number.isInteger(n) || n < 1 || n > 50) return 'عدد الأجهزة من 1 إلى 50.';
    if (serials.length > 0 && serials.length !== n)
      return 'عدد الأرقام التسلسلية يجب أن يساوي عدد الأجهزة.';
    if (this.purpose().trim().length < 2) return 'اكتب الغرض.';
    if (!this.lentOn() || this.lentOn() > this.today) return 'تاريخ الإعارة اليوم أو قبله.';
    if (this.periodType() === 'Fixed' && (!this.expected() || this.expected() < this.lentOn()))
      return 'تاريخ الإرجاع المتوقع لا يسبق تاريخ الإعارة.';
    if (!this.receiverName().trim()) return 'اكتب اسم المستلم.';
    return null;
  }

  private serialList(): string[] {
    return this.serials()
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  protected async save(): Promise<void> {
    const problem = this.problem();
    if (problem) {
      this.error.set(problem);
      return;
    }

    this.busy.set(true);
    this.error.set(null);
    try {
      const serials = this.serialList();
      const res = await firstValueFrom(
        this.api.createOpeningLending({
          familyId: this.family()!.id,
          beneficiaryId: this.memberId() || null,
          needLineId: null,
          warehouseId: this.warehouseId(),
          productId: this.productId(),
          supplierId: this.supplierId(),
          count: Number(this.count()),
          serialNumbers: serials.length ? serials : null,
          condition: this.condition(),
          unitValue: null,
          purpose: this.purpose().trim(),
          periodType: this.periodType(),
          lentOn: this.lentOn(),
          expectedReturnDate: this.periodType() === 'Fixed' ? this.expected() : null,
          receiverName: this.receiverName().trim(),
          receiverNationalId: null,
          receiverPhone: this.receiverPhone().trim() || null,
          notes: null,
        }),
      );
      this.toast.show(`سُجّل القرض القائم ${res.number}`, 'success');
      for (const w of res.warnings ?? []) this.toast.show(w, 'info');
      this.open.set(false);
      this.created.emit(res.id);
    } catch (e) {
      this.error.set(this.errors.messageFor(e as HttpErrorResponse));
    } finally {
      this.busy.set(false);
    }
  }
}
