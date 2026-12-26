/**
 * Plan entitlements, fed by three stores that must never bill one plan twice.
 *
 * Stripe bills the web and Windows apps; Apple bills the App Store builds
 * (iOS and macOS); Google bills the Google Play build (Android). Each plan a
 * user holds is one Subscription row naming the store that bills it, and
 * every write goes through here so that:
 *
 *  - a store's event only ever reaches the row it created — events are
 *    resolved by (provider, providerId), so a late "expired" from Stripe
 *    cannot touch a plan the user has since bought from Apple, and vice versa;
 *  - the checkout and purchase entry points refuse to sell a plan the user
 *    already holds (`assertNotSubscribed`) instead of stacking one on the other;
 *  - the one race that can still slip through (two stores charged for the
 *    same plan before either settled) resolves in the app store's favour,
 *    because the user manages that subscription from their device: the Stripe
 *    one is set to stop at period end rather than bill on.
 *
 * The stores remain the source of truth for money; the rows only mirror
 * enough of their state to gate features and to route their events.
 */

import Stripe from "stripe";
import { SubscriptionRepository } from "../repository/subscription-repository";
import * as UserService from "./user-service";
import * as CloudLapseService from "./cloud-lapse-service";
import {
    googleProductId,
    isSubscriptionActive,
    Period,
    PERIODS,
    Plan,
    PLAN_NAMES,
    planForAppleProduct,
    planForGoogleProduct,
    PLANS,
    PLANS_ON_SALE,
} from "@src/lib/plans";
import { ConflictError, ForbiddenError } from "@src/lib/utils/api-utils";
import { logger } from "@src/lib/utils/logger";
import { maskEmail } from "@src/lib/utils/misc";
import {
    sendCancellationConfirmationEmail,
    sendDeletionCancellationEmail,
    sendInternalAlertEmail,
    sendSubscriptionConfirmationEmail,
    sendWithdrawalConfirmationEmail,
} from "@src/lib/mail/mail";
import { withdrawalDeadline, withdrawalRefund } from "@src/lib/withdrawal";
import { getAppleSubscriptionStatus, type AppleTransaction } from "@src/lib/apple-jws";
import { evaluateAppleStatus, isAppleTransactionGrantable } from "@src/lib/apple-subscription";
import { acknowledgeGooglePurchase, cancelGooglePurchase, getGooglePurchase } from "@src/lib/google-play";
import { GooglePurchase, isGoogleEntitled } from "@src/lib/google-play-purchase";

const repository = new SubscriptionRepository();

/** What a store event resolves to. */
export type Subscriber = { userId: string; plan: Plan };

let stripeClient: Stripe | undefined;
export const getStripe = () => (stripeClient ??= new Stripe(process.env.STRIPE_SECRET_KEY!));

/** Stripe prices per plan and period; unset until sold. */
const STRIPE_PRICE_IDS: Record<Plan, Record<Period, string | undefined>> = {
    CLOUD: { MONTHLY: process.env.STRIPE_CLOUD_MONTHLY_PRICE_ID, YEARLY: process.env.STRIPE_CLOUD_YEARLY_PRICE_ID },
};

export const planForStripePrice = (priceId: string): Plan | null =>
    PLANS.find((plan) => Object.values(STRIPE_PRICE_IDS[plan]).includes(priceId)) ?? null;

export function stripePriceFor(plan: Plan, period: Period): string {
    const priceId = STRIPE_PRICE_IDS[plan][period];
    if (!priceId) throw new ForbiddenError(`${plan} has no ${period} Stripe price configured`);
    return priceId;
}

// Stripe amounts are in the currency's smallest unit, except these, which have none.
const ZERO_DECIMAL_CURRENCIES = new Set([
    "bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "ugx", "vnd", "vuv", "xaf", "xof", "xpf",
]);

