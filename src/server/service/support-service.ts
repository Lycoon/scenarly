import { randomInt } from "crypto";

import { sendSupportRequestEmail } from "@src/lib/mail/mail";
import { SUPPORT_CATEGORY_LABELS, type SupportCategory, type SupportDiagnostics } from "@src/lib/support";
import type { ClientInfo } from "@src/lib/client-version";
import type { CookieUser } from "@src/lib/utils/types";
import { getSubscriptions } from "./subscription-service";

// No 0/O or 1/I/L, so a reference read aloud or retyped from a screenshot survives.
const REFERENCE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** A short handle the user can quote and the inbox can be searched by, e.g. "SR-7KQ2MX". */
const newReference = () =>
    "SR-" + Array.from({ length: 6 }, () => REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)]).join("");

/** The plans the account holds right now, as the inbox should read them. */
const describePlans = async (userId: string) => {
    const now = Date.now();
    const active = (await getSubscriptions(userId)).filter((s) => s.expiresAt.getTime() > now);
    if (active.length === 0) return "Free";
    return active.map((s) => `${s.plan} (${s.provider}${s.cancelled ? ", not renewing" : ""})`).join(", ");
};

export type SupportRequestInput = {
    category: SupportCategory;
    message: string;
    diagnostics: SupportDiagnostics;
};

/**
 * Mails a signed-in user's request to the support inbox with what is needed to
 * act on it, and returns its reference. The account details come from the
 * session and the database; only the client's own description of itself comes
 * from the request.
 */
export async function sendSupportRequest(
    user: CookieUser,
    { category, message, diagnostics }: SupportRequestInput,
    client: ClientInfo,
): Promise<string> {
    const reference = newReference();
    const plan = await describePlans(user.id);

    const details: [string, string][] = [
        ["User ID", user.id],
        ["Plan", plan],
        ["Account created", user.createdAt.toISOString()],
        ["Client", `${client.platform} ${client.version ?? "unversioned"}`],
    ];
    if (diagnostics.platform) details.push(["Platform", diagnostics.platform]);
    if (diagnostics.build) details.push(["Build", diagnostics.build]);
    if (diagnostics.locale) details.push(["Locale", diagnostics.locale]);
    if (diagnostics.projectId) details.push(["Project ID", diagnostics.projectId]);
    if (diagnostics.userAgent) details.push(["User agent", diagnostics.userAgent]);

    await sendSupportRequestEmail({
        reference,
        email: user.email,
        category: SUPPORT_CATEGORY_LABELS[category],
        message,
        details,
    });

    return reference;
}
