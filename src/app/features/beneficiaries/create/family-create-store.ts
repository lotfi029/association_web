import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom, filter } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { canOpen } from '@core/nav/ia';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { BeneficiaryAttachmentsApiService } from '@data/beneficiaries/beneficiary-attachments-api.service';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import type { CreateBeneficiaryCommand } from '@data/beneficiaries/models/beneficiary.model';
import type { HousingRequest } from '@data/beneficiaries/models/case-data.model';
import { existingMember, familyErrorCode, validationMessages } from '../family-errors';
import { emptyFamilyInfo, familyInfoErrors, toFamilyRequest, type FamilyInfoDraft, type FamilyInfoField } from '../family/family-info-model';
import type { NationalIdConflict } from '../members/member-form/member-form';
import { emptyMember, hasMemberErrors, memberErrors, repeatedNationalIdIndexes, toMemberInput, type MemberDraft, type MemberField, type MemberRules } from '../members/member-form/member-form-model';
import { locateNationalIdConflict } from '../members/nid-conflict';

/** The head plus up to 29 others: 30 persons in one request (the API accepts 30 others; the screen keeps the family to 30). */
export const MAX_OTHER_MEMBERS = 29;
export const HEAD_RULES: MemberRules = { mode: 'add', head: true };
export const MEMBER_RULES: MemberRules = { mode: 'add', head: false };

export const EMPTY_HOUSING: HousingRequest = {
  dwellingType: null, tenure: null, floorsCount: null, roomsCount: null, bathroom: null, roof: null, walls: null,
  flooring: null, paint: null, overallCondition: null, notes: null,
};

export interface NewFile {
  readonly file: File;
  readonly title: string;
}

/** What a finished save says: the new family, and what could not be stored with it (added later from its file). */
export interface CreatedFamily {
  readonly id: string;
  readonly missed: readonly string[];
}

/** A server error about the family itself → the field it is shown under. */
const FAMILY_ERRORS: Readonly<Record<string, FamilyInfoField>> = {
  'Family.GovernorateRequired': 'governorateId',
  'Family.AddressChainInvalid': 'governorateId',
  'Family.AddressInactive': 'governorateId',
  'Family.AddressNotFound': 'governorateId',
  'Beneficiary.CaseTypeNotFound': 'caseTypeIds',
  'CaseType.Inactive': 'caseTypeIds',
};
const HEAD_ID_ERRORS: ReadonlySet<string> = new Set(['Beneficiary.NationalIdInvalid', 'Beneficiary.IdNumberRequired']);

const countOk = (n: number | null): boolean => n === null || (Number.isInteger(n) && n >= 0 && n <= 50);

/**
 * BRD (association_docs #33): the family being registered. One draft behind the short window and its page
 * (`/beneficiaries/new`), so what was typed in the window is on the page. It lives in memory only: never in the address,
 * never stored; the window clears it when it opens or closes, the page when it is left.
 *
 * One `POST /api/families` creates the family with its people (the rules are the API's: a governorate, a case type, an
 * identity for everyone). The housing and the files have their own routes and go after it; one that fails never undoes the
 * family, it is named in `missed`. The family takes its head's name.
 */
@Injectable({ providedIn: 'root' })
export class FamilyCreateStore {
  private readonly api = inject(BeneficiariesApiService);
  private readonly caseApi = inject(CaseDataApiService);
  private readonly filesApi = inject(BeneficiaryAttachmentsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);

  readonly family = signal<FamilyInfoDraft>(emptyFamilyInfo());
  /** The chosen place in words («قرية، مركز، محافظة»). */
  readonly placeLabel = signal<string | null>(null);
  readonly head = signal<MemberDraft>(emptyMember(true));
  readonly members = signal<readonly MemberDraft[]>([]);
  readonly housing = signal<HousingRequest>(EMPTY_HOUSING);
  readonly files = signal<readonly NewFile[]>([]);

  readonly tried = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  /** Server placement, keyed by person: −1 the head, 0.. the other members. */
  private readonly serverErrors = signal<ReadonlyMap<number, Partial<Record<MemberField, string>>>>(new Map());
  private readonly conflicts = signal<ReadonlyMap<number, NationalIdConflict>>(new Map());
  private readonly familyServerErrors = signal<Partial<Record<FamilyInfoField, string>>>({});

