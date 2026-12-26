"use client";

import { createContext, ReactNode, useCallback, useContext, useMemo, useSyncExternalStore } from "react";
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

const listeners = new Set<() => void>();

function readStoredLocale(): UserLanguage {
    try {
        const stored = window.localStorage.getItem(LOCALE_KEY) as UserLanguage | null;
        return stored && stored in MESSAGES ? stored : DEFAULT_LOCALE;
    } catch {
        return DEFAULT_LOCALE;
    }
}

function subscribeLocale(onStoreChange: () => void) {
    listeners.add(onStoreChange);
    const onStorage = (e: StorageEvent) => {
        if (e.key === LOCALE_KEY || e.key === null) onStoreChange();
    };
    window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(onStoreChange);
        window.removeEventListener("storage", onStorage);
    };
}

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
    // Always hydrate with DEFAULT_LOCALE to match SSR output, then immediately
    // switch to the stored localStorage locale without triggering a mismatch.
    const locale = useSyncExternalStore(subscribeLocale, readStoredLocale, () => DEFAULT_LOCALE);

    const setLanguage = useCallback((lang: UserLanguage) => {
        if (lang === readStoredLocale()) return;
        try {
            window.localStorage.setItem(LOCALE_KEY, lang);
        } catch {
            return;
        }
        listeners.forEach((listener) => listener());
    }, []);

    const value = useMemo(
        () => ({ locale, messages: MESSAGES[locale], setLanguage }),
        [locale, setLanguage],
    );

    return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
    return useContext(LocaleContext);
}
