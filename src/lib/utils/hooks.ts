"use client";

import useSWR, { useSWRConfig } from "swr";
import { RefObject, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CookieUser, DataExportState, UserSettings } from "./types";
import { editUserSettings } from "./requests";
import { readLocalSettings, writeLocalSettings, DEFAULT_LOCAL_SETTINGS } from "./local-settings";
import { ProjectContext } from "@src/context/ProjectContext";
import { isPage, Page } from "./enums";
import { Collaborator, ProjectInvite, ProjectMembershipPayload } from "@src/server/repository/project-repository";
import { KeyBindingMap, tinykeys } from "tinykeys";
import { DEFAULT_KEYBINDS, executeKeybindAction, KeybindId, ViewActions } from "./keybinds";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ProjectRole } from "../../generated/client/browser";
import { hasActivePlan } from "@src/lib/plans";
import { isTauri } from "@tauri-apps/api/core";
import { useTranslations } from "next-intl";
import { keyboardInsetNow, viewportBottomInset } from "@src/lib/editor/visible-band";

interface Position {
    x: number;
    y: number;
}

interface UseDraggableReturn {
    position: Position;
    handleMouseDown: (e: React.MouseEvent) => void;
    isDragging: boolean;
}

const useDraggable = (initialPosition?: Position): UseDraggableReturn => {
    const [position, setPosition] = useState<Position>(initialPosition || { x: 0, y: 0 });
    const [isDragging, setIsDragging] = useState(false);
    const dragStartRef = useRef<Position>({ x: 0, y: 0 });
    const positionStartRef = useRef<Position>({ x: 0, y: 0 });

    const handleMouseDown = useCallback(
        (e: React.MouseEvent) => {
            e.preventDefault();
            setIsDragging(true);
            dragStartRef.current = { x: e.clientX, y: e.clientY };
            positionStartRef.current = { ...position };
        },
        [position],
    );

    useEffect(() => {
        if (!isDragging) return;

        const handleMouseMove = (e: MouseEvent) => {
            const deltaX = e.clientX - dragStartRef.current.x;
            const deltaY = e.clientY - dragStartRef.current.y;
            setPosition({
                x: positionStartRef.current.x + deltaX,
                y: positionStartRef.current.y + deltaY,
            });
        };

        const handleMouseUp = () => {
            setIsDragging(false);
        };

        document.addEventListener("mousemove", handleMouseMove);
        document.addEventListener("mouseup", handleMouseUp);

        return () => {
            document.removeEventListener("mousemove", handleMouseMove);
            document.removeEventListener("mouseup", handleMouseUp);
        };
    }, [isDragging]);

    return { position, handleMouseDown, isDragging };
};

const useDesktop = (): boolean => {
    const [isDesktop] = useState<boolean>(() => typeof window !== "undefined" && !!window.__TAURI__);
    return isDesktop;
};

// One MediaQueryList per query, shared by every hook instance. The snapshot
// getter below runs on each render and matchMedia() allocates a live list object
// on every call, so cache them rather than churning one per render.
const mediaQueryLists = new Map<string, MediaQueryList>();
const getMediaQueryList = (query: string): MediaQueryList => {
    let mql = mediaQueryLists.get(query);
    if (!mql) {
        mql = window.matchMedia(query);
        mediaQueryLists.set(query, mql);
    }
    return mql;
};

/**
 * Subscribe to a CSS media query.
 *
 * Read through useSyncExternalStore rather than state-plus-effect so a component
 * mounting *after* hydration gets the real value on its very first render. The
 * old shape started `false` and only corrected itself in an effect, so on a phone
 * every fresh mount painted one frame of the desktop branch first — visible as a
 * flash of the desktop navbar when opening a project (see [ProjectNavbar], which
 * picks its layout from `useIsPhone`).
 *
 * The server snapshot stays `false` so the SSR markup and the client's hydration
 * render still agree; React re-renders with the client snapshot immediately after
 * hydrating, which is the one case a mismatch would otherwise throw.
 */
const useMediaQuery = (query: string): boolean => {
    const subscribe = useCallback(
        (onStoreChange: () => void) => {
            const mql = getMediaQueryList(query);
            mql.addEventListener("change", onStoreChange);
            return () => mql.removeEventListener("change", onStoreChange);
        },
        [query],
    );
    const getSnapshot = useCallback(() => getMediaQueryList(query).matches, [query]);

    return useSyncExternalStore(subscribe, getSnapshot, () => false);
};

