"use client";

import { ReactNode, useContext } from "react";
import { DashboardContext } from "@src/context/DashboardContext";
import { useTranslations } from "next-intl";

import styles from "./DashboardModal.module.css";
import DashboardNavList from "./DashboardNavList";

export type Category =
    | "General"
    | "Layout"
    | "Production"
    | "Export"
    | "Storage"
    | "Collaborators"
    | "Profile"
    | "Subscription"
    | "Settings"
    | "Keybinds"
    | "Appearance"
    | "Language"
    | "Auth"
    | "Help"
    | "About";

export interface MenuItem {
    id: Category;
    label: string;
    icon: ReactNode;
}

export interface MenuSection {
    group: string;
    items: MenuItem[];
}

interface SidebarMenuProps {
    structure: MenuSection[];
    activeTab: Category;
    onTabChange: (id: Category) => void;
}

const SidebarMenu = ({ structure, activeTab, onTabChange }: SidebarMenuProps) => {
    const { closeDashboard } = useContext(DashboardContext);
    const t = useTranslations("sidebar");

    return (
        <aside className={styles.sidebar}>
            <div className={styles.sidebarHeader}>
                <h2 className={styles.sidebarTitle}>{t("title")}</h2>
            </div>
            <DashboardNavList
                structure={structure}
                activeTab={activeTab}
                onSelect={onTabChange}
                onSignedOut={closeDashboard}
            />
        </aside>
    );
};

export default SidebarMenu;