// Short TTL cache + in-flight deduplication so public /api/stripe/prices traffic
// cannot hammer Stripe's API on every page load.
const STRIPE_PRICE_CACHE_TTL_MS = 10 * 60 * 1000;
const stripePriceCache = new Map<string, { price: Stripe.Price; expiresAt: number }>();
const stripePriceInFlight = new Map<string, Promise<Stripe.Price>>();

async function retrieveStripePrice(priceId: string): Promise<Stripe.Price> {
    const cached = stripePriceCache.get(priceId);
    if (cached && cached.expiresAt > Date.now()) return cached.price;

    const existing = stripePriceInFlight.get(priceId);
    if (existing) return existing;

    const pending = getStripe()
        .prices.retrieve(priceId, { expand: ["currency_options"] })
        .then((price) => {
            stripePriceCache.set(priceId, { price, expiresAt: Date.now() + STRIPE_PRICE_CACHE_TTL_MS });
            return price;
        })
        .finally(() => {
            stripePriceInFlight.delete(priceId);
        });
    stripePriceInFlight.set(priceId, pending);
    return pending;
}

/**
 * Each on-sale period of `plan`, formatted in `currency` when Stripe has that
 * price configured for it (Adaptive Pricing / manual currency_options in the
 * Dashboard) — the price's own currency otherwise, so every plan always shows
 * a price. Formatted with `locale` so it renders like the rest of the page.
 */
export async function stripeDisplayPrices(
    plan: Plan,
    currency: string | undefined,
    locale: string,
): Promise<Partial<Record<Period, string>>> {
    const result: Partial<Record<Period, string>> = {};
    for (const period of PERIODS) {
        const priceId = STRIPE_PRICE_IDS[plan][period];
        if (!priceId) continue;

        const price = await retrieveStripePrice(priceId);
        const useCurrency = currency && price.currency_options?.[currency] ? currency : price.currency;
        const unitAmount =
            useCurrency === price.currency ? price.unit_amount : price.currency_options?.[useCurrency]?.unit_amount;
        if (unitAmount == null) continue;

        result[period] = formatStripeAmount(unitAmount, useCurrency, locale);
    }
    return result;
}

/** A Stripe amount (smallest currency unit) as a localized price. */
function formatStripeAmount(unitAmount: number, currency: string, locale: string): string {
    const amount = ZERO_DECIMAL_CURRENCIES.has(currency) ? unitAmount : unitAmount / 100;
    return new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);
}

export function assertOnSale(plan: Plan): void {
    if (!PLANS_ON_SALE.includes(plan)) throw new ForbiddenError(`${plan} is not on sale`);
}

export const getSubscriptions = (userId: string) => repository.fetchByUser(userId);

const getSubscription = async (userId: string, plan: Plan) =>
    (await repository.fetchByUser(userId)).find((row) => row.plan === plan);

/** Refuse to sell a plan to someone who already holds it, from either store. */
export async function assertNotSubscribed(userId: string, plan: Plan): Promise<void> {
    if (isSubscriptionActive(await getSubscription(userId, plan))) throw new ConflictError("Already subscribed");
}

/** Wind down everything before the account row goes (see account-deletion-service). */
export async function cancelAllForDeletion(userId: string): Promise<void> {
    const now = new Date();
    // Read now: the account, and its address, is gone once this returns.
    const user = await UserService.getUserFromId(userId);
    for (const row of await repository.fetchByUser(userId)) {
        if (!isSubscriptionActive(row)) continue;
        if (row.provider === "STRIPE") {
            // Immediately, not at period end: the account is gone, so there is
            // nothing left to keep active — and once the row is deleted we can
            // no longer map the subscription back to anyone.
            await getStripe().subscriptions.cancel(row.providerId);
            if (user) void sendDeletionCancellationEmail(user.email, PLAN_NAMES[row.plan], now);
        } else if (row.provider === "GOOGLE") {
            // Play lets us stop the renewal, not end the period already paid
            // for — and nobody is left to use it, which the mail says.
            await cancelGooglePurchase(googleProductId(row.plan), row.providerId);
            if (user) void sendDeletionCancellationEmail(user.email, PLAN_NAMES[row.plan], now);
        } else if (row.provider === "APPLE") {
            // Only the user can cancel an App Store subscription, from their
            // Apple ID settings; logged so support can point them there.
            logger.info("[Subscription] Deleted account still had an App Store subscription", {
                userId,
                plan: row.plan,
                originalTransactionId: row.providerId,
            });
        }
    }
}

