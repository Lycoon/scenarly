import { jwtVerify, type JWTPayload } from "jose";
import { InternalServerError, UnauthorizedError } from "./api-errors";

const MIN_PROD_JWT_SECRET_LENGTH = 32;
let warnedShortSecret = false;

/**
 * Read and validate `process.env.JWT_SECRET` for signing/verifying HS256 JWTs
 * shared with the Cloudflare collaboration Worker.
 *
 * Fails closed whenever the secret is missing/blank (preventing verification
 * against a 0-byte key) or shorter than 32 characters in production. Server
 * logs carry the exact reason; the HTTP response stays generic.
 */
export function getJwtSecretKey(): Uint8Array {
    const secret = process.env.JWT_SECRET;
    if (!secret || !secret.trim()) {
        console.error("[security] JWT_SECRET is missing or empty.");
        throw new InternalServerError();
    }
    if (secret.length < MIN_PROD_JWT_SECRET_LENGTH) {
        if (process.env.NODE_ENV === "production") {
            console.error(`[security] JWT_SECRET must be at least ${MIN_PROD_JWT_SECRET_LENGTH} characters in production.`);
            throw new InternalServerError();
        }
        if (!warnedShortSecret) {
            warnedShortSecret = true;
            console.warn(`[security] JWT_SECRET is shorter than ${MIN_PROD_JWT_SECRET_LENGTH} characters.`);
        }
    }
    return new TextEncoder().encode(secret);
}

/**
 * Verify a Worker→app internal callback bearer JWT. Fails closed if
 * `JWT_SECRET` is missing/weak, pins HS256, requires `exp`, and checks `type`.
 */
export async function verifyInternalToken(req: Request, expectedType: string): Promise<JWTPayload> {
    const authHeader = req.headers.get("authorization");
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
    if (!token) throw new UnauthorizedError();

    const secretKey = getJwtSecretKey();
    let payload: JWTPayload;
    try {
        ({ payload } = await jwtVerify(token, secretKey, {
            algorithms: ["HS256"],
            requiredClaims: ["exp"],
        }));
    } catch {
        throw new UnauthorizedError();
    }

    if (payload.type !== expectedType) throw new UnauthorizedError();
    return payload;
}
