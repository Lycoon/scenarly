import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mockUploadProjectToCloud = vi.fn();
const mockImportManualSave = vi.fn();
const mockFetchMyStorage = vi.fn();
const mockUploadAssetToCloud = vi.fn();

vi.mock("@src/lib/utils/requests", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@src/lib/utils/requests")>();
    return {
        ...actual,
        uploadProjectToCloud: (...args: unknown[]) => mockUploadProjectToCloud(...args),
        importManualSave: (...args: unknown[]) => mockImportManualSave(...args),
    };
});

vi.mock("@src/lib/assets/cloud-asset-sync", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@src/lib/assets/cloud-asset-sync")>();
    return {
        ...actual,
        fetchMyStorage: (...args: unknown[]) => mockFetchMyStorage(...args),
        uploadAssetToCloud: (...args: unknown[]) => mockUploadAssetToCloud(...args),
    };
});

import {
    createCachedProjectWithId,
    isLocalOnlyProject,
    promoteLocalProjectToCloud,
} from "@src/lib/persistence/storage-provider/local-persistence";
import { getStorageProvider, type StoredAsset } from "@src/lib/persistence/storage-provider/storage-provider";
import { writeYjsDocumentLocally, yjsDbKey } from "@src/lib/persistence/y-local-provider";
import { ProjectState } from "@src/lib/project/project-state";
import { writeAutoSnapshot, writeManualSnapshot } from "@src/lib/saves/local-snapshots";

const pid = () => `test-promote-${Math.random().toString(36).slice(2)}`;

const makeAsset = (projectId: string, hash: string, size = 128): StoredAsset => ({
    key: `${projectId}/${hash}`,
    projectId,
    hash,
    mime: "image/png",
    size,
    width: 100,
    height: 100,
    data: new ArrayBuffer(size),
    createdAt: Date.now(),
});

function setBoardCards(doc: ProjectState, hashes: string[]): void {
    const boardId = "board-1";
    doc.transact(() => {
        if (!doc.documents().has(boardId)) {
            doc.documents().set(boardId, {
                id: boardId,
                title: "Moodboard",
                type: "board",
                parentId: null,
                order: 0,
            });
        }
        doc.boardData(boardId).set(
            "cards",
            JSON.stringify(hashes.map((hash) => ({ id: hash, type: "image", assetId: hash }))),
        );
    });
}

async function cleanup(projectId: string): Promise<void> {
    const provider = await getStorageProvider();
    await provider.deleteProjectSnapshots(projectId);
    await provider.deleteProjectAssets(projectId);
    await provider.delete(projectId);
    await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase(yjsDbKey(projectId));
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
    });
}

beforeAll(async () => {
    await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase("scenarly-local");
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
    });
});

beforeEach(() => {
    mockUploadProjectToCloud.mockReset().mockResolvedValue(new Response(JSON.stringify({ status: "success" }), { status: 201 }));
    mockImportManualSave.mockReset().mockImplementation(async (projectId, meta, data: ArrayBuffer) => ({
        key: `${projectId}/manual/${meta.date}___${encodeURIComponent(meta.name)}`,
        type: "manual",
        name: meta.name,
        date: meta.date,
        size: data.byteLength,
    }));
    mockFetchMyStorage.mockReset().mockResolvedValue({ used: 0, quota: 5 * 1024 ** 3 });
    mockUploadAssetToCloud.mockReset().mockResolvedValue(undefined);
});

