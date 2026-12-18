import { Component, computed, inject, input, output, signal } from '@angular/core';
import { map, of } from 'rxjs';
import type { PartyType } from '@data/finance/models/party-account.model';
import { PartyAccountsApiService } from '@data/finance/party-accounts-api.service';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';

/** The party chosen in the picker (`id` null for the association). */
export interface PickedParty {
  readonly type: PartyType;
  readonly id: string | null;
}

/**
 * PTY P6: the party filter of the Finance register - «كفيل / أسرة / الجمعية», then (sponsor or family) a search over
 * `GET /api/finance/party-accounts?type&search&page=0&pageSize=20` - the same list the parties tab reads (any-of
 * Finance.Transactions.View / Beneficiaries.Sponsorships.View, so the register's own gate opens it). The chosen name
 * comes back from `by-party` when the page opens from a URL (names, never ids).
 */
@Component({
  selector: 'app-party-picker',
  imports: [AmsEntityPicker, AmsField],
  template: `
    <ams-field label="نوع الطرف" kind="select" [options]="typeOptions" [value]="shownType() ?? ''" (valueChange)="setType($any($event))" data-testid="party-filter-type" />
    @if (shownType() === 'Sponsor' || shownType() === 'Family') {
      <ams-entity-picker
        [label]="shownType() === 'Sponsor' ? 'الكفيل' : 'الأسرة'"
        [options]="options()"
        [loading]="found.isLoading()"
        [selectedLabel]="chosenName()"
        [value]="partyId()"
        (valueChange)="pick($event)"
        (searchChanged)="search.set($event)"
        (cleared)="pick(null)"
        data-testid="party-filter-party"
      />
    }
  `,
})
export class PartyPicker {
  private readonly api = inject(PartyAccountsApiService);

  readonly type = input<PartyType | null>(null);
  readonly partyId = input<string | null>(null);
  readonly changed = output<PickedParty | null>();

  protected readonly typeOptions: readonly FieldOption[] = [
    { value: '', label: 'الكل' },
    ...(['Sponsor', 'Family', 'Association'] as const).map((v) => ({ value: v, label: enumLabel('partyType', v) })),
  ];
  protected readonly search = signal('');
  /** A sponsor / family type chosen but no party yet: kept here (the page only stores a complete choice). */
  private readonly pendingType = signal<PartyType | null>(null);
  protected readonly shownType = computed(() => this.pendingType() ?? this.type());

  protected readonly found = safeRxResource({
    params: () => {
      const t = this.shownType();
      return t === 'Sponsor' || t === 'Family' ? { type: t, search: this.search() } : undefined;
    },
    stream: ({ params }) => this.api.list({ type: params.type, search: params.search || null, page: 0, pageSize: 20 }),
  });
  protected readonly options = computed<readonly EntityPickerOption[]>(() =>
    (this.found.value()?.items ?? []).filter((r) => r.partyId).map((r) => ({ id: r.partyId!, label: r.nameAr })),
  );

  /** The chosen party's name (also after a reload from the URL). */
  private readonly chosen = safeRxResource({
    params: () => {
      const t = this.type();
      const id = this.partyId();
      return (t === 'Sponsor' || t === 'Family') && id ? { t, id } : undefined;
    },
    stream: ({ params }) => (params ? this.api.byParty(params.t, params.id).pipe(map((d) => d.nameAr)) : of(null)),
  });
  protected readonly chosenName = computed(() => (this.partyId() ? (this.chosen.value() ?? '—') : null));

  protected setType(value: string): void {
    const t = (value || null) as PartyType | null;
    this.pendingType.set(t === 'Sponsor' || t === 'Family' ? t : null);
    this.changed.emit(t === 'Association' ? { type: t, id: null } : null);
  }

  protected pick(id: string | null): void {
    const t = this.shownType();
    this.changed.emit(id && t ? { type: t, id } : null);
  }
}
