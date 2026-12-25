/**
 * In-memory OAuth handoff state for desktop/mobile clients.
 *
 * Supports two secure flows:
 *
 * A. Direct callback (RFC 8252 — macOS/iOS `ASWebAuthenticationSession`,
 *    Android `scenarly://oauth-complete` deep link, Windows/Linux `127.0.0.1:0`
 *    loopback) — zero extra click, zero polling:
 *   1. The app generates `codeVerifier`/`codeChallenge` + `state` locally and
 *      opens `/desktop-oauth/start` (no pre-registration needed).
 *   2. `/desktop-oauth/complete` calls `POST /api/desktop/token` with
 *      `{ codeChallenge, state }`, which calls `issueAuthCode()` to mint a 60s
 *      single-use authorization code (never a bearer token) and redirects it
 *      straight back to the local app (`scenarly://` or `127.0.0.1:<port>`).
 *   3. The app checks `state` and calls `POST /api/desktop/token/exchange`
 *      with `{ code, codeVerifier }` to receive the JWE.
 *
 * B. Confirmation + polling bridge (RFC 8628 — kept as fallback and for
 *    backwards compatibility with older store builds during rollout):
 *   1. The app posts `codeChallenge` to `POST /api/desktop/token/init` and
 *      receives `{ bridgeId, userCode }`.
 *   2. The browser opens `/desktop-oauth/start?provider=...&bridgeId=...`,
 *      displays `userCode` to match against the app, and only starts OAuth
 *      after an explicit click (which binds `bridgeId` in `sessionStorage`).
 *   3. `/desktop-oauth/complete` verifies that `sessionStorage` binding and
 *      calls `POST /api/desktop/token` with `{ bridgeId }` to attach the JWE.
 *   4. The app polls `POST /api/desktop/token/poll` with `{ bridgeId, codeVerifier }`
 *      in the body; the server verifies PKCE in constant time and deletes the
 *      entry on single-use retrieval.
 *
 * Uses Web Crypto so the state machine runs identically in Node.js and Vitest.
 * Single-instance only — replace with Redis if the app is ever horizontally scaled.
 */

type BridgeEntry = {
    codeChallenge: string;
    userCode: string;
    token: string | null;
    expiresAt: number;
};

type AuthCodeEntry = {
    codeChallenge: string;
    state: string;
    token: string;
    expiresAt: number;
};

export const BRIDGE_TTL_MS = 5 * 60 * 1000; // 5 minutes — generous enough for slow OAuth flows.
export const AUTH_CODE_TTL_MS = 60 * 1000; // 60 seconds — immediate in-app callback exchange.
export const MAX_BRIDGE_ENTRIES = 10_000;

// Unambiguous uppercase alphanumeric characters (no 0/O or 1/I/L).
const USER_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export const BRIDGE_ID_PATTERN = /^[0-9a-f]{48}$/;
export const AUTH_CODE_PATTERN = /^[0-9a-f]{64}$/;
export const OAUTH_STATE_PATTERN = /^[0-9a-f]{32,64}$/;
export const CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const CODE_VERIFIER_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;

// Survive Next.js dev hot-reloads by stashing Maps on globalThis.
const globalForBridge = globalThis as unknown as {
    __desktopBridge?: Map<string, BridgeEntry>;
    __desktopAuthCodes?: Map<string, AuthCodeEntry>;
};
const store: Map<string, BridgeEntry> = globalForBridge.__desktopBridge ?? new Map();
const authCodes: Map<string, AuthCodeEntry> = globalForBridge.__desktopAuthCodes ?? new Map();
if (!globalForBridge.__desktopBridge) globalForBridge.__desktopBridge = store;
if (!globalForBridge.__desktopAuthCodes) globalForBridge.__desktopAuthCodes = authCodes;

const toHex = (bytes: Uint8Array): string =>
    Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

const toBase64Url = (bytes: Uint8Array): string => {
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const sha256Bytes = async (value: string): Promise<Uint8Array> =>
    new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));

const hashBridgeId = async (bridgeId: string): Promise<string> => toHex(await sha256Bytes(bridgeId));

export const computeCodeChallenge = async (codeVerifier: string): Promise<string> =>
    toBase64Url(await sha256Bytes(codeVerifier));

const timingSafeEqualAscii = (a: string, b: string): boolean => {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
        diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
};

const randomUnbiasedIndex = (max: number): number => {
    const limit = Math.floor(0x100000000 / max) * max;
    const buf = new Uint32Array(1);
    while (true) {
        globalThis.crypto.getRandomValues(buf);
        if (buf[0] < limit) return buf[0] % max;
    }
};

