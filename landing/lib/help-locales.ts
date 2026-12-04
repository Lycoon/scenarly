export const HELP_LOCALES = ["en", "fr", "es"] as const;
export type HelpLocale = (typeof HELP_LOCALES)[number];

export const HELP_LOCALE_LABELS: Record<HelpLocale, string> = {
    en: "English",
    fr: "Français",
    es: "Español",
};

export const isHelpLocale = (value: string): value is HelpLocale =>
    (HELP_LOCALES as readonly string[]).includes(value);

export const helpBasePath = (locale: HelpLocale): string => (locale === "en" ? "/help" : `/help/${locale}`);

export const helpPagePath = (locale: HelpLocale, slug?: string): string =>
    slug ? `${helpBasePath(locale)}/${slug}` : helpBasePath(locale);
