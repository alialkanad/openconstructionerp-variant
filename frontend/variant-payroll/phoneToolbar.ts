// Variant - which top-bar buttons show on a phone (per device, saved in the browser).
//
// The base app's top bar has more buttons than a phone can fit. The person
// picks which ones to keep; the rest are hidden on screens under 768px only.
// Nothing changes on a computer.

export interface ToolbarItem {
  key: string;
  label: string;
  selector: string;
  defaultHidden: boolean;
}

const G = 'header.oe-app-header > .flex.items-center.shrink-0';

export const TOOLBAR_ITEMS: ToolbarItem[] = [
  { key: 'learn', label: 'تعلّم هذه الخطوة (رقم الخطوة)', selector: `${G} > .contents > .relative.z-30`, defaultHidden: true },
  { key: 'journey', label: 'مسار المشروع', selector: `${G} > button.px-2\\.5`, defaultHidden: false },
  { key: 'search', label: 'البحث', selector: `${G} > button.sm\\:hidden`, defaultHidden: false },
  { key: 'ai', label: 'اسأل الذكاء الاصطناعي', selector: `${G} > button.px-2`, defaultHidden: false },
  { key: 'services', label: 'الخدمات الخلفية', selector: `${G} > button.px-1\\.5`, defaultHidden: true },
  { key: 'notifications', label: 'الإشعارات', selector: `${G} > div.relative:has(svg.lucide-bell)`, defaultHidden: false },
  { key: 'news', label: 'ما الجديد', selector: `${G} > button.relative.h-8.w-8`, defaultHidden: true },
  { key: 'language', label: 'اللغة', selector: `${G} > div.relative:has(button[aria-label^="Language"])`, defaultHidden: false },
  { key: 'account', label: 'الحساب', selector: `${G} > div.relative:last-child`, defaultHidden: false },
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

/** True when the top bar does not fit the screen (buttons would be pushed off). */
export function toolbarOverflows(): boolean {
  const header = document.querySelector('header.oe-app-header') as HTMLElement | null;
  if (!header) return false;
  return header.scrollWidth > header.clientWidth + 1 || document.documentElement.scrollWidth > window.innerWidth + 1;
}

applyPhoneToolbar();
