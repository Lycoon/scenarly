import { afterEach, describe, expect, it } from "vitest";
import type { JSONContent } from "@tiptap/core";

import { BASE_EXTENSIONS, SCREENPLAY_FORMATS } from "@src/lib/screenplay/editor";
import {
    collectCharacterDialogues,
    collectCharacterDialoguesChunked,
    findFirstCharacterDialogue,
    TunedDialogue,
} from "@src/lib/screenplay/dialogue-tuner";
import {
    clearDialogueTunerHighlight,
    createDialogueTunerExtension,
    setDialogueTunerHighlight,
} from "@src/lib/screenplay/extensions/dialogue-tuner-extension";
import {
    getPageForPos,
    getPageLabelForPos,
    paginationKey,
    ScenarlyPagination,
} from "@src/lib/screenplay/extensions/pagination-extension";
import { createTestEditor } from "../helpers/editor-factory";

/**
 * The dialogue tuner lists one character's speeches as [from, to] blocks it
 * then highlights and scrolls to, so the positions have to be node boundaries
 * in the live document — including inside dual dialogue, whose lines sit two
 * levels down in a column rather than at the top level.
 */

const line = (cls: string, text: string): JSONContent => ({
    type: cls,
    attrs: { class: cls },
    content: text ? [{ type: "text", text }] : undefined,
});

const doc: JSONContent[] = [
    line("scene", "INT. KITCHEN - DAY"),
    line("action", "The kettle boils."),
    line("character", "ANNA"),
    line("parenthetical", "(quietly)"),
    line("dialogue", "Is it ready?"),
    line("dialogue", "I can wait."),
    line("character", "BEN"),
    line("dialogue", "Almost."),
    line("scene", "EXT. GARDEN - NIGHT"),
    line("character", "ANNA (V.O.)"),
    line("dialogue", "It never was."),
    {
        type: "dual_dialogue",
        attrs: { class: "dual_dialogue" },
        content: [
            {
                type: "dual_dialogue_column",
                content: [line("character", "BEN"), line("dialogue", "Left side.")],
            },
            {
                type: "dual_dialogue_column",
                content: [line("character", "ANNA"), line("dialogue", "Right side.")],
            },
        ],
    },
    line("action", "Silence."),
];

const teardown: Array<() => void> = [];
afterEach(() => {
    while (teardown.length) teardown.pop()!();
});

const mount = () => {
    const made = createTestEditor(BASE_EXTENSIONS, doc);
    teardown.push(made.cleanup);
    return made.editor;
};

describe("collectCharacterDialogues", () => {
    it("groups each cue with its following lines, tracking the scene", () => {
        const editor = mount();
        const speeches = collectCharacterDialogues(editor.state.doc, "anna");

        expect(speeches.map((s) => s.text)).toEqual([
            "(quietly) Is it ready? I can wait.",
            "It never was.",
            "Right side.",
        ]);
        expect(speeches.map((s) => s.scene)).toEqual([
            "INT. KITCHEN - DAY",
            "EXT. GARDEN - NIGHT",
            "EXT. GARDEN - NIGHT",
        ]);
    });

    it("returns node-boundary ranges that resolve to the cue and last line", () => {
        const editor = mount();
        const { doc: pmDoc } = editor.state;
        const speeches = collectCharacterDialogues(pmDoc, "ANNA");

        for (const s of speeches) {
            // `from` is the character cue's own position...
            expect(pmDoc.nodeAt(s.from)?.attrs.class).toBe("character");
            // ...and `to` is the boundary just after the block's last line.
            expect(pmDoc.resolve(s.to).nodeBefore?.attrs.class).toBe("dialogue");
            expect(pmDoc.textBetween(s.from, s.to, " ")).toContain(s.text.split(" ").pop());
        }

        // The dual-dialogue speech sits inside the second column, not at the top level.
        const dual = speeches[2];
        expect(pmDoc.resolve(dual.from).depth).toBe(2);
        expect(pmDoc.textBetween(dual.from, dual.to, " ")).toBe("ANNA Right side.");
    });

    it("ignores other characters and unknown names", () => {
        const editor = mount();
        expect(collectCharacterDialogues(editor.state.doc, "BEN").map((s) => s.text)).toEqual([
            "Almost.",
            "Left side.",
        ]);
        expect(collectCharacterDialogues(editor.state.doc, "NOBODY")).toEqual([]);
        expect(collectCharacterDialogues(editor.state.doc, "")).toEqual([]);
    });
});

describe("findFirstCharacterDialogue", () => {
    it("returns the first speech without scanning further and handles missing names", () => {
        const editor = mount();
        const firstAnna = findFirstCharacterDialogue(editor.state.doc, "anna");
        expect(firstAnna).toEqual(collectCharacterDialogues(editor.state.doc, "anna")[0]);

        const firstBen = findFirstCharacterDialogue(editor.state.doc, "ben");
        expect(firstBen).toEqual(collectCharacterDialogues(editor.state.doc, "ben")[0]);

        expect(findFirstCharacterDialogue(editor.state.doc, "NOBODY")).toBeNull();
        expect(findFirstCharacterDialogue(editor.state.doc, "")).toBeNull();
    });
});