const subscribeNever = () => () => {};

/**
 * False during SSR and the hydration render, true on the client after. For
 * portals, which need `document`: same timing as a mount effect that sets a
 * flag, without the extra effect-driven render.
 */
export const useIsClient = (): boolean =>
    useSyncExternalStore(
        subscribeNever,
        () => true,
        () => false,
    );

// Phone breakpoint: below this the editor switches to the single-panel drawer
// layout. At or above it (iPad, resized desktop windows) the desktop layout is
// kept. Keep in sync with the @media (max-width: 767px) blocks in the CSS.
const PHONE_QUERY = "(max-width: 767px)";

// Coarse pointer: the primary input is a finger rather than a mouse — phones AND
// tablets. Keep in sync with the @media (pointer: coarse) blocks in the CSS.
const TOUCH_QUERY = "(pointer: coarse)";

// How long the visual viewport must hold still before the keyboard's slide counts
// as finished (see useKeyboardInset). Comfortably past iOS's ~250ms animation.
const KEYBOARD_SETTLE_MS = 400;

/**
 * True on phone-sized viewports (< 768px). Drives the structural mobile forks
 * that CSS alone can't express — overlay-drawer sidebars, disabled split view,
 * the burger navbar.
 *
 * This is about how much *room* the layout has, not how it is pointed at. An
 * iPad is not a phone: it gets the desktop split layout. For the input-modality
 * fork (touch gestures, long-press menus) use `useIsTouch` instead.
 */
const useIsPhone = (): boolean => useMediaQuery(PHONE_QUERY);

/**
 * True when the primary pointer is coarse — a finger. Covers phones *and*
 * tablets, and is the JS counterpart of the `@media (pointer: coarse)` blocks in
 * the CSS.
 *
 * Drives the interaction forks that a finger needs and a mouse doesn't: touch
 * drag/pinch gestures, long-press context menus, the on-screen-keyboard toolbar.
 * These are orthogonal to `useIsPhone` — an iPad shows the desktop layout but
 * still has to be driven by touch.
 *
 * Note this stays true on an iPad with a trackpad attached (iPadOS keeps touch
 * as the primary pointer), so touch handlers must be added *alongside* the mouse
 * ones rather than replacing them.
 */
const useIsTouch = (): boolean => useMediaQuery(TOUCH_QUERY);

/**
 * Track a visual-viewport measurement, re-reading it across the whole of any
 * keyboard slide rather than only at the moments iOS chooses to fire an event:
 * WebKit stops emitting partway through the animation, so a single reading — or
 * one taken on a fixed delay — can land mid-flight and stick, leaving consumers
 * offset by a keyboard that has already gone. Re-reads every frame until the
 * viewport has been quiet for KEYBOARD_SETTLE_MS.
 *
 * `measure` must be a stable module-level function, not an inline closure.
 */
const useViewportInset = (enabled: boolean, measure: () => number): number => {
    const [inset, setInset] = useState(0);

    useEffect(() => {
        // When disabled the consumer is hidden anyway, so leaving a stale inset is
        // harmless — just don't subscribe.
        if (!enabled || typeof window === "undefined" || !window.visualViewport) return;
        const vv = window.visualViewport;
        let frame: number | null = null;
        let settleUntil = 0;

        const read = () => setInset(measure());

        const settle = () => {
            read();
            if (performance.now() >= settleUntil) {
                frame = null;
                return;
            }
            frame = requestAnimationFrame(settle);
        };
        const bump = () => {
            settleUntil = performance.now() + KEYBOARD_SETTLE_MS;
            if (frame === null) frame = requestAnimationFrame(settle);
        };

        read();
        vv.addEventListener("resize", bump);
        vv.addEventListener("scroll", bump);
        // Dismissing the keyboard can blur the field without WebKit firing a
        // viewport event at all, so drive the same settle off focus changes too.
        window.addEventListener("focusout", bump);
        return () => {
            if (frame !== null) cancelAnimationFrame(frame);
            vv.removeEventListener("resize", bump);
            vv.removeEventListener("scroll", bump);
            window.removeEventListener("focusout", bump);
        };
    }, [enabled, measure]);

    return inset;
};

