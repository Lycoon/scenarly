/**
 * Cached projects persistence facade.
 * Delegates to the IndexedDB StorageProvider on all platforms.
 */

import type { UserSettings } from "@src/lib/utils/types";
import {
    getStorageProvider,
    type CachedProject,
    type FileFingerprint,
    type ProjectEntryInput,
} from "./storage-provider";
import { pushPendingPoster } from "@src/lib/posters/poster-store";
import { yjsDbKey } from "../y-local-provider";

export type { CachedProject, FileFingerprint };

// ── Public API ────────────────────────────────────────────────────────────────

export function generateCachedProjectId(): string {
    return crypto.randomUUID();
}

export async function createCachedProject(title: string, description?: string, author?: string): Promise<CachedProject> {
    const id = generateCachedProjectId();
    const provider = await getStorageProvider();
    await provider.createProject(id, title, description, false, author);
    return (await provider.get(id))!;
}

export async function createCachedProjectWithId(
    id: string,
    title: string,
    description?: string,
    synced: boolean = false,
    author?: string,
): Promise<CachedProject> {
    const provider = await getStorageProvider();
    await provider.createProject(id, title, description, synced, author);
    return (await provider.get(id))!;
}

export async function getCachedProjects(): Promise<CachedProject[]> {
    return (await getStorageProvider()).getAll();
}

export async function getCachedProject(id: string): Promise<CachedProject | null> {
    return (await getStorageProvider()).get(id);
}

export async function updateCachedProject(
    id: string,
    updates: { title?: string; description?: string; author?: string },
): Promise<void> {
    return (await getStorageProvider()).update(id, updates);
}

export async function markCachedProjectAsSynced(id: string): Promise<void> {
    return (await getStorageProvider()).markAsSynced(id);
}

export async function touchCachedProject(id: string): Promise<void> {
    return (await getStorageProvider()).touch(id);
}

export async function deleteCachedProject(id: string): Promise<void> {
    const provider = await getStorageProvider();
    await provider.delete(id);
    // Reclaim the project's binary assets (board images), its poster and its
    // local version history. This is the chokepoint every deletion flow funnels
    // through (DangerZone + discardCloudProjectData).
    await provider.deleteProjectAssets(id);
    await provider.deletePoster(id);
    await provider.deleteProjectSnapshots(id);
}

export async function isCachedProject(projectId: string): Promise<boolean> {
    return cachedProjectExists(projectId);
}

export async function isLocalOnlyProject(id: string): Promise<boolean> {
    return (await getStorageProvider()).get(id).then((p) => p?.isLocalOnly ?? false);
}

/** True only when a project is cached AND synced to the cloud (i.e. not
 *  local-only). An unknown/uncached project is treated as not cloud-synced, so
 *  asset code never fires network requests for it. */
export async function isCloudSyncedProject(id: string): Promise<boolean> {
    const project = await (await getStorageProvider()).get(id);
    return project ? !project.isLocalOnly : false;
}

export async function cachedProjectExists(id: string): Promise<boolean> {
    return (await getStorageProvider()).exists(id);
}

export async function ensureCachedEntries(projects: ProjectEntryInput[]): Promise<void> {
    if (projects.length === 0) return;
    return (await getStorageProvider()).ensureEntries(projects);
}

// ── File binding (desktop only) ───────────────────────────────────────────────
//
// Thin pass-throughs so UI code never reaches for the StorageProvider directly.
// The policy around these calls — when a write is safe, what to do when the file
// changed underneath us — lives in `src/lib/persistence/file-binding.ts`.

/** Bind a project to a `.scenarly` file that Scenarly will keep up to date. */
export async function bindProjectFile(
    id: string,
    path: string,
    fingerprint?: FileFingerprint,
): Promise<void> {
    return (await getStorageProvider()).bindProjectFile(id, path, fingerprint);
}

/** Stop keeping a project's file up to date, and forget the path. */
export async function unbindProjectFile(id: string): Promise<void> {
    return (await getStorageProvider()).unbindProjectFile(id);
}

/** Note a successful write, so the next one can be skipped or checked against it. */
export async function recordFileWrite(
    id: string,
    sv: Uint8Array,
    fingerprint?: FileFingerprint,
): Promise<void> {
    return (await getStorageProvider()).recordFileWrite(id, sv, fingerprint);
}

