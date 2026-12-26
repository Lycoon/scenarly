"use client";

import { Category } from "@components/dashboard/DashboardSidebar";
import { createContext, ReactNode, useCallback, useMemo, useState } from "react";

export type DashboardContextType = {
    isOpen: boolean;
    activeTab: Category;
    /** Section key to unfold once when opening or switching to a tab (e.g. `"fonts"` in Language). */
    targetSection: string | null;
    openDashboard: (tab?: Category, opts?: { fromMenu?: boolean; section?: string; direct?: boolean }) => void;
    closeDashboard: () => void;
    setActiveTab: (tab: Category, opts?: { section?: string }) => void;
    /**
     * Phone: whether the open dashboard was launched from the navbar burger menu.
     * When true the dashboard shows a back arrow that returns to that menu (the
     * "mobile dashboard") instead of just closing.
     */
    openedFromMenu: boolean;
    /**
     * Phone: whether the open dashboard targeted a specific section directly
     * (without a burger menu behind it), so it opens straight onto content
     * while the back arrow still returns to the dashboard's own sections list.
     */
    openedDirect: boolean;
    /**
     * Phone: the navbar burger menu's open state, lifted here so the dashboard's
     * back arrow can reopen the menu it was launched from. Owned by
     * [ProjectNavbarMobile]'s burger, read by both it and [DashboardModal].
     */
    mobileMenuOpen: boolean;
    setMobileMenuOpen: (value: boolean) => void;
    /**
     * Phone: on a project the burger menu *is* the dashboard's sections list, and
     * it occupies the exact same drawer rect as the dashboard itself. Picking a
     * section closes the one and opens the other, and doing both halves in a single
     * action puts them in the same commit — so the outgoing drawer's slide-out and
     * the incoming one's slide-in play together as one swipe instead of in
     * sequence. The home dashboard replays the same slide on its own screen change
     * (see [DashboardModal]), so switching sections looks the same in both places.
     */
    swapDrawerScreen: (to: "dashboard" | "menu", tab?: Category) => void;
};

const contextDefaults: DashboardContextType = {
    isOpen: false,
    activeTab: "General",
    targetSection: null,
    openDashboard: () => {},
    closeDashboard: () => {},
    setActiveTab: () => {},
    openedFromMenu: false,
    openedDirect: false,
    mobileMenuOpen: false,
    setMobileMenuOpen: () => {},
    swapDrawerScreen: () => {},
};

export function DashboardContextProvider({ children }: { children: ReactNode }) {
    const [isOpen, setIsOpen] = useState<boolean>(false);
    const [activeTab, setActiveTabState] = useState<Category>("General");
    const [targetSection, setTargetSection] = useState<string | null>(null);
    const [openedFromMenu, setOpenedFromMenu] = useState<boolean>(false);
    const [openedDirect, setOpenedDirect] = useState<boolean>(false);
    const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

    const setActiveTab = useCallback((tab: Category, opts?: { section?: string }) => {
        setActiveTabState(tab);
        setTargetSection(opts?.section ?? null);
    }, []);

    const openDashboard = useCallback(
        (tab?: Category, opts?: { fromMenu?: boolean; section?: string; direct?: boolean }) => {
            if (tab) {
                setActiveTabState(tab);
            }
            setTargetSection(opts?.section ?? null);
            setOpenedFromMenu(!!opts?.fromMenu);
            setOpenedDirect(!!opts?.direct);
            setIsOpen(true);
        },
        []
    );

    const closeDashboard = useCallback(() => {
        setIsOpen(false);
        setTargetSection(null);
    }, []);

    // Both halves of the swap in one action so they land in the same commit: the
    // drawer that leaves starts sliding out on the very frame the one that arrives
    // starts sliding in, which is what makes the pair read as a single swipe.
    const swapDrawerScreen = useCallback((to: "dashboard" | "menu", tab?: Category) => {
        if (to === "dashboard") {
            if (tab) setActiveTabState(tab);
            setTargetSection(null);
            setOpenedFromMenu(true);
            setOpenedDirect(false);
            setMobileMenuOpen(false);
            setIsOpen(true);
        } else {
            setIsOpen(false);
            setTargetSection(null);
            setMobileMenuOpen(true);
        }
    }, []);

    const value = useMemo(
        () => ({
            isOpen,
            activeTab,
            targetSection,
            openDashboard,
            closeDashboard,
            setActiveTab,
            openedFromMenu,
            openedDirect,
            mobileMenuOpen,
            setMobileMenuOpen,
            swapDrawerScreen,
        }),
        [
            isOpen,
            activeTab,
            targetSection,
            openDashboard,
            closeDashboard,
            setActiveTab,
            openedFromMenu,
            openedDirect,
            mobileMenuOpen,
            swapDrawerScreen,
        ]
    );

    return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}

export const DashboardContext = createContext<DashboardContextType>(contextDefaults);
