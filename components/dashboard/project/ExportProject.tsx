"use client";

import { useContext, useState, useRef, useMemo } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Download, Loader2 } from "lucide-react";
import { ProjectContext } from "@src/context/ProjectContext";
import { DashboardContext } from "@src/context/DashboardContext";
import { useCjkFont } from "@src/context/CjkFontContext";
import { CJK_FONT_DOWNLOAD_SIZE_BYTES, formatFontSize, hasCjkCharacters } from "@src/lib/fonts/cjk-fonts";
import { REVISION_COLORS } from "@src/lib/screenplay/revisions";
import { createPageChromeResolver } from "@src/lib/screenplay/extensions/pagination-extension";
import { useCookieUser, useCachedProjectInfo, useProjectIdFromUrl, useProjectMembership } from "@src/lib/utils/hooks";
import { useImportAccept } from "@src/lib/import/use-import-accept";

import sharedStyles from "./ProjectSettings.module.css";
import styles from "./ExportProject.module.css";
import optionCard from "./OptionCard.module.css";
import { importFilePopup, submitToCoveragePopup } from "@src/lib/screenplay/popup";
import { isTauri } from "@tauri-apps/api/core";
import { openExternal } from "@src/lib/utils/open-external";
import { COMMUNITY_WEB_URL } from "@src/lib/community/constants";
import { UserContext } from "@src/context/UserContext";
import { getExportAdapter } from "@src/lib/adapters/registry";
import { ExportFormat } from "@src/lib/utils/enums";
import { BaseExportOptions } from "@src/lib/adapters/screenplay-adapter";
import Dropdown, { DropdownOption } from "@components/utils/Dropdown";
import SegmentedSwap, { SegmentedOption } from "@components/utils/SegmentedSwap";
import { PDFExportOptions, RevisionExportMode } from "@src/lib/adapters/pdf/pdf-adapter";
import { ScenarlyExportOptions } from "@src/lib/adapters/scenarly/scenarly-adapter";
import { TextExportOptions } from "@src/lib/adapters/text/text-adapter";
import { importFileIntoProject } from "@src/lib/import/import-project";

/** Which pages the user wants to export — a mutually exclusive choice. */
type PageMode = "all" | "ranges" | "revisions";

/**
 * Parse a page-range string like "3-14,25-30" (or single pages "7") into a list
 * of inclusive [start, end] pairs. Whitespace is tolerated and reversed pairs
 * are normalised; malformed segments are ignored so partial typing never throws.
 */
const parsePageRanges = (input: string): Array<[number, number]> => {
    const ranges: Array<[number, number]> = [];
    for (const part of input.split(",")) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const span = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
        if (span) {
            let a = parseInt(span[1], 10);
            let b = parseInt(span[2], 10);
            if (a > b) [a, b] = [b, a];
            ranges.push([a, b]);
        } else if (/^\d+$/.test(trimmed)) {
            const n = parseInt(trimmed, 10);
            ranges.push([n, n]);
        }
    }
    return ranges;
};

