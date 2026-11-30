"use client";

import { useEffect } from "react";

type Props = {
    /** The pinned topic list, scrolled to the current article on load. */
    sidebarSelector: string;
    /** The "On this page" outline whose links follow the reading position. */
    outlineSelector: string;
    /** Class marking the outline link of the section being read. */
    activeClass: string;
};

/**
 * Small progressive enhancement for the /help pages (HelpShell), which are
 * otherwise plain server-rendered links:
 *
 *  - On load, scroll the pinned topic list so the current article is in view.
 *    Otherwise an article from a section low in the list opens with its own
 *    entry below the sidebar's fold.
 *  - While reading, mark the outline link of the section on screen, so the
 *    outline says where you are in the article.
 *
 * Renders nothing; without JavaScript the page simply doesn't do either.
 */
export default function HelpNavTracker({ sidebarSelector, outlineSelector, activeClass }: Props) {
    useEffect(() => {
        const sidebar = document.querySelector<HTMLElement>(sidebarSelector);
        const current = sidebar?.querySelector<HTMLElement>('[aria-current="page"]');
        if (sidebar && current) {
            const top = current.getBoundingClientRect().top - sidebar.getBoundingClientRect().top + sidebar.scrollTop;
            sidebar.scrollTop = Math.max(0, top - sidebar.clientHeight / 3);
        }

        const outline = document.querySelector<HTMLElement>(outlineSelector);
        if (!outline) return;
        const links = [...outline.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];
        const sections = links
            .map((link) => document.getElementById(decodeURIComponent(link.hash.slice(1))))
            .filter((el): el is HTMLElement => !!el);
        if (sections.length === 0) return;

        const visible = new Set<string>();
        const mark = () => {
            // The first section heading on screen, or failing that the last one
            // scrolled past, is the one being read.
            const id =
                sections.find((s) => visible.has(s.id))?.id ??
                [...sections].reverse().find((s) => s.getBoundingClientRect().top < 0)?.id;
            for (const link of links) {
                const active = link.hash === `#${id}`;
                link.classList.toggle(activeClass, active);
                if (active) link.setAttribute("aria-current", "location");
                else link.removeAttribute("aria-current");
            }
        };

        const observer = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) visible.add(entry.target.id);
                    else visible.delete(entry.target.id);
                }
                mark();
            },
            // Clear of the fixed navbar at the top; the lower half of the screen
            // doesn't count as "being read" yet.
            { rootMargin: "-100px 0px -50% 0px" },
        );
        sections.forEach((s) => observer.observe(s));
        return () => observer.disconnect();
    }, [sidebarSelector, outlineSelector, activeClass]);

    return null;
}
