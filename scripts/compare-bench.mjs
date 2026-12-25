#!/usr/bin/env node
/**
 * Compare two bench-results.json files and output a GitHub Flavored Markdown
 * regression report suitable for $GITHUB_STEP_SUMMARY.
 *
 * Usage: node scripts/compare-bench.mjs [--warn-only] [--same-runner] <baseline.json> <current.json>
 *
 * - Default mode: exits 1 if statistically significant regressions are found.
 * - --warn-only:  exits 0 on regressions and emits GitHub Actions `::warning::`
 *                 annotations to stderr (still exits 1 on invalid arguments/JSON).
 * - --same-runner: notes that baseline and current ran on the same VM per browser.
 */

import { readFileSync } from "node:fs";

const REGRESSION_THRESHOLD = 0.20;
const WARNING_THRESHOLD = 0.10;
const IMPROVEMENT_THRESHOLD = 0.10;
/** Ignore swings smaller than 50 µs — sub-50 µs deltas are dominated by noise. */
const MIN_ABS_DELTA_MS = 0.05;
const MAX_ANNOTATIONS = 20;

// ── CLI parsing ───────────────────────────────────────────────────────────────

const rawArgs = process.argv.slice(2);
const warnOnly = rawArgs.includes("--warn-only");
const sameRunner = rawArgs.includes("--same-runner");
const positional = rawArgs.filter((arg) => arg !== "--warn-only" && arg !== "--same-runner");

const [baselinePath, currentPath] = positional;
if (!baselinePath || !currentPath || positional.length !== 2) {
    console.error("Usage: compare-bench.mjs [--warn-only] [--same-runner] <baseline.json> <current.json>");
    process.exit(1);
}

const baseline = JSON.parse(readFileSync(baselinePath, "utf-8"));
const current = JSON.parse(readFileSync(currentPath, "utf-8"));

// ── Helpers ───────────────────────────────────────────────────────────────────

function flatten(data) {
    const map = new Map();
    for (const [groupKey, entries] of Object.entries(data.grouped ?? {})) {
        for (const entry of entries) {
            map.set(`${groupKey} > ${entry.name}`, entry);
        }
    }
    return map;
}

function isBaselineSuite(suite) {
    return /^baseline\b/i.test(String(suite ?? "").trim());
}

/** 95% CI half-width in milliseconds (matches tinybench `moe`, or derived from `rme`). */
function halfWidthMs(entry) {
    if (!entry) return null;
    if (typeof entry.moeMs === "number" && Number.isFinite(entry.moeMs) && entry.moeMs >= 0) {
        return entry.moeMs;
    }
    if (typeof entry.rme === "number" && Number.isFinite(entry.rme) && entry.rme >= 0 && typeof entry.meanMs === "number") {
        return Math.abs(entry.meanMs) * (entry.rme / 100);
    }
    return null;
}

/**
 * Classify a delta using three guards:
 *  1. relative change crosses threshold
 *  2. absolute change clears MIN_ABS_DELTA_MS
 *  3. change exceeds the combined 95% CI half-width (when RME/MOE is available)
 */
function classify(baseMs, currMs, baseHwMs, currHwMs) {
    if (!Number.isFinite(baseMs) || baseMs <= 0) {
        return { kind: "new", pct: null, deltaMs: null, combinedHwMs: null };
    }
    const deltaMs = currMs - baseMs;
    const pct = deltaMs / baseMs;
    const absDelta = Math.abs(deltaMs);
    const combinedHwMs =
        baseHwMs != null && currHwMs != null ? Math.hypot(baseHwMs, currHwMs) : null;
    const significant = combinedHwMs == null || absDelta > combinedHwMs;

    if (absDelta < MIN_ABS_DELTA_MS) {
        return { kind: "stable", pct, deltaMs, combinedHwMs };
    }
    if (pct >= REGRESSION_THRESHOLD) {
        return { kind: significant ? "regression" : "noisy", pct, deltaMs, combinedHwMs };
    }
    if (pct >= WARNING_THRESHOLD) {
        return { kind: significant ? "warning" : "noisy", pct, deltaMs, combinedHwMs };
    }
    if (pct <= -IMPROVEMENT_THRESHOLD) {
        return { kind: significant ? "improvement" : "noisy", pct, deltaMs, combinedHwMs };
    }
    return { kind: "stable", pct, deltaMs, combinedHwMs };
}

