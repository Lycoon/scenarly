"use client";

import { useCallback, useContext } from "react";
import { ProjectContext } from "@src/context/ProjectContext";
import { useViewContext } from "@src/context/ViewContext";
import { focusOnPosition } from "@src/lib/screenplay/editor";
import { useIsPhone } from "@src/lib/utils/hooks";

/**
 * Scroll the screenplay editor to a document position, first bringing the
 * editor on screen if something else is showing — a board, the title page,
 * or the screenplay's own card / page-overview views.
 *
 * Without that, navigating from the scene sidebar while a board fills the
 * panel did nothing: the editor stays mounted but hidden, so focusOnPosition
 * scrolled an element with no geometry.
 *
 * Phone renders the primary side only, so the screenplay has to land there;
 * on desktop it may already be visible on either side of a split.
 */
export const useGoToScreenplayPosition = () => {
    const { editor } = useContext(ProjectContext);
    const { primaryPanel, visiblePanels, screenplayView, setSidePanel, setFocusedPanel, setScreenplayView } =
        useViewContext();
    const isPhone = useIsPhone();

    return useCallback(
        (position: number) => {
            if (!editor || editor.isDestroyed) return;

            const panelShown = isPhone ? primaryPanel === "screenplay" : visiblePanels.includes("screenplay");
            const editorShown = screenplayView === "editor";

            if (panelShown && editorShown) {
                focusOnPosition(editor, position);
                return;
            }

            if (!panelShown) {
                if (isPhone) setSidePanel("primary", "screenplay");
                else setFocusedPanel("screenplay");
            }
            if (!editorShown) setScreenplayView("editor");

            // The editor is hidden until the switch has rendered, so it has no
            // geometry to scroll to yet. One frame commits the switch, the
            // second lets layout catch up (same as the page overview's open).
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    if (!editor.isDestroyed) focusOnPosition(editor, position);
                });
            });
        },
        [editor, isPhone, primaryPanel, visiblePanels, screenplayView, setSidePanel, setFocusedPanel, setScreenplayView],
    );
};
