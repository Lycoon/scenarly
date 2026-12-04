"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Globe } from "lucide-react";

import { HELP_LOCALES, HELP_LOCALE_LABELS, helpPagePath, type HelpLocale } from "@lib/help-locales";
import { HELP_UI } from "@lib/help-ui";
import styles from "./Help.module.css";

type Props = {
    locale: HelpLocale;
    currentSlug?: string;
};

/**
 * Compact language picker button + dropdown for the Help documentation pages.
 * Navigates to the same article (or Help index) in the selected language.
 */
export default function HelpLanguageSwitcher({ locale, currentSlug }: Props) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const ui = HELP_UI[locale];

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        const onPointerDown = (e: PointerEvent) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        window.addEventListener("keydown", onKey);
        document.addEventListener("pointerdown", onPointerDown);
        return () => {
            window.removeEventListener("keydown", onKey);
            document.removeEventListener("pointerdown", onPointerDown);
        };
    }, [open]);

    return (
        <div ref={wrapRef} className={styles.langSwitcher}>
            <button
                type="button"
                className={styles.langBtn}
                aria-label={ui.languageLabel}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((prev) => !prev)}
            >
                <Globe size={14} aria-hidden />
                <span>{HELP_LOCALE_LABELS[locale]}</span>
                <ChevronDown size={14} className={open ? styles.langChevronOpen : undefined} aria-hidden />
            </button>

            {open && (
                <div role="menu" aria-label={ui.languageLabel} className={styles.langMenu}>
                    {HELP_LOCALES.map((opt) => {
                        const active = opt === locale;
                        return (
                            <Link
                                key={opt}
                                href={helpPagePath(opt, currentSlug)}
                                role="menuitemradio"
                                aria-checked={active}
                                className={`${styles.langOption} ${active ? styles.langOptionActive : ""}`}
                                onClick={() => setOpen(false)}
                            >
                                <span>{HELP_LOCALE_LABELS[opt]}</span>
                                {active && <Check size={14} aria-hidden />}
                            </Link>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