/**
 * Distance in px the on-screen keyboard covers at the bottom of the layout
 * viewport. 0 when no keyboard is up — `keyboardInsetNow` floors anything under
 * KEYBOARD_THRESHOLD, so this is never a small non-zero number, it is 0 or a real
 * keyboard. Use it to answer *is a keyboard up*; to place something against the
 * bottom of the usable area, use `useViewportBottomInset` instead.
 */
const useKeyboardInset = (enabled: boolean): number => useViewportInset(enabled, keyboardInsetNow);

/**
 * Distance in px covered at the bottom of the layout viewport by anything at all
 * — keyboard, iOS shortcuts bar, browser chrome — unfloored, so it can be
 * followed continuously (see viewportBottomInset).
 */
const useViewportBottomInset = (enabled: boolean): number =>
    useViewportInset(enabled, viewportBottomInset);

/** Movement (px) before a drag is committed to an axis — below this it's a tap. */
const PAN_AXIS_THRESHOLD = 3;

/**
 * Nearest ancestor of `target`, up to and including `root`, that can actually
 * scroll along `axis` — i.e. is a scroll container on that axis *and* has content
 * overflowing it. Null when the drag has nothing inside the chrome to scroll, in
 * which case the browser would hand it to the page.
 */
const scrollerForAxis = (target: EventTarget | null, root: HTMLElement, axis: "x" | "y"): HTMLElement | null => {
    let el = target instanceof Element ? target : null;
    while (el) {
        if (el instanceof HTMLElement) {
            const style = getComputedStyle(el);
            const overflow = axis === "y" ? style.overflowY : style.overflowX;
            const scrolls =
                axis === "y" ? el.scrollHeight > el.clientHeight : el.scrollWidth > el.clientWidth;
            if ((overflow === "auto" || overflow === "scroll") && scrolls) return el;
        }
        if (el === root) return null;
        el = el.parentElement;
    }
    return null;
};

/**
 * Keep a drag that lands on a piece of fixed chrome from panning the page behind
 * it, and return the ref to hang on that chrome.
 *
 * The app shell is pinned to the viewport (html/body `overflow: clip`), but with
 * the on-screen keyboard up WKWebView still gives its scroll view room to move —
 * the keyboard is added as a bottom content inset — so a drag the page has no
 * inner scroller for pans the whole document instead. Fixed chrome is positioned
 * against the layout viewport, so that pan carries the navbar and the format bar
 * clean off the screen, and they only come back when [ProjectWorkspace]'s anchor
 * guard snaps the document back at the end of the gesture. Both must stay put for
 * the whole gesture, so the pan has to be refused where it starts.
 *
 * Only pans with nowhere to go are refused. The axis is decided from the first
 * few px of the drag and matched against the scrollers inside the chrome, so the
 * format bar's sideways scroll and its upward menus keep working while a vertical
 * drag across those same controls — the gesture that used to take the bar with it
 * — is swallowed. Their own `overscroll-behavior: contain` covers the rest: once a
 * scroller is at its end, the leftover must not chain out to the document.
 *
 * A native non-passive listener rather than React's `onTouchMove`, which is
 * registered passively and so cannot preventDefault. Handed back as a *callback*
 * ref so the listeners follow the node itself: both consumers come and go with the
 * mode they belong to, and an effect keyed on mount would have run against a null
 * ref and never re-run when the chrome finally appeared.
 */
