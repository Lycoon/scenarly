import { Editor, Extension } from "@tiptap/core";
import { Node as PMNode } from "@tiptap/pm/model";
import { ScreenplayElement } from "@src/lib/utils/enums";
import { DEFAULT_ELEMENT_MARGINS, type ElementMargin, type PageMargin } from "@src/lib/project/project-doc";
import { generateNodeId } from "@src/lib/screenplay/nodes";

/** Transaction metadata tag for per-node margin updates (lets unrelated
 *  plugins such as node-id dedup and revision stamping skip them cleanly). */
export const NODE_MARGIN_META = "nodeMarginUpdate";

/** Screenplay block types that support individual left/right margin overrides. */
export const MARGIN_NODE_TYPES = [
    ScreenplayElement.Action,
    ScreenplayElement.Scene,
    ScreenplayElement.Character,
    ScreenplayElement.Dialogue,
    ScreenplayElement.Parenthetical,
    ScreenplayElement.Transition,
    ScreenplayElement.Section,
] as const;

const MARGIN_NODE_TYPE_SET = new Set<string>(MARGIN_NODE_TYPES);

/** Canonical screen-pixel-to-inch factor used across editor layout & pagination. */
export const PX_PER_INCH = 96;

/** Fixed drag/keyboard snap step (inches): 0.1in equals 1 Courier Prime 12pt
 *  character width (10 cpi) and aligns cleanly with every default element margin
 *  (1.0, 1.5, 2.0, 2.8, 3.0, 3.5, 4.0in). */
export const MARGIN_STEP_IN = 0.1;

/** Minimum allowed distance from either physical page edge (inches). */
export const MIN_NODE_MARGIN_IN = 0;

/** Minimum remaining content width between left and right margin handles (inches). */
export const MIN_CONTENT_WIDTH_IN = 1.0;

/** Tolerance when snapping a dragged margin back to the inherited project default. */
export const DEFAULT_SNAP_EPSILON_IN = 0.005;

export type MarginSide = "left" | "right";

export interface NodeMarginPatch {
    marginLeft?: number | null;
    marginRight?: number | null;
}

export interface ResolvedNodeMargins {
    defaultLeft: number;
    defaultRight: number;
    left: number;
    right: number;
    hasCustomLeft: boolean;
    hasCustomRight: boolean;
}

export function isMarginEditableType(typeName: string): boolean {
    return MARGIN_NODE_TYPE_SET.has(typeName);
}

/** Round inches to 2 decimal places, stripping IEEE-754 drift (e.g. 1.3500000001 -> 1.35). */
export function roundMargin(value: number): number {
    return Math.round(value * 100) / 100;
}

/** Normalize an untrusted margin value to a non-negative finite number (inches) or null. */
export function normalizeMarginValue(value: unknown): number | null {
    if (value === null || value === undefined) return null;
    const num = typeof value === "number" ? value : typeof value === "string" ? parseFloat(value) : NaN;
    if (!Number.isFinite(num) || num < 0) return null;
    return roundMargin(num);
}

/** Snap a raw inch measurement strictly to the discrete ruler step (`MARGIN_STEP_IN`). */
export function snapMargin(inches: number): number {
    return roundMargin(Math.round(inches / MARGIN_STEP_IN) * MARGIN_STEP_IN);
}

/** Snap and clamp a candidate margin against page edges and the opposite margin handle. */
export function clampNodeMargin(
    rawInches: number,
    otherInches: number,
    pageWidthIn: number,
): number {
    const rawMax = pageWidthIn - otherInches - MIN_CONTENT_WIDTH_IN;
    const maxInches = Math.max(MIN_NODE_MARGIN_IN, roundMargin(Math.floor(rawMax / MARGIN_STEP_IN + 1e-9) * MARGIN_STEP_IN));
    const snapped = snapMargin(rawInches);
    return roundMargin(Math.min(maxInches, Math.max(MIN_NODE_MARGIN_IN, snapped)));
}

/** Compute the effective left/right margins (total inches from each page edge) for a node. */
export function resolveEffectiveMargins(
    nodeType: string,
    marginLeftAttr: unknown,
    marginRightAttr: unknown,
    pageMargins: PageMargin,
    elementMargins: Record<string, ElementMargin>,
): ResolvedNodeMargins {
    const elemDefault = elementMargins[nodeType] ?? DEFAULT_ELEMENT_MARGINS[nodeType] ?? { left: 0, right: 0 };
    const defaultLeft = roundMargin(pageMargins.left + (elemDefault.left ?? 0));
    const defaultRight = roundMargin(pageMargins.right + (elemDefault.right ?? 0));

    const customLeft = normalizeMarginValue(marginLeftAttr);
    const customRight = normalizeMarginValue(marginRightAttr);

    return {
        defaultLeft,
        defaultRight,
        left: customLeft ?? defaultLeft,
        right: customRight ?? defaultRight,
        hasCustomLeft: customLeft !== null,
        hasCustomRight: customRight !== null,
    };
}

