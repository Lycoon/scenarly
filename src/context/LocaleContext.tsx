"use client";

import { createContext, ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { UserLanguage } from "@src/lib/utils/types";

import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";
import frMessages from "../../messages/fr.json";
import zhMessages from "../../messages/zh.json";
import zhTwMessages from "../../messages/zh-TW.json";
import koMessages from "../../messages/ko.json";
import jaMessages from "../../messages/ja.json";
import deMessages from "../../messages/de.json";
import plMessages from "../../messages/pl.json";
import itMessages from "../../messages/it.json";
import nlMessages from "../../messages/nl.json";
import ptMessages from "../../messages/pt.json";
import trMessages from "../../messages/tr.json";
import hiMessages from "../../messages/hi.json";

const LOCALE_KEY = "scenarly-locale";
const DEFAULT_LOCALE: UserLanguage = "en";
const MESSAGES: Record<UserLanguage, typeof enMessages> = {
    en: enMessages,
    es: esMessages,
    fr: frMessages,
    de: deMessages,
    it: itMessages,
    nl: nlMessages,
    pt: ptMessages,
    pl: plMessages,
    tr: trMessages,
    zh: zhMessages,
    "zh-TW": zhTwMessages,
    ko: koMessages,
    ja: jaMessages,
    hi: hiMessages,
};

interface LocaleContextValue {
    locale: UserLanguage;
    messages: typeof enMessages;
    setLanguage: (lang: UserLanguage) => void;
}

const LocaleContext = createContext<LocaleContextValue>({
    locale: DEFAULT_LOCALE,
    messages: enMessages,
    setLanguage: () => {},
});

export function LocaleContextProvider({ children }: { children: ReactNode }) {
    const [locale, setLocale] = useState<UserLanguage>(() => {
        if (typeof window === "undefined") return DEFAULT_LOCALE;
        const stored = window.localStorage.getItem(LOCALE_KEY) as UserLanguage | null;
        return stored && stored in MESSAGES ? stored : DEFAULT_LOCALE;
    });

    const setLanguage = useCallback(
        (lang: UserLanguage) => {
            if (lang === locale) return;
            setLocale(lang);
            window.localStorage.setItem(LOCALE_KEY, lang);
        },
        [locale],
    );

    const value = useMemo(
        () => ({ locale, messages: MESSAGES[locale], setLanguage }),
        [locale, setLanguage],
    );

    return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
    return useContext(LocaleContext);
}
