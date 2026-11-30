"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, ChevronUp } from "lucide-react";

import { useIsPhone, useIsTouch, usePagePanLock, useViewportBottomInset } from "@src/lib/utils/hooks";
import { KEYBOARD_MIN_HEIGHT } from "@src/lib/editor/visible-band";
import {
    latestNativeKeyboard,
    NativeKeyboardFrame,
    subscribeNativeKeyboard,
    useHasNativeKeyboard,
} from "@src/lib/editor/native-keyboard";
import { useActiveEditor } from "@src/lib/editor/use-active-editor";
import { useEditorFocused } from "@src/lib/editor/use-editor-focused";
import { HistoryControls } from "@components/navbar/ProjectNavbarShared";
import EditorFooterActions from "@components/project/EditorFooterActions";
import MobileFormatToolbar from "./MobileFormatToolbar";
import { join } from "@src/lib/utils/misc";

import styles from "./EditorBottomBar.module.css";

// How long the keyboard's inset must hold still before the row is shown on it.
// Covers the gaps between WebKit's readings during a slide, so the row doesn't
// show partway up and then jump. Only where keyboard slides aren't announced (see
// useNativeKeyboardRide).
const KEYBOARD_STILL_MS = 250;

// How long a fresh focus waits for its keyboard to be announced before resting
// the row at the bottom edge without one. The announcement trails the focus by an
// IPC round trip — a frame or two — and with a hardware keyboard attached iOS
// still announces its shortcuts bar, so this only bounds a wait where nothing
// comes at all.
const KEYBOARD_ARRIVAL_GRACE_MS = 300;

// Fade-in for the row coming back to rest once a keyboard has gone, or settling
// there without one.
const REST_FADE_MS = 150;

// Decelerating, as the keyboard does into place: the row is mostly there by the
// time the keyboard nearly is, rather than snapping in on its last few px.
const RIDE_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

interface KeyboardRide {
    /** Keyboard height (px) the row sits on; 0 rests it at the floor. */
    cover: number;
    shown: boolean;
    /** Length (ms) of the fade-in the row is running, or ran, since it was shown. */
    fadeMs: number;
    /**
     * Flipped at each new fade-in, which swaps the fade animation for its twin
     * and so restarts it from transparent — even on a row that was already shown
     * (resting at the floor when a keyboard comes up). A transition couldn't: it
     * only runs from whatever opacity the row was last styled at.
     */
    fadeTurn: boolean;
    /** Glide (ms) from one keyboard height to another while shown. */
    slideMs: number;
}

const RIDE_HIDDEN: KeyboardRide = { cover: 0, shown: false, fadeMs: 0, fadeTurn: false, slideMs: 0 };

const isKeyboard = (frame: NativeKeyboardFrame | null): frame is NativeKeyboardFrame =>
    !!frame && frame.height >= KEYBOARD_MIN_HEIGHT;

/** Ms until a slide ends; 0 or less once it has. */
const slideLeft = (frame: NativeKeyboardFrame | null): number =>
    frame ? frame.at + frame.duration - performance.now() : 0;

/**
 * Where the row goes and when it shows, from the keyboard slides the iOS shell
 * announces (see native-keyboard.ts) — which arrive as each slide *starts*, with
 * its end height. That makes both ends of the slide exact:
 *
 * - Coming up, the row is placed where the keyboard will stop and fades in across
 *   the slide, landing at full strength as the keyboard meets it. No waiting for
 *   the keyboard to stop and then for WebKit to say so.
 * - Going down, it is hidden the moment the slide starts. It used to stay up for
 *   the editor's blur to settle and WebKit's first reading to come in, floating
 *   over a keyboard already on its way out.
 * - A height change while up (emoji keyboard, predictive bar) glides with it.
 *
 * No keyboard, or only the hardware-keyboard shortcuts bar, rests the row at the
 * floor once whatever was there has finished moving.
 *
 * State changes come from the announcements and timers only, so cover and
 * visibility always switch together: the row is never seen at one height on its
 * way to being hidden at another.
 */
