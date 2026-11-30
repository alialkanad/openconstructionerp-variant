// Adds a "Project page" button to the top of every project's own page (/projects/<id>),
// leading to our project page that gathers workers, floats, money and the timeline.
import i18next from 'i18next';

const ID = 'v-hub-btn';
const RE = /^\/projects\/([0-9a-f-]{36})\/?$/i;

function go(href: string) {
  window.history.pushState({}, '', href);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function place() {
  const m = RE.exec(window.location.pathname);
  const old = document.getElementById(ID);
  if (!m) {
    old?.remove();
    return;
  }
  const href = `/project-hub?project=${m[1]}`;
  if (old && old.getAttribute('href') === href) return;
  old?.remove();
  const h1 = document.querySelector('main h1');
  if (!h1 || !h1.parentElement) return;
  const ar = (i18next.language || 'ar').toLowerCase().startsWith('ar');
  const a = document.createElement('a');
  a.id = ID;
  a.href = href;
  a.textContent = ar ? 'لوحة المشروع: العمال، العهد، المال، الجدول ←' : 'Project page: workers, floats, money, timeline →';
  a.setAttribute(
    'style',
    'display:inline-flex;align-items:center;gap:6px;margin:8px 0;padding:8px 14px;border-radius:9999px;' +
      'background:#2563eb;color:#fff;font-size:14px;font-weight:600;text-decoration:none;width:fit-content;',
  );
  a.addEventListener('click', (e) => {
    e.preventDefault();
    go(href);
  });
  h1.insertAdjacentElement('afterend', a);
}

if (typeof window !== 'undefined' && !(window as unknown as { __vHubBtn?: boolean }).__vHubBtn) {
  (window as unknown as { __vHubBtn?: boolean }).__vHubBtn = true;
  let t: number | undefined;
  const schedule = () => {
    if (t) window.clearTimeout(t);
    t = window.setTimeout(place, 250);
  };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('popstate', schedule);
  i18next.on('languageChanged', () => {
    document.getElementById(ID)?.remove();
    schedule();
  });
}
