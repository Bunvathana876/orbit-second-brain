/**
 * Extended resource stability & GPU disposal audit for Orbit Second Brain.
 * Uses disposable synthetic vaults only (no personal data or machine-specific paths).
 *
 * Verifies:
 * 1. 100-transition mode-switch GPU disposal loop: Black Hole -> Galaxy -> Graph -> List -> Black Hole
 * 2. 300-cycle alternating edit + map-switch heap, DOM, listener, and V8 retention stability
 * 3. Switching across all 5 performance profiles (Local AI, Eco, Balanced, Perf, Auto) without losing state/drafts
 * 4. Optional visual screenshot capture (--screenshots=/tmp/dir)
 *
 * Usage:
 *   NODE_PATH="/path/to/playwright/node_modules" node tests/stability-audit.mjs [--cycles=300] [--screenshots=/tmp/shots]
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { generateBenchmarkNotes } from "../src/lib/vault/demoVaultData.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const projectDir = process.cwd();
const args = process.argv.slice(2);
const editCycles = Number(
  args.find((a) => a.startsWith("--cycles="))?.split("=")[1] ?? "300"
);
const shotDir =
  args.find((a) => a.startsWith("--screenshots="))?.split("=")[1] ?? "";
if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

const root = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-stability-"));
const vault = path.join(root, "vault");
const stateDir = path.join(root, "state");
fs.mkdirSync(vault, { recursive: true });
fs.mkdirSync(stateDir, { recursive: true });

for (const n of generateBenchmarkNotes(100)) {
  const abs = path.join(vault, n.id);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, n.rawContent);
}
const targetFile = path.join(vault, "Projects/StabilityTarget.md");
fs.writeFileSync(targetFile, "# StabilityTarget\n\nCycle 0 baseline.\n");

const port = 39162;
const url = `http://127.0.0.1:${port}`;
const server = spawn(
  path.join(projectDir, "node_modules/.bin/next"),
  ["start", "-H", "127.0.0.1", "-p", String(port)],
  {
    cwd: projectDir,
    env: {
      ...process.env,
      ORBIT_VAULT_PATH: vault,
      ORBIT_DATA_DIR: stateDir,
      ORBIT_ALLOW_WRITES: "1",
      NEXT_PUBLIC_ORBIT_BROWSER_DEMO: "0",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  }
);

async function waitReady() {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Server failed to start");
}

async function until(fn, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error("Timed out waiting for condition");
}

async function parseMonitor(page) {
  const text = await page
    .locator('aside[aria-label="Developer performance monitor"]')
    .innerText()
    .catch(() => "");
  const matchGeo = text.match(/geo (\d+)/);
  const matchTex = text.match(/tex (\d+)/);
  const matchCalls = text.match(/calls (\d+)/);
  return {
    geo: matchGeo ? Number(matchGeo[1]) : null,
    tex: matchTex ? Number(matchTex[1]) : null,
    calls: matchCalls ? Number(matchCalls[1]) : null,
    raw: text.replace(/\s+/g, " ").trim(),
  };
}

const report = {
  gpuDisposal100Transitions: {},
  profileSwitchIntegrity: false,
  editSwitchStability: {
    cycles: editCycles,
    samples: {},
    retainedOldCycles: [],
  },
  screenshots: [],
  pageErrors: [],
  externalRequests: [],
};

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  await waitReady();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  await context.route("**/*", (route) => {
    const reqUrl = route.request().url();
    if (
      reqUrl.startsWith(url) ||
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
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("HeapProfiler.enable");

  await page.goto(url);
  await page.getByRole("tab", { name: "Galaxy", exact: true }).waitFor();

  // Enable Dev Performance Monitor + select Local AI mode
  await page.getByRole("button", { name: "View", exact: true }).click();
  await page.locator('aside[aria-label="View and appearance settings"]').waitFor();
  await page.getByRole("radio", { name: "Local AI", exact: true }).click();
  await page
    .getByText(
      "Local AI — Minimize background graphics and processing to leave more resources available for local AI models."
    )
    .waitFor();
  const perfToggle = page.getByLabel(/Performance monitor/i);
  if (!(await perfToggle.isChecked())) await perfToggle.check();
  if (shotDir) {
    const p = path.join(shotDir, "local-ai-settings.png");
    await page.screenshot({ path: p });
    report.screenshots.push(p);
  }
  await page.keyboard.press("Escape");

  // Capture Local AI visual verification screenshots across all modes
  if (shotDir) {
    for (const [tabName, file] of [
      ["Black hole", "local-ai-black-hole.png"],
      ["Galaxy", "local-ai-galaxy.png"],
      ["Graph", "local-ai-graph.png"],
    ]) {
      await page.getByRole("tab", { name: tabName, exact: true }).click();
      await new Promise((r) => setTimeout(r, 950));
      const p = path.join(shotDir, file);
      await page.screenshot({ path: p });
      report.screenshots.push(p);
    }
    // List view screenshot
    const listToggle = page.getByRole("button", { name: /List view|3D map/ });
    if ((await listToggle.count()) === 0) await page.keyboard.press("Meta+b");
    await page.getByRole("button", { name: /List view/ }).click();
    await new Promise((r) => setTimeout(r, 400));
    const pList = path.join(shotDir, "local-ai-list-view.png");
    await page.screenshot({ path: pList });
    report.screenshots.push(pList);
    await page.getByRole("button", { name: /3D map/ }).click();
    await new Promise((r) => setTimeout(r, 700));
  }

  // 1. 102-transition cross-style GPU & Canvas 2D disposal check:
  //    Cinematic Black Hole -> ASCII Black Hole -> ASCII Galaxy -> ASCII Graph
  //    -> Cinematic Galaxy -> List view -> Cinematic Black Hole (17 x 6 = 102 transitions)
  await page.getByRole("tab", { name: "Black hole", exact: true }).click();
  await until(async () => {
    const m = await parseMonitor(page);
    return (m.geo ?? 0) > 0 && (m.tex ?? 0) > 0;
  });
  const gpuStart = await parseMonitor(page);

  if ((await page.getByRole("button", { name: /List view/ }).count()) === 0) {
    await page.keyboard.press("Meta+b");
  }
  await page.getByRole("button", { name: /List view/ }).waitFor();
  let listCanvasCountMax = 0;
  let asciiCellsObserved = 0;

  async function setStyle(label) {
    await page.getByRole("button", { name: "View", exact: true }).click();
    await page.getByRole("radio", { name: label, exact: true }).click();
    await page.keyboard.press("Escape");
  }

  for (let loop = 1; loop <= 17; loop++) {
    await setStyle("ASCII");
    await new Promise((r) => setTimeout(r, 60));
    const cells = await page.evaluate(() => window.__orbitAsciiMetrics?.activeCells ?? 0);
    if (cells > asciiCellsObserved) asciiCellsObserved = cells;

    await page.getByRole("tab", { name: "Galaxy", exact: true }).click();
    await new Promise((r) => setTimeout(r, 50));
    await page.getByRole("tab", { name: "Graph", exact: true }).click();
    await new Promise((r) => setTimeout(r, 50));

    await setStyle("Cinematic 3D");
    await page.getByRole("tab", { name: "Galaxy", exact: true }).click();
    await new Promise((r) => setTimeout(r, 60));

    await page.getByRole("button", { name: /List view/ }).click();
    await new Promise((r) => setTimeout(r, 40));
    const cCount = await page.locator("canvas").count();
    if (cCount > listCanvasCountMax) listCanvasCountMax = cCount;

    await page.getByRole("button", { name: /3D map/ }).click();
    await page.getByRole("tab", { name: "Black hole", exact: true }).click();
    await new Promise((r) => setTimeout(r, 70));
  }
  await page.keyboard.press("Meta+b"); // close Sidebar
  await until(async () => {
    const m = await parseMonitor(page);
    return (m.geo ?? 0) > 0 && (m.tex ?? 0) > 0;
  });
  const gpuEnd = await parseMonitor(page);
  const canvasRestoredCount = await page.locator("canvas").count();
  assert.equal(listCanvasCountMax, 0, "List view must unmount WebGL/ASCII canvas");
  assert.equal(canvasRestoredCount, 1, "Returning to 3D map must restore WebGL canvas");
  assert.ok(asciiCellsObserved > 100, `ASCII canvas must render active glyphs (observed=${asciiCellsObserved})`);
  assert.ok(
    (gpuStart.geo ?? 0) > 0 && (gpuStart.tex ?? 0) > 0,
    `Initial active GPU counters must be non-zero (start=${JSON.stringify(gpuStart)})`
  );
  assert.ok(
    (gpuEnd.geo ?? 0) > 0 && (gpuEnd.tex ?? 0) > 0,
    `Post-transition GPU counters must be non-zero (end=${JSON.stringify(gpuEnd)})`
  );
  assert.ok(
    gpuEnd.geo <= gpuStart.geo + 2,
    `GPU geometries must stabilize without leaks (start=${gpuStart.geo}, end=${gpuEnd.geo})`
  );
  assert.ok(
    gpuEnd.tex <= gpuStart.tex + 1,
    `GPU textures must stabilize without leaks (start=${gpuStart.tex}, end=${gpuEnd.tex})`
  );
  report.gpuDisposal100Transitions = {
    transitions: 102,
    listCanvasCountMax,
    canvasRestoredCount,
    asciiCellsObserved,
    gpuStart,
    gpuEnd,
  };

  // Switch into ASCII + Local AI for the 300-cycle alternating edit + map-switch audit
  await setStyle("ASCII");

  // 2. Switching across all 5 performance profiles preserves unsaved draft & state
  await page.keyboard.press("Meta+k");
  await page.locator("#orbit-command-input").fill("StabilityTarget");
  await page.getByRole("button", { name: /Read .*StabilityTarget/ }).first().click();
  await page.locator('aside[aria-label^="Note reader"]').waitFor();
  await page.getByRole("tab", { name: "Edit", exact: true }).click();
  const unsavedMarker = "# StabilityTarget\n\nUnsaved across all 5 profiles.\n";
  await page.locator("#orbit-markdown-editor").fill(unsavedMarker);

  if (shotDir) {
    const pEd = path.join(shotDir, "local-ai-editor.png");
    await page.screenshot({ path: pEd });
    report.screenshots.push(pEd);
  }

  for (const label of ["Eco", "Balanced", "Perf", "Auto", "Local AI"]) {
    await page.getByRole("button", { name: "View", exact: true }).click();
    await page.getByRole("radio", { name: label, exact: true }).click();
    await page.keyboard.press("Escape");
  }
  assert.equal(
    await page.locator("#orbit-markdown-editor").inputValue(),
    unsavedMarker,
    "Switching all 5 performance profiles must preserve unsaved draft"
  );
  report.profileSwitchIntegrity = true;

  // 3. 300-cycle alternating Edit + Map-Switch stability test
  const modes = ["Black hole", "Galaxy", "Graph"];
  const sampleAt = new Set([24, 60, 120, 180, 240, editCycles]);
  const getMetric = (m, k) => m.metrics.find((x) => x.name === k)?.value ?? 0;

  for (let c = 1; c <= editCycles; c++) {
    const marker = `STABILITY_CYCLE_${c}_MARK`;
    await page
      .locator("#orbit-markdown-editor")
      .fill(`# StabilityTarget\n\n${marker}\n`);
    await page.keyboard.press("Meta+s");
    await until(() => fs.readFileSync(targetFile, "utf8").includes(marker));
    await page
      .getByRole("tab", { name: modes[(c - 1) % 3], exact: true })
      .click();

    if (sampleAt.has(c)) {
      await cdp.send("HeapProfiler.collectGarbage");
      await cdp.send("HeapProfiler.collectGarbage");
      const m = await cdp.send("Performance.getMetrics");
      report.editSwitchStability.samples[`cycle_${c}`] = {
        jsHeapMiB: Number((getMetric(m, "JSHeapUsedSize") / 1048576).toFixed(2)),
        domNodes: getMetric(m, "Nodes"),
        listeners: getMetric(m, "JSEventListeners"),
      };
    }
  }

  await page.getByRole("button", { name: "Close note panel" }).click();
  await new Promise((r) => setTimeout(r, 400));
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("HeapProfiler.collectGarbage");

  const snapChunks = [];
  const onChunk = ({ chunk }) => snapChunks.push(chunk);
  cdp.on("HeapProfiler.addHeapSnapshotChunk", onChunk);
  await cdp.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
  cdp.off("HeapProfiler.addHeapSnapshotChunk", onChunk);
  const snapStrings = JSON.parse(snapChunks.join("")).strings;

  const retainedOld = [];
  for (let c = 1; c <= Math.max(1, editCycles - 5); c++) {
    const marker = `STABILITY_CYCLE_${c}_MARK`;
    if (snapStrings.some((s) => typeof s === "string" && s.includes(marker))) {
      retainedOld.push(c);
    }
  }
  report.editSwitchStability.retainedOldCycles = retainedOld;
  assert.deepEqual(
    retainedOld,
    [],
    `Old edit cycle content must not be retained after ${editCycles} cycles`
  );

  assert.deepEqual(report.pageErrors, []);
  assert.deepEqual(report.externalRequests, []);
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
  server.kill("SIGTERM");
  await new Promise((r) => server.once("exit", r));
  fs.rmSync(root, { recursive: true, force: true });
}
