import { describe, expect, it } from "vitest";

import {
    ProjectState,
    applyProjectData,
    projectDataOf,
    screenplayOf,
    titlepageOf,
} from "@src/lib/project/project-state";
import { createProjectRepository } from "@src/lib/project/project-repository";

describe("empty project fragments", () => {
    it("returns empty arrays instead of null from screenplayOf and titlepageOf", () => {
        const ydoc = new ProjectState();

        expect(screenplayOf(ydoc)).toEqual([]);
        expect(titlepageOf(ydoc)).toEqual([]);

        ydoc.destroy();
    });

    it("returns empty arrays for empty editor docs in projectDataOf and applies cleanly", () => {
        const ydoc = new ProjectState();
        const repo = createProjectRepository(ydoc)!;
        const editorDocId = repo.createEditorDocument("Empty Doc");

        const data = projectDataOf(ydoc);
        expect(data.screenplay).toEqual([]);
        expect(data.titlepage).toEqual([]);
        expect(data.documentContent?.[editorDocId]).toEqual([]);

        const rebuilt = new ProjectState();
        expect(() => applyProjectData(rebuilt, data)).not.toThrow();

        ydoc.destroy();
        rebuilt.destroy();
    });
});