const usePagePanLock = <T extends HTMLElement>(): ((node: T | null) => void) => {
    const detachRef = useRef<(() => void) | null>(null);

    return useCallback((node: T | null) => {
        detachRef.current?.();
        detachRef.current = null;
        if (!node) return;

        let start: { x: number; y: number } | null = null;
        // null while the drag is still too small to have an axis; true once it has
        // been resolved to one nothing here can absorb, and is refused for the rest
        // of the gesture (the axis must not flip mid-drag).
        let block: boolean | null = null;

        const onTouchStart = (e: TouchEvent) => {
            const touch = e.touches[0];
            start = e.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : null;
            block = null;
        };

        const onTouchMove = (e: TouchEvent) => {
            // A second finger means pinch-zoom, which is the browser's to handle.
            if (!start || e.touches.length > 1) return;
            const touch = e.touches[0];
            if (!touch) return;

            if (block === null) {
                const dx = touch.clientX - start.x;
                const dy = touch.clientY - start.y;
                if (Math.abs(dx) < PAN_AXIS_THRESHOLD && Math.abs(dy) < PAN_AXIS_THRESHOLD) return;
                const axis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
                block = !scrollerForAxis(e.target, node, axis);
            }

            if (block) e.preventDefault();
        };

        const onTouchEnd = () => {
            start = null;
            block = null;
        };

        node.addEventListener("touchstart", onTouchStart, { passive: true });
        node.addEventListener("touchmove", onTouchMove, { passive: false });
        node.addEventListener("touchend", onTouchEnd, { passive: true });
        node.addEventListener("touchcancel", onTouchEnd, { passive: true });
        detachRef.current = () => {
            node.removeEventListener("touchstart", onTouchStart);
            node.removeEventListener("touchmove", onTouchMove);
            node.removeEventListener("touchend", onTouchEnd);
            node.removeEventListener("touchcancel", onTouchEnd);
        };
    }, []);
};

/**
 * Dismiss an overlay when a press lands outside it, with the control that opened
 * it counting as *inside*.
 *
 * That exception is the whole point of the hook. The listener is on `mousedown`,
 * which on every platform (and on iOS, in the synthesised burst a tap produces)
 * runs before the trigger's own `click` — and React flushes the close it causes
 * synchronously, being a discrete event. So without the exception the press that
 * was meant to dismiss the panel closes it here first, and the click that follows
 * reads an already-closed panel and re-opens it: a second tap on the trigger
 * could never put a panel away. Excluding the trigger leaves the toggle to it,
 * which is where the open/close decision belongs.
 *
 * Dropdown menus are excluded too: they are portaled to <body> for stacking, so
 * they sit outside the panel in the DOM while plainly belonging to it.
 */
const useDismissOnOutsidePress = <P extends HTMLElement, T extends HTMLElement>(
    isOpen: boolean,
    onClose: () => void,
    panelRef: RefObject<P | null>,
    triggerRef?: RefObject<T | null>,
) => {
    useEffect(() => {
        if (!isOpen) return;
        const onPress = (e: MouseEvent) => {
            const target = e.target as Element | null;
            if (!target) return;
            if (target.closest?.("[data-dropdown-portal]")) return;
            if (panelRef.current?.contains(target)) return;
            if (triggerRef?.current?.contains(target)) return;
            onClose();
        };
        document.addEventListener("mousedown", onPress);
        return () => document.removeEventListener("mousedown", onPress);
    }, [isOpen, onClose, panelRef, triggerRef]);
};

const useProjectIdFromUrl = () => {
    const searchParams = useSearchParams();
    return searchParams.get("projectId") ?? "";
};

const useUser = () => {
    const { data: user, isLoading, mutate } = useSWR("/api/users");
    return { user, isLoading, mutate };
};

/**
 * State of the user's GDPR data export, as the account settings render it.
 *
 * The zip is built in the background straight after the request, so poll while
 * it is being prepared — the panel then flips to "ready" on its own instead of
 * making the user reload to find out.
 */
const useDataExport = () => {
    const { data, isLoading, mutate } = useSWR<DataExportState>("/api/users/export", {
        refreshInterval: (latest) => (latest?.status === "PENDING" ? 5000 : 0),
    });
    return { dataExport: data, isLoading, mutate };
};

const useCookieUser = (redirect: boolean = false) => {
    const { data: user, isLoading, error } = useSWR<CookieUser>("/api/users/cookie");
    const [localUser, setLocalUser] = useState<CookieUser | undefined>(undefined);
    const router = useRouter();

    // On desktop, persist the user record alongside the token so the shell can
    // render while offline. NextAuth tokens are JWE-encrypted and cannot be
    // decoded client-side, so we cache the resolved user instead.
    useEffect(() => {
        if (!isTauri() || !user) return;
        (async () => {
            const { setCachedDesktopUser } = await import("@src/lib/desktop-auth");
            await setCachedDesktopUser({
                id: user.id,
                email: user.email,
                createdAt:
                    user.createdAt instanceof Date
                        ? user.createdAt.toISOString()
                        : (user.createdAt as unknown as string),
            });
        })();
    }, [user]);

    // Server unreachable on desktop — fall back to whatever we cached.
    useEffect(() => {
        if (!isTauri() || user || isLoading || !error) return;
        (async () => {
            const { getCachedDesktopUser } = await import("@src/lib/desktop-auth");
            const cached = await getCachedDesktopUser();
            if (cached) {
                setLocalUser({
                    id: cached.id,
                    email: cached.email,
                    createdAt: new Date(cached.createdAt),
                } as CookieUser);
            }
        })();
    }, [error, user, isLoading]);

    const effectiveUser = user || localUser;

    if (redirect && !isLoading && !effectiveUser) {
        router.push("/");
    }

    return { user: effectiveUser, isLoading };
};

