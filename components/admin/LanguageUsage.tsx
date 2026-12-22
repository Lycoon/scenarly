"use client";

import useSWR from "swr";
import styles from "./BuildUsage.module.css";

type Row = { language: string | null; users: number };
type Stats = { usersByLanguage: Row[] };

const displayNames = new Intl.DisplayNames(["en"], { type: "language" });

const languageLabel = (language: string) => {
    try {
        return displayNames.of(language) ?? language;
    } catch {
        return language;
    }
};

const share = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "–");

/** Most users first; those who never picked a language last. */
const byUsersDesc = (a: Row, b: Row) =>
    Number(a.language === null) - Number(b.language === null) || b.users - a.users;

/**
 * Registered users per UI language, as saved in their settings when they pick
 * one. Shares the /api/admin/stats request with StatsCards.
 */
export default function LanguageUsage() {
    const { data, error, isLoading } = useSWR<Stats>("/api/admin/stats");

    const rows = [...(data?.usersByLanguage ?? [])].sort(byUsersDesc);
    const total = rows.reduce((sum, row) => sum + row.users, 0);

    const status = isLoading ? (
        <div className={styles.emptyRow}>Loading…</div>
    ) : error ? (
        <div className={`${styles.emptyRow} ${styles.error}`}>Failed to load languages.</div>
    ) : rows.length === 0 ? (
        <div className={styles.emptyRow}>No users yet.</div>
    ) : null;

    return (
        <section className={styles.card}>
            <div className={styles.header}>
                <div>
                    <h2 className={styles.cardTitle}>Languages</h2>
                    <span className={styles.hint}>
                        Registered users by the UI language saved in their settings. Users who never picked one see
                        English.
                    </span>
                </div>
            </div>

            <div className={styles.table}>
                <div className={`${styles.tableRow} ${styles.platformRow} ${styles.tableHeader}`}>
                    <span>Language</span>
                    <span className={styles.number}>Users</span>
                    <span className={styles.number}>Share</span>
                </div>
                {status}
                {!status &&
                    rows.map((row) => (
                        <div key={row.language ?? ""} className={`${styles.tableRow} ${styles.platformRow}`}>
                            <span className={row.language === null ? styles.muted : undefined}>
                                {row.language === null ? "Never picked (English)" : languageLabel(row.language)}
                            </span>
                            <span className={styles.number}>{row.users.toLocaleString()}</span>
                            <span className={`${styles.number} ${styles.muted}`}>{share(row.users, total)}</span>
                        </div>
                    ))}
            </div>
        </section>
    );
}