const ExportProject = () => {
    const t = useTranslations("export");
    const tLang = useTranslations("language");
    const { user } = useCookieUser();
    const { setActiveTab } = useContext(DashboardContext);
    const {
        isInstalled: cjkInstalled,
        isChecking: cjkChecking,
        isDownloading: cjkDownloading,
        downloadProgress: cjkProgress,
        downloadError: cjkError,
        installCjkFont,
    } = useCjkFont();
    const importAccept = useImportAccept();
    const {
        project: membership,
        repository,
        editor,
        titlePageEditor,
        pageFormat,
        displaySceneNumbers,
                sceneHeadingSpacing,
        sceneNumberOnRight,
        contdLabel,
        moreLabel,
        showContdDialogue,
        showContdPageBreak,
    } = useContext(ProjectContext);
    const ydoc = repository?.getState();
    const userContext = useContext(UserContext);

    const projectId = useProjectIdFromUrl();
    const { title: localTitle, author: localAuthor } = useCachedProjectInfo(projectId);
    const { isLocalOnly } = useProjectMembership();

    const [format, setFormat] = useState<ExportFormat>(ExportFormat.PDF);
    const [includeWatermark, setIncludeWatermark] = useState<boolean>(false);
    const [watermarkText, setWatermarkText] = useState<string>(
        membership?.project.author || localAuthor || ""
    );
    const [includeNotes, setIncludeNotes] = useState<boolean>(false);
    const [includeTitlePage, setIncludeTitlePage] = useState<boolean>(true);
    // How production revisions are rendered into the PDF (asterisks + tinting).
    const [revisionExport, setRevisionExport] = useState<RevisionExportMode>("colored");
    // What to export — a mutually exclusive choice (radio).
    const [pageMode, setPageMode] = useState<PageMode>("all");
    const [pageRangesText, setPageRangesText] = useState<string>("");
    // Recount the exported ranges from 1 rather than keep their script numbers.
    const [renumberPages, setRenumberPages] = useState<boolean>(false);
    const [selectedRevisions, setSelectedRevisions] = useState<number[]>([]);
    const [enablePassword, setEnablePassword] = useState<boolean>(false);
    const [password, setPassword] = useState<string>("");
    const [readableExport, setReadableExport] = useState<boolean>(false);
    const [isExporting, setExporting] = useState(false);
    const [progress, setProgress] = useState(0);
    const [cjkExportBlocked, setCjkExportBlocked] = useState(false);

    // Reference for the hidden file input
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Revisions actually present in the screenplay (PDF only) — read straight
    // from the live editor DOM the revisions extension renders. Drives the
    // "Revisions" pages filter dropdown; empty when nothing has been stamped.
    const availableRevisions = useMemo<number[]>(() => {
        if (format !== ExportFormat.PDF) return [];
        const dom = editor?.view?.dom as HTMLElement | undefined;
        if (!dom) return [];
        const set = new Set<number>();
        const add = (raw: string | null) => {
            const v = parseInt(raw || "", 10);
            if (v >= 1 && v < REVISION_COLORS.length) set.add(v);
        };
        dom.querySelectorAll("[data-revision]").forEach((el) => add(el.getAttribute("data-revision")));
        dom.querySelectorAll("[data-revision-line]").forEach((el) => add(el.getAttribute("data-revision-line")));
        return Array.from(set).sort((a, b) => a - b);
    }, [editor, format]);

    // Revisions the user ticked, kept to the ones still present in the script.
    const effectiveRevisions = selectedRevisions.filter((r) => availableRevisions.includes(r));

    const toggleRevision = (index: number) =>
        setSelectedRevisions((prev) =>
            prev.includes(index) ? prev.filter((r) => r !== index) : [...prev, index],
        );

    // Switch to "revisions" mode, seeding the selection with every revision so
    // the export is never empty until the user narrows it down.
    const selectRevisionsMode = () => {
        if (availableRevisions.length === 0) return;
        setPageMode("revisions");
        if (selectedRevisions.length === 0) setSelectedRevisions(availableRevisions);
    };

    const hasCjkInExport = useMemo(() => {
        if (format !== ExportFormat.PDF) return false;
        const scriptText = editor?.state.doc.textContent ?? "";
        const titleText = includeTitlePage ? (titlePageEditor?.state.doc.textContent ?? "") : "";
        return (
            hasCjkCharacters(scriptText) ||
            hasCjkCharacters(titleText) ||
            hasCjkCharacters(contdLabel ?? "") ||
            hasCjkCharacters(moreLabel ?? "")
        );
    }, [format, editor, titlePageEditor, includeTitlePage, contdLabel, moreLabel]);

    if (!isLocalOnly && (!membership || !user)) return null;

    // --- Import Logic ---
    const handleFileImport = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;

        const confirmImport = async () => {
            try {
                await importFileIntoProject(file, projectId, editor, titlePageEditor, repository);
            } catch (error) {
                console.error("Import failed:", error);
            }
        };

        importFilePopup(userContext, confirmImport);
        event.target.value = ""; // Reset input so the same file can be selected again if needed
    };

    const cjkMissingForPdf = format === ExportFormat.PDF && !cjkChecking && !cjkInstalled && hasCjkInExport;
    const cjkDownloadPct =
        cjkProgress && cjkProgress.total > 0
            ? Math.min(100, Math.round((cjkProgress.loaded / cjkProgress.total) * 100))
            : null;

    const handleExport = async (ignoreMissingCjk = false) => {
        if (format === ExportFormat.PDF && hasCjkInExport && !cjkInstalled && !ignoreMissingCjk) {
            setCjkExportBlocked(true);
            return;
        }
        setCjkExportBlocked(false);
        setExporting(true);

        // Use membership title if available, otherwise use local title
        const projectTitle = membership?.project.title || localTitle;
        const authorEmail = user?.email || "Unknown";
        const projectAuthor = membership?.project.author || localAuthor || undefined;

        const baseOptions: BaseExportOptions = {
            title: projectTitle,
            author: authorEmail,
            projectAuthor,
            includeNotes,
            onProgress: (p) => { console.log("progress: ", p);setProgress(p) },
        };

        const adapter = getExportAdapter(format);
        if (!adapter) {
            console.error("Unsupported file type");
            return;
        }

        if (!ydoc) {
            console.error("No project state loaded");
            return;
        }

        if (format === ExportFormat.PDF) {
            // Page selection — "all" leaves it undefined (export everything).
            let pageSelection: PDFExportOptions["pageSelection"];
            if (pageMode === "ranges") {
                const ranges = parsePageRanges(pageRangesText);
                const renumber = renumberPages && editor ? createPageChromeResolver(editor) : undefined;
                if (ranges.length > 0) pageSelection = { mode: "ranges", ranges, renumber };
            } else if (pageMode === "revisions" && effectiveRevisions.length > 0) {
                pageSelection = { mode: "revisions", revisions: effectiveRevisions };
            }

            const pdfOptions: PDFExportOptions = {
                ...baseOptions,
                format: pageFormat === "A4" ? "A4" : "LETTER",
                watermarkText: includeWatermark ? (watermarkText || undefined) : undefined,
                password: enablePassword && password ? password : undefined,
                displaySceneNumbers,
                                sceneHeadingSpacing,
                sceneNumberOnRight,
                contdLabel,
                moreLabel,
                showContdDialogue,
                showContdPageBreak,
                editorElement: editor?.view?.dom,
                // Title page is omitted entirely when its toggle is off.
                titlePageElement: includeTitlePage ? titlePageEditor?.view?.dom : undefined,
                revisionExport,
                pageSelection,
            };
            await adapter.export(ydoc, pdfOptions as BaseExportOptions);
        } else if (format === ExportFormat.TEXT) {
            const textOptions: TextExportOptions = { ...baseOptions, includeTitlePage };
            await adapter.export(ydoc, textOptions as BaseExportOptions);
        } else if (format === ExportFormat.SCENARLY) {
            const scenarlyOptions: ScenarlyExportOptions = {
                ...baseOptions,
                readable: readableExport,
                projectId,
            };
            await adapter.export(ydoc, scenarlyOptions as BaseExportOptions);
        } else {
            await adapter.export(ydoc, baseOptions);
        }

        setExporting(false);
        setProgress(0);
    };

    /**
     * Community Coverage takes the same DOM-based PDF export, without the
     * watermark, password and page selection: the submission is the whole
     * script as it stands now. Rendered at confirm time inside the popup, so
     * the editor DOM is read only once the user has filled the form.
     */
    const handleSubmitToCoverage = () => {
        if (isTauri()) return openExternal(`${COMMUNITY_WEB_URL}/coverage`);
        if (!ydoc) return;
        const projectTitle = membership?.project.title || localTitle;
        const buildPdf = async () => {
            const adapter = getExportAdapter(ExportFormat.PDF);
            if (!adapter) throw new Error("PDF export unavailable");
            const pdfOptions: PDFExportOptions = {
                title: projectTitle,
                author: user?.email || "Unknown",
                projectAuthor: membership?.project.author || localAuthor || undefined,
                includeNotes: false,
                format: pageFormat === "A4" ? "A4" : "LETTER",
                displaySceneNumbers,
                sceneHeadingSpacing,
                sceneNumberOnRight,
                contdLabel,
                moreLabel,
                showContdDialogue,
                showContdPageBreak,
                editorElement: editor?.view?.dom,
                titlePageElement: includeTitlePage ? titlePageEditor?.view?.dom : undefined,
                revisionExport: "none",
            };
            return adapter.convertTo(ydoc, pdfOptions as BaseExportOptions);
        };
        submitToCoveragePopup(
            {
                projectId,
                title: projectTitle,
                logline: membership?.project.description || "",
                buildPdf,
            },
            userContext,
        );
    };

    const formatOptions: DropdownOption[] = [
        { value: ExportFormat.PDF, label: t("formatOptions.pdf") },
        { value: ExportFormat.FOUNTAIN, label: t("formatOptions.fountain") },
        { value: ExportFormat.FDX, label: t("formatOptions.fdx") },
        { value: ExportFormat.TEXT, label: t("formatOptions.text") },
        { value: ExportFormat.SCENARLY, label: t("formatOptions.scenarly") },
    ];

    const revisionExportModes: SegmentedOption<RevisionExportMode>[] = [
        { id: "colored", label: t("revisionExportOptions.colored") },
        { id: "bw", label: t("revisionExportOptions.bw") },
        { id: "none", label: t("revisionExportOptions.none") },
    ];

    const pageModes: SegmentedOption<PageMode>[] = [
        { id: "all", label: t("allPages") },
        { id: "ranges", label: t("pageRanges") },
        {
            id: "revisions",
            label: t("revisions"),
            disabled: availableRevisions.length === 0,
        },
    ];

    const handlePageModeChange = (mode: PageMode) => {
        if (mode === "revisions") selectRevisionsMode();
        else setPageMode(mode);
    };

    return (
        <div className={sharedStyles.settingsForm}>
            {/* --- Import Section --- */}
            <div className={sharedStyles.formGroup}>
                <div className={styles.sectionSeparator}>
                    <span className={sharedStyles.sectionTitle}>{t("importLabel")}</span>
                </div>

                {/* Hidden Input */}
                <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileImport}
                    accept={importAccept}
                    style={{ display: "none" }}
                />

                {/* Styled Clickable Div */}
                <div className={optionCard.optionCard} onClick={() => fileInputRef.current?.click()}>
                    {/* SVG Icon matching the visual weight of the checkboxes in other options */}
                    <div className={optionCard.checkbox} style={{ border: "none", background: "transparent" }}>
                        <svg
                            width="20"
                            height="20"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                            <polyline points="17 8 12 3 7 8" />
                            <line x1="12" y1="3" x2="12" y2="15" />
                        </svg>
                    </div>

                    <div className={optionCard.optionInfo}>
                        <span className={optionCard.optionTitle}>{t("selectFile")}</span>
                        <span className={optionCard.optionDesc}>{t("selectFileDesc")}</span>
                    </div>
                </div>
            </div>

            {/* --- Export Format Selection --- */}
            <div className={sharedStyles.formGroup}>
                <div className={styles.sectionSeparator}>
                    <span className={sharedStyles.sectionTitle}>{t("exportLabel")}</span>
                </div>
                <Dropdown
                    value={format}
                    onChange={(value) => setFormat(value as ExportFormat)}
                    options={formatOptions}
                    className={`${sharedStyles.input} ${styles.input}`}
                />
                <p className={sharedStyles.helpText}>
                    {format === ExportFormat.PDF && t("formatHelp.pdf")}
                    {format === ExportFormat.FOUNTAIN && t("formatHelp.fountain")}
                    {format === ExportFormat.FDX && t("formatHelp.fdx")}
                    {format === ExportFormat.TEXT && t("formatHelp.text")}
                    {format === ExportFormat.SCENARLY && t("formatHelp.scenarly")}
                </p>
            </div>

            {/* --- Include Section --- */}
            <div className={sharedStyles.formGroup}>
                <span className={sharedStyles.sectionTitle}>{t("includeLabel")}</span>

                <div className={styles.includeGrid}>
                    {/* Notes */}
                    <div
                        className={`${optionCard.optionCard} ${styles.includeCard} ${includeNotes ? optionCard.active : ""}`}
                        onClick={() => setIncludeNotes(!includeNotes)}
                    >
                        <div className={optionCard.checkbox}>
                            {includeNotes && <div className={optionCard.checkInner} />}
                        </div>
                        <span className={optionCard.optionTitle}>{t("notes")}</span>
                    </div>

                    {/* Only the formats that lay out a title page of their own. */}
                    {(format === ExportFormat.PDF || format === ExportFormat.TEXT) && (
                        <div
                            className={`${optionCard.optionCard} ${styles.includeCard} ${includeTitlePage ? optionCard.active : ""}`}
                            onClick={() => setIncludeTitlePage(!includeTitlePage)}
                        >
                            <div className={optionCard.checkbox}>
                                {includeTitlePage && <div className={optionCard.checkInner} />}
                            </div>
                            <span className={optionCard.optionTitle}>{t("titlePage")}</span>
                        </div>
                    )}
                </div>
            </div>

            {/* --- Readable JSON (Scenarly only) --- */}
            {format === ExportFormat.SCENARLY && (
                <div className={styles.options}>
                    <div
                        className={`${optionCard.optionCard} ${readableExport ? optionCard.active : ""}`}
                        onClick={() => setReadableExport(!readableExport)}
                    >
                        <div className={optionCard.checkbox}>
                            {readableExport && <div className={optionCard.checkInner} />}
                        </div>
                        <div className={optionCard.optionInfo}>
                            <span className={optionCard.optionTitle}>{t("readable")}</span>
                            <span className={optionCard.optionDesc}>{t("readableDesc")}</span>
                        </div>
                    </div>
                </div>
            )}

            {/* --- Security (PDF only): watermark + password --- */}
            {format === ExportFormat.PDF && (
                <div className={sharedStyles.formGroup}>
                    <span className={sharedStyles.sectionTitle}>{t("securityLabel")}</span>

                    <div className={styles.options}>
                        {/* Watermark */}
                        <div
                            className={`${optionCard.optionCard} ${optionCard.optionCardExpandable} ${
                                includeWatermark ? optionCard.active : ""
                            }`}
                            onClick={() => setIncludeWatermark(!includeWatermark)}
                        >
                            <div className={optionCard.optionRow}>
                                <div className={optionCard.checkbox}>
                                    {includeWatermark && <div className={optionCard.checkInner} />}
                                </div>
                                <div className={optionCard.optionInfo}>
                                    <span className={optionCard.optionTitle}>{t("watermark")}</span>
                                    <span className={optionCard.optionDesc}>{t("watermarkDesc")}</span>
                                </div>
                            </div>
                            {includeWatermark && (
                                <input
                                    value={watermarkText}
                                    onChange={(e) => setWatermarkText(e.target.value)}
                                    placeholder={t("watermarkPlaceholder")}
                                    className={`${sharedStyles.input} ${styles.passwordInput}`}
                                    onClick={(e) => e.stopPropagation()}
                                />
                            )}
                        </div>

                        {/* Password protection */}
                        <div
                            className={`${optionCard.optionCard} ${optionCard.optionCardExpandable} ${
                                enablePassword ? optionCard.active : ""
                            }`}
                            onClick={() => setEnablePassword(!enablePassword)}
                        >
                            <div className={optionCard.optionRow}>
                                <div className={optionCard.checkbox}>
                                    {enablePassword && <div className={optionCard.checkInner} />}
                                </div>
                                <div className={optionCard.optionInfo}>
                                    <span className={optionCard.optionTitle}>{t("passwordProtection")}</span>
                                    <span className={optionCard.optionDesc}>{t("passwordProtectionDesc")}</span>
                                </div>
                            </div>
                            {enablePassword && (
                                <input
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    placeholder={t("passwordPlaceholder")}
                                    className={`${sharedStyles.input} ${styles.passwordInput}`}
                                    onClick={(e) => e.stopPropagation()}
                                />
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* --- Pages to export (PDF only): inline mode swap + active mode config --- */}
            {format === ExportFormat.PDF && (
                <div className={sharedStyles.formGroup}>
                    <span className={sharedStyles.sectionTitle}>{t("pageSelectionLabel")}</span>

                    <SegmentedSwap
                        options={pageModes}
                        value={pageMode}
                        onChange={handlePageModeChange}
                        ariaLabel={t("pageSelectionLabel")}
                    />

                    {pageMode === "ranges" && (
                        <div className={styles.pageModeConfig}>
                            <input
                                value={pageRangesText}
                                onChange={(e) => setPageRangesText(e.target.value)}
                                placeholder={t("pageRangesPlaceholder")}
                                className={sharedStyles.input}
                            />
                            <div
                                className={`${optionCard.optionCard} ${renumberPages ? optionCard.active : ""}`}
                                onClick={() => setRenumberPages(!renumberPages)}
                            >
                                <div className={optionCard.checkbox}>
                                    {renumberPages && <div className={optionCard.checkInner} />}
                                </div>
                                <div className={optionCard.optionInfo}>
                                    <span className={optionCard.optionTitle}>{t("renumberPages")}</span>
                                    <span className={optionCard.optionDesc}>{t("renumberPagesDesc")}</span>
                                </div>
                            </div>
                        </div>
                    )}

                    {pageMode === "revisions" && availableRevisions.length > 0 && (
                        <div className={styles.revisionChips}>
                            {availableRevisions.map((i) => {
                                const on = selectedRevisions.includes(i);
                                return (
                                    <button
                                        type="button"
                                        key={i}
                                        className={`${styles.revisionChip} ${on ? styles.revisionChipActive : ""}`}
                                        style={on ? { borderColor: REVISION_COLORS[i].value } : undefined}
                                        onClick={() => toggleRevision(i)}
                                    >
                                        <span
                                            className={styles.revisionDot}
                                            style={{ backgroundColor: REVISION_COLORS[i].value }}
                                        />
                                        {REVISION_COLORS[i].name}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* --- Revision rendering (PDF only): coloured / black & white / none. --- */}
            {format === ExportFormat.PDF && (
                <div className={sharedStyles.formGroup}>
                    <span className={sharedStyles.sectionTitle}>{t("revisionExportLabel")}</span>
                    <SegmentedSwap
                        options={revisionExportModes}
                        value={revisionExport}
                        onChange={setRevisionExport}
                        ariaLabel={t("revisionExportLabel")}
                    />
                </div>
            )}

            {/* --- Community: submit the script to Coverage for peer reviews. --- */}
            {!isLocalOnly && (
                <div className={sharedStyles.formGroup}>
                    <div className={styles.sectionSeparator}>
                        <span className={sharedStyles.sectionTitle}>{t("communityLabel")}</span>
                    </div>
                    <div className={optionCard.optionCard} onClick={handleSubmitToCoverage}>
                        <div className={optionCard.optionInfo}>
                            <span className={optionCard.optionTitle}>{t("submitToCoverage")}</span>
                            <span className={optionCard.optionDesc}>
                                {isTauri() ? t("submitToCoverageDescDesktop") : t("submitToCoverageDesc")}
                            </span>
                        </div>
                    </div>
                </div>
            )}

            <div className={styles.exportFooter}>
                {cjkMissingForPdf && (
                    <div className={styles.cjkWarningCard} role="alert">
                        <div className={styles.cjkWarningHeader}>
                            <AlertTriangle size={16} className={styles.cjkWarningIcon} />
                            <div className={styles.cjkWarningCopy}>
                                <span className={styles.cjkWarningTitle}>{t("cjkMissingTitle")}</span>
                                <span className={styles.cjkWarningDesc}>
                                    {cjkExportBlocked
                                        ? t("cjkMissingBlockedDesc")
                                        : t("cjkMissingDesc", { size: formatFontSize(CJK_FONT_DOWNLOAD_SIZE_BYTES) })}
                                </span>
                            </div>
                        </div>
                        {cjkError && <span className={styles.cjkWarningError}>{tLang("cjkFontError")}</span>}
                        <div className={styles.cjkWarningActions}>
                            <button
                                type="button"
                                className={styles.cjkWarningBtnPrimary}
                                disabled={cjkDownloading}
                                onClick={() => void installCjkFont()}
                            >
                                {cjkDownloading ? (
                                    <>
                                        <Loader2 size={14} className={styles.cjkSpin} />
                                        <span>
                                            {cjkDownloadPct !== null
                                                ? tLang("cjkPromptDownloadingProgress", { progress: cjkDownloadPct })
                                                : tLang("cjkPromptDownloading")}
                                        </span>
                                    </>
                                ) : (
                                    <>
                                        <Download size={14} />
                                        <span>{t("cjkMissingDownload")}</span>
                                    </>
                                )}
                            </button>
                            <button
                                type="button"
                                className={styles.cjkWarningBtnSecondary}
                                onClick={() => setActiveTab("Language", { section: "fonts" })}
                            >
                                {t("cjkMissingOpenLanguage")}
                            </button>
                            {cjkExportBlocked && (
                                <button
                                    type="button"
                                    className={styles.cjkWarningBtnSecondary}
                                    onClick={() => void handleExport(true)}
                                >
                                    {t("cjkMissingExportAnyway")}
                                </button>
                            )}
                        </div>
                    </div>
                )}

                <div className={styles.exportActions}>
                    <button onClick={() => void handleExport()} disabled={isExporting} className={`${sharedStyles.formBtn}`}>
                        {isExporting
                            ? (progress > 0 ? t("exportingProgress", { progress: Math.round(progress) }) : t("exporting"))
                            : t("exportBtn")}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default ExportProject;
