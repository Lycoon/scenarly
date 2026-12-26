import { describe, expect, it } from "vitest";
import { normalizeRoute } from "@src/lib/metrics/normalize-route";

describe("normalizeRoute", () => {
    it("collapses short dynamic route parameters using routeParams", () => {
        expect(normalizeRoute("/api/community/public/showcase/ab", { slug: "ab" })).toBe(
            "/api/community/public/showcase/:slug",
        );
        expect(normalizeRoute("/api/community/public/showcase/a.b", { slug: "a.b" })).toBe(
            "/api/community/public/showcase/:slug",
        );
        expect(normalizeRoute("/api/community/public/proof/x", { sha256: "x" })).toBe(
            "/api/community/public/proof/:sha256",
        );
    });

    it("handles multiple dynamic params and URL-encoded segments", () => {
        expect(normalizeRoute("/api/projects/p1/assets/deadbeef", { projectId: "p1", hash: "deadbeef" })).toBe(
            "/api/projects/:projectId/assets/:hash",
        );
        expect(normalizeRoute("/api/community/public/showcase/hello%20world", { slug: "hello world" })).toBe(
            "/api/community/public/showcase/:slug",
        );
    });

    it("matches right-to-left when a param equals a static segment name", () => {
        expect(normalizeRoute("/api/community/public/showcase/showcase", { slug: "showcase" })).toBe(
            "/api/community/public/showcase/:slug",
        );
    });

    it("falls back to collapsing long id-like segments when routeParams is empty", () => {
        expect(normalizeRoute("/api/projects/0193b2f4-8e3a-7c1d-9a4b-5e6f7a8b9c0d/saves")).toBe(
            "/api/projects/:id/saves",
        );
    });
});