/* Grants */

/**
 * Give a plan away until `expiresAt`: a store reviewer who must see every
 * plan without buying one, or a goodwill gesture from support. Who holds a
 * grant is data, set from the admin panel, so nothing about
 * it lives in the source. Nothing is billed and nothing renews, hence
 * `cancelled`. A plan a store is billing is never replaced — its events
 * would no longer find their row while the user went on paying.
 */
export async function grantPlan(userId: string, plan: Plan, expiresAt: Date) {
    const current = await getSubscription(userId, plan);
    if (current && current.provider !== "GRANT" && isSubscriptionActive(current)) {
        throw new ConflictError(`${plan} is already billed through ${current.provider}`);
    }
    await repository.upsert(userId, plan, {
        provider: "GRANT",
        // Unique per provider, and a user can hold a grant of each plan.
        providerId: `${userId}:${plan}`,
        expiresAt,
        cancelled: true,
    });
    planExtended(userId);
    logger.info("[Subscription] Plan granted", { userId, plan, expiresAt });
}

/** Take a granted plan back now. No store is involved, so the row just goes. */
export async function revokeGrant(userId: string, plan: Plan) {
    const current = await getSubscription(userId, plan);
    if (current?.provider !== "GRANT") throw new ConflictError(`${plan} is not a granted plan`);
    await repository.delete(userId, plan);
    logger.info("[Subscription] Grant revoked", { userId, plan });
}

/* Stripe */

/**
 * checkout.session.completed — a plan was just paid for. `subscription` comes
 * with its latest invoice expanded, for the confirmation mail.
 */
export async function activateStripe(userId: string, plan: Plan, subscription: Stripe.Subscription) {
    const current = await getSubscription(userId, plan);
    // Stripe may deliver the event more than once; only the first confirms.
    const isNew = current?.providerId !== subscription.id;
    if ((current?.provider === "APPLE" || current?.provider === "GOOGLE") && isSubscriptionActive(current)) {
        // Only reachable by racing a checkout against an app store purchase.
        // The store's next notification takes the plan back and stops this
        // Stripe subscription (see stopLiveStripe); logged so it is not a mystery.
        logger.warn("[Subscription] Stripe checkout completed over a live app store subscription", {
            userId,
            plan,
            store: current.provider,
            stripeSubscriptionId: subscription.id,
        });
    }
    const periodEnd = stripePeriodEnd(subscription);
    if (!periodEnd) return;
    await repository.upsert(userId, plan, {
        provider: "STRIPE",
        providerId: subscription.id,
        expiresAt: periodEnd,
        cancelled: false,
    });
    planExtended(userId);

    if (isNew) await confirmStripeSubscription(userId, plan, subscription, periodEnd);
}

async function confirmStripeSubscription(userId: string, plan: Plan, subscription: Stripe.Subscription, renewsOn: Date) {
    const user = await UserService.getUserFromId(userId);
    const invoice = typeof subscription.latest_invoice === "object" ? subscription.latest_invoice : null;
    const interval = subscription.items.data[0]?.price.recurring?.interval;
    if (!user || !invoice || (interval !== "month" && interval !== "year")) {
        logger.warn("[Subscription] Could not send the subscription confirmation", { userId, subscriptionId: subscription.id });
        return;
    }
    void sendSubscriptionConfirmationEmail(user.email, {
        planName: PLAN_NAMES[plan],
        price: formatStripeAmount(invoice.amount_paid, invoice.currency, "en"),
        period: interval,
        renewsOn,
        withdrawUntil: lastWithdrawalDay(subscription),
    });
}

