import { Component, DestroyRef, ElementRef, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TERMS } from '@core/terms/terms';
import { ATTACHMENT_EXTENSIONS, ATTACHMENT_LIMIT, ATTACHMENT_MAX_MB } from '@data/beneficiaries/models/beneficiary.model';
import { HOUSING_CHOICES, type AddressPlace, type HousingRequest } from '@data/beneficiaries/models/case-data.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { ToastBus } from '@util/toast-bus';
import { FamilyInfoForm } from '../family/family-info-form';
import { MemberForm } from '../members/member-form/member-form';
import { useMemberLookups } from '../members/member-lookups';
import { choosePlace } from './family-create';
import { FamilyCreateStore, HEAD_RULES, MAX_OTHER_MEMBERS, MEMBER_RULES } from './family-create-store';
import { createdText, focusFirstError } from './family-create-text';
import { PlacePicker } from './place-picker';

const HOUSING_LABELS: readonly (readonly [keyof typeof HOUSING_CHOICES, string])[] = [
  ['dwellingType', 'نوع المسكن'],
  ['tenure', 'الحيازة'],
  ['overallCondition', 'الوصف العام للمسكن'],
  ['bathroom', 'دورة المياه'],
  ['roof', 'السقف'],
  ['walls', 'الحوائط'],
  ['flooring', 'الأرضية'],
  ['paint', 'الدهان'],
];

/**
 * BRD (association_docs #33): the whole registration on one page, `/beneficiaries/new`, for who may create a family. It
 * holds the same draft as the short window (`FamilyCreateStore`), so it starts with what was typed there. Housing needs
 * `Beneficiaries.Update` and the files `Attachments.Manage`, their routes' own permissions; without them the card is not shown.
 */
@Component({
  selector: 'app-family-create-page',
  imports: [AmsButton, AmsCard, AmsField, AmsFileDrop, AmsRecordTop, FamilyInfoForm, MemberForm, PlacePicker],
  templateUrl: './family-create-page.html',
  styleUrls: ['../family-shared.scss', './family-create-page.scss'],
})
export class FamilyCreatePage {
  protected readonly store = inject(FamilyCreateStore);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastBus);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly memberLookups = useMemberLookups();

  protected readonly T = TERMS;
  protected readonly list = '/beneficiaries';
  protected readonly headRules = HEAD_RULES;
  protected readonly memberRules = MEMBER_RULES;
  protected readonly maxMembers = MAX_OTHER_MEMBERS;
  protected readonly maxFiles = ATTACHMENT_LIMIT;
  protected readonly maxMb = ATTACHMENT_MAX_MB;
  protected readonly extensions = ATTACHMENT_EXTENSIONS;
  protected readonly housingFields = HOUSING_LABELS.map(([key, label]) => ({
    key,
    label,
    options: HOUSING_CHOICES[key].map(([value, text]) => ({ value, label: text })),
  }));

  /** The form shows its own «choose a type» message; a type the server refused is said here. */
  protected readonly caseTypeRefused = computed(() => (this.store.family().caseTypeIds.length ? (this.store.familyErrors().caseTypeIds ?? null) : null));

  /** «إلغاء» or the way back, with something typed, asks first. */
  protected readonly asking = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.store.reset());
  }

  protected setPhone(phone: string): void {
    this.store.setFamily({ ...this.store.family(), phone });
  }

  protected setAddress(address: string): void {
    this.store.setFamily({ ...this.store.family(), address });
  }

  protected place(place: AddressPlace | null): void {
    choosePlace(this.store, place);
  }

  protected patchHousing<K extends keyof HousingRequest>(key: K, value: HousingRequest[K]): void {
    this.store.housing.set({ ...this.store.housing(), [key]: value });
  }

  protected addFile(file: File): void {
    this.store.files.set([...this.store.files(), { file, title: file.name.replace(/\.[^.]+$/, '') }]);
  }

  protected retitle(index: number, title: string): void {
    this.store.files.set(this.store.files().map((f, i) => (i === index ? { ...f, title } : f)));
  }

  protected removeFile(index: number): void {
    this.store.files.set(this.store.files().filter((_, i) => i !== index));
  }

  /** `event` is the press on the way back: it goes on by itself unless it is stopped here. */
  protected leave(event?: Event): void {
    if (this.store.busy() || this.store.dirty()) {
      event?.preventDefault();
      event?.stopImmediatePropagation();
      if (!this.store.busy()) this.asking.set(true);
      return;
    }
    if (!event) this.drop();
  }

  protected drop(): void {
    void this.router.navigateByUrl(this.list);
  }

  protected async save(): Promise<void> {
    this.asking.set(false); // saved from the page's end while asked: a refusal needs the question's place
    const made = await this.store.save();
    if (!made) return focusFirstError(this.host);
    const said = createdText(made);
    this.toast.show(said.text, said.tone);
    void this.router.navigate([this.list, made.id, 'general']);
  }
}