// ── Settings persistence ──────────────────────────────────────────────────────

export async function getPersistedSettings(): Promise<Partial<UserSettings>> {
    return (await getStorageProvider()).getSettings();
}

export async function persistSettings(updates: Partial<UserSettings>): Promise<void> {
    return (await getStorageProvider()).saveSettings(updates);
}

// ── Project migration / discard ──────────────────────────────────────────────

/**
 * Migrate a cloud project to a new local-only project.
 * Creates a new cached entry and copies the Yjs document from the old
 * IndexedDB database (`scenarly-<oldId>`) to a new one (`scenarly-<newId>`).
 */
export async function migrateToCachedProject(
    oldProjectId: string,
    title: string,
    description?: string,
): Promise<CachedProject> {
    const newProject = await copyToLocalProject(oldProjectId, title, description);
    await discardCloudProjectData(oldProjectId);
    return newProject;
}

/**
 * Copy a project into a new local-only project, leaving the original as it is:
 * the document, the assets cached on this device and the poster. A cloud
 * project's media that this device never loaded is not copied, so fetch it
 * first (see `cacheReferencedAssets`) while the cloud still has it.
 */
export async function copyToLocalProject(
    oldProjectId: string,
    title: string,
    description?: string,
): Promise<CachedProject> {
    const { Doc, applyUpdate, encodeStateAsUpdate } = await import("yjs");
    const { IndexeddbPersistence } = await import("y-indexeddb");

    // 1. Load the old project's Yjs document from IndexedDB
    const oldDoc = new Doc();
    const oldProvider = new IndexeddbPersistence(yjsDbKey(oldProjectId), oldDoc);
    await new Promise<void>((resolve) => oldProvider.on("synced", () => resolve()));

    const snapshot = encodeStateAsUpdate(oldDoc);
    oldProvider.destroy();
    oldDoc.destroy();

    // 2. Create a new local-only cached project entry
    const newProject = await createCachedProject(title, description);

    // 3. Write the snapshot into the new project's IndexedDB
    const newDoc = new Doc();
    applyUpdate(newDoc, snapshot);
    const newProvider = new IndexeddbPersistence(yjsDbKey(newProject.id), newDoc);
    await new Promise<void>((resolve) => newProvider.on("synced", () => resolve()));
    await new Promise((resolve) => setTimeout(resolve, 100));
    newProvider.destroy();
    newDoc.destroy();

    // 3b. Copy the project's binary assets to the new id (they are keyed by
    // projectId, so the copied board cards would otherwise reference nothing).
    const provider = await getStorageProvider();
    await provider.copyProjectAssets(oldProjectId, newProject.id);

    // 3c. Carry the poster over too, flagged as pending: the copy lives only on
    // this device now, so a later promotion to the cloud has to upload it.
    await provider.copyPoster(oldProjectId, newProject.id);
    const copiedPoster = await provider.getPoster(newProject.id);
    if (copiedPoster) await provider.putPoster({ ...copiedPoster, pendingUpload: true });

    return newProject;
}

const PROMOTE_UPLOAD_CONCURRENCY = 4;

/** Run `worker` across `items` with at most `concurrency` in-flight tasks, failing fast on error. */
async function runWithConcurrency<T>(
    items: readonly T[],
    concurrency: number,
    worker: (item: T) => Promise<void>,
): Promise<void> {
    if (items.length === 0) return;
    let cursor = 0;
    const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
        while (cursor < items.length) {
            const index = cursor++;
            await worker(items[index]);
        }
    });
    await Promise.all(runners);
}

/**
 * Promote a local-only cached project to a cloud project, reusing the same id.
 *
 * All local state (`isLocalOnly = true`, snapshots, assets, Y.js doc) stays
 * untouched until the cloud project record, referenced board assets, and
 * manual snapshots have all uploaded cleanly in parallel — so a network drop,
 * quota error, or closed tab mid-way leaves local data intact and makes retrying
 * completely idempotent.
 *
 * The Y.js doc at `scenarly-{projectId}` is unchanged — the cloud provider in
 * `useProjectYjs` pushes it to the empty server doc on next mount via the
 * standard CRDT handshake.
 */
