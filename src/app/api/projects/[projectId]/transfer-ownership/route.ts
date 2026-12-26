import { ProjectRole } from "../../../../../generated/client/client";
import { apiHandler, AuthApiContext } from "@src/lib/utils/api-handler";
import {
    BodyFieldError,
    ForbiddenError,
    NotFoundError,
    PaymentRequiredError,
    ProjectNotFoundError,
    readBody,
    StorageQuotaExceededError,
    Success,
    validate,
} from "@src/lib/utils/api-utils";
import { hasActivePlan } from "@src/lib/plans";
import { USER_STORAGE_QUOTA_BYTES } from "@src/lib/utils/storage-limits";

import * as ProjectService from "@src/server/service/project-service";
import * as UserService from "@src/server/service/user-service";
import * as CloudLapseService from "@src/server/service/cloud-lapse-service";
import * as CollabUtils from "@src/lib/cloud/utils";

import z from "zod";
import { NextRequest } from "next/server";
import { TransferOwnershipSchema } from "@src/lib/utils/api-bodies";
export type { TransferOwnershipBody } from "@src/lib/utils/api-bodies";

/** The role the outgoing owner keeps. Mirrors the copy in the danger zone. */
const PREVIOUS_OWNER_ROLE = ProjectRole.EDITOR;

const QuerySchema = z.object({
    projectId: z.string(),
});

/**
 * POST `/projects/[projectId]/transfer-ownership`
 *
 * Hands the OWNER role to another member of the project. The caller is demoted
 * to editor in the same transaction, so the project always has exactly one owner.
 */
async function transferOwnership(req: NextRequest, { routeParams, user }: AuthApiContext) {
    const body = await readBody(req);
    const { userId: newOwnerId } = validate(TransferOwnershipSchema, body);
    const { projectId } = validate(QuerySchema, routeParams);

    if (newOwnerId === user.id) throw new BodyFieldError("You already own this project");

    const member = await ProjectService.getMembership(projectId, user.id);
    if (!member) {
        throw new ProjectNotFoundError();
    }
    if (member.role !== ProjectRole.OWNER) {
        throw new ForbiddenError("Only the owner can transfer ownership");
    }

    // Ownership can only move to an existing member: the new owner needs project
    // access anyway, and going through the invite flow keeps that an explicit,
    // accepted step rather than something the outgoing owner can force.
    const newOwnerMembership = await ProjectService.getMembership(projectId, newOwnerId);
    if (!newOwnerMembership) {
        throw new NotFoundError("The new owner must be a member of this project");
    }

    // The owner is the quota holder for the project's cloud assets (see the asset
    // upload route), so handing the project to a free account would silently break
    // uploads for the whole team.
    const newOwner = await UserService.getUserFromId(newOwnerId);
    if (!newOwner) {
        throw new NotFoundError("The new owner must be a member of this project");
    }
    if (!hasActivePlan(newOwner, "CLOUD")) {
        throw new PaymentRequiredError("The new owner needs an active Cloud subscription");
    }
    // The project's media moves onto the new owner's quota with it.
    const [newOwnerUsed, projectUsed] = await Promise.all([
        ProjectService.getOwnerStorageUsed(newOwnerId),
        ProjectService.getProjectStorageUsed(projectId),
    ]);
    if (newOwnerUsed + projectUsed > USER_STORAGE_QUOTA_BYTES) {
        throw new StorageQuotaExceededError("The project's media does not fit in the new owner's storage");
    }

    await ProjectService.transferOwnership(projectId, user.id, newOwnerId, PREVIOUS_OWNER_ROLE);

    // Push both role changes to any live WS (demoting the outgoing owner first)
    // so the server-side write gate and client UI flip immediately, and run
    // both even if one call fails before surfacing the failure.
    const roleUpdates = await Promise.allSettled([
        CollabUtils.notifyRoleChange(user.id, projectId, PREVIOUS_OWNER_ROLE),
        CollabUtils.notifyRoleChange(newOwnerId, projectId, ProjectRole.OWNER),
    ]);
    const failedUpdate = roleUpdates.find((r) => r.status === "rejected");
    if (failedUpdate) {
        throw failedUpdate.reason;
    }

    // The caller may be a lapsed owner handing the project on (no plan of
    // their own is needed for that): the new owner's Cloud reopens it.
    await CloudLapseService.unlockProject(projectId);

    return Success({ ownerId: newOwnerId, previousOwnerRole: PREVIOUS_OWNER_ROLE });
}

export const POST = apiHandler(transferOwnership);
