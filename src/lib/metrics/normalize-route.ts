const ID_SEGMENT = /^[0-9a-z_-]{20,}$/i;

const safeDecode = (value: string): string => {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
};

/**
 * Collapse dynamic route segments into low-cardinality placeholders so
 * Prometheus `route` labels stay strictly bounded even for short or unusual
 * parameters (e.g. `/api/community/public/showcase/ab` → `.../showcase/:slug`).
 *
 * Matches parameter values from right to left so a value equal to a static
 * prefix segment (e.g. `.../showcase/showcase`) replaces the tail parameter
 * rather than the static segment.
 */
export function normalizeRoute(
    pathname: string,
    routeParams: Record<string, string | string[]> = {},
): string {
    const segments = pathname.split("/");
    const replaced = new Set<number>();

    for (const [key, rawValue] of Object.entries(routeParams)) {
        const values = Array.isArray(rawValue) ? rawValue : [rawValue];
        for (let vi = values.length - 1; vi >= 0; vi--) {
            const value = values[vi];
            if (!value) continue;
            for (let i = segments.length - 1; i >= 0; i--) {
                if (replaced.has(i) || !segments[i]) continue;
                if (segments[i] === value || safeDecode(segments[i]) === value) {
                    segments[i] = `:${key}`;
                    replaced.add(i);
                    break;
                }
            }
        }
    }

    return segments
        .map((segment, i) => (!replaced.has(i) && ID_SEGMENT.test(segment) ? ":id" : segment))
        .join("/");
}
