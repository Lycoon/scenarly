import { apiHandler, AuthApiContext } from "@src/lib/utils/api-handler";
import { ForbiddenError, Success, validate } from "@src/lib/utils/api-utils";

import * as ProjectService from "@src/server/service/project-service";
import * as CloudLapseService from "@src/server/service/cloud-lapse-service";
import { CLOUD_TOKEN_TTL_MS } from "@src/lib/cloud/types";
import { getJwtSecretKey } from "@src/lib/utils/jwt-secret";

import { SignJWT } from "jose";
import z from "zod";
import { NextRequest } from "next/server";

const QuerySchema = z.object({
    projectId: z.string(),
});

async function projectCloudTokenRoute(req: NextRequest, { routeParams, user }: AuthApiContext) {
    const { projectId } = validate(QuerySchema, routeParams);
    const member = await ProjectService.getMembership(projectId, user.id);
    if (!member) {
        throw new ForbiddenError();
    }

    // Bring the room's lock in line with the owner's plan before this member
    // connects to it (see syncProjectLock).
    await CloudLapseService.syncProjectLock(projectId);

    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const payload = {
        userId: user.id,
        projectId: projectId,
        role: member.role,
        // Millisecond timestamp from the same server clock used by `/role-update`,
        // `/blacklist`, and `/allow` so same-second revocations cannot race.
        issuedAtMs: nowMs,
    };

    // Shared with the room's purge tombstone, which has to outlive every token
    // still in circulation when a project is deleted — keep the two derived
    // from one constant so they can never drift apart.
    const secret = getJwtSecretKey();
    const token = await new SignJWT(payload)
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt(nowSec)
        .setExpirationTime(nowSec + Math.floor(CLOUD_TOKEN_TTL_MS / 1000))
        .sign(secret);

    return Success(token);
}

export const GET = apiHandler(projectCloudTokenRoute);
