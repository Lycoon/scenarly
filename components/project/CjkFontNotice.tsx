"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, Languages, Loader2, X } from "lucide-react";
import type { Editor } from "@tiptap/react";
import type { Transaction } from "@tiptap/pm/state";
import { useCjkFont } from "@src/context/CjkFontContext";
import { CJK_FONT_DOWNLOAD_SIZE_BYTES, formatFontSize, hasCjkCharacters } from "@src/lib/fonts/cjk-fonts";
import styles from "./ProjectWorkspace.module.css";

interface CjkFontNoticeProps {
    editors: Array<Editor | null | undefined>;
}

/** Extract only newly inserted text from a ProseMirror transaction's steps. */
function getInsertedText(transaction: Transaction): string {
    let out = "";
    for (const step of transaction.steps) {
        const slice = (step as { slice?: { content?: { size: number; textBetween: (a: number, b: number, sep?: string) => string } } }).slice;
        if (slice?.content && slice.content.size > 0) {
            out += slice.content.textBetween(0, slice.content.size, " ");
        }
    }
    return out;
}

/**
 * Subtle topbar-anchored banner prompted when the user types CJK characters
 * while the optional CJK screenplay font pack is not cached locally.
 */
export default function CjkFontNotice({ editors }: CjkFontNoticeProps) {
    const t = useTranslations("language");
    const {
        isInstalled,
        isChecking,
        isDownloading,
        downloadProgress,
        downloadError,
        isDismissed,
        installCjkFont,
        dismissPrompt,
    } = useCjkFont();

    const [hasTypedCjk, setHasTypedCjk] = useState(false);

    useEffect(() => {
        if (isInstalled || isDismissed || hasTypedCjk) return;

        const unique = [...new Set(editors.filter((ed): ed is Editor => !!ed && !ed.isDestroyed))];
        if (unique.length === 0) return;

        const onUpdate = ({ transaction }: { transaction: Transaction }) => {
            if (!transaction.docChanged) return;
            // Ignore remote CRDT sync updates so collaborators' edits don't pop a local typing prompt.
            if (transaction.getMeta("y-sync$")) return;
            const inserted = getInsertedText(transaction);
            if (hasCjkCharacters(inserted)) {
                setHasTypedCjk(true);
            }
        };

        for (const ed of unique) ed.on("update", onUpdate);
        return () => {
            for (const ed of unique) ed.off("update", onUpdate);
        };
    }, [editors, isInstalled, isDismissed, hasTypedCjk]);

    if (isChecking || isInstalled || (!hasTypedCjk && !isDownloading)) return null;
    if (isDismissed && !isDownloading) return null;

    const pct =
        downloadProgress && downloadProgress.total > 0
            ? Math.min(100, Math.round((downloadProgress.loaded / downloadProgress.total) * 100))
            : null;

    return (
        <div className={styles.cjk_notice} role="status" aria-live="polite">
            <span className={styles.cjk_notice_icon} aria-hidden>
                {isDownloading ? <Loader2 size={15} className={styles.cjk_spin} /> : <Languages size={15} />}
            </span>

            <div className={styles.cjk_notice_text}>
                <span className={styles.cjk_notice_title}>
                    {isDownloading
                        ? pct !== null
                            ? t("cjkPromptDownloadingProgress", { progress: pct })
                            : t("cjkPromptDownloading")
                        : t("cjkPromptTitle")}
                </span>
                <span className={styles.cjk_notice_desc}>
                    {downloadError
                        ? t("cjkFontError")
                        : t("cjkPromptDesc", { size: formatFontSize(CJK_FONT_DOWNLOAD_SIZE_BYTES) })}
                </span>
            </div>

            {!isDownloading && (
                <div className={styles.cjk_notice_actions}>
                    <button
                        type="button"
                        className={styles.cjk_download_btn}
                        onClick={() => void installCjkFont()}
                    >
                        <Download size={13} />
                        <span>{t("cjkPromptDownload")}</span>
                    </button>
                    <button
                        type="button"
                        className={styles.cjk_dismiss_btn}
                        onClick={dismissPrompt}
                        aria-label={t("cjkPromptDismiss")}
                        title={t("cjkPromptDismiss")}
                    >
                        <X size={14} />
                    </button>
                </div>
            )}
        </div>
    );
}