const useNativeKeyboardRide = (active: boolean): KeyboardRide => {
    const [ride, setRide] = useState<KeyboardRide>(RIDE_HIDDEN);
    // Each writing session starts hidden, waiting on its own keyboard.
    if (!active && ride !== RIDE_HIDDEN) setRide(RIDE_HIDDEN);

    useEffect(() => {
        if (!active) return;
        // The slide the row is currently placed against, and how it is showing.
        let placedOn = latestNativeKeyboard();
        let current = RIDE_HIDDEN;
        let timer: ReturnType<typeof setTimeout> | null = null;

        const apply = (next: KeyboardRide) => {
            if (timer !== null) clearTimeout(timer);
            timer = null;
            current = next;
            setRide(next);
        };
        const fadeIn = (cover: number, fadeMs: number) =>
            apply({ cover, shown: true, fadeMs: Math.max(0, fadeMs), fadeTurn: !current.fadeTurn, slideMs: 0 });
        const restIn = (ms: number) => {
            if (timer !== null) clearTimeout(timer);
            timer = setTimeout(() => fadeIn(0, REST_FADE_MS), Math.max(0, ms));
        };
        const fadeInOn = (frame: NativeKeyboardFrame) => fadeIn(frame.height, slideLeft(frame));

        // A keyboard already up (another field had it) or already on its way: the
        // row joins it, fading over whatever is left of its slide — nothing, when it
        // has landed. Deferred a tick only because state can't be set from here.
        const initial = placedOn;
        if (isKeyboard(initial)) timer = setTimeout(() => fadeInOn(initial), 0);
        else restIn(Math.max(KEYBOARD_ARRIVAL_GRACE_MS, slideLeft(initial)));

        const unsubscribe = subscribeNativeKeyboard((next) => {
            const wasUp = isKeyboard(placedOn);
            placedOn = next;
            if (isKeyboard(next)) {
                // A fade still running from the slide up carries on untouched: same
                // animation, same length.
                if (wasUp && current.shown) apply({ ...current, cover: next.height, slideMs: next.duration });
                else fadeInOn(next);
            } else if (wasUp) {
                // Leaving: off at once, back at rest once it has gone — which only
                // shows if the editor kept focus (an iPad's hide key with a hardware
                // keyboard attached); a blur unmounts the row first.
                apply(RIDE_HIDDEN);
                restIn(slideLeft(next));
            } else if (!current.shown) {
                // Still waiting, and what arrived is no keyboard — the shortcuts bar.
                // Nothing more is coming, so rest as soon as it has landed.
                restIn(slideLeft(next));
            }
        });

        return () => {
            if (timer !== null) clearTimeout(timer);
            unsubscribe();
        };
    }, [active]);

    return ride;
};

/**
 * View-mode toggles behind a burger — endless scroll, spellcheck, dictation, the
 * writing timer. On desktop and phone these sit in an always-open bubble
 * ([EditorFooter]); on a tablet that bubble would be a second floating island
 * stacked under this row, so they hide here instead.
 *
 * The menu is only *revealed* on open, never mounted then: unmounting it would
 * tear down the dictation session it hosts ([EditorFooterActions]) the instant
 * the menu was closed. It does go when the whole row goes — see [EditorBottomBar]
 * for when that is — and takes any dictation with it, which is the right end for
 * a session with no focused editor left to dictate into.
 */
const ViewOptionsIsland = () => {
    const t = useTranslations("navbar");
    const [open, setOpen] = useState(false);
    const islandRef = useRef<HTMLDivElement>(null);

    // Dismiss on a tap outside the island. Registered in the *capture* phase so a
    // handler that stops propagation — every control in this row does, to keep the
    // tap off the editor — can't leave the menu stranded open.
    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            if (islandRef.current && !islandRef.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("pointerdown", onDown, true);
        return () => document.removeEventListener("pointerdown", onDown, true);
    }, [open]);

    return (
        <div className={styles.side_island} ref={islandRef}>
            <div className={join(styles.footer_menu, open ? styles.footer_menu_open : "")}>
                <EditorFooterActions />
            </div>
            <button
                type="button"
                aria-label={t("menu")}
                aria-expanded={open}
                className={styles.island_btn}
                onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen((prev) => !prev);
                }}
            >
                {/* Points at what the tap does, not at what is behind the button:
                    the menu opens upward out of this island, so up is "show me"
                    and down is "put it away". A burger here read as one more of
                    the format pill's alignment icons a few centimetres to the
                    left. */}
                {open ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
            </button>
        </div>
    );
};

/**
 * The row of floating chrome along the bottom of the screen while something is
 * being written on a touch device: undo/redo on the left, the format pill
 * ([MobileFormatToolbar]) in the middle, the view-mode burger on the right.
 *
 * Owns the positioning for all three. `--vv-inset` is how much an on-screen
 * keyboard covers, so the row rides its top edge; below KEYBOARD_MIN_HEIGHT it is
 * zeroed and the CSS floors the row at its resting height instead. See
 * .bar_row for why that cutoff is not simply "anything at all".
 *
 * Present exactly while an editor holds focus, and nothing else. It used to stay
 * mounted throughout and change shape underneath the reader: a lone burger over a
 * board — where every control behind it acts on a text editor that isn't there —
 * then undo/redo added once a panel with an editor was up, then the format pill
 * added again on focus. Three shapes for chrome nobody had asked for yet. Now
 * there is one shape and it means one thing. The price is that undo/redo and the
 * view toggles, which have nowhere else to live on a tablet, want a tap into the
 * script first.
 *
 * The flanking islands stay tablet-only: a phone has both elsewhere already —
 * undo/redo in the navbar's edit-mode cluster, the view toggles in the footer
 * bubble — and no width to spare for three islands.
 */
