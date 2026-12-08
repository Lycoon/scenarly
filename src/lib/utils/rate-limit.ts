import { TooManyRequestsError } from "./api-errors";

/**
 * Fixed-window counter kept in this process's memory: at most `limit` hits per
 * key in any `windowMs`. Good enough for a single app container guarding a form
 * against floods; it resets on restart and is not shared between instances, so
 * it must never be the only thing standing between a caller and a paid resource.
 */
export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }) {
    const hits = new Map<string, number[]>();

    return {
        /** Counts a hit for `key`, or throws TooManyRequestsError when it is over the limit. */
        hit(key: string, message = "Too many requests. Please try again later.") {
            const now = Date.now();
            const recent = (hits.get(key) ?? []).filter((at) => now - at < windowMs);
            if (recent.length >= limit) {
                hits.set(key, recent);
                throw new TooManyRequestsError(message);
            }
            recent.push(now);
            hits.set(key, recent);

            // Drop keys that have gone quiet so the map does not grow without bound.
            if (hits.size > 10_000) {
                for (const [k, times] of hits) {
                    if (times.every((at) => now - at >= windowMs)) hits.delete(k);
                }
            }
        },
    };
}

/**
 * The caller's address as Traefik saw it. Traefik overwrites X-Real-Ip with the
 * connecting address, so a client cannot choose it; outside Traefik (local dev)
 * it is absent and every caller shares one bucket.
 */
export const clientIp = (headers: Headers) => headers.get("x-real-ip") ?? "unknown";
