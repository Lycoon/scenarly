"use client";

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import debounce from "debounce";

import { ProjectContext } from "@src/context/ProjectContext";
import { UserContext } from "@src/context/UserContext";
import { DashboardContext } from "@src/context/DashboardContext";
import { useCookieUser, useHasCloudPlan, useProjectIdFromUrl } from "@src/lib/utils/hooks";
import { useDashboardMenu } from "@components/dashboard/useDashboardMenu";
import { editProject } from "@src/lib/utils/requests";
import { useAppNavigation } from "@src/lib/utils/navigation";
import { APP_TITLE } from "@src/lib/utils/constants";
import { recordReviewProjectExitAndMaybePrompt, recordReviewProjectOpen } from "@src/lib/utils/store-review";

/**
 * State and actions the desktop bar ([ProjectNavbar]) and the phone bar
 * ([ProjectNavbarMobile]) both need: the project title (with its debounced
 * persistence), whether the project is local-only / cloud-uploadable, the shared
 * dashboard menu, and the back/sign-out actions. Owning it in one hook keeps the
 * two layouts free of duplicated effects and guarantees they stay in sync.
 */
export const useProjectNavbar = () => {
    const {
        openDashboard,
        closeDashboard,
        isOpen: isDashboardOpen,
        mobileMenuOpen,
        setMobileMenuOpen,
        swapDrawerScreen,
    } = useContext(DashboardContext);
    const { project: membership, setProjectTitle: setContextTitle, isReadOnly, cloudLock } = useContext(ProjectContext);
    const userCtx = useContext(UserContext);
    const { hasCloudPlan } = useHasCloudPlan();
    const { user } = useCookieUser();
    const projectId = useProjectIdFromUrl();
    const { structure: dashboardMenu } = useDashboardMenu();
    const { goToProjects } = useAppNavigation();

    const [projectTitle, setProjectTitle] = useState<string>("");
    const [isLocalOnly, setIsLocalOnly] = useState<boolean | null>(null);
    const isLocalEdit = useRef(false);
    const projectOpenedAtRef = useRef<number | null>(null);

    const isInProject = !!projectId;
    const canUploadToCloud = !membership && !!user && hasCloudPlan && !!projectId && isLocalOnly === true;

    const deferredTitleUpdate = useMemo(
        () =>
            debounce(async (projectId: string, newTitle: string) => {
                const { isLocalOnlyProject, updateCachedProject } =
                    await import("@src/lib/persistence/storage-provider/local-persistence");
                if (await isLocalOnlyProject(projectId)) {
                    await updateCachedProject(projectId, { title: newTitle });
                } else {
                    await editProject(projectId, { title: newTitle });
                    await updateCachedProject(projectId, { title: newTitle });
                }
            }, 1000),
        [],
    );

    // Resolve whether the open project lives only on this device (drives the
    // cloud-upload affordance and the local-project status glyph).
    useEffect(() => {
        if (!projectId) {
            setIsLocalOnly(null);
            return;
        }
        let cancelled = false;
        (async () => {
            const { isLocalOnlyProject, cachedProjectExists } =
                await import("@src/lib/persistence/storage-provider/local-persistence");
            const exists = await cachedProjectExists(projectId);
            const local = exists ? await isLocalOnlyProject(projectId) : false;
            if (!cancelled) setIsLocalOnly(local);
        })();
        return () => {
            cancelled = true;
        };
    }, [projectId, membership]);

    // Load the project title from membership (cloud) or local storage.
    useEffect(() => {
        if (membership && !isLocalEdit.current) {
            setProjectTitle(membership.project.title);
            return;
        }

        if (projectId && !membership) {
            const loadLocalTitle = async () => {
                const { isCachedProject, getCachedProject } =
                    await import("@src/lib/persistence/storage-provider/local-persistence");
                if (await isCachedProject(projectId)) {
                    const cachedProject = await getCachedProject(projectId);
                    if (cachedProject && !isLocalEdit.current) {
                        setProjectTitle(cachedProject.title);
                    }
                }
            };
            loadLocalTitle();
        }
    }, [membership, projectId]);

    // Mirror the project title into the browser tab, and put the app title back
    // when the project closes. Opening/leaving a project only rewrites the query
    // string (see [useAppNavigation]), so Next never re-applies the route
    // metadata and the tab would otherwise keep the last project's name on the
    // projects list.
    useEffect(() => {
        if (!projectTitle || !isInProject) return;
        document.title = projectTitle;
        return () => {
            document.title = APP_TITLE;
        };
    }, [projectTitle, isInProject]);

    const onTitleChange = (value: string) => {
        // A viewer, or anyone in a project whose owner lost Cloud: the server
        // would refuse the rename, and the title would differ here alone.
        if (!projectId || isReadOnly) return;
        isLocalEdit.current = true;
        setProjectTitle(value);
        setContextTitle(value);
        deferredTitleUpdate(projectId, value);
    };
    const onTitleBlur = () => {
        isLocalEdit.current = false;
    };

    // Return to the projects list by dropping the ?projectId param. The projects
    // page reads it via useSearchParams, so replacing the URL swaps the view back.
    //
    // Close the phone drawers on the way out — both sit *below* the navbar (see
    // [ProjectNavbarMobileMenu.module.css] and the dashboard's phone block), so
    // the back arrow stays tappable while one of them is open, and neither
    // survives the swap cleanly. The dashboard is rendered again by the projects
    // list from this same context, so it simply stays on screen, now settings for
    // a project that is no longer open; the burger menu unmounts with this navbar
    // but keeps its open flag, which would reopen it on the next project. Closing
    // before navigating is what the other exits already do (see [DangerZone]).
    // Track when a project session starts so Back to projects can count qualifying
    // sessions toward the native mobile review prompt (no-op off native mobile).
    useEffect(() => {
        if (!projectId) {
            projectOpenedAtRef.current = null;
            return;
        }
        const now = Date.now();
        projectOpenedAtRef.current = now;
        recordReviewProjectOpen(now);
    }, [projectId]);

    const backToProjects = () => {
        const openedAt = projectOpenedAtRef.current;
        projectOpenedAtRef.current = null;
        const sessionDurationMs = openedAt !== null ? Date.now() - openedAt : 0;

        closeDashboard();
        setMobileMenuOpen(false);
        goToProjects();
        recordReviewProjectExitAndMaybePrompt({
            sessionDurationMs,
            isReadOnly: isReadOnly || !!cloudLock,
        });
    };

    // After a sign-out confirmed in the burger menu ([DashboardNavList] runs the
    // shared flow), close the menu and land on the home/landing screen.
    const onSignedOut = () => {
        setMobileMenuOpen(false);
        goToProjects();
    };

    return {
        openDashboard,
        closeDashboard,
        isDashboardOpen,
        mobileMenuOpen,
        setMobileMenuOpen,
        swapDrawerScreen,
        membership,
        userCtx,
        hasCloudPlan,
        user,
        projectId,
        isInProject,
        canUploadToCloud,
        dashboardMenu,
        projectTitle,
        onTitleChange,
        onTitleBlur,
        backToProjects,
        onSignedOut,
    };
};