/**
 * Bring the plan in line with the Stripe subscription as it stands now — on a
 * renewal paid or failed, a cancellation toggled, or the subscription ending.
 * Every such event lands here with only the subscription id: Stripe does not
 * deliver events in order, so the subscription is read fresh rather than
 * taken from the event, and a late "active" cannot reopen an ended plan.
 */
export async function syncStripe(subscriptionId: string) {
    // No row means it is not ours, or the plan has since moved to Apple.
    const row = await repository.fetchByProviderId("STRIPE", subscriptionId);
    if (!row) return;

    const subscription = await getStripe().subscriptions.retrieve(subscriptionId);

    // Stripe advances the period on a renewal attempt before the charge
    // succeeds, so the period end alone would extend the plan through a
    // failed payment. `past_due` keeps access while Stripe retries (the same
    // grace Apple grants); the terminal states end it.
    if (["canceled", "unpaid", "incomplete_expired", "paused"].includes(subscription.status)) {
        await endStripe(subscription.id);
        return;
    }

    const periodEnd = stripePeriodEnd(subscription);
    if (!periodEnd) return;
    await repository.update(row.userId, row.plan, {
        expiresAt: periodEnd,
        // A cancellation set from the Dashboard may name a date instead of the period end.
        cancelled: subscription.cancel_at_period_end || subscription.cancel_at !== null,
    });
    planExtended(row.userId);
}

/** The subscription an invoice bills, if any — read fresh, whatever API version the webhook payload uses. */
export async function stripeInvoiceSubscription(invoiceId: string): Promise<string | null> {
    const invoice = await getStripe().invoices.retrieve(invoiceId);
    const subscription = invoice.parent?.subscription_details?.subscription;
    if (!subscription) return null;
    return typeof subscription === "string" ? subscription : subscription.id;
}

/** customer.subscription.deleted — the subscription is gone for good. */
export async function endStripe(subscriptionId: string) {
    const row = await repository.fetchByProviderId("STRIPE", subscriptionId);
    if (row) await repository.update(row.userId, row.plan, { expiresAt: endedNow(row.expiresAt), cancelled: false });
}

/** Cancel at period end, or undo that cancellation, on the user's live Stripe subscription for `plan`. */
export async function setStripeAutoRenew(userId: string, plan: Plan, renew: boolean) {
    const row = await getSubscription(userId, plan);
    if (!row || row.provider !== "STRIPE" || !isSubscriptionActive(row)) {
        throw new ConflictError("No Stripe subscription to update");
    }
    const subscription = await getStripe().subscriptions.update(row.providerId, { cancel_at_period_end: !renew });
    await repository.update(userId, plan, { cancelled: !renew });

    // A cancellation is confirmed in writing (Code de la consommation, L.215-1-1).
    const user = !renew && !row.cancelled ? await UserService.getUserFromId(userId) : null;
    if (user) {
        const now = new Date();
        const withdrawUntil = now < withdrawalDeadline(stripeStart(subscription)) ? lastWithdrawalDay(subscription) : null;
        void sendCancellationConfirmationEmail(user.email, {
            planName: PLAN_NAMES[plan],
            at: now,
            endsOn: row.expiresAt,
            withdrawUntil,
        });
    }
}

/* Stripe: right of withdrawal */

type WithdrawalQuote = {
    subscription: Stripe.Subscription;
    invoice: Stripe.Invoice | null;
    until: Date;
    /** Smallest currency unit, tax included, in the invoice's currency. */
    refundAmount: number;
    currency: string;
};

/**
 * What withdrawing from the plan's Stripe subscription would refund right
 * now, or null outside the withdrawal period: the first invoice, pro rata of
 * the days left in its period (see `withdrawalRefund`).
 */
