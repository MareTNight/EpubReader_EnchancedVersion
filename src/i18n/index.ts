import { vi, type TranslationKeys } from './vi';
import { en } from './en';
import type { UiLanguage } from '../types';

export function useT(lang: UiLanguage) {
  const dict = lang === 'en' ? en : vi;
  return (key: TranslationKeys): string => dict[key] ?? key;
}

export type { TranslationKeys };
