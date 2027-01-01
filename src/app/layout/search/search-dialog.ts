import { CdkTrapFocus } from '@angular/cdk/a11y';
import { Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, of, switchMap, tap } from 'rxjs';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { DiscoveryApiService, SearchGroup, SearchHit, searchHitLink } from '@data/reference/discovery-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';
import { useOverlay } from '@ui/overlay/overlay-stack';

interface Flat {
  readonly group: string;
  readonly hit: SearchHit;
  readonly index: number;
}

/**
 * D8 (design v2 + DA-2): the global search — the topbar field or Ctrl K / ⌘K opens it; from 2 characters it asks
 * `GET /api/search` (250 ms debounce), whose every group is already filtered by the caller's permissions and scope on
 * the server (employees, beneficiaries, suppliers, products, documents, sponsorships — ≤ 5 each). ↑ / ↓ move, Enter
 * opens (the record's page, else its list's drawer), Escape closes. Nothing is searched on the client.
 */
@Component({
  selector: 'app-search-dialog',
  imports: [CdkTrapFocus, AmsButton, AmsIcon],
  template: `
    <button #trigger type="button" class="sd-trigger" data-testid="search-open" (click)="show()" aria-haspopup="dialog" aria-label="ابحث عن موظف أو أسرة أو مستند">
      <ams-icon name="search" [size]="16" />
      <span>ابحث عن موظف أو أسرة أو مستند…</span>
      <kbd dir="ltr">Ctrl K</kbd>
    </button>
    @if (open()) {
      <div class="sd-scrim" (click)="onScrim($event)" (keydown)="onKey($event)" role="presentation">
        <!-- A11Y-2: named by a (visually hidden) heading, focus trapped, given back to the trigger on close. -->
        <div class="sd" role="dialog" aria-modal="true" aria-labelledby="sd-title" data-testid="search-dialog" cdkTrapFocus>
          <h2 id="sd-title" class="sr-only">البحث في النظام</h2>
          <div class="sd__field">
            <ams-icon name="search" [size]="18" />
            <input
              #box
              type="search"
              aria-label="البحث"
              placeholder="اكتب حرفين على الأقل…"
              role="combobox"
              aria-expanded="true"
              aria-controls="sd-results"
              [attr.aria-activedescendant]="active() >= 0 ? 'sd-hit-' + active() : null"
              [value]="q()"
              (input)="onInput(box.value)"
            />
            <ams-button variant="ghost" [icon]="true" aria-label="إغلاق" (click)="close()"><ams-icon name="x" [size]="18" /></ams-button>
          </div>
          <div class="sd__body" id="sd-results" [attr.role]="groups().length ? 'listbox' : null" [attr.aria-label]="groups().length ? 'نتائج البحث' : null">
            @if (q().trim().length < 2) {
              <p class="sd__note">اكتب حرفين على الأقل للبحث.</p>
            } @else if (loading()) {
              <p class="sd__note">جارٍ البحث…</p>
            } @else if (groups().length === 0) {
              <p class="sd__note" data-testid="search-empty">لا نتائج.</p>
            } @else {
              @for (g of groups(); track g.key) {
                <div class="sd__group" role="group" [attr.aria-label]="g.labelAr" [attr.data-group]="g.key">
                  <span class="sd__group-h">{{ g.labelAr }}</span>
                  @for (f of flatOf(g); track f.hit.id) {
                    <button
                      type="button"
                      class="sd__hit"
                      role="option"
                      [id]="'sd-hit-' + f.index"
                      [attr.aria-selected]="active() === f.index"
                      [attr.data-kind]="f.hit.kind"
                      (mouseenter)="active.set(f.index)"
                      (click)="go(f.hit)"
                    >
                      <b>{{ f.hit.labelAr }}</b>
                      @if (f.hit.detailAr) {
                        <small>{{ f.hit.detailAr }}</small>
                      }
                    </button>
                  }
                </div>
              }
            }
          </div>
        </div>
      </div>
    }
  `,
  styleUrl: './search-dialog.scss',
  host: { '(document:keydown)': 'onGlobalKey($event)' },
})
export class SearchDialog {
  private readonly api = inject(DiscoveryApiService);
  private readonly router = inject(Router);
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  /** The element that had focus when the dialog opened (the trigger, or wherever Ctrl K was pressed). */
  private opener: HTMLElement | null = null;

  protected readonly open = signal(false);
  protected readonly q = signal('');
  protected readonly active = signal(-1);
  protected readonly loading = signal(false);
  private readonly overlay = useOverlay(() => this.open(), 'search');

  private readonly result = toSignal(
    toObservable(this.q).pipe(
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((q) => {
        const text = q.trim();
        if (text.length < 2) {
          this.loading.set(false);
          return of(null);
        }
        this.loading.set(true);
        return this.api.search(text.slice(0, 100)).pipe(
          catchError(() => of(null)),
          tap(() => this.loading.set(false)),
        );
      }),
    ),
    { initialValue: null },
  );

  protected readonly groups = computed<readonly SearchGroup[]>(() => {
    return this.result()?.groups ?? [];
  });
  private readonly flat = computed<readonly Flat[]>(() => {
    let i = 0;
    return this.groups().flatMap((g) => g.items.map((hit) => ({ group: g.key, hit, index: i++ })));
  });

  protected flatOf(g: SearchGroup): readonly Flat[] {
    return this.flat().filter((f) => f.group === g.key);
  }

  protected show(): void {
    this.opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    this.open.set(true);
    this.active.set(-1);
    queueMicrotask(() => this.box()?.nativeElement.focus());
  }

  protected close(): void {
    this.open.set(false);
    this.q.set('');
    const back = this.opener ?? this.trigger()?.nativeElement ?? null;
    this.opener = null;
    queueMicrotask(() => back?.focus());
  }

  protected onInput(value: string): void {
    this.q.set(value);
    this.active.set(-1);
  }

  protected onScrim(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.close();
  }

  protected onGlobalKey(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && (event.key === 'k' || event.key === 'K' || event.code === 'KeyK')) {
      event.preventDefault();
      if (this.open()) this.close();
      else this.show();
    }
  }

  protected onKey(event: KeyboardEvent): void {
    const n = this.flat().length;
    if (event.key === 'Escape') {
      // WEB-7: the search's own Escape never reaches a drawer's document listener.
      event.preventDefault();
      event.stopPropagation();
      if (this.overlay.isTop()) this.close();
    } else if (event.key === 'ArrowDown' && n) {
      event.preventDefault();
      this.active.set((this.active() + 1) % n);
    } else if (event.key === 'ArrowUp' && n) {
      event.preventDefault();
      this.active.set((this.active() - 1 + n) % n);
    } else if (event.key === 'Enter' && this.active() >= 0) {
      event.preventDefault();
      const f = this.flat()[this.active()];
      if (f) this.go(f.hit);
    }
  }

  protected go(hit: SearchHit): void {
    const link = searchHitLink(hit);
    this.close();
    void this.router.navigate([link.path], { queryParams: link.query ?? undefined });
  }
}
