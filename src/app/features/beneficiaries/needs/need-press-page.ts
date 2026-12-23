import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, forkJoin, map, of, switchMap } from 'rxjs';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsButton } from '@ui/button/button';
import { executePageIds } from './need-press-plan';
import { NeedPressWindow } from './need-press-window';
import { executeManyTitle } from './need-words';

/**
 * BRD (association_docs #35): the confirmation of many needs as a page, `/beneficiaries/needs/execute?ids=<id>,<id>…`,
 * guarded like the needs page. The window of «تنفيذ … معًا» opens it with «فتح كصفحة». It is the same plan
 * (`app-need-press-window`, in place): the documents with their effect, the warehouse or the account to change, the file a
 * setting asks for, then the result here. «تأكيد التنفيذ» is at the top; nothing is made before it. A need the caller
 * can't read is left out (the server's 404), and one that is no longer ready is listed with the server's reason.
 */
@Component({
  selector: 'app-need-press-page',
  imports: [AmsButton, NeedPressWindow, RouterLink],
  template: `
    <nav class="crumb" aria-label="مسار الصفحة">
      <a routerLink="/beneficiaries/needs" data-testid="press-page-back">الاحتياجات</a>
      <span aria-hidden="true">/</span>
      <span aria-current="page">{{ title() }}</span>
    </nav>
    <div class="pagehead" data-testid="press-page">
      <div>
        <h1>{{ title() }}</h1>
        <p>{{ finished() ? 'هذا ما تم.' : 'راجع ما سيحدث، ثم أكّد مرة واحدة.' }}</p>
      </div>
      <div class="pagehead__actions">
        @if (finished()) {
          <ams-button variant="secondary" (click)="back()" data-testid="press-page-done">العودة إلى الاحتياجات</ams-button>
        } @else {
          <ams-button variant="primary" [disabled]="!ready()" (click)="confirm()" data-testid="press-page-confirm">تأكيد التنفيذ</ams-button>
          <ams-button variant="ghost" (click)="back()" data-testid="press-page-cancel">إلغاء</ams-button>
        }
      </div>
    </div>
    @if (needs(); as list) {
      @if (list.length) {
        <app-need-press-window [needs]="list" (finished)="finished.set(true)" />
      } @else {
        <p role="alert" data-testid="press-page-empty">لا يوجد ما يمكن تنفيذه من هذا الرابط.</p>
      }
    } @else {
      <p class="muted">جارٍ التحميل…</p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--s4);
      min-width: 0;
    }
    .crumb {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s1) var(--s2);
      font-size: var(--fs-sm);
    }
    .crumb a {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
    }
    .muted {
      color: var(--text-3);
    }
  `,
})
export class NeedPressPage {
  private readonly api = inject(NeedsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly ids = toSignal(this.route.queryParamMap.pipe(map((q) => executePageIds(q.get('ids')).join(','))), {
    initialValue: executePageIds(this.route.snapshot.queryParamMap.get('ids')).join(','),
  });

  /** The needs of the address, in its order; null while they load. */
  protected readonly needs = toSignal<readonly NeedDto[] | null, null>(
    toObservable(this.ids).pipe(
      switchMap((joined) => {
        const ids = joined ? joined.split(',') : [];
        if (!ids.length) return of<readonly NeedDto[]>([]);
        return forkJoin(ids.map((id) => this.api.need(id).pipe(map((d): NeedDto | null => d.need), catchError(() => of(null))))).pipe(
          map((found) => found.filter((n): n is NeedDto => n !== null)),
        );
      }),
    ),
    { initialValue: null },
  );

  protected readonly title = computed(() => {
    const n = this.needs()?.length ?? 0;
    return n > 1 ? executeManyTitle(n) : 'تأكيد التنفيذ';
  });

  private readonly plan = viewChild(NeedPressWindow);
  protected readonly ready = computed(() => this.plan()?.ready() ?? false);
  protected readonly finished = signal(false);

  protected confirm(): void {
    void this.plan()?.confirm();
  }

  protected back(): void {
    void this.router.navigate(['/beneficiaries/needs']);
  }
}
