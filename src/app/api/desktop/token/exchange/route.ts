import { NextRequest, NextResponse } from "next/server";
import z from "zod";

import { apiHandler } from "@src/lib/utils/api-handler";
import { ForbiddenError, readBody, validate } from "@src/lib/utils/api-utils";
import { clientIp, createRateLimiter } from "@src/lib/utils/rate-limit";
import {
    AUTH_CODE_PATTERN,
    CODE_VERIFIER_PATTERN,
    exchangeAuthCode,
} from "@src/lib/desktop-bridge";

const ExchangeBodySchema = z.object({
    code: z.string().regex(AUTH_CODE_PATTERN, "Invalid authorization code"),
    codeVerifier: z.string().regex(CODE_VERIFIER_PATTERN, "Invalid PKCE verifier"),
});

const exchangeLimiter = createRateLimiter({ limit: 30, windowMs: 10 * 60 * 1000 });

const NO_STORE_HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
};

/**
 * POST `/api/desktop/token/exchange`
 *
 * Completes the RFC 8252 direct-callback flow (macOS/iOS
 * `ASWebAuthenticationSession`): verifies `codeVerifier` against the
 * `codeChallenge` bound to the single-use `code`, then returns `{ token }`.
 */
async function exchangeRoute(req: NextRequest) {
    exchangeLimiter.hit(clientIp(req.headers), "Too many sign-in attempts. Please try again shortly.");

    const body = await readBody(req);
    const { code, codeVerifier } = validate(ExchangeBodySchema, body);

    const token = await exchangeAuthCode(code, codeVerifier);
    if (!token) {
        throw new ForbiddenError("Invalid or expired authorization code");
    }

    return NextResponse.json(
        { status: "success", data: { token } },
        { status: 200, headers: NO_STORE_HEADERS },
    );
}

export const POST = apiHandler(exchangeRoute);
