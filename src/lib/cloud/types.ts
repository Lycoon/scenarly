/// <reference types="@cloudflare/workers-types" />

export interface Env {
    PROJECT_ROOM: DurableObjectNamespace;
    JWT_SECRET: string;
    SNAPSHOTS: R2Bucket;
    /** Base URL of the Next.js app, for the asset-GC callback (e.g. https://scenarly.com). */
    API_URL: string;
}

// Configuration
export const SAVE_DEBOUNCE_MS = 2000;
export const SNAPSHOT_INTERVAL_MS = 60_000; // 1 minute between R2 snapshots
export const STALE_AWARENESS_TIMEOUT_MS = 60000; // 60 seconds
export const AWARENESS_CLEANUP_INTERVAL_MS = 30000; // Check every 30 seconds

/**
 * Lifetime of a project cloud token, issued by `/api/projects/[projectId]/cloud-token`.
 *
 * Kept short (10 minutes) because the WebSocket gate validates the JWT without
 * querying the database; permission changes and kicks are also persisted in
 * Durable Object SQLite (`user_auth_state` / `blacklist`) so tokens issued
 * before a downgrade or re-invite are rejected immediately. A purged room still
 * keeps its tombstone for at least this long plus slack.
 */
export const CLOUD_TOKEN_TTL_MS = 10 * 60 * 1000; // 10 minutes

/**
 * How long a purged room keeps its tombstone before self-destructing.
 *
 * The token TTL is the real deadline: once the last token issued before the
 * deletion has expired, nothing can reach the room and there is nothing left to
 * refuse. The extra hour is slack for clock skew between the app that signs
 * tokens and the Worker that checks them.
 */
export const PURGE_TOMBSTONE_GRACE_MS = CLOUD_TOKEN_TTL_MS + 60 * 60 * 1000;

// Retention thresholds and the tiering that uses them live in
// `src/lib/saves/retention.ts`, shared with the device-local history.

export interface SessionInfo {
    clientIds: Set<number>;
    userId: string;
    /** The client's `clientId` param: tells a device coming back from another device of the same user. */
    connectionId?: string;
    /** Project role from the JWT — used to gate doc writes (VIEWER is read-only). */
    role: string;
    lastActivity: number;
}
