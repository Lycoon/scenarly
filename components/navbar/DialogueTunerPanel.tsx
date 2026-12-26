"use client";

import {
    memo,
    RefObject,
    UIEvent,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronUp, MessagesSquare, X } from "lucide-react";

import { ProjectContext } from "@src/context/ProjectContext";
import { getCharacterNames } from "@src/lib/screenplay/characters";
import {
    collectCharacterDialoguesChunked,
    findFirstCharacterDialogue,
    TunedDialogue,
} from "@src/lib/screenplay/dialogue-tuner";
import {
    clearDialogueTunerHighlight,
    scrollDialogueTunerIntoView,
    setDialogueTunerHighlight,
} from "@src/lib/screenplay/extensions/dialogue-tuner-extension";
import { getPageLabelForPos } from "@src/lib/screenplay/extensions/pagination-extension";
import { useDismissOnOutsidePress } from "@src/lib/utils/hooks";
import Dropdown, { DropdownOption } from "@components/utils/Dropdown";
import { join } from "@src/lib/utils/misc";

import styles from "./DialogueTunerPanel.module.css";
import item from "@components/editor/sidebar/SidebarItem.module.css";

interface DialogueTunerPanelProps {
    isOpen: boolean;
    onClose: () => void;
    /** The navbar button that toggles this panel — see useDismissOnOutsidePress. */
    triggerRef?: RefObject<HTMLElement | null>;
}

const DEFAULT_VIEWPORT_HEIGHT = 420;
const OVERSCAN_ITEMS = 6;
const EDIT_RESCAN_DEBOUNCE_MS = 250;

/** Heuristic height before a row is measured (1 / 2 clamped lines + meta + padding). */
const estimateRowHeight = (d: TunedDialogue): number => (d.text.length <= 36 ? 54 : 71);

const findFirstIndexAtOrAfter = (offsets: Float64Array, count: number, y: number): number => {
    let lo = 0;
    let hi = count - 1;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (offsets[mid + 1] <= y) lo = mid + 1;
        else hi = mid;
    }
    return lo;
};

interface DialogueRowProps {
    dialogue: TunedDialogue;
    index: number;
    isCurrent: boolean;
    isLast: boolean;
    showPage: boolean;
    noSceneLabel: string;
    emptyDialogueLabel: string;
    pageBadgeLabel?: string;
    onSelect: (index: number) => void;
    onMeasure: (dialogue: TunedDialogue, height: number, index: number) => void;
}

const DialogueRow = memo(
    ({
        dialogue,
        index,
        isCurrent,
        isLast,
        showPage,
        noSceneLabel,
        emptyDialogueLabel,
        pageBadgeLabel,
        onSelect,
        onMeasure,
    }: DialogueRowProps) => {
        const rowRef = useRef<HTMLButtonElement>(null);

        useLayoutEffect(() => {
            const el = rowRef.current;
            if (!el) return;
            const h = el.getBoundingClientRect().height;
            if (h > 0) onMeasure(dialogue, h, index);
        }, [dialogue, index, showPage, onMeasure]);

        return (
            <button
                ref={rowRef}
                className={join(
                    styles.item,
                    isCurrent ? styles.item_current : "",
                    isLast ? styles.item_last : "",
                )}
                onClick={() => onSelect(index)}
                aria-current={isCurrent ? "true" : undefined}
            >
                <span className={styles.item_index}>{index + 1}</span>
                <span className={styles.item_body}>
                    <span className={styles.item_meta}>
                        <span
                            className={join(
                                styles.item_scene,
                                !dialogue.scene ? styles.item_scene_empty : "",
                            )}
                        >
                            {dialogue.scene || noSceneLabel}
                        </span>
                        {showPage && pageBadgeLabel && (
                            <span className={styles.item_page}>{pageBadgeLabel}</span>
                        )}
                    </span>
                    <span className={styles.item_text}>{dialogue.text || emptyDialogueLabel}</span>
                </span>
            </button>
        );
    },
);

DialogueRow.displayName = "DialogueRow";

/**
 * Read one character's speeches in isolation: pick a character, and the script
 * fades to just the speech the tuner is parked on, with a virtualized list of
 * that character's speeches to jump between (or step through with the arrows,
 * as in the search bar).
 *
 * The fade is up exactly while the panel is: closing it (the ✕, an outside
 * press, folding the tools) restores the full script. Which character and
 * which speech live in ProjectContext rather than here, so reopening the panel
 * lands back on the same speech, and so the sidebar's character menu can pick
 * a character before the panel is even open. The highlight itself lives in the
 * editor (dialogue-tuner-extension).
 */
