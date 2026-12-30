import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateBenchmarkNotes } from "../src/lib/vault/demoVaultData.ts";
import { FilesystemRepository } from "../src/lib/vault/filesystem.ts";
import { buildVaultIndex } from "../src/lib/markdown/parser.ts";
import { searchNotes } from "../src/lib/markdown/search.ts";
import { computeSpatialLayout } from "../src/lib/spatial/layouts.ts";

async function measure(count) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-performance-"));
  try {
    const vault = path.join(dir, "notes");
    for (const note of generateBenchmarkNotes(count)) {
      fs.mkdirSync(path.join(vault, note.folder), { recursive: true });
      fs.writeFileSync(path.join(vault, note.id), note.rawContent);
    }
    const repo = new FilesystemRepository({
      vault,
      dataDir: path.join(dir, "data"),
    });
    global.gc();
    const start = performance.now();
    const snapshot = await repo.snapshot();
    const read = performance.now();
    const index = buildVaultIndex(snapshot.notes);
    const indexed = performance.now();
    assert.equal(index.notes.length, count);
    const poll = await repo.snapshot(snapshot.revision);
    const polled = performance.now();
    assert.equal(poll.notes, undefined);
    const times = [];
    const queries = [
      "novachat",
      "khmer",
      "#benchmark",
      "ការរចនា",
      "shader",
      "synthetic",
      "no matches",
    ];
    for (let i = 0; i < 112; i++) {
      const before = performance.now();
      searchNotes(index.notes, queries[i % queries.length], "", null, [], 25);
      if (i >= 7) times.push(performance.now() - before);
    }
    times.sort((a, b) => a - b);
    const layouts = {};
    for (const mode of ["black-hole", "galaxy", "graph"]) {
      const before = performance.now();
      const map = computeSpatialLayout(
        mode,
        "galaxy",
        index.notes,
        index.edges,
        index.unresolvedNodes
      );
      layouts[mode] = +(performance.now() - before).toFixed(2);
      assert.equal(Object.keys(map.notePositions).length, count);
    }
    global.gc();
    const memory = process.memoryUsage();
    console.log({
      count,
      links: index.totalRealLinks,
      readMs: +(read - start).toFixed(2),
      indexMs: +(indexed - read).toFixed(2),
      pollMs: +(polled - indexed).toFixed(2),
      searchMedianMs: +times[52].toFixed(2),
      searchP95Ms: +times[99].toFixed(2),
      heapMiB: +(memory.heapUsed / 1048576).toFixed(1),
      rssMiB: +(memory.rss / 1048576).toFixed(1),
      layouts,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log(os.cpus()[0].model, os.release(), process.version);
for (const size of [100, 1000, 5000, 10000]) await measure(size);