  readonly canHealth = computed(() => this.permissions.has(BeneficiariesPermissions.Members.Health));
  readonly canHousing = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));
  readonly canFiles = computed(() => this.permissions.has(BeneficiariesPermissions.Attachments.Manage));

  /** Anything typed (asks before it is dropped). */
  readonly dirty = computed(() =>
    JSON.stringify([this.family(), this.head(), this.members(), this.housing()]) !== UNTOUCHED || this.files().length > 0,
  );

  private readonly named = computed<FamilyInfoDraft>(() => ({ ...this.family(), nameAr: this.head().fullNameAr }));

  readonly familyErrors = computed<Partial<Record<FamilyInfoField, string>>>(() => {
    if (!this.tried()) return this.familyServerErrors();
    const { nameAr: _name, governorateId, ...rest } = familyInfoErrors(this.named(), true);
    return { ...this.familyServerErrors(), ...rest, ...(governorateId ? { governorateId: 'اختر القرية، أو المركز، أو المحافظة.' } : {}) };
  });

  readonly housingError = computed(() =>
    this.tried() && !this.housingOk() ? 'عدد الطوابق والغرف رقم صحيح من 0 إلى 50.' : null,
  );

  private housingOk(): boolean {
    return countOk(this.housing().floorsCount) && countOk(this.housing().roomsCount);
  }

  valid(): boolean {
    return (
      !Object.keys(familyInfoErrors(this.named(), true)).length &&
      !hasMemberErrors(this.head(), HEAD_RULES) &&
      this.members().every((m) => !hasMemberErrors(m, MEMBER_RULES)) &&
      this.housingOk()
    );
  }

  reset(): void {
    this.family.set(emptyFamilyInfo());
    this.placeLabel.set(null);
    this.head.set(emptyMember(true));
    this.members.set([]);
    this.housing.set(EMPTY_HOUSING);
    this.files.set([]);
    this.tried.set(false);
    this.clearServer();
  }

  private clearServer(): void {
    this.serverErrors.set(new Map());
    this.conflicts.set(new Map());
    this.familyServerErrors.set({});
    this.error.set(null);
  }

  setFamily(draft: FamilyInfoDraft): void {
    this.family.set(draft);
    this.familyServerErrors.set({});
  }

  /** A person's own fields; a server message about their number goes once the number changes. */
  setPerson(person: number, draft: MemberDraft): void {
    const before = person < 0 ? this.head() : this.members()[person];
    if (person < 0) this.head.set(draft);
    else this.members.set(this.members().map((m, i) => (i === person ? draft : m)));
    if (before?.nationalId !== draft.nationalId) {
      const drop = <T>(map: ReadonlyMap<number, T>): ReadonlyMap<number, T> => new Map([...map].filter(([k]) => k !== person));
      this.serverErrors.set(drop(this.serverErrors()));
      this.conflicts.set(drop(this.conflicts()));
    }
  }

  serverFor(person: number): Partial<Record<MemberField, string>> {
    return this.serverErrors().get(person) ?? {};
  }

  conflictFor(person: number): NationalIdConflict | null {
    return this.conflicts().get(person) ?? null;
  }

  addMember(): void {
    if (this.members().length < MAX_OTHER_MEMBERS) this.members.set([...this.members(), emptyMember()]);
  }

  removeMember(index: number): void {
    this.members.set(this.members().filter((_, i) => i !== index));
    // Placements are by index: drop them all rather than show one under the wrong person.
    this.clearServer();
  }

  /** The new family, or null when something is missing or refused (the messages are set). */
  async save(): Promise<CreatedFamily | null> {
    if (this.busy()) return null;
    this.clearServer();
    this.tried.set(true);
    if (!this.valid()) return null;
    const health = this.canHealth();
    const command: CreateBeneficiaryCommand = {
      family: toFamilyRequest(this.named()),
      head: toMemberInput(this.head(), HEAD_RULES, health),
      beneficiaries: this.members().map((m) => toMemberInput(m, MEMBER_RULES, health)),
    };
    this.busy.set(true);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      const missed = await this.saveRest(id);
      this.reset();
      return { id, missed };
    } catch (error: unknown) {
      await this.placeError(error);
      return null;
    } finally {
      this.busy.set(false);
    }
  }

  /** What has its own route, one after the other. */
  private async saveRest(id: string): Promise<readonly string[]> {
    const missed: string[] = [];
    const housing = this.housing();
    if (this.canHousing() && JSON.stringify(housing) !== JSON.stringify(EMPTY_HOUSING)) {
      try {
        await firstValueFrom(this.caseApi.saveHousing(id, { ...housing, notes: housing.notes?.trim() || null }));
      } catch {
        missed.push('السكن');
      }
    }
    for (const f of this.canFiles() ? this.files() : []) {
      try {
        await firstValueFrom(this.filesApi.upload(id, f.file, f.title.trim() || f.file.name).pipe(filter((e) => e.type === HttpEventType.Response)));
      } catch {
        missed.push(`ملف «${f.title.trim() || f.file.name}»`);
      }
    }
    return missed;
  }

  /** The server's Arabic sentence, under the field it is about. */
  private async placeError(error: unknown): Promise<void> {
    const message = error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
    const code = familyErrorCode(error) ?? '';
    const people = [this.head(), ...this.members()];
    if (code === 'FamilyMember.NationalIdTaken') {
      const existing = existingMember(error);
      if (existing) {
        const { index, familyId } = await locateNationalIdConflict(this.api, people.map((p) => p.nationalId), existing);
        if (index >= 0) {
          const open = canOpen('/beneficiaries', (p) => this.permissions.has(p));
          this.conflicts.set(new Map([[index - 1, { detail: message, familyNumber: existing.familyNumber, familyId, canOpen: open }]]));
          return;
        }
      }
    }
    if (code === 'FamilyMember.NationalIdRepeated') {
      const repeated = repeatedNationalIdIndexes(people);
      if (repeated.length) {
        this.serverErrors.set(new Map(repeated.map((i) => [i - 1, { nationalId: message }])));
        return;
      }
    }
    // With other people in the request the number at fault may be theirs: then the message stays general.
    if (HEAD_ID_ERRORS.has(code) && people.length === 1) {
      this.serverErrors.set(new Map([[-1, { nationalId: message }]]));
      return;
    }
    if (FAMILY_ERRORS[code]) {
      this.familyServerErrors.set({ [FAMILY_ERRORS[code]]: message });
      return;
    }
    const details = validationMessages(error);
    this.error.set(details.length ? details.join(' · ') : message);
  }
}

const UNTOUCHED = JSON.stringify([emptyFamilyInfo(), emptyMember(true), [], EMPTY_HOUSING]);