/** Resolve the current document position of a top-level node by its `data-id`.
 *  Uses `hintPos` as an O(1) fast path before falling back to a top-level scan
 *  so concurrent collaborator edits above the node never mis-target a margin update. */
export function findNodePosById(doc: PMNode, nodeId: string | null | undefined, hintPos?: number): number | null {
    if (typeof hintPos === "number" && hintPos >= 0 && hintPos < doc.content.size) {
        const atHint = doc.nodeAt(hintPos);
        if (atHint) {
            if (!nodeId || atHint.attrs?.["data-id"] === nodeId) {
                return hintPos;
            }
        }
    }

    if (!nodeId) return null;

    let found: number | null = null;
    doc.forEach((child, offset) => {
        if (found === null && child.attrs?.["data-id"] === nodeId) {
            found = offset;
        }
    });
    return found;
}

/** Commit a left/right margin override (or null to reset to project default)
 *  on the top-level screenplay node identified by `nodeId` (with optional `hintPos`). */
export function setNodeMargins(
    editor: Editor,
    hintPos: number,
    nodeId: string | null | undefined,
    patch: NodeMarginPatch,
): boolean {
    if (editor.isDestroyed || !editor.isEditable) return false;

    const { doc } = editor.state;
    const pos = findNodePosById(doc, nodeId, hintPos);
    if (pos === null) return false;

    const node = doc.nodeAt(pos);
    if (!node || !node.isBlock || !isMarginEditableType(node.type.name)) return false;

    const prevLeft = normalizeMarginValue(node.attrs.marginLeft);
    const prevRight = normalizeMarginValue(node.attrs.marginRight);
    const nextLeft = patch.marginLeft === undefined ? prevLeft : normalizeMarginValue(patch.marginLeft);
    const nextRight = patch.marginRight === undefined ? prevRight : normalizeMarginValue(patch.marginRight);

    if (prevLeft === nextLeft && prevRight === nextRight) return false;

    const attrs: Record<string, unknown> = {
        ...node.attrs,
        "data-id": typeof node.attrs["data-id"] === "string" && node.attrs["data-id"] ? node.attrs["data-id"] : generateNodeId(),
        marginLeft: nextLeft,
        marginRight: nextRight,
    };

    const tr = editor.state.tr.setNodeMarkup(pos, undefined, attrs).setMeta(NODE_MARGIN_META, true);
    editor.view.dispatch(tr);
    return true;
}

const parseMarginAttribute = (element: HTMLElement, attrName: string): number | null =>
    normalizeMarginValue(element.getAttribute(attrName));

/**
 * Schema-level per-node margin overrides (`marginLeft` / `marginRight`), stored
 * as absolute inches from the left/right physical page edge.
 *
 * Placed in `BASE_EXTENSIONS` (alongside `PageBreakAttribute` and
 * `RevisionAttribute`) so overrides live on the ProseMirror / Yjs node tied to
 * its `data-id`, sync automatically to cloud collaborators, round-trip through
 * `.scenarly` exports (both `.ydoc` and `.json`), integrate with Undo/Redo, and
 * flow untouched into `#pagination-test-div`, `PageOverviewPanel`, and PDF export.
 *
 * Defaults to `null` so y-prosemirror persists nothing for nodes using project
 * defaults (zero storage and zero hot-path overhead).
 */
export const NodeMarginAttribute = Extension.create({
    name: "nodeMarginAttribute",

    addGlobalAttributes() {
        return [
            {
                types: [...MARGIN_NODE_TYPES],
                attributes: {
                    marginLeft: {
                        default: null,
                        parseHTML: (element) => parseMarginAttribute(element, "data-margin-left"),
                        renderHTML: (attributes) => {
                            const val = normalizeMarginValue(attributes.marginLeft);
                            return val !== null
                                ? {
                                      "data-margin-left": String(val),
                                      style: `--node-l-margin: ${val}in`,
                                  }
                                : {};
                        },
                    },
                    marginRight: {
                        default: null,
                        parseHTML: (element) => parseMarginAttribute(element, "data-margin-right"),
                        renderHTML: (attributes) => {
                            const val = normalizeMarginValue(attributes.marginRight);
                            return val !== null
                                ? {
                                      "data-margin-right": String(val),
                                      style: `--node-r-margin: ${val}in`,
                                  }
                                : {};
                        },
                    },
                },
            },
        ];
    },
});
