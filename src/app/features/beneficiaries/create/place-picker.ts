import { Component, computed, inject, input, output, signal } from '@angular/core';
import { of } from 'rxjs';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import type { AddressPlace } from '@data/beneficiaries/models/case-data.model';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { safeRxResource } from '@util/safe-resource';

export function placeText(p: AddressPlace): string {
  return [p.villageAr, p.centerAr, p.governorateAr].filter(Boolean).join('، ');
}

const placeKey = (p: AddressPlace): string => p.villageId ?? p.centerId ?? p.governorateId;

/**
 * BRD (association_docs #33): the address in one field. Typing finds a village, a centre or a governorate
 * (`GET /api/families/lookups/places`); choosing one gives the levels above it too. Villages are entered by hand in the
 * settings, so a missing one is no dead end: its centre or governorate is chosen instead.
 */
@Component({
  selector: 'app-place-picker',
  imports: [AmsEntityPicker],
  template: `
    <ams-entity-picker
      label="القرية أو الحي"
      placeholder="اكتب أول حروفه ثم اختره"
      [options]="options()"
      [loading]="places.isLoading()"
      [selectedLabel]="chosen()"
      (searchChanged)="query.set($event)"
      (valueChange)="pick($event)"
    />
    @if (error(); as e) {
      <p class="inline-error" role="alert" data-testid="place-error">{{ e }}</p>
    } @else if (places.error()) {
      <p class="inline-error" role="alert">تعذّر البحث عن الأماكن. حاول مرة أخرى.</p>
    } @else if (!chosen()) {
      <p class="field-hint">إن لم تجد القرية، اختر المركز أو المحافظة.</p>
    }
  `,
  styleUrl: '../family-shared.scss',
  host: { 'data-testid': 'family-place' },
})
export class PlacePicker {
  private readonly api = inject(CaseDataApiService);

  /** The chosen place in words, or null. */
  readonly chosen = input<string | null>(null);
  readonly error = input<string | null>(null);
  readonly picked = output<AddressPlace | null>();

  protected readonly query = signal('');
  protected readonly places = safeRxResource({
    params: () => this.query().trim(),
    stream: ({ params }) => (params ? this.api.places(params) : of([] as readonly AddressPlace[])),
  });
  protected readonly options = computed<readonly EntityPickerOption[]>(() =>
    (this.places.value() ?? []).map((p) => ({ id: placeKey(p), label: placeText(p) })),
  );

  protected pick(id: string | null): void {
    const place = (this.places.value() ?? []).find((p) => placeKey(p) === id) ?? null;
    this.query.set('');
    this.picked.emit(place);
  }
}
