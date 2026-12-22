import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import Collaboration from "@tiptap/extension-collaboration";
import * as Y from "yjs";

import { BASE_EXTENSIONS, ScreenplaySchema } from "@src/lib/screenplay/editor";
import {
    clampNodeMargin,
    findNodePosById,
    isMarginEditableType,
    normalizeMarginValue,
    resolveEffectiveMargins,
    setNodeMargins,
    snapMargin,
} from "@src/lib/screenplay/extensions/node-margin-extension";
import { createNodeIdDedupExtension } from "@src/lib/screenplay/extensions/node-id-dedup-extension";
import { ScenarlyPagination, paginationKey } from "@src/lib/screenplay/extensions/pagination-extension";
import { createRevisionsExtension, revisionsPluginKey } from "@src/lib/screenplay/extensions/revisions-extension";
import { DEFAULT_ELEMENT_MARGINS, DEFAULT_PAGE_MARGINS } from "@src/lib/project/project-doc";
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from "y-prosemirror";
import scenarlyCss from "../../../styles/scenarly.css?raw";

const STYLE_ID = "node-margin-test-style";

function ensureScenarlyStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    // Strip @import "./fonts.css" so tests don't depend on relative font URL resolution.
    style.textContent = scenarlyCss.replace(/@import[^;]+;/g, "");
    document.head.appendChild(style);
}

function applyDefaultMarginVars(el: HTMLElement) {
    for (const [key, m] of Object.entries(DEFAULT_ELEMENT_MARGINS)) {
        el.style.setProperty(`--${key}-l-margin`, `${DEFAULT_PAGE_MARGINS.left + m.left}in`);
        el.style.setProperty(`--${key}-r-margin`, `${DEFAULT_PAGE_MARGINS.right + m.right}in`);
    }
    el.style.setProperty("--page-width", "818px");
    el.style.setProperty("--page-height", "1060px");
    el.style.setProperty("--page-margin-left", "144px");
    el.style.setProperty("--page-margin-right", "96px");
    el.style.setProperty("--page-margin-top", "96px");
    el.style.setProperty("--page-margin-bottom", "96px");
}

function nodeStart(editor: Editor, index: number): number {
    let pos = -1;
    let i = 0;
    editor.state.doc.forEach((_node, p) => {
        if (i === index) pos = p;
        i++;
    });
    return pos;
}

describe("node-margin math helpers", () => {
    it("normalizes valid and invalid margin values (preserving 0)", () => {
        expect(normalizeMarginValue(0)).toBe(0);
        expect(normalizeMarginValue("0")).toBe(0);
        expect(normalizeMarginValue(1.354)).toBe(1.35);
        expect(normalizeMarginValue("2.1")).toBe(2.1);
        expect(normalizeMarginValue(-0.5)).toBeNull();
        expect(normalizeMarginValue(NaN)).toBeNull();
        expect(normalizeMarginValue(Infinity)).toBeNull();
        expect(normalizeMarginValue(null)).toBeNull();
        expect(normalizeMarginValue(undefined)).toBeNull();
    });

    it("snaps strictly to discrete 0.1in steps (no continuous movement)", () => {
        expect(snapMargin(1.34)).toBe(1.3);
        expect(snapMargin(1.36)).toBe(1.4);
        expect(snapMargin(2.8)).toBe(2.8);
    });

    it("clamps against page edge and opposite margin leaving at least 1in content width", () => {
        expect(clampNodeMargin(-1, 1, 8.5)).toBe(0);
        expect(clampNodeMargin(8, 1, 8.52)).toBe(6.5);
        expect(clampNodeMargin(7, 2.5, 8.5)).toBe(5);
    });

    it("resolves effective margins with per-node overrides beating project defaults", () => {
        const res = resolveEffectiveMargins(
            "dialogue",
            1.2,
            null,
            { top: 1, bottom: 1, left: 1.5, right: 1 },
            { dialogue: { left: 1.3, right: 1.0 } },
        );
        expect(res).toEqual({
            defaultLeft: 2.8,
            defaultRight: 2.0,
            left: 1.2,
            right: 2.0,
            hasCustomLeft: true,
            hasCustomRight: false,
        });
    });

    it("only allows standard screenplay paragraph types", () => {
        expect(isMarginEditableType("action")).toBe(true);
        expect(isMarginEditableType("dialogue")).toBe(true);
        expect(isMarginEditableType("parenthetical")).toBe(true);
        expect(isMarginEditableType("note")).toBe(false);
        expect(isMarginEditableType("dual_dialogue")).toBe(false);
    });
});

