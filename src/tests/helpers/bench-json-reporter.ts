/**
 * Custom Vitest benchmark reporter that writes results to bench-results.json.
 * Uses onTestRunEnd to walk the finished test modules and read the benchmark
 * data each task carries.
 */
import { BenchmarkReporter } from "vitest/node";
import type { Reporter } from "vitest/node";
import type { RunnerTask } from "vitest";
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";

interface BenchMeta {
    sha: string | null;
    ref: string | null;
    runner: string;
    platform: string;
    arch: string;
    cpu: string | null;
    cpuCount: number;
    nodeVersion: string;
}

interface BenchEntry {
    name: string;
    suite: string;
    browser: string;
    hz: number;
    /** milliseconds per operation */
    meanMs: number;
    medianMs: number | null;
    minMs: number;
    maxMs: number;
    p75Ms: number;
    p99Ms: number;
    sdMs: number | null;
    moeMs: number | null;
    /** relative margin of error in percent (95% CI half-width / mean * 100) */
    rme: number;
    samples: number;
}

type TaskWithChildren = RunnerTask & { tasks?: RunnerTask[] };

function gitOutput(cmd: string): string | null {
    try {
        return execSync(cmd, { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
    } catch {
        return null;
    }
}

function collectMeta(): BenchMeta {
    const cpus = os.cpus();
    const runnerOs = process.env.RUNNER_OS;
    const imageOs = process.env.ImageOS;
    const runner = runnerOs
        ? `${runnerOs}${imageOs ? ` (${imageOs})` : ""}`
        : "local";

    return {
        sha: process.env.BENCH_SHA || process.env.GITHUB_SHA || gitOutput("git rev-parse HEAD"),
        ref: process.env.BENCH_REF || process.env.GITHUB_REF_NAME || gitOutput("git rev-parse --abbrev-ref HEAD"),
        runner,
        platform: os.platform(),
        arch: os.arch(),
        cpu: cpus[0]?.model ?? null,
        cpuCount: cpus.length,
        nodeVersion: process.version,
    };
}

export default class BenchJsonReporter extends BenchmarkReporter {
    private collectEntries(tasks: RunnerTask[], suitePath: string, browser: string, entries: BenchEntry[]) {
        for (const task of tasks) {
            const sub = (task as TaskWithChildren).tasks;
            if (sub?.length) {
                const childPath = suitePath ? `${suitePath} > ${task.name}` : task.name;
                this.collectEntries(sub, childPath, browser, entries);
            }

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const bm = (task.result as any)?.benchmark;
            if (!bm || typeof bm.hz !== "number") continue;

            // Vitest clears bm.samples after computing bm.sampleCount unless includeSamples is enabled.
            const samples =
                typeof bm.sampleCount === "number"
                    ? bm.sampleCount
                    : Array.isArray(bm.samples)
                    ? bm.samples.length
                    : 0;

            entries.push({
                name: task.name,
                suite: suitePath,
                browser,
                hz: bm.hz,
                meanMs: bm.mean,
                medianMs: typeof bm.median === "number" ? bm.median : null,
                minMs: bm.min,
                maxMs: bm.max,
                p75Ms: bm.p75,
                p99Ms: bm.p99,
                sdMs: typeof bm.sd === "number" ? bm.sd : null,
                moeMs: typeof bm.moe === "number" ? bm.moe : null,
                rme: bm.rme,
                samples,
            });
        }
    }

    async onTestRunEnd(...args: Parameters<NonNullable<Reporter["onTestRunEnd"]>>) {
        await super.onTestRunEnd(...args);

        const [testModules] = args;
        const entries: BenchEntry[] = [];
        for (const testModule of testModules) {
            // The benchmark data is only reachable through the runner task, which TestModule's types don't expose.
            const { tasks } = (testModule as unknown as { task: { tasks: RunnerTask[] } }).task;
            this.collectEntries(tasks, "", testModule.project.name, entries);
        }
        if (entries.length === 0) return;

        const grouped: Record<string, BenchEntry[]> = {};
        for (const entry of entries) {
            const key = `[${entry.browser}] ${entry.suite}`;
            (grouped[key] ??= []).push(entry);
        }

        const meta = collectMeta();
        writeFileSync(
            "bench-results.json",
            JSON.stringify({ generated: new Date().toISOString(), meta, grouped }, null, 2),
            "utf-8",
        );
        console.log(`\nBench results written to bench-results.json (${entries.length} entries)`);
    }
}
