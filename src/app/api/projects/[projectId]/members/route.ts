import { apiHandler, AuthApiContext } from "@src/lib/utils/api-handler";
import { ProjectNotFoundError, Success, validate } from "@src/lib/utils/api-utils";

import * as ProjectService from "@src/server/service/project-service";

import z from "zod";
import { NextRequest } from "next/server";

const QuerySchema = z.object({
    projectId: z.string(),
});

/**
 * GET `/projects/[projectId]/members`
 *
 * Returns project memberships associated with projectId. Any project member may read.
 */
async function getProjectMemberships(req: NextRequest, { routeParams, user }: AuthApiContext) {
    const { projectId } = validate(QuerySchema, routeParams);
    const membership = await ProjectService.getMembership(projectId, user.id);
    if (!membership) {
        throw new ProjectNotFoundError();
    }

    const collaborators = await ProjectService.getCollaborators(projectId);
    return Success(collaborators);
}

export const GET = apiHandler(getProjectMemberships);