describe("NodeMarginAttribute & CSS overrides", () => {
    it("overrides computed paddingLeft/paddingRight for every editable element type including parenthetical ::before", () => {
        ensureScenarlyStyles();
        const container = document.createElement("div");
        document.body.appendChild(container);

        const types = ["action", "scene", "character", "dialogue", "parenthetical", "transition", "section"] as const;
        const editor = new Editor({
            element: container,
            injectCSS: false,
            autofocus: false,
            extensions: [...BASE_EXTENSIONS],
            content: {
                type: "doc",
                content: types.map((type, i) => ({
                    type,
                    attrs: { "data-id": `el-${i}`, class: type },
                    content: [{ type: "text", text: `Sample ${type}` }],
                })),
            },
        });

        try {
            applyDefaultMarginVars(editor.view.dom as HTMLElement);

            // Override every element type to left=1.25in (120px) and right=0.5in (48px),
            // including 0in on the first action line to verify falsy 0 handling.
            for (let i = 0; i < types.length; i++) {
                const pos = nodeStart(editor, i);
                const left = i === 0 ? 0 : 1.25;
                const ok = setNodeMargins(editor, pos, `el-${i}`, { marginLeft: left, marginRight: 0.5 });
                expect(ok).toBe(true);
            }

            const paragraphs = editor.view.dom.querySelectorAll(":scope > p");
            expect(paragraphs.length).toBe(types.length);

            for (let i = 0; i < types.length; i++) {
                const p = paragraphs[i] as HTMLElement;
                const cs = getComputedStyle(p);
                const expectedLeftPx = i === 0 ? 0 : 120;
                expect(Math.round(parseFloat(cs.paddingLeft))).toBe(expectedLeftPx);
                expect(Math.round(parseFloat(cs.paddingRight))).toBe(48);

                if (types[i] === "parenthetical") {
                    const before = getComputedStyle(p, "::before");
                    expect(Math.round(parseFloat(before.left))).toBe(120);
                }
            }

            // Reset dialogue back to null -> restores project default (2.8in = 268.8px left, 2in = 192px right).
            const dialoguePos = nodeStart(editor, 3);
            expect(setNodeMargins(editor, dialoguePos, "el-3", { marginLeft: null, marginRight: null })).toBe(true);
            const dialogueEl = editor.view.dom.querySelectorAll(":scope > p")[3] as HTMLElement;
            expect(dialogueEl.isConnected).toBe(true);
            expect(Math.round(parseFloat(getComputedStyle(dialogueEl).paddingLeft))).toBe(Math.round(2.8 * 96));
            expect(Math.round(parseFloat(getComputedStyle(dialogueEl).paddingRight))).toBe(192);
            expect(dialogueEl.hasAttribute("data-margin-left")).toBe(false);
            expect(dialogueEl.hasAttribute("data-margin-right")).toBe(false);

            // Re-setting the exact same values is a no-op (no spurious transaction).
            expect(setNodeMargins(editor, dialoguePos, "el-3", { marginLeft: null, marginRight: null })).toBe(false);
        } finally {
            editor.destroy();
            container.remove();
        }
    });

    it("resolves target node by data-id even when hintPos is stale after collaborator insertion", () => {
        const container = document.createElement("div");
        document.body.appendChild(container);
        const editor = new Editor({
            element: container,
            injectCSS: false,
            autofocus: false,
            extensions: [...BASE_EXTENSIONS],
            content: {
                type: "doc",
                content: [
                    { type: "action", attrs: { "data-id": "a1", class: "action" }, content: [{ type: "text", text: "One" }] },
                    { type: "action", attrs: { "data-id": "a2", class: "action" }, content: [{ type: "text", text: "Two" }] },
                ],
            },
        });

        try {
            const staleHint = nodeStart(editor, 1);
            // Insert a new node at the start, shifting a2 down.
            editor.commands.insertContentAt(0, {
                type: "action",
                attrs: { "data-id": "a0", class: "action" },
                content: [{ type: "text", text: "Zero" }],
            });

            expect(findNodePosById(editor.state.doc, "a2", staleHint)).toBe(nodeStart(editor, 2));
            expect(setNodeMargins(editor, staleHint, "a2", { marginLeft: 1.1 })).toBe(true);

            expect(editor.state.doc.nodeAt(nodeStart(editor, 0))?.attrs.marginLeft).toBeNull();
            expect(editor.state.doc.nodeAt(nodeStart(editor, 1))?.attrs.marginLeft).toBeNull();
            expect(editor.state.doc.nodeAt(nodeStart(editor, 2))?.attrs.marginLeft).toBe(1.1);

            // Deleted node id aborts safely without touching anything else.
            expect(setNodeMargins(editor, staleHint, "missing-id", { marginLeft: 2.0 })).toBe(false);
        } finally {
            editor.destroy();
            container.remove();
        }
    });

    it("syncs marginLeft and marginRight across Yjs collaborators with per-side CRDT merge", () => {
        const docA = new Y.Doc();
        const docB = new Y.Doc();
        const fragA = docA.getXmlFragment("screenplay");
        const fragB = docB.getXmlFragment("screenplay");

        prosemirrorJSONToYXmlFragment(
            ScreenplaySchema,
            {
                type: "doc",
                content: [
                    {
                        type: "dialogue",
                        attrs: { "data-id": "d1", class: "dialogue" },
                        content: [{ type: "text", text: "We should both keep our margin tweak." }],
                    },
                ],
            },
            fragA,
        );
        Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

        const elA = document.createElement("div");
        const elB = document.createElement("div");
        document.body.appendChild(elA);
        document.body.appendChild(elB);

        const editorA = new Editor({
            element: elA,
            injectCSS: false,
            autofocus: false,
            extensions: [...BASE_EXTENSIONS, Collaboration.configure({ document: docA, fragment: fragA })],
        });
        const editorB = new Editor({
            element: elB,
            injectCSS: false,
            autofocus: false,
            extensions: [...BASE_EXTENSIONS, Collaboration.configure({ document: docB, fragment: fragB })],
        });

        try {
            // Concurrent offline edits: A changes left margin, B changes right margin on the same node.
            expect(setNodeMargins(editorA, 0, "d1", { marginLeft: 2.25 })).toBe(true);
            expect(setNodeMargins(editorB, 0, "d1", { marginRight: 1.4 })).toBe(true);

            const updateA = Y.encodeStateAsUpdate(docA);
            const updateB = Y.encodeStateAsUpdate(docB);
            Y.applyUpdate(docB, updateA);
            Y.applyUpdate(docA, updateB);

            const nodeA = editorA.state.doc.firstChild!;
            const nodeB = editorB.state.doc.firstChild!;
            expect(nodeA.attrs["data-id"]).toBe("d1");
            expect(nodeA.attrs.marginLeft).toBe(2.25);
            expect(nodeA.attrs.marginRight).toBe(1.4);
            expect(nodeB.attrs.marginLeft).toBe(2.25);
            expect(nodeB.attrs.marginRight).toBe(1.4);

            // Round-trip through readable JSON via ScreenplaySchema.
            const serialized = yXmlFragmentToProseMirrorRootNode(fragA, ScreenplaySchema).content.toJSON();
            const docC = new Y.Doc();
            prosemirrorJSONToYXmlFragment(ScreenplaySchema, { type: "doc", content: serialized }, docC.getXmlFragment("screenplay"));
            const restored = yXmlFragmentToProseMirrorRootNode(docC.getXmlFragment("screenplay"), ScreenplaySchema).firstChild!;
            expect(restored.attrs["data-id"]).toBe("d1");
            expect(restored.attrs.marginLeft).toBe(2.25);
            expect(restored.attrs.marginRight).toBe(1.4);
        } finally {
            editorA.destroy();
            editorB.destroy();
            elA.remove();
            elB.remove();
        }
    });

    it("does not trigger revision stamping or duplicate-id rewrites", () => {
        const container = document.createElement("div");
        document.body.appendChild(container);
        const editor = new Editor({
            element: container,
            injectCSS: false,
            autofocus: false,
            extensions: [
                ...BASE_EXTENSIONS,
                createNodeIdDedupExtension({ duplicatePersistentScene: () => {} }),
                createRevisionsExtension({
                    getRevisionsEnabled: () => true,
                    getCurrentRevision: () => 2,
                    getDisplayMode: () => "all",
                    getBaseline: () => null,
                }),
            ],
            content: {
                type: "doc",
                content: [
                    { type: "action", attrs: { "data-id": "r1", class: "action" }, content: [{ type: "text", text: "Keep clean." }] },
                ],
            },
        });

        try {
            setNodeMargins(editor, 0, "r1", { marginLeft: 1.0, marginRight: 0.5 });
            const pending = revisionsPluginKey.getState(editor.state) as { dirty?: boolean } | undefined;
            expect(pending?.dirty).toBeFalsy();
            expect(editor.state.doc.firstChild?.attrs["data-id"]).toBe("r1");
        } finally {
            editor.destroy();
            container.remove();
        }
    });

    it("recomputes pagination when widening a node's margins pulls wrapped text onto fewer lines", async () => {
        ensureScenarlyStyles();
        const container = document.createElement("div");
        document.body.appendChild(container);

        // With wide default margins (left=2.8in, right=2.0in => 3.7in text width on 8.5in page),
        // this dialogue wraps onto multiple lines and pushes the last line onto page 2.
        const longDialogue =
            "I think we can fit this whole sentence right onto one page if we nudge the margins open just a tiny bit more than usual.";

        const editor = new Editor({
            element: container,
            injectCSS: false,
            autofocus: false,
            content: {
                type: "doc",
                content: [
                    {
                        type: "dialogue",
                        attrs: { "data-id": "wrap-1", class: "dialogue" },
                        content: [{ type: "text", text: longDialogue }],
                    },
                    {
                        type: "action",
                        attrs: { "data-id": "tail", class: "action" },
                        content: [{ type: "text", text: "Tail" }],
                    },
                ],
            },
            extensions: [
                ...BASE_EXTENSIONS,
                ScenarlyPagination.configure({
                    pageHeight: 90,
                    pageWidth: 818,
                    marginTop: 0,
                    marginBottom: 0,
                    marginLeft: 144,
                    marginRight: 96,
                    pageGap: 10,
                }),
            ],
        });

        try {
            applyDefaultMarginVars(editor.view.dom as HTMLElement);
            await new Promise((r) => setTimeout(r, 80));
            const storage = (editor.storage as unknown as Record<string, { fontsReady: boolean }>).Pagination;
            storage.fontsReady = true;
            editor.commands.refreshPagination();

            const breaksBefore = (paginationKey.getState(editor.state) as { breaks: unknown[] }).breaks;
            expect(breaksBefore.length).toBeGreaterThan(0);

            // Widen the dialogue box dramatically so it wraps to fewer lines and fits on page 1.
            setNodeMargins(editor, 0, "wrap-1", { marginLeft: 0.5, marginRight: 0.5 });

            const breaksAfter = (paginationKey.getState(editor.state) as { breaks: unknown[] }).breaks;
            expect(breaksAfter.length).toBe(0);
        } finally {
            editor.destroy();
            container.remove();
        }
    });
});
