// Variant - choose which top-bar buttons show on this phone.
import { useEffect, useState } from 'react';
import { Button } from '@/shared/ui';
import { useTranslation } from 'react-i18next';
import { dirOf, tr } from './i18n';
import { hiddenKeys, resetPhoneToolbar, saveHiddenKeys, TOOLBAR_ITEMS, toolbarOverflows } from './phoneToolbar';

export default function PhoneToolbarPage() {
  useTranslation();
  const [hidden, setHidden] = useState<string[]>(hiddenKeys);
  const [overflow, setOverflow] = useState(false);
  const isPhone = typeof window !== 'undefined' && window.innerWidth < 768;

  useEffect(() => {
    const t = setTimeout(() => setOverflow(toolbarOverflows()), 150);
    return () => clearTimeout(t);
  }, [hidden]);

  const toggle = (key: string) => {
    const next = hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
    setHidden(next);
    saveHiddenKeys(next);
  };

  return (
    <div className="mx-auto max-w-xl space-y-3 p-3 sm:p-6" dir={dirOf()}>
      <h1 className="text-xl font-bold">{tr('أزرار الشريط العلوي على الجوال', 'Phone top-bar buttons')}</h1>
      <div className="text-sm text-content-secondary">
        {tr('اختر الأزرار التي تظهر في الشريط العلوي على هذا الجوال. يُحفظ الاختيار على هذا الجهاز فقط، والكمبيوتر يبقى كما هو. زر القائمة (☰) يظهر دائماً.', 'Choose which buttons show in the top bar on this phone. The choice is saved on this device only; computers are not affected. The menu button (☰) always shows.')}
      </div>
      {!isPhone && (
        <div className="rounded-lg bg-amber-50 p-2 text-sm text-amber-800">
          {tr('أنت الآن على شاشة كبيرة. افتح هذه الصفحة من الجوال لتختار أزراره.', 'This is a large screen. Open this page on the phone to choose its buttons.')}
        </div>
      )}
      {isPhone && (
        <div className={`rounded-lg p-2 text-sm ${overflow ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
          {overflow
            ? tr('الشريط لا يتسع للشاشة الآن: أخفِ زراً أو أكثر، وإلا خرجت بعض الأزرار عن الشاشة وانقطعت قوائمها.', 'The bar does not fit: hide one or more buttons, or some will be pushed off the screen and their menus cut off.')
            : tr('الشريط يتسع للشاشة.', 'The bar fits the screen.')}
        </div>
      )}
      <div className="divide-y divide-border-light rounded-xl border border-border-light bg-surface-primary">
        {TOOLBAR_ITEMS.map((item) => {
          const shown = !hidden.includes(item.key);
          return (
            <label key={item.key} className="flex cursor-pointer items-center justify-between gap-3 p-3">
              <span className="text-base">{tr(item.label, item.labelEn)}</span>
              <span className="flex items-center gap-2 text-sm text-content-secondary">
                {shown ? tr('ظاهر', 'Shown') : tr('مخفي', 'Hidden')}
                <input type="checkbox" className="h-5 w-5" checked={shown} onChange={() => toggle(item.key)} />
              </span>
            </label>
          );
        })}
      </div>
      <Button
        variant="ghost"
        onClick={() => {
          setHidden(resetPhoneToolbar());
        }}
      >
        {tr('الرجوع للاختيار الافتراضي', 'Back to the default')}
      </Button>
    </div>
  );
}