const useSettings = () => {
    const { user, isLoading: isUserLoading } = useCookieUser();
    const isAuthenticated = !isUserLoading && !!user;

    // Remote settings for authenticated users
    const {
        data: remoteSettings,
        isLoading: isRemoteLoading,
        mutate: swrMutate,
    } = useSWR<UserSettings>(isAuthenticated ? "/api/users/settings" : null);

    // Local settings for unauthenticated users.
    // Using SWR with a fixed key so the cache is shared across all useSettings() callers —
    // a plain useState would be per-instance, meaning mutations in one component
    // would not propagate to others (e.g. AppearanceSettings → EditorThemeSync).
    const { data: localData, mutate: mutateLocal } = useSWR<UserSettings>(
        !isAuthenticated ? "local-settings" : null,
        readLocalSettings,
        { revalidateOnFocus: false },
    );

    const settings = isAuthenticated ? remoteSettings : (localData ?? DEFAULT_LOCAL_SETTINGS);

    const mutate = useCallback(
        (data?: UserSettings, revalidate?: boolean) => {
            if (!isAuthenticated) return mutateLocal(data, { revalidate });
            return swrMutate(data, { revalidate });
        },
        [isAuthenticated, mutateLocal, swrMutate],
    );

    const saveSettings = useCallback(
        async (updates: Partial<UserSettings>) => {
            // Use a functional update so we always merge with the *current* cache value,
            // not a stale closure copy — prevents rapid toggles from overwriting each other.
            mutateLocal((current) => ({ ...(current ?? DEFAULT_LOCAL_SETTINGS), ...updates }), false);
            await writeLocalSettings(updates);

            if (isAuthenticated) {
                await editUserSettings(updates);
            }
        },
        [isAuthenticated, mutateLocal],
    );

    return {
        settings,
        isLoading: isUserLoading || (isAuthenticated ? isRemoteLoading : false),
        mutate,
        saveSettings,
    };
};

/**
 * Extended project membership type that includes sync status.
 */
export interface ExtendedProjectMembershipPayload extends ProjectMembershipPayload {
    isLocalOnly: boolean;
    /**
     * Where this project also writes itself on disk, when it is bound to a file.
     *
     * Independent of `isLocalOnly`: a project synced to the cloud can be bound
     * too, and the two say different things. Only ever set on desktop, and only
     * from this machine's own bookkeeping — a binding is not something the cloud
     * knows about or another device inherits.
     */
    filePath?: string;
}

/**
 * Hook to fetch cached projects from persistence (SQLite on desktop, IndexedDB on browser).
 */
