"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { Editor } from "@tiptap/react";
import type { ElementMargin, PageMargin } from "@src/lib/project/project-state";
import {
    clampNodeMargin,
    DEFAULT_SNAP_EPSILON_IN,
    isMarginEditableType,
    MARGIN_STEP_IN,
    MIN_CONTENT_WIDTH_IN,
    MIN_NODE_MARGIN_IN,
    normalizeMarginValue,
    PX_PER_INCH,
    resolveEffectiveMargins,
    roundMargin,
    setNodeMargins,
    type MarginSide,
} from "@src/lib/screenplay/extensions/node-margin-extension";
import { join } from "@src/lib/utils/misc";

import styles from "./ScreenplayRuler.module.css";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

interface ScreenplayRulerProps {
    editor: Editor | null;
    containerEl: HTMLDivElement | null;
    pageWidthPx: number;
    pageMargins: PageMargin;
    elementMargins: Record<string, ElementMargin>;
    userZoom: number;
    isEndlessScroll: boolean;
    isVisible: boolean;
    isReadOnly: boolean;
}

interface ActiveNodeInfo {
    pos: number;
    nodeId: string | null;
    nodeType: string;
    marginLeft: number | null;
    marginRight: number | null;
    eligible: boolean;
}

interface RulerGeometry {
    scale: number;
    pageLeft: number;
    pageWidthPx: number;
    pageWidthIn: number;
}

interface DragState {
    side: MarginSide;
    pos: number;
    nodeId: string | null;
    startClientX: number;
    startValueIn: number;
    currentIn: number;
    otherIn: number;
    defaultIn: number;
    scale: number;
    pageLeft: number;
    pageWidthPx: number;
    pageWidthIn: number;
    moved: boolean;
}

interface Tick {
    posIn: number;
    kind: "inch" | "half" | "tenth";
    label?: number;
}

function readActiveNode(editor: Editor | null): ActiveNodeInfo | null {
    if (!editor || editor.isDestroyed) return null;
    const { $anchor } = editor.state.selection;
    if ($anchor.depth < 1) return null;
    const node = $anchor.node(1);
    const pos = $anchor.before(1);
    const eligible = isMarginEditableType(node.type.name);
    return {
        pos,
        nodeId: typeof node.attrs["data-id"] === "string" ? node.attrs["data-id"] : null,
        nodeType: node.type.name,
        marginLeft: normalizeMarginValue(node.attrs.marginLeft),
        marginRight: normalizeMarginValue(node.attrs.marginRight),
        eligible,
    };
}

function formatInches(inches: number): string {
    return `${roundMargin(inches).toFixed(2).replace(/\.?0+$/, "")}"`;
}

function buildTicks(pageWidthIn: number, showTenths: boolean): Tick[] {
    const ticks: Tick[] = [];
    // Tenths match MARGIN_STEP_IN (0.1in = 1 Courier char width), so handles snap tick-to-tick.
    const stepCount = Math.floor(pageWidthIn * 10);
    // Skip 0 and the exact outer edge so ticks never double up with the track borders.
    for (let i = 1; i < stepCount; i++) {
        const posIn = i / 10;
        if (i % 10 === 0) {
            ticks.push({ posIn, kind: "inch", label: i / 10 });
        } else if (i % 5 === 0) {
            ticks.push({ posIn, kind: "half" });
        } else if (showTenths) {
            ticks.push({ posIn, kind: "tenth" });
        }
    }
    return ticks;
}

