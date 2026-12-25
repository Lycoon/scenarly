import { UserLanguage, UserSettings } from "./types";
import { ApiResponse } from "./api-utils";
import {
    AppleNativeSignInBody,
    CreateProjectBody,
    UpdateProjectBody,
    UpdateRoleBody,
    RequestSignInCodeBody,
    VerifySignInCodeBody,
    TransferOwnershipBody,
    UpdateUserBody,
} from "./api-bodies";
import { apiFetch } from "@src/lib/api-client";
import type { Period, Plan } from "@src/lib/plans";
import type { SaveEntry } from "@src/lib/saves/types";
import { guessUserCurrency } from "@src/lib/utils/currency";
import type { SupportRequestBody } from "@src/lib/support";

type RESTMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

const request = (url: string, method: RESTMethod, body?: object): Promise<Response> => {
    return apiFetch(url, {
        method,
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
};

/* Projects */

export const getCloudToken = async (projectId: string): Promise<{ token: string | null; status: number }> => {
    const res = await request(`/api/projects/${projectId}/cloud-token`, "GET");
    if (res.ok) {
        const { data: token } = (await res.json()) as ApiResponse<string>;
        return { token: token ?? null, status: res.status };
    }
    return { token: null, status: res.status };
};

export const createProject = async (body: CreateProjectBody) => {
    return request(`/api/projects`, "POST", body);
};

export const deleteProject = (projectId: string) => {
    return request(`/api/projects/${projectId}`, "DELETE");
};

export const editProject = (projectId: string, body: UpdateProjectBody) => {
    return request(`/api/projects/${projectId}`, "PATCH", body);
};

export const uploadProjectToCloud = (
    projectId: string,
    body: { title: string; description?: string; author?: string },
) => {
    return request(`/api/projects/${projectId}/upload-to-cloud`, "POST", body);
};

/* Saves / Version History */

export const listSaves = async (projectId: string): Promise<SaveEntry[]> => {
    const res = await request(`/api/projects/${projectId}/saves`, "GET");
    if (res.ok) {
        const { data } = (await res.json()) as ApiResponse<SaveEntry[]>;
        return data ?? [];
    }
    return [];
};

export const createManualSave = async (projectId: string, name: string): Promise<SaveEntry | null> => {
    const res = await request(`/api/projects/${projectId}/saves/manual`, "POST", { name });
    if (res.ok) {
        const { data } = (await res.json()) as ApiResponse<SaveEntry>;
        return data ?? null;
    }
    return null;
};

/** Upload an existing local manual snapshot (preserving its timestamp) during cloud promotion. */
export const importManualSave = async (
    projectId: string,
    meta: { name: string; date: string },
    data: ArrayBuffer,
): Promise<SaveEntry> => {
    const params = new URLSearchParams(meta);
    const res = await apiFetch(`/api/projects/${projectId}/saves/manual?${params.toString()}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: data,
    });
    if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(json.message ?? `Snapshot upload failed (${res.status})`);
    }
    const payload = (await res.json()) as ApiResponse<SaveEntry>;
    if (!payload.data) throw new Error("Snapshot upload failed");
    return payload.data;
};

export const restoreSave = async (projectId: string, key: string) => {
    return request(`/api/projects/${projectId}/saves/restore`, "POST", { key });
};

export const renameManualSave = async (projectId: string, key: string, name: string) => {
    return request(`/api/projects/${projectId}/saves/manual`, "PATCH", { key, name });
};

export const deleteSave = async (projectId: string, key: string) => {
    return request(`/api/projects/${projectId}/saves`, "DELETE", { key });
};

/* Collaborators */

export const kickCollaborator = (projectId: string, userId: string) => {
    return request(`/api/projects/${projectId}/members/${userId}`, "DELETE");
};

export const inviteCollaborator = async (projectId: string, email: string) => {
    return request(`/api/projects/${projectId}/invite`, "POST", { email });
};

export const deleteInvite = async (projectId: string, email: string) => {
    return request(`/api/projects/${projectId}/invite`, "DELETE", { email });
};

export const updateMemberRole = async (projectId: string, userId: string, body: UpdateRoleBody) => {
    return request(`/api/projects/${projectId}/members/${userId}`, "PATCH", body);
};

export const transferProjectOwnership = async (projectId: string, userId: string) => {
    return request(`/api/projects/${projectId}/transfer-ownership`, "POST", { userId } satisfies TransferOwnershipBody);
};

/* Users */

export const editUserSettings = (body: Partial<UserSettings>) => {
    return request(`/api/users/settings`, "PATCH", body);
};

export const editUserInfo = (body: UpdateUserBody) => {
    return request(`/api/users`, "PATCH", body);
};

export const deleteUser = () => {
    return request(`/api/users`, "DELETE");
};

export const requestDataExport = () => {
    return request(`/api/users/export`, "POST");
};

export const downloadDataExport = (id: string) => {
    return request(`/api/users/export/download?id=${encodeURIComponent(id)}`, "GET");
};

/* Auth */

export const requestSignInCode = (body: RequestSignInCodeBody) => {
    return request(`/api/auth/sign-in-code`, "POST", body);
};

export const verifySignInCode = (body: VerifySignInCodeBody) => {
    return request(`/api/auth/sign-in-code/verify`, "POST", body);
};

export const getDesktopBridgeInfo = (bridgeId: string) => {
    return request(`/api/desktop/token?bridgeId=${encodeURIComponent(bridgeId)}`, "GET");
};

export const submitDesktopToken = (bridgeId: string) => {
    return request(`/api/desktop/token`, "POST", { bridgeId });
};

export const submitDesktopAuthCode = (codeChallenge: string, state: string) => {
    return request(`/api/desktop/token`, "POST", { codeChallenge, state });
};

/** The session token for a credential from the native Sign in with Apple sheet; null when the server refused it. */
export const signInWithAppleCredential = async (body: AppleNativeSignInBody): Promise<string | null> => {
    const res = await request(`/api/auth/apple/native`, "POST", body);
    if (!res.ok) return null;
    const { data } = (await res.json()) as ApiResponse<{ token: string }>;
    return data?.token ?? null;
};

/* Subscription */

export const cancelStripeSubscription = async (plan: Plan): Promise<boolean> => {
    const res = await request("/api/stripe/cancel", "POST", { plan });
    return res.ok;
};

export const resumeStripeSubscription = async (plan: Plan): Promise<boolean> => {
    const res = await request("/api/stripe/resume", "POST", { plan });
    return res.ok;
};

export type StripeWithdrawal = { until: string; refund: string };

/** The refund a withdrawal would bring right now; null outside the 14-day withdrawal period. */
export const getStripeWithdrawal = async (plan: Plan, locale: string): Promise<StripeWithdrawal | null> => {
    const res = await request(`/api/stripe/withdraw?${new URLSearchParams({ plan, locale })}`, "GET");
    if (!res.ok) return null;
    const { data } = (await res.json()) as ApiResponse<StripeWithdrawal | null>;
    return data ?? null;
};

/* Admin */

export const grantPlan = (userId: string, plan: Plan, expiresAt: Date) =>
    request(`/api/admin/users/${userId}/grant`, "POST", { plan, expiresAt });

export const revokeGrant = (userId: string, plan: Plan) =>
    request(`/api/admin/users/${userId}/grant`, "DELETE", { plan });

/** The refunded amount once the withdrawal went through, null when it was refused. */
export const withdrawStripeSubscription = async (plan: Plan, locale: string): Promise<string | null> => {
    const res = await request("/api/stripe/withdraw", "POST", { plan, locale });
    if (!res.ok) return null;
    const { data } = (await res.json()) as ApiResponse<{ refund: string }>;
    return data?.refund ?? null;
};

/** No url with a 409 status means the account already holds this plan, from either store. */
export const createStripeCheckout = async (
    plan: Plan,
    period: Period,
    language: UserLanguage,
): Promise<{ url: string | null; status: number }> => {
    const redirectBase = typeof window !== "undefined" ? window.location.origin : undefined;
    const res = await request("/api/stripe/checkout", "POST", { plan, period, redirectBase, language });
    const { data } = res.ok ? ((await res.json()) as ApiResponse<{ url: string }>) : { data: undefined };
    return { url: data?.url ?? null, status: res.status };
};

/** Localized prices of a plan per period, in the user's guessed currency ("$4.99"). */
export const getStripePrices = async (plan: Plan, locale: string): Promise<Partial<Record<Period, string>>> => {
    const currency = guessUserCurrency();
    const params = new URLSearchParams({ plan, locale, ...(currency ? { currency } : {}) });
    const res = await request(`/api/stripe/prices?${params}`, "GET");
    if (!res.ok) return {};
    const { data } = (await res.json()) as ApiResponse<Partial<Record<Period, string>>>;
    return data ?? {};
};

export type StoreLinkResult =
    | { status: "linked" }
    // The subscription backs another account's plan; `ownerEmail` is masked.
    | { status: "owned"; ownerEmail: string }
    | { status: "error" };

export const linkApplePurchase = (jwsTransaction: string) => linkStorePurchase("/api/apple/link", { jwsTransaction });

export const linkGooglePurchase = (purchaseToken: string) => linkStorePurchase("/api/google/link", { purchaseToken });

const linkStorePurchase = async (url: string, body: object): Promise<StoreLinkResult> => {
    const res = await request(url, "POST", body);
    if (res.ok) return { status: "linked" };
    if (res.status === 409) {
        const { data } = (await res.json()) as ApiResponse<{ ownerEmail: string }>;
        if (data?.ownerEmail) return { status: "owned", ownerEmail: data.ownerEmail };
    }
    return { status: "error" };
};


/* Support */

export type SupportRequestResult =
    | { status: "sent"; reference: string }
    | { status: "rate-limited" }
    | { status: "error" };

export const sendSupportRequest = async (body: SupportRequestBody): Promise<SupportRequestResult> => {
    try {
        const res = await request("/api/support", "POST", body);
        if (res.ok) {
            const { data } = (await res.json()) as ApiResponse<{ reference: string }>;
            if (data?.reference) return { status: "sent", reference: data.reference };
        }
        if (res.status === 429) return { status: "rate-limited" };
    } catch {
        // Offline or unreachable: reported the same as a server-side failure.
    }
    return { status: "error" };
};
