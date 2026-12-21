import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import type { NeedDto, NeedPressKind, NeedPressResult } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { ToastBus } from '@util/toast-bus';
import { docTypeAr, documentLink, executeKind } from './need-actions';

/** The outcome of one press for the screen: per-need refusals (the server's Arabic sentence) and how many documents. */
export interface NeedPressOutcome {
  readonly made: number;
  readonly refused: Readonly<Record<string, string>>;
}

/**
 * NWF N5 slice B: runs «تنفيذ» / «شراء» for one or many needs. «تنفيذ» groups the needs by kind (issue, lending, money) and
 * calls each route once; the API groups again per family and warehouse (or account and category). Every document made
 * gets a toast with «فتح» (when the caller may open it); every refused need keeps the server's sentence for its row, as
 * the expense-to-needs window does. A refused need with no number is one the caller can't read: it is never named.
 */
@Injectable({ providedIn: 'root' })
export class NeedPressRunner {
  private readonly api = inject(NeedsApiService);
  private readonly toast = inject(ToastBus);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);

  /** True while a press runs (the board shows «جارٍ التحديث» and disables the buttons). */
  readonly busy = signal(false);

  async run(mode: 'execute' | 'buy', needs: readonly NeedDto[]): Promise<NeedPressOutcome> {
    const groups = new Map<NeedPressKind, string[]>();
    for (const n of needs) {
      const kind = mode === 'buy' ? 'buy' : executeKind(n);
      groups.set(kind, [...(groups.get(kind) ?? []), n.id]);
    }
    const refused: Record<string, string> = {};
    let made = 0;
    this.busy.set(true);
    try {
      for (const [kind, ids] of groups) {
        try {
          const r: NeedPressResult = await firstValueFrom(this.api.press(kind, ids));
          made += r.made.length;
          for (const d of r.made) this.announce(d.docType, d.id, d.number, d.status);
          for (const x of r.refused) refused[x.needId] = x.detail;
        } catch (e: unknown) {
          const msg = e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
          for (const id of ids) refused[id] = msg;
        }
      }
    } finally {
      this.busy.set(false);
    }
    const n = Object.keys(refused).length;
    if (n > 0) this.toast.show(made > 0 ? `تم إنشاء ${made} مستند، ورُفض ${n} احتياج.` : `لم يُنفَّذ ${n} احتياج.`, 'danger');
    return { made, refused };
  }

  private announce(docType: string, id: string, number: string, status: string): void {
    const draft = status === 'Draft';
    const text = `${docTypeAr(docType)} ${number}${draft ? ' (مسودة بانتظار الإكمال)' : ''}`;
    const link = documentLink(docType, id, (p) => this.permissions.has(p));
    this.toast.show(text, 'success', link ? { label: 'فتح', run: () => void this.router.navigate([link.path], { queryParams: link.query ?? {} }) } : undefined);
  }
}
