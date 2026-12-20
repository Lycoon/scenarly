"use client";

import { ReactNode } from "react";
import { createPortal } from "react-dom";
import { join } from "@src/lib/utils/misc";
import { useIsClient } from "@src/lib/utils/hooks";

import menu from "./ProjectNavbarMobileMenu.module.css";

interface ProjectNavbarMobileMenuProps {
    isOpen: boolean;
    onClose: () => void;
    /** Fills the full width of the header row (the project title field). */
    header: ReactNode;
    children: ReactNode;
}

/**
 * Slide-in drawer opened by the phone navbar's burger button. It's a presentational
 * shell: the parent navbar fills it with the actions that the desktop navbar spreads
 * across the bar (title, status, saves, production, read aloud, analytics, settings),
 * so all that state stays in one place.
 *
 * Rendered through a portal to <body>: the navbar is its own stacking context
 * (position:relative; z-index:50), so a drawer nested inside it can never rise
 * above the editor's floating chrome (scroll drag-handle, edit FAB) no matter its
 * z-index. At the body level its z-index applies against the whole page instead.
 */
const ProjectNavbarMobileMenu = ({ isOpen, onClose, header, children }: ProjectNavbarMobileMenuProps) => {
    // Portals need `document`, which doesn't exist during SSR — render nothing
    // until mounted so the server and first client render agree.
    const mounted = useIsClient();

    if (!mounted) return null;

    return createPortal(
        <>
            {isOpen && <div className={menu.backdrop} onClick={onClose} />}
            <div className={join(menu.drawer, !isOpen ? menu.drawer_closed : "")}>
                <div className={menu.header}>{header}</div>
                {children}
            </div>
        </>,
        document.body,
    );
};

export default ProjectNavbarMobileMenu;
