import { Node } from "@tiptap/pm/model";
import { ScreenplayElement } from "../utils/enums";

/**
 * One speech of the tuned character: the cue line plus every parenthetical and
 * dialogue line that follows it, as a single block the tuner can highlight and
 * scroll to as a unit.
 */
export interface TunedDialogue {
    /** Start of the character cue (node boundary). */
    from: number;
    /** End of the last dialogue/parenthetical line of the block (node boundary). */
    to: number;
    /** Heading of the scene the block sits in; "" before the first heading. */
    scene: string;
    /** The block's lines joined, parentheticals included so it reads like the page. */
    text: string;
}

/** Cue text → character name: uppercase, extensions such as "(V.O.)" stripped. */
export const normalizeCharacterName = (text: string): string =>
    text
        .toUpperCase()
        .replace(/\s*\(.*?\)\s*$/g, "")
        .trim();

/**
 * Visit a single top-level child of `doc` at `pos` in reading order.
 * Dual dialogue is a container node whose two columns each hold their own
 * lines, so those are entered rather than skipped; `group` identifies the
 * container a line sits in (the column, or the document itself) so a block never
 * runs from one column into the next.
 */
const visitTopLevelNode = (node: Node, pos: number, cb: (line: Node, pos: number, group: number) => void) => {
    // By type, not `attrs.class`: the container carries no class attr,
    // unlike the line nodes.
    if (node.type.name !== ScreenplayElement.DualDialogue) {
        cb(node, pos, -1);
        return;
    }
    node.forEach((column, columnOffset) => {
        const columnPos = pos + 1 + columnOffset;
        column.forEach((line, lineOffset) => cb(line, columnPos + 1 + lineOffset, columnPos));
    });
};

interface LineCollector {
    step: (node: Node, pos: number, group: number) => boolean;
    finish: () => void;
}

/**
 * Stateful collector shared by synchronous, first-match, and chunked walkers.
 * `onBlock` returns `true` to request early termination.
 */
const createLineCollector = (
    target: string,
    onBlock: (block: TunedDialogue) => boolean | void,
): LineCollector => {
    let scene = "";
    let current: { block: TunedDialogue; lines: string[]; group: number } | null = null;
    let stopped = false;

    const closeBlock = () => {
        if (!current) return;
        current.block.text = current.lines.join(" ").replace(/\s+/g, " ").trim();
        const block = current.block;
        current = null;
        if (onBlock(block)) stopped = true;
    };

    return {
        step: (node, pos, group) => {
            if (stopped) return true;
            const cls: string = node.attrs?.class;
            if (cls === ScreenplayElement.Character) {
                closeBlock();
                if (stopped) return true;
                if (normalizeCharacterName(node.textContent) === target) {
                    current = { block: { from: pos, to: pos + node.nodeSize, scene, text: "" }, lines: [], group };
                }
                return false;
            }
            if (
                current &&
                current.group === group &&
                (cls === ScreenplayElement.Dialogue || cls === ScreenplayElement.Parenthetical)
            ) {
                current.block.to = pos + node.nodeSize;
                const line = node.textContent.trim();
                if (line) current.lines.push(line);
                return false;
            }
            closeBlock();
            if (stopped) return true;
            if (cls === ScreenplayElement.Scene) scene = node.textContent.trim();
            return false;
        },
        finish: () => {
            if (!stopped) closeBlock();
        },
    };
};

/** Every speech of `characterName` in the document, in reading order. */
export const collectCharacterDialogues = (doc: Node, characterName: string): TunedDialogue[] => {
    const target = normalizeCharacterName(characterName);
    if (!target) return [];

    const dialogues: TunedDialogue[] = [];
    const collector = createLineCollector(target, (block) => {
        dialogues.push(block);
    });

    let pos = 0;
    for (let i = 0; i < doc.childCount; i++) {
        const node = doc.child(i);
        visitTopLevelNode(node, pos, collector.step);
        pos += node.nodeSize;
    }
    collector.finish();

    return dialogues;
};

/** First speech of `characterName` in the document, stopping as soon as it closes. */
export const findFirstCharacterDialogue = (doc: Node, characterName: string): TunedDialogue | null => {
    const target = normalizeCharacterName(characterName);
    if (!target) return null;

    let first: TunedDialogue | null = null;
    const collector = createLineCollector(target, (block) => {
        first = block;
        return true;
    });

    let pos = 0;
    for (let i = 0; i < doc.childCount; i++) {
        const node = doc.child(i);
        let done = false;
        visitTopLevelNode(node, pos, (line, linePos, group) => {
            if (collector.step(line, linePos, group)) done = true;
        });
        if (done) return first;
        pos += node.nodeSize;
    }
    collector.finish();

    return first;
};

export interface CollectDialoguesChunkedOptions {
    /** Called as slices complete; `done` is true on the final callback. */
    onChunk: (dialogues: TunedDialogue[], done: boolean) => void;
    /** Main-thread budget per slice in milliseconds before yielding. */
    budgetMs?: number;
    /** Nodes processed between clock checks. */
    checkEvery?: number;
}

/**
 * Time-sliced variant of `collectCharacterDialogues` for large scripts: walks
 * the immutable ProseMirror `doc` in short slices so the UI stays responsive,
 * calling `onChunk` progressively and returning a cancel handle.
 */
export const collectCharacterDialoguesChunked = (
    doc: Node,
    characterName: string,
    { onChunk, budgetMs = 6, checkEvery = 200 }: CollectDialoguesChunkedOptions,
): (() => void) => {
    const target = normalizeCharacterName(characterName);
    if (!target || doc.childCount === 0) {
        onChunk([], true);
        return () => {};
    }

    const dialogues: TunedDialogue[] = [];
    const collector = createLineCollector(target, (block) => {
        dialogues.push(block);
    });

    let i = 0;
    let pos = 0;
    let lastEmittedCount = -1;
    let cancelled = false;
    let rafId: number | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = (fn: () => void) => {
        if (typeof requestAnimationFrame === "function") {
            rafId = requestAnimationFrame(fn);
        } else {
            timeoutId = setTimeout(fn, 0);
        }
    };

    const runSlice = () => {
        rafId = null;
        timeoutId = null;
        if (cancelled) return;

        const sliceStart = performance.now();
        let nodesInSlice = 0;

        while (i < doc.childCount) {
            const node = doc.child(i);
            visitTopLevelNode(node, pos, collector.step);
            pos += node.nodeSize;
            i++;
            nodesInSlice++;

            if (i < doc.childCount && nodesInSlice >= checkEvery) {
                nodesInSlice = 0;
                if (performance.now() - sliceStart >= budgetMs) {
                    if (dialogues.length !== lastEmittedCount) {
                        lastEmittedCount = dialogues.length;
                        onChunk(dialogues.slice(), false);
                    }
                    if (!cancelled) scheduleNext(runSlice);
                    return;
                }
            }
        }

        collector.finish();
        if (!cancelled) onChunk(dialogues, true);
    };

    runSlice();

    return () => {
        cancelled = true;
        if (rafId !== null && typeof cancelAnimationFrame === "function") {
            cancelAnimationFrame(rafId);
        }
        if (timeoutId !== null) {
            clearTimeout(timeoutId);
        }
    };
};