const DialogueTunerPanel = ({ isOpen, onClose, triggerRef }: DialogueTunerPanelProps) => {
    const t = useTranslations("dialogueTuner");
    const {
        editor,
        screenplay,
        characters,
        dialogueTunerCharacter,
        setDialogueTunerCharacter,
        dialogueTunerIndex,
        setDialogueTunerIndex,
        pageLocking,
        persistentPages,
        pageFormat,
        skippedSceneLetters,
    } = useContext(ProjectContext);

    const panelRef = useRef<HTMLDivElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const wasOpenRef = useRef(false);

    const targetKey = isOpen && editor && dialogueTunerCharacter ? dialogueTunerCharacter : "";

    const [scanState, setScanState] = useState<{
        key: string;
        dialogues: TunedDialogue[];
        scanning: boolean;
    }>({ key: "", dialogues: [], scanning: false });

    const [scrollState, setScrollState] = useState<{ key: string; top: number }>({ key: "", top: 0 });
    const [viewportHeight, setViewportHeight] = useState(DEFAULT_VIEWPORT_HEIGHT);
    const [rowHeights, setRowHeights] = useState<Map<TunedDialogue, number>>(() => new Map());

    const pendingHeightsRef = useRef<Map<TunedDialogue, number>>(new Map());
    const measureFlushScheduledRef = useRef(false);
    const prevTargetRef = useRef<{ editor: typeof editor; key: string } | null>(null);

    // Click outside to close — the navbar trigger excepted, so re-tapping it
    // dismisses the panel instead of closing and re-opening it.
    useDismissOnOutsidePress(isOpen, onClose, panelRef, triggerRef);

    // On phone the panel is a fixed sheet over the top of the page (see the CSS),
    // so publish how far down it reaches: the lit speech takes that as its
    // scroll-margin (scenarly.css) and so centres in the strip left uncovered
    // rather than behind the sheet. A layout effect, so it is set before the
    // first jump scrolls. Desktop's panel hangs off to the side of the page
    // rather than across it, so it publishes nothing and centring is unchanged
    // there. Same breakpoint as the sheet rule in the CSS.
    useLayoutEffect(() => {
        const el = panelRef.current;
        if (!isOpen || !el) return;
        const root = document.documentElement;
        const sheetQuery = window.matchMedia("(max-width: 767px)");
        const sync = () => {
            if (sheetQuery.matches) root.style.setProperty("--dialogue-tuner-cover", `${el.getBoundingClientRect().bottom}px`);
            else root.style.removeProperty("--dialogue-tuner-cover");
        };
        sync();
        // The sheet grows as the scan fills the list and as the character changes.
        const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync);
        ro?.observe(el);
        sheetQuery.addEventListener("change", sync);
        return () => {
            ro?.disconnect();
            sheetQuery.removeEventListener("change", sync);
            root.style.removeProperty("--dialogue-tuner-cover");
        };
    }, [isOpen]);

    // Skip scanning characters while the panel is closed so typing doesn't
    // rebuild the character dropdown on every keystroke.
    const characterNames = useMemo(
        () => (isOpen ? getCharacterNames(screenplay) : []),
        [isOpen, screenplay],
    );

    // Options dressed as the sidebar's character rows (colour dot + name, in
    // SidebarItem's own classes) rather than a look of their own. The map is
    // keyed however the character was first saved, so match case-insensitively
    // like the highlight extension does.
    const characterOptions: DropdownOption[] = useMemo(() => {
        if (!isOpen) return [];
        const colorOf = (name: string) => {
            if (!characters) return undefined;
            const key = Object.keys(characters).find((k) => k.toUpperCase() === name);
            return key ? characters[key]?.color : undefined;
        };
        return characterNames.map((name) => {
            const color = colorOf(name);
            return {
                value: name,
                label: (
                    <span className={item.title_row}>
                        {color && <span className={item.color_indicator} style={{ backgroundColor: color }} />}
                        <span className={item.title}>{name}</span>
                    </span>
                ),
            };
        });
    }, [isOpen, characterNames, characters]);

    // Collect the chosen character's speeches asynchronously in time-sliced
    // chunks off the live ProseMirror doc so huge scripts never block the UI.
    // Opening or switching characters runs immediately; live document edits
    // debounce re-collection while the plugin maps the active highlight range.
    useEffect(() => {
        if (!targetKey || !editor) {
            prevTargetRef.current = null;
            return;
        }

        const isSameTarget =
            prevTargetRef.current?.editor === editor && prevTargetRef.current?.key === targetKey;
        prevTargetRef.current = { editor, key: targetKey };

        let cancelScan: (() => void) | null = null;
        let debounceTimer: ReturnType<typeof setTimeout> | null = null;

        const startScan = () => {
            cancelScan = collectCharacterDialoguesChunked(editor.state.doc, targetKey, {
                onChunk: (next, done) => {
                    setScanState({ key: targetKey, dialogues: next, scanning: !done });
                },
            });
        };

        if (isSameTarget) {
            debounceTimer = setTimeout(startScan, EDIT_RESCAN_DEBOUNCE_MS);
        } else {
            startScan();
        }

        return () => {
            if (debounceTimer) clearTimeout(debounceTimer);
            cancelScan?.();
        };
    }, [targetKey, editor, screenplay]);

    const dialogues = useMemo(
        () => (targetKey && scanState.key === targetKey ? scanState.dialogues : []),
        [targetKey, scanState],
    );
    const isScanning = Boolean(targetKey) && (scanState.key !== targetKey || scanState.scanning);
    const scrollTop = targetKey && scrollState.key === targetKey ? scrollState.top : 0;

    const count = dialogues.length;
    const index = count === 0 ? 0 : Math.min(dialogueTunerIndex, count - 1);

    // Virtualization offsets for `.list`: only rows near the scroll viewport are
    // mounted, so characters with thousands of speeches stay fast.
    const offsets = useMemo(() => {
        const arr = new Float64Array(count + 1);
        for (let i = 0; i < count; i++) {
            const d = dialogues[i];
            const h = rowHeights.get(d) ?? estimateRowHeight(d);
            arr[i + 1] = arr[i] + h;
        }
        return arr;
    }, [dialogues, count, rowHeights]);

    const offsetsRef = useRef(offsets);
    const dialoguesRef = useRef(dialogues);
    useEffect(() => {
        offsetsRef.current = offsets;
        dialoguesRef.current = dialogues;
    }, [offsets, dialogues]);

    const onMeasureRow = useCallback(
        (d: TunedDialogue, height: number, rowIndex: number) => {
            const prev = pendingHeightsRef.current.get(d);
            if (prev !== undefined && Math.abs(prev - height) < 0.5) return;
            const oldH = prev ?? estimateRowHeight(d);
            pendingHeightsRef.current.set(d, height);

            const list = listRef.current;
            if (list && offsetsRef.current[rowIndex + 1] <= list.scrollTop + 1) {
                const nextTop = Math.max(0, list.scrollTop + (height - oldH));
                list.scrollTop = nextTop;
                setScrollState({ key: targetKey, top: nextTop });
            }

            if (!measureFlushScheduledRef.current) {
                measureFlushScheduledRef.current = true;
                queueMicrotask(() => {
                    measureFlushScheduledRef.current = false;
                    // Prune entries belonging to earlier character/document scans
                    const currentSet = new Set(dialoguesRef.current);
                    if (pendingHeightsRef.current.size > currentSet.size + 50) {
                        for (const key of pendingHeightsRef.current.keys()) {
                            if (!currentSet.has(key)) pendingHeightsRef.current.delete(key);
                        }
                    }
                    setRowHeights(new Map(pendingHeightsRef.current));
                });
            }
        },
        [targetKey],
    );

    // Keep viewportHeight synced with `.list` actual rendered height.
    useEffect(() => {
        if (!isOpen || count === 0) return;
        const el = listRef.current;
        if (!el) return;
        const sync = () => {
            if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
        };
        sync();
        if (typeof ResizeObserver === "undefined") return;
        const ro = new ResizeObserver(sync);
        ro.observe(el);
        return () => ro.disconnect();
    }, [isOpen, count]);

    // Visible slice [startIdx, endIdx)
    const { startIdx, endIdx, topSpacer, bottomSpacer } = useMemo(() => {
        if (count === 0) {
            return { startIdx: 0, endIdx: 0, topSpacer: 0, bottomSpacer: 0 };
        }
        const firstVisible = findFirstIndexAtOrAfter(offsets, count, scrollTop);
        const lastVisible = findFirstIndexAtOrAfter(offsets, count, scrollTop + viewportHeight);
        const start = Math.max(0, firstVisible - OVERSCAN_ITEMS);
        const end = Math.min(count, lastVisible + 1 + OVERSCAN_ITEMS);
        return {
            startIdx: start,
            endIdx: end,
            topSpacer: offsets[start],
            bottomSpacer: Math.max(0, offsets[count] - offsets[end]),
        };
    }, [count, offsets, scrollTop, viewportHeight]);

    // Resolve starting page labels lazily only for the rendered slice (plus
    // startIdx - 1 so the first visible row knows if its page changed).
    const windowPageLabels = useMemo(() => {
        const labels = new Map<number, string>();
        if (!isOpen || !editor || startIdx >= endIdx) return labels;
        const firstNeeded = Math.max(0, startIdx - 1);
        for (let i = firstNeeded; i < endIdx; i++) {
            labels.set(i, getPageLabelForPos(editor, dialogues[i].from));
        }
        return labels;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        isOpen,
        editor,
        dialogues,
        startIdx,
        endIdx,
        pageLocking,
        persistentPages,
        pageFormat,
        skippedSceneLetters,
    ]);

    // Park the editor on the current speech whenever the list is recomputed —
    // that is what puts the highlight back on the right block after edits
    // above it have shifted positions, and what restores it on a fresh editor
    // when the panel reopens. None of the character's speeches left drops the
    // fade rather than leaving the whole script dimmed with nothing lit.
    useEffect(() => {
        if (!isOpen || !editor || !dialogueTunerCharacter) return;
        const target = dialogues[index];
        if (target) setDialogueTunerHighlight(editor, target.from, target.to);
        else if (!isScanning) clearDialogueTunerHighlight(editor);
    }, [isOpen, editor, dialogues, index, dialogueTunerCharacter, isScanning]);

    const goTo = useCallback(
        (next: number) => {
            if (!editor || count === 0) return;
            const target = dialogues[next];
            if (!target) return;
            setDialogueTunerIndex(next);
            setDialogueTunerHighlight(editor, target.from, target.to);
            scrollDialogueTunerIntoView(editor, target.from);
        },
        [editor, count, dialogues, setDialogueTunerIndex],
    );

    const goToNext = useCallback(() => goTo((index + 1) % count), [goTo, index, count]);
    const goToPrevious = useCallback(() => goTo((index - 1 + count) % count), [goTo, index, count]);

    // Choosing a character jumps to its first speech straight away, so the
    // fade and the scroll land together rather than waiting for the full scan.
    const handleCharacterChange = useCallback(
        (name: string) => {
            setDialogueTunerCharacter(name);
            if (listRef.current) listRef.current.scrollTop = 0;
            if (!editor) return;
            const first = findFirstCharacterDialogue(editor.state.doc, name);
            if (first) {
                setDialogueTunerHighlight(editor, first.from, first.to);
                scrollDialogueTunerIntoView(editor, first.from);
            }
        },
        [editor, setDialogueTunerCharacter],
    );

    // When opened with no character chosen yet, default to the first character
    // in the list (leaving any saved selection or sidebar request untouched).
    // Waiting for `editor` ensures the initial jump highlights and scrolls too.
    useEffect(() => {
        if (!isOpen || !editor || dialogueTunerCharacter || characterNames.length === 0) return;
        handleCharacterChange(characterNames[0]);
    }, [isOpen, editor, dialogueTunerCharacter, characterNames, handleCharacterChange]);

    // Closing the panel is what ends tuning (there is no separate stop): drop
    // the fade so the script is back in full, keeping the character and index
    // in context so reopening lands on the same speech.
    useEffect(() => {
        if (isOpen) {
            wasOpenRef.current = true;
            return;
        }
        if (!wasOpenRef.current || !editor) return;
        clearDialogueTunerHighlight(editor);
    }, [isOpen, editor]);

    // Keep the current row in view as the arrows step through a long list or
    // when reopening onto a saved index, without fighting user scrolling while
    // chunks continue appending. Track trigger changes inside the layout effect
    // itself (not a passive useEffect, which runs *after* useLayoutEffect and
    // would miss the render where the index changed).
    const pendingRevealRef = useRef<number | null>(null);
    const prevRevealTriggerRef = useRef<{ isOpen: boolean; key: string; index: number }>({
        isOpen: false,
        key: "",
        index: -1,
    });

    useLayoutEffect(() => {
        const prev = prevRevealTriggerRef.current;
        if (
            isOpen &&
            (prev.isOpen !== isOpen || prev.key !== targetKey || prev.index !== dialogueTunerIndex)
        ) {
            pendingRevealRef.current = dialogueTunerIndex;
        }
        prevRevealTriggerRef.current = { isOpen, key: targetKey, index: dialogueTunerIndex };

        if (!isOpen || count === 0) return;
        const rawTarget = pendingRevealRef.current;
        if (rawTarget === null) return;
        const targetIdx = rawTarget < count ? rawTarget : isScanning ? null : count - 1;
        if (targetIdx === null) return;
        const list = listRef.current;
        if (!list) return;

        const itemTop = offsets[targetIdx];
        const itemBottom = offsets[targetIdx + 1];
        const viewTop = list.scrollTop;
        const viewHeight = list.clientHeight || viewportHeight;
        const viewBottom = viewTop + viewHeight;

        let nextTop: number | null = null;
        if (itemTop < viewTop) {
            nextTop = itemTop;
        } else if (itemBottom > viewBottom) {
            nextTop = itemBottom - viewHeight;
        }

        if (nextTop !== null) {
            list.scrollTop = nextTop;
            queueMicrotask(() => {
                setScrollState({ key: targetKey, top: nextTop });
            });
        }

        // Keep reveal pending until the target row itself has been measured.
        if (rowHeights.has(dialogues[targetIdx])) {
            pendingRevealRef.current = null;
        }
    }, [isOpen, dialogueTunerIndex, isScanning, count, offsets, viewportHeight, dialogues, rowHeights, targetKey]);

    const handleListScroll = useCallback(
        (e: UIEvent<HTMLDivElement>) => {
            setScrollState({ key: targetKey, top: e.currentTarget.scrollTop });
        },
        [targetKey],
    );

    if (!isOpen) return null;

    const noSceneLabel = t("noScene");
    const emptyDialogueLabel = t("emptyDialogue");

    return (
        <div className={styles.container} ref={panelRef}>
            <div className={styles.header}>
                <span className={styles.title}>{t("title")}</span>
                <button className={styles.icon_btn} onClick={onClose} aria-label="Close">
                    <X size={16} />
                </button>
            </div>

            {/* Character + navigation on one row: the same up/down + counter as
                the search bar, stepping through the chosen character's speeches. */}
            <div className={styles.section}>
                <div className={styles.character_row}>
                    <div className={styles.character_field}>
                        <Dropdown
                            value={dialogueTunerCharacter ?? characterNames[0] ?? ""}
                            onChange={handleCharacterChange}
                            options={characterOptions}
                            placeholder={t("chooseCharacter")}
                            className={styles.character_select}
                            menuClassName={styles.character_menu}
                            itemClassName={styles.character_option}
                            portal
                        />
                    </div>
                    <div className={styles.navigation}>
                        <button
                            className={styles.nav_btn}
                            onClick={goToPrevious}
                            disabled={count === 0}
                            aria-label={t("previous")}
                        >
                            <ChevronUp size={18} />
                        </button>
                        <span className={styles.match_count}>
                            {count > 0 ? t("dialogueCount", { current: index + 1, total: count }) : "–"}
                        </span>
                        <button
                            className={styles.nav_btn}
                            onClick={goToNext}
                            disabled={count === 0}
                            aria-label={t("next")}
                        >
                            <ChevronDown size={18} />
                        </button>
                    </div>
                </div>
            </div>

            {characterNames.length === 0 ? (
                <div className={styles.empty}>
                    <MessagesSquare size={20} className={styles.empty_icon} />
                    <p className={styles.empty_text}>{t("noCharacters")}</p>
                </div>
            ) : !dialogueTunerCharacter ? null : count === 0 ? (
                isScanning ? null : (
                    <div className={styles.empty}>
                        <MessagesSquare size={20} className={styles.empty_icon} />
                        <p className={styles.empty_text}>{t("noDialogues")}</p>
                    </div>
                )
            ) : (
                /* Virtualized list of speeches, in reading order */
                <div className={styles.list} ref={listRef} onScroll={handleListScroll}>
                    {topSpacer > 0 && <div style={{ height: topSpacer, flexShrink: 0 }} aria-hidden="true" />}
                    {dialogues.slice(startIdx, endIdx).map((d, offset) => {
                        const i = startIdx + offset;
                        const page = windowPageLabels.get(i);
                        const showPage = Boolean(page) && (i === 0 || page !== windowPageLabels.get(i - 1));
                        return (
                            <DialogueRow
                                key={`${d.from}-${i}`}
                                dialogue={d}
                                index={i}
                                isCurrent={i === index}
                                isLast={i === count - 1}
                                showPage={showPage}
                                noSceneLabel={noSceneLabel}
                                emptyDialogueLabel={emptyDialogueLabel}
                                pageBadgeLabel={showPage && page ? t("page", { page }) : undefined}
                                onSelect={goTo}
                                onMeasure={onMeasureRow}
                            />
                        );
                    })}
                    {bottomSpacer > 0 && (
                        <div style={{ height: bottomSpacer, flexShrink: 0 }} aria-hidden="true" />
                    )}
                </div>
            )}
        </div>
    );
};

export default DialogueTunerPanel;
