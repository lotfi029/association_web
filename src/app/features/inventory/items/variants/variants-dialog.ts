import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { ItemAttributesApiService } from '@data/inventory/item-attributes-api.service';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ItemAttributeRef, VariantPreviewRow } from '@data/inventory/models/item.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { countAr } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { variantSelection } from '../item-rules';

/**
 * INV3-W3: «+ متغيرات» on a template (`Inventory.Products.Create`). Pick values of each template attribute; the API
 * previews every combination (`POST /items/{id}/variants/preview`) with its code, name and stock unit (INV3-UA U10: a
 * unit attribute's value gives each variant its own), an existing one shown checked and disabled; «إنشاء» sends the
 * selected new ones (`POST /items/{id}/variants`, ≤ 200). The API is the only judge of a combination - the screen never
 * builds codes itself.
 */
@Component({
  selector: 'app-variants-dialog',
  imports: [AmsDialog],
  template: `
    <ams-dialog
      [(open)]="open"
      title="إنشاء متغيرات"
      [subtitle]="templateName()"
      size="lg"
      [saveLabel]="saveLabel()"
      [busy]="busy()"
      [dirty]="picked().size > 0"
      testId="variants-dialog"
      (saved)="create()"
    >
      @for (a of attributes(); track a.attributeId) {
        <fieldset class="attr">
          <legend>{{ a.nameAr }}</legend>
          <div class="chips">
            @for (v of valuesOf(a.attributeId); track v.id) {
              <label class="chip" [class.chip--on]="picked().has(v.id)">
                <input type="checkbox" [checked]="picked().has(v.id)" (change)="toggleValue(v.id)" />
                {{ v.value }} <span class="faint" dir="ltr">{{ v.code }}</span>
              </label>
            } @empty {
              <span class="faint">لا توجد قيم نشطة لهذه السمة.</span>
            }
          </div>
        </fieldset>
      }
      @if (previewError(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      } @else if (preview().length > 0) {
        <p class="summary" data-testid="variants-summary">{{ preview().length }} تركيبة — {{ existingCount() }} موجودة، {{ preview().length - existingCount() }} جديدة.</p>
        <ul class="rows" data-testid="variants-rows">
          <li class="rows__head" aria-hidden="true"><span></span><span>المتغير</span><span>الوحدة</span></li>
          @for (r of preview(); track r.variantKey) {
            <li>
              <label>
                <input type="checkbox" [disabled]="r.exists" [checked]="r.exists || chosen().has(r.variantKey)" (change)="toggleRow(r.variantKey)" />
                <span>
                  <b dir="ltr">{{ r.code }}</b> {{ r.nameAr }}
                  @if (r.exists) {
                    <span class="faint">(موجود)</span>
                  }
                </span>
                <span class="unit" data-testid="variant-unit"><span class="sr-only">الوحدة: </span>{{ r.stockUomNameAr || '—' }}</span>
              </label>
            </li>
          }
        </ul>
      } @else {
        <p class="faint">اختر قيمة واحدة على الأقل من كل سمة لرؤية التركيبات.</p>
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
    </ams-dialog>
  `,
  styles: `
    .attr {
      border: 1px solid var(--border);
      border-radius: var(--r-btn);
      padding: var(--s2) var(--s3);
      margin: 0 0 var(--s3);
    }
    legend {
      font-weight: 500;
      padding: 0 var(--s1);
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s2);
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: var(--s1);
      min-height: var(--ctl-h-touch);
      padding: 0 var(--s3);
      border: 1px solid var(--border);
      border-radius: 999px;
      font-size: var(--fs-sm);
      cursor: pointer;
    }
    .chip--on {
      border-color: var(--accent);
      background: var(--subsurface);
    }
    .faint {
      color: var(--text-3);
    }
    .summary {
      margin: var(--s3) 0 var(--s2);
      font-weight: 500;
    }
    .rows {
      list-style: none;
      margin: 0;
      padding: 0;
      li {
        font-size: var(--fs-sm);
      }
      label {
        min-height: var(--ctl-h-touch);
        cursor: pointer;
      }
      label,
      .rows__head {
        display: grid;
        grid-template-columns: auto 1fr auto;
        align-items: center;
        gap: var(--s2);
      }
      .rows__head {
        color: var(--text-3);
        font-size: var(--fs-label);
        border-bottom: 1px solid var(--border);
      }
      .unit {
        white-space: nowrap;
        color: var(--text-2);
      }
    }
    .error {
      margin: var(--s2) 0 0;
      font-size: var(--fs-sm);
      color: var(--danger);
    }
  `,
})
export class VariantsDialog {
  private readonly items = inject(ItemsApiService);
  private readonly attributesApi = inject(ItemAttributesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly templateId = input.required<string>();
  readonly templateName = input('');
  readonly attributes = input.required<readonly ItemAttributeRef[]>();
  readonly created = output<number>();

  private readonly allRes = safeRxResource({ params: () => (this.open() ? true : null), stream: ({ params }) => (params ? this.attributesApi.list() : of([])) });
  protected valuesOf(attributeId: string) {
    const a = (this.allRes.value() ?? []).find((x) => x.id === attributeId);
    return (a?.values ?? []).filter((v) => v.isActive).sort((x, y) => x.sortOrder - y.sortOrder);
  }

  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly preview = signal<readonly VariantPreviewRow[]>([]);
  protected readonly previewError = signal<string | null>(null);
  protected readonly chosen = signal<ReadonlySet<string>>(new Set());
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  private seq = 0;

  protected readonly existingCount = computed(() => this.preview().filter((r) => r.exists).length);
  protected readonly selectedNew = computed(() => this.preview().filter((r) => !r.exists && this.chosen().has(r.variantKey)));
  private readonly newText = (n: number): string => countAr(n, 'متغير واحد', 'متغيرين', 'متغيرات', 'متغيرًا');
  protected readonly saveLabel = computed(() => (this.selectedNew().length ? `إنشاء ${this.newText(this.selectedNew().length)}` : 'إنشاء المتغيرات'));

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.picked.set(new Set());
        this.preview.set([]);
        this.chosen.set(new Set());
        this.error.set(null);
        this.previewError.set(null);
      });
    });
  }

  protected toggleValue(id: string): void {
    const next = new Set(this.picked());
    if (!next.delete(id)) next.add(id);
    this.picked.set(next);
    void this.refreshPreview();
  }

  protected toggleRow(key: string): void {
    const next = new Set(this.chosen());
    if (!next.delete(key)) next.add(key);
    this.chosen.set(next);
  }

  private async refreshPreview(): Promise<void> {
    const seq = ++this.seq;
    const ids = [...this.picked()];
    const perAttribute = this.attributes().every((a) => this.valuesOf(a.attributeId).some((v) => this.picked().has(v.id)));
    this.previewError.set(null);
    if (!perAttribute) {
      this.preview.set([]);
      return;
    }
    try {
      const rows = await firstValueFrom(this.items.previewVariants(this.templateId(), ids));
      if (seq !== this.seq) return;
      this.preview.set(rows);
      this.chosen.set(variantSelection(rows));
    } catch (e: unknown) {
      if (seq !== this.seq) return;
      this.preview.set([]);
      this.previewError.set(e instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(e) : 'تعذّرت المعاينة.');
    }
  }

  protected async create(): Promise<void> {
    const rows = this.selectedNew();
    if (rows.length === 0) {
      this.error.set('لا توجد تركيبات جديدة مختارة.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.items.createVariants(this.templateId(), rows.map((r) => r.valueIds)));
      this.toast.show(`تم إنشاء ${this.newText(rows.length)}.`, 'success');
      this.open.set(false);
      this.created.emit(rows.length);
    } catch (e: unknown) {
      this.error.set(e instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(e) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }
}
