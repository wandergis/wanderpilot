import { createContext, useContext, useMemo } from "react";
import type { ReactNode } from "react";
import { createTranslator } from "@pi-workbench/plugin-api";
import type { Locale, Translator } from "@pi-workbench/plugin-api";

interface I18nValue {
  locale: Locale;
  t: Translator;
}

const fallback: I18nValue = { locale: "en", t: createTranslator("en") };
const I18nContext = createContext<I18nValue>(fallback);

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const value = useMemo<I18nValue>(
    () => ({ locale, t: createTranslator(locale) }),
    [locale],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}

export function useT(): Translator {
  return useContext(I18nContext).t;
}
