import { NextRequest } from "next/server";
import z from "zod";

import { apiHandler, AuthApiContext } from "@src/lib/utils/api-handler";
import { readBody, Success, validate } from "@src/lib/utils/api-utils";
import { createRateLimiter } from "@src/lib/utils/rate-limit";
import { readClient } from "@src/lib/client-version";
import { SUPPORT_CATEGORIES, SUPPORT_MESSAGE_MAX } from "@src/lib/support";
import { sendSupportRequest } from "@src/server/service/support-service";

const short = z.string().trim().max(200).optional();

const SupportBodySchema = z.object({
    category: z.enum(SUPPORT_CATEGORIES),
    message: z.string().trim().min(1, "Please describe your request").max(SUPPORT_MESSAGE_MAX),
    diagnostics: z
        .object({
            build: short,
            platform: short,
            locale: short,
            projectId: short,
            userAgent: z.string().trim().max(500).optional(),
        })
        .default({}),
});

const supportLimiter = createRateLimiter({ limit: 5, windowMs: 60 * 60 * 1000 });

/** POST `/support` — mails the signed-in user's request to support; answers with its reference. */
async function createSupportRequest(req: NextRequest, { user }: AuthApiContext) {
    supportLimiter.hit(user.id, "You have sent several requests in the last hour. Please wait before sending another.");

    const body = validate(SupportBodySchema, await readBody(req));
    const reference = await sendSupportRequest(user, body, readClient(req.headers));

    return Success({ reference });
}

export const POST = apiHandler(createSupportRequest);
