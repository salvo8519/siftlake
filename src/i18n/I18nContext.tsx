import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import type { Locale } from '../types/collector';
import {
  DEFAULT_DISPLAY_TIMEZONE,
  type DisplayTimeZone,
  formatDateOnly as formatDateOnlyUtil,
  formatDateTime as formatDateTimeUtil,
  formatShortDateTime as formatShortDateTimeUtil,
  formatTimeOnly as formatTimeOnlyUtil,
  isSupportedDisplayTimeZone,
} from '../utils/dateFormat';

export type { DisplayTimeZone, Locale };

import { TRANSLATIONS, type TranslationDictionary } from './translations';

const LOCALE_STORAGE_KEY = 'udc_locale';
const TIMEZONE_STORAGE_KEY = 'udc_display_timezone';

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'it';
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'en' || saved === 'it') return saved;
  } catch {
    // ignore storage errors
  }
  return 'it';
}

function readInitialDisplayTimeZone(): DisplayTimeZone {
  if (typeof window === 'undefined') return DEFAULT_DISPLAY_TIMEZONE;
  try {
    const saved = window.localStorage.getItem(TIMEZONE_STORAGE_KEY);
    if (isSupportedDisplayTimeZone(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_DISPLAY_TIMEZONE;
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  displayTimeZone: DisplayTimeZone;
  setDisplayTimeZone: (next: DisplayTimeZone) => void;
  formatDateTime: (
    value: Date | string | number | null | undefined,
    options?: { includeSeconds?: boolean; showTimeZone?: boolean; timeZone?: string },
  ) => string;
  formatShortDateTime: (value: Date | string | number | null | undefined, timeZone?: string) => string;
  formatDateOnly: (value: Date | string | number | null | undefined, timeZone?: string) => string;
  formatTimeOnly: (
    value: Date | string | number | null | undefined,
    options?: { includeSeconds?: boolean; showTimeZone?: boolean; timeZone?: string },
  ) => string;
  t: TranslationDictionary;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readInitialLocale);
  const [displayTimeZone, setDisplayTimeZoneState] = useState<DisplayTimeZone>(readInitialDisplayTimeZone);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const setDisplayTimeZone = useCallback((next: DisplayTimeZone) => {
    setDisplayTimeZoneState(next);
    try {
      window.localStorage.setItem(TIMEZONE_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const formatDateTime = useCallback(
    (
      value: Date | string | number | null | undefined,
      options?: { includeSeconds?: boolean; showTimeZone?: boolean; timeZone?: string },
    ) => formatDateTimeUtil(value, locale, options?.timeZone ?? displayTimeZone, options),
    [locale, displayTimeZone],
  );

  const formatShortDateTime = useCallback(
    (value: Date | string | number | null | undefined, timeZone?: string) =>
      formatShortDateTimeUtil(value, locale, timeZone ?? displayTimeZone),
    [locale, displayTimeZone],
  );

  const formatDateOnly = useCallback(
    (value: Date | string | number | null | undefined, timeZone?: string) =>
      formatDateOnlyUtil(value, locale, timeZone ?? displayTimeZone),
    [locale, displayTimeZone],
  );

  const formatTimeOnly = useCallback(
    (
      value: Date | string | number | null | undefined,
      options?: { includeSeconds?: boolean; showTimeZone?: boolean; timeZone?: string },
    ) => formatTimeOnlyUtil(value, locale, options?.timeZone ?? displayTimeZone, options),
    [locale, displayTimeZone],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      displayTimeZone,
      setDisplayTimeZone,
      formatDateTime,
      formatShortDateTime,
      formatDateOnly,
      formatTimeOnly,
      t: TRANSLATIONS[locale],
    }),
    [
      locale,
      setLocale,
      displayTimeZone,
      setDisplayTimeZone,
      formatDateTime,
      formatShortDateTime,
      formatDateOnly,
      formatTimeOnly,
    ],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used inside I18nProvider');
  }
  return ctx;
}
