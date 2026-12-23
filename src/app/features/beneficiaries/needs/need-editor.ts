import { Component, computed, inject, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import type { NeedCategoryNode, NeedCreated, NeedDto } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { ToastBus } from '@util/toast-bus';
import { NeedCreate } from './need-create';

/**
 * The need window's create form outside a family's file (the needs page, a need's own page): `add()` asks for the family
 * first, `edit(need)` completes or changes a need in place. Both need `Inventory.Beneficiaries.Update`.
 */
@Component({
  selector: 'app-need-editor',
  imports: [AmsEntityPicker, NeedCreate],
  template: `
    @if (used()) {
    <app-need-create
      #form
      [(open)]="open"
      [familyId]="family()?.id ?? ''"
      [familyNameAr]="family()?.nameAr ?? null"
      [people]="people()"
      [tree]="tree()"
      [editing]="editing()"
      [copyOf]="copyOf()"
      (saved)="saved.emit($event)"
    >
      @if (!editing() && !copyOf()) {
        <ams-entity-picker
          needFamily
          label="الأسرة"
          placeholder="ابحث باسم الأسرة أو رقمها…"
          [options]="options()"
          [value]="family()?.id ?? null"
          [selectedLabel]="family()?.nameAr ?? null"
          (valueChange)="chosen($event)"
          (searchChanged)="search($event)"
          data-testid="need-family"
        />
      }
    </app-need-create>
    }
  `,
  host: { style: 'display: contents' },
})
export class NeedEditor {
  private readonly families = inject(BeneficiariesApiService);
  private readonly members = inject(FamilyMembersApiService);
  private readonly api = inject(NeedsApiService);
  private readonly toast = inject(ToastBus);
  private readonly form = viewChild<NeedCreate>('form');

  /** The created need, or null after an edit. */
  readonly saved = output<NeedCreated | null>();

  /** The form (and what it reads) is there from the first opening: a page may be shown to someone who can't use it. */
  protected readonly used = signal(false);
  protected readonly open = signal(false);
  protected readonly editing = signal<NeedDto | null>(null);
  protected readonly copyOf = signal<NeedDto | null>(null);
  protected readonly family = signal<{ readonly id: string; readonly nameAr: string } | null>(null);
  protected readonly people = signal<readonly FamilyMemberDto[]>([]);
  protected readonly tree = signal<readonly NeedCategoryNode[]>([]);
  private readonly found = signal<readonly BeneficiarySummary[]>([]);
  protected readonly options = computed<readonly EntityPickerOption[]>(() => this.found().map((f) => ({ id: f.id, label: f.nameAr })));
  private searchNo = 0;
  private peopleNo = 0;

  async add(): Promise<void> {
    await this.show(null, null);
    void this.search('');
  }

  async edit(need: NeedDto): Promise<void> {
    await this.show(need, { id: need.familyId, nameAr: need.familyNameAr });
  }

  /** A new need for the same family, filled from this one. */
  async copy(need: NeedDto): Promise<void> {
    await this.show(null, { id: need.familyId, nameAr: need.familyNameAr }, need);
  }

  private async show(need: NeedDto | null, family: { readonly id: string; readonly nameAr: string } | null, copyOf: NeedDto | null = null): Promise<void> {
    const mine = ++this.peopleNo;
    try {
      const [tree, people] = await Promise.all([firstValueFrom(this.api.pickerTree()), family ? firstValueFrom(this.members.list(family.id)) : []]);
      if (mine !== this.peopleNo) return;
      this.tree.set(tree);
      this.people.set(people);
      this.family.set(family);
      this.editing.set(need);
      this.copyOf.set(copyOf);
      this.used.set(true);
      this.open.set(true);
    } catch {
      this.toast.show('تعذّر فتح نموذج الاحتياج. حاول مرة أخرى.', 'danger');
    }
  }

  protected async search(text: string): Promise<void> {
    const mine = ++this.searchNo;
    const rows = await firstValueFrom(this.families.pageWith({ ...(text.trim() ? { searchText: text.trim() } : {}), page: 0, pageSize: 10 })).then(
      (p) => p.items,
      () => [],
    );
    if (mine === this.searchNo) this.found.set(rows);
  }

  protected async chosen(id: string | null): Promise<void> {
    const mine = ++this.peopleNo;
    const f = this.found().find((x) => x.id === id);
    this.family.set(f ? { id: f.id, nameAr: f.nameAr } : null);
    this.people.set([]);
    this.form()?.clearPerson();
    if (!f) return;
    const people = await firstValueFrom(this.members.list(f.id)).catch(() => []);
    if (mine === this.peopleNo) this.people.set(people);
  }
}
