import { Component, DestroyRef, ElementRef, computed, effect, inject, input, output, untracked } from '@angular/core';
import { Router } from '@angular/router';
import type { AddressPlace } from '@data/beneficiaries/models/case-data.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { useFamilyInfoLookups } from '../family/family-info-lookups';
import { MemberForm } from '../members/member-form/member-form';
import { FamilyCreateStore, HEAD_RULES, type CreatedFamily } from './family-create-store';
import { focusFirstError } from './family-create-text';
import { PlacePicker, placeText } from './place-picker';

export const NEW_FAMILY_PAGE = '/beneficiaries/new';

/** The address of a chosen place, on the draft (its detail line stays). */
export function choosePlace(store: FamilyCreateStore, place: AddressPlace | null): void {
  store.setFamily({ ...store.family(), governorateId: place?.governorateId ?? '', centerId: place?.centerId ?? '', villageId: place?.villageId ?? '' });
  store.placeLabel.set(place ? placeText(place) : null);
}

/**
 * BRD (association_docs #33) «أسرة جديدة»: the short window. The head's name and national id, a phone, the place and one
 * case type are enough to save; the rest is added from the family's file, or on the whole page (`/beneficiaries/new`),
 * which the full-page icon opens with what was typed.
 */
@Component({
  selector: 'app-family-create',
  imports: [AmsDialog, AmsField, MemberForm, PlacePicker],
  template: `
    <ams-dialog
      [open]="open()"
      title="أسرة جديدة"
      subtitle="خمس خانات تكفي للبدء. الباقي يُكمل من ملفها."
      saveLabel="حفظ وفتح الملف"
      [busy]="store.busy()"
      [dirty]="store.dirty()"
      [pageLink]="page"
      testId="family-create"
      (saved)="save()"
      (closed)="close()"
    >
      <div class="stack">
        <app-member-form
          testId="family-create-head"
          part="short"
          nameLabel="اسم رب الأسرة"
          [draft]="store.head()"
          (draftChange)="store.setPerson(-1, $event)"
          [rules]="headRules"
          [showErrors]="store.tried()"
          [serverErrors]="store.serverFor(-1)"
          [conflict]="store.conflictFor(-1)"
        />
        <ams-field label="الهاتف" [optional]="true" [value]="store.family().phone" (valueChange)="setPhone($any($event))" data-testid="family-create-phone" />
        <app-place-picker [chosen]="store.placeLabel()" [error]="store.familyErrors().governorateId ?? null" (picked)="place($event)" />
        <ams-field
          label="نوع الحالة"
          kind="select"
          [options]="caseTypes()"
          emptyLabel="اختر"
          [value]="store.family().caseTypeIds[0] ?? ''"
          [error]="store.familyErrors().caseTypeIds ?? null"
          (valueChange)="setCaseType($any($event))"
          data-testid="family-create-case-type"
        />
        @if (store.error(); as e) {
          <p class="inline-error" role="alert" data-testid="family-create-error">{{ e }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styles: `
    .stack {
      display: grid;
      gap: var(--s4);
    }
  `,
  styleUrl: '../family-shared.scss',
})
export class FamilyCreate {
  protected readonly store = inject(FamilyCreateStore);
  private readonly lookups = useFamilyInfoLookups();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly open = input(false);
  readonly closed = output<void>();
  readonly created = output<CreatedFamily>();

  protected readonly page = NEW_FAMILY_PAGE;
  protected readonly headRules = HEAD_RULES;
  protected readonly caseTypes = computed<readonly FieldOption[]>(() =>
    (this.lookups.caseTypes.value() ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.nameAr })),
  );

  constructor() {
    effect(() => {
      if (this.open()) untracked(() => this.store.reset());
    });
    // Leaving the list drops the draft, unless the window became its page.
    const router = inject(Router);
    inject(DestroyRef).onDestroy(() => {
      if (this.open() && !router.url.startsWith(NEW_FAMILY_PAGE)) this.store.reset();
    });
  }

  protected setPhone(phone: string): void {
    this.store.setFamily({ ...this.store.family(), phone });
  }

  protected setCaseType(id: string | null): void {
    this.store.setFamily({ ...this.store.family(), caseTypeIds: id ? [id] : [] });
  }

  protected place(place: AddressPlace | null): void {
    choosePlace(this.store, place);
  }

  protected close(): void {
    this.store.reset();
    this.closed.emit();
  }

  protected async save(): Promise<void> {
    const made = await this.store.save();
    if (made) this.created.emit(made);
    else focusFirstError(this.host);
  }
}
