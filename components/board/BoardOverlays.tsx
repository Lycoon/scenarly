"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Eye, Link, Minus, MoveDiagonal2, Plus, Scissors, Square } from "lucide-react";
import type { CloudLock } from "@src/lib/cloud-lapse";
import styles from "./BoardCanvas.module.css";
import { BoardTool } from "./board-constants";

/** Seconds → `m:ss` for the recording indicator. */
function formatRecordingTime(seconds: number): string {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
}

export const RecordingIndicator = ({
    elapsed,
    onStop,
}: {
    elapsed: number;
    onStop: () => void;
}) => {
    const t = useTranslations("board");
    return (
        <div className={styles.recording_indicator}>
            <span className={styles.recording_dot} />
            <span className={styles.recording_time}>{formatRecordingTime(elapsed)}</span>
            <button className={styles.recording_stop} onClick={onStop}>
                <Square size={12} />
                <span className="unselectable">{t("stopRecording")}</span>
            </button>
        </div>
    );
};

/**
 * Link / cut / resize tools. Touch only: with a pointer the corner node and the
 * link's right-click menu are already precise enough, and the board keeps its
 * uncluttered desktop chrome.
 */
export const BoardToolControls = ({
    tool,
    onSelectTool,
}: {
    tool: BoardTool;
    onSelectTool: (tool: BoardTool) => void;
}) => {
    const t = useTranslations("board");
    const tools: { id: BoardTool; icon: typeof Link; label: string }[] = [
        { id: "link", icon: Link, label: t("linkCards") },
        { id: "cut", icon: Scissors, label: t("cutLinks") },
        { id: "resize", icon: MoveDiagonal2, label: t("resizeCards") },
    ];

    return (
        <div className={styles.tool_controls}>
            {tools.map(({ id, icon: Icon, label }) => (
                <button
                    key={id}
                    type="button"
                    aria-pressed={tool === id}
                    aria-label={label}
                    className={`${styles.tool_btn} ${tool === id ? styles.tool_btn_active : ""}`}
                    onClick={() => onSelectTool(id)}
                >
                    <Icon size={18} />
                </button>
            ))}
        </div>
    );
};

/**
 * What the armed tool is waiting for. The tools are modal and the pressed
 * button is the only other sign of it, so the step being asked for is spelled
 * out until the tool is put down.
 */
export const BoardToolHint = ({
    tool,
    hasLinkSource,
}: {
    tool: BoardTool;
    hasLinkSource: boolean;
}) => {
    const t = useTranslations("board");
    if (tool === "select") return null;

    const hint =
        tool === "cut"
            ? t("cutHint")
            : tool === "resize"
              ? t("resizeHint")
              : hasLinkSource
                ? t("linkHintTarget")
                : t("linkHintSource");

    return <div className={styles.tool_hint}>{hint}</div>;
};

/**
 * Says why nothing on the board responds to editing — the screenplay's
 * view-only pill, with the same wording and look, hanging from the top edge.
 * The row it sits in keeps it clear of the panel handles and zoom controls.
 */
export const BoardReadOnlyBadge = ({ cloudLock }: { cloudLock: CloudLock | null }) => {
    const t = useTranslations("navbar");
    const format = useFormatter();

    const label = cloudLock ? t("cloudLocked") : t("viewOnly");
    const hint = !cloudLock
        ? t("viewOnlyHint")
        : cloudLock.mediaDeletesAt
          ? t("cloudLockedHint", {
                date: format.dateTime(new Date(cloudLock.mediaDeletesAt), { dateStyle: "long" }),
            })
          : t("cloudLockedHintNoDate");

    return (
        <div className={styles.read_only_badge_row}>
            <div className={styles.read_only_badge} title={hint}>
                <Eye size={14} />
                <span>{label}</span>
            </div>
        </div>
    );
};

/** Zoom buttons — hidden on phone, where pinch-to-zoom replaces them. */
export const BoardZoomControls = ({
    scale,
    onZoom,
}: {
    scale: number;
    onZoom: (zoomIn: boolean) => void;
}) => (
    <div className={styles.zoom_controls}>
        <button className={styles.zoom_btn} onClick={() => onZoom(false)}>
            <Minus size={14} />
        </button>
        <span className={styles.zoom_level}>{Math.round(scale * 100)}%</span>
        <button className={styles.zoom_btn} onClick={() => onZoom(true)}>
            <Plus size={14} />
        </button>
    </div>
);
