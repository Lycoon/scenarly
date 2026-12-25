import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    approveBridgeSession,
    AUTH_CODE_PATTERN,
    AUTH_CODE_TTL_MS,
    BRIDGE_ID_PATTERN,
    BRIDGE_TTL_MS,
    clearDesktopBridge,
    CODE_CHALLENGE_PATTERN,
    CODE_VERIFIER_PATTERN,
    computeCodeChallenge,
    exchangeAuthCode,
    getPendingBridgeSession,
    initBridgeSession,
    issueAuthCode,
    pollBridgeSession,
} from "@src/lib/desktop-bridge";

const VALID_VERIFIER = "a".repeat(43);
const OTHER_VERIFIER = "b".repeat(43);

describe("desktop OAuth PKCE bridge", () => {
    beforeEach(() => {
        clearDesktopBridge();
    });

    afterEach(() => {
        clearDesktopBridge();
        vi.useRealTimers();
    });

    it("completes an init → pending → approve → single-use PKCE poll handshake", async () => {
        const challenge = await computeCodeChallenge(VALID_VERIFIER);
        expect(challenge).toMatch(CODE_CHALLENGE_PATTERN);
        expect(VALID_VERIFIER).toMatch(CODE_VERIFIER_PATTERN);

        const session = await initBridgeSession(challenge);
        expect(session).not.toBeNull();
        expect(session!.bridgeId).toMatch(BRIDGE_ID_PATTERN);
        expect(session!.userCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

        const pending = await getPendingBridgeSession(session!.bridgeId);
        expect(pending?.userCode).toBe(session!.userCode);

        // Before explicit approval, polling with the right verifier returns pending.
        expect(await pollBridgeSession(session!.bridgeId, VALID_VERIFIER)).toEqual({ status: "pending" });

        // Approving attaches the JWE and hides the session from pending lookups.
        expect(await approveBridgeSession(session!.bridgeId, "jwe-token-123")).toBe("approved");
        expect(await getPendingBridgeSession(session!.bridgeId)).toBeNull();

        // Double approval is rejected.
        expect(await approveBridgeSession(session!.bridgeId, "jwe-token-456")).toBe("already-approved");

        // Polling with the matching verifier returns and immediately consumes the token.
        expect(await pollBridgeSession(session!.bridgeId, VALID_VERIFIER)).toEqual({
            status: "ready",
            token: "jwe-token-123",
        });
        expect(await pollBridgeSession(session!.bridgeId, VALID_VERIFIER)).toEqual({ status: "invalid" });
    });

    it("rejects approving an arbitrary unregistered bridgeId", async () => {
        const forgedId = "0".repeat(48);
        expect(await getPendingBridgeSession(forgedId)).toBeNull();
        expect(await approveBridgeSession(forgedId, "jwe-token")).toBe("not-found");
    });

    it("refuses polling with a wrong PKCE codeVerifier without burning the legitimate session", async () => {
        const challenge = await computeCodeChallenge(VALID_VERIFIER);
        const session = (await initBridgeSession(challenge))!;
        expect(await approveBridgeSession(session.bridgeId, "secret-jwe")).toBe("approved");

        // Attacker holding only bridgeId cannot claim the token with a different verifier.
        expect(await pollBridgeSession(session.bridgeId, OTHER_VERIFIER)).toEqual({ status: "invalid" });

        // Legitimate client holding the real verifier can still complete sign-in.
        expect(await pollBridgeSession(session.bridgeId, VALID_VERIFIER)).toEqual({
            status: "ready",
            token: "secret-jwe",
        });
    });

    it("expires pending and approved sessions after the bridge TTL", async () => {
        vi.useFakeTimers();
        const challenge = await computeCodeChallenge(VALID_VERIFIER);
        const session = (await initBridgeSession(challenge))!;

        vi.advanceTimersByTime(BRIDGE_TTL_MS + 1);

        expect(await getPendingBridgeSession(session.bridgeId)).toBeNull();
        expect(await approveBridgeSession(session.bridgeId, "late-jwe")).toBe("not-found");
        expect(await pollBridgeSession(session.bridgeId, VALID_VERIFIER)).toEqual({ status: "invalid" });
    });

    it("issues a single-use PKCE-bound auth code for direct Apple callbacks", async () => {
        const challenge = await computeCodeChallenge(VALID_VERIFIER);
        const state = "c".repeat(48);

        const code = await issueAuthCode(challenge, state, "native-jwe-token");
        expect(code).not.toBeNull();
        expect(code!).toMatch(AUTH_CODE_PATTERN);

        // Wrong verifier is rejected without burning the code.
        expect(await exchangeAuthCode(code!, OTHER_VERIFIER)).toBeNull();

        // Matching verifier returns the token once and deletes the code.
        expect(await exchangeAuthCode(code!, VALID_VERIFIER)).toBe("native-jwe-token");
        expect(await exchangeAuthCode(code!, VALID_VERIFIER)).toBeNull();
    });

    it("expires direct-callback auth codes after AUTH_CODE_TTL_MS", async () => {
        vi.useFakeTimers();
        const challenge = await computeCodeChallenge(VALID_VERIFIER);
        const code = (await issueAuthCode(challenge, "d".repeat(48), "expiring-jwe"))!;

        vi.advanceTimersByTime(AUTH_CODE_TTL_MS + 1);
        expect(await exchangeAuthCode(code, VALID_VERIFIER)).toBeNull();
    });
});