async function quoteStripeWithdrawal(userId: string, plan: Plan, now = new Date()): Promise<WithdrawalQuote | null> {
    const row = await getSubscription(userId, plan);
    if (!row || row.provider !== "STRIPE" || !isSubscriptionActive(row)) return null;

    const subscription = await getStripe().subscriptions.retrieve(row.providerId, { expand: ["latest_invoice"] });
    const until = withdrawalDeadline(stripeStart(subscription));
    if (now >= until) return null;

    // Within 14 days of the start, the latest invoice is still the first one.
    const invoice = typeof subscription.latest_invoice === "object" ? subscription.latest_invoice : null;
    const item = subscription.items.data[0];
    let refundAmount = 0;
    if (invoice?.status === "paid" && item) {
        refundAmount = withdrawalRefund(
            invoice.amount_paid,
            new Date(item.current_period_start * 1000),
            new Date(item.current_period_end * 1000),
            now,
        );
    }
    return { subscription, invoice, until, refundAmount, currency: invoice?.currency ?? subscription.currency };
}

const stripeStart = (subscription: Stripe.Subscription) => new Date(subscription.start_date * 1000);

/** The last day a withdrawal is accepted, as the mails and the settings show it. */
const lastWithdrawalDay = (subscription: Stripe.Subscription) =>
    new Date(withdrawalDeadline(stripeStart(subscription)).getTime() - 1);

/** What the account settings show during the withdrawal period. */
export type StripeWithdrawal = { until: string; refund: string };

export async function getStripeWithdrawal(userId: string, plan: Plan, locale: string): Promise<StripeWithdrawal | null> {
    const quote = await quoteStripeWithdrawal(userId, plan);
    if (!quote) return null;
    return {
        until: quote.until.toISOString(),
        refund: formatStripeAmount(quote.refundAmount, quote.currency, locale),
    };
}

/**
 * Exercise the right of withdrawal on the plan's Stripe subscription: it ends
 * now, the unused days of the first invoice are refunded through a credit
 * note (the invoice's "avoir", which French invoicing requires for a refund
 * and which reverses the tax with it), and the customer gets the
 * acknowledgment the law asks for. The subscription is ended first, since
 * the withdrawal takes effect when it is made; a refund that fails after
 * that is left to support, which is alerted, and still owed within 14 days.
 */
export async function withdrawStripe(userId: string, plan: Plan, locale: string): Promise<{ refund: string }> {
    const now = new Date();
    const quote = await quoteStripeWithdrawal(userId, plan, now);
    if (!quote) throw new ConflictError("No Stripe subscription within its withdrawal period");

    const { subscription, invoice, refundAmount, currency } = quote;
    const refund = formatStripeAmount(refundAmount, currency, locale);

    await getStripe().subscriptions.cancel(subscription.id);
    await endStripe(subscription.id);

    if (invoice && refundAmount > 0) {
        try {
            await getStripe().creditNotes.create({
                invoice: invoice.id!,
                amount: refundAmount,
                refund_amount: refundAmount,
                reason: "order_change",
                memo: `Right of withdrawal exercised on ${now.toISOString()}: refund of the unused days.`,
            });
        } catch (e) {
            logger.error("[Subscription] Withdrawal refund failed", { userId, plan, subscriptionId: subscription.id, error: e });
            void sendInternalAlertEmail(
                "Withdrawal refund failed",
                `The Stripe subscription ${subscription.id} (user ${userId}, plan ${plan}) was withdrawn on ` +
                    `${now.toISOString()}, but refunding ${refund} on invoice ${invoice.id} failed. ` +
                    `Refund it by hand from the Stripe Dashboard within 14 days.`,
            );
        }
    }

    const user = await UserService.getUserFromId(userId);
    if (user) void sendWithdrawalConfirmationEmail(user.email, PLAN_NAMES[plan], now, formatStripeAmount(refundAmount, currency, "en"));
    logger.info("[Subscription] Withdrawal", { userId, plan, subscriptionId: subscription.id, refundAmount, currency });

    return { refund };
}

function stripePeriodEnd(subscription: Stripe.Subscription): Date | null {
    const periodEnd = subscription.items.data[0]?.current_period_end;
    if (!periodEnd) {
        logger.warn("[Subscription] Stripe subscription without a period end", { stripeSubscriptionId: subscription.id });
        return null;
    }
    return new Date(periodEnd * 1000);
}

