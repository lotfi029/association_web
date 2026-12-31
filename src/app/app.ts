import { Component, ViewContainerRef, effect, inject, untracked } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { TokenStore } from '@core/auth/token-store';
import { PushClick } from '@core/notifications/push-click';

const SESSION_CHANGED_TEXT = 'تم تسجيل الخروج أو تغيير المستخدم من نافذة أخرى — سيتم تحديث الصفحة';

const OUTSIDE_THE_SHELL = /^\/(not-authorized|design-system)(?![\w-])/;

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
})
export class App {
  private readonly container = inject(ViewContainerRef);
  private noticeShown = false;

  constructor() {
    // The shell opens what a pressed push leads to. A signed-in person may be on a page outside it, and goes to «الرئيسية» first.
    const [pushClick, router] = [inject(PushClick), inject(Router)];
    effect(() => {
      if (pushClick.waiting() && OUTSIDE_THE_SHELL.test(untracked(() => router.url))) void router.navigateByUrl('/home');
    });
    // CW-4 / C-2: when another tab signs out or switches user, the blocking notice is mounted here, at the root — so it
    // works on every page, /login included. Loaded only then (a dynamic import keeps it out of the initial bundle); if its
    // chunk can't load, a plain alert says the same and reloads.
    const tokens = inject(TokenStore);
    effect(() => {
      if (tokens.changedElsewhere()) untracked(() => void this.showSessionChangedNotice());
    });
  }

  private async showSessionChangedNotice(): Promise<void> {
    if (this.noticeShown) return;
    this.noticeShown = true;
    try {
      const { SessionChangedNotice } = await import('@layout/session-notice/session-changed-notice');
      this.container.createComponent(SessionChangedNotice);
    } catch {
      window.alert(SESSION_CHANGED_TEXT);
      window.location.reload();
    }
  }
}
