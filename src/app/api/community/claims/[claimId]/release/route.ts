import { NextRequest } from "next/server";

import * as ReviewService from "@src/server/service/community-review-service";
import { apiHandler, AuthApiContext } from "@src/lib/utils/api-handler";
import { SuccessNoContent, validate } from "@src/lib/utils/api-utils";
import { createRateLimiter } from "@src/lib/utils/rate-limit";

import z from "zod";

const ParamsSchema = z.object({ claimId: z.string() });
const releaseLimiter = createRateLimiter({ limit: 10, windowMs: 10 * 60 * 1000 });

/** POST `/community/claims/[claimId]/release` — give the script up without a review; no ticket, no penalty. */
async function releaseClaim(req: NextRequest, { user, routeParams }: AuthApiContext) {
    releaseLimiter.hit(user.id);
    const { claimId } = validate(ParamsSchema, routeParams);
    await ReviewService.releaseOwnClaim(claimId, user.id);
    return SuccessNoContent();
}

export const POST = apiHandler(releaseClaim);
