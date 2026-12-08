import { NextResponse } from "next/server";
import z from "zod";
import { BodyFieldError, MissingBodyError } from "./api-errors";

export * from "./api-errors";

export interface ApiResponse<T = unknown> {
    status: "success" | "error";
    message?: string;
    /** Machine-readable reason, when a client must branch on it (see `AppError.code`). */
    code?: string;
    data?: T;
}

export const SuccessNoContent = () => {
    return new NextResponse(null, { status: 204 });
};

export const Success = <T>(data: T, message?: string) => {
    return NextResponse.json({ status: "success", data, ...(message && { message }) }, { status: 200 });
};

export const SuccessCreated = <T>(data: T, message?: string) => {
    return NextResponse.json({ status: "success", data, ...(message && { message }) }, { status: 201 });
};

export function validate<T>(schema: z.ZodSchema<T>, data: unknown): T {
    const result = schema.safeParse(data);

    if (!result.success) {
        const errorMessage = result.error.issues.map((i) => i.message).join(", ");
        throw new BodyFieldError(errorMessage);
    }

    return result.data;
}

/**
 * The request's JSON body. A body that is missing or does not parse is the
 * caller's mistake, so it is answered with a 400 rather than as a server error.
 */
export async function readBody(req: Request): Promise<unknown> {
    try {
        return await req.json();
    } catch {
        throw new MissingBodyError("Missing or invalid JSON body");
    }
}

/**
 * Converts a WebSocket URL (ws:// or wss://) to an HTTP URL (http:// or https://).
 * Useful for calling REST endpoints on the collaboration Worker from the Next.js server.
 */
export function getCollabHttpUrl(path: string): string {
    const baseUrl = process.env.NEXT_PUBLIC_CLOUD_URL || "";
    return `${baseUrl}${path}`;
}
