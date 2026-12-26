/**
 * Pure Apple subscription status helpers (no server imports, mirroring
 * `google-play-purchase.ts` so they can be unit-tested directly).
 *
 * Numeric values match `Status` in `@apple/app-store-server-library`:
 *   1 = ACTIVE, 2 = EXPIRED, 3 = BILLING_RETRY, 4 = BILLING_GRACE_PERIOD, 5 = REVOKED
 */
export const APPLE_STATUS = {
    ACTIVE: 1,
    EXPIRED: 2,
    BILLING_RETRY: 3,
    BILLING_GRACE_PERIOD: 4,
    REVOKED: 5,
} as const;

export interface AppleTransactionLike {
    expiresDate?: number;
    revocationDate?: number;
}

export interface AppleRenewalInfoLike {
    autoRenewStatus?: number;
    gracePeriodExpiresDate?: number;
}

export type AppleStatusVerdict =
    | { action: "grant"; expiresAt: number; autoRenewOff: boolean }
    | { action: "end" }
    | { action: "noop" };

/**
 * Whether a signed App Store transaction is unrevoked and still unexpired at `now`.
 */
export const isAppleTransactionGrantable = (
    tx: AppleTransactionLike,
    expiresAtOverride?: number,
    now = Date.now(),
): boolean => {
    const expiresAt = expiresAtOverride ?? tx.expiresDate;
    return !tx.revocationDate && typeof expiresAt === "number" && Number.isFinite(expiresAt) && expiresAt > now;
};

/**
 * Translate Apple's authoritative `getAllSubscriptionStatuses` status + latest
 * verified transaction/renewal into a single DB action. Mirrors `isGoogleEntitled`.
 */
export function evaluateAppleStatus(
    status: number | undefined,
    tx: AppleTransactionLike,
    renewal: AppleRenewalInfoLike | null,
    now = Date.now(),
): AppleStatusVerdict {
    if (status === APPLE_STATUS.REVOKED || status === APPLE_STATUS.EXPIRED || tx.revocationDate) {
        return { action: "end" };
    }

    if (status === APPLE_STATUS.ACTIVE) {
        if (!isAppleTransactionGrantable(tx, undefined, now)) return { action: "end" };
        return {
            action: "grant",
            expiresAt: tx.expiresDate!,
            autoRenewOff: renewal?.autoRenewStatus === 0,
        };
    }

    if (status === APPLE_STATUS.BILLING_GRACE_PERIOD) {
        const effectiveExpiry = Math.max(tx.expiresDate ?? 0, renewal?.gracePeriodExpiresDate ?? 0);
        if (!isAppleTransactionGrantable(tx, effectiveExpiry, now)) return { action: "end" };
        return {
            action: "grant",
            expiresAt: effectiveExpiry,
            autoRenewOff: renewal?.autoRenewStatus === 0,
        };
    }

    if (status === APPLE_STATUS.BILLING_RETRY) {
        // Keep access only if the already-paid period has not expired yet.
        return isAppleTransactionGrantable(tx, undefined, now) ? { action: "noop" } : { action: "end" };
    }

    return { action: "noop" };
}
