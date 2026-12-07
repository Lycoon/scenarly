"use client";

import type { ReactNode } from "react";
import styles from "./SegmentedSwap.module.css";

export interface SegmentedOption<T extends string> {
    id: T;
    label: ReactNode;
    ariaLabel?: string;
    disabled?: boolean;
}

interface SegmentedSwapProps<T extends string> {
    options: ReadonlyArray<SegmentedOption<T>>;
    value: T;
    onChange: (next: T) => void;
    ariaLabel: string;
}

/** Inline segmented radio bar for mutually exclusive choices. */
function SegmentedSwap<T extends string>({
    options,
    value,
    onChange,
    ariaLabel,
}: SegmentedSwapProps<T>) {
    return (
        <div className={styles.toggle} role="radiogroup" aria-label={ariaLabel}>
            {options.map((opt) => {
                const active = value === opt.id;
                return (
                    <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-label={opt.ariaLabel}
                        disabled={opt.disabled}
                        onClick={() => onChange(opt.id)}
                        className={`${styles.btn} ${active ? styles.btnActive : ""}`}
                    >
                        {opt.label}
                    </button>
                );
            })}
        </div>
    );
}

export default SegmentedSwap;
