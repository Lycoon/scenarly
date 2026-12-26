import { ProjectRole } from "../../../../../../generated/client/client";
import { apiHandler, AuthApiContext } from "@src/lib/utils/api-handler";
import { ForbiddenError, getCollabHttpUrl, readBody, Success, validate } from "@src/lib/utils/api-utils";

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

async function forwardToWorker(
    projectId: string,
    method: string,
    path: string,
    body?: unknown,
): Promise<Response> {
    const secret = getJwtSecretKey();
    const token = await new SignJWT({ type: "admin-action", projectId })
        .setProtectedHeader({ alg: "HS256" })
        .setExpirationTime("1m")
        .sign(secret);

    const url = getCollabHttpUrl(`/${projectId}${path}`);
    const res = await fetch(url, {
        method,
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });

    return res;
}

/**
 * POST `/projects/[projectId]/saves/restore`
 *
 * Restores a save by key. Requires ADMIN+ role.
 * This replaces the live document for all connected collaborators.
 */
async function restoreSave(req: NextRequest, { routeParams, user }: AuthApiContext) {
    const { projectId } = validate(QuerySchema, routeParams);
    const member = await ProjectService.getMembership(projectId, user.id);
    if (!member) {
        throw new ForbiddenError();
    }

    if (!Roles.hasRoleOrGreater(member.role, ProjectRole.ADMIN)) {
        throw new ForbiddenError("Insufficient permissions to restore saves");
    }

    await requireProjectCloudPlan(projectId);

    const body = await readBody(req);
    const res = await forwardToWorker(projectId, "POST", "/saves/restore", body);

    if (!res.ok) {
        const text = await res.text();
        throw new ForbiddenError(text);
    }

    return Success(null);
}

export const POST = apiHandler(restoreSave);
