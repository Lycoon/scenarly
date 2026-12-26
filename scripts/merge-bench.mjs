#!/usr/bin/env node
/**
 * Merge multiple bench-results.json files into one.
 * Usage: node scripts/merge-bench.mjs <file1> [file2 ...] > merged.json
 * Later files overwrite keys from earlier ones (last-writer-wins per group key).
 * Preserves per-browser metadata when present.
 */

import { readFileSync } from "node:fs";

const files = process.argv.slice(2);
if (files.length < 1) {
    console.error("Usage: merge-bench.mjs <file1> [file2 ...]");
    process.exit(1);
}

const merged = {
    generated: new Date().toISOString(),
    meta: null,
    metaByBrowser: {},
    grouped: {},
};

for (const file of files) {
    const data = JSON.parse(readFileSync(file, "utf-8"));
    Object.assign(merged.grouped, data.grouped);

    if (data.meta) {
        if (!merged.meta) merged.meta = data.meta;
        const browsers = new Set(
            Object.values(data.grouped ?? {})
                .flat()
                .map((entry) => entry?.browser)
                .filter(Boolean),
        );
        for (const browser of browsers) {
            merged.metaByBrowser[browser] = data.meta;
        }
    }
    if (data.metaByBrowser && typeof data.metaByBrowser === "object") {
        Object.assign(merged.metaByBrowser, data.metaByBrowser);
    }
}

console.log(JSON.stringify(merged, null, 2));
