/**
 * Shared helper that wires up all benchmark cases for a plugin bench file.
 *
 * Editors are created at module-evaluation time (when pluginBenchSuite is
 * called), OUTSIDE describe/bench blocks. This is necessary because
 * beforeAll/afterAll hooks do not execute for bench() in @vitest/browser,
 * and Vitest 4 does not forward per-task beforeEach/afterEach hooks to tinybench.
 *
 * Each iteration resets its own edit back to the exact original document size
 * so document growth cannot skew timings across iterations or faster CPUs.
 *
 * All 10 bench cases live in ONE describe so the reporter renders a single
 * timing table (a group needs 2+ tasks to show the table).
 */
import { describe, bench } from "vitest";
import type { JSONContent } from "@tiptap/core";
import { createTestEditor } from "./editor-factory";
import { largeDoc, emptyDoc } from "../fixtures/screenplay-fixture";

type MakeEditorFn = (content: JSONContent[]) => ReturnType<typeof createTestEditor>;

interface EditorEntry {
    editor: ReturnType<typeof createTestEditor>["editor"];
    pos: number;
    origSize: number;
}

const POSITIONS = [
    ["beginning", 0],
    ["middle", 1],
    ["end", 2],
] as const;

const BENCH_LINE_PX = 16;

/**
 * Inject deterministic block geometry matching repro/enter-dom-churn.test.ts
 * so pagination measures realistic line/page breaks instead of unstyled divs.
 */
function injectBenchStyle() {
    const id = "bench-pagination-style";
    if (document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    style.textContent = `
        .ProseMirror > p {
            display: block;
            width: 600px;
            line-height: ${BENCH_LINE_PX}px !important;
            margin-top: ${BENCH_LINE_PX}px;
            margin-bottom: 0;
            min-height: ${BENCH_LINE_PX}px;
            font-size: 12px;
            box-sizing: border-box;
            white-space: pre-wrap;
            padding: 0;
        }
        .ProseMirror > .pagination-doc-start,
        .ProseMirror > .pagination-break-start {
            margin-top: 0 !important;
        }
    `;
    document.head.appendChild(style);
}

/**
 * Activate pagination synchronously before benchmarking begins so its async
 * fonts.load / 3s fallback timer cannot toggle pagination on mid-run.
 */
function initPaginationSynchronously(editor: EditorEntry["editor"]) {
    const storage = (editor.storage as unknown as Record<
        string,
        { fontsReady?: boolean; initTimer?: ReturnType<typeof setTimeout> | null } | undefined
    >).Pagination;
    if (!storage) return;

    if (storage.initTimer != null) {
        clearTimeout(storage.initTimer);
        storage.initTimer = null;
    }
    storage.fontsReady = true;
    editor.view.dispatch(
        editor.state.tr
            .setMeta("forcePaginationUpdate", true)
            .setMeta("addToHistory", false),
    );
}

/** Wire up all 10 bench cases (1 empty + 3 positions × 3 tx types) for a plugin. */
export function pluginBenchSuite(suiteName: string, makeEditorFn: MakeEditorFn) {
    injectBenchStyle();

    // ── Create all editors NOW (module-evaluation time) ─────────────────────
    // This runs before any bench() executes, keeping editor creation out of
    // the timed function without relying on beforeAll (broken in browser bench).
    const mkEntry = (content: JSONContent[], posIdx: 0 | 1 | 2): EditorEntry => {
        const r = makeEditorFn(content);
        initPaginationSynchronously(r.editor);
        const pos = r.threePositions("action")[posIdx];
        return { editor: r.editor, pos, origSize: r.editor.state.doc.content.size };
    };

    const emptyEntry = mkEntry(emptyDoc(), 0);
    const large: Record<string, EditorEntry> = {};
    for (const [posLabel, posIdx] of POSITIONS) {
        large[`${posLabel}-kp`] = mkEntry(largeDoc(), posIdx);
        large[`${posLabel}-hold`] = mkEntry(largeDoc(), posIdx);
        large[`${posLabel}-enter`] = mkEntry(largeDoc(), posIdx);
    }

    // ── Register bench cases ────────────────────────────────────────────────
    describe(suiteName, () => {
        bench("empty doc — single keypress + delete", () => {
            const { editor, pos } = emptyEntry;
            editor.view.dispatch(editor.state.tr.insertText("x", pos));
            editor.view.dispatch(editor.state.tr.delete(pos, pos + 1));
        });

        for (const [posLabel] of POSITIONS) {
            bench(`${posLabel} — single keypress + delete — large doc`, () => {
                const { editor, pos } = large[`${posLabel}-kp`];
                editor.view.dispatch(editor.state.tr.insertText("x", pos));
                editor.view.dispatch(editor.state.tr.delete(pos, pos + 1));
            });

            bench(`${posLabel} — hold key 50x + reset — large doc`, () => {
                const { editor, pos } = large[`${posLabel}-hold`];
                for (let i = 0; i < 50; i++) {
                    editor.view.dispatch(editor.state.tr.insertText("x", pos + i));
                }
                editor.view.dispatch(editor.state.tr.delete(pos, pos + 50));
            });

            bench(`${posLabel} — enter key 10x + reset — large doc`, () => {
                const { editor, pos, origSize } = large[`${posLabel}-enter`];
                // Use ProseMirror splitBlock (real Enter block split + node-id-dedup),
                // not insertText("\n"), which only inserts a literal newline character.
                editor.commands.setTextSelection(pos);
                for (let i = 0; i < 10; i++) {
                    editor.commands.splitBlock();
                }
                const delta = editor.state.doc.content.size - origSize;
                if (delta > 0) {
                    editor.view.dispatch(editor.state.tr.delete(pos, pos + delta));
                }
            });
        }
    });
}
