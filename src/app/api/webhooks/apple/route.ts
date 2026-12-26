import { NextRequest, NextResponse } from "next/server";
import { AppleVerificationError, hasAppleApiCredentials, verifyAppleNotification } from "@src/lib/apple-jws";
import { logger } from "@src/lib/utils/logger";
import * as SubscriptionService from "@src/server/service/subscription-service";

let warnedMissingApiCredentials = false;

/**
 * App Store Server Notifications V2.
 * https://developer.apple.com/documentation/appstoreservernotifications/notificationtype
 *
 * When App Store Server API credentials (`APPLE_IAP_KEY_ID`,
 * `APPLE_IAP_ISSUER_ID`, `APPLE_IAP_PRIVATE_KEY`) are configured, every
 * notification only triggers a fresh read from Apple via `syncApple()` — the
 * same authoritative model `webhooks/stripe` and `webhooks/google` use, so
 * replayed or out-of-order notifications can never resurrect a refunded plan
 * or cancel an active Stripe subscription.
 *
 * Until those credentials are set, falls back to guarded payload handling
 * (ignoring revoked/expired transactions and refusing to overwrite an active
 * non-Apple subscription or move an Apple expiry backward).
 */
export async function POST(req: NextRequest) {
    const body = (await req.json().catch(() => ({}))) as { signedPayload?: string };
    if (!body.signedPayload) return NextResponse.json({ error: "Missing signedPayload" }, { status: 400 });

    let type: string, subtype: string | undefined, tx, renewal;
    try {
        ({ type, subtype, transaction: tx, renewal } = await verifyAppleNotification(body.signedPayload));
    } catch (e) {
        const status = e instanceof AppleVerificationError ? e.statusCode : 400;
        logger.warn("[Apple webhook] Rejected payload", { status, error: e });
        return NextResponse.json({ error: "Invalid payload" }, { status });
    }

    if (!tx) return NextResponse.json({ received: true });

    if (hasAppleApiCredentials()) {
        try {
            const subscriber = await SubscriptionService.syncApple(tx);
            if (subscriber) {
                logger.info("[Apple webhook] Synced", { type, subtype, ...subscriber, environment: tx.environment });
            } else {
                logger.warn("[Apple webhook] No account for transaction", {
                    type,
                    originalTransactionId: tx.originalTransactionId,
                });
            }
        } catch (e) {
            const status = e instanceof AppleVerificationError ? e.statusCode : 503;
            logger.error("[Apple webhook] Failed to sync with App Store Server API", { status, type, error: e });
            // An unknown originalTransactionId will not improve on retry.
            if (status === 403) return NextResponse.json({ received: true });
            return NextResponse.json({ error: "Could not handle notification" }, { status: 503 });
        }
        return NextResponse.json({ received: true });
    }

    if (!warnedMissingApiCredentials) {
        warnedMissingApiCredentials = true;
        logger.warn(
            "[Apple webhook] APPLE_IAP_KEY_ID / APPLE_IAP_ISSUER_ID / APPLE_IAP_PRIVATE_KEY are not all configured; falling back to guarded notification payloads.",
        );
    }

    const subscriber = await SubscriptionService.getAppleSubscriber(tx);
    if (!subscriber) {
        logger.warn("[Apple webhook] No account for transaction", { type, originalTransactionId: tx.originalTransactionId });
        return NextResponse.json({ received: true });
    }

    switch (type) {
        case "SUBSCRIBED":
        case "DID_RENEW":
        case "OFFER_REDEEMED":
        case "RENEWAL_EXTENDED":
        case "RENEWAL_EXTENSION":
        case "REFUND_REVERSED":
        case "DID_CHANGE_RENEWAL_PREF":
            await SubscriptionService.grantApple(subscriber, tx, renewal?.autoRenewStatus === 0);
            break;

        case "DID_CHANGE_RENEWAL_STATUS":
            await SubscriptionService.setAppleAutoRenew(tx, renewal?.autoRenewStatus !== 0);
            break;

        case "DID_FAIL_TO_RENEW":
            if (!tx.revocationDate && renewal?.gracePeriodExpiresDate && renewal.gracePeriodExpiresDate > Date.now()) {
                await SubscriptionService.extendApple(tx, new Date(renewal.gracePeriodExpiresDate));
            }
            break;

        case "EXPIRED":
        case "GRACE_PERIOD_EXPIRED":
        case "REVOKE":
        case "REFUND":
            await SubscriptionService.endApple(tx);
            break;
    }

    logger.info("[Apple webhook] Handled", { type, subtype, ...subscriber, environment: tx.environment });
    return NextResponse.json({ received: true });
}
