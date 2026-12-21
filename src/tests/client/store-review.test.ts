import { describe, expect, it } from "vitest";
import {
    applyExitToReviewState,
    createInitialReviewState,
    localDayKey,
    recordOpenInState,
    REVIEW_COOLDOWN_MS,
    REVIEW_MIN_DAYS_SINCE_FIRST_OPEN,
    REVIEW_MIN_SESSION_MS,
} from "@src/lib/utils/store-review";

const DAY_MS = 24 * 60 * 60 * 1000;
const BASE = new Date(2026, 11, 1, 12, 0, 0).getTime();

describe("store-review trigger rules", () => {
    it("formats local calendar days as YYYY-MM-DD", () => {
        expect(localDayKey(new Date(2026, 0, 5, 9, 30).getTime())).toBe("2026-01-05");
        expect(localDayKey(new Date(2026, 11, 21, 22, 0).getTime())).toBe("2026-12-21");
    });

    it("deduplicates same-day opens and caps tracked active days to 10", () => {
        let state = createInitialReviewState(BASE);
        state = recordOpenInState(state, BASE + 60_000);
        expect(state.activeDays).toHaveLength(1);

        for (let i = 1; i <= 12; i++) {
            state = recordOpenInState(state, BASE + i * DAY_MS);
        }
        expect(state.activeDays).toHaveLength(10);
        expect(state.activeDays[9]).toBe(localDayKey(BASE + 12 * DAY_MS));
    });

    it("does not count short bounces as qualifying sessions", () => {
        const start = createInitialReviewState(BASE);
        const { next, shouldPrompt } = applyExitToReviewState(
            start,
            { sessionDurationMs: REVIEW_MIN_SESSION_MS - 1, isReadOnly: false },
            BASE + 10 * DAY_MS,
        );
        expect(next.qualifyingSessions).toBe(0);
        expect(shouldPrompt).toBe(false);
    });

    it("requires age floor, 3 distinct active days, and 3 qualifying sessions", () => {
        let state = createInitialReviewState(BASE);
        // Day 0, session 1 (qualifies) -> not enough days or age.
        let res = applyExitToReviewState(state, { sessionDurationMs: REVIEW_MIN_SESSION_MS, isReadOnly: false }, BASE);
        state = res.next;
        expect(res.shouldPrompt).toBe(false);
        expect(state.qualifyingSessions).toBe(1);

        // Day 2, session 2 -> still < 3 days and < 5 days age.
        res = applyExitToReviewState(
            state,
            { sessionDurationMs: REVIEW_MIN_SESSION_MS, isReadOnly: false },
            BASE + 2 * DAY_MS,
        );
        state = res.next;
        expect(res.shouldPrompt).toBe(false);
        expect(state.activeDays).toHaveLength(2);
        expect(state.qualifyingSessions).toBe(2);

        // Day 4, session 3 -> 3 active days & 3 qualifying sessions, but still < 5 days since first open.
        res = applyExitToReviewState(
            state,
            { sessionDurationMs: REVIEW_MIN_SESSION_MS, isReadOnly: false },
            BASE + 4 * DAY_MS,
        );
        state = res.next;
        expect(res.shouldPrompt).toBe(false);
        expect(state.activeDays).toHaveLength(3);
        expect(state.qualifyingSessions).toBe(3);

        // Day 5, read-only session -> skipped even though every other rule passes.
        const day5 = BASE + REVIEW_MIN_DAYS_SINCE_FIRST_OPEN * DAY_MS;
        res = applyExitToReviewState(state, { sessionDurationMs: REVIEW_MIN_SESSION_MS, isReadOnly: true }, day5);
        state = res.next;
        expect(res.shouldPrompt).toBe(false);
        expect(state.lastPromptedAt).toBeNull();

        // Day 5, short bounce -> skipped.
        res = applyExitToReviewState(state, { sessionDurationMs: 1000, isReadOnly: false }, day5);
        state = res.next;
        expect(res.shouldPrompt).toBe(false);

        // Day 5, real writable session -> prompts and stamps lastPromptedAt.
        res = applyExitToReviewState(state, { sessionDurationMs: REVIEW_MIN_SESSION_MS, isReadOnly: false }, day5);
        state = res.next;
        expect(res.shouldPrompt).toBe(true);
        expect(state.lastPromptedAt).toBe(day5);

        // Before cooldown ends -> stays silent.
        const tooSoon = applyExitToReviewState(
            state,
            { sessionDurationMs: REVIEW_MIN_SESSION_MS, isReadOnly: false },
            day5 + REVIEW_COOLDOWN_MS - 1000,
        );
        expect(tooSoon.shouldPrompt).toBe(false);

        // Once cooldown elapses -> eligible again.
        const afterCooldown = applyExitToReviewState(
            state,
            { sessionDurationMs: REVIEW_MIN_SESSION_MS, isReadOnly: false },
            day5 + REVIEW_COOLDOWN_MS,
        );
        expect(afterCooldown.shouldPrompt).toBe(true);
    });
});