const EditorBottomBar = () => {
    const isTouch = useIsTouch();
    const isPhone = useIsPhone();
    // The editor being written in, resolved from the *panel* so a split answers
    // with the side holding focus rather than the one that happens to be primary.
    const historyEditor = useActiveEditor();
    // Whether it actually holds focus — which is not the same question as "is the
    // keyboard up": the screenplay search raises one over an <input> of its own,
    // and none of this row applies to that.
    const editorFocused = useEditorFocused(historyEditor);
    // Handed null, that hook keeps reporting whatever it last latched — it has
    // nothing to re-seed from and its consumers all need an editor anyway (see
    // useEditorFocused). Switching to a board is exactly that case, so pair it
    // with the editor still being there or the row survives the switch.
    const isWriting = !!historyEditor && editorFocused;

    // The iOS app announces each keyboard slide as it starts (see
    // useNativeKeyboardRide), which is all the row needs to get there on time.
    const nativeKeyboard = useHasNativeKeyboard();
    const nativeRide = useNativeKeyboardRide(nativeKeyboard && isTouch && isWriting);

    // Everywhere else, the visual viewport is all there is to go on.
    //
    // How much is covered at the bottom of the viewport right now. Only a real
    // keyboard is worth riding: dismissing one on an iPad leaves ~173px still
    // reported as covered (the region iOS reserves around its shortcuts bar,
    // nearly all of it empty), and following that parks the row a hand's width off
    // the screen edge with nothing under it.
    const bottomInset = useViewportBottomInset(isTouch && !nativeKeyboard);
    const keyboardCover = bottomInset >= KEYBOARD_MIN_HEIGHT ? bottomInset : 0;

    // Hidden while the keyboard moves, shown once it has stopped. WebKit reports
    // the keyboard in a few steps across its slide, so a row that follows it
    // lurches in those steps. One that waits for it just appears in place.
    // `settledInset` is the inset last held still for KEYBOARD_STILL_MS; while the
    // live one differs, the keyboard is on the move. Cleared on blur, so the next
    // focus waits for its own keyboard instead of flashing at rest just before it
    // arrives.
    const [settledInset, setSettledInset] = useState<number | null>(null);
    if (!isWriting && settledInset !== null) setSettledInset(null);
    useEffect(() => {
        if (!isTouch || !isWriting || nativeKeyboard) return;
        const timer = setTimeout(() => setSettledInset(bottomInset), KEYBOARD_STILL_MS);
        return () => clearTimeout(timer);
    }, [isTouch, isWriting, nativeKeyboard, bottomInset]);
    const keyboardMoving = settledInset !== bottomInset;

    const cover = nativeKeyboard ? nativeRide.cover : keyboardCover;
    const hidden = nativeKeyboard ? !nativeRide.shown : keyboardMoving;
    // Hiding is always instant; only showing and gliding take time.
    const riding = nativeKeyboard && !hidden;
    const fadeClass = riding ? (nativeRide.fadeTurn ? styles.bar_row_fade_b : styles.bar_row_fade_a) : "";
    const motion: React.CSSProperties = riding
        ? {
              animationDuration: `${nativeRide.fadeMs}ms`,
              animationTimingFunction: RIDE_EASE,
              transition: nativeRide.slideMs > 0 ? `bottom ${nativeRide.slideMs}ms ${RIDE_EASE}` : "none",
          }
        : {};

    const hasIslands = isTouch && !isPhone;

    // A drag across the row must never pan the page: this bar is fixed chrome, so
    // the pan would carry it off the screen (see usePagePanLock). The pill's own
    // sideways scroll and its upward menus are exempted there.
    const panLockRef = usePagePanLock<HTMLDivElement>();

    if (!isTouch || !isWriting) return null;

    return (
        <div
            ref={panLockRef}
            // Hidden rather than unmounted: unmounting would end a dictation
            // session and close any open menu every time the keyboard changed
            // height.
            className={join(styles.bar_row, hidden ? styles.bar_row_hidden : "", fadeClass)}
            inert={hidden}
            // Handed to CSS as a length rather than set as `bottom` outright, so
            // the rule can floor it against the resting height — see .bar_row.
            style={{ "--vv-inset": `${cover}px`, ...motion } as React.CSSProperties}
            // Keep the editor focused for EVERY tap in the row, islands included.
            // After the pointer events iOS fires a compat mousedown whose default
            // blurs the contenteditable; the per-control pointerdown preventDefault
            // doesn't suppress it. Most controls run an editor command that
            // re-asserts the DOM selection and masks the blur, but that reclaim is
            // unreliable on the mark-removal path (and absent on the element
            // trigger), randomly dropping the keyboard and tearing the bar down.
            // Preventing the mousedown default here stops the blur at the source
            // for all of them.
            onMouseDown={(e) => e.preventDefault()}
        >
            {/* Undo/redo, outside the pill rather than in it: they act on the
                document as a whole, not on the caret's block, and the pill's width
                is derived from the controls that do (--tb-base-width). */}
            {hasIslands && historyEditor && (
                <div className={styles.side_island}>
                    <HistoryControls editor={historyEditor} className={styles.island_btn} />
                </div>
            )}

            <MobileFormatToolbar />

            {hasIslands && <ViewOptionsIsland />}
        </div>
    );
};

export default EditorBottomBar;