function fmtMs(ms) {
    if (ms == null || !Number.isFinite(ms)) return "—";
    const abs = Math.abs(ms);
    const sign = ms < 0 ? "-" : "";
    return abs < 1 ? `${sign}${(abs * 1000).toFixed(0)} µs` : `${sign}${abs.toFixed(2)} ms`;
}

function fmtSignedMs(ms) {
    if (ms == null || !Number.isFinite(ms)) return "—";
    const sign = ms >= 0 ? "+" : "";
    return `${sign}${fmtMs(ms)}`;
}

function fmtPct(pct) {
    if (pct == null || !Number.isFinite(pct)) return "—";
    const sign = pct >= 0 ? "+" : "";
    return `${sign}${(pct * 100).toFixed(1)}%`;
}

function fmtWithRme(entry) {
    if (!entry) return "—";
    const val = fmtMs(entry.meanMs);
    if (typeof entry.rme === "number" && Number.isFinite(entry.rme)) {
        return `${val} (±${entry.rme.toFixed(1)}%)`;
    }
    return val;
}

function fmtSamples(entry) {
    if (!entry || typeof entry.samples !== "number" || entry.samples <= 0) return "—";
    return String(entry.samples);
}

function mdCell(s) {
    return String(s ?? "")
        .replace(/\|/g, "\\|")
        .replace(/\r?\n/g, " ");
}

function shortSha(sha) {
    return typeof sha === "string" && sha.length >= 7 ? sha.slice(0, 7) : sha ?? "unknown";
}

function escAnnotation(s) {
    return String(s)
        .replace(/%/g, "%25")
        .replace(/\r/g, "%0D")
        .replace(/\n/g, "%0A");
}

function median(values) {
    if (values.length === 0) return null;
    const sorted = values.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// ── Build primary comparisons ─────────────────────────────────────────────────

const baseMap = flatten(baseline);
const currMap = flatten(current);

const rows = [];
for (const [key, curr] of currMap) {
    const base = baseMap.get(key);
    if (!base) {
        rows.push({
            key,
            kind: "new",
            browser: curr.browser,
            suite: curr.suite,
            name: curr.name,
            base: null,
            curr,
            pct: null,
            deltaMs: null,
        });
        continue;
    }
    const { kind, pct, deltaMs } = classify(
        base.meanMs,
        curr.meanMs,
        halfWidthMs(base),
        halfWidthMs(curr),
    );
    rows.push({
        key,
        kind,
        browser: curr.browser,
        suite: curr.suite,
        name: curr.name,
        base,
        curr,
        pct,
        deltaMs,
    });
}

for (const [key, base] of baseMap) {
    if (currMap.has(key)) continue;
    rows.push({
        key,
        kind: "removed",
        browser: base.browser,
        suite: base.suite,
        name: base.name,
        base,
        curr: null,
        pct: null,
        deltaMs: null,
    });
}

const bySeverity = {
    regression: rows.filter((r) => r.kind === "regression").sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0)),
    warning: rows.filter((r) => r.kind === "warning").sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0)),
    noisy: rows.filter((r) => r.kind === "noisy").sort((a, b) => Math.abs(b.pct ?? 0) - Math.abs(a.pct ?? 0)),
    improvement: rows.filter((r) => r.kind === "improvement").sort((a, b) => (a.pct ?? 0) - (b.pct ?? 0)),
    stable: rows.filter((r) => r.kind === "stable"),
    new: rows.filter((r) => r.kind === "new"),
    removed: rows.filter((r) => r.kind === "removed"),
};

// ── Plugin overhead vs baseline suite (same browser + same case name) ────────

function buildBaselineLookup(dataMap) {
    const lookup = new Map();
    for (const entry of dataMap.values()) {
        if (!isBaselineSuite(entry.suite)) continue;
        lookup.set(`${entry.browser}::${entry.name}`, entry);
    }
    return lookup;
}

const baseSuiteBase = buildBaselineLookup(baseMap);
const baseSuiteCurr = buildBaselineLookup(currMap);

