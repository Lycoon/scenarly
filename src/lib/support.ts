/**
 * Support requests: what a signed-in user sends from the dashboard's Help tab.
 * Shared by the form and the `/api/support` route so the two agree on the
 * categories and limits. Named "support request" throughout, not "ticket",
 * which already means Coverage's community tickets.
 */

export const SUPPORT_CATEGORIES = ["bug", "feature", "account", "billing", "other"] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

/** How the category reads in the support inbox (the form shows translated labels). */
export const SUPPORT_CATEGORY_LABELS: Record<SupportCategory, string> = {
    bug: "Bug report",
    feature: "Feature request",
    account: "Account",
    billing: "Billing & subscription",
    other: "Other",
};

export const SUPPORT_MESSAGE_MAX = 5000;

/** What the client knows about itself and the server cannot see. */
export type SupportDiagnostics = {
    build?: string;
    platform?: string;
    locale?: string;
    projectId?: string;
    userAgent?: string;
};

export type SupportRequestBody = {
    category: SupportCategory;
    message: string;
    diagnostics: SupportDiagnostics;
};
