import { describe, expect, it } from "vitest";
import { APPLE_STATUS, evaluateAppleStatus, isAppleTransactionGrantable } from "@src/lib/apple-subscription";

const NOW = Date.parse("2026-12-26T12:00:00Z");
const LATER = Date.parse("2027-01-26T12:00:00Z");
const GRACE_END = Date.parse("2027-01-02T12:00:00Z");
const EARLIER = Date.parse("2026-12-20T12:00:00Z");

describe("isAppleTransactionGrantable", () => {
    it("allows only unrevoked, unexpired transactions", () => {
        expect(isAppleTransactionGrantable({ expiresDate: LATER }, undefined, NOW)).toBe(true);
        expect(isAppleTransactionGrantable({ expiresDate: EARLIER }, undefined, NOW)).toBe(false);
        expect(isAppleTransactionGrantable({ expiresDate: NOW }, undefined, NOW)).toBe(false);
        expect(isAppleTransactionGrantable({ expiresDate: LATER, revocationDate: EARLIER }, undefined, NOW)).toBe(false);
        expect(isAppleTransactionGrantable({}, undefined, NOW)).toBe(false);
    });
});

describe("evaluateAppleStatus", () => {
    it("grants ACTIVE subscriptions only while unrevoked and unexpired", () => {
        expect(evaluateAppleStatus(APPLE_STATUS.ACTIVE, { expiresDate: LATER }, { autoRenewStatus: 1 }, NOW)).toEqual({
            action: "grant",
            expiresAt: LATER,
            autoRenewOff: false,
        });
        expect(evaluateAppleStatus(APPLE_STATUS.ACTIVE, { expiresDate: LATER }, { autoRenewStatus: 0 }, NOW)).toEqual({
            action: "grant",
            expiresAt: LATER,
            autoRenewOff: true,
        });
        expect(evaluateAppleStatus(APPLE_STATUS.ACTIVE, { expiresDate: EARLIER }, null, NOW)).toEqual({
            action: "end",
        });
        expect(
            evaluateAppleStatus(APPLE_STATUS.ACTIVE, { expiresDate: LATER, revocationDate: EARLIER }, null, NOW),
        ).toEqual({ action: "end" });
    });

    it("uses the later of expiresDate and gracePeriodExpiresDate during billing grace", () => {
        expect(
            evaluateAppleStatus(
                APPLE_STATUS.BILLING_GRACE_PERIOD,
                { expiresDate: EARLIER },
                { autoRenewStatus: 1, gracePeriodExpiresDate: GRACE_END },
                NOW,
            ),
        ).toEqual({
            action: "grant",
            expiresAt: GRACE_END,
            autoRenewOff: false,
        });
        expect(
            evaluateAppleStatus(
                APPLE_STATUS.BILLING_GRACE_PERIOD,
                { expiresDate: EARLIER },
                { gracePeriodExpiresDate: EARLIER },
                NOW,
            ),
        ).toEqual({ action: "end" });
    });

    it("ends EXPIRED, REVOKED, and lapsed BILLING_RETRY subscriptions", () => {
        expect(evaluateAppleStatus(APPLE_STATUS.EXPIRED, { expiresDate: LATER }, null, NOW)).toEqual({ action: "end" });
        expect(evaluateAppleStatus(APPLE_STATUS.REVOKED, { expiresDate: LATER }, null, NOW)).toEqual({ action: "end" });
        expect(evaluateAppleStatus(APPLE_STATUS.BILLING_RETRY, { expiresDate: EARLIER }, null, NOW)).toEqual({
            action: "end",
        });
        expect(evaluateAppleStatus(APPLE_STATUS.BILLING_RETRY, { expiresDate: LATER }, null, NOW)).toEqual({
            action: "noop",
        });
    });
});
