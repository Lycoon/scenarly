import { apiHandler } from "@src/lib/utils/api-handler";
import { readBody, SuccessNoContent, validate } from "@src/lib/utils/api-utils";
import { clientIp, createRateLimiter } from "@src/lib/utils/rate-limit";
import { sendContactEmail } from "@src/lib/mail/mail";
import { NextRequest } from "next/server";
import z from "zod";

// The reasons the landing's contact form offers; anything else is not ours.
const ContactBodySchema = z.object({
    email: z.string().trim().email().max(254),
    reason: z.enum(["Bug report", "Feature request", "General inquiry", "Other"]),
    message: z.string().trim().min(1).max(5000),
});

// Public and unauthenticated, so the address is the only handle on a flood.
const contactLimiter = createRateLimiter({ limit: 5, windowMs: 60 * 60 * 1000 });

async function handleContact(req: NextRequest) {
    contactLimiter.hit(clientIp(req.headers), "Too many messages sent. Please try again in an hour.");

    const body = await readBody(req);
    const { email, reason, message } = validate(ContactBodySchema, body);

    await sendContactEmail(email, reason, message);

    return SuccessNoContent();
}

export const POST = apiHandler(handleContact);
