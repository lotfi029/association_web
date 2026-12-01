import { Component, input, model, signal } from '@angular/core';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';

export type SpnSearch = (text: string) => Promise<readonly EntityPickerOption[]>;

/** SPN: one search picker for families, sponsors and items - the caller passes the search; the latest answer wins. */
@Component({
  selector: 'app-spn-lookup-picker',
  imports: [AmsEntityPicker],
  template: `
    <ams-entity-picker
      [label]="label()"
      [placeholder]="placeholder()"
      [options]="options()"
      [loading]="loading()"
      [disabled]="disabled()"
      [selectedLabel]="selectedLabel()"
      [value]="value()"
      (valueChange)="pick($event)"
      (searchChanged)="run($event)"
      (cleared)="clear()"
    />
  `,
  host: { style: 'display: block' },
})
export class SpnLookupPicker {
  readonly label = input('');
  readonly placeholder = input('ابحث…');
  readonly disabled = input(false);
  readonly search = input.required<SpnSearch>();
  readonly value = model<string | null>(null);
  readonly selectedLabel = model<string | null>(null);

  protected readonly options = signal<readonly EntityPickerOption[]>([]);
  protected readonly loading = signal(false);
  private seq = 0;

  protected async run(text: string): Promise<void> {
    const mine = ++this.seq;
    this.loading.set(true);
    try {
      const rows = await this.search()(text);
      if (mine === this.seq) this.options.set(rows);
    } catch {
      if (mine === this.seq) this.options.set([]);
    } finally {
      if (mine === this.seq) this.loading.set(false);
    }
  }

  protected pick(id: string | null): void {
    this.value.set(id);
    this.selectedLabel.set(this.options().find((o) => o.id === id)?.label ?? null);
  }

  protected clear(): void {
    this.value.set(null);
    this.selectedLabel.set(null);
  }
}
