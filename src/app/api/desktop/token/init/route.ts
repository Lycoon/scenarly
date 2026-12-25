import { NextRequest, NextResponse } from "next/server";
import z from "zod";

import { apiHandler } from "@src/lib/utils/api-handler";
import { readBody, TooManyRequestsError, validate } from "@src/lib/utils/api-utils";
import { clientIp, createRateLimiter } from "@src/lib/utils/rate-limit";
import { CODE_CHALLENGE_PATTERN, initBridgeSession } from "@src/lib/desktop-bridge";

const InitBodySchema = z.object({
    codeChallenge: z.string().regex(CODE_CHALLENGE_PATTERN, "Invalid PKCE code challenge"),
});

const initLimiter = createRateLimiter({ limit: 30, windowMs: 10 * 60 * 1000 });

const NO_STORE_HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
};

/**
 * POST `/api/desktop/token/init`
 *
 * Pre-registers a desktop OAuth bridge session bound to a client-generated
 * PKCE S256 `codeChallenge`. Returns a random `bridgeId` and an 8-character
 * `userCode` the user compares between the app and the browser before approving.
 */
async function initDesktopBridgeRoute(req: NextRequest) {
    initLimiter.hit(clientIp(req.headers), "Too many sign-in attempts. Please try again shortly.");

    const body = await readBody(req);
    const { codeChallenge } = validate(InitBodySchema, body);

    const session = await initBridgeSession(codeChallenge);
    if (!session) {
        throw new TooManyRequestsError("Too many pending sign-in sessions. Please try again shortly.");
    }

    return NextResponse.json(
        { status: "success", data: session },
        { status: 201, headers: NO_STORE_HEADERS },
    );
}

export const POST = apiHandler(initDesktopBridgeRoute);
