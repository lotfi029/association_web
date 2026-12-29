import { NgComponentOutlet } from '@angular/common';
import { Component, computed, inject, input, type Type } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';

/** One list inside a merged tab: its old tab id, its label, who may see it and the screen. */
export interface KitchenPart {
  readonly id: string;
  readonly label: string;
  readonly anyOf: readonly string[];
  readonly component: Type<unknown>;
}

/**
 * K-R5 (fewer tabs): a tab that holds two lists behind one segmented switch. The list shown is `?part=` (an old tab id,
 * which the hub also writes when an old link names it), else the first one the caller may open. Switching drops the other
 * list's window and paging from the URL. The page frame is here, around the switch and the list.
 */
@Component({
  selector: 'app-kitchen-parts-tab',
  imports: [AmsPageFrame, AmsSegmented, NgComponentOutlet],
  template: `
    <ams-page-frame>
      @if (options().length > 1) {
        <ams-segmented frameActions [label]="label()" [options]="options()" [value]="active()?.id ?? ''" (valueChange)="pick($event)" />
      }
      @if (active(); as p) {
        <ng-container *ngComponentOutlet="p.component" />
      }
    </ams-page-frame>
  `,
})
export class KitchenPartsTab {
  readonly parts = input.required<readonly KitchenPart[]>();
  readonly label = input('القائمة');

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);
  private readonly asked = toSignal(this.route.queryParamMap.pipe(map((q) => q.get('part'))), {
    initialValue: this.route.snapshot.queryParamMap.get('part'),
  });

  private readonly allowed = computed(() => this.parts().filter((p) => p.anyOf.some((x) => this.permissions.has(x))));
  protected readonly options = computed<readonly SegmentOption[]>(() => this.allowed().map((p) => ({ value: p.id, label: p.label })));
  protected readonly active = computed(() => {
    const list = this.allowed();
    return list.find((p) => p.id === this.asked()) ?? list[0] ?? null;
  });

  protected pick(id: string): void {
    if (id === this.active()?.id) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { part: id, open: null, new: null, page: null, pageSize: null, q: null },
      queryParamsHandling: 'merge',
    });
  }
}