const overheadRows = [];
for (const row of rows) {
    if (!row.curr || isBaselineSuite(row.suite)) continue;
    const baseRefCurr = baseSuiteCurr.get(`${row.browser}::${row.name}`);
    if (!baseRefCurr) continue;

    const currOverhead = row.curr.meanMs - baseRefCurr.meanMs;
    const baseRefBase = row.base ? baseSuiteBase.get(`${row.browser}::${row.name}`) : null;
    const baseOverhead = row.base && baseRefBase ? row.base.meanMs - baseRefBase.meanMs : null;

    const currHw = halfWidthMs(row.curr);
    const refCurrHw = halfWidthMs(baseRefCurr);
    const currOverheadHw = currHw != null && refCurrHw != null ? Math.hypot(currHw, refCurrHw) : null;

    const baseHw = halfWidthMs(row.base);
    const refBaseHw = halfWidthMs(baseRefBase);
    const baseOverheadHw = baseHw != null && refBaseHw != null ? Math.hypot(baseHw, refBaseHw) : null;

    const cls =
        baseOverhead == null || baseOverhead <= 0
            ? { kind: "new", pct: null, deltaMs: null }
            : classify(baseOverhead, currOverhead, baseOverheadHw, currOverheadHw);

    overheadRows.push({
        browser: row.browser,
        suite: row.suite,
        name: row.name,
        baseOverhead,
        currOverhead,
        ...cls,
    });
}

// Per-suite overhead rollup (median overhead across cases for each browser + suite)
const suiteGroups = new Map();
for (const ov of overheadRows) {
    const key = `${ov.browser}::${ov.suite}`;
    if (!suiteGroups.has(key)) {
        suiteGroups.set(key, { browser: ov.browser, suite: ov.suite, items: [] });
    }
    suiteGroups.get(key).items.push(ov);
}

const suiteSummaries = [];
for (const group of suiteGroups.values()) {
    const baseVals = group.items.map((x) => x.baseOverhead).filter((v) => v != null && Number.isFinite(v));
    const currVals = group.items.map((x) => x.currOverhead).filter((v) => Number.isFinite(v));
    const medBase = median(baseVals);
    const medCurr = median(currVals);
    const deltaMs = medBase != null && medCurr != null ? medCurr - medBase : null;
    const pct = medBase != null && medBase > 0 && deltaMs != null ? deltaMs / medBase : null;
    suiteSummaries.push({
        browser: group.browser,
        suite: group.suite,
        medBase,
        medCurr,
        deltaMs,
        pct,
        regressions: group.items.filter((x) => x.kind === "regression").length,
        warnings: group.items.filter((x) => x.kind === "warning").length,
        improvements: group.items.filter((x) => x.kind === "improvement").length,
    });
}
suiteSummaries.sort((a, b) => a.browser.localeCompare(b.browser) || a.suite.localeCompare(b.suite));

// ── Markdown formatting ───────────────────────────────────────────────────────

const BADGE = {
    regression: "🔴 REGRESSION",
    warning: "🟠 SLOW",
    noisy: "〰️ NOISY",
    improvement: "🟢 FASTER",
    stable: "⚪ OK",
    new: "🆕 NEW",
    removed: "🗑️ REMOVED",
};

