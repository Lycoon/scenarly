import { NextRequest } from "next/server";

import { apiHandler } from "@src/lib/utils/api-handler";
import { Success } from "@src/lib/utils/api-utils";
import { verifyInternalToken } from "@src/lib/utils/jwt-secret";
import * as CloudLapseService from "@src/server/service/cloud-lapse-service";

/**
 * POST `/api/internal/cloud-lapse-tick`
 *
 * The Cloud lapse scheduler. Fired every 15 minutes by the Worker's cron
 * trigger (see `scheduled()` in `src/lib/cloud/index.ts`) with a short-lived
 * Worker-signed JWT (`type: "cloud-lapse-tick"`), the same gate
 * `community-tick` uses. Locks the projects of owners whose Cloud plan ended,
 * sends their notices, deletes their media when due, and reopens the projects
 * of owners who have Cloud again.
 */
async function internalCloudLapseTick(req: NextRequest) {
    await verifyInternalToken(req, "cloud-lapse-tick");
    return Success(await CloudLapseService.tick());
}

export const POST = apiHandler(internalCloudLapseTick);
