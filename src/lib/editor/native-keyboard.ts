"use client";

import { useSyncExternalStore } from "react";
import { isTauri } from "@tauri-apps/api/core";

import { isIOS } from "@src/lib/utils/platform";

/**
 * The on-screen keyboard as UIKit announces it, relayed by the iOS shell
 * (src-tauri/gen/apple/Sources/Scenarly/main.mm) the moment each slide *starts*,
 * with where it will end and how long it takes.
 *
 * The page otherwise only sees the keyboard through the visual viewport, which
 * WebKit moves in a few late steps across the slide, the last one well after the
 * keyboard has stopped. Chrome that waits on those readings shows up late on the
 * way up and lingers on the way down. This tells it up front instead.
 *
 * Only the iOS app relays these; everywhere else nothing ever arrives, and
 * consumers stay on the visual viewport (see hasNativeKeyboard).
 */

/** Window event the iOS shell dispatches, once per keyboard slide. */
const NATIVE_KEYBOARD_EVENT = "scenarly:keyboard";

export interface NativeKeyboardFrame {
    /**
     * Px the keyboard will cover at the bottom of the web view once this slide
     * ends. 0 when it is leaving, or is not docked to the bottom edge (a floating
     * or split iPad keyboard). Unfloored: the region iOS reserves for its
     * hardware-keyboard shortcuts bar comes through as-is (see KEYBOARD_MIN_HEIGHT).
     */
    height: number;
    /** Length of the slide, ms. 0 for an instant change. */
    duration: number;
    /** performance.now() when the slide was announced, i.e. when it began. */
    at: number;
}

let latest: NativeKeyboardFrame | null = null;
const listeners = new Set<(frame: NativeKeyboardFrame) => void>();

// Installed at module load rather than per consumer, so a keyboard that slid up
// before anything subscribed is still on record for the first one that does.
if (typeof window !== "undefined") {
    window.addEventListener(NATIVE_KEYBOARD_EVENT, (event) => {
        const detail = (event as CustomEvent<{ height?: unknown; duration?: unknown }>).detail;
        const height = detail?.height;
        const duration = detail?.duration;
        if (typeof height !== "number" || typeof duration !== "number") return;
        const frame: NativeKeyboardFrame = { height, duration, at: performance.now() };
        latest = frame;
        listeners.forEach((listener) => listener(frame));
    });
}

/** The last slide announced, or null when no keyboard has been seen yet. */
export const latestNativeKeyboard = (): NativeKeyboardFrame | null => latest;

/** Called with every slide as it is announced. Returns the unsubscribe. */
export const subscribeNativeKeyboard = (listener: (frame: NativeKeyboardFrame) => void): (() => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

/**
 * Whether keyboard slides are relayed here at all: the iOS app. Its web assets
 * ship inside the same build as the native side that relays them, so this can be
 * known before the first keyboard rather than inferred from one arriving.
 */
export const hasNativeKeyboard = (): boolean => isTauri() && isIOS();

const subscribeNever = () => () => {};

/** hasNativeKeyboard, false during SSR and the hydration render. */
export const useHasNativeKeyboard = (): boolean =>
    useSyncExternalStore(subscribeNever, hasNativeKeyboard, () => false);
