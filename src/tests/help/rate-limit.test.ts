import { afterEach, describe, expect, it, vi } from "vitest";
import { createRateLimiter } from "@src/lib/utils/rate-limit";
import { AppError } from "@src/lib/utils/api-errors";

describe("createRateLimiter", () => {
    afterEach(() => vi.useRealTimers());

    it("allows up to the limit, then refuses with a 429", () => {
        const limiter = createRateLimiter({ limit: 2, windowMs: 1000 });
        limiter.hit("a");
        limiter.hit("a");
        try {
            limiter.hit("a", "slow down");
            expect.unreachable();
        } catch (err) {
            expect(err).toBeInstanceOf(AppError);
            expect((err as AppError).statusCode).toBe(429);
            expect((err as AppError).message).toBe("slow down");
        }
    });

    it("counts each key on its own", () => {
        const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
        limiter.hit("a");
        expect(() => limiter.hit("b")).not.toThrow();
        expect(() => limiter.hit("a")).toThrow();
    });

    it("lets a key through again once the window has passed", () => {
        vi.useFakeTimers();
        const limiter = createRateLimiter({ limit: 1, windowMs: 1000 });
        limiter.hit("a");
        expect(() => limiter.hit("a")).toThrow();
        vi.advanceTimersByTime(1001);
        expect(() => limiter.hit("a")).not.toThrow();
    });
});
