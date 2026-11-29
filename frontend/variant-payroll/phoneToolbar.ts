// Variant - which top-bar buttons show on a phone (per device, saved in the browser).
//
// The base app's top bar has more buttons than a phone can fit. The person
// picks which ones to keep; the rest are hidden on screens under 768px only.
// Nothing changes on a computer.

export interface ToolbarItem {
  key: string;
  label: string;
  labelEn: string;
  selector: string;
  defaultHidden: boolean;
}

const G = 'header.oe-app-header > .flex.items-center.shrink-0';

export const TOOLBAR_ITEMS: ToolbarItem[] = [
  { key: 'learn', label: 'تعلّم هذه الخطوة (رقم الخطوة)', labelEn: 'Learn this step (step number)', selector: `${G} > .contents > .relative.z-30`, defaultHidden: true },
  { key: 'journey', label: 'مسار المشروع', labelEn: 'Project journey', selector: `${G} > button.px-2\\.5`, defaultHidden: false },
  { key: 'search', label: 'البحث', labelEn: 'Search', selector: `${G} > button.sm\\:hidden`, defaultHidden: false },
  { key: 'ai', label: 'اسأل الذكاء الاصطناعي', labelEn: 'Ask AI', selector: `${G} > button.px-2`, defaultHidden: false },
  { key: 'services', label: 'الخدمات الخلفية', labelEn: 'Background services', selector: `${G} > button.px-1\\.5`, defaultHidden: true },
  { key: 'notifications', label: 'الإشعارات', labelEn: 'Notifications', selector: `${G} > div.relative:has(svg.lucide-bell)`, defaultHidden: false },
  { key: 'news', label: 'ما الجديد', labelEn: 'What\'s new', selector: `${G} > button.relative.h-8.w-8`, defaultHidden: true },
  { key: 'language', label: 'اللغة', labelEn: 'Language', selector: `${G} > div.relative:has(button[aria-label^="Language"])`, defaultHidden: false },
  { key: 'account', label: 'الحساب', labelEn: 'Account', selector: `${G} > div.relative:last-child`, defaultHidden: false },
];

const STORE = 'v-phone-toolbar-hidden';
const STYLE_ID = 'v-phone-toolbar';

export function hiddenKeys(): string[] {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return JSON.parse(raw) as string[];
  } catch {
    /* storage blocked */
  }
  return TOOLBAR_ITEMS.filter((i) => i.defaultHidden).map((i) => i.key);
}

export function applyPhoneToolbar(keys: string[] = hiddenKeys()): void {
  if (typeof document === 'undefined') return;
  const selectors = TOOLBAR_ITEMS.filter((i) => keys.includes(i.key)).map((i) => i.selector);
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    document.head.appendChild(el);
  }
  el.textContent = selectors.length ? `@media (max-width: 767px) { ${selectors.join(',\n')} { display: none !important; } }` : '';
}

export function saveHiddenKeys(keys: string[]): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(keys));
  } catch {
    /* storage blocked: still applies for this visit */
  }
  applyPhoneToolbar(keys);
}

export function resetPhoneToolbar(): string[] {
  try {
    localStorage.removeItem(STORE);
  } catch {
    /* storage blocked */
  }
  const keys = hiddenKeys();
  applyPhoneToolbar(keys);
  return keys;
}

/** True when the top bar does not fit: a button is off the screen or covers the menu (☰) button. */
export function toolbarOverflows(): boolean {
  const header = document.querySelector('header.oe-app-header') as HTMLElement | null;
  if (!header) return false;
  const W = window.innerWidth;
  if (document.documentElement.scrollWidth > W + 1) return true;
  const group = header.querySelector(':scope > .flex.items-center.shrink-0');
  const buttons = group ? [...group.querySelectorAll(':scope > *, :scope > .contents > *')] : [];
  const rects = buttons.map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0);
  if (rects.some((r) => r.left < -1 || r.right > W + 1)) return true;
  const menu = [...header.querySelectorAll('button')].find((b) => b.className.includes('lg:hidden'));
  if (menu) {
    const m = menu.getBoundingClientRect();
    if (m.width > 0 && rects.some((r) => r.left < m.right - 1 && r.right > m.left + 1)) return true;
  }
  return false;
}

applyPhoneToolbar();
