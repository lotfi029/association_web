import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnSearch } from './spn-lookup-picker';

/** SPN: the searches the engine's pickers run (families, sponsors, stock items), and their single-id labels. */
@Injectable({ providedIn: 'root' })
export class SpnSearches {
  private readonly families = inject(BeneficiariesApiService);
  private readonly spn = inject(SpnApiService);

  readonly family: SpnSearch = async (text) => {
    const page = await firstValueFrom(this.families.pageWith({ searchText: text, page: 0, pageSize: 20 }));
    return page.items.map((f) => ({ id: f.id, label: `${f.familyNumber} — ${f.nameAr}` }));
  };

  readonly sponsor: SpnSearch = async (text) => {
    const rows = await firstValueFrom(this.spn.sponsorLookup(text || null));
    return rows.map((s) => ({ id: s.id, label: s.phone ? `${s.nameAr} — ${s.phone}` : s.nameAr }));
  };

  readonly item: SpnSearch = async (text) => {
    const rows = await firstValueFrom(this.spn.items(text || null));
    return rows.filter((i) => i.isActive).map((i) => ({ id: i.id, label: `${i.nameAr} (${i.unitNameAr})` }));
  };

  async familyLabel(id: string): Promise<string | null> {
    try {
      const f = await firstValueFrom(this.families.get(id));
      return `${f.familyNumber} — ${f.nameAr}`;
    } catch {
      return null;
    }
  }

  async sponsorLabel(id: string): Promise<string | null> {
    try {
      const rows = await firstValueFrom(this.spn.sponsorLookup(null, [id], false));
      return rows[0]?.nameAr ?? null;
    } catch {
      return null;
    }
  }

  async itemLabel(id: string): Promise<string | null> {
    try {
      const rows = await firstValueFrom(this.spn.items(null, [id]));
      return rows[0] ? `${rows[0].nameAr} (${rows[0].unitNameAr})` : null;
    } catch {
      return null;
    }
  }
}