/* Apple */

/** What linking an app store subscription to an account came to; `ownerEmail` is masked. */
export type StoreLinkResult = { ok: true } | { ok: false; ownerEmail: string };

/**
 * Attach the App Store subscription behind `tx` to the user's account and
 * grant its plan. Called after an in-app purchase or a Restore Purchases.
 *
 * One App Store subscription backs at most one account, and a live one stays
 * with the account that bought it: cloud projects belong to that account, so
 * moving the plan elsewhere would strand them. The caller is told which
 * account holds it instead. Only a stale link — the other account's plan has
 * lapsed and the Apple ID bought again — is moved, since there is nothing
 * left to strand.
 */
export async function linkApple(userId: string, plan: Plan, tx: AppleTransaction): Promise<StoreLinkResult> {
    if (!isAppleTransactionGrantable(tx)) {
        logger.warn("[Subscription] Ignored expired or revoked Apple transaction on link", {
            userId,
            plan,
            originalTransactionId: tx.originalTransactionId,
        });
        return { ok: true };
    }

    const holder = await repository.fetchByProviderId("APPLE", tx.originalTransactionId);
    if (holder && holder.userId !== userId) {
        if (isSubscriptionActive(holder)) return { ok: false, ownerEmail: maskEmail(holder.user.email) };

        await repository.delete(holder.userId, holder.plan);
        logger.info("[Subscription] Lapsed Apple subscription re-linked to another account", {
            originalTransactionId: tx.originalTransactionId,
            plan,
            from: holder.userId,
            to: userId,
        });
    }

    await grantApple({ userId, plan }, tx, false, undefined, { fromTrustedApi: true });
    return { ok: true };
}

/**
 * Who an Apple event belongs to: the account holding its original transaction
 * id, else the one whose id was passed as app account token at purchase time —
 * which covers a notification arriving before the app's own link request did.
 */
export async function getAppleSubscriber(tx: AppleTransaction): Promise<Subscriber | null> {
    const row = await repository.fetchByProviderId("APPLE", tx.originalTransactionId);
    if (row) return { userId: row.userId, plan: row.plan };

    const plan = planForAppleProduct(tx.bundleId, tx.productId);
    if (!plan || !tx.appAccountToken) return null;
    // Apple serialises the token as an upper-case UUID; our ids are lower-case.
    const user = await UserService.getUserFromId(tx.appAccountToken.toLowerCase());
    return user ? { userId: user.id, plan } : null;
}

/**
 * Grant a plan from an App Store transaction and make Apple the store that
 * bills it. A live Stripe subscription for the same plan is set to stop at
 * period end (see the module comment) — the plan carries on uninterrupted.
 *
 * Refuses revoked or already-expired transactions. When called without live
 * App Store Server API confirmation (`fromTrustedApi` false), also refuses to
 * overwrite a live non-Apple subscription or move an Apple expiry backward.
 */
export async function grantApple(
    { userId, plan }: Subscriber,
    tx: AppleTransaction,
    autoRenewOff = false,
    expiresAtOverride?: number,
    options?: { fromTrustedApi?: boolean },
): Promise<boolean> {
    const expiresAtMs = expiresAtOverride ?? tx.expiresDate;
    if (!isAppleTransactionGrantable(tx, expiresAtMs)) {
        logger.warn("[Subscription] Ignored revoked or expired Apple grant", {
            userId,
            plan,
            originalTransactionId: tx.originalTransactionId,
            revoked: Boolean(tx.revocationDate),
        });
        return false;
    }

    if (!options?.fromTrustedApi) {
        const current = await getSubscription(userId, plan);
        if (current && current.provider !== "APPLE" && isSubscriptionActive(current)) {
            logger.warn("[Subscription] Ignored unconfirmed Apple grant over active non-Apple subscription", {
                userId,
                plan,
                currentProvider: current.provider,
                originalTransactionId: tx.originalTransactionId,
            });
            return false;
        }
        if (
            current?.provider === "APPLE" &&
            current.providerId === tx.originalTransactionId &&
            current.expiresAt.getTime() > expiresAtMs!
        ) {
            logger.warn("[Subscription] Ignored stale Apple grant with earlier expiry", {
                userId,
                plan,
                originalTransactionId: tx.originalTransactionId,
            });
            return false;
        }
    }

    await stopLiveStripe(userId, plan, "APPLE");
    await repository.upsert(userId, plan, {
        provider: "APPLE",
        providerId: tx.originalTransactionId,
        expiresAt: new Date(expiresAtMs!),
        cancelled: autoRenewOff,
    });
    planExtended(userId);
    return true;
}

