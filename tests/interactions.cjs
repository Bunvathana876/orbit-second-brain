// Use the same temporary vault, loopback server and cleanup as the browser suite.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { setTimeout: wait } = require("node:timers/promises");

module.exports = async function measure({ vault, url, start, stop, button, tab }) {
  const { buildVaultIndex } = await import("../src/lib/markdown/parser.ts");
  const { computeSpatialLayout } = await import("../src/lib/spatial/layouts.ts");
  let written = 0;
  for (const count of [100, 1000, 5000, 10000]) {
    for (; written < count; written++) {
      const i = written;
      const folder = path.join(vault, i % 10 < 8 ? "Projects" : "Set" + (i % 7));
      fs.mkdirSync(folder, { recursive: true });
      const links = Array.from({ length: 10 }, (_, k) => "[[Trial " + ((i + k + 1) % count) + "]]");
      const body = "Synthetic text សួស្តី.\n".repeat(i % 50 ? 1 : 800);
      fs.writeFileSync(path.join(folder, "Trial " + i + ".md"), links.join(" ") + "\n" + body);
    }
    await start(false);
    const browser = await chromium.launch({ channel: "chrome" });
    try {
      const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const errors = [];
      p.on("pageerror", e => errors.push(e.message));
      const cdp = await p.context().newCDPSession(p);
      async function heap() {
        await cdp.send("HeapProfiler.collectGarbage");
        return +((await cdp.send("Runtime.getHeapUsage")).usedSize / 1048576).toFixed(1);
      }
      const begin = performance.now();
      await p.goto(url);
      await button(p, "Read-only").waitFor();
      await p.keyboard.press("Meta+k");
      const title = "Trial " + (count - 1);
      await p.locator("#orbit-command-input").fill(title);
      await button(p, "Read " + title).waitFor();
      const searchMs = Math.round(performance.now() - begin);
      await p.keyboard.press("Escape");
      await p.locator("canvas").first().waitFor();
      await wait(1000);
      const heapMiB = [await heap()];
      const switches = [];
      for (let round = 0; round < 3; round++) {
        for (const name of ["Galaxy", "Graph", "Black hole"]) {
          const before = performance.now();
          await tab(p, name);
          await p.getByRole("tab", { name, selected: true, exact: true }).waitFor();
          await p.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
          switches.push(Math.round(performance.now() - before));
          await wait(400);
        }
        heapMiB.push(await heap());
      }
      await p.close();
      async function poll(input) {
        const before = performance.now();
        const res = await fetch(url + "/api/vault", {
          method: "POST", headers: { Origin: url, "Content-Type": "application/json" },
          body: JSON.stringify({ action: "snapshot", input }),
        });
        assert.equal(res.status, 200);
        const data = await res.text();
        return { ms: Math.round(performance.now() - before), bytes: Buffer.byteLength(data), result: JSON.parse(data) };
      }
      const { result } = await poll();
      assert.equal(result.notes.length, count);
      const same = await poll(result.revision);
      assert.equal(same.result.notes, undefined);
      fs.appendFileSync(path.join(vault, "Projects/Trial 0.md"), "changed");
      const change = await poll(result.revision);
      assert(change.result.notes.find(n => n.title === "Trial 0").rawContent.endsWith("changed"));
      const index = buildVaultIndex(result.notes);
      const before = performance.now();
      const graph = computeSpatialLayout("graph", "galaxy", index.notes, index.edges, index.unresolvedNodes);
      const graphMs = Math.round(performance.now() - before);
      assert.equal(Object.keys(graph.notePositions).length, count);
      assert.equal(index.totalRealLinks, count * 10);
      assert.deepEqual(errors, []);
      console.log(JSON.stringify({ count, searchMs, switches, heapMiB, graphMs,
        sameMs: same.ms, changeMs: change.ms, changeBytes: change.bytes }));
    } finally {
      await browser.close();
      await stop();
    }
  }
};
