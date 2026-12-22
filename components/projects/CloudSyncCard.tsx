"use client";

import { useCallback, useContext, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { ArrowRight, Cloud, X } from "lucide-react";
import { DashboardContext } from "@src/context/DashboardContext";
import { useLocale } from "@src/context/LocaleContext";
import { useCookieUser } from "@src/lib/utils/hooks";

import styles from "./CloudSyncCard.module.css";

const DISMISS_STORAGE_KEY = "scenarly:sync-hint-dismissed";

let dismissedSnapshot: boolean | null = null;
const dismissedListeners = new Set<() => void>();

const getDismissedSnapshot = (): boolean => {
    if (dismissedSnapshot !== null) return dismissedSnapshot;
    let value = false;
    try {
        value = window.localStorage.getItem(DISMISS_STORAGE_KEY) === "true";
    } catch {
        /* localStorage unavailable — default to showing the card. */
    }
    dismissedSnapshot = value;
    return value;
};

const getServerDismissedSnapshot = () => true;

const subscribeDismissed = (listener: () => void) => {
    dismissedListeners.add(listener);
    return () => {
        dismissedListeners.delete(listener);
    };
};

interface CloudSyncCardProps {
    inline?: boolean;
}

const CloudSyncCard = ({ inline = false }: CloudSyncCardProps) => {
    const t = useTranslations("projects.syncCard");
    const { locale } = useLocale();
    const { openDashboard } = useContext(DashboardContext);
    const { user } = useCookieUser();
    const isDismissed = useSyncExternalStore(
        subscribeDismissed,
        getDismissedSnapshot,
        getServerDismissedSnapshot,
    );

    const handleDismiss = useCallback(() => {
        dismissedSnapshot = true;
        try {
            window.localStorage.setItem(DISMISS_STORAGE_KEY, "true");
        } catch {
            /* Still hide for the current session. */
        }
        for (const listener of dismissedListeners) listener();
    }, []);

    const handleOpen = useCallback(() => {
        openDashboard(user ? "Subscription" : "Auth");
    }, [openDashboard, user]);

    if (isDismissed) return null;

    return (
        <aside
            className={`${styles.card} ${inline ? styles.inline : styles.floating}`}
            lang={locale}
            aria-label={t("title")}
        >
            <button
                type="button"
                className={styles.dismiss}
                onClick={handleDismiss}
                aria-label={t("dismiss")}
                title={t("dismiss")}
            >
                <X size={14} />
            </button>

            <div className={styles.header}>
                <div className={styles.icon_tile} aria-hidden="true">
                    <Cloud size={15} />
                </div>
                <p className={styles.title}>{t("title")}</p>
            </div>

            <p className={styles.description}>{t("description")}</p>

            <button type="button" className={styles.cta} onClick={handleOpen}>
                <span>{t("cta")}</span>
                <ArrowRight size={14} />
            </button>
        </aside>
    );
};

export default CloudSyncCard;
