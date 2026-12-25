import { NextRequest, NextResponse } from "next/server";
import z from "zod";

import { auth } from "@src/auth";
import { apiHandler } from "@src/lib/utils/api-handler";
import {
    ConflictError,
    ForbiddenError,
    NotFoundError,
    readBody,
    TooManyRequestsError,
    validate,
} from "@src/lib/utils/api-utils";
import { clientIp, createRateLimiter } from "@src/lib/utils/rate-limit";
import {
    approveBridgeSession,
    BRIDGE_ID_PATTERN,
    CODE_CHALLENGE_PATTERN,
    getPendingBridgeSession,
    issueAuthCode,
    OAUTH_STATE_PATTERN,
} from "@src/lib/desktop-bridge";
import { encodeDesktopBearer } from "@src/lib/auth-tokens";
import { isEmailAllowed } from "@src/lib/access-allowlist";
import * as UserService from "@src/server/service/user-service";
import { logger } from "@src/lib/utils/logger";

const BridgeIdQuerySchema = z.object({
    bridgeId: z.string().regex(BRIDGE_ID_PATTERN, "Invalid sign-in session"),
});

const ApproveBodySchema = z.union([
    z.object({
        bridgeId: z.string().regex(BRIDGE_ID_PATTERN, "Invalid sign-in session"),
    }),
    z.object({
        codeChallenge: z.string().regex(CODE_CHALLENGE_PATTERN, "Invalid PKCE code challenge"),
        state: z.string().regex(OAUTH_STATE_PATTERN, "Invalid OAuth state"),
    }),
]);

const infoLimiter = createRateLimiter({ limit: 60, windowMs: 10 * 60 * 1000 });
const approveLimiter = createRateLimiter({ limit: 30, windowMs: 10 * 60 * 1000 });

const NO_STORE_HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
};

/**
 * Defense-in-depth CSRF check on browser-cookie token approval: rejects
 * cross-site `Sec-Fetch-Site` and mismatched `Origin` headers while allowing
 * normal same-origin requests behind Traefik.
 */
function isAllowedSameOrigin(req: NextRequest): boolean {
    const fetchSite = req.headers.get("sec-fetch-site");
    if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
        return false;
    }

    const origin = req.headers.get("origin");
    if (!origin) return true;

    const allowed = new Set<string>([req.nextUrl.origin]);
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    const proto = req.headers.get("x-forwarded-proto") ?? (req.nextUrl.protocol.replace(":", "") || "https");
    if (host) allowed.add(`${proto}://${host}`);

    for (const candidate of [process.env.NEXT_PUBLIC_API_URL, process.env.AUTH_URL, process.env.NEXTAUTH_URL]) {
        if (!candidate) continue;
        try {
            allowed.add(new URL(candidate).origin);
        } catch {}
    }

    try {
        return allowed.has(new URL(origin).origin);
    } catch {
        return false;
    }
}

/**
 * GET `/api/desktop/token?bridgeId=...`
 *
 * Returns the human-readable verification code (`userCode`) for an active,
 * pending bridge session so `/desktop-oauth/start` and `/desktop-oauth/complete`
 * can display it before the user confirms sign-in.
 */
async function getDesktopBridgeInfoRoute(req: NextRequest) {
    infoLimiter.hit(clientIp(req.headers), "Too many requests. Please try again shortly.");

    const url = new URL(req.url);
    const { bridgeId } = validate(BridgeIdQuerySchema, {
        bridgeId: url.searchParams.get("bridgeId") ?? "",
    });

    const pending = await getPendingBridgeSession(bridgeId);
    if (!pending) {
        throw new NotFoundError("This sign-in session has expired or is invalid.");
    }

    return NextResponse.json(
        { status: "success", data: pending },
        { status: 200, headers: NO_STORE_HEADERS },
    );
}

/**
 * POST `/api/desktop/token`
 *
 * Called from `/desktop-oauth/complete` only after the user explicitly confirms
 * sign-in in the browser. Verifies the active web session against the database,
 * mints a desktop bearer JWE, and attaches it to the pre-registered bridge
 * session identified by `bridgeId`.
 */
async function approveDesktopTokenRoute(req: NextRequest) {
    approveLimiter.hit(clientIp(req.headers), "Too many sign-in approvals. Please try again shortly.");

    if (!isAllowedSameOrigin(req)) {
        logger.warn("[Desktop token] Rejected cross-origin approval attempt");
        throw new ForbiddenError("Cross-origin sign-in approval is not allowed");
    }

    const body = await readBody(req);
    const parsed = validate(ApproveBodySchema, body);

    const session = await auth();
    const sessionUserId = (session?.user as { id?: string } | undefined)?.id;
    if (!sessionUserId) {
        logger.warn("[Desktop token] No active session for token request");
        throw new ForbiddenError("Not authenticated");
    }

    const dbUser = await UserService.getUserFromId(sessionUserId);
    if (!dbUser || !isEmailAllowed(dbUser.email)) {
        logger.warn("[Desktop token] Session user unavailable or not allowed", { userId: sessionUserId });
        throw new ForbiddenError("Not authenticated");
    }

    const token = await encodeDesktopBearer({
        id: dbUser.id,
        email: dbUser.email,
        role: dbUser.role,
        createdAt: dbUser.createdAt.toISOString(),
    });

    // RFC 8252 direct-callback flow (macOS/iOS ASWebAuthenticationSession):
    // returns only a single-use authorization code bound to codeChallenge+state.
    if ("codeChallenge" in parsed) {
        const code = await issueAuthCode(parsed.codeChallenge, parsed.state, token);
        if (!code) {
            throw new TooManyRequestsError("Too many pending sign-in sessions. Please try again shortly.");
        }
        logger.debug("[Desktop token] Auth code issued for direct callback", { userId: dbUser.id });
        return NextResponse.json(
            { status: "success", data: { code, state: parsed.state } },
            { status: 200, headers: NO_STORE_HEADERS },
        );
    }

    const { bridgeId } = parsed;
    logger.debug("[Desktop token] Approving bridge session", { bridgeId: bridgeId.slice(0, 8) + "…" });

    const outcome = await approveBridgeSession(bridgeId, token);
    if (outcome === "not-found") {
        throw new NotFoundError("This sign-in session has expired or is invalid.");
    }
    if (outcome === "already-approved") {
        throw new ConflictError("This sign-in session has already been completed.");
    }

    logger.debug("[Desktop token] Bridge session approved", { userId: dbUser.id });

    return NextResponse.json(
        { status: "success", data: null },
        { status: 200, headers: NO_STORE_HEADERS },
    );
}

export const GET = apiHandler(getDesktopBridgeInfoRoute);
export const POST = apiHandler(approveDesktopTokenRoute);