const useCachedProjects = () => {
    const [cachedProjects, setCachedProjects] = useState<ExtendedProjectMembershipPayload[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    const refresh = useCallback(async () => {
        try {
            const { getCachedProjects } = await import("@src/lib/persistence/storage-provider/local-persistence");
            const projects = await getCachedProjects();

            const memberships: ExtendedProjectMembershipPayload[] = projects.map((p) => ({
                role: ProjectRole.OWNER,
                isLocalOnly: true,
                filePath: p.filePath,
                project: {
                    id: p.id,
                    title: p.title,
                    description: p.description,
                    author: p.author,
                    createdAt: p.createdAt,
                    updatedAt: p.updatedAt,
                },
            }));

            setCachedProjects(memberships);
        } catch (error) {
            console.error("[useCachedProjects] Failed to load cached projects:", error);
            setCachedProjects([]);
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        refresh();
    }, [refresh]);

    return { cachedProjects, isLoading, refresh };
};

/**
 * Hook to fetch all projects (remote + local).
 * Remote projects are fetched via API, local projects from SQLite on desktop.
 */
const useProjectMemberships = () => {
    const { user, isLoading: isAuthLoading } = useCookieUser();
    const {
        data: remoteProjects,
        isLoading: isRemoteLoading,
        mutate,
    } = useSWR<ProjectMembershipPayload[]>(!isAuthLoading && user ? "/api/projects" : null);
    const { cachedProjects, isLoading: isLocalLoading, refresh: refreshLocal } = useCachedProjects();

    // Ensure remote projects have local entries for offline persistence
    useEffect(() => {
        if (!remoteProjects || remoteProjects.length === 0) return;

        const sync = async () => {
            const { ensureCachedEntries } = await import("@src/lib/persistence/storage-provider/local-persistence");
            await ensureCachedEntries(
                remoteProjects.map((p) => ({
                    id: p.project.id,
                    title: p.project.title,
                    description: p.project.description,
                    createdAt: new Date(p.project.createdAt),
                    updatedAt: new Date(p.project.updatedAt),
                })),
            );
            await refreshLocal();
        };
        sync();
    }, [remoteProjects, refreshLocal]);

    // Merge remote and local projects, sorted by updatedAt
    const projects = useMemo(() => {
        // Local edits bump only the cached copy's updatedAt (content lives in the
        // Yjs doc, not the Project row the API returns), so for a synced project take
        // whichever "last edited" is newer — otherwise editing a cloud project never
        // moves its date until the server row itself changes.
        const localById = new Map(cachedProjects.map((p) => [p.project.id, p]));
        const remote: ExtendedProjectMembershipPayload[] = (remoteProjects || []).map((p) => {
            const cached = localById.get(p.project.id);
            const cachedTime = cached ? new Date(cached.project.updatedAt).getTime() : 0;
            const remoteTime = new Date(p.project.updatedAt).getTime();
            return {
                ...p,
                isLocalOnly: false,
                // Carried over from the cached row: a binding is local bookkeeping,
                // so the API knows nothing about it and would drop it here.
                filePath: cached?.filePath,
                project:
                    cachedTime > remoteTime
                        ? { ...p.project, updatedAt: cached!.project.updatedAt }
                        : p.project,
            };
        });

        // Filter out cached projects that might have been synced (same ID in remote)
        const remoteIds = new Set(remote.map((p) => p.project.id));
        const localOnly = cachedProjects.filter((p) => !remoteIds.has(p.project.id));

        // Combine and sort by updatedAt descending
        const combined = [...remote, ...localOnly];
        combined.sort((a, b) => {
            const dateA = new Date(a.project.updatedAt).getTime();
            const dateB = new Date(b.project.updatedAt).getTime();
            return dateB - dateA;
        });

        return combined;
    }, [remoteProjects, cachedProjects]);

    // Combined loading state
    // Desktop: wait for cache to be ready, show cached projects while remote loads
    // Web: wait for auth check + cache load, only wait for remote if authenticated
    const isLoading = isTauri()
        ? isLocalLoading || (isRemoteLoading && cachedProjects.length === 0)
        : isAuthLoading || isLocalLoading || (!!user && isRemoteLoading);

    // Combined mutate function
    const refreshAll = useCallback(async () => {
        await Promise.all([mutate(), refreshLocal()]);
    }, [mutate, refreshLocal]);

    return {
        projects,
        isLoading,
        mutate: refreshAll,
        refreshLocal,
    };
};

const useProjectMembership = () => {
    const { updateProject } = useContext(ProjectContext);
    const projectId = useProjectIdFromUrl();
    const { user, isLoading: isUserLoading } = useCookieUser();
    const isAuthenticated = !isUserLoading && !!user;

    // Check local storage before fetching — local-only projects must never hit the cloud API.
    // Also track whether the project exists in cache at all, so unauthenticated users can open
    // cached cloud projects in offline mode without being redirected.
    const [isLocalOnly, setIsLocalOnly] = useState<boolean | null>(null);
    const [isCachedLocally, setIsCachedLocally] = useState<boolean | null>(null);

    useEffect(() => {
        if (!projectId) return;
        let cancelled = false;
        const check = async () => {
            const { getCachedProject } = await import("@src/lib/persistence/storage-provider/local-persistence");
            const local = await getCachedProject(projectId);
            if (!cancelled) {
                setIsLocalOnly(local?.isLocalOnly ?? false);
                setIsCachedLocally(local !== null);
            }
        };
        check();
        return () => {
            cancelled = true;
        };
    }, [projectId]);

    // Fetch cloud membership only for authenticated users with non-local projects
    const shouldFetch = isAuthenticated && isLocalOnly === false && !!projectId;

    const { data, error, isLoading, mutate } = useSWR<ProjectMembershipPayload, { status?: number }>(
        shouldFetch ? `/api/projects/${projectId}` : null,
    );

    useEffect(() => {
        if (data && !isLoading) {
            updateProject(data);
        }
    }, [data, isLoading, updateProject]);

    // A cloud project opened without passing by the projects list (an invite
    // link, a shared URL) has no local entry yet, and without one this device
    // treats it as local: it never fetches its media from the cloud, so a
    // collaborator would see empty images and keep empty copies.
    useEffect(() => {
        if (!data) return;
        const { id, title, description, author, createdAt, updatedAt } = data.project;
        void import("@src/lib/persistence/storage-provider/local-persistence").then(({ ensureCachedEntries }) =>
            ensureCachedEntries([
                { id, title, description, author, createdAt: new Date(createdAt), updatedAt: new Date(updatedAt) },
            ]),
        );
    }, [data]);

    // The cloud copy is gone (e.g. owner lost Cloud and the project was demoted server-side,
    // or it was deleted from another device). Offline-first: if we still have it cached
    // locally, fall back to that copy instead of redirecting away.
    const cloudMissing = error?.status === 404 && isCachedLocally === true;

    // Treat as locally accessible: explicitly local-only, any cached project when offline,
    // or a cached project whose cloud copy disappeared.
    const isLocalAccessible =
        isLocalOnly === true ||
        (!isAuthenticated && !isUserLoading && isCachedLocally === true) ||
        cloudMissing;
    const isSignedOutCloud =
        !isAuthenticated && !isUserLoading && isCachedLocally === true && isLocalOnly === false;

    return {
        membership: data,
        isLocalOnly: isLocalAccessible,
        isSignedOutCloud,
        isLoading: isUserLoading || isLocalOnly === null || isCachedLocally === null || (shouldFetch && isLoading && !error),
        mutate,
    };
};

const useProjectInvites = (projectId: string | undefined) => {
    const { data, isLoading, mutate } = useSWR<ProjectInvite[]>(projectId ? `/api/projects/${projectId}/invite` : null);
    return { invites: data || [], isLoading, mutate };
};

const useProjectCollaborators = (projectId: string | undefined) => {
    const { data, isLoading, mutate } = useSWR<Collaborator[]>(projectId ? `/api/projects/${projectId}/members` : null);
    return { collaborators: data || [], isLoading, mutate };
};

const usePage = (): Page | undefined => {
    const pathname = usePathname();
    if (!pathname) return undefined;
    const segments = pathname.split("/").filter(Boolean);
    if (segments.length === 0) return "index";
    const lastSegment = segments[segments.length - 1];
    return isPage(lastSegment) ? (lastSegment as Page) : "index";
};

export const useEffectiveKeybinds = (userShortcuts: Record<string, string> | undefined) => {
    return useMemo(() => {
        const merged: Record<string, string> = {};
        (Object.keys(DEFAULT_KEYBINDS) as Array<KeybindId>).forEach((id) => {
            merged[id] = userShortcuts && userShortcuts[id] ? userShortcuts[id] : DEFAULT_KEYBINDS[id].defaultCombo;
        });
        return merged;
    }, [userShortcuts]);
};

/**
 * Register the global-scope shortcuts on the window.
 *
 * Called from the project shell, once — these actions are the workspace's, not
 * any one editor's, so they keep working whichever panel is on screen (and
 * whether or not an editor has focus at all).
 */
export const useGlobalKeybinds = (
    userKeybinds: Record<string, string> | undefined,
    context: { toggleFocusMode: () => void; saveProject: () => void; view: ViewActions },
) => {
    const effectiveKeybinds = useEffectiveKeybinds(userKeybinds);

    useEffect(() => {
        const keyBindingMap: KeyBindingMap = {};

        Object.entries(DEFAULT_KEYBINDS).forEach(([id, def]) => {
            const keyId = id as KeybindId;
            if (def.scope !== "global") return;

            const combo = effectiveKeybinds[id];
            if (!combo) return;

            keyBindingMap[combo] = (event: KeyboardEvent) => {
                event.preventDefault();

                executeKeybindAction(keyId, {
                    editor: null,
                    toggleFocusMode: context.toggleFocusMode,
                    saveProject: context.saveProject,
                    view: context.view,
                });
            };
        });

        return tinykeys(window, keyBindingMap);
    }, [effectiveKeybinds, context]);
};

/**
 * Hook to read project metadata from the cache (IndexedDB on browser, SQLite on desktop).
 */
const useCachedProjectInfo = (projectId: string | null) => {
    const [title, setTitle] = useState<string>("Untitled");
    const [description, setDescription] = useState<string | null>(null);
    const [author, setAuthor] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        if (!projectId) {
            setIsLoading(false);
            return;
        }

        const loadCachedProject = async () => {
            try {
                const { getCachedProject } = await import("@src/lib/persistence/storage-provider/local-persistence");
                const cachedProject = await getCachedProject(projectId);
                if (cachedProject) {
                    setTitle(cachedProject.title);
                    setDescription(cachedProject.description);
                    setAuthor(cachedProject.author);
                }
            } catch (error) {
                console.error("[useCachedProjectInfo] Failed to load cached project:", error);
            } finally {
                setIsLoading(false);
            }
        };

        loadCachedProject();
    }, [projectId]);

    return { title, description, author, isLoading };
};

