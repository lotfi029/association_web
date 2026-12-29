import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import { AmsCard } from '@ui/card/card';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { safeRxResource } from '@util/safe-resource';

/** The old address of a recipe version, `/kitchen/recipe-versions/<id>` (association_docs#95). A version has no page of its own:
 * its meal is read from it, and the meal's page opens at it. This one stays only to say that a version is gone. */
@Component({
  selector: 'app-kitchen-recipe-version-page',
  imports: [AmsCard, AmsLoadError, AmsLoading, AmsPageFrame, AmsRecordTop],
  template: `
    <ams-page-frame>
      <ams-record-top heading="الوصفة" backLabel="الوجبات والوصفات" backLink="/kitchen/production" [backQuery]="{ tab: 'meals' }" />
      <ams-card>
        @if (notFound()) {
          <p class="gone" role="status">هذه النسخة غير موجودة.</p>
        } @else if (version.error()) {
          <ams-load-error message="تعذّر تحميل الوصفة." (retried)="version.reload()" />
        } @else {
          <ams-loading />
        }
      </ams-card>
    </ams-page-frame>
  `,
  styles: `.gone { margin: 0; padding-top: var(--s5); }`,
  host: { style: 'display: block' },
})
export class RecipeVersionPage {
  private readonly api = inject(KitchenMastersApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });

  protected readonly version = safeRxResource({ params: () => this.id() ?? undefined, stream: ({ params }) => this.api.version(params) });
  protected readonly notFound = computed(() => {
    const e = this.version.error();
    return e instanceof HttpErrorResponse && (e.status === 404 || e.status === 400);
  });

  constructor() {
    const router = inject(Router);
    effect(() => {
      const v = this.version.value();
      if (v) void router.navigate(['/kitchen/masters/meals', v.mealId], { queryParams: { version: v.version.id }, replaceUrl: true });
    });
  }
}
