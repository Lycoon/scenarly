export const HELP_LOCALES = ["en", "fr", "es", "pt", "de", "nl", "pl", "it", "tr", "ja", "ko", "zh", "zh-TW", "hi"] as const;
export type HelpLocale = (typeof HELP_LOCALES)[number];

export const HELP_LOCALE_LABELS: Record<HelpLocale, string> = {
    en: "English",
    fr: "Français",
    es: "Español",
    pt: "Português",
    de: "Deutsch",
    nl: "Nederlands",
    pl: "Polski",
    it: "Italiano",
    tr: "Türkçe",
    ja: "日本語",
    ko: "한국어",
    zh: "简体中文",
    "zh-TW": "繁體中文",
    hi: "हिन्दी",
};

export const isHelpLocale = (value: string): value is HelpLocale =>
    (HELP_LOCALES as readonly string[]).includes(value);

export const helpBasePath = (locale: HelpLocale): string => (locale === "en" ? "/help" : `/help/${locale}`);

export const helpPagePath = (locale: HelpLocale, slug?: string): string =>
    slug ? `${helpBasePath(locale)}/${slug}` : helpBasePath(locale);
