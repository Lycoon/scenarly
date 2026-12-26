import { NextRequest, NextResponse } from "next/server";
import z from "zod";

import { apiHandler } from "@src/lib/utils/api-handler";
import { ForbiddenError, readBody, validate } from "@src/lib/utils/api-utils";
import { clientIp, createRateLimiter } from "@src/lib/utils/rate-limit";
import {
    BRIDGE_ID_PATTERN,
    CODE_VERIFIER_PATTERN,
    pollBridgeSession,
} from "@src/lib/desktop-bridge";

const PollBodySchema = z.object({
    bridgeId: z.string().regex(BRIDGE_ID_PATTERN, "Invalid sign-in session"),
    codeVerifier: z.string().regex(CODE_VERIFIER_PATTERN, "Invalid PKCE verifier"),
});

// Polling runs every ~2s for up to 5 minutes (~150 requests per attempt).
const pollLimiter = createRateLimiter({ limit: 300, windowMs: 5 * 60 * 1000 });

const NO_STORE_HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
};

/**
 * POST `/api/desktop/token/poll`
 *
 * Polled by the desktop/mobile client with `{ bridgeId, codeVerifier }` in the
 * JSON body (never in URL query strings). Verifies the PKCE `codeVerifier`
 * against the registered `codeChallenge` before returning `{ token }` once
 * approved, or `{ token: null }` while pending.
 */
async function pollRoute(req: NextRequest) {
    pollLimiter.hit(clientIp(req.headers), "Too many poll requests. Please try again shortly.");

    const body = await readBody(req);
    const { bridgeId, codeVerifier } = validate(PollBodySchema, body);

    const result = await pollBridgeSession(bridgeId, codeVerifier);
    if (result.status === "invalid") {
        throw new ForbiddenError("Invalid or expired sign-in session");
    }

    return NextResponse.json(
        { status: "success", data: { token: result.status === "ready" ? result.token : null } },
        { status: 200, headers: NO_STORE_HEADERS },
    );
}

export const POST = apiHandler(pollRoute);
