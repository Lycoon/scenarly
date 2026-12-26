/**
 * Desktop authentication helpers using Tauri's secure store plugin.
 * Persists the NextAuth-encoded JWE issued by /api/desktop/token plus a small
 * cached user record so the desktop app can render its shell while offline.
 *
 * The store saves to a JSON file in the app's data directory:
 * - Windows: %APPDATA%/com.tauri.dev/
 * - macOS: ~/Library/Application Support/com.tauri.dev/
 * - Linux: ~/.local/share/com.tauri.dev/
 */

import { invoke } from "@tauri-apps/api/core";
import { StoreOptions } from "@tauri-apps/plugin-store";
import { clientHeaders, noteUpdateRequired } from "./api-client";
import { UPDATE_REQUIRED_STATUS } from "./client-version";
import type { AppleNativeSignInBody } from "./utils/api-bodies";

const TOKEN_KEY = "auth_token";
const USER_KEY = "auth_user";

type Store = Awaited<ReturnType<typeof import("@tauri-apps/plugin-store").load>>;

export type CachedDesktopUser = {
    id: string;
    email: string;
    createdAt: string;
};

let storeInstance: Store | null = null;

async function getStore(): Promise<Store> {
    if (storeInstance) return storeInstance;
    const { load } = await import("@tauri-apps/plugin-store");
    storeInstance = await load("store.json", { autoSave: true } as StoreOptions);
    return storeInstance;
}

export async function setDesktopToken(token: string): Promise<void> {
    const store = await getStore();
    await store.set(TOKEN_KEY, token);
    await store.save();
}

export async function getDesktopToken(): Promise<string | null> {
    const store = await getStore();
    const token = await store.get<string>(TOKEN_KEY);
    return token ?? null;
}

export async function clearDesktopToken(): Promise<void> {
    const store = await getStore();
    await store.delete(TOKEN_KEY);
    await store.delete(USER_KEY);
    await store.save();
}

export async function hasDesktopToken(): Promise<boolean> {
    const token = await getDesktopToken();
    return token !== null;
}

export async function setCachedDesktopUser(user: CachedDesktopUser): Promise<void> {
    const store = await getStore();
    await store.set(USER_KEY, user);
    await store.save();
}

export async function getCachedDesktopUser(): Promise<CachedDesktopUser | null> {
    const store = await getStore();
    const user = await store.get<CachedDesktopUser>(USER_KEY);
    return user ?? null;
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

const toBase64Url = (bytes: Uint8Array): string => {
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const randomNonce = () => toHex(crypto.getRandomValues(new Uint8Array(24)));

export type DesktopBridgeSession = {
    bridgeId: string;
    userCode: string;
    codeVerifier: string;
};

export type DesktopPkceParams = {
    codeVerifier: string;
    codeChallenge: string;
    state: string;
};

/** Generate PKCE S256 verifier/challenge + random state (kept in client memory). */
export async function generatePkceParams(): Promise<DesktopPkceParams> {
    const codeVerifier = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const challengeBytes = new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier)),
    );
    const codeChallenge = toBase64Url(challengeBytes);
    const state = randomNonce();
    return { codeVerifier, codeChallenge, state };
}

/**
 * Initialize a PKCE-bound desktop OAuth bridge session on the server.
 *
 * `codeVerifier` stays strictly in this app's memory (never placed in a browser
 * URL) and is presented only in the POST body when polling for the approved
 * session token. `userCode` is shown both here and in the browser so the user
 * can verify they are approving their own sign-in.
 */
export async function initDesktopBridge(): Promise<DesktopBridgeSession> {
    const { codeVerifier, codeChallenge } = await generatePkceParams();

    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";
    const res = await fetch(`${apiBase}/api/desktop/token/init`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...clientHeaders(),
        },
        body: JSON.stringify({ codeChallenge }),
    });
    noteUpdateRequired(res);
    if (!res.ok) {
        throw new Error(`Failed to initialize sign-in session (${res.status})`);
    }
    const json = (await res.json()) as { data?: { bridgeId?: string; userCode?: string } };
    const bridgeId = json.data?.bridgeId;
    const userCode = json.data?.userCode;
    if (!bridgeId || !userCode) {
        throw new Error("Server returned an incomplete sign-in session");
    }
    return { bridgeId, userCode, codeVerifier };
}

/** What the sign-in sheets of the Apple apps reject with when the user closes them (src-tauri/src/apple_auth.rs). */
const SHEET_CANCELED = "canceled";

/**
 * Where /desktop-oauth/complete sends the in-app web sign-in sheet once the
 * session is in the bridge. Nothing serves this URL: the sheet watches for
 * its scheme and closes itself on the navigation.
 */
const NATIVE_OAUTH_CALLBACK_SCHEME = "scenarly";
export const NATIVE_OAUTH_CALLBACK_URL = `${NATIVE_OAUTH_CALLBACK_SCHEME}://oauth-complete`;

/**
 * Run the system's Sign in with Apple sheet (macOS and iOS apps) and return
 * what the server needs to check the outcome, or null when the user closed it.
 *
 * The nonce here is Apple's replay protection, unrelated to the bridge nonce
 * above: Apple is given its SHA-256 and copies that into the identity token,
 * and the server is given the nonce itself, so the token is only worth
 * anything to whoever started this very sign-in.
 */
export async function requestAppleCredential(): Promise<AppleNativeSignInBody | null> {
    const nonce = randomNonce();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(nonce));

    try {
        const credential = await invoke<Omit<AppleNativeSignInBody, "nonce">>("sign_in_with_apple", {
            nonceHash: toHex(new Uint8Array(digest)),
        });
        return { ...credential, nonce };
    } catch (err) {
        if (err === SHEET_CANCELED) return null;
        throw err;
    }
}