const useHasCloudPlan = () => {
    const { user, isLoading } = useUser();
    return { hasCloudPlan: hasActivePlan(user, "CLOUD"), isLoading };
};

const useDesktopBridgeAuth = () => {
    const { mutate } = useSWRConfig();
    const pollAbortRef = useRef<AbortController | null>(null);

    useEffect(() => {
        return () => { pollAbortRef.current?.abort(); };
    }, []);

    /** Sign the app in with a bearer token the server just issued. */
    const acceptDesktopToken = useCallback(async (token: string) => {
        const { setDesktopToken } = await import("@src/lib/desktop-auth");
        await setDesktopToken(token);
        await mutate("/api/users/cookie");
        await mutate("/api/users");
    }, [mutate]);

    const completeBridgeAuth = useCallback(
        async (bridgeId: string, codeVerifier: string): Promise<"success" | "timeout" | "aborted"> => {
            pollAbortRef.current?.abort();
            const controller = new AbortController();
            pollAbortRef.current = controller;

            const { pollBridgeToken } = await import("@src/lib/desktop-auth");
            const token = await pollBridgeToken(bridgeId, codeVerifier, { signal: controller.signal });
            if (!token) return controller.signal.aborted ? "aborted" : "timeout";

            await acceptDesktopToken(token);
            return "success";
        },
        [acceptDesktopToken],
    );

    /** Stop waiting on the bridge: the sign-in it was polling for has been given up. */
    const cancelBridgeAuth = useCallback(() => pollAbortRef.current?.abort(), []);

    return { completeBridgeAuth, cancelBridgeAuth, acceptDesktopToken };
};

