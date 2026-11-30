/**
 * A one-shot explanation for a deliberate, code-initiated sign-out — written just before a hard
 * `navigateByUrl('/login')`, read once on `/login` and cleared immediately. `localStorage`, not a
 * toast (`/login` sits outside `Shell`, so no `<ams-toast/>` is ever mounted there) and not
 * router state (lost on a hard navigation). Lives in `core/auth/` rather than the one feature
 * that writes it today (H2's department-manager stamp trap) because `core → core|util` only
 * (G1's boundary) — a feature reading a shared notice can't import another feature's constant.
 */
const SIGN_OUT_NOTICE_KEY = 'ams.signout.notice';

export type SignOutNoticeReason = 'department-manager-self-assign' | 'password-changed' | 'idle' | 'session-expired';

const REASON_TEXT: Record<SignOutNoticeReason, string> = {
  'department-manager-self-assign':
    'تم تعيينك مديرًا لقسم (أو إزالتك من إدارة قسم)، وهذا يُبطل جلستك الحالية فورًا — سجّل الدخول من جديد للمتابعة.',
  'password-changed': 'تم تغيير كلمة المرور — سجّل الدخول مجددًا',
  idle: 'تم تسجيل خروجك لعدم النشاط لمدة 30 دقيقة — سجّل الدخول مجددًا',
  'session-expired': 'انتهت جلسة العمل — سجّل الدخول مجددًا',
};

export function writeSignOutNotice(reason: SignOutNoticeReason): void {
  try {
    localStorage.setItem(SIGN_OUT_NOTICE_KEY, reason);
  } catch {
    // Private browsing / storage disabled — the sign-out still happens, just without the
    // explanatory notice on the next screen. Not fatal.
  }
}

/** Reads and clears the notice, returning its Arabic text (or `null` if none was set, or the
 * stored value isn't a reason this function recognises). */
export function readSignOutNotice(): string | null {
  try {
    const raw = localStorage.getItem(SIGN_OUT_NOTICE_KEY);
    if (!raw) return null;
    localStorage.removeItem(SIGN_OUT_NOTICE_KEY);
    return raw in REASON_TEXT ? REASON_TEXT[raw as SignOutNoticeReason] : null;
  } catch {
    return null;
  }
}