function renderMainTable(list) {
    const header = [
        "| Status | Browser | Suite | Case | Baseline (±RME) | Current (±RME) | Δ | p75 | p99 | Samples |",
        "| :--- | :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ];
    const body = list.map((r) => {
        const deltaStr =
            r.pct == null
                ? "—"
                : `\`${fmtPct(r.pct)}\` (${fmtSignedMs(r.deltaMs)})`;
        return `| ${BADGE[r.kind]} | ${mdCell(r.browser)} | ${mdCell(r.suite)} | ${mdCell(r.name)} | ${fmtWithRme(r.base)} | ${fmtWithRme(r.curr)} | ${deltaStr} | ${fmtMs(r.curr?.p75Ms)} | ${fmtMs(r.curr?.p99Ms)} | ${fmtSamples(r.curr)} |`;
    });
    return [...header, ...body].join("\n");
}

function renderOverheadSummaryTable(list) {
    const header = [
        "| Browser | Suite | Baseline median overhead | Current median overhead | Δ | Reg / Slow / Faster |",
        "| :--- | :--- | ---: | ---: | ---: | :---: |",
    ];
    const body = list.map((s) => {
        const deltaStr =
            s.deltaMs == null
                ? "—"
                : `${s.pct != null ? `\`${fmtPct(s.pct)}\` ` : ""}(${fmtSignedMs(s.deltaMs)})`;
        return `| ${mdCell(s.browser)} | ${mdCell(s.suite)} | ${fmtMs(s.medBase)} | ${fmtMs(s.medCurr)} | ${deltaStr} | ${s.regressions} / ${s.warnings} / ${s.improvements} |`;
    });
    return [...header, ...body].join("\n");
}

function renderOverheadDetailTable(list) {
    const header = [
        "| Status | Browser | Suite | Case | Base overhead | Curr overhead | Δ |",
        "| :--- | :--- | :--- | :--- | ---: | ---: | ---: |",
    ];
    const body = list.map((o) => {
        const deltaStr =
            o.pct == null
                ? "—"
                : `\`${fmtPct(o.pct)}\` (${fmtSignedMs(o.deltaMs)})`;
        return `| ${BADGE[o.kind]} | ${mdCell(o.browser)} | ${mdCell(o.suite)} | ${mdCell(o.name)} | ${fmtMs(o.baseOverhead)} | ${fmtMs(o.currOverhead)} | ${deltaStr} |`;
    });
    return [...header, ...body].join("\n");
}

// ── Metadata block ────────────────────────────────────────────────────────────

function describeRun(label, data) {
    const sha = data.meta?.sha ? `\`${shortSha(data.meta.sha)}\`` : "unknown SHA";
    const ref = data.meta?.ref ? ` (${data.meta.ref})` : "";
    const ts = data.generated ? ` · ${data.generated}` : "";
    return `**${label}:** ${sha}${ref}${ts}`;
}

function describeRunner(data) {
    const meta = data.meta;
    if (!meta) return null;
    const parts = [];
    if (meta.runner) parts.push(meta.runner);
    if (meta.cpu) parts.push(`${meta.cpu}${meta.cpuCount ? ` ×${meta.cpuCount}` : ""}`);
    if (meta.nodeVersion) parts.push(`Node ${meta.nodeVersion}`);
    return parts.length ? parts.join(" · ") : null;
}

const baseRunner = describeRunner(baseline);
const currRunner = describeRunner(current);
const runnerLine =
    sameRunner && currRunner
        ? `**Runner:** ${currRunner} *(baseline & current ran on the same VM per browser)*`
        : baseRunner && currRunner && baseRunner !== currRunner
        ? `**Runners:** baseline \`${baseRunner}\` vs current \`${currRunner}\` *(different runners — treat raw deltas with caution)*`
        : currRunner
        ? `**Runner:** ${currRunner}`
        : sameRunner
        ? `**Runner:** baseline & current ran on the same VM per browser`
        : null;

const regs = bySeverity.regression;
const warns = bySeverity.warning;
const noisy = bySeverity.noisy;
const imps = bySeverity.improvement;
const newItems = bySeverity.new;
const removed = bySeverity.removed;

const lines = [];
lines.push("## Benchmark Results");
lines.push("");
lines.push(`${describeRun("Baseline", baseline)} → ${describeRun("Current", current)}`);
if (runnerLine) lines.push("");
if (runnerLine) lines.push(runnerLine);
lines.push("");
lines.push(
    `Thresholds: regression ≥ \`+${REGRESSION_THRESHOLD * 100}%\` · slow ≥ \`+${WARNING_THRESHOLD * 100}%\` · faster ≤ \`-${IMPROVEMENT_THRESHOLD * 100}%\` · min floor \`${fmtMs(MIN_ABS_DELTA_MS)}\` · must exceed combined 95% CI (\`±RME\`).`,
);
lines.push("");

if (regs.length > 0) {
    lines.push("> [!WARNING]");
    lines.push(
        `> **${regs.length} regression${regs.length > 1 ? "s" : ""}** detected${warns.length > 0 ? ` and ${warns.length} slower case${warns.length > 1 ? "s" : ""}` : ""}${warnOnly ? " (warn-only mode — job remains green)." : "."}`,
    );
} else if (warns.length > 0) {
    lines.push("> [!NOTE]");
    lines.push(`> **${warns.length} slower case${warns.length > 1 ? "s" : ""}** detected — no regressions over \`+${REGRESSION_THRESHOLD * 100}%\`.`);
} else {
    lines.push("> [!TIP]");
    lines.push("> No statistically significant regressions detected.");
}
lines.push("");