export async function promoteLocalProjectToCloud(projectId: string): Promise<void> {
    const local = await getCachedProject(projectId);
    if (!local) throw new Error("Project not found in local cache");
    if (!local.isLocalOnly) return;

    const provider = await getStorageProvider();

    // 1. Gather manual snapshots and only the assets needed by the live doc +
    //    manual saves (ignoring deleted images only pinned by discarded auto-saves).
    const allSnapshots = await provider.listSnapshots(projectId);
    const manualSnapshots = allSnapshots.filter((s) => s.type === "manual");

    const manualPayloads = (
        await Promise.all(
            manualSnapshots.map(async (meta) => {
                const data = await provider.getSnapshotData(meta.key);
                return data ? { meta, data } : null;
            }),
        )
    ).filter((entry): entry is NonNullable<typeof entry> => entry !== null);

    let assetsComplete = true;
    const neededHashes = new Set<string>();
    const [{ collectReferencedHashes, SkipGcError }, { withProjectDoc }] = await Promise.all([
        import("@src/lib/assets/asset-refs"),
        import("@src/lib/project/project-state"),
    ]);
    await withProjectDoc(projectId, (doc) => {
        try {
            for (const hash of collectReferencedHashes(doc)) neededHashes.add(hash);
        } catch (e) {
            if (e instanceof SkipGcError) assetsComplete = false;
            else throw e;
        }
    });
    for (const snap of manualSnapshots) {
        if (snap.assetsUnparsed) {
            assetsComplete = false;
        } else {
            for (const hash of snap.assetHashes) neededHashes.add(hash);
        }
    }

    const assetHashesToUpload = assetsComplete ? [...neededHashes] : await provider.listAssetHashes(projectId);
    const assets = (await Promise.all(assetHashesToUpload.map((h) => provider.getAsset(projectId, h)))).filter(
        (a): a is NonNullable<typeof a> => a !== null,
    );

    // Pre-check owner quota before creating anything in the cloud.
    if (assets.length > 0) {
        const { fetchMyStorage } = await import("@src/lib/assets/cloud-asset-sync");
        const storage = await fetchMyStorage();
        const totalSize = assets.reduce((sum, a) => sum + a.size, 0);
        if (storage && storage.used + totalSize > storage.quota) {
            throw new Error("Uploading this project would exceed your storage limit.");
        }
    }

    // 2. Ensure the cloud project record exists (idempotent when owned by caller).
    const { uploadProjectToCloud, importManualSave } = await import("@src/lib/utils/requests");
    const res = await uploadProjectToCloud(projectId, {
        title: local.title,
        description: local.description ?? undefined,
        author: local.author ?? undefined,
    });
    if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(json.message ?? `Upload failed (${res.status})`);
    }

    // 3. Upload board assets and manual snapshots in parallel before committing
    //    locally; any error aborts here while local data & history remain intact.
    const { uploadAssetToCloud } = await import("@src/lib/assets/cloud-asset-sync");
    await runWithConcurrency(assets, PROMOTE_UPLOAD_CONCURRENCY, (asset) => uploadAssetToCloud(projectId, asset));
    await runWithConcurrency(manualPayloads, PROMOTE_UPLOAD_CONCURRENCY, ({ meta, data }) => {
        const date = new Date(meta.createdAt).toISOString();
        return importManualSave(projectId, { name: meta.name?.trim() || date, date }, data).then(() => undefined);
    });

    // 4. Only once cloud metadata, assets, and manual saves are durable in R2/Postgres
    //    do we flip the local sync flag and discard local snapshots.
    await markCachedProjectAsSynced(projectId);
    const { discardLocalSnapshots } = await import("@src/lib/saves/local-snapshots");
    await discardLocalSnapshots(projectId);

    // Best-effort poster upload; retries automatically on next open if offline.
    await pushPendingPoster(projectId);
}

/**
 * Delete the Yjs IndexedDB database for a project without touching its metadata.
 * Used when the server restores a snapshot so the next load syncs a clean state.
 */
export async function clearYjsData(projectId: string): Promise<void> {
    const dbName = yjsDbKey(projectId);
    await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase(dbName);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve(); // best-effort
        req.onblocked = () => resolve();
    });
}

/**
 * Discard a cloud project's local data (cached entry + Yjs IndexedDB database).
 */
export async function discardCloudProjectData(projectId: string): Promise<void> {
    await deleteCachedProject(projectId);
    await clearYjsData(projectId);
}