const generateUserCode = (): string => {
    const chars = Array.from(
        { length: 8 },
        () => USER_CODE_ALPHABET[randomUnbiasedIndex(USER_CODE_ALPHABET.length)],
    ).join("");
    return `${chars.slice(0, 4)}-${chars.slice(4)}`;
};

const sweep = () => {
    const now = Date.now();
    for (const [key, value] of store.entries()) {
        if (value.expiresAt <= now) store.delete(key);
    }
    for (const [key, value] of authCodes.entries()) {
        if (value.expiresAt <= now) authCodes.delete(key);
    }
};

/**
 * Pre-register a new desktop OAuth bridge session bound to a PKCE S256
 * `codeChallenge`. Returns null if the in-memory store is at capacity.
 */
export const initBridgeSession = async (
    codeChallenge: string,
): Promise<{ bridgeId: string; userCode: string; expiresAt: number } | null> => {
    sweep();
    if (store.size >= MAX_BRIDGE_ENTRIES) return null;

    const bridgeId = toHex(globalThis.crypto.getRandomValues(new Uint8Array(24)));
    const userCode = generateUserCode();
    const expiresAt = Date.now() + BRIDGE_TTL_MS;

    store.set(await hashBridgeId(bridgeId), {
        codeChallenge,
        userCode,
        token: null,
        expiresAt,
    });

    return { bridgeId, userCode, expiresAt };
};

/**
 * Read the human-readable verification code for an active, unapproved bridge
 * session. Never returns tokens or PKCE challenges.
 */
export const getPendingBridgeSession = async (
    bridgeId: string,
): Promise<{ userCode: string; expiresAt: number } | null> => {
    sweep();
    const entry = store.get(await hashBridgeId(bridgeId));
    if (!entry || entry.token !== null) return null;
    return { userCode: entry.userCode, expiresAt: entry.expiresAt };
};

/**
 * Attach a newly minted desktop bearer JWE to an existing pending bridge
 * session. Rejects unregistered, expired, or already-approved sessions.
 */
export const approveBridgeSession = async (
    bridgeId: string,
    token: string,
): Promise<"approved" | "not-found" | "already-approved"> => {
    sweep();
    const entry = store.get(await hashBridgeId(bridgeId));
    if (!entry) return "not-found";
    if (entry.token !== null) return "already-approved";

    entry.token = token;
    return "approved";
};

export type BridgePollResult =
    | { status: "ready"; token: string }
    | { status: "pending" }
    | { status: "invalid" };

/**
 * Verify the caller's PKCE `codeVerifier` in constant time and, once approved,
 * consume and return the single-use desktop bearer JWE.
 */
export const pollBridgeSession = async (
    bridgeId: string,
    codeVerifier: string,
): Promise<BridgePollResult> => {
    sweep();
    const key = await hashBridgeId(bridgeId);
    const entry = store.get(key);
    if (!entry) return { status: "invalid" };

    const derived = await computeCodeChallenge(codeVerifier);
    if (!timingSafeEqualAscii(derived, entry.codeChallenge)) {
        return { status: "invalid" };
    }

    if (entry.token === null) return { status: "pending" };

    store.delete(key);
    return { status: "ready", token: entry.token };
};

/**
 * Issue a short-lived, single-use authorization code bound to a PKCE S256
 * `codeChallenge` and `state` for the RFC 8252 direct-callback flow
 * (ASWebAuthenticationSession on macOS/iOS). Never exposed via any poll endpoint.
 */
export const issueAuthCode = async (
    codeChallenge: string,
    state: string,
    token: string,
): Promise<string | null> => {
    sweep();
    if (authCodes.size >= MAX_BRIDGE_ENTRIES) return null;

    const code = toHex(globalThis.crypto.getRandomValues(new Uint8Array(32)));
    authCodes.set(await hashBridgeId(code), {
        codeChallenge,
        state,
        token,
        expiresAt: Date.now() + AUTH_CODE_TTL_MS,
    });
    return code;
};

/**
 * Exchange a single-use authorization code for its desktop bearer JWE after
 * verifying the caller's PKCE `codeVerifier` in constant time.
 */
export const exchangeAuthCode = async (
    code: string,
    codeVerifier: string,
): Promise<string | null> => {
    sweep();
    const key = await hashBridgeId(code);
    const entry = authCodes.get(key);
    if (!entry) return null;

    const derived = await computeCodeChallenge(codeVerifier);
    if (!timingSafeEqualAscii(derived, entry.codeChallenge)) {
        return null;
    }

    authCodes.delete(key);
    return entry.token;
};

/** Reset in-memory state (used by tests). */
export const clearDesktopBridge = (): void => {
    store.clear();
    authCodes.clear();
};
