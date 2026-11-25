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
  readonly hasCustomLogo: boolean;
  readonly logoId: string | null;
  readonly isSaved: boolean;
  readonly updatedAtUtc: string | null;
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

/** The PNG / JPEG rule of the API's logo upload (`Organization.LogoInvalid`). */
export const LOGO_EXTENSIONS: readonly string[] = ['.png', '.jpg', '.jpeg'];
export const LOGO_MAX_MB = 1;

/**
 * LH: the saved letterhead (API `## LH`), read once per session by anyone signed in - the print header of every page
 * (`ams-print-page`, through `AMS_PRINT_LETTERHEAD`) and «بيانات الجمعية والترويسة». The uploaded logo is fetched with
 * the token (`GET /letterhead/logo`) and shown as an object URL, revoked on reload and reset. `reload()` after a save.
 */
@Injectable({ providedIn: 'root' })
export class OrganizationLetterheadStore {
  private readonly http = inject(HttpClient);
  private readonly _value = signal<OrganizationLetterhead | null>(null);
  private readonly _logoUrl = signal<string | null>(null);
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

  /** The logo to show: the uploaded one (object URL) or the default asset. */
  readonly logoUrl = computed(() => {
    this.ensure();
    return this._logoUrl() ?? DEFAULT_LETTERHEAD_LOGO;
  });

  /** What the print header prints; the defaults until the read answers. */
  readonly print = computed<PrintLetterhead>(() => {
    const v = this.value();
    if (!v) return DEFAULT_PRINT_LETTERHEAD;
    return toPrint(v, this.logoUrl());
  });

  save(body: OrganizationLetterheadUpdate) {
    return this.http.put<void>('/api/organization/letterhead', body);
  }

  uploadLogo(file: File) {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.put<string>('/api/organization/letterhead/logo', form);
  }

  resetLogo() {
    return this.http.delete<void>('/api/organization/letterhead/logo');
  }

  reload(): Promise<void> {
    this.loading = null;
    return this.load();
  }

  reset(): void {
    this.revoke();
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
        this.revoke();
        if (v.hasCustomLogo) {
          const blob = await firstValueFrom(this.http.get('/api/organization/letterhead/logo', { responseType: 'blob' }));
          this._logoUrl.set(URL.createObjectURL(blob));
        }
      } catch {
        this._error.set(true);
      }
    })();
    return this.loading;
  }

  private revoke(): void {
    const url = this._logoUrl();
    if (url) URL.revokeObjectURL(url);
    this._logoUrl.set(null);
  }
}

/** The values (saved, or being edited) as the print header / preview draws them. */
export function toPrint(v: OrganizationLetterheadUpdate, logoUrl: string): PrintLetterhead {
  return {
    name: v.nameAr.trim() || DEFAULT_PRINT_LETTERHEAD.name,
    ...letterheadLines({ ...v, nameAr: v.nameAr.trim() || DEFAULT_PRINT_LETTERHEAD.name }),
    contact: [v.address, v.phone].map((x) => x?.trim()).filter(Boolean).join(' · '),
    logoUrl,
  };
}