/**
 * Bring the plan in line with the App Store subscription as Apple holds it now.
 * Mirrors `syncStripe` and `syncGoogle`: out-of-order or replayed notifications
 * only trigger a fresh read from Apple's App Store Server API, whose verified
 * response is treated as the source of truth.
 */
export async function syncApple(tx: AppleTransaction): Promise<Subscriber | null> {
    const status = await getAppleSubscriptionStatus(tx.originalTransactionId, tx.environment);
    if (!status) {
        logger.warn("[Subscription] Apple Server API returned no matching subscription", {
            originalTransactionId: tx.originalTransactionId,
            environment: tx.environment,
        });
        return null;
    }

    const subscriber = await getAppleSubscriber(status.transaction);
    if (!subscriber) return null;

    const verdict = evaluateAppleStatus(status.status, status.transaction, status.renewal);
    if (verdict.action === "grant") {
        await grantApple(subscriber, status.transaction, verdict.autoRenewOff, verdict.expiresAt, {
            fromTrustedApi: true,
        });
    } else if (verdict.action === "end") {
        await endApple(status.transaction);
    }

    return subscriber;
}

/** DID_CHANGE_RENEWAL_STATUS — the user toggled auto-renew in their App Store settings. */
export async function setAppleAutoRenew(tx: AppleTransaction, renew: boolean) {
    const row = await repository.fetchByProviderId("APPLE", tx.originalTransactionId);
    if (row) await repository.update(row.userId, row.plan, { cancelled: !renew });
}

/** DID_FAIL_TO_RENEW with a billing grace period — keep access while Apple retries. */
export async function extendApple(tx: AppleTransaction, until: Date) {
    const row = await repository.fetchByProviderId("APPLE", tx.originalTransactionId);
    if (!row) return;
    await repository.update(row.userId, row.plan, { expiresAt: until });
    planExtended(row.userId);
}

/** EXPIRED / REVOKE / REFUND — the row stays: a resubscribe from the App Store reuses its id. */
export async function endApple(tx: AppleTransaction) {
    const row = await repository.fetchByProviderId("APPLE", tx.originalTransactionId);
    if (row) await repository.update(row.userId, row.plan, { expiresAt: endedNow(row.expiresAt), cancelled: false });
}

/* Google */

/**
 * Attach the Play subscription behind `purchase` to the user's account and
 * grant its plan. Called after an in-app purchase or a Restore Purchases,
 * under the same rule as `linkApple`: a live subscription stays with the
 * account that bought it, a lapsed one may move.
 */
export async function linkGoogle(userId: string, plan: Plan, purchase: GooglePurchase): Promise<StoreLinkResult> {
    const holder = await repository.fetchByProviderId("GOOGLE", purchase.purchaseToken);
    if (holder && holder.userId !== userId) {
        if (isSubscriptionActive(holder)) return { ok: false, ownerEmail: maskEmail(holder.user.email) };

        await repository.delete(holder.userId, holder.plan);
        logger.info("[Subscription] Lapsed Google subscription re-linked to another account", {
            plan,
            from: holder.userId,
            to: userId,
        });
    }

    await grantGoogle({ userId, plan }, purchase);
    return { ok: true };
}

/**
 * Who a Play subscription belongs to: the account holding its token, else
 * the one holding the token it replaced (an upgrade or resubscribe issues a
 * new token), else the one whose id was passed as obfuscated account id at
 * purchase time — which covers a notification arriving before the app's own
 * link request did.
 */
