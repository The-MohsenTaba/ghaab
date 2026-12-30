import type { LocaleCode } from '../types/settings';
import { en } from './en';
import { fa, type TranslationDict } from './fa';

const dicts: Record<LocaleCode, TranslationDict> = { fa, en };

export function getMessages(locale: LocaleCode): TranslationDict {
  return dicts[locale] ?? fa;
}

export function applyDocumentLocale(locale: LocaleCode): void {
  const dir = locale === 'fa' ? 'rtl' : 'ltr';
  document.documentElement.lang = locale;
  document.documentElement.dir = dir;
}

export type { TranslationDict };
