import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ItemDetail } from '@data/inventory/models/item.model';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { ToastBus } from '@util/toast-bus';
import { ItemAttributePicker } from './item-attribute-picker';

/**
 * The attributes of an item (association_docs#236, `Inventory.Products.Update`): picked together and saved once. The API takes one at a
 * time, so what is taken off goes first (an item has five at most, and one that names the unit), and a refusal keeps what was done.
 */
@Component({
  selector: 'app-item-attributes-dialog',
  imports: [AmsQuickCreate, ItemAttributePicker],
  template: `
    <ams-quick-create title="سمات الصنف" [subtitle]="detail().item.nameAr" formKey="item-attributes" testId="item-attributes-dialog" [showMore]="false" [(open)]="open" [busy]="saving()" [dirty]="dirty()" (saved)="save()">
      <p class="says">السمة مثل المقاس أو الماركة، وبها يصبح للصنف متغيرات. رصيد الصنف ومستنداته لا تتغير.</p>
      @if (open()) {
        <app-item-attribute-picker [held]="detail().templateAttributes" [error]="refusal()" [value]="picked()" (valueChange)="pick($event)" />
      }
    </ams-quick-create>
  `,
  styleUrl: './item-edit.scss',
})
export class ItemAttributesDialog {
  private readonly api = inject(ItemsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly detail = input.required<ItemDetail>();
  /** Something was tried: the item is read again. */
  readonly changed = output<void>();

  protected readonly picked = signal<readonly string[]>([]);
  /** What the server has: moves on with each call that went through. */
  private readonly saved = signal<readonly string[]>([]);
  protected readonly dirty = computed(() => this.toRemove().length + this.toAdd().length > 0);
  private readonly toRemove = computed(() => this.saved().filter((id) => !this.picked().includes(id)));
  private readonly toAdd = computed(() => this.picked().filter((id) => !this.saved().includes(id)));
  protected readonly saving = signal(false);
  protected readonly refusal = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.saved.set(this.detail().templateAttributes.map((a) => a.attributeId));
        this.picked.set(this.saved());
        this.refusal.set(null);
      });
    });
  }

  protected pick(ids: readonly string[]): void {
    this.picked.set(ids);
    this.refusal.set(null);
  }

  protected async save(): Promise<void> {
    const id = this.detail().item.id;
    const tried = this.dirty();
    this.saving.set(true);
    this.refusal.set(null);
    try {
      for (const attribute of this.toRemove()) {
        await firstValueFrom(this.api.removeAttribute(id, attribute));
        this.saved.update((all) => all.filter((a) => a !== attribute));
      }
      for (const attribute of this.toAdd()) {
        await firstValueFrom(this.api.addAttribute(id, attribute));
        this.saved.update((all) => [...all, attribute]);
      }
      if (tried) this.toast.show('حُفظت سمات الصنف.', 'success');
      this.open.set(false);
    } catch (e: unknown) {
      this.refusal.set(e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الحفظ.');
    } finally {
      this.saving.set(false);
      if (tried) this.changed.emit();
    }
  }
}