async function getGoogleSubscriber(purchase: GooglePurchase): Promise<Subscriber | null> {
    for (const token of [purchase.purchaseToken, purchase.linkedPurchaseToken]) {
        if (!token) continue;
        const row = await repository.fetchByProviderId("GOOGLE", token);
        if (row) return { userId: row.userId, plan: row.plan };
    }

    const plan = planForGoogleProduct(purchase.productId);
    if (!plan || !purchase.accountId) return null;
    const user = await UserService.getUserFromId(purchase.accountId);
    return user ? { userId: user.id, plan } : null;
}

/**
 * Grant a plan from a Play subscription and make Google the store that bills
 * it, then acknowledge the purchase. The row follows the newest token, so a
 * replaced subscription's own later events no longer find it.
 */
async function grantGoogle({ userId, plan }: Subscriber, purchase: GooglePurchase) {
    await stopLiveStripe(userId, plan, "GOOGLE");
    await repository.upsert(userId, plan, {
        provider: "GOOGLE",
        providerId: purchase.purchaseToken,
        expiresAt: new Date(purchase.expiresAt ?? Date.now()),
        cancelled: !purchase.autoRenewing,
    });
    planExtended(userId);

    if (!purchase.acknowledged) {
        // Left to the next notification on failure: Google allows 3 days.
        await acknowledgeGooglePurchase(purchase).catch((e) =>
            logger.error("[Subscription] Failed to acknowledge a Google purchase", { userId, plan, error: e }),
        );
    }
}

/**
 * Bring the plan in line with the Play subscription as it stands now. Every
 * real-time notification lands here with only the token: like Stripe's, they
 * may arrive out of order, so the subscription is read fresh from Google.
 */
export async function syncGoogle(purchaseToken: string): Promise<Subscriber | null> {
    const purchase = await getGooglePurchase(purchaseToken);
    const subscriber = await getGoogleSubscriber(purchase);
    if (!subscriber) return null;

    if (isGoogleEntitled(purchase)) {
        await grantGoogle(subscriber, purchase);
    } else if (purchase.state !== "PENDING") {
        // On hold, paused, expired, or a pending purchase that never got paid.
        await endGoogle(purchaseToken);
    }
    return subscriber;
}

/** A voided purchase (refund or chargeback), or a subscription that stopped granting its plan. */
export async function endGoogle(purchaseToken: string) {
    const row = await repository.fetchByProviderId("GOOGLE", purchaseToken);
    if (row) await repository.update(row.userId, row.plan, { expiresAt: endedNow(row.expiresAt), cancelled: false });
}

/* Shared */

/**
 * An app store just started billing `plan`: a live Stripe subscription for it
 * stops at period end instead of billing on (see the module comment), and
 * the plan carries on uninterrupted.
 */
async function stopLiveStripe(userId: string, plan: Plan, store: "APPLE" | "GOOGLE") {
    const current = await getSubscription(userId, plan);
    if (current?.provider !== "STRIPE" || !isSubscriptionActive(current) || current.cancelled) return;
    logger.warn("[Subscription] App store subscription over a live Stripe one; Stripe stops at period end", {
        userId,
        plan,
        store,
        stripeSubscriptionId: current.providerId,
    });
    try {
        await getStripe().subscriptions.update(current.providerId, { cancel_at_period_end: true });
    } catch (e) {
        logger.error("[Subscription] Failed to stop the Stripe subscription", { userId, plan, error: e });
    }
}

/** An ended subscription keeps its natural expiry when that has passed, and is cut to now otherwise. */
/**
 * A plan may have just come back: reopen the owner's lapsed cloud projects now
 * rather than on the next lapse tick. Best-effort, and never holds up the
 * store event that caused it.
 */
const planExtended = (userId: string) => void CloudLapseService.restoreIfEntitled(userId);

const endedNow = (expiresAt: Date) => new Date(Math.min(expiresAt.getTime(), Date.now()));
