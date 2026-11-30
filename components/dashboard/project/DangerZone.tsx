"use client";

import { deleteProject, kickCollaborator, transferProjectOwnership } from "@src/lib/utils/requests";
import { useCookieUser, useProjectCollaborators, useProjectMembership } from "@src/lib/utils/hooks";
import { useAppNavigation } from "@src/lib/utils/navigation";
import { useContext, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { DashboardContext } from "@src/context/DashboardContext";
import { ProjectRole } from "@src/generated/client/browser";
import { ApiResponse } from "@src/lib/utils/api-utils";
import { LogOut, Trash2, UserRoundCog } from "lucide-react";
import { useTranslations } from "next-intl";

import styles from "./DangerZone.module.css";
import modal from "../../utils/ModalBtn.module.css";
import form from "../../utils/Form.module.css";
import collaborators from "./CollaboratorsSettings.module.css";
import shared from "./ProjectSettings.module.css";

interface DangerZoneProps {
    projectId: string | null;
    projectTitle: string;
    isLocalOnly: boolean;
    isOpen: boolean;
}

const DangerZone = ({ projectId, projectTitle, isLocalOnly, isOpen }: DangerZoneProps) => {
    const { membership, mutate: mutateMembership } = useProjectMembership();
    const { closeDashboard } = useContext(DashboardContext);
    const { goToProjects } = useAppNavigation();
    const { user } = useCookieUser();
    const [showDeleteDialog, setShowDeleteDialog] = useState(false);
    const [showTransferDialog, setShowTransferDialog] = useState(false);
    const [transferTargetId, setTransferTargetId] = useState("");
    const [transferError, setTransferError] = useState<string | null>(null);
    const [transferLoading, setTransferLoading] = useState(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [deleteConfirmInput, setDeleteConfirmInput] = useState("");
    const [loading, setLoading] = useState(false);
    const [showLeaveDialog, setShowLeaveDialog] = useState(false);
    const [leaveError, setLeaveError] = useState<string | null>(null);
    const [leaveLoading, setLeaveLoading] = useState(false);
    const t = useTranslations("dangerZone");
    const tCommon = useTranslations("common");

    const isOwner = membership?.role === ProjectRole.OWNER;
    // Only the owner can delete a cloud project (the API refuses anyone else).
    // Every other member gets "Leave project" in its place: removing the project
    // from their own list is what they mean when they reach for it here.
    const canDelete = isLocalOnly || isOwner;
    const canLeave = !isLocalOnly && !!membership && !isOwner;
    // Only fetched while the transfer row can actually be used — the danger zone
    // stays mounted behind the other dashboard panels.
    const { collaborators: members, mutate: mutateCollaborators } = useProjectCollaborators(
        isOpen && !isLocalOnly && isOwner ? membership?.project.id : undefined,
    );

    // Everyone but the current owner is a candidate for the handover.
    const candidates = useMemo(
        () => members.filter((m) => m.role !== ProjectRole.OWNER && m.user.id !== user?.id),
        [members, user?.id],
    );

    // Default to the first candidate, and drop a selection that disappeared
    // (member kicked or list refreshed while the modal was open).
    useEffect(() => {
        if (candidates.length === 0) {
            setTransferTargetId("");
        } else if (!candidates.some((c) => c.user.id === transferTargetId)) {
            setTransferTargetId(candidates[0].user.id);
        }
    }, [candidates, transferTargetId]);

    if (!projectId || !isOpen) return null;

    // The owner aside, everyone listed loses access along with the project.
    const othersCount = members.filter((m) => m.user.id !== user?.id).length;

    // The project's name is typed out before the delete button unlocks, like the
    // phrase for account deletion (ProfileSettings): a click alone is too easy
    // for something this final, and the name makes sure it's the right project.
    const confirmName = projectTitle.trim();
    const deleteConfirmed = confirmName !== "" && deleteConfirmInput.trim() === confirmName;

    const closeDeleteDialog = () => {
        setShowDeleteDialog(false);
        setDeleteConfirmInput("");
        setDeleteError(null);
    };

    const handleDeleteProject = async () => {
        setLoading(true);
        setDeleteError(null);
        try {
            if (isLocalOnly) {
                const { deleteCachedProject } = await import("@src/lib/persistence/storage-provider/local-persistence");
                await deleteCachedProject(projectId);
                closeDashboard();
                goToProjects();
            } else if (membership) {
                const res = await deleteProject(membership.project.id);
                if (res.ok) {
                    // Also clean up local copy
                    const { deleteCachedProject } =
                        await import("@src/lib/persistence/storage-provider/local-persistence");
                    await deleteCachedProject(projectId);
                    closeDashboard();
                    goToProjects();
                } else {
                    setDeleteError(t("deleteFailed"));
                }
            }
        } catch {
            setDeleteError(t("deleteFailed"));
        } finally {
            setLoading(false);
        }
    };

    const closeLeaveDialog = () => {
        setShowLeaveDialog(false);
        setLeaveError(null);
    };

    const handleLeaveProject = async () => {
        if (!membership || !user) return;

        setLeaveLoading(true);
        setLeaveError(null);
        try {
            const res = await kickCollaborator(membership.project.id, user.id);
            if (res.ok) {
                // Same as leaving from the collaborators panel: the server has
                // blacklisted us on the WS, and the 4003 close it sends surfaces
                // ProjectUnavailableDialog, which offers to keep a local copy.
                // Close the dashboard so nothing covers it.
                setShowLeaveDialog(false);
                closeDashboard();
            } else {
                setLeaveError(t("leaveFailed"));
            }
        } catch {
            setLeaveError(t("leaveFailed"));
        } finally {
            setLeaveLoading(false);
        }
    };

    const closeTransferDialog = () => {
        setShowTransferDialog(false);
        setTransferError(null);
    };

    const handleTransferOwnership = async () => {
        if (!membership || !transferTargetId) return;

        setTransferLoading(true);
        setTransferError(null);
        try {
            const res = await transferProjectOwnership(membership.project.id, transferTargetId);
            if (res.ok) {
                // The caller is now an editor: refresh the membership so the danger
                // zone and every role-gated control drop to the new permissions, and
                // the member list so the collaborators panel shows the new owner.
                mutateMembership();
                mutateCollaborators();
                closeTransferDialog();
            } else {
                const data = (await res.json().catch(() => null)) as ApiResponse | null;
                setTransferError(
                    res.status === 402
                        ? t("transferCloudRequired")
                        : res.status === 507
                          ? t("transferStorageFull")
                          : data?.message || t("transferFailed"),
                );
            }
        } catch {
            setTransferError(t("transferFailed"));
        } finally {
            setTransferLoading(false);
        }
    };

    return (
        <>
            <div className={styles.dangerContainer}>
                {/* Transfer Ownership - only for remote projects, and only the owner has one to give */}
                {!isLocalOnly && membership && isOwner && (
                    <div className={styles.dangerItem}>
                        <div>
                            <p className={`${form.label} ${styles.dangerLabel}`}>{t("transferOwnership")}</p>
                            <p className={styles.dangerDescription}>{t("transferDesc")}</p>
                        </div>
                        <button className={styles.dangerBtn} onClick={() => setShowTransferDialog(true)}>
                            {t("transferBtn")}
                        </button>
                    </div>
                )}

                {/* Leave Project - every cloud member but the owner */}
                {canLeave && (
                    <div className={styles.dangerItem}>
                        <div>
                            <p className={`${form.label} ${styles.dangerLabel}`}>{t("leaveProject")}</p>
                            <p className={styles.dangerDescription}>{t("leaveDesc")}</p>
                        </div>
                        <button className={styles.dangerBtn} onClick={() => setShowLeaveDialog(true)}>
                            {t("leaveBtn")}
                        </button>
                    </div>
                )}

                {/* Delete Project - the owner of a cloud project, or anyone for a local one */}
                {canDelete && (
                    <div className={styles.dangerItem}>
                        <div>
                            <p className={`${form.label} ${styles.dangerLabel}`}>{t("deleteProject")}</p>
                            <p className={styles.dangerDescription}>
                                {isLocalOnly ? t("deleteLocalDesc") : t("deleteCloudDesc")}
                            </p>
                        </div>
                        <button className={styles.dangerBtn} onClick={() => setShowDeleteDialog(true)}>
                            {t("deleteBtn")}
                        </button>
                    </div>
                )}
            </div>

            {/* Ownership transfer dialog. This and the delete dialog are portaled to <body>
                like the dashboard's other confirm dialogs, so the overlay isn't confined
                to .modal (see DashboardSidebar). */}
            {showTransferDialog &&
                createPortal(
                    <div className={styles.overlay}>
                        <div className={styles.modal}>
                            <h2 className={styles.modalTitle}>{t("transferModalTitle")}</h2>
                            <p className={styles.modalDescription}>{t("transferModalDesc")}</p>

                            {candidates.length === 0 ? (
                                <p className={styles.modalDescription}>{t("transferNoCandidates")}</p>
                            ) : (
                                <>
                                    <label htmlFor="transfer-new-owner" className={form.label}>
                                        {t("transferSelectLabel")}
                                    </label>
                                    <select
                                        id="transfer-new-owner"
                                        className={`${collaborators.roleSelect} ${styles.modalSelect}`}
                                        value={transferTargetId}
                                        onChange={(e) => setTransferTargetId(e.target.value)}
                                        disabled={transferLoading}
                                    >
                                        {candidates.map((c) => (
                                            <option key={c.user.id} value={c.user.id}>
                                                {c.user.email}
                                            </option>
                                        ))}
                                    </select>
                                </>
                            )}

                            {transferError && <p className={styles.modalError}>{transferError}</p>}

                            <div className={styles.modalActions}>
                                {candidates.length > 0 && (
                                    <button
                                        className={`${modal.modalBtn} ${modal.modalBtnDanger}`}
                                        onClick={handleTransferOwnership}
                                        disabled={transferLoading || !transferTargetId}
                                    >
                                        <UserRoundCog size={16} color="#ffffff" />
                                        {transferLoading ? t("transferring") : t("confirmTransferBtn")}
                                    </button>
                                )}
                                <button
                                    className={`${modal.modalBtn} ${modal.modalBtnCancel}`}
                                    onClick={closeTransferDialog}
                                    disabled={transferLoading}
                                >
                                    {tCommon("cancel")}
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}

            {/* Delete confirmation dialog */}
            {showDeleteDialog &&
                createPortal(
                    <div className={styles.overlay}>
                        <div className={styles.modal}>
                            <h2 className={styles.modalTitle}>{t("modalTitle")}</h2>
                            <p className={styles.modalDescription}>
                                {isLocalOnly
                                    ? t("modalLocalDesc", { title: projectTitle })
                                    : t("modalCloudDesc", { title: projectTitle })}
                            </p>
                            {!isLocalOnly && othersCount > 0 && (
                                <p className={styles.modalDescription}>
                                    {t("modalCloudMembers", { count: othersCount })}
                                </p>
                            )}
                            <label
                                htmlFor="delete-project-confirm"
                                className={styles.modalDescription}
                                style={{ display: "block" }}
                            >
                                {t("deleteConfirmLabel")}
                                <strong style={{ display: "block", marginTop: 6 }}>{confirmName}</strong>
                            </label>
                            <input
                                id="delete-project-confirm"
                                type="text"
                                className={`${shared.input} ${styles.modalInput}`}
                                value={deleteConfirmInput}
                                onChange={(e) => setDeleteConfirmInput(e.target.value)}
                                autoComplete="off"
                                disabled={loading}
                            />
                            {deleteError && <p className={styles.modalError}>{deleteError}</p>}
                            <div className={`${styles.modalActions} ${styles.modalActionsRow}`}>
                                <button
                                    className={`${modal.modalBtn} ${modal.modalBtnCancel}`}
                                    onClick={closeDeleteDialog}
                                    disabled={loading}
                                >
                                    {tCommon("cancel")}
                                </button>
                                <button
                                    className={`${modal.modalBtn} ${modal.modalBtnDanger}`}
                                    onClick={handleDeleteProject}
                                    disabled={loading || !deleteConfirmed}
                                >
                                    <Trash2 size={16} color="#ffffff" />
                                    {loading ? t("deleting") : t("deleteBtn")}
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}

            {/* Leave confirmation dialog */}
            {showLeaveDialog &&
                createPortal(
                    <div className={styles.overlay}>
                        <div className={styles.modal}>
                            <h2 className={styles.modalTitle}>{t("leaveModalTitle")}</h2>
                            <p className={styles.modalDescription}>{t("leaveModalDesc", { title: projectTitle })}</p>
                            {leaveError && <p className={styles.modalError}>{leaveError}</p>}
                            <div className={styles.modalActions}>
                                <button
                                    className={`${modal.modalBtn} ${modal.modalBtnDanger}`}
                                    onClick={handleLeaveProject}
                                    disabled={leaveLoading}
                                >
                                    <LogOut size={16} color="#ffffff" />
                                    {leaveLoading ? t("leaving") : t("confirmLeaveBtn")}
                                </button>
                                <button
                                    className={`${modal.modalBtn} ${modal.modalBtnCancel}`}
                                    onClick={closeLeaveDialog}
                                    disabled={leaveLoading}
                                >
                                    {tCommon("cancel")}
                                </button>
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}
        </>
    );
};

export default DangerZone;
