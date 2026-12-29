import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { fieldRefusals } from '@core/errors/field-refusals';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ItemDetail, ItemSummary } from '@data/inventory/models/item.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsChoiceCards, type ChoiceCard } from '@ui/choice-cards/choice-cards';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { ToastBus } from '@util/toast-bus';
import { ITEM_REFUSALS, type ItemField, itemFormProblems } from '../item-rules';
import { UomCreateDialog } from '../uoms/uom-create-dialog';
import { ItemAttributePicker } from './item-attribute-picker';

type NewItemKind = 'plain' | 'variants' | 'lend';

const KINDS: readonly ChoiceCard[] = [
  { value: 'plain', label: 'صنف', description: 'يدخل المخزن ويُصرف منه.' },
  { value: 'variants', label: 'صنف له متغيرات', description: 'مثل المقاسات: لكل متغير رصيده.' },
  { value: 'lend', label: 'صنف عهدة', description: 'يُعار ويعود، ولكل جهاز رقم وسجل.' },
];

interface Form {
  readonly kind: NewItemKind;
  readonly nameAr: string;
  readonly itemGroupId: string;
  readonly stockUomId: string;
  readonly loanDays: number | null;
  readonly attributeIds: readonly string[];
  readonly code: string;
  readonly description: string;
}
const EMPTY: Form = { kind: 'plain', nameAr: '', itemGroupId: '', stockUomId: '', loanDays: 30, attributeIds: [], code: '', description: '' };
/** The attributes have a window of their own, so an item that is edited is a plain one or a lending one here. A variant takes its days from its item. */
const formOf = (it: ItemSummary): Form => ({
  ...EMPTY,
  kind: it.isLendable && it.kind !== 'Variant' ? 'lend' : 'plain',
  nameAr: it.nameAr,
  itemGroupId: it.itemGroupId,
  stockUomId: it.stockUomId,
  loanDays: it.defaultLoanDays,
  description: it.description ?? '',
});

/**
 * The one form of an item (association_docs#236). «صنف جديد» asks which of the three kinds it is, and then only what that kind needs; an
 * empty code is made by the API. With `item` it is «تعديل البيانات»: the kind and the code are settled, the stock unit is too once
 * stock moved, and a variant takes its group and unit from its item. What is wrong stands beside its field, in the server's words.
 */
