import { NextRequest } from "next/server";

import { apiHandler } from "@src/lib/utils/api-handler";
import { readBody, Success, UnauthorizedError, validate } from "@src/lib/utils/api-utils";
import { verifyInternalToken } from "@src/lib/utils/jwt-secret";
import { reconcileProjectAssets } from "@src/server/service/asset-gc-service";

import z from "zod";

const BodySchema = z.object({
    projectId: z.string(),
    referenced: z.array(z.string()),
    complete: z.boolean(),
});

/**
 * POST `/api/internal/asset-gc`
 *
 * Worker→app callback fired after the DurableObject prunes snapshots, so orphaned
 * R2 assets are reclaimed without waiting for a project reopen. Authenticated by a
 * short-lived Worker-signed JWT (`type: "asset-gc"`), not a user session — it's in
 * the proxy's public allowlist and verifies the token itself.
 */
async function internalAssetGc(req: NextRequest) {
    const payload = await verifyInternalToken(req, "asset-gc");

    const { projectId, referenced, complete } = validate(BodySchema, await readBody(req));
    if (typeof payload.projectId !== "string" || payload.projectId !== projectId) throw new UnauthorizedError();

    const deleted = await reconcileProjectAssets(projectId, referenced, complete);
    return Success({ deleted });
}

export const POST = apiHandler(internalAssetGc);
