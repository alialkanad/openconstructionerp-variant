// The app's single-sign-on button is generic ("Sign in with SSO"). We only use it
// for Google, so on the sign-in page it is relabelled "Continue with Google".
import i18next from 'i18next';

const RE = /(SSO|الدخول الموحد|تسجيل الدخول الموحد)/i;

function label(): string {
  return (i18next.language || 'ar').toLowerCase().startsWith('ar') ? 'الدخول أو التسجيل بحساب Google' : 'Continue with Google';
}

function fix() {
  if (!/^\/(login|auth)/.test(window.location.pathname)) return;
  for (const b of Array.from(document.querySelectorAll('button'))) {
    const span = Array.from(b.querySelectorAll('span, div')).find((n) => n.childElementCount === 0 && RE.test(n.textContent || ''));
    const target = span ?? (b.childElementCount <= 1 && RE.test(b.textContent || '') ? b : null);
    if (target && target.textContent !== label()) target.textContent = label();
  }
}

if (typeof window !== 'undefined' && !(window as unknown as { __vGoogleLbl?: boolean }).__vGoogleLbl) {
  (window as unknown as { __vGoogleLbl?: boolean }).__vGoogleLbl = true;
  let t: number | undefined;
  new MutationObserver(() => {
    if (t) window.clearTimeout(t);
    t = window.setTimeout(fix, 150);
  }).observe(document.documentElement, { childList: true, subtree: true });
}