const ScreenplayRuler = ({
    editor,
    containerEl,
    pageWidthPx,
    pageMargins,
    elementMargins,
    userZoom,
    isEndlessScroll,
    isVisible,
    isReadOnly,
}: ScreenplayRulerProps) => {
    const t = useTranslations("ruler");
    const rawId = useId();
    const scopeId = useMemo(() => rawId.replace(/[^a-zA-Z0-9_-]/g, ""), [rawId]);

    const barRef = useRef<HTMLDivElement | null>(null);
    const trackRef = useRef<HTMLDivElement | null>(null);
    const leftBandRef = useRef<HTMLDivElement | null>(null);
    const rightBandRef = useRef<HTMLDivElement | null>(null);
    const leftHandleRef = useRef<HTMLDivElement | null>(null);
    const rightHandleRef = useRef<HTMLDivElement | null>(null);
    const leftDefaultRef = useRef<HTMLButtonElement | null>(null);
    const rightDefaultRef = useRef<HTMLButtonElement | null>(null);
    const guideRef = useRef<HTMLDivElement | null>(null);
    const tooltipRef = useRef<HTMLDivElement | null>(null);
    const activeRef = useRef<ActiveNodeInfo | null>(null);
    const dragRef = useRef<DragState | null>(null);
    const activeDragCleanupRef = useRef<(() => void) | null>(null);
    const lastScrollLeftRef = useRef(0);
    const lastScrollbarWidthRef = useRef(-1);
    const geomRef = useRef<RulerGeometry>({
        scale: userZoom || 1,
        pageLeft: 0,
        pageWidthPx,
        pageWidthIn: pageWidthPx / PX_PER_INCH,
    });

    // React state only drives aria/custom/disabled styling and tick density —
    // never updated on typing or per-frame during drags.
    const [activeDisplay, setActiveDisplay] = useState<{
        nodeType: string;
        marginLeft: number | null;
        marginRight: number | null;
        eligible: boolean;
    }>({
        nodeType: "action",
        marginLeft: null,
        marginRight: null,
        eligible: false,
    });
    const [tickScale, setTickScale] = useState(() => Math.round((userZoom || 1) * 100) / 100);

    const pageWidthIn = pageWidthPx / PX_PER_INCH;
    const showTenths = tickScale >= 1;
    const ticks = useMemo(() => buildTicks(pageWidthIn, showTenths), [pageWidthIn, showTenths]);

    const resolved = useMemo(
        () =>
            resolveEffectiveMargins(
                activeDisplay.nodeType,
                activeDisplay.marginLeft,
                activeDisplay.marginRight,
                pageMargins,
                elementMargins,
            ),
        [activeDisplay.nodeType, activeDisplay.marginLeft, activeDisplay.marginRight, pageMargins, elementMargins],
    );
    const resolvedRef = useRef(resolved);
    useIsoLayoutEffect(() => {
        resolvedRef.current = resolved;
    }, [resolved]);

    const pageMarginsRef = useRef(pageMargins);
    const elementMarginsRef = useRef(elementMargins);
    useIsoLayoutEffect(() => {
        pageMarginsRef.current = pageMargins;
        elementMarginsRef.current = elementMargins;
    }, [pageMargins, elementMargins]);

    const canEdit = !isReadOnly && activeDisplay.eligible;

    const paintHandlePositions = useCallback((leftIn: number, rightIn: number) => {
        const { scale, pageWidthPx: widthPx } = geomRef.current;
        const leftPx = leftIn * PX_PER_INCH * scale;
        const rightFromLeftPx = (widthPx - rightIn * PX_PER_INCH) * scale;
        const rightBandPx = rightIn * PX_PER_INCH * scale;

        if (leftHandleRef.current) leftHandleRef.current.style.left = `${leftPx}px`;
        if (rightHandleRef.current) rightHandleRef.current.style.left = `${rightFromLeftPx}px`;
        if (leftBandRef.current) leftBandRef.current.style.width = `${Math.max(0, leftPx)}px`;
        if (rightBandRef.current) rightBandRef.current.style.width = `${Math.max(0, rightBandPx)}px`;
    }, []);

    const paintDefaultMarkers = useCallback(
        (defaultLeftIn: number, defaultRightIn: number, showLeft: boolean, showRight: boolean) => {
            const { scale, pageWidthPx: widthPx } = geomRef.current;
            if (leftDefaultRef.current) {
                leftDefaultRef.current.style.left = `${defaultLeftIn * PX_PER_INCH * scale}px`;
                leftDefaultRef.current.classList.toggle(styles.default_marker_visible, showLeft);
            }
            if (rightDefaultRef.current) {
                rightDefaultRef.current.style.left = `${(widthPx - defaultRightIn * PX_PER_INCH) * scale}px`;
                rightDefaultRef.current.classList.toggle(styles.default_marker_visible, showRight);
            }
        },
        [],
    );

    const syncGeometry = useCallback(() => {
        const bar = barRef.current;
        const track = trackRef.current;
        const editorDom = editor && !editor.isDestroyed ? (editor.view?.dom as HTMLElement | undefined) : undefined;
        if (!bar || !track || !editorDom) return;

        // Batch layout reads before any style writes so we never force a sync reflow.
        const scrollbarWidth = containerEl ? Math.max(0, containerEl.offsetWidth - containerEl.clientWidth) : 0;
        const barRect = bar.getBoundingClientRect();
        const pageRect = editorDom.getBoundingClientRect();
        // Skip while parked/hidden (content-visibility: hidden reports zero rect).
        if (barRect.width === 0 || pageRect.width === 0) return;

        // Keep the opaque backdrop clear of any classic scrollbar track.
        if (scrollbarWidth !== lastScrollbarWidthRef.current) {
            lastScrollbarWidthRef.current = scrollbarWidth;
            bar.style.right = `${scrollbarWidth}px`;
        }

        const scale = pageWidthPx > 0 ? pageRect.width / pageWidthPx : 1;
        const offsetLeft = pageRect.left - barRect.left;

        geomRef.current = {
            scale,
            pageLeft: pageRect.left,
            pageWidthPx,
            pageWidthIn: pageWidthPx / PX_PER_INCH,
        };

        track.style.width = `${pageRect.width}px`;
        track.style.transform = `translateX(${offsetLeft}px)`;

        const drag = dragRef.current;
        if (drag) {
            drag.scale = scale;
            drag.pageLeft = pageRect.left;
            paintHandlePositions(
                drag.side === "left" ? drag.currentIn : drag.otherIn,
                drag.side === "right" ? drag.currentIn : drag.otherIn,
            );
            paintDefaultMarkers(
                resolvedRef.current.defaultLeft,
                resolvedRef.current.defaultRight,
                drag.side === "left" || resolvedRef.current.hasCustomLeft,
                drag.side === "right" || resolvedRef.current.hasCustomRight,
            );
        } else {
            paintHandlePositions(resolvedRef.current.left, resolvedRef.current.right);
            paintDefaultMarkers(
                resolvedRef.current.defaultLeft,
                resolvedRef.current.defaultRight,
                resolvedRef.current.hasCustomLeft,
                resolvedRef.current.hasCustomRight,
            );
        }

        const roundedScale = Math.round(scale * 100) / 100;
        setTickScale((prev) => (prev === roundedScale ? prev : roundedScale));
    }, [editor, containerEl, pageWidthPx, paintHandlePositions, paintDefaultMarkers]);

    // Tag this editor DOM with a unique scope attribute so live drag preview CSS
    // only affects the active panel (never bleeding across split views).
    useEffect(() => {
        if (!editor || editor.isDestroyed) return;
        const dom = editor.view?.dom as HTMLElement | undefined;
        if (!dom) return;
        dom.setAttribute("data-ruler-scope", scopeId);
        return () => {
            dom.removeAttribute("data-ruler-scope");
        };
    }, [editor, scopeId]);

    // Clean up any in-flight drag listeners and preview stylesheet on unmount.
    useEffect(() => {
        return () => {
            activeDragCleanupRef.current?.();
        };
    }, []);

    const hideDragChrome = useCallback(() => {
        if (guideRef.current) guideRef.current.style.display = "none";
        if (tooltipRef.current) tooltipRef.current.style.display = "none";
        leftHandleRef.current?.classList.remove(styles.handle_active);
        rightHandleRef.current?.classList.remove(styles.handle_active);
    }, []);

    const updateDragChrome = useCallback((side: MarginSide, inches: number) => {
        const { scale, pageWidthPx: widthPx } = geomRef.current;
        const xPx = side === "left" ? inches * PX_PER_INCH * scale : (widthPx - inches * PX_PER_INCH) * scale;
        const trackWidthPx = widthPx * scale;

        if (guideRef.current) {
            guideRef.current.style.left = `${xPx}px`;
            guideRef.current.style.display = "block";
        }
        if (tooltipRef.current) {
            const clampedX = Math.max(22, Math.min(trackWidthPx - 22, xPx));
            tooltipRef.current.textContent = formatInches(inches);
            tooltipRef.current.style.left = `${clampedX}px`;
            tooltipRef.current.style.display = "block";
        }
    }, []);

    // Track active block selection & margin attributes with zero React churn on typing.
    const syncActiveFromEditor = useCallback(() => {
        const next = readActiveNode(editor);
        const prev = activeRef.current;
        activeRef.current = next;

        const nextNodeType = next?.nodeType ?? "action";
        const nextLeft = next?.marginLeft ?? null;
        const nextRight = next?.marginRight ?? null;
        const nextEligible = next?.eligible ?? false;

        const displayChanged =
            !prev ||
            prev.nodeType !== nextNodeType ||
            prev.marginLeft !== nextLeft ||
            prev.marginRight !== nextRight ||
            prev.eligible !== nextEligible;

        if (!displayChanged) return;

        setActiveDisplay((cur) => {
            if (
                cur.nodeType === nextNodeType &&
                cur.marginLeft === nextLeft &&
                cur.marginRight === nextRight &&
                cur.eligible === nextEligible
            ) {
                return cur;
            }
            return {
                nodeType: nextNodeType,
                marginLeft: nextLeft,
                marginRight: nextRight,
                eligible: nextEligible,
            };
        });

        if (!dragRef.current) {
            const nextResolved = resolveEffectiveMargins(
                nextNodeType,
                nextLeft,
                nextRight,
                pageMarginsRef.current,
                elementMarginsRef.current,
            );
            resolvedRef.current = nextResolved;
            paintHandlePositions(nextResolved.left, nextResolved.right);
            paintDefaultMarkers(
                nextResolved.defaultLeft,
                nextResolved.defaultRight,
                nextResolved.hasCustomLeft,
                nextResolved.hasCustomRight,
            );
        }
    }, [editor, paintHandlePositions, paintDefaultMarkers]);

    useEffect(() => {
        if (!editor || editor.isDestroyed) return;
        syncActiveFromEditor();

        const onSelectionUpdate = () => syncActiveFromEditor();
        // Zero-allocation fast path for typing: compare raw node attrs against the cached
        // snapshot before calling readActiveNode/normalizeMarginValue.
        const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
            if (!transaction.docChanged) return;
            const prev = activeRef.current;
            if (!prev) {
                syncActiveFromEditor();
                return;
            }
            const { $anchor } = editor.state.selection;
            if ($anchor.depth < 1) {
                syncActiveFromEditor();
                return;
            }
            const node = $anchor.node(1);
            const rawId = typeof node.attrs["data-id"] === "string" ? node.attrs["data-id"] : null;
            if (
                rawId === prev.nodeId &&
                node.type.name === prev.nodeType &&
                node.attrs.marginLeft === prev.marginLeft &&
                node.attrs.marginRight === prev.marginRight
            ) {
                return;
            }
            syncActiveFromEditor();
        };

        editor.on("selectionUpdate", onSelectionUpdate);
        editor.on("transaction", onTransaction);
        return () => {
            editor.off("selectionUpdate", onSelectionUpdate);
            editor.off("transaction", onTransaction);
        };
    }, [editor, syncActiveFromEditor]);

    // Repaint handles and default markers when project defaults or active margins change.
    useIsoLayoutEffect(() => {
        if (!dragRef.current) {
            paintHandlePositions(resolved.left, resolved.right);
            paintDefaultMarkers(
                resolved.defaultLeft,
                resolved.defaultRight,
                resolved.hasCustomLeft,
                resolved.hasCustomRight,
            );
        }
    }, [resolved, paintHandlePositions, paintDefaultMarkers]);

    // Keep track aligned with the page across resizes, sidebar toggles, zoom, and horizontal pan.
    // Deliberately observes containerEl & barEl (never editorDom, whose height changes on typing).
    useIsoLayoutEffect(() => {
        if (!isVisible) return;
        syncGeometry();
        const raf = requestAnimationFrame(syncGeometry);

        const bar = barRef.current;
        const container = containerEl;
        if (container) lastScrollLeftRef.current = container.scrollLeft;

        const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(syncGeometry) : null;
        if (ro) {
            if (bar) ro.observe(bar);
            if (container) ro.observe(container);
        }

        const onScroll = () => {
            if (!container) return;
            // Ignore vertical-only scrolls (the 99% case) so scrolling stays free.
            if (container.scrollLeft === lastScrollLeftRef.current) return;
            lastScrollLeftRef.current = container.scrollLeft;
            syncGeometry();
        };
        container?.addEventListener("scroll", onScroll, { passive: true });

        return () => {
            cancelAnimationFrame(raf);
            ro?.disconnect();
            container?.removeEventListener("scroll", onScroll);
        };
    }, [isVisible, containerEl, editor, pageWidthPx, userZoom, isEndlessScroll, syncGeometry]);

    const startDrag = useCallback(
        (side: MarginSide) => (e: React.PointerEvent<HTMLDivElement>) => {
            if (isReadOnly || !editor || editor.isDestroyed) return;
            if (e.button !== 0 && e.pointerType === "mouse") return;

            const active = readActiveNode(editor);
            if (!active || !active.eligible) return;
            activeRef.current = active;

            e.preventDefault();
            e.stopPropagation();

            syncGeometry();
            const currentResolved = resolveEffectiveMargins(
                active.nodeType,
                active.marginLeft,
                active.marginRight,
                pageMarginsRef.current,
                elementMarginsRef.current,
            );
            const geom = geomRef.current;
            const startValueIn = side === "left" ? currentResolved.left : currentResolved.right;
            const otherIn = side === "left" ? currentResolved.right : currentResolved.left;
            const defaultIn = side === "left" ? currentResolved.defaultLeft : currentResolved.defaultRight;

            const drag: DragState = {
                side,
                pos: active.pos,
                nodeId: active.nodeId,
                startClientX: e.clientX,
                startValueIn,
                currentIn: startValueIn,
                otherIn,
                defaultIn,
                scale: geom.scale,
                pageLeft: geom.pageLeft,
                pageWidthPx: geom.pageWidthPx,
                pageWidthIn: geom.pageWidthIn,
                moved: false,
            };
            dragRef.current = drag;

            const handleEl = side === "left" ? leftHandleRef.current : rightHandleRef.current;
            handleEl?.classList.add(styles.handle_active);
            handleEl?.setPointerCapture?.(e.pointerId);

            // Size the vertical guide line once on pointerdown to stop cleanly at the panel bottom.
            const bar = barRef.current;
            const track = trackRef.current;
            const panel = bar?.parentElement;
            if (guideRef.current && track && panel) {
                const height = Math.max(0, panel.getBoundingClientRect().bottom - track.getBoundingClientRect().bottom);
                guideRef.current.style.height = `${height}px`;
            }
            // Reveal the dragged side's default marker immediately so users can snap back cleanly.
            paintDefaultMarkers(
                currentResolved.defaultLeft,
                currentResolved.defaultRight,
                side === "left" || currentResolved.hasCustomLeft,
                side === "right" || currentResolved.hasCustomRight,
            );
            updateDragChrome(side, startValueIn);

            let previewStyleEl: HTMLStyleElement | null = null;
            const applyPreviewStyle = (nodeId: string | null, targetSide: MarginSide, inches: number) => {
                if (!nodeId) return;
                if (!previewStyleEl) {
                    previewStyleEl = document.createElement("style");
                    previewStyleEl.setAttribute("data-ruler-preview", scopeId);
                    document.head.appendChild(previewStyleEl);
                }
                const cssVar = targetSide === "left" ? "--node-l-margin" : "--node-r-margin";
                const escapedId = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(nodeId) : nodeId;
                previewStyleEl.textContent = `.ProseMirror[data-ruler-scope="${scopeId}"] > p[data-id="${escapedId}"] { ${cssVar}: ${inches}in !important; }`;
            };

            let moveRafId: number | null = null;
            let pendingClientX: number | null = null;

            const applyClientX = (clientX: number) => {
                const current = dragRef.current;
                if (!current) return;
                if (Math.abs(clientX - current.startClientX) > 1) {
                    current.moved = true;
                }
                const xInPage = (clientX - current.pageLeft) / current.scale;
                const rawIn =
                    current.side === "left"
                        ? xInPage / PX_PER_INCH
                        : (current.pageWidthPx - xInPage) / PX_PER_INCH;
                const nextIn = clampNodeMargin(rawIn, current.otherIn, current.pageWidthIn);
                if (nextIn === current.currentIn) return;
                current.currentIn = nextIn;

                paintHandlePositions(
                    current.side === "left" ? nextIn : current.otherIn,
                    current.side === "right" ? nextIn : current.otherIn,
                );
                updateDragChrome(current.side, nextIn);
                applyPreviewStyle(current.nodeId, current.side, nextIn);
            };

            const cleanup = () => {
                if (moveRafId !== null) {
                    cancelAnimationFrame(moveRafId);
                    moveRafId = null;
                }
                pendingClientX = null;
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", onUp);
                window.removeEventListener("pointercancel", onCancel);
                window.removeEventListener("keydown", onKeyDown, true);
                activeDragCleanupRef.current = null;
                dragRef.current = null;
                if (previewStyleEl) {
                    previewStyleEl.remove();
                    previewStyleEl = null;
                }
                hideDragChrome();
            };
            activeDragCleanupRef.current = cleanup;

            // Coalesce high-frequency pointermove events to at most one stepped evaluation per frame.
            const onMove = (ev: PointerEvent) => {
                pendingClientX = ev.clientX;
                if (moveRafId !== null) return;
                moveRafId = requestAnimationFrame(() => {
                    moveRafId = null;
                    if (pendingClientX === null) return;
                    const x = pendingClientX;
                    pendingClientX = null;
                    applyClientX(x);
                });
            };

            const onUp = (ev: PointerEvent) => {
                const current = dragRef.current;
                if (current && moveRafId !== null) {
                    cancelAnimationFrame(moveRafId);
                    moveRafId = null;
                    applyClientX(pendingClientX ?? ev.clientX);
                }
                cleanup();
                if (!current || !current.moved) {
                    paintHandlePositions(resolvedRef.current.left, resolvedRef.current.right);
                    paintDefaultMarkers(
                        resolvedRef.current.defaultLeft,
                        resolvedRef.current.defaultRight,
                        resolvedRef.current.hasCustomLeft,
                        resolvedRef.current.hasCustomRight,
                    );
                    return;
                }

                const isAtDefault = Math.abs(current.currentIn - current.defaultIn) < DEFAULT_SNAP_EPSILON_IN;
                const nextValue = isAtDefault ? null : current.currentIn;
                setNodeMargins(
                    editor,
                    current.pos,
                    current.nodeId,
                    current.side === "left" ? { marginLeft: nextValue } : { marginRight: nextValue },
                );
                syncActiveFromEditor();
                paintDefaultMarkers(
                    resolvedRef.current.defaultLeft,
                    resolvedRef.current.defaultRight,
                    resolvedRef.current.hasCustomLeft,
                    resolvedRef.current.hasCustomRight,
                );
            };

            const onCancel = () => {
                cleanup();
                paintHandlePositions(resolvedRef.current.left, resolvedRef.current.right);
                paintDefaultMarkers(
                    resolvedRef.current.defaultLeft,
                    resolvedRef.current.defaultRight,
                    resolvedRef.current.hasCustomLeft,
                    resolvedRef.current.hasCustomRight,
                );
            };

            const onKeyDown = (ev: KeyboardEvent) => {
                if (ev.key === "Escape") {
                    ev.preventDefault();
                    ev.stopPropagation();
                    onCancel();
                }
            };

            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", onUp);
            window.addEventListener("pointercancel", onCancel);
            window.addEventListener("keydown", onKeyDown, true);
        },
        [
            isReadOnly,
            editor,
            syncGeometry,
            updateDragChrome,
            hideDragChrome,
            paintHandlePositions,
            paintDefaultMarkers,
            scopeId,
            syncActiveFromEditor,
        ],
    );

    const handleReset = useCallback(
        (side: MarginSide) => () => {
            if (isReadOnly || !editor || editor.isDestroyed) return;
            const active = readActiveNode(editor);
            if (!active || !active.eligible) return;
            const currentCustom = side === "left" ? active.marginLeft : active.marginRight;
            if (currentCustom === null) return;
            setNodeMargins(
                editor,
                active.pos,
                active.nodeId,
                side === "left" ? { marginLeft: null } : { marginRight: null },
            );
            syncActiveFromEditor();
        },
        [isReadOnly, editor, syncActiveFromEditor],
    );

    const handleKeyDown = useCallback(
        (side: MarginSide) => (e: React.KeyboardEvent<HTMLDivElement>) => {
            if (isReadOnly || !editor || editor.isDestroyed) return;
            const active = readActiveNode(editor);
            if (!active || !active.eligible) return;

            if (e.key === "Home" || e.key === "Backspace" || e.key === "Delete") {
                e.preventDefault();
                handleReset(side)();
                return;
            }
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();

            const currentResolved = resolveEffectiveMargins(
                active.nodeType,
                active.marginLeft,
                active.marginRight,
                pageMarginsRef.current,
                elementMarginsRef.current,
            );
            const currentIn = side === "left" ? currentResolved.left : currentResolved.right;
            const otherIn = side === "left" ? currentResolved.right : currentResolved.left;
            const defaultIn = side === "left" ? currentResolved.defaultLeft : currentResolved.defaultRight;
            // Moving the right triangle visually right *decreases* right margin width.
            const visualDir = e.key === "ArrowRight" ? 1 : -1;
            const delta = (side === "left" ? visualDir : -visualDir) * MARGIN_STEP_IN;
            const nextIn = clampNodeMargin(currentIn + delta, otherIn, pageWidthIn);
            const nextValue = Math.abs(nextIn - defaultIn) < DEFAULT_SNAP_EPSILON_IN ? null : nextIn;

            setNodeMargins(
                editor,
                active.pos,
                active.nodeId,
                side === "left" ? { marginLeft: nextValue } : { marginRight: nextValue },
            );
            syncActiveFromEditor();
        },
        [isReadOnly, editor, pageWidthIn, handleReset, syncActiveFromEditor],
    );

    const maxLeftIn = Math.max(MIN_NODE_MARGIN_IN, roundMargin(pageWidthIn - resolved.right - MIN_CONTENT_WIDTH_IN));
    const maxRightIn = Math.max(MIN_NODE_MARGIN_IN, roundMargin(pageWidthIn - resolved.left - MIN_CONTENT_WIDTH_IN));

    return (
        <div
            ref={barRef}
            className={styles.ruler}
            data-screenplay-ruler="true"
            role="presentation"
            onMouseDown={(e) => e.preventDefault()}
        >
            <div ref={trackRef} className={styles.ruler_track}>
                <div className={styles.track_surface} aria-hidden="true">
                    <div ref={leftBandRef} className={join(styles.margin_band, styles.margin_band_left)} />
                    <div ref={rightBandRef} className={join(styles.margin_band, styles.margin_band_right)} />
                    <div className={styles.ticks_layer}>
                        {ticks.map((tick) => {
                            const pct = (tick.posIn / pageWidthIn) * 100;
                            const tickClass =
                                tick.kind === "inch"
                                    ? styles.tick_inch
                                    : tick.kind === "half"
                                      ? styles.tick_half
                                      : styles.tick_tenth;
                            return (
                                <span key={tick.posIn}>
                                    <span className={join(styles.tick, tickClass)} style={{ left: `${pct}%` }} />
                                    {tick.label !== undefined && (
                                        <span className={styles.tick_label} style={{ left: `${pct}%` }}>
                                            {tick.label}
                                        </span>
                                    )}
                                </span>
                            );
                        })}
                    </div>
                </div>

                <button
                    ref={leftDefaultRef}
                    type="button"
                    tabIndex={-1}
                    disabled={!canEdit}
                    aria-label={`${t("leftMargin")} (${formatInches(resolved.defaultLeft)})`}
                    title={`${t("leftMargin")} (${formatInches(resolved.defaultLeft)})`}
                    className={styles.default_marker}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={canEdit ? handleReset("left") : undefined}
                >
                    <svg className={styles.default_triangle} viewBox="0 0 10 11" aria-hidden="true">
                        <path d="M1 0.5 H9 V5.5 L5 10.2 L1 5.5 Z" />
                    </svg>
                </button>

                <button
                    ref={rightDefaultRef}
                    type="button"
                    tabIndex={-1}
                    disabled={!canEdit}
                    aria-label={`${t("rightMargin")} (${formatInches(resolved.defaultRight)})`}
                    title={`${t("rightMargin")} (${formatInches(resolved.defaultRight)})`}
                    className={styles.default_marker}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={canEdit ? handleReset("right") : undefined}
                >
                    <svg className={styles.default_triangle} viewBox="0 0 10 11" aria-hidden="true">
                        <path d="M1 0.5 H9 V5.5 L5 10.2 L1 5.5 Z" />
                    </svg>
                </button>

                <div
                    ref={leftHandleRef}
                    role="slider"
                    tabIndex={canEdit ? 0 : -1}
                    aria-label={t("leftMargin")}
                    aria-valuemin={MIN_NODE_MARGIN_IN}
                    aria-valuemax={maxLeftIn}
                    aria-valuenow={resolved.left}
                    aria-valuetext={formatInches(resolved.left)}
                    aria-disabled={!canEdit}
                    title={`${t("leftMargin")} (${formatInches(resolved.left)}) — ${t("resetHint")}`}
                    className={join(
                        styles.handle,
                        resolved.hasCustomLeft ? styles.handle_custom : "",
                        !canEdit ? styles.handle_disabled : "",
                    )}
                    onPointerDown={canEdit ? startDrag("left") : undefined}
                    onDoubleClick={canEdit ? handleReset("left") : undefined}
                    onKeyDown={canEdit ? handleKeyDown("left") : undefined}
                >
                    <svg className={styles.triangle} viewBox="0 0 10 11" aria-hidden="true">
                        <path d="M1 0.5 H9 V5.5 L5 10.2 L1 5.5 Z" />
                    </svg>
                </div>

                <div
                    ref={rightHandleRef}
                    role="slider"
                    tabIndex={canEdit ? 0 : -1}
                    aria-label={t("rightMargin")}
                    aria-valuemin={MIN_NODE_MARGIN_IN}
                    aria-valuemax={maxRightIn}
                    aria-valuenow={resolved.right}
                    aria-valuetext={formatInches(resolved.right)}
                    aria-disabled={!canEdit}
                    title={`${t("rightMargin")} (${formatInches(resolved.right)}) — ${t("resetHint")}`}
                    className={join(
                        styles.handle,
                        resolved.hasCustomRight ? styles.handle_custom : "",
                        !canEdit ? styles.handle_disabled : "",
                    )}
                    onPointerDown={canEdit ? startDrag("right") : undefined}
                    onDoubleClick={canEdit ? handleReset("right") : undefined}
                    onKeyDown={canEdit ? handleKeyDown("right") : undefined}
                >
                    <svg className={styles.triangle} viewBox="0 0 10 11" aria-hidden="true">
                        <path d="M1 0.5 H9 V5.5 L5 10.2 L1 5.5 Z" />
                    </svg>
                </div>

                <div ref={guideRef} className={styles.guide_line} />
                <div ref={tooltipRef} className={styles.drag_tooltip} />
            </div>
        </div>
    );
};

export default ScreenplayRuler;
