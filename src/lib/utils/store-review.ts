import { invoke, isTauri } from "@tauri-apps/api/core";
import { isAndroid, isIOS } from "./platform";

export const STORE_REVIEW_STORAGE_KEY = "scenarly:store-review";

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

/** Minimum days since the user first opened a project on this device. */
export const REVIEW_MIN_DAYS_SINCE_FIRST_OPEN = 5;
/** Minimum distinct local calendar days with project usage. */
export const REVIEW_MIN_ACTIVE_DAYS = 3;
/** Minimum time spent in a project for a session to count (filters quick bounces). */
export const REVIEW_MIN_SESSION_MS = 2 * MINUTE_MS;
/** Minimum completed qualifying sessions before asking (no PDF export required). */
export const REVIEW_MIN_QUALIFYING_SESSIONS = 3;
/** Minimum gap between native OS review requests (comfortably under store quotas). */
export const REVIEW_COOLDOWN_MS = 120 * DAY_MS;
/** Delay after navigating back so the prompt appears calmly over the Projects list. */
export const REVIEW_PROMPT_DELAY_MS = 300;

const MAX_TRACKED_DAYS = 10;

export interface StoreReviewState {
    firstSeenAt: number;
    activeDays: string[];
    qualifyingSessions: number;
    lastPromptedAt: number | null;
}

export interface ReviewExitContext {
    sessionDurationMs: number;
    isReadOnly: boolean;
}

/** Local calendar day key (YYYY-MM-DD). */
export function localDayKey(timestampMs: number): string {
    const d = new Date(timestampMs);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

export function isNativeMobileReviewSupported(): boolean {
    return isTauri() && (isIOS() || isAndroid());
}

function addActiveDay(days: string[], dayKey: string): string[] {
    if (days.includes(dayKey)) return days;
    return [...days, dayKey].slice(-MAX_TRACKED_DAYS);
}

export function createInitialReviewState(nowMs: number): StoreReviewState {
    return {
        firstSeenAt: nowMs,
        activeDays: [localDayKey(nowMs)],
        qualifyingSessions: 0,
        lastPromptedAt: null,
    };
}

export function recordOpenInState(prev: StoreReviewState | null, nowMs: number): StoreReviewState {
    if (!prev) return createInitialReviewState(nowMs);
    return {
        ...prev,
        activeDays: addActiveDay(prev.activeDays, localDayKey(nowMs)),
    };
}

/** Apply a project exit to persisted state and decide whether to request a native review. */
export function applyExitToReviewState(
    prev: StoreReviewState | null,
    exit: ReviewExitContext,
    nowMs: number,
): { next: StoreReviewState; shouldPrompt: boolean } {
    const base = recordOpenInState(prev, nowMs);
    const qualified = exit.sessionDurationMs >= REVIEW_MIN_SESSION_MS;
    const qualifyingSessions = qualified ? base.qualifyingSessions + 1 : base.qualifyingSessions;

    const cooldownElapsed = base.lastPromptedAt === null || nowMs - base.lastPromptedAt >= REVIEW_COOLDOWN_MS;
    const ageElapsed = nowMs - base.firstSeenAt >= REVIEW_MIN_DAYS_SINCE_FIRST_OPEN * DAY_MS;

    const shouldPrompt =
        qualified &&
        !exit.isReadOnly &&
        ageElapsed &&
        base.activeDays.length >= REVIEW_MIN_ACTIVE_DAYS &&
        qualifyingSessions >= REVIEW_MIN_QUALIFYING_SESSIONS &&
        cooldownElapsed;

    return {
        next: {
            ...base,
            qualifyingSessions,
            lastPromptedAt: shouldPrompt ? nowMs : base.lastPromptedAt,
        },
        shouldPrompt,
    };
}

function readReviewState(): StoreReviewState | null {
    try {
        const raw = window.localStorage.getItem(STORE_REVIEW_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<StoreReviewState>;
        if (
            typeof parsed.firstSeenAt !== "number" ||
            !Number.isFinite(parsed.firstSeenAt) ||
            !Array.isArray(parsed.activeDays) ||
            typeof parsed.qualifyingSessions !== "number" ||
            !Number.isFinite(parsed.qualifyingSessions)
        ) {
            return null;
        }
        return {
            firstSeenAt: parsed.firstSeenAt,
            activeDays: parsed.activeDays.filter((d): d is string => typeof d === "string").slice(-MAX_TRACKED_DAYS),
            qualifyingSessions: Math.max(0, Math.floor(parsed.qualifyingSessions)),
            lastPromptedAt:
                typeof parsed.lastPromptedAt === "number" && Number.isFinite(parsed.lastPromptedAt)
                    ? parsed.lastPromptedAt
                    : null,
        };
    } catch {
        return null;
    }
}

function writeReviewState(state: StoreReviewState): void {
    try {
        window.localStorage.setItem(STORE_REVIEW_STORAGE_KEY, JSON.stringify(state));
    } catch {
        /* localStorage unavailable — skip silently. */
    }
}

/** Record that a project was opened on native mobile so distinct active days accumulate. */
export function recordReviewProjectOpen(nowMs = Date.now()): void {
    if (!isNativeMobileReviewSupported()) return;
    const next = recordOpenInState(readReviewState(), nowMs);
    writeReviewState(next);
}

/** Record leaving a project via Back to projects and request the OS review dialog when eligible. */
export function recordReviewProjectExitAndMaybePrompt(exit: ReviewExitContext, nowMs = Date.now()): void {
    if (!isNativeMobileReviewSupported()) return;
    const { next, shouldPrompt } = applyExitToReviewState(readReviewState(), exit, nowMs);
    writeReviewState(next);
    if (!shouldPrompt) return;

    // Delay briefly so the native dialog appears calmly over the Projects list after navigation.
    setTimeout(() => {
        void invoke("request_in_app_review").catch(() => {});
    }, REVIEW_PROMPT_DELAY_MS);
}