/**
 * Open a page of the website in the app's own web sign-in sheet
 * (ASWebAuthenticationSession, macOS and iOS apps). Resolves with the full
 * callback URL (`scenarly://oauth-complete?...`) once intercepted, or null
 * when the user closed the sheet.
 */
export async function openWebAuthSession(url: string): Promise<string | null> {
    try {
        return await invoke<string>("start_web_auth_session", {
            url,
            callbackScheme: NATIVE_OAUTH_CALLBACK_SCHEME,
        });
    } catch (err) {
        if (err === SHEET_CANCELED) return null;
        throw err;
    }
}

/**
 * Start a temporary `127.0.0.1:0` loopback HTTP listener (Windows & Linux) and
 * return its assigned port.
 */
export async function startLoopbackOAuth(): Promise<number> {
    return invoke<number>("start_loopback_oauth");
}

/**
 * Wait for the loopback listener to receive the OAuth callback query string
 * (`code=...&state=...`). Resolves null if canceled, or rejects on timeout.
 */
export async function waitLoopbackOAuth(): Promise<string | null> {
    try {
        return await invoke<string>("wait_loopback_oauth");
    } catch (err) {
        if (err === SHEET_CANCELED) return null;
        throw err;
    }
}

export async function cancelLoopbackOAuth(): Promise<void> {
    await invoke("cancel_loopback_oauth").catch(() => {});
}

/**
 * Drain the single-use `scenarly://oauth-complete?...` deep-link URL captured
 * by Android's `MainActivity`, or null if none is waiting.
 */
export async function takeAndroidOAuthCallback(): Promise<string | null> {
    return invoke<string | null>("take_android_oauth_callback");
}

/**
 * Wait for Android's `MainActivity` to receive a `scenarly://oauth-complete?...`
 * deep-link callback. Checks immediately whenever the app regains focus or
 * visibility, with a light fallback interval while waiting.
 *
 * Returns null on abort or timeout.
 */
export function waitForAndroidOAuthCallback(
    options: { intervalMs?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string | null> {
    const intervalMs = options.intervalMs ?? 500;
    const timeoutMs = options.timeoutMs ?? 5 * 60 * 1000;
    const { signal } = options;

    if (signal?.aborted) return Promise.resolve(null);

    return new Promise<string | null>((resolve) => {
        const deadline = Date.now() + timeoutMs;
        let settled = false;
        let checking = false;

        const finish = (value: string | null) => {
            if (settled) return;
            settled = true;
            clearInterval(timer);
            document.removeEventListener("visibilitychange", onWake);
            window.removeEventListener("focus", onWake);
            signal?.removeEventListener("abort", onAbort);
            resolve(value);
        };

        const check = async () => {
            if (settled || checking) return;
            if (signal?.aborted || Date.now() >= deadline) {
                finish(null);
                return;
            }
            checking = true;
            try {
                const url = await takeAndroidOAuthCallback();
                if (url) finish(url);
            } catch {
                // Transient bridge hiccup — keep waiting until deadline or abort.
            } finally {
                checking = false;
            }
        };

        const onWake = () => {
            if (document.visibilityState === "visible") void check();
        };
        const onAbort = () => finish(null);

        const timer = setInterval(() => void check(), intervalMs);
        document.addEventListener("visibilitychange", onWake);
        window.addEventListener("focus", onWake);
        signal?.addEventListener("abort", onAbort, { once: true });
        void check();
    });
}

/**
 * Exchange a single-use authorization code returned via native callback
 * (`scenarly://oauth-complete` or `http://127.0.0.1:<port>/callback`) for the
 * desktop bearer JWE using the in-memory PKCE `codeVerifier`.
 */
export async function exchangeDesktopAuthCode(code: string, codeVerifier: string): Promise<string> {
    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";
    const res = await fetch(`${apiBase}/api/desktop/token/exchange`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...clientHeaders(),
        },
        body: JSON.stringify({ code, codeVerifier }),
    });
    noteUpdateRequired(res);
    if (!res.ok) {
        throw new Error(`Authorization code exchange failed (${res.status})`);
    }
    const json = (await res.json()) as { data?: { token?: string } };
    const token = json.data?.token;
    if (!token) {
        throw new Error("Server returned no session token");
    }
    return token;
}

/**
 * Poll `POST /api/desktop/token/poll` with `{ bridgeId, codeVerifier }` until
 * the user explicitly approves sign-in in the browser, or the timeout elapses.
 * Returns null on timeout, abort, or an expired/invalid session.
 */
export async function pollBridgeToken(
    bridgeId: string,
    codeVerifier: string,
    options: { intervalMs?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string | null> {
    const intervalMs = options.intervalMs ?? 2000;
    const timeoutMs = options.timeoutMs ?? 5 * 60 * 1000;
    const { signal } = options;

    const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000";
    const url = `${apiBase}/api/desktop/token/poll`;
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
        if (signal?.aborted) return null;
        try {
            const res = await fetch(url, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    ...clientHeaders(),
                },
                body: JSON.stringify({ bridgeId, codeVerifier }),
                signal,
            });
            noteUpdateRequired(res);
            if (res.status === UPDATE_REQUIRED_STATUS || res.status === 403 || res.status === 404) {
                return null;
            }
            if (res.ok) {
                const json = (await res.json()) as { data?: { token?: string | null } };
                const token = json.data?.token;
                if (token) return token;
            }
        } catch {
            if (signal?.aborted) return null;
            // network blip — keep polling
        }
        if (signal?.aborted) return null;
        await new Promise<void>((resolve, reject) => {
            const t = setTimeout(resolve, intervalMs);
            signal?.addEventListener("abort", () => { clearTimeout(t); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
        }).catch(() => null);
    }
    return null;
}
