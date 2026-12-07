"use client";

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
    CJK_FONT_CHANGED_EVENT,
    downloadAndInstallCjkFont,
    getCjkFontCacheStatus,
    registerCjkFontFaces,
    removeCjkFont,
} from "@src/lib/fonts/cjk-fonts";

async function ensurePersistentStorage(): Promise<void> {
    try {
        if (typeof navigator !== "undefined" && navigator.storage?.persist && !(await navigator.storage.persisted())) {
            await navigator.storage.persist();
        }
    } catch {
        /* ignore */
    }
}

const DISMISSED_KEY = "scenarly-cjk-font-prompt-dismissed";

export interface CjkFontContextValue {
    isInstalled: boolean;
    isChecking: boolean;
    installedSize: number;
    isDownloading: boolean;
    downloadProgress: { loaded: number; total: number } | null;
    downloadError: string | null;
    isDismissed: boolean;
    installCjkFont: () => Promise<boolean>;
    uninstallCjkFont: () => Promise<void>;
    dismissPrompt: () => void;
}

const CjkFontContext = createContext<CjkFontContextValue>({
    isInstalled: false,
    isChecking: true,
    installedSize: 0,
    isDownloading: false,
    downloadProgress: null,
    downloadError: null,
    isDismissed: false,
    installCjkFont: async () => false,
    uninstallCjkFont: async () => {},
    dismissPrompt: () => {},
});

export function CjkFontProvider({ children }: { children: ReactNode }) {
    const [isInstalled, setIsInstalled] = useState(false);
    const [isChecking, setIsChecking] = useState(true);
    const [installedSize, setInstalledSize] = useState(0);
    const [isDownloading, setIsDownloading] = useState(false);
    const [downloadProgress, setDownloadProgress] = useState<{ loaded: number; total: number } | null>(null);
    const [downloadError, setDownloadError] = useState<string | null>(null);
    const [isDismissed, setIsDismissed] = useState<boolean>(() => {
        if (typeof window === "undefined") return false;
        return window.localStorage.getItem(DISMISSED_KEY) === "true";
    });
    const inFlightRef = useRef<Promise<boolean> | null>(null);

    useEffect(() => {
        if (typeof window === "undefined") return;
        let cancelled = false;
        (async () => {
            try {
                const status = await getCjkFontCacheStatus();
                if (cancelled) return;
                if (status.installed) {
                    await registerCjkFontFaces();
                    if (cancelled) return;
                    setIsInstalled(true);
                    setInstalledSize(status.totalSize);
                    window.dispatchEvent(new CustomEvent(CJK_FONT_CHANGED_EVENT));
                }
            } catch (err) {
                console.error("[CjkFont] Failed to inspect cached fonts:", err);
            } finally {
                if (!cancelled) setIsChecking(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    const installCjkFont = useCallback(async (): Promise<boolean> => {
        if (inFlightRef.current) return inFlightRef.current;

        const job = (async () => {
            setIsDownloading(true);
            setDownloadProgress({ loaded: 0, total: 0 });
            setDownloadError(null);
            try {
                void ensurePersistentStorage();
                const totalSize = await downloadAndInstallCjkFont((loaded, total) => {
                    setDownloadProgress({ loaded, total });
                });
                setIsInstalled(true);
                setInstalledSize(totalSize);
                setIsDismissed(false);
                if (typeof window !== "undefined") {
                    window.localStorage.removeItem(DISMISSED_KEY);
                    window.dispatchEvent(new CustomEvent(CJK_FONT_CHANGED_EVENT));
                }
                return true;
            } catch (err) {
                console.warn("[CjkFont] Download failed:", err);
                setDownloadError(err instanceof Error ? err.message : "Download failed");
                return false;
            } finally {
                setIsDownloading(false);
                setDownloadProgress(null);
                inFlightRef.current = null;
            }
        })();

        inFlightRef.current = job;
        return job;
    }, []);

    const uninstallCjkFont = useCallback(async () => {
        await removeCjkFont();
        setIsInstalled(false);
        setInstalledSize(0);
        if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent(CJK_FONT_CHANGED_EVENT));
        }
    }, []);

    const dismissPrompt = useCallback(() => {
        setIsDismissed(true);
        if (typeof window !== "undefined") {
            window.localStorage.setItem(DISMISSED_KEY, "true");
        }
    }, []);

    const value = useMemo(
        () => ({
            isInstalled,
            isChecking,
            installedSize,
            isDownloading,
            downloadProgress,
            downloadError,
            isDismissed,
            installCjkFont,
            uninstallCjkFont,
            dismissPrompt,
        }),
        [
            isInstalled,
            isChecking,
            installedSize,
            isDownloading,
            downloadProgress,
            downloadError,
            isDismissed,
            installCjkFont,
            uninstallCjkFont,
            dismissPrompt,
        ],
    );

    return <CjkFontContext.Provider value={value}>{children}</CjkFontContext.Provider>;
}

export const useCjkFont = () => useContext(CjkFontContext);
