import { NextRequest, NextResponse } from "next/server";

import * as S3 from "@src/lib/s3";
import * as ProjectService from "@src/server/service/project-service";
import { apiHandler, AuthApiContext } from "@src/lib/utils/api-handler";
import { NotFoundError, ProjectNotFoundError, validate } from "@src/lib/utils/api-utils";
import {
    ASSET_HASH_PATTERN,
    extensionForAssetMime,
    normalizeAssetMime,
} from "@src/lib/assets/asset-mime";

import z from "zod";

const QuerySchema = z.object({
    projectId: z.string(),
    hash: z.string().regex(ASSET_HASH_PATTERN, "Invalid asset hash"),
});

/**
 * GET `/projects/[projectId]/assets/[hash]`
 *
 * Streams a board asset's bytes through the (same-origin) API — the client caches
 * them in IndexedDB. Proxying keeps the bucket private and avoids R2 CORS setup.
 * Any project member (VIEWER+) may read.
 *
 * Responses always enforce `Content-Disposition: attachment`, `nosniff`, a
 * sandboxed CSP, and the non-scriptable MIME allowlist so direct navigation to
 * an asset URL can never execute active content on the app origin.
 */
async function getAsset(req: NextRequest, { routeParams, user }: AuthApiContext) {
    const { projectId, hash } = validate(QuerySchema, routeParams);

    const membership = await ProjectService.getMembership(projectId, user.id);
    if (!membership) throw new ProjectNotFoundError();

    const normalizedHash = hash.toLowerCase();
    const asset =
        (await ProjectService.getAsset(projectId, normalizedHash)) ??
        (hash !== normalizedHash ? await ProjectService.getAsset(projectId, hash) : null);
    if (!asset) throw new NotFoundError("Asset not found");

    const bytes = await S3.getObjectBytes(`assets/${projectId}/${asset.hash}`);
    if (!bytes) throw new NotFoundError("Asset not found");

    // Never serve disallowed/scriptable MIME types (such as text/html or
    // image/svg+xml), even if a legacy DB row predates upload validation.
    const safeMime = normalizeAssetMime(asset.mime) ?? "application/octet-stream";
    const filename = `${asset.hash.toLowerCase()}${extensionForAssetMime(safeMime)}`;

    return new NextResponse(bytes as BodyInit, {
        headers: {
            "Content-Type": safeMime,
            "Content-Length": String(bytes.byteLength),
            "Content-Disposition": `attachment; filename="${filename}"`,
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            // Content-addressed: bytes for a hash never change.
            "Cache-Control": "private, max-age=31536000, immutable",
        },
    });
}

export const GET = apiHandler(getAsset);