describe("promoteLocalProjectToCloud", () => {
    it("uploads live + manual-save assets and manual snapshots while skipping auto-save orphans", async () => {
        const projectId = pid();
        await createCachedProjectWithId(projectId, "Promoted Script");
        const provider = await getStorageProvider();

        const liveHash = "a".repeat(64);
        const manualOnlyHash = "b".repeat(64);
        const autoOnlyHash = "c".repeat(64);

        await Promise.all([
            provider.putAsset(makeAsset(projectId, liveHash)),
            provider.putAsset(makeAsset(projectId, manualOnlyHash)),
            provider.putAsset(makeAsset(projectId, autoOnlyHash)),
        ]);

        // Step 1: board has manualOnlyHash -> create manual save
        const doc = new ProjectState();
        doc.metadata().set("title", "Promoted Script");
        setBoardCards(doc, [manualOnlyHash]);
        await writeYjsDocumentLocally(projectId, doc);
        const manual1 = await writeManualSnapshot(projectId, "Act 1 Draft");

        // Step 2: board swaps to autoOnlyHash -> create auto-save
        setBoardCards(doc, [autoOnlyHash]);
        await writeYjsDocumentLocally(projectId, doc);
        await writeAutoSnapshot(projectId);

        // Step 3: board swaps to liveHash -> create second manual save
        setBoardCards(doc, [liveHash]);
        await writeYjsDocumentLocally(projectId, doc);
        const manual2 = await writeManualSnapshot(projectId, "Lock Draft");
        doc.destroy();

        await promoteLocalProjectToCloud(projectId);

        expect(mockUploadProjectToCloud).toHaveBeenCalledTimes(1);

        const uploadedAssets = mockUploadAssetToCloud.mock.calls.map((c) => (c[1] as StoredAsset).hash).sort();
        expect(uploadedAssets).toEqual([liveHash, manualOnlyHash].sort());

        const importedNames = mockImportManualSave.mock.calls.map((c) => (c[1] as { name: string }).name).sort();
        expect(importedNames).toEqual([manual1.name, manual2.name].sort());

        expect(await isLocalOnlyProject(projectId)).toBe(false);
        expect(await provider.listSnapshots(projectId)).toEqual([]);

        await cleanup(projectId);
    });

    it("preserves local snapshots and local-only state on partial upload failure and succeeds on retry", async () => {
        const projectId = pid();
        await createCachedProjectWithId(projectId, "Retry Script");
        const provider = await getStorageProvider();

        const liveHash = "d".repeat(64);
        await provider.putAsset(makeAsset(projectId, liveHash));

        const doc = new ProjectState();
        doc.metadata().set("title", "Retry Script");
        setBoardCards(doc, [liveHash]);
        await writeYjsDocumentLocally(projectId, doc);
        doc.destroy();

        await writeManualSnapshot(projectId, "Checkpoint A");
        await writeManualSnapshot(projectId, "Checkpoint B");

        // Fail on the second manual snapshot import during first attempt
        let importCalls = 0;
        mockImportManualSave.mockImplementation(async (id, meta, data: ArrayBuffer) => {
            importCalls++;
            if (importCalls === 2) throw new Error("Network drop");
            return {
                key: `${id}/manual/${meta.date}___${encodeURIComponent(meta.name)}`,
                type: "manual",
                name: meta.name,
                date: meta.date,
                size: data.byteLength,
            };
        });

        await expect(promoteLocalProjectToCloud(projectId)).rejects.toThrow("Network drop");

        // Nothing local was lost or prematurely marked synced
        expect(await isLocalOnlyProject(projectId)).toBe(true);
        const remaining = await provider.listSnapshots(projectId);
        expect(remaining.filter((s) => s.type === "manual").map((s) => s.name).sort()).toEqual([
            "Checkpoint A",
            "Checkpoint B",
        ]);
        expect(await provider.listAssetHashes(projectId)).toEqual([liveHash]);

        // Retry succeeds cleanly without network errors
        mockImportManualSave.mockImplementation(async (id, meta, data: ArrayBuffer) => ({
            key: `${id}/manual/${meta.date}___${encodeURIComponent(meta.name)}`,
            type: "manual",
            name: meta.name,
            date: meta.date,
            size: data.byteLength,
        }));

        await promoteLocalProjectToCloud(projectId);
        expect(await isLocalOnlyProject(projectId)).toBe(false);
        expect(await provider.listSnapshots(projectId)).toEqual([]);

        await cleanup(projectId);
    });
});
