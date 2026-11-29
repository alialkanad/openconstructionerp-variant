// Variant pages: Arabic when the app language is Arabic, otherwise English.
import i18next from 'i18next';

export const isAr = (): boolean => (i18next.language || 'ar').toLowerCase().startsWith('ar');
export const tr = (ar: string, en: string): string => (isAr() ? ar : en);
export const dirOf = (): 'rtl' | 'ltr' => (isAr() ? 'rtl' : 'ltr');
