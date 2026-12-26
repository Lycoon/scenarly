import { ProjectRole } from "../../../../../../generated/client/client";
import { apiHandler, AuthApiContext } from "@src/lib/utils/api-handler";
import {
    AppError,
    BodyFieldError,
    ForbiddenError,
    getCollabHttpUrl,
    readBody,
    Success,
    SuccessCreated,
    validate,
} from "@src/lib/utils/api-utils";
import { requireProjectCloudPlan } from "@src/lib/utils/plan-utils";

import * as Roles from "@src/lib/utils/roles";
import * as ProjectService from "@src/server/service/project-service";
import { getJwtSecretKey } from "@src/lib/utils/jwt-secret";

import { SignJWT } from "jose";
import z from "zod";
import { NextRequest } from "next/server";

const QuerySchema = z.object({
    projectId: z.string(),
});

const ImportParamsSchema = z.object({
    name: z.string().trim().min(1).max(256),
    date: z
        .string()
        .refine((v) => Number.isFinite(Date.parse(v)), "Invalid snapshot date")
        .transform((v) => new Date(v).toISOString()),
});

async function requireSaveRole(projectId: string, userId: string, minRole: ProjectRole, deniedMessage: string) {
    const member = await ProjectService.getMembership(projectId, userId);
    if (!member) {
        throw new ForbiddenError();
    }
    if (!Roles.hasRoleOrGreater(member.role, minRole)) {
        throw new ForbiddenError(deniedMessage);
    }
    await requireProjectCloudPlan(projectId);
}

async function forwardToWorker(
    projectId: string,
    method: string,
    path: string,
    payload?: { json?: unknown; binary?: ArrayBuffer },
): Promise<Response> {
    const secret = getJwtSecretKey();
    const token = await new SignJWT({ type: "admin-action", projectId })
        .setProtectedHeader({ alg: "HS256" })
        .setExpirationTime("1m")
        .sign(secret);

    const url = getCollabHttpUrl(`/${projectId}${path}`);
    const contentType = payload?.binary ? "application/octet-stream" : "application/json";
    const body = payload?.binary ?? (payload?.json !== undefined ? JSON.stringify(payload.json) : undefined);

    return fetch(url, {
        method,
        headers: {
            "Content-Type": contentType,
            Authorization: `Bearer ${token}`,
        },
        ...(body !== undefined ? { body } : {}),
    });
}

/**
 * POST `/projects/[projectId]/saves/manual`
 *
 * Creates a manual save with a user-provided name.
 * Requires EDITOR+ role.
 */
async function createManualSave(req: NextRequest, { routeParams, user }: AuthApiContext) {
    const { projectId } = validate(QuerySchema, routeParams);
    await requireSaveRole(projectId, user.id, ProjectRole.EDITOR, "Insufficient permissions to create saves");

    const body = await readBody(req);
    const res = await forwardToWorker(projectId, "POST", "/saves/manual", { json: body });

    if (!res.ok) {
        const text = await res.text();
        throw new ForbiddenError(text);
    }

    const data = await res.json();
    return SuccessCreated(data);
}

/**
 * PUT `/projects/[projectId]/saves/manual?name=...&date=...`
 *
 * Imports an existing local manual snapshot (raw Yjs update bytes) into R2 while
 * preserving its original timestamp. Idempotent per (date, name) key.
 * Requires EDITOR+ role.
 */
async function importManualSave(req: NextRequest, { routeParams, user }: AuthApiContext) {
    const { projectId } = validate(QuerySchema, routeParams);
    await requireSaveRole(projectId, user.id, ProjectRole.EDITOR, "Insufficient permissions to import saves");

    const { name, date } = validate(ImportParamsSchema, {
        name: req.nextUrl.searchParams.get("name"),
        date: req.nextUrl.searchParams.get("date"),
    });

    const binary = await req.arrayBuffer();
    if (binary.byteLength === 0) {
        throw new BodyFieldError("Snapshot payload cannot be empty");
    }

    const params = new URLSearchParams({ name, date });
    const res = await forwardToWorker(projectId, "PUT", `/saves/manual?${params.toString()}`, { binary });

    if (!res.ok) {
        const text = await res.text();
        throw new AppError(res.status, text || "Snapshot import failed");
    }

    const data = await res.json();
    return SuccessCreated(data);
}

/**
 * PATCH `/projects/[projectId]/saves/manual`
 *
 * Renames a manual save. Requires ADMIN+ role.
 */
async function renameManualSave(req: NextRequest, { routeParams, user }: AuthApiContext) {
    const { projectId } = validate(QuerySchema, routeParams);
    await requireSaveRole(projectId, user.id, ProjectRole.ADMIN, "Insufficient permissions to rename saves");

    const body = await readBody(req);
    const res = await forwardToWorker(projectId, "PATCH", "/saves/manual", { json: body });

    if (!res.ok) {
        const text = await res.text();
        throw new ForbiddenError(text);
    }

    return Success(null);
}

export const POST = apiHandler(createManualSave);
export const PUT = apiHandler(importManualSave);
export const PATCH = apiHandler(renameManualSave);
