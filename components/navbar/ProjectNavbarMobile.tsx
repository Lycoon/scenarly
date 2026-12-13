"use client";

import { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import {
    ArrowLeft,
    BarChart2,
    Check,
    ChevronRight,
    History,
    Lock,
    Menu,
    MessagesSquare,
    Mic,
} from "lucide-react";

import { ProjectContext } from "@src/context/ProjectContext";
import { useViewContext } from "@src/context/ViewContext";
import { useActiveEditor } from "@src/lib/editor/use-active-editor";
import { getDictationLanguage, useDictation } from "@src/lib/editor/use-dictation";
import { uploadToCloudPopup } from "@src/lib/screenplay/popup";
import { usePagePanLock } from "@src/lib/utils/hooks";
import { join } from "@src/lib/utils/misc";

import { useProjectNavbar } from "./useProjectNavbar";
import { HistoryControls, MobileSaveTargets } from "./ProjectNavbarShared";
import ProjectNavbarMobileMenu from "./ProjectNavbarMobileMenu";
import SavesPanel from "./SavesPanel";
import ProductionPanel from "./ProductionPanel";
import DialogueTunerPanel from "./DialogueTunerPanel";
import ScreenplaySearch from "./ScreenplaySearch";
import AnalyticsModal from "@components/analytics/AnalyticsModal";
import DashboardNavList from "@components/dashboard/DashboardNavList";

import navbar from "./ProjectNavbar.module.css";
import mobileMenu from "./ProjectNavbarMobileMenu.module.css";
import navBtn from "@components/utils/NavbarIconButton.module.css";

// Stable no-op subscribe for the mount gate below: the client/server snapshot is
// fixed after hydration, so there is no external store to subscribe to.
const emptySubscribe = () => () => {};

/** The tool sheets that drop below the bar — one open at a time. */
type ToolPanel = "saves" | "production" | "tuner";

/**
 * Phone project navbar: a slim two-cluster bar (edit-mode controls + search/burger)
 * whose burger opens the full menu that the desktop spreads across the bar and the
 * dashboard sidebar. Shared project state (title, sign-out, dashboard menu) comes
 * from {@link useProjectNavbar}; the desktop layout lives in [ProjectNavbar].
 */
const ProjectNavbarMobile = () => {
    const t = useTranslations("navbar");

    const {
        closeDashboard,
        isDashboardOpen,
        mobileMenuOpen,
        setMobileMenuOpen,
        swapDrawerScreen,
        membership,
        userCtx,
        canUploadToCloud,
        dashboardMenu,
        projectId,
        isInProject,
        hasCloudPlan,
        projectTitle,
        onTitleChange,
        onTitleBlur,
        backToProjects,
        onSignedOut,
    } = useProjectNavbar();

    const { setLeftSidebarOpen, setRightSidebarOpen, chromeHidden, mobileEditMode, setMobileEditMode } =
        useViewContext();
    const activeEditor = useActiveEditor();

    // Production, the dialogue tuner and search all act on screenplay text, so
    // they only belong on a panel that has a text editor behind it — not on a
    // board canvas or the statistics view. Phone is single-panel, so the active
    // editor being null is exactly "the open view has no text" (same test as the
    // pen FAB in [ProjectWorkspace]). Saves and analytics stay: both are
    // project-wide.
    const isEditorView = !!activeEditor;

    // The screenplay tools (saves/production/tuner) open one at a time as a
    // sheet below the bar; analytics is a full modal. Kept as a single value so
    // tapping one tool icon replaces whatever sheet was open.
    const [activePanel, setActivePanel] = useState<null | ToolPanel>(null);
    const [isAnalyticsOpen, setIsAnalyticsOpen] = useState(false);

    // The cluster is folded away behind a chevron by default, as on the desktop
    // bar — in reader mode it is four review-time icons sitting permanently over
    // the page, and the phone bar is the one that can least afford them.
    const [isToolsOpen, setIsToolsOpen] = useState(false);

    // Folding closes whatever sheet is up: its trigger is about to be clipped
    // away, so re-tapping to dismiss would no longer be possible (the same
    // stranding the board-canvas cleanup below avoids). The panels' own
    // outside-click has usually beaten us to it on mousedown, but that is their
    // behaviour to have, not a guarantee this fold should rest on.
    const toggleTools = () => {
        if (isToolsOpen) setActivePanel(null);
        setIsToolsOpen(!isToolsOpen);
    };

    // The tool sheets are portaled to <body> (see below) — gate on mount so the
    // server and first client render agree, as `document` is client-only. Uses
    // useSyncExternalStore (server snapshot false, client true) rather than a
    // setState-in-effect, so flipping to mounted doesn't trigger a cascading render.
    const mounted = useSyncExternalStore(
        emptySubscribe,
        () => true,
        () => false,
    );

    // Each sheet's trigger, handed to the sheet so its outside-press dismissal
    // treats it as part of the panel (see useDismissOnOutsidePress). Without that
    // the tap meant to close a sheet closed it on mousedown and the click below
    // re-opened it, so a sheet could only ever be dismissed by tapping elsewhere.
    const savesBtnRef = useRef<HTMLDivElement>(null);
    const productionBtnRef = useRef<HTMLDivElement>(null);
    const tunerBtnRef = useRef<HTMLDivElement>(null);

    // Opening a tool sheet closes the side drawers and the burger menu so it
    // surfaces cleanly on top; tapping the same icon again dismisses it — this
    // toggle is now the only thing that decides that, the sheet's own dismissal
    // having stepped aside for its trigger. Mirrors the desktop bar's toggles.
    const toggleTool = (panel: ToolPanel) => {
        const next = activePanel === panel ? null : panel;
        if (next) {
            setLeftSidebarOpen(false);
            setRightSidebarOpen(false);
            setMobileMenuOpen(false);
        }
        setActivePanel(next);
    };

    // Search is an overlay panel like the tool sheets, so it dismisses the same
    // things they do — a drawer left open behind it can't be reached or closed.
    const closeDrawersForOverlay = () => {
        setLeftSidebarOpen(false);
        setRightSidebarOpen(false);
        setMobileMenuOpen(false);
    };

    const openAnalytics = () => {
        setActivePanel(null);
        setLeftSidebarOpen(false);
        setRightSidebarOpen(false);
        setMobileMenuOpen(false);
        setIsAnalyticsOpen(true);
    };

    // Opening a board while one of the text-only sheets is up would leave it
    // stranded — its trigger has just left the bar, so re-tapping to dismiss is no
    // longer possible. Close it with the buttons.
    if (!isEditorView && (activePanel === "production" || activePanel === "tuner")) {
        setActivePanel(null);
    }

    // "Tune dialogue..." in the sidebar's character menu lands here, as it does
    // on the desktop bar: unfold the tools so the sheet's trigger is on screen to
    // re-tap, and clear what the menu was opened from (the left drawer) so the
    // faded script is visible behind the sheet. Leaving edit mode puts the tools
    // cluster back in the bar (it is hidden while editing) and drops the keyboard.
    const { onDialogueTunerRequest } = useContext(ProjectContext);
    useEffect(
        () =>
            onDialogueTunerRequest(() => {
                setLeftSidebarOpen(false);
                setRightSidebarOpen(false);
                setMobileMenuOpen(false);
                setMobileEditMode(false);
                setIsToolsOpen(true);
                setActivePanel("tuner");
            }),
        [onDialogueTunerRequest, setLeftSidebarOpen, setRightSidebarOpen, setMobileMenuOpen, setMobileEditMode],
    );

    // Voice dictation into the editor being written in. On phone the mic lives
    // HERE rather than in the editor footer, which sits behind the on-screen
    // keyboard and so is out of reach exactly when one dictates; the footer's mic
    // is desktop-only ([EditorFooter]). That split also keeps a single recogniser
    // in play — two live `useDictation` sessions would fight over the transcript.
    // The language is a device preference set in Language settings; read it fresh
    // at start so a change there takes effect without remounting.
    const dictation = useDictation(activeEditor, null);
    const toggleDictation = () => {
        if (dictation.isListening) dictation.stop();
        else dictation.start(getDictationLanguage());
    };

    // The mic button only renders while editing, so stop listening whenever that
    // ends (the ✓ below, but also the panel's own exits) — otherwise the mic would
    // stay open with nothing on screen left to turn it off.
    useEffect(() => {
        if (dictation.isListening && (!mobileEditMode || !activeEditor)) dictation.stop();
    }, [mobileEditMode, activeEditor, dictation.isListening, dictation.stop]);

    // Leave edit mode: blur so the keyboard dismisses immediately (the panel's
    // setEditable(false) also does this, but blur here makes it instant).
    const exitEditMode = () => {
        activeEditor?.commands.blur();
        setMobileEditMode(false);
    };

    // The bar is a fixed overlay on phone, so a drag that lands on it and pans the
    // page takes the bar off the top of the screen with it — most visibly while
    // editing, when the keyboard gives WKWebView's scroll view the room to move.
    // Refuse those pans here (see usePagePanLock). Everything that scrolls — the
    // burger drawer, the search panel, the tool sheets — is portaled to <body> and
    // so sits outside this subtree entirely.
    const panLockRef = usePagePanLock<HTMLElement>();

    return (
        <nav
            ref={panLockRef}
            className={join(navbar.container, chromeHidden ? navbar.container_hidden : "")}
        >
            <nav className={navbar.mobile_bar}>
                {/* Left cluster: edit-mode controls (leave edit mode + undo/redo)
                    while editing; otherwise the back-to-projects arrow. */}
                {isInProject &&
                    projectId &&
                    (mobileEditMode ? (
                        <div className={navbar.mobile_left}>
                            <div className={`${navBtn.button} ${navbar.mobile_icon}`} onClick={exitEditMode}>
                                <Check size={18} />
                            </div>
                            <HistoryControls editor={activeEditor} className={navbar.mobile_icon} />
                        </div>
                    ) : (
                        <div className={navbar.mobile_left}>
                            <div
                                className={`${navBtn.button} ${navbar.mobile_icon}`}
                                onClick={backToProjects}
                                aria-label={t("back")}
                            >
                                <ArrowLeft size={18} />
                            </div>
                        </div>
                    ))}
                {/* Dictation, in the slot the tools cluster occupies in reader mode:
                    its own pill so it reads as a mode toggle rather than another
                    history control. Hidden where the browser lacks the Web Speech
                    API (e.g. Firefox). */}
                {isInProject && projectId && mobileEditMode && dictation.isSupported && activeEditor && (
                    <div className={navbar.mobile_tools}>
                        <div
                            className={join(
                                navBtn.button,
                                navbar.mobile_icon,
                                dictation.isListening ? navbar.recording : "",
                            )}
                            // Swallow the compat mousedown so the tap can't blur the
                            // contenteditable: that would drop the keyboard (and the
                            // format bar with it) the moment dictation starts. Same
                            // guard the keyboard toolbar uses — see MobileFormatToolbar.
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={toggleDictation}
                            aria-label={t("dictate")}
                            aria-pressed={dictation.isListening}
                        >
                            <Mic size={18} />
                        </div>
                    </div>
                )}
                {/* Screenplay tools cluster: the saves/production/analytics
                    entries that the desktop bar spreads across its left/right. Each opens
                    a sheet (or the analytics modal) that fits the phone screen. Hidden
                    while editing — the left cluster expands to the edit controls then, so
                    the bar has no room, and these are review-time tools anyway. The
                    text-only two thin out further on a board canvas (see isEditorView).

                    Folded behind a chevron on the cluster's own pill, exactly as the
                    desktop bar folds its tools island: folded this is a single chevron,
                    and expanding grows it rightwards into the row. Analytics folds away
                    with the rest here, where the desktop leaves it out in its right-hand
                    cluster — on the phone it is *in* this pill, and a chevron that
                    revealed buttons in the middle of its own pill would read as broken.
                    Folding is the whole point of the change anyway: reader mode is when
                    one is reading, not reviewing. */}
                {isInProject && projectId && !mobileEditMode && (
                    <div className={join(navbar.mobile_tools, navbar.mobile_tools_fold)}>
                        <div
                            className={join(
                                navBtn.button,
                                navbar.mobile_icon,
                                isToolsOpen ? navbar.tools_toggle_open : "",
                            )}
                            onClick={toggleTools}
                            aria-label={t("tools")}
                            aria-expanded={isToolsOpen}
                        >
                            <ChevronRight size={18} className={navbar.tools_chevron} />
                        </div>
                        {/* Folded, this collapses to zero width and its group clips, so
                            the buttons inside are unreachable as well as invisible — they
                            stay mounted only so the reveal can animate. */}
                        <div
                            className={join(
                                navbar.mobile_tools_reveal,
                                isToolsOpen ? navbar.mobile_tools_reveal_open : "",
                            )}
                            aria-hidden={!isToolsOpen}
                        >
                            <div className={navbar.mobile_tools_group}>
                                <div
                                    ref={savesBtnRef}
                                    className={`${navBtn.button} ${navbar.mobile_icon} ${activePanel === "saves" ? navBtn.active : ""}`}
                                    onClick={() => toggleTool("saves")}
                                    aria-label={t("history")}
                                >
                                    <History size={18} />
                                </div>
                                {isEditorView && (
                                    <div
                                        ref={productionBtnRef}
                                        className={`${navBtn.button} ${navbar.mobile_icon} ${activePanel === "production" ? navBtn.active : ""}`}
                                        onClick={() => toggleTool("production")}
                                        aria-label={t("production")}
                                    >
                                        <Lock size={18} />
                                    </div>
                                )}
                                {isEditorView && (
                                    <div
                                        ref={tunerBtnRef}
                                        className={`${navBtn.button} ${navbar.mobile_icon} ${activePanel === "tuner" ? navBtn.active : ""}`}
                                        onClick={() => toggleTool("tuner")}
                                        aria-label={t("dialogueTuner")}
                                    >
                                        <MessagesSquare size={18} />
                                    </div>
                                )}
                                <div
                                    className={`${navBtn.button} ${navbar.mobile_icon} ${isAnalyticsOpen ? navBtn.active : ""}`}
                                    onClick={openAnalytics}
                                    aria-label={t("analytics")}
                                >
                                    <BarChart2 size={18} />
                                </div>
                            </div>
                        </div>
                    </div>
                )}
                {/* The element-type selector lives in the format bar above the
                    keyboard (MobileFormatToolbar); the sidebars open via the editor
                    edge chevrons; everything else is in the burger menu below. */}
                <div className={navbar.mobile_right}>
                    {/* Gives way to the unfolded tools on narrow phones, where the
                        row can't hold both (see .mobile_search_slot). */}
                    {isInProject && isEditorView && (
                        <div
                            className={join(
                                navbar.mobile_search_slot,
                                isToolsOpen && !mobileEditMode ? navbar.mobile_search_yield : "",
                            )}
                        >
                            <ScreenplaySearch onOpen={closeDrawersForOverlay} />
                        </div>
                    )}
                    <div
                        className={`${navBtn.button} ${navbar.mobile_icon} ${mobileMenuOpen || isDashboardOpen ? navBtn.active : ""}`}
                        onClick={() => {
                            // The dashboard drawer sits below the navbar on phone, so the
                            // burger stays tappable while it's up — and it was reached
                            // *through* this menu. Tapping again dismisses that stack
                            // rather than stacking another menu behind it.
                            if (isDashboardOpen) {
                                closeDashboard();
                                setMobileMenuOpen(false);
                                return;
                            }
                            const next = !mobileMenuOpen;
                            // The menu drawer opens on the right, same as the format
                            // sidebar; close both side drawers so it opens cleanly on top.
                            // It also leaves edit mode, as the ✓ does: the tap already
                            // took focus off the editor and dropped the keyboard, and the
                            // dashboard is reached from here, so staying in edit mode
                            // would leave the ✓/undo/mic bar over a reader.
                            if (next) {
                                setLeftSidebarOpen(false);
                                setRightSidebarOpen(false);
                                if (mobileEditMode) exitEditMode();
                            }
                            setMobileMenuOpen(next);
                        }}
                    >
                        <Menu size={18} />
                    </div>
                </div>
            </nav>

            {isInProject && projectId && (
                <ProjectNavbarMobileMenu
                    isOpen={mobileMenuOpen}
                    onClose={() => setMobileMenuOpen(false)}
                    // The title field takes the header's place, beside the close
                    // button: the drawer is plainly this project's menu, so a
                    // generic "Dashboard" heading only cost a row. No save glyph
                    // beside it, unlike the desktop title island: that glyph is a
                    // *summary* of the three targets, and here the breakdown is
                    // already on screen right below.
                    header={
                        <input
                            type="text"
                            className={mobileMenu.title_input}
                            onChange={(e) => onTitleChange(e.target.value)}
                            onBlur={onTitleBlur}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") e.currentTarget.blur();
                            }}
                            value={projectTitle}
                        />
                    }
                >
                    {/* The bar has no room for the readout and no pointer to hover
                        it with, so the detail lives here as plain rows — the only
                        place the phone states where the project is saved. */}
                    {/* Upload-to-cloud lives on the cloud row inside here now,
                        beside the state it changes, rather than as a loose menu
                        item several rows away from it. */}
                    <MobileSaveTargets
                        projectId={projectId}
                        hasCloud={!!membership}
                        canUploadToCloud={canUploadToCloud}
                        onUploadToCloud={() => uploadToCloudPopup(projectId, userCtx)}
                        onAction={() => setMobileMenuOpen(false)}
                    />

                    <div className={mobileMenu.separator} />

                    {/* Dashboard settings — the modal drops its sidebar on phone, so
                        this menu *is* its sections list, and renders the very same
                        component; each row swaps the dashboard drawer in for this one
                        on that tab, this drawer sliding out as that one slides in, the
                        way the home dashboard slides between its own list and a
                        section (see [DashboardContext].swapDrawerScreen). Wrapped so
                        the drawer's flex gap doesn't land between the list and its
                        footer, keeping the spacing identical to the dashboard's. */}
                    <div>
                        <DashboardNavList
                            structure={dashboardMenu}
                            onSelect={(tab) => swapDrawerScreen("dashboard", tab)}
                            onSignedOut={onSignedOut}
                        />
                    </div>
                </ProjectNavbarMobileMenu>
            )}

            {/* Tool sheets are portaled to <body> so their fixed positioning escapes
                the navbar's transform + stacking context (which slides with the reader
                scroll); on phone each panel's CSS renders it as a full-width sheet
                pinned below the bar. */}
            {mounted &&
                isInProject &&
                projectId &&
                createPortal(
                    <>
                        <SavesPanel
                            projectId={projectId}
                            isOpen={activePanel === "saves"}
                            onClose={() => setActivePanel(null)}
                            hasCloudPlan={hasCloudPlan}
                            triggerRef={savesBtnRef}
                        />
                        <ProductionPanel
                            isOpen={activePanel === "production"}
                            onClose={() => setActivePanel(null)}
                            triggerRef={productionBtnRef}
                        />
                        <DialogueTunerPanel
                            isOpen={activePanel === "tuner"}
                            onClose={() => setActivePanel(null)}
                            triggerRef={tunerBtnRef}
                        />
                    </>,
                    document.body,
                )}

            <AnalyticsModal isOpen={isAnalyticsOpen} onClose={() => setIsAnalyticsOpen(false)} />
        </nav>
    );
};

export default ProjectNavbarMobile;
