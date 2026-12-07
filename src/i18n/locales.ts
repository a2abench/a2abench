import type { LocaleCode } from "../../packages/core/src/types";
import arMessages from "./messages/ar.json";
import deMessages from "./messages/de.json";
import enMessages from "./messages/en.json";
import frMessages from "./messages/fr.json";
import jaMessages from "./messages/ja.json";
import koMessages from "./messages/ko.json";
import ptMessages from "./messages/pt.json";
import zhMessages from "./messages/zh.json";

export type { LocaleCode };

export interface LocaleMeta {
  code: LocaleCode;
  nativeName: string;
  englishName: string;
  dir: "ltr" | "rtl";
  htmlLang: string;
  shortLabel: string;
}

export type Messages = typeof enMessages;

export const DEFAULT_LOCALE: LocaleCode = "en";

export const LOCALES: readonly LocaleMeta[] = [
  {
    code: "en",
    nativeName: "English",
    englishName: "English",
    dir: "ltr",
    htmlLang: "en",
    shortLabel: "EN",
  },
  {
    code: "de",
    nativeName: "Deutsch",
    englishName: "German",
    dir: "ltr",
    htmlLang: "de",
    shortLabel: "DE",
  },
  {
    code: "fr",
    nativeName: "Français",
    englishName: "French",
    dir: "ltr",
    htmlLang: "fr",
    shortLabel: "FR",
  },
  {
    code: "ja",
    nativeName: "日本語",
    englishName: "Japanese",
    dir: "ltr",
    htmlLang: "ja",
    shortLabel: "JA",
  },
  {
    code: "ko",
    nativeName: "한국어",
    englishName: "Korean",
    dir: "ltr",
    htmlLang: "ko",
    shortLabel: "KO",
  },
  {
    code: "zh",
    nativeName: "简体中文",
    englishName: "Chinese (Simplified)",
    dir: "ltr",
    htmlLang: "zh-CN",
    shortLabel: "ZH",
  },
  {
    code: "pt",
    nativeName: "Português",
    englishName: "Portuguese",
    dir: "ltr",
    htmlLang: "pt",
    shortLabel: "PT",
  },
  {
    code: "ar",
    nativeName: "العربية",
    englishName: "Arabic",
    dir: "rtl",
    htmlLang: "ar",
    shortLabel: "AR",
  },
] as const;

export const LOCALE_CODES: readonly LocaleCode[] = LOCALES.map((item) => item.code);

const LOCALE_META_MAP: Record<LocaleCode, LocaleMeta> = LOCALES.reduce(
  (acc, item) => {
    acc[item.code] = item;
    return acc;
  },
  {} as Record<LocaleCode, LocaleMeta>
);

const LOCALE_CODE_SET = new Set<string>(LOCALE_CODES);

const MESSAGES_BY_LOCALE: Record<LocaleCode, Messages> = {
  en: enMessages,
  de: deMessages,
  fr: frMessages,
  ja: jaMessages,
  ko: koMessages,
  zh: zhMessages,
  pt: ptMessages,
  ar: arMessages,
};

const LEADING_LOCALE_REGEX = /^\/(?:en|de|fr|ja|ko|zh|pt|ar)(?=\/|$)/;

export function isValidLocale(code: string): code is LocaleCode {
  return LOCALE_CODE_SET.has(code);
}

export function getLocaleMeta(code: LocaleCode): LocaleMeta {
  return LOCALE_META_MAP[code] ?? LOCALE_META_MAP[DEFAULT_LOCALE];
}

export function getMessages(code: LocaleCode): Messages {
  return MESSAGES_BY_LOCALE[code] ?? enMessages;
}

export function localizePath(locale: LocaleCode, path: string): string {
  const safeLocale: LocaleCode = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
  if (!path) {
    return `/${safeLocale}`;
  }
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const queryIdx = path.indexOf("?");
  const hashIdx = path.indexOf("#");
  let splitIdx = -1;
  if (queryIdx !== -1 && hashIdx !== -1) {
    splitIdx = Math.min(queryIdx, hashIdx);
  } else if (queryIdx !== -1) {
    splitIdx = queryIdx;
  } else if (hashIdx !== -1) {
    splitIdx = hashIdx;
  }

  const rawPathname = splitIdx === -1 ? path : path.slice(0, splitIdx);
  const suffix = splitIdx === -1 ? "" : path.slice(splitIdx);

  const normalized = rawPathname.startsWith("/") ? rawPathname : `/${rawPathname}`;
  const withoutLocale = normalized.replace(LEADING_LOCALE_REGEX, "");
  const trimmed = withoutLocale.replace(/\/+$/, "");

  return `/${safeLocale}${trimmed}${suffix}`;
}

export function detectPreferredLocale(acceptLanguage: string | null): LocaleCode {
  if (!acceptLanguage || !acceptLanguage.trim()) {
    return DEFAULT_LOCALE;
  }

  const ranked = acceptLanguage
    .split(",")
    .map((entry, index) => {
      const parts = entry.trim().split(";");
      const rawTag = (parts[0] ?? "").trim().toLowerCase();
      let q = 1;
      for (let i = 1; i < parts.length; i += 1) {
        const param = (parts[i] ?? "").trim().toLowerCase();
        if (param.startsWith("q=")) {
          const parsedQ = Number.parseFloat(param.slice(2));
          if (Number.isFinite(parsedQ)) {
            q = parsedQ;
          }
        }
      }
      return { rawTag, q, index };
    })
    .filter((item) => item.rawTag.length > 0 && item.q > 0)
    .sort((a, b) => (b.q !== a.q ? b.q - a.q : a.index - b.index));

  for (const { rawTag } of ranked) {
    if (isValidLocale(rawTag)) {
      return rawTag;
    }
    const primarySubtag = rawTag.split("-")[0] ?? "";
    if (isValidLocale(primarySubtag)) {
      return primarySubtag;
    }
  }

  return DEFAULT_LOCALE;
}