const useFormatTimestamp = () => {
    const t = useTranslations("dates");
    return useCallback(
        (ts: number | string | Date): string => {
            const date = new Date(ts);
            const now = new Date();
            const diffMs = now.getTime() - date.getTime();
            const diffMins = Math.floor(diffMs / 60000);

            if (diffMins < 1) return t("justNow");
            if (diffMins < 60) return t("minutesAgo", { mins: diffMins });

            const diffHours = Math.floor(diffMins / 60);
            if (diffHours < 24) return t("hoursAgo", { hours: diffHours });

            const diffDays = Math.floor(diffHours / 24);
            if (diffDays < 7) return t("daysAgo", { days: diffDays });

            return date.toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
            });
        },
        [t],
    );
};

export {
    useDraggable,
    useUser,
    useDataExport,
    useCookieUser,
    useSettings,
    useHasCloudPlan,
    useProjectMemberships,
    useProjectMembership,
    useProjectInvites,
    useProjectCollaborators,
    usePage,
    useDesktop,
    useMediaQuery,
    useIsPhone,
    useIsTouch,
    useKeyboardInset,
    useViewportBottomInset,
    usePagePanLock,
    useDismissOnOutsidePress,
    useCachedProjects,
    useCachedProjectInfo,
    useProjectIdFromUrl,
    useDesktopBridgeAuth,
    useFormatTimestamp,
};
