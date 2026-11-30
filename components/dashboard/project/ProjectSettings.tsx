"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { editProject } from "@src/lib/utils/requests";
import { useContext, useEffect, useState } from "react";
import { useProjectMembership, useCachedProjectInfo, useProjectIdFromUrl } from "@src/lib/utils/hooks";
import { savePosterFromFile } from "@src/lib/posters/poster-store";
import { usePosterUrl } from "@src/lib/posters/use-poster-url";
import { ProjectContext } from "@src/context/ProjectContext";
import UploadButton from "@components/projects/UploadButton";
import DangerZone from "./DangerZone";
import { DangerZoneBack, DangerZoneOpen } from "../DangerZoneToggle";
import { Save } from "lucide-react";
import form from "./../../utils/Form.module.css";
import styles from "./ProjectSettings.module.css";

const ProjectSettings = ({ dangerOpen, onDangerToggle }: { dangerOpen: boolean; onDangerToggle: () => void }) => {
    const t = useTranslations("projectSettings");
    const { membership, mutate, isLocalOnly } = useProjectMembership();
    const {
        setProjectTitle: setContextTitle,
        setProjectAuthor: setContextAuthor,
        isReadOnly,
    } = useContext(ProjectContext);
    const projectId = useProjectIdFromUrl();
    const {
        title: localTitle,
        description: localDescription,
        author: localAuthor,
        isLoading: localLoading,
    } = useCachedProjectInfo(projectId);

    const [isDirty, setDirty] = useState<boolean>(false);
    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);

    // The saved poster comes from the local store (works offline and for
    // local-only projects); a freshly picked file previews over it until saved.
    const savedPosterUrl = usePosterUrl(projectId);
    const previewUrl = filePreviewUrl ?? savedPosterUrl;

    // Get project data from membership or local info
    const projectTitle = membership?.project.title || localTitle;
    const projectDescription = membership?.project.description || localDescription;
    const projectAuthor = membership?.project.author || localAuthor;

    useEffect(() => {
        if (!selectedFile) {
            setFilePreviewUrl(null);
            return;
        }
        const objectUrl = URL.createObjectURL(selectedFile);
        setDirty(true);
        setFilePreviewUrl(objectUrl);
        return () => URL.revokeObjectURL(objectUrl);
    }, [selectedFile]);

    const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();

        if (!projectId) return;
        setLoading(true);
        setDirty(false);

        const target = e.target as typeof e.target & {
            title: { value: string };
            description: { value: string };
            author: { value: string };
        };
        const newTitle = target.title.value;
        const newDescription = target.description.value;
        const newAuthor = target.author.value;

        // Always persist locally
        try {
            const { updateCachedProject } = await import("@src/lib/persistence/storage-provider/local-persistence");
            await updateCachedProject(projectId, { title: newTitle, description: newDescription, author: newAuthor });
        } catch (error) {
            console.error("[ProjectSettings] Failed to save local project:", error);
        }

        // The poster is stored locally first and mirrored to the cloud from
        // there, so this works the same for local-only, cloud and offline projects.
        if (selectedFile) {
            try {
                await savePosterFromFile(projectId, selectedFile);
                setSelectedFile(null);
            } catch (error) {
                console.error("[ProjectSettings] Failed to save poster:", error);
            }
        }

        if (!isLocalOnly && membership) {
            // Also save to remote API
            await editProject(membership.project.id, {
                title: newTitle,
                description: newDescription,
                author: newAuthor,
            });
        }

        // Sync title/author to Yjs metadata (updates title page editor)
        setContextTitle(newTitle);
        setContextAuthor(newAuthor);
        // Revalidate SWR so navbar and browser tab update via updateProject()
        mutate();

        setLoading(false);
    };

    if (!isLocalOnly && !membership) return null;
    // Wait for local project info to load before rendering the form
    if (isLocalOnly && localLoading) return null;

    if (dangerOpen) {
        return (
            <div className={styles.dangerView}>
                <DangerZoneBack onClick={onDangerToggle} />
                <DangerZone
                    projectId={projectId}
                    projectTitle={projectTitle ?? ""}
                    isLocalOnly={isLocalOnly}
                    isOpen={true}
                />
            </div>
        );
    }

    return (
        <form key={projectTitle} onSubmit={handleSave} className={styles.settingsForm}>
            {/* Title */}
            <div className={styles.formGroup}>
                <label className={form.label}>{t("titleLabel")}</label>
                <input
                    name="title"
                    type="text"
                    defaultValue={projectTitle}
                    onChange={() => setDirty(true)}
                    className={styles.input}
                    placeholder={t("titlePlaceholder")}
                />
            </div>

            {/* Author */}
            <div className={styles.formGroup}>
                <label className={form.label}>{t("authorLabel")}</label>
                <input
                    name="author"
                    type="text"
                    defaultValue={projectAuthor ?? ""}
                    onChange={() => setDirty(true)}
                    className={styles.input}
                    placeholder={t("authorPlaceholder")}
                />
            </div>

            {/* Description */}
            <div className={styles.formGroup}>
                <label className={form.label}>{t("descriptionLabel")}</label>
                <textarea
                    name="description"
                    defaultValue={projectDescription ?? ""}
                    onChange={() => setDirty(true)}
                    className={styles.textarea}
                    placeholder={t("descriptionPlaceholder")}
                />
            </div>

            {/* Poster */}
            <div className={styles.formGroup}>
                <label className={form.label}>{t("posterLabel")}</label>
                <div className={styles.posterUploadArea}>
                    <div className={styles.posterPreview}>
                        {previewUrl ? (
                            <Image src={previewUrl} alt="Preview" width={120} height={180} />
                        ) : (
                            <div className={styles.posterPlaceholder}>{t("noPoster")}</div>
                        )}
                    </div>
                    <div className={styles.uploadControls}>
                        <p className={styles.helpText}>{t("posterHelp")}</p>
                        <UploadButton setSelectedFile={setSelectedFile} selectedFile={selectedFile} />
                    </div>
                </div>
            </div>

            <div className={styles.formActions}>
                <DangerZoneOpen label={t("dangerZoneTitle")} onClick={onDangerToggle} />
                <button type="submit" className={`${styles.formBtn}`} disabled={loading || !isDirty || isReadOnly}>
                    <Save size={18} />
                    {t("saveChanges")}
                </button>
            </div>
        </form>
    );
};

export default ProjectSettings;
