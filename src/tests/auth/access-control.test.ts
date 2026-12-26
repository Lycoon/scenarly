import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectRole } from "@src/generated/client/browser";
import * as Roles from "@src/lib/utils/roles";
import { getJwtSecretKey, verifyInternalToken } from "@src/lib/utils/jwt-secret";
import { AppError } from "@src/lib/utils/api-errors";

const STRONG_SECRET = "s".repeat(40);

const expectStatus = async (promise: Promise<unknown>, statusCode: number) => {
    try {
        await promise;
        throw new Error(`Expected AppError with status ${statusCode}, but promise resolved`);
    } catch (err) {
        expect(err).toBeInstanceOf(AppError);
        expect((err as AppError).statusCode).toBe(statusCode);
    }
};

const expectStatusSync = (fn: () => unknown, statusCode: number) => {
    try {
        fn();
        throw new Error(`Expected AppError with status ${statusCode}, but call succeeded`);
    } catch (err) {
        expect(err).toBeInstanceOf(AppError);
        expect((err as AppError).statusCode).toBe(statusCode);
    }
};

const makeRequest = (token?: string) =>
    new Request("https://scenarly.com/api/internal/asset-gc", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

describe("project role hierarchy", () => {
    it("enforces strict superiority separately from inclusive checks", () => {
        expect(Roles.hasRoleOrGreater(ProjectRole.EDITOR, ProjectRole.EDITOR)).toBe(true);
        expect(Roles.hasRoleGreaterThan(ProjectRole.EDITOR, ProjectRole.EDITOR)).toBe(false);
        expect(Roles.hasRoleGreaterThan(ProjectRole.ADMIN, ProjectRole.ADMIN)).toBe(false);
        expect(Roles.hasRoleGreaterThan(ProjectRole.ADMIN, ProjectRole.OWNER)).toBe(false);
        expect(Roles.hasRoleGreaterThan(ProjectRole.ADMIN, ProjectRole.EDITOR)).toBe(true);
        expect(Roles.hasRoleGreaterThan(ProjectRole.ADMIN, ProjectRole.VIEWER)).toBe(true);
        expect(Roles.hasRoleGreaterThan(ProjectRole.OWNER, ProjectRole.ADMIN)).toBe(true);
        expect(Roles.hasRoleGreaterThan(ProjectRole.OWNER, ProjectRole.OWNER)).toBe(false);
    });

    it("rejects unknown and prototype-property role names", () => {
        expect(Roles.isValid("OWNER")).toBe(true);
        expect(Roles.isValid("VIEWER")).toBe(true);
        expect(Roles.isValid("toString")).toBe(false);
        expect(Roles.isValid("__proto__")).toBe(false);
        expect(Roles.isValid("constructor")).toBe(false);
    });
});

describe("internal JWT secret verification", () => {
    const env = process.env as Record<string, string | undefined>;
    const origSecret = env.JWT_SECRET;

    beforeEach(() => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });

    afterEach(() => {
        if (origSecret === undefined) delete env.JWT_SECRET;
        else env.JWT_SECRET = origSecret;
        vi.restoreAllMocks();
    });

    it("fails closed when JWT_SECRET is unset or blank and rejects 0-byte forged tokens", async () => {
        delete env.JWT_SECRET;
        expectStatusSync(() => getJwtSecretKey(), 500);

        // Pre-built HS256 token string (WebCrypto refuses to sign with a 0-byte key in browsers).
        const forged = "eyJhbGciOiJIUzI1NiJ9.eyJ0eXBlIjoiYXNzZXQtZ2MiLCJwcm9qZWN0SWQiOiJwMSIsImV4cCI6OTk5OTk5OTk5OX0.forged";
        await expectStatus(verifyInternalToken(makeRequest(forged), "asset-gc"), 500);

        env.JWT_SECRET = "   ";
        await expectStatus(verifyInternalToken(makeRequest(forged), "asset-gc"), 500);
    });

    it("accepts a valid HS256 token with exp and matching type, and rejects bad claims", async () => {
        env.JWT_SECRET = STRONG_SECRET;
        const key = new TextEncoder().encode(STRONG_SECRET);

        const valid = await new SignJWT({ type: "asset-gc", projectId: "p1" })
            .setProtectedHeader({ alg: "HS256" })
            .setExpirationTime("1m")
            .sign(key);
        const payload = await verifyInternalToken(makeRequest(valid), "asset-gc");
        expect(payload.projectId).toBe("p1");

        const wrongType = await new SignJWT({ type: "community-tick" })
            .setProtectedHeader({ alg: "HS256" })
            .setExpirationTime("1m")
            .sign(key);
        await expectStatus(verifyInternalToken(makeRequest(wrongType), "asset-gc"), 401);

        const missingExp = await new SignJWT({ type: "asset-gc", projectId: "p1" })
            .setProtectedHeader({ alg: "HS256" })
            .sign(key);
        await expectStatus(verifyInternalToken(makeRequest(missingExp), "asset-gc"), 401);

        const hs384 = await new SignJWT({ type: "asset-gc", projectId: "p1" })
            .setProtectedHeader({ alg: "HS384" })
            .setExpirationTime("1m")
            .sign(key);
        await expectStatus(verifyInternalToken(makeRequest(hs384), "asset-gc"), 401);

        await expectStatus(verifyInternalToken(makeRequest(), "asset-gc"), 401);
    });
});