describe("collectCharacterDialoguesChunked", () => {
    it("yields progressive slices and matches collectCharacterDialogues exactly", async () => {
        const editor = mount();
        const expected = collectCharacterDialogues(editor.state.doc, "ANNA");
        const chunks: Array<{ count: number; done: boolean }> = [];

        const final = await new Promise<TunedDialogue[]>((resolve) => {
            collectCharacterDialoguesChunked(editor.state.doc, "ANNA", {
                budgetMs: 0,
                checkEvery: 1,
                onChunk: (dialogues, done) => {
                    chunks.push({ count: dialogues.length, done });
                    if (done) resolve(dialogues);
                },
            });
        });

        expect(final).toEqual(expected);
        expect(chunks.some((c) => !c.done)).toBe(true);
        expect(chunks[chunks.length - 1]).toEqual({ count: expected.length, done: true });
    });

    it("stops invoking onChunk after cancellation", async () => {
        const editor = mount();
        let calls = 0;
        let doneCalls = 0;

        const cancel = collectCharacterDialoguesChunked(editor.state.doc, "ANNA", {
            budgetMs: 0,
            checkEvery: 1,
            onChunk: (_dialogues, done) => {
                calls++;
                if (done) doneCalls++;
            },
        });
        cancel();

        await new Promise((r) => setTimeout(r, 60));
        expect(doneCalls).toBe(0);
        expect(calls).toBeLessThanOrEqual(1);
    });
});

describe("dialogue tuner highlight & binary-search page lookup", () => {
    it("highlights, clears idempotently, and resolves page labels across breaks", async () => {
        const longDoc: JSONContent[] = [line("scene", "INT. STAGE - DAY")];
        for (let i = 0; i < 300; i++) {
            longDoc.push(line("character", i % 10 === 0 ? "ANNA" : "BEN"));
            longDoc.push(line("dialogue", `Dialogue line ${i} with enough text to span pages.`));
        }

        const made = createTestEditor(
            [
                ...BASE_EXTENSIONS,
                ScenarlyPagination.configure({
                    pageGap: 20,
                    ...SCREENPLAY_FORMATS.LETTER,
                }),
                createDialogueTunerExtension(),
            ],
            longDoc,
        );
        teardown.push(made.cleanup);
        const { editor } = made;

        await new Promise((r) => setTimeout(r, 80));
        (editor.storage as unknown as Record<string, { fontsReady: boolean }>).Pagination.fontsReady = true;
        editor.view.dispatch(editor.state.tr.setMeta("forcePaginationUpdate", true));

        const state = paginationKey.getState(editor.state) as {
            breaks: { pos: number; pagenum: number; label?: string }[];
        };
        expect(state.breaks.length).toBeGreaterThan(5);

        // Verify binary-search page lookup before, on, between, and past breaks
        const b0 = state.breaks[0];
        const bMid = state.breaks[Math.floor(state.breaks.length / 2)];
        const bLast = state.breaks[state.breaks.length - 1];
        expect(getPageForPos(editor, 0)).toBe(1);
        expect(getPageLabelForPos(editor, 0)).toBe("1");
        expect(getPageForPos(editor, b0.pos)).toBe(b0.pagenum);
        expect(getPageLabelForPos(editor, b0.pos)).toBe(b0.label ?? String(b0.pagenum));
        expect(getPageForPos(editor, bMid.pos + 2)).toBe(bMid.pagenum);
        expect(getPageForPos(editor, bLast.pos + 2)).toBe(bLast.pagenum);

        // Verify highlight toggle + idempotency
        const speeches = collectCharacterDialogues(editor.state.doc, "ANNA");
        expect(speeches.length).toBe(30);

        setDialogueTunerHighlight(editor, speeches[0].from, speeches[0].to);
        expect(editor.view.dom.classList.contains("dialogue-tuner-active")).toBe(true);
        expect(editor.view.dom.querySelectorAll(".dialogue-tuner-current").length).toBeGreaterThanOrEqual(2);

        let txCount = 0;
        const onTx = () => {
            txCount++;
        };
        editor.on("transaction", onTx);
        setDialogueTunerHighlight(editor, speeches[0].from, speeches[0].to);
        expect(txCount).toBe(0);

        clearDialogueTunerHighlight(editor);
        expect(txCount).toBe(1);
        expect(editor.view.dom.classList.contains("dialogue-tuner-active")).toBe(false);
        expect(editor.view.dom.querySelectorAll(".dialogue-tuner-current").length).toBe(0);

        clearDialogueTunerHighlight(editor);
        expect(txCount).toBe(1);
        editor.off("transaction", onTx);
    });
});
