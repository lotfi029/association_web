import { Component, signal } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';

/** «الطريقة» (association_docs#312): how the app goes on the home screen of an iPhone, where alone its notifications can show. The words are
 * the spec's (association_docs#306, «iPhone»); the drawings are our own plain shapes. */
@Component({
  selector: 'app-iphone-guide',
  imports: [AmsButton, AmsDrawer],
  template: `
    <ams-button popup="dialog" (click)="open.set(true)">الطريقة</ams-button>
    @if (open()) {
      <ams-drawer title="إضافة النظام إلى الشاشة الرئيسية" sizeKey="iphone-guide" initialSize="s" [open]="true" [tallOnPhone]="true" (closed)="open.set(false)">
        <div class="ig" data-testid="iphone-guide">
          <ol>
            <li>
              <svg viewBox="0 0 72 96" aria-hidden="true" focusable="false">
                <rect class="phone" x="4" y="2" width="64" height="92" rx="10" />
                <rect class="soft" x="12" y="12" width="48" height="26" rx="4" />
                <path class="line" d="M12 48h48M20 56h40M32 64h28" />
                <rect class="here" x="12" y="76" width="48" height="10" rx="5" />
              </svg>
              <p>افتح النظام في متصفح <span dir="ltr">Safari</span>.</p>
            </li>
            <li>
              <svg viewBox="0 0 72 96" aria-hidden="true" focusable="false">
                <rect class="phone" x="4" y="2" width="64" height="92" rx="10" />
                <path class="line" d="M12 14h48M20 22h40M32 30h28" />
                <circle class="ring" cx="24" cy="66" r="14" />
                <path class="mark" d="M20 64h-2v10h12V64h-2M24 69V57M20 60.5l4-4 4 4" />
                <circle class="soft" cx="53" cy="66" r="9" />
                <path class="dots" d="M48.5 66h.01M53 66h.01M57.5 66h.01" />
              </svg>
              <p>اضغط زر المشاركة. إن لم يظهر، فاضغط زر المزيد (•••) أولًا.</p>
            </li>
            <li>
              <svg viewBox="0 0 72 96" aria-hidden="true" focusable="false">
                <rect class="phone" x="4" y="2" width="64" height="92" rx="10" />
                <path class="line" d="M28 22h32M28 38h32M28 78h32" />
                <rect class="soft" x="12" y="18" width="8" height="8" rx="2" />
                <rect class="soft" x="12" y="34" width="8" height="8" rx="2" />
                <rect class="soft" x="12" y="74" width="8" height="8" rx="2" />
                <rect class="ring" x="8" y="48" width="56" height="20" rx="6" />
                <rect class="mark" x="13" y="53" width="10" height="10" rx="2" />
                <path class="mark" d="M18 55.5v5M15.5 58h5M30 58h27" />
              </svg>
              <p>اختر «إضافة إلى الشاشة الرئيسية»، ثم «إضافة».</p>
            </li>
            <li>
              <svg viewBox="0 0 72 96" aria-hidden="true" focusable="false">
                <rect class="phone" x="4" y="2" width="64" height="92" rx="10" />
                <rect class="soft" x="12" y="14" width="12" height="12" rx="3" />
                <rect class="soft" x="30" y="14" width="12" height="12" rx="3" />
                <rect class="soft" x="48" y="14" width="12" height="12" rx="3" />
                <rect class="soft" x="12" y="34" width="12" height="12" rx="3" />
                <rect class="ring" x="27" y="31" width="18" height="18" rx="5" />
                <rect class="here" x="30" y="34" width="12" height="12" rx="3" />
                <rect class="field" x="12" y="60" width="48" height="8" rx="3" />
                <rect class="field" x="12" y="74" width="48" height="8" rx="3" />
              </svg>
              <p>افتح «رواد» من الشاشة الرئيسية وسجّل الدخول.</p>
            </li>
            <li>
              <svg viewBox="0 0 72 96" aria-hidden="true" focusable="false">
                <rect class="phone" x="4" y="2" width="64" height="92" rx="10" />
                <circle class="ring" cx="36" cy="28" r="15" />
                <path class="mark" d="M29 32c2-2 2-4 2-7a5 5 0 0 1 10 0c0 3 0 5 2 7zM34.5 36h3" />
                <path class="line" d="M16 56h40M24 63h32" />
                <rect class="here" x="18" y="74" width="36" height="11" rx="4" />
              </svg>
              <p>افتح الإشعارات واضغط «تفعيل».</p>
            </li>
          </ol>
        </div>
      </ams-drawer>
    }
  `,
  styles: `
    :host { display: contents; }
    ol { margin: 0; padding: 0; list-style: none; counter-reset: step; }

    li {
      counter-increment: step;
      display: flex;
      align-items: center;
      gap: var(--s4);
      padding: var(--s3) 0;
      border-bottom: 1px solid var(--border);
    }

    li:last-child { border-bottom: 0; }
    li::before { content: counter(step); flex: none; width: var(--s4); color: var(--accent-fg); font-size: var(--fs-card); font-weight: 700; }
    p { flex: 1; min-width: 0; margin: 0; color: var(--text); font-size: var(--fs-body); }
    svg { flex: none; width: 72px; }
    svg * { fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

    svg .phone { fill: var(--surface); stroke: var(--text-4); }
    svg .soft { fill: var(--muted); }
    svg .line { stroke: var(--border-2); }
    svg .dots { stroke: var(--text-2); stroke-width: 3; }
    svg .field { fill: var(--surface); stroke: var(--border-2); }
    svg .ring { fill: var(--accent-bg); stroke: var(--accent-bd); }
    svg .mark { stroke: var(--accent-fg); }
    svg .here { fill: var(--accent); }
  `,
})
export class IphoneGuide {
  protected readonly open = signal(false);
}
