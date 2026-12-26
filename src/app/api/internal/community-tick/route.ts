import { NextRequest } from "next/server";

import { apiHandler } from "@src/lib/utils/api-handler";
import { Success } from "@src/lib/utils/api-utils";
import { verifyInternalToken } from "@src/lib/utils/jwt-secret";
import * as CommunityJobsService from "@src/server/service/community-jobs-service";

/**
 * POST `/api/internal/community-tick`
 *
 * The Community scheduler. Fired every 15 minutes by the Worker's cron trigger
 * (see `scheduled()` in `src/lib/cloud/index.ts`) with a short-lived
 * Worker-signed JWT (`type: "community-tick"`), the same gate `asset-gc` uses.
 * Expires claims, auto-sends drafts past the 7-day floor, retires pooled
 * submissions, sends deadline reminders and reclaims R2 objects.
 */
async function internalCommunityTick(req: NextRequest) {
    await verifyInternalToken(req, "community-tick");
    return Success(await CommunityJobsService.tick());
}

export const POST = apiHandler(internalCommunityTick);