@Component({
  selector: 'app-item-form',
  imports: [AmsButton, AmsChoiceCards, AmsField, AmsQuickCreate, ItemAttributePicker, UomCreateDialog],
  template: `
    <ams-quick-create
      [title]="item() ? 'تعديل البيانات' : 'صنف جديد'"
      [subtitle]="item()?.item?.nameAr ?? null"
      formKey="item"
      [testId]="item() ? 'item-edit-dialog' : 'item-create-dialog'"
      [startDetailed]="!!item()"
      [(open)]="open"
      [(detailed)]="detailed"
      [busy]="saving()"
      [dirty]="dirty()"
      (saved)="save()"
    >
      @if (!item()) {
        <ams-choice-cards label="نوع الصنف" [options]="kinds" [value]="form().kind" (valueChange)="pickKind($event)" />
      }
      <div class="formgrid">
        <ams-field class="span-all" label="اسم الصنف" data-testid="item-name" [error]="wrong().nameAr ?? null" [value]="form().nameAr" (valueChange)="patch({ nameAr: $event ?? '' })" />
        @if (ofVariant()) {
          <p class="says span-all">القسم ووحدة المخزون ومدة الإعارة من الصنف الأصلي، وتتغير هناك.</p>
        } @else {
          <ams-field label="القسم" kind="select" data-testid="item-group" [error]="wrong().itemGroupId ?? null" [options]="groups()" [value]="form().itemGroupId" (valueChange)="patch({ itemGroupId: $event ?? '' })" />
          <div class="unit">
            <ams-field label="وحدة المخزون" kind="select" data-testid="item-uom" [hint]="unitHint()" [disabled]="unitLocked()" [error]="wrong().stockUomId ?? null" [options]="units()" [value]="form().stockUomId" (valueChange)="patch({ stockUomId: $event ?? '' })" />
            @if (canCreateUnit() && !unitLocked()) {
              <ams-button variant="ghost" data-testid="item-new-uom" (click)="unitOpen.set(true)">+ وحدة جديدة</ams-button>
            }
          </div>
        }
        @if (form().kind === 'lend') {
          <ams-field label="مدة الإعارة المعتادة (يوم)" kind="number" data-testid="item-loan-days" [step]="1" [minValue]="1" [error]="wrong().loanDays ?? null" [value]="form().loanDays" (valueChange)="patch({ loanDays: $event })" />
        }
      </div>
      @if (form().kind === 'variants') {
        <app-item-attribute-picker [error]="wrong().attributeIds ?? null" [value]="form().attributeIds" (valueChange)="patch({ attributeIds: $event })" />
      }
      @if (refusal(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
      <div qcDetails class="formgrid">
        @if (!item()) {
          <ams-field label="الكود (اختياري)" hint="يُولَّد تلقائيًا إن تُرك فارغًا" [error]="wrong().code ?? null" [value]="form().code" (valueChange)="patch({ code: $event ?? '' })" />
        }
        <ams-field class="span-all" label="الوصف (اختياري)" [error]="wrong().description ?? null" [value]="form().description" (valueChange)="patch({ description: $event ?? '' })" />
      </div>
    </ams-quick-create>
    <app-uom-create-dialog [(open)]="unitOpen" (created)="patch({ stockUomId: $event })" />
  `,
  styleUrl: './item-edit.scss',
})
export class ItemForm {
  private readonly api = inject(ItemsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly open = model(false);
  /** The item to edit; null = a new one. */
  readonly item = input<ItemDetail | null>(null);
  /** The new item, and whether its variants are to be made next. */
  readonly created = output<{ readonly id: string; readonly hasVariants: boolean }>();
  /** An edit was tried: the item is read again. */
  readonly changed = output<void>();

  protected readonly kinds = KINDS;
  protected readonly form = signal<Form>(EMPTY);
  private readonly initial = signal<Form>(EMPTY);
  protected readonly dirty = computed(() => JSON.stringify(this.form()) !== JSON.stringify(this.initial()));
  protected readonly detailed = signal(false);
  protected readonly saving = signal(false);
  /** What is wrong, beside the field it is about; `refusal` is what no field is to blame for. */
  protected readonly wrong = signal<Partial<Record<ItemField, string>>>({});
  protected readonly refusal = signal<string | null>(null);
  protected readonly unitOpen = signal(false);
  protected readonly canCreateUnit = computed(() => this.permissions.has(InventoryPermissions.Units.Create));
  protected readonly ofVariant = computed(() => this.item()?.item.kind === 'Variant');
  protected readonly unitLocked = computed(() => !!this.item()?.uomLocked);
  protected readonly unitHint = computed(() =>
    !this.item() ? 'تُثبَّت بعد أول حركة مخزون' : this.unitLocked() ? 'لا تتغير بعد وجود حركة مخزون على الصنف.' : 'لا تتغير وفي الصنف مستند مسودة أو في الطريق، أو أمر شراء مفتوح.',
  );
  protected readonly groups = computed(() => this.withCurrent(this.reference.categoryOptions(), this.initial().itemGroupId, (id) => this.reference.categoryPath(id)));
  /** A lending item is counted in whole units. */
  protected readonly units = computed(() => {
    const offered = [...this.reference.activeUnits().values()].filter((u) => this.form().kind !== 'lend' || !u.allowsFractions);
    return this.withCurrent(offered.map((u) => ({ value: u.id, label: u.nameAr })), this.initial().stockUomId, (id) => this.reference.units().get(id)?.nameAr ?? '—');
  });
  /** A group or a unit that is not offered (any more) stays only on the item that has it. */
  private withCurrent(options: readonly FieldOption[], id: string, name: (id: string) => string): readonly FieldOption[] {
    return !id || options.some((o) => o.value === id) ? options : [{ value: id, label: name(id) }, ...options];
  }

  constructor() {
    // Every opening starts afresh, with what the item has now.
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const it = this.item()?.item;
        this.initial.set(it ? formOf(it) : EMPTY);
        this.form.set(this.initial());
        this.wrong.set({});
        this.refusal.set(null);
      });
    });
  }

  protected patch(change: Partial<Form>): void {
    this.form.update((f) => ({ ...f, ...change }));
    // What was wrong with a field is over once it is changed.
    this.wrong.update((all) => Object.fromEntries(Object.entries(all).filter(([field]) => !(field in change))));
  }

  protected pickKind(value: string): void {
    this.patch({ kind: value as NewItemKind });
    if (!this.units().some((u) => u.value === this.form().stockUomId)) this.patch({ stockUomId: '' });
  }

  /** The first field that is wrong may be out of sight: it takes the focus, which brings it into view. */
  private goToWrong(): void {
    const first = (): HTMLElement | null => this.host.querySelector<HTMLElement>(':is([aria-invalid="true"], fieldset:has([role="alert"]) input:not([disabled]))');
    afterNextRender(() => first()?.focus(), { injector: this.injector });
  }

  protected async save(): Promise<void> {
    const f = this.form();
    const [lends, hasVariants] = [f.kind === 'lend', f.kind === 'variants'];
    this.refusal.set(null);
    this.wrong.set(
      itemFormProblems({
        ...f,
        lending: lends ? { loanDays: f.loanDays, unitTakesFractions: f.stockUomId !== this.initial().stockUomId && !!this.reference.activeUnits().get(f.stockUomId)?.allowsFractions } : null,
        attributeIds: hasVariants ? f.attributeIds : null,
      }),
    );
    if (Object.keys(this.wrong()).length) return this.goToWrong();
    const it = this.item()?.item;
    const data = { nameAr: f.nameAr.trim(), itemGroupId: f.itemGroupId, stockUomId: f.stockUomId, description: f.description.trim() || null };
    this.saving.set(true);
    try {
      if (it) {
        // Two calls, each only for what changed; the first is not sent again when the second is refused.
        const was = this.initial();
        if (JSON.stringify({ ...f, loanDays: was.loanDays }) !== JSON.stringify(was)) {
          await firstValueFrom(this.api.update(it.id, data));
          this.initial.set({ ...f, loanDays: was.loanDays });
        }
        if (lends && f.loanDays !== was.loanDays) await firstValueFrom(this.api.setLoanDays(it.id, f.loanDays!));
        this.toast.show('حُفظت بيانات الصنف.', 'success');
        this.open.set(false);
      } else {
        const { id } = await firstValueFrom(
          this.api.create({ code: f.code.trim() || null, ...data, attributeIds: hasVariants ? f.attributeIds : null, isLendable: lends, defaultLoanDays: lends ? f.loanDays : null }),
        );
        this.reference.invalidateItems();
        this.toast.show('تم إنشاء الصنف.', 'success');
        this.open.set(false);
        this.created.emit({ id, hasVariants });
      }
    } catch (e: unknown) {
      const { wrong, refusal } = fieldRefusals(e, this.errors, ITEM_REFUSALS);
      this.wrong.set(wrong);
      this.refusal.set(refusal);
      if (wrong.code || wrong.description) this.detailed.set(true);
      this.goToWrong();
    } finally {
      this.saving.set(false);
      // Whatever the answer was: a lost one may still have been done.
      if (it) this.changed.emit();
    }
  }
}
