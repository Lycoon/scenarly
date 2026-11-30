"use client";

import { MouseEvent, ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { openExternal } from "@src/lib/utils/open-external";

/** Anchor that keeps a real href on the web but leaves the webview in Tauri. */
const ExternalAnchor = ({ href, className, children }: { href: string; className?: string; children: ReactNode }) => {
    const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
        if (!isTauri()) return;
        e.preventDefault();
        void openExternal(href);
    };
    return (
        <a href={href} target="_blank" rel="noreferrer" className={className} onClick={onClick}>
            {children}
        </a>
    );
};

export default ExternalAnchor;
