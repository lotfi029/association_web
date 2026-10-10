import { Component, ElementRef, InjectionToken, afterRenderEffect, inject } from '@angular/core';
import { TokenStore } from '@core/auth/token-store';
import { AmsButton } from '@ui/button/button';
import { useOverlay } from '@ui/overlay/overlay-stack';

/** The page reload behind «حسنًا» — a token so a spec can observe it (jsdom's `location.reload` can't be stubbed). */
export const PAGE_RELOAD = new InjectionToken<() => void>('PAGE_RELOAD', {
  providedIn: 'root',
  factory: () => () => window.location.reload(),
});

/**
 * CR-WEB-FU (CW-4, C-2): another tab signed out, or signed in as a different employee. This tab is frozen
 * (`TokenStore.changedElsewhere`: nothing adopted, every /api request refused locally) and must reload — this blocking
 * notice says so first, so the reload never loses the user's input without a word. Mounted once in `app.html`, beside
 * the router outlet, so it works on every page (`/login` and pages without their own dialog host included). A modal
 * `alertdialog`: focus kept on its one button (Tab / Shift+Tab — a hand-written trap, so the CDK a11y module stays out of
 * the initial bundle this root component lives in), Escape does nothing (it is on top of the overlay stack, so no drawer
 * or menu under it reacts either), and «حسنًا» → `location.reload()` is the only way out.
 */
@Component({
  selector: 'app-session-changed-notice',
  imports: [AmsButton],
  template: `
    @if (tokens.changedElsewhere()) {
      <div class="ams-scrim">
        <div
          class="session-notice"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="session-notice-title"
          aria-describedby="session-notice-text"
          (keydown.tab)="keepFocus($event)"
          (keydown.shift.tab)="keepFocus($event)"
          data-testid="session-changed-notice"
        >
          <h2 id="session-notice-title">تغيّرت الجلسة</h2>
          <p id="session-notice-text">تم تسجيل الخروج أو تغيير المستخدم من نافذة أخرى — سيتم تحديث الصفحة</p>
          <div class="session-notice__actions">
            <ams-button variant="primary" (click)="reload()">حسنًا</ams-button>
          </div>
        </div>
      </div>
    }
  `,
  styleUrl: './session-changed-notice.scss',
  host: { style: 'display: contents', '(document:keydown.escape)': 'onEscape($event)' },
})
export class SessionChangedNotice {
  protected readonly tokens = inject(TokenStore);
  protected readonly reload = inject(PAGE_RELOAD);
  private readonly overlay = useOverlay(() => this.tokens.changedElsewhere(), 'session-changed-notice');
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    afterRenderEffect(() => {
      if (this.tokens.changedElsewhere()) this.button()?.focus();
    });
  }

  private button(): HTMLButtonElement | null {
    return this.host.nativeElement.querySelector<HTMLButtonElement>('.session-notice button');
  }

  /** The dialog's one control: Tab and Shift+Tab stay on «حسنًا». */
  protected keepFocus(event: Event): void {
    event.preventDefault();
    this.button()?.focus();
  }

  /** Blocking: Escape never closes it (and, being on top, no overlay under it closes either). */
  protected onEscape(event: Event): void {
    if (this.tokens.changedElsewhere() && this.overlay.isTop()) event.preventDefault();
  }
}
