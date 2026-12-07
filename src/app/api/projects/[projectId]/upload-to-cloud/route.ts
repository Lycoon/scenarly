import { ProjectRole } from "../../../../../generated/client/client";
import { NextRequest } from "next/server";
import * as ProjectService from "@src/server/service/project-service";
import { apiHandler, AuthApiContext } from "@src/lib/utils/api-handler";
import { ForbiddenError, InternalServerError, readBody, Success, SuccessCreated, validate } from "@src/lib/utils/api-utils";
import { requireCloudPlan } from "@src/lib/utils/plan-utils";

import z from "zod";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const QuerySchema = z.object({
    projectId: z.string().regex(UUID_REGEX, "Invalid project id"),
});

const BodySchema = z.object({
    title: z.string().min(1).max(256),
    description: z.string().max(2048).optional(),
    author: z.string().max(256).optional(),
});

/**
 * POST `/projects/[projectId]/upload-to-cloud`
 *
 * Promotes a local-only project to a cloud project, reusing the supplied id.
 * Idempotent when the caller already owns that project id so an interrupted
 * promotion can safely retry.
 */
async function uploadProjectToCloud(req: NextRequest, { routeParams, user }: AuthApiContext) {
    await requireCloudPlan(user.id);

    const { projectId } = validate(QuerySchema, routeParams);
    const body = await readBody(req);
    const { title, description, author } = validate(BodySchema, body);

    const existing = await ProjectService.getMembership(projectId, user.id);
    if (existing) {
        if (existing.role !== ProjectRole.OWNER) {
            throw new ForbiddenError();
        }
        return Success(existing);
    }

    await ProjectService.create({
        id: projectId,
        title,
        description,
        author,
        userId: user.id,
    });

    const membership = await ProjectService.getMembership(projectId, user.id);
    if (!membership) {
        throw new InternalServerError();
    }

    return SuccessCreated(membership);
}

export const POST = apiHandler(uploadProjectToCloud);
