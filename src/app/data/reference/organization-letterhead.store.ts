import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SessionResets } from '@core/auth/session-resets';
import {
  DEFAULT_LETTERHEAD_LOGO,
  DEFAULT_PRINT_LETTERHEAD,
  PrintLetterhead,
  letterheadLines,
} from '@util/letterhead';

/** `Hr.Contracts.Organization.OrganizationLetterhead` - `GET /api/organization/letterhead`. */
export interface OrganizationLetterhead {
  readonly nameAr: string;
  readonly nameLatin: string | null;
  readonly ministryAr: string | null;
  readonly ministryLatin: string | null;
  readonly registrationNo: string | null;
  readonly registrationYear: string | null;
  readonly address: string | null;
  readonly phone: string | null;
  readonly isSaved: boolean;
  readonly updatedAtUtc: string | null;
  /** The two lines about the association on the sign-in panel; saved by `saveSignInText` only. */
  readonly signInLine1: string | null;
  readonly signInLine2: string | null;
}

/** The body of `PUT /api/organization/letterhead` (`UpdateOrganizationLetterheadCommand`). */
export interface OrganizationLetterheadUpdate {
  readonly nameAr: string;
  readonly nameLatin: string | null;
  readonly ministryAr: string | null;
  readonly ministryLatin: string | null;
  readonly registrationNo: string | null;
  readonly registrationYear: string | null;
  readonly address: string | null;
  readonly phone: string | null;
}

/**
 * LH: the saved letterhead (API `## LH`), read once per session by anyone signed in - the print header of every page
 * (`ams-print-page`, through `AMS_PRINT_LETTERHEAD`) and «بيانات الجمعية». The logo is fixed and is not
 * part of what is saved: every page prints the built-in one.
 */
@Injectable({ providedIn: 'root' })
export class OrganizationLetterheadStore {
  private readonly http = inject(HttpClient);
  private readonly _value = signal<OrganizationLetterhead | null>(null);
  private readonly _error = signal(false);
  private loading: Promise<void> | null = null;

  constructor() {
    inject(SessionResets).register(() => this.reset());
  }

  /** The saved values (null while loading or after a failed read). */
  readonly value = computed(() => {
    this.ensure();
    return this._value();
  });

  readonly error = this._error.asReadonly();

  /** What the print header prints; the defaults until the read answers. */
  readonly print = computed<PrintLetterhead>(() => {
    const v = this.value();
    if (!v) return DEFAULT_PRINT_LETTERHEAD;
    return toPrint(v);
  });

  /** Saves one card's fields. The PUT replaces the whole record, so the other fields go with their last saved values. */
  async savePart(part: Partial<OrganizationLetterheadUpdate>): Promise<void> {
    const saved = this._value();
    if (!saved) return;
    const body: OrganizationLetterheadUpdate = {
      nameAr: saved.nameAr,
      nameLatin: saved.nameLatin,
      ministryAr: saved.ministryAr,
      ministryLatin: saved.ministryLatin,
      registrationNo: saved.registrationNo,
      registrationYear: saved.registrationYear,
      address: saved.address,
      phone: saved.phone,
      ...part,
    };
    await firstValueFrom(this.http.put<void>('/api/organization/letterhead', body));
    this._value.update((v) => v && { ...v, ...body });
    await this.reload();
  }

  /** Saves the sign-in panel's two lines, both at once; a null one is cleared. The other details stay as they are. */
  async saveSignInText(line1: string | null, line2: string | null): Promise<void> {
    await firstValueFrom(this.http.put<void>('/api/organization/sign-in-text', { line1, line2 }));
    this._value.update((v) => v && { ...v, signInLine1: line1, signInLine2: line2 });
    await this.reload();
  }

  /** Waits for the saved letterhead, for a page about to print; when it does not come, the defaults print. */
  arrive(): Promise<void> {
    return this.load();
  }

  reload(): Promise<void> {
    this.loading = null;
    return this.load();
  }

  reset(): void {
    this._value.set(null);
    this._error.set(false);
    this.loading = null;
  }

  private ensure(): void {
    if (!this.loading) void this.load();
  }

  private load(): Promise<void> {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        const v = await firstValueFrom(this.http.get<OrganizationLetterhead>('/api/organization/letterhead'));
        this._value.set(v);
        this._error.set(false);
      } catch {
        this._error.set(true);
      }
    })();
    return this.loading;
  }
}

/** The values (saved, or being edited) as the print header / preview draws them. */
export function toPrint(v: OrganizationLetterheadUpdate): PrintLetterhead {
  return {
    name: v.nameAr.trim() || DEFAULT_PRINT_LETTERHEAD.name,
    ...letterheadLines({ ...v, nameAr: v.nameAr.trim() || DEFAULT_PRINT_LETTERHEAD.name }),
    contact: [v.address, v.phone].map((x) => x?.trim()).filter(Boolean).join(' · '),
    logoUrl: DEFAULT_LETTERHEAD_LOGO,
  };
}
