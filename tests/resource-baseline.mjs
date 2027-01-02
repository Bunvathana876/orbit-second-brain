/**
 * Reproducible Apple Silicon / browser resource usage baseline & comparison harness.
 * Uses disposable synthetic vaults only (English + Khmer + dense WikiLinks + nested folders).
 *
 * Usage:
 *   NODE_PATH="/path/to/playwright/node_modules" node tests/resource-baseline.mjs [--profile=balanced] [--json=/tmp/out.json]
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { FilesystemRepository } from "../src/lib/vault/filesystem.ts";
import { buildVaultIndex } from "../src/lib/markdown/parser.ts";
import { generateBenchmarkNotes } from "../src/lib/vault/demoVaultData.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const projectDir = process.cwd();
const args = process.argv.slice(2);
const profileArg =
  args.find((a) => a.startsWith("--profile="))?.split("=")[1] ?? "balanced";
const styleArg =
  args.find((a) => a.startsWith("--style="))?.split("=")[1] ?? "cinematic";
const jsonOut = args.find((a) => a.startsWith("--json="))?.split("=")[1] ?? "";
const skipScaleArg = args.includes("--skip-scale");

function samplePidStats(pid) {
  try {
    const out = execFileSync("ps", ["-p", String(pid), "-o", "%cpu=,rss="], {
      encoding: "utf8",
    }).trim();
    const [cpuStr, rssStr] = out.split(/\s+/);
    return {
      cpuPct: Number(cpuStr) || 0,
      rssMiB: Number(((Number(rssStr) || 0) / 1024).toFixed(1)),
    };
  } catch {
    return { cpuPct: 0, rssMiB: 0 };
  }
}

function getHardwareSummary() {
  const safeSysctl = (key) => {
    try {
      return execFileSync("sysctl", ["-n", key], { encoding: "utf8" }).trim();
    } catch {
      return "unknown";
    }
  };
  const memBytes = Number(safeSysctl("hw.memsize")) || 0;
  return {
    cpu: safeSysctl("machdep.cpu.brand_string"),
    cores: Number(safeSysctl("hw.ncpu")) || os.cpus().length,
    unifiedMemoryGiB: memBytes ? Math.round(memBytes / 1024 ** 3) : null,
    platform: `${os.platform()} ${os.release()}`,
    node: process.version,
  };
}

function seedSyntheticVault(vaultDir, count) {
  const notes = generateBenchmarkNotes(count);
  for (const n of notes) {
    const abs = path.join(vaultDir, n.id);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    // Add Khmer + nested folder realism on every 5th note without distorting link topology
    const extra =
      n.id.endsWith("0.md") || n.id.endsWith("5.md")
        ? "\n\n## កំណត់ត្រាភាសាខ្មែរ\n\nប្រព័ន្ធគិតទីពីរ Orbit សម្រាប់ការសរសេរ និងស្រាវជ្រាវ។\n"
        : "";
    fs.writeFileSync(abs, n.rawContent + extra);
  }
  return notes.length;
}

async function startServer(vaultDir, stateDir, port) {
  const proc = spawn(
    path.join(projectDir, "node_modules/.bin/next"),
    ["start", "-H", "127.0.0.1", "-p", String(port)],
    {
      cwd: projectDir,
      env: {
        ...process.env,
        ORBIT_VAULT_PATH: vaultDir,
        ORBIT_DATA_DIR: stateDir,
        ORBIT_ALLOW_WRITES: "1",
        NEXT_PUBLIC_ORBIT_BROWSER_DEMO: "0",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  const url = `http://127.0.0.1:${port}`;
  let stderr = "";
  proc.stderr?.on("data", (d) => (stderr += d.toString()));
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return { proc, url };
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  proc.kill("SIGTERM");
  throw new Error(`Next server failed to start on ${port}: ${stderr}`);
}

async function stopServer(proc) {
  if (!proc || proc.exitCode !== null) return;
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
}

async function attachInstrumentation(page) {
  await page.addInitScript(() => {
    window.__orbitBench = {
      drawCalls: 0,
      rafCalls: 0,
      longTasks: 0,
      bufferUploads: 0,
      visibilityOverride: null,
    };

    // Instrument WebGL2 draw calls & buffer uploads without altering rendering
    const patchProto = (proto) => {
      if (!proto || proto.__orbitPatched) return;
      proto.__orbitPatched = true;
      for (const fn of [
        "drawArrays",
        "drawElements",
        "drawArraysInstanced",
        "drawElementsInstanced",
      ]) {
        const orig = proto[fn];
        if (typeof orig === "function") {
          proto[fn] = function (...a) {
            window.__orbitBench.drawCalls += 1;
            return orig.apply(this, a);
          };
        }
      }
      for (const fn of ["bufferData", "bufferSubData"]) {
        const orig = proto[fn];
        if (typeof orig === "function") {
          proto[fn] = function (...a) {
            window.__orbitBench.bufferUploads += 1;
            return orig.apply(this, a);
          };
        }
      }
    };
    if (typeof WebGL2RenderingContext !== "undefined") {
      patchProto(WebGL2RenderingContext.prototype);
    }
    if (typeof WebGLRenderingContext !== "undefined") {
      patchProto(WebGLRenderingContext.prototype);
    }

    const origRaf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => {
      window.__orbitBench.rafCalls += 1;
      return origRaf(cb);
    };

    try {
      const obs = new PerformanceObserver((list) => {
        window.__orbitBench.longTasks += list.getEntries().length;
      });
      obs.observe({ entryTypes: ["longtask"] });
    } catch {}

    Object.defineProperty(document, "hidden", {
      configurable: true,
      get() {
        if (window.__orbitBench.visibilityOverride !== null) {
          return window.__orbitBench.visibilityOverride;
        }
        return document.visibilityState === "hidden";
      },
    });
  });
}

async function sampleWindow(page, cdp, durationMs, serverPid) {
  await page.evaluate(() => {
    window.__orbitBench.drawCalls = 0;
    window.__orbitBench.rafCalls = 0;
    window.__orbitBench.bufferUploads = 0;
    window.__orbitBench.longTasks = 0;
    if (window.__orbitAsciiMetrics) {
      window.__orbitAsciiMetrics.drawCount = 0;
      window.__orbitAsciiMetrics.totalDrawMs = 0;
    }
  });
  const m0 = await cdp.send("Performance.getMetrics");
  const get = (m, k) => m.metrics.find((x) => x.name === k)?.value ?? 0;
  const t0 = performance.now();
  await new Promise((r) => setTimeout(r, durationMs));
  const elapsedSec = (performance.now() - t0) / 1000;
  const m1 = await cdp.send("Performance.getMetrics");
  const counters = await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    const ascii = window.__orbitAsciiMetrics || null;
    return {
      ...window.__orbitBench,
      asciiDraws: ascii ? ascii.drawCount : 0,
      asciiTotalDrawMs: ascii ? ascii.totalDrawMs : 0,
      asciiCells: ascii ? ascii.activeCells : 0,
      canvasW: canvas?.width ?? 0,
      canvasH: canvas?.height ?? 0,
      dpr: window.devicePixelRatio,
    };
  });
  const serverStats = samplePidStats(serverPid);
  return {
    durationSec: Number(elapsedSec.toFixed(2)),
    taskMsPerSec: Number(
      (((get(m1, "TaskDuration") - get(m0, "TaskDuration")) * 1000) / elapsedSec).toFixed(2)
    ),
    scriptMsPerSec: Number(
      (((get(m1, "ScriptDuration") - get(m0, "ScriptDuration")) * 1000) / elapsedSec).toFixed(2)
    ),
    drawsPerSec: Number((counters.drawCalls / elapsedSec).toFixed(1)),
    totalDraws: counters.drawCalls,
    asciiDrawsPerSec: Number((counters.asciiDraws / elapsedSec).toFixed(1)),
    asciiTotalDraws: counters.asciiDraws,
    asciiAvgDrawMs:
      counters.asciiDraws > 0
        ? Number((counters.asciiTotalDrawMs / counters.asciiDraws).toFixed(2))
        : 0,
    asciiCells: counters.asciiCells,
    rafPerSec: Number((counters.rafCalls / elapsedSec).toFixed(1)),
    bufferUploadsPerSec: Number((counters.bufferUploads / elapsedSec).toFixed(1)),
    longTasks: counters.longTasks,
    jsHeapMiB: Number((get(m1, "JSHeapUsedSize") / 1048576).toFixed(2)),
    domNodes: get(m1, "Nodes"),
    listeners: get(m1, "JSEventListeners"),
    canvasResolution: `${counters.canvasW}x${counters.canvasH}`,
    serverCpuPct: serverStats.cpuPct,
    serverRssMiB: serverStats.rssMiB,
  };
}

async function selectStyleAndProfile(page, styleId, profileId) {
  const labelMap = {
    eco: "Eco",
    balanced: "Balanced",
    performance: "Perf",
    auto: "Auto",
    "local-ai": "Local AI",
  };
  const targetLabel = labelMap[profileId];
  if (!targetLabel) throw new Error(`Unknown profile: ${profileId}`);
  const styleLabel = styleId === "ascii" ? "ASCII" : "Cinematic 3D";
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.locator('aside[aria-label="View and appearance settings"]').waitFor();
  if (styleId !== "cinematic") {
    await page.getByRole("radio", { name: styleLabel, exact: true }).click();
  }
  if (profileId !== "balanced") {
    const radio = page.getByRole("radio", { name: targetLabel, exact: true });
    await radio.waitFor();
    await radio.click();
  }
  await page.keyboard.press("Escape");
  await page.locator('aside[aria-label="View and appearance settings"]').waitFor({
    state: "hidden",
  });
}

async function measureNodeDatasetSizes() {
  const sizes = [22, 100, 1000, 5000, 10000];
  const out = [];
  for (const count of sizes) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `orbit-node-scale-${count}-`));
    const vault = path.join(tmp, "vault");
    const state = path.join(tmp, "state");
    fs.mkdirSync(vault, { recursive: true });
    fs.mkdirSync(state, { recursive: true });
    try {
      seedSyntheticVault(vault, count);
      const repo = new FilesystemRepository({ dataDir: state, vault, writable: false });
      const tRead0 = performance.now();
      const notes = await repo.listNotes();
      const readMs = performance.now() - tRead0;

      const tIdx0 = performance.now();
      const index = buildVaultIndex(notes);
      const indexMs = performance.now() - tIdx0;

      const firstSnap = await repo.snapshot();
      const tPoll0 = performance.now();
      const unchanged = await repo.snapshot(firstSnap.revision);
      const pollMs = performance.now() - tPoll0;

      const mem = process.memoryUsage();
      out.push({
        notes: notes.length,
        realLinks: index.totalRealLinks,
        readMs: Number(readMs.toFixed(2)),
        indexMs: Number(indexMs.toFixed(2)),
        pollMs: Number(pollMs.toFixed(2)),
        pollUnchanged: unchanged.notes === undefined,
        nodeHeapMiB: Number((mem.heapUsed / 1048576).toFixed(1)),
        nodeRssMiB: Number((mem.rss / 1048576).toFixed(1)),
      });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  return out;
}

const report = {
  timestamp: new Date().toISOString(),
  style: styleArg,
  profile: profileArg,
  hardware: getHardwareSummary(),
  unverifiedHardwareMetrics: {
    macBookSoCTemperatureC: "UNVERIFIED",
    physicalGpuUtilizationPct: "UNVERIFIED",
    batteryDischargeMw: "UNVERIFIED",
    activityMonitorEnergyImpact: "UNVERIFIED",
  },
  nodeScaling: [],
  scenarios: {},
  browserScaling: [],
  pageErrors: [],
  externalRequests: [],
};

if (!skipScaleArg) {
  report.nodeScaling = await measureNodeDatasetSizes();
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-resource-base-"));
const vault100 = path.join(root, "vault-100");
const state100 = path.join(root, "state-100");
fs.mkdirSync(vault100, { recursive: true });
fs.mkdirSync(state100, { recursive: true });
seedSyntheticVault(vault100, 100);

const browser = await chromium.launch({ channel: "chrome", headless: true });
let server = null;
try {
  server = await startServer(vault100, state100, 39161);
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  await context.route("**/*", (route) => {
    const reqUrl = route.request().url();
    if (
      reqUrl.startsWith(server.url) ||
      reqUrl.startsWith("data:") ||
      reqUrl.startsWith("blob:")
    ) {
      return route.continue();
    }
    report.externalRequests.push(reqUrl);
    return route.abort();
  });

  const page = await context.newPage();
  page.on("pageerror", (e) => report.pageErrors.push(e.message));
  await attachInstrumentation(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("HeapProfiler.enable");

  await page.goto(server.url);
  await page.getByRole("tab", { name: "Galaxy", exact: true }).waitFor();

  if (styleArg !== "cinematic" || profileArg !== "balanced") {
    await selectStyleAndProfile(page, styleArg, profileArg);
  }
  // Allow camera + layout + 3s active-animation window to settle into true idle
  await new Promise((r) => setTimeout(r, 3800));

  // 1. Black Hole idle
  await page.getByRole("tab", { name: "Black hole", exact: true }).click();
  await new Promise((r) => setTimeout(r, 3800));
  report.scenarios.blackHoleIdle = await sampleWindow(page, cdp, 3000, server.proc.pid);

  // 2. Galaxy idle
  await page.getByRole("tab", { name: "Galaxy", exact: true }).click();
  await new Promise((r) => setTimeout(r, 3800));
  report.scenarios.galaxyIdle = await sampleWindow(page, cdp, 3000, server.proc.pid);

  // 3. Graph idle
  await page.getByRole("tab", { name: "Graph", exact: true }).click();
  await new Promise((r) => setTimeout(r, 2000));
  report.scenarios.graphIdle = await sampleWindow(page, cdp, 3000, server.proc.pid);

  // 4. Switch back to Black Hole & test Docked Reading + Docked Editing + Rapid Typing
  await page.getByRole("tab", { name: "Black hole", exact: true }).click();
  await new Promise((r) => setTimeout(r, 1200));
  await page.keyboard.press("Meta+k");
  await page.locator("#orbit-command-input").fill("NovaChat");
  await page.getByRole("button", { name: /Read .*NovaChat/ }).first().click();
  await page.locator('aside[aria-label^="Note reader"]').waitFor();
  await new Promise((r) => setTimeout(r, 3600));
  report.scenarios.readingNoteDocked = await sampleWindow(page, cdp, 3000, server.proc.pid);

  // Switch to Edit mode & measure rapid typing (30 keystrokes)
  await page.getByRole("tab", { name: "Edit", exact: true }).click();
  const editorEl = page.locator("#orbit-markdown-editor");
  await editorEl.click();
  await page.keyboard.press("Meta+ArrowDown");
  await page.evaluate(() => {
    window.__orbitBench.drawCalls = 0;
    window.__orbitBench.longTasks = 0;
  });
  const mType0 = await cdp.send("Performance.getMetrics");
  const tType0 = performance.now();
  await page.keyboard.type("\nRapid typing latency benchmark 12345.", { delay: 18 });
  const typingMs = performance.now() - tType0;
  const mType1 = await cdp.send("Performance.getMetrics");
  const typeCounters = await page.evaluate(() => ({ ...window.__orbitBench }));
  const getMetric = (m, k) => m.metrics.find((x) => x.name === k)?.value ?? 0;
  report.scenarios.rapidTyping = {
    chars: 39,
    totalWallMs: Number(typingMs.toFixed(1)),
    taskMs: Number(
      ((getMetric(mType1, "TaskDuration") - getMetric(mType0, "TaskDuration")) * 1000).toFixed(2)
    ),
    scriptMs: Number(
      ((getMetric(mType1, "ScriptDuration") - getMetric(mType0, "ScriptDuration")) * 1000).toFixed(2)
    ),
    bgWebGLDrawsDuringTyping: typeCounters.drawCalls,
    longTasks: typeCounters.longTasks,
  };
  await page.keyboard.press("Meta+s");
  await new Promise((r) => setTimeout(r, 1000));

  // Full-width reader idle
  await page.getByRole("button", { name: "Expand to full-width reader" }).click();
  await new Promise((r) => setTimeout(r, 800));
  report.scenarios.fullWidthReader = await sampleWindow(page, cdp, 2500, server.proc.pid);
  await page.getByRole("button", { name: "Exit full-width reader" }).click();
  await page.getByRole("button", { name: "Close note panel" }).click();

  // 5. Paused motion
  await page.getByRole("button", { name: "Pause space motion" }).click();
  await new Promise((r) => setTimeout(r, 800));
  report.scenarios.pausedMotion = await sampleWindow(page, cdp, 2500, server.proc.pid);
  await page.getByRole("button", { name: "Play space motion" }).click();

  // 6. Hidden browser tab (simulated document.hidden)
  await page.evaluate(() => {
    window.__orbitBench.visibilityOverride = true;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await new Promise((r) => setTimeout(r, 400));
  report.scenarios.hiddenTab = await sampleWindow(page, cdp, 2000, server.proc.pid);
  await page.evaluate(() => {
    window.__orbitBench.visibilityOverride = null;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await new Promise((r) => setTimeout(r, 400));

  // 7. Reduced motion
  await page.emulateMedia({ reducedMotion: "reduce" });
  await new Promise((r) => setTimeout(r, 600));
  report.scenarios.reducedMotion = await sampleWindow(page, cdp, 2000, server.proc.pid);
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // 8. List view (open Sidebar if collapsed)
  const listBtn = page.getByRole("button", { name: /List view/ });
  if ((await listBtn.count()) === 0) {
    await page.keyboard.press("Meta+b");
    await listBtn.waitFor();
  }
  await listBtn.click();
  await new Promise((r) => setTimeout(r, 800));
  report.scenarios.listView = await sampleWindow(page, cdp, 2500, server.proc.pid);
  await page.getByRole("button", { name: /3D map/ }).click();
  await new Promise((r) => setTimeout(r, 800));

  // 9. External Markdown modification detection latency
  const extFile = path.join(vault100, "Projects/NovaChat.md");
  await page.keyboard.press("Meta+k");
  await page.locator("#orbit-command-input").fill("NovaChat");
  await page.getByRole("button", { name: /Read .*NovaChat/ }).first().click();
  await page.locator('aside[aria-label^="Note reader"]').waitFor();
  const extMarker = "EXTERNAL_SYNC_MARKER_" + Date.now();
  const tExt0 = performance.now();
  fs.appendFileSync(extFile, `\n${extMarker}\n`);
  await page.getByText(extMarker).waitFor({ timeout: 15_000 });
  report.scenarios.externalSyncLatencyMs = Number((performance.now() - tExt0).toFixed(0));
  await page.getByRole("button", { name: "Close note panel" }).click();

  // 10. Search latency (English + Khmer)
  await page.keyboard.press("Meta+k");
  const searchInput = page.locator("#orbit-command-input");
  const tSearch0 = performance.now();
  await searchInput.fill("ប្រព័ន្ធ");
  await page.getByRole("button", { name: /Read / }).first().waitFor();
  report.scenarios.khmerSearchMs = Number((performance.now() - tSearch0).toFixed(1));
  await page.keyboard.press("Escape");

  await cdp.detach();
  await page.close();
  await context.close();
} finally {
  await browser.close();
  await stopServer(server?.proc);
  fs.rmSync(root, { recursive: true, force: true });
}

const serialized = JSON.stringify(report, null, 2);
if (jsonOut) {
  fs.writeFileSync(jsonOut, serialized + "\n");
}
console.log(serialized);