lines.push(
    [
        `🔴 **${regs.length}** regression(s)`,
        `🟠 **${warns.length}** slow`,
        `〰️ **${noisy.length}** noisy`,
        `🟢 **${imps.length}** faster`,
        `⚪ **${bySeverity.stable.length}** ok`,
        `🆕 **${newItems.length}** new`,
        `🗑️ **${removed.length}** removed`,
    ].join(" · "),
);
lines.push("");

if (regs.length > 0 || warns.length > 0) {
    lines.push("### Regressions & Slow Cases");
    lines.push("");
    lines.push(renderMainTable([...regs, ...warns]));
    lines.push("");
}

if (suiteSummaries.length > 0) {
    lines.push("### Plugin Overhead vs Baseline Suite");
    lines.push("");
    lines.push(
        "Subtracts the matching `Baseline` suite time on the same browser and case so core/pagination shifts do not mask individual plugins.",
    );
    lines.push("");
    lines.push(renderOverheadSummaryTable(suiteSummaries));
    lines.push("");

    const overheadAlerts = overheadRows.filter((o) => o.kind === "regression" || o.kind === "warning");
    if (overheadAlerts.length > 0) {
        lines.push("<details>");
        lines.push(`<summary>Plugin overhead alerts (${overheadAlerts.length})</summary>`);
        lines.push("");
        lines.push(renderOverheadDetailTable(overheadAlerts));
        lines.push("");
        lines.push("</details>");
        lines.push("");
    }
}

if (imps.length > 0) {
    lines.push("<details>");
    lines.push(`<summary>Improvements (${imps.length})</summary>`);
    lines.push("");
    lines.push(renderMainTable(imps));
    lines.push("");
    lines.push("</details>");
    lines.push("");
}

if (noisy.length > 0) {
    lines.push("<details>");
    lines.push(`<summary>Noisy swings within 95% CI (${noisy.length})</summary>`);
    lines.push("");
    lines.push(renderMainTable(noisy));
    lines.push("");
    lines.push("</details>");
    lines.push("");
}

if (newItems.length > 0 || removed.length > 0) {
    lines.push("<details>");
    lines.push(`<summary>New (${newItems.length}) & Removed (${removed.length})</summary>`);
    lines.push("");
    lines.push(renderMainTable([...newItems, ...removed]));
    lines.push("");
    lines.push("</details>");
    lines.push("");
}

const browsers = [...new Set(rows.map((r) => r.browser))].sort();
for (const browser of browsers) {
    const browserRows = [
        ...regs,
        ...warns,
        ...noisy,
        ...bySeverity.stable,
        ...imps,
        ...newItems,
        ...removed,
    ].filter((r) => r.browser === browser);

    lines.push("<details>");
    lines.push(`<summary>All results — ${mdCell(browser)} (${browserRows.length})</summary>`);
    lines.push("");
    lines.push(renderMainTable(browserRows));
    lines.push("");
    lines.push("</details>");
    lines.push("");
}

console.log(lines.join("\n").trimEnd());

// ── Annotations & exit status ─────────────────────────────────────────────────

if (warnOnly && regs.length > 0) {
    for (const r of regs.slice(0, MAX_ANNOTATIONS)) {
        const msg = `[${r.browser}] ${r.suite} > ${r.name}: ${fmtMs(r.base?.meanMs)} -> ${fmtMs(r.curr?.meanMs)} (${fmtPct(r.pct)}, ${fmtSignedMs(r.deltaMs)})`;
        console.error(`::warning title=Benchmark regression::${escAnnotation(msg)}`);
    }
    if (regs.length > MAX_ANNOTATIONS) {
        console.error(
            `::warning title=Benchmark regression::${regs.length - MAX_ANNOTATIONS} additional regression(s) omitted — see job summary.`,
        );
    }
}

process.exit(!warnOnly && regs.length > 0 ? 1 : 0);
