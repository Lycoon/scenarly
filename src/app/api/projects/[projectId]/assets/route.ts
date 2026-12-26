import { NextRequest } from "next/server";
import { ProjectRole } from "../../../../../generated/client/client";

import * as S3 from "@src/lib/s3";
import * as ProjectService from "@src/server/service/project-service";
import * as Roles from "@src/lib/utils/roles";
import { apiHandler, AuthApiContext } from "@src/lib/utils/api-handler";
import {
    BodyFieldError,
    ForbiddenError,
    InternalServerError,
    ProjectNotFoundError,
    Success,
    SuccessCreated,
    validate,
} from "@src/lib/utils/api-utils";
import { requireCloudPlan } from "@src/lib/utils/plan-utils";
import { sha256Hex } from "@src/lib/assets/asset-hash";
import {
    ASSET_HASH_PATTERN,
    normalizeAssetMime,
    verifyAssetBytesMatchMime,
} from "@src/lib/assets/asset-mime";
import { MAX_ASSET_SIZE_BYTES, USER_STORAGE_QUOTA_BYTES } from "@src/lib/utils/storage-limits";

import z from "zod";

const ParamsSchema = z.object({
    projectId: z.string(),
});

const QuerySchema = z.object({
    projectId: z.string(),
    hash: z.string().regex(ASSET_HASH_PATTERN, "Invalid asset hash"),
    mime: z.string().min(1).max(128),
    w: z.coerce.number().int().min(0).default(0),
    h: z.coerce.number().int().min(0).default(0),
});

/**
 * GET `/projects/[projectId]/assets`
 *
 * Lists the project's tracked assets (hash, mime, size, dimensions) for the
 * Storage dashboard. Any project member (VIEWER+) may read.
 */
async function listAssets(req: NextRequest, { routeParams, user }: AuthApiContext) {
    const { projectId } = validate(ParamsSchema, routeParams);

    const membership = await ProjectService.getMembership(projectId, user.id);
    if (!membership) throw new ProjectNotFoundError();

    const assets = await ProjectService.getProjectAssets(projectId);
    return Success({ assets });
}

/**
 * POST `/projects/[projectId]/assets?hash=&mime=&w=&h=`
 *
 * Uploads a board asset (image / audio) to R2 at `assets/{projectId}/{hash}` and
 * records a tracking row. Body is the raw bytes. Idempotent: an already-stored
 * hash returns `{ deduped: true }` without re-charging the owner's quota.
 */
async function uploadAsset(req: NextRequest, { routeParams, searchParams, user }: AuthApiContext) {
    const { projectId, hash, mime, w, h } = validate(QuerySchema, { ...routeParams, ...searchParams });

    const membership = await ProjectService.getMembership(projectId, user.id);
    if (!membership) throw new ProjectNotFoundError();
    if (!Roles.hasRoleOrGreater(membership.role, ProjectRole.EDITOR)) throw new ForbiddenError();

    const ownerId = await ProjectService.getProjectOwnerId(projectId);
    if (!ownerId) throw new InternalServerError();
    await requireCloudPlan(ownerId);

    const normalizedMime = normalizeAssetMime(mime);
    if (!normalizedMime) throw new BodyFieldError("Unsupported asset media type");
    const normalizedHash = hash.toLowerCase();

    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.byteLength === 0) throw new BodyFieldError("Empty asset body");
    if (bytes.byteLength > MAX_ASSET_SIZE_BYTES) throw new BodyFieldError("Asset exceeds maximum size");
    if (!verifyAssetBytesMatchMime(bytes, normalizedMime)) {
        throw new BodyFieldError("Asset content does not match declared media type");
    }

    // Integrity: the bytes must match the claimed content-addressed hash.
    const actualHash = await sha256Hex(bytes.buffer as ArrayBuffer);
    if (actualHash !== normalizedHash) throw new BodyFieldError("Asset hash mismatch");

    // Reserve quota + tracking row atomically under the owner's row lock
    // before touching R2 so concurrent uploads cannot bypass the quota and
    // transient DB errors can never strand untracked R2 objects.
    const reservation = await ProjectService.reserveAsset(
        ownerId,
        {
            projectId,
            hash: normalizedHash,
            mime: normalizedMime,
            size: bytes.byteLength,
            width: w,
            height: h,
        },
        USER_STORAGE_QUOTA_BYTES,
    );
    if (reservation === "deduped") return SuccessCreated({ deduped: true });

    const ok = await S3.putObject(`assets/${projectId}/${normalizedHash}`, bytes, normalizedMime);
    if (!ok) {
        await ProjectService.deleteAssets(projectId, [normalizedHash]).catch((err) => {
            console.error("[assets] Failed to roll back reserved asset row:", { projectId, hash: normalizedHash, err });
        });
        throw new InternalServerError();
    }

    return SuccessCreated({ deduped: false });
}

export const GET = apiHandler(listAssets);
export const POST = apiHandler(uploadAsset);
