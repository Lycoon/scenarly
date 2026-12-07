"use client";

import { useContext, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { EDITOR_ZOOM_STEP, PanelType, useViewContext } from "@src/context/ViewContext";
import { ProjectContext } from "@src/context/ProjectContext";
import { UserContext } from "@src/context/UserContext";
import { useActiveEditor } from "@src/lib/editor/use-active-editor";
import { centerCaretInView, focusEditorInViewport } from "@src/lib/editor/focus-in-viewport";
import { useGlobalKeybinds, useIsPhone, useSettings } from "@src/lib/utils/hooks";
import { useSaveProject } from "@src/lib/persistence/use-save-project";
import EditorSidebarNavigation from "@components/editor/sidebar/EditorSidebarNavigation";
import EditorSidebarFormat from "@components/editor/sidebar/EditorSidebarFormat";
import ContextMenu from "@components/editor/sidebar/ContextMenu";
import SuggestionMenu, { SuggestionData } from "@components/editor/SuggestionMenu";
import { Popup } from "@components/popup/Popup";
import SplitPanelContainer from "./SplitPanelContainer";
import EditorFooter from "./EditorFooter";
import TimelinePanel from "@components/editor/timeline/TimelinePanel";
import EditorBottomBar from "@components/editor/EditorBottomBar";
import CjkFontNotice from "./CjkFontNotice";
import { CJK_FONT_CHANGED_EVENT } from "@src/lib/fonts/cjk-fonts";
import styles from "./ProjectWorkspace.module.css";
import { ChevronLeft, ChevronRight, MonitorSmartphone, Pencil } from "lucide-react";

/**
 * Ceiling on how often the shell's anchoring guard may snap the document back
 * to the top before it assumes it is fighting something and stands down. A
 * genuine caret chase resets a handful of times; a fight resets every frame.
 */
const MAX_ANCHOR_RESETS_PER_SECOND = 12;

const ProjectWorkspace = () => {
    const {
        leftSidebarOpen,
        setLeftSidebarOpen,
        rightSidebarOpen,
        setRightSidebarOpen,
        timelineOpen,
        setTimelineOpen,
        mobileEditMode,
        setMobileEditMode,
        isSplit,
        primaryPanel,
        setSecondaryPanel,
        setFocusedPanel,
        setScreenplayView,
        isEndlessScroll,
        setZoomLevel,
    } = useViewContext();
    const { editor, titlePageEditor, isReadOnly, isSessionReplaced } = useContext(ProjectContext);
    const t = useTranslations("navbar");
    const { updateIsZenMode } = useContext(UserContext);
    const isPhone = useIsPhone();
    const activeEditor = useActiveEditor();

    // ---- Global keybinds ----
    //
    // Registered here, once, for the whole project: these act on the project and
    // on the workspace, not on the document under the caret, so they must answer
    // from whichever panel is up — including the ones that hold no editor at all.
    const { settings } = useSettings();
    const saveProject = useSaveProject();

    const globalActions = useMemo(
        () => ({
            toggleFocusMode: () => updateIsZenMode((prev: boolean) => !prev),
            saveProject: () => void saveProject(),
            view: {
                // Mirrors the panel menu, which offers the split on desktop only:
                // the phone shows one panel at a time.
                toggleSplit: () => {
                    if (isPhone) return;
                    if (isSplit) {
                        setSecondaryPanel(null);
                        return;
                    }
                    // The new side defaults to a singleton view — a document
                    // needs a docId, which only the sidebar can supply.
                    const other: PanelType = primaryPanel === "screenplay" ? "title" : "screenplay";
                    setSecondaryPanel(other);
                },
                showScreenplay: () => setFocusedPanel("screenplay"),
                showTitlePage: () => setFocusedPanel("title"),
                // The card grid covers a screenplay panel rather than being one
                // of its own, so bring the screenplay up before flipping — the
                // shortcut would otherwise do nothing visible from the title page.
                toggleSceneCards: () => {
                    setFocusedPanel("screenplay");
                    setScreenplayView((prev) => (prev === "cards" ? "editor" : "cards"));
                },
                toggleTimeline: () => setTimelineOpen((prev) => !prev),
                toggleLeftSidebar: () => setLeftSidebarOpen((prev) => !prev),
                toggleRightSidebar: () => setRightSidebarOpen((prev) => !prev),
                // Gated exactly like the panel menu's stepper: the phone's two
                // view modes already are its zoom control, and endless scroll
                // reflows rather than scaling. Refusing here rather than letting
                // the level drift means the shortcut cannot leave a zoom stored
                // that nothing on screen reflects.
                zoomIn: () => {
                    if (isPhone || isEndlessScroll) return;
                    setZoomLevel((prev) => prev + EDITOR_ZOOM_STEP);
                },
                zoomOut: () => {
                    if (isPhone || isEndlessScroll) return;
                    setZoomLevel((prev) => prev - EDITOR_ZOOM_STEP);
                },
            },
        }),
        [
            updateIsZenMode,
            saveProject,
            isPhone,
            isSplit,
            primaryPanel,
            setSecondaryPanel,
            setFocusedPanel,
            setScreenplayView,
            setTimelineOpen,
            setLeftSidebarOpen,
            setRightSidebarOpen,
            isEndlessScroll,
            setZoomLevel,
        ],
    );

    useGlobalKeybinds(settings?.keybinds, globalActions);

    // iOS WKWebView anchoring guard. The app shell is pinned to the viewport
    // (100vh, overflow hidden) and only the inner editor container is meant to
    // scroll. But with the on-screen keyboard up, a contenteditable edit — most
    // reproducibly deleting/joining an empty node — can make WebKit scroll the
    // *document itself* to chase the caret. That drags the whole shell up: the
    // (relatively positioned) navbar slides off the top and the editor looks
    // unanchored. Nothing at the window level is ever supposed to scroll here, so
    // snap it straight back to the top. The listener is on window and
    // non-capturing, so it never fires for the inner container's own scroll.
    //
    // Coalesced to one reset per frame, with a breaker: resetting straight from
    // the scroll handler re-enters (the reset is itself a scroll), and anything
    // that keeps re-scrolling the document — a smooth scroll animation aimed at
    // a target it can never reach, say — turns that into an unbounded fight that
    // pins the main thread. Past a plausible rate the guard stands down for a
    // beat: a drifted shell is a cosmetic problem, a locked-up app is not.
    useEffect(() => {
        if (!isPhone) return;

        let frame: number | null = null;
        let resets = 0;
        let windowStart = 0;
        let mutedUntil = 0;

        const anchor = () => {
            if (frame !== null) return;
            frame = requestAnimationFrame(() => {
                frame = null;
                const now = performance.now();
                if (now < mutedUntil) return;
                if (window.scrollY === 0 && window.scrollX === 0) return;

                if (now - windowStart > 1000) {
                    windowStart = now;
                    resets = 0;
                }
                if (++resets > MAX_ANCHOR_RESETS_PER_SECOND) {
                    mutedUntil = now + 1000;
                    return;
                }
                window.scrollTo(0, 0);
            });
        };

        window.addEventListener("scroll", anchor, { passive: true });
        return () => {
            if (frame !== null) cancelAnimationFrame(frame);
            window.removeEventListener("scroll", anchor);
        };
    }, [isPhone]);

    // Re-run pagination geometry measurement whenever the CJK screenplay font pack is installed or removed.
    useEffect(() => {
        const refreshPagination = () => {
            for (const ed of [editor, titlePageEditor]) {
                if (!ed || ed.isDestroyed || !ed.isInitialized) continue;
                const tr = ed.state.tr;
                tr.setMeta("pageFormatUpdate", true);
                tr.setMeta("addToHistory", false);
                ed.view.dispatch(tr);
            }
        };
        window.addEventListener(CJK_FONT_CHANGED_EVENT, refreshPagination);
        return () => window.removeEventListener(CJK_FONT_CHANGED_EVENT, refreshPagination);
    }, [editor, titlePageEditor]);

    const promptEditors = useMemo(
        () => [editor, titlePageEditor, activeEditor],
        [editor, titlePageEditor, activeEditor],
    );

    // Enter edit mode and drop the caret into the reader's current editor so the
    // keyboard comes up straight away. Focus must happen SYNCHRONOUSLY inside this
    // tap gesture — iOS only raises the keyboard when focus() runs in the same
    // user-gesture turn, so we flip setEditable(true) and focus right here rather
    // than deferring to the mobileEditMode effect (which runs after this render).
    const enterEditMode = () => {
        setMobileEditMode(true);
        const editor = activeEditor;
        if (editor) {
            editor.setEditable(true);
            // Drop the caret on a character that's currently on screen rather than
            // at the old selection, so the view doesn't jump when the keyboard rises.
            focusEditorInViewport(editor);
            // Then bring that caret to the middle of what stays visible once the
            // keyboard is up, so the user can see where the focus landed.
            centerCaretInView(editor);
        }
    };

    // The pen shows on phone in reader mode, only when there's an editable text
    // editor to enter (not for viewers, not on board/statistics panels).
    const showEditFab = isPhone && !mobileEditMode && !isReadOnly && !!activeEditor;

    // On phone the sidebars slide over the editor as drawers; a backdrop dims the
    // editor and gives a tap-anywhere-to-close target.
    const drawersOpen = leftSidebarOpen || rightSidebarOpen;
    const closeSidebars = () => {
        setLeftSidebarOpen(false);
        setRightSidebarOpen(false);
    };

    const [suggestions, updateSuggestions] = useState<string[]>([]);
    const [suggestionData, updateSuggestionData] = useState<SuggestionData>({
        position: { x: 0, y: 0 },
        cursor: 0,
        cursorInNode: 0,
    });

    return (
        <div className={styles.workspace}>
            {/* Overlays */}
            <CjkFontNotice editors={promptEditors} />
            <ContextMenu />
            {suggestions.length > 0 && <SuggestionMenu suggestions={suggestions} suggestionData={suggestionData} onSelect={() => updateSuggestions([])} />}
            <Popup />

            {/* Left sidebar */}
            <EditorSidebarNavigation />

            {/* Center column: the Timeline strip sits above the split panels only,
                so it never overlaps the left/right sidebars. */}
            <div className={styles.center_column}>
                {timelineOpen && <TimelinePanel />}

                {/* Panel container */}
                <div className={styles.panel_area}>
                    <SplitPanelContainer
                        suggestions={suggestions}
                        updateSuggestions={updateSuggestions}
                        suggestionData={suggestionData}
                        updateSuggestionData={updateSuggestionData}
                    />

                    {/* Right sidebar toggle — an edge chevron on every platform */}
                    <div
                        className={`${styles.right_sidebar_toggle} ${timelineOpen ? styles.timeline_open : ""}`}
                        onClick={() => setRightSidebarOpen((prev) => !prev)}
                    >
                        {rightSidebarOpen ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
                    </div>

                    {/* Phone drawer backdrop.
                        Kept MOUNTED and faded, never conditionally rendered: on
                        iOS, when the element under a tap stops being rendered by
                        its own click handler, WebKit re-resolves its remembered
                        pointer position onto whatever now sits beneath the point
                        — the board — and then re-runs that hit-test + hover chain
                        on every subsequent layout/style change. Cards sweeping
                        under the phantom point toggled `.card:hover`'s
                        transitioned box-shadow frame after frame, freezing drags
                        and pinches at ~8fps until a tap elsewhere moved the point
                        away. A surviving backdrop keeps the point pinned to an
                        element that still exists, and is inert while hidden.

                        Unmounting is not the only way to lose that: the
                        stylesheet must not hide it either — see
                        .sidebar_backdrop_hidden. */}
                    {isPhone && (
                        <div
                            className={`${styles.sidebar_backdrop} ${drawersOpen ? "" : styles.sidebar_backdrop_hidden}`}
                            onClick={drawersOpen ? closeSidebars : undefined}
                        />
                    )}

                    {/* The user opened the project on another device. Any click or
                        key takes over, so the notice itself isn't a control. */}
                    {isSessionReplaced && (
                        <div className={styles.replaced_notice} role="status">
                            <MonitorSmartphone size={16} />
                            <span>
                                {t("openElsewhere")} · {t("openElsewhereHint")}
                            </span>
                        </div>
                    )}

                    {/* Floating page-count + view-mode bubbles */}
                    <EditorFooter />
                </div>
            </div>

            {/* Right sidebar */}
            <EditorSidebarFormat />

            {/* Touch-only bottom chrome: undo/redo, the format pill, and the
                view-mode burger, riding the on-screen keyboard when there is one. */}
            <EditorBottomBar />

            {/* Phone-only pen button: enters edit mode from the reader. Hides with
                the rest of the chrome while scrolling down through the script. */}
            {showEditFab && (
                <button
                    type="button"
                    aria-label="Edit"
                    className={styles.edit_fab}
                    onClick={enterEditMode}
                >
                    <Pencil size={22} />
                </button>
            )}
        </div>
    );
};

export default ProjectWorkspace;
