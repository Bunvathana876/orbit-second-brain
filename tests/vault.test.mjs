import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import {
  FilesystemRepository,
  makeSafeCopyTitle,
} from "../src/lib/vault/filesystem.ts";
import {
  buildDailyNoteTemplate,
  getLocalTodayDateString,
  DemoVaultRepository,
} from "../src/lib/vault/repository.ts";
import {
  buildVaultIndex,
  preserveLineEndings,
  updateVaultIndex,
} from "../src/lib/markdown/parser.ts";
import { weeklyReview } from "../src/lib/markdown/weekly.ts";
import { searchNotes } from "../src/lib/markdown/search.ts";
import {
  computeGraphNeighborhood,
  computeSpatialLayout,
  popViewHistory,
  pushViewHistory,
} from "../src/lib/spatial/layouts.ts";
import {
  ASCII_QUALITY_PRESETS,
  AutoTierController,
  migratePerformancePreferences,
  migrateVisualStylePreferences,
  normalizePerformancePatch,
  QUALITY_PRESETS,
  resolveDprForMode,
} from "../src/lib/spatial/performance.ts";
import { AdaptiveVaultPoller, getPollingIntervalMs } from "../src/lib/vault/polling.ts";
import { buildBlackHoleField } from "../src/lib/ascii/blackHole.ts";
import { buildGalaxyField } from "../src/lib/ascii/galaxy.ts";
import { projectAsciiPoint } from "../src/lib/ascii/graph.ts";
import {
  DEMO_VAULT_NOTES,
  generateBenchmarkNotes,
} from "../src/lib/vault/demoVaultData.ts";

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const config = {
    vault: path.join(dir, "notes"),
    dataDir: path.join(dir, "data"),
    writable: true,
  };
  fs.mkdirSync(config.vault);
  const repo = new FilesystemRepository(config);
  return { dir, repo, config };
}

const input = {
  title: "គម្រោង",
  folder: "Work/2026",
  rawContent: "Hello សួស្តី",
};
const edit = (note, rawContent) => ({
  ...note,
  expectedVersion: note.version,
  rawContent,
});

test("nested Markdown, mixed line endings, BOM, Khmer, settings and restart", async (t) => {
  const { config, repo } = setup(t);
  const text =
    "\uFEFF---\r\ntags: [ការងារ]\r\ncustom: 'keep me'\r\n---\r\nHello\r\nlast\n";
  const { note } = await repo.saveNote({ ...input, rawContent: text });
  assert.equal(note.id, "Work/2026/គម្រោង.md");
  assert.equal(note.rawContent, text);
  const next = preserveLineEndings(
    text,
    text.replaceAll("\r\n", "\n").replace("Hello", "សួស្តី")
  );
  assert.equal(next, text.replace("Hello", "សួស្តី"));
  await repo.saveNote(edit(note, next));
  await repo.toggleFavorite(note.id);
  await repo.savePreferences({ mapMode: "graph", recentNotes: [note.id] });
  const restarted = new FilesystemRepository(config);
  assert.equal((await restarted.getNote(note.id)).rawContent, next);
  assert.deepEqual(await restarted.getFavorites(), [note.id]);
  assert.equal((await restarted.getPreferences()).mapMode, "graph");
  assert.deepEqual(fs.readdirSync(config.vault), ["Work"]);
  assert.deepEqual(fs.readdirSync(path.join(config.vault, input.folder)), [
    "គម្រោង.md",
  ]);
  assert.deepEqual(buildVaultIndex(await restarted.listNotes()).notes[0].tags, [
    "ការងារ",
  ]);
});

test("competing saves, stale editor, revisions and non-destructive recovery", async (t) => {
  const { repo, config } = setup(t);
  const { note } = await repo.saveNote(input);
  const other = new FilesystemRepository(config);
  const [a, b] = await Promise.all([
    repo.saveNote(edit(note, "first")),
    other.saveNote(edit(note, "second")),
  ]);
  assert.equal(a.note.rawContent, "first");
  assert.equal(b.conflict.localContent, "second");
  assert.equal(b.conflict.externalContent, "first");
  await assert.rejects(repo.saveNote({ ...note, rawContent: "unversioned" }));
  const history = await other.history(note.id);
  assert.equal(history.length, 1);
  const restored = await other.recover(note.id, history[0]);
  assert.notEqual(restored.id, note.id);
  assert.equal(restored.rawContent, input.rawContent);
  assert.equal((await other.getNote(note.id)).rawContent, "first");
});

test("changed, created, removed and renamed files invalidate a snapshot", async (t) => {
  const { repo, config } = setup(t);
  const { note } = await repo.saveNote(input);
  const original = await repo.snapshot();
  assert.equal((await repo.snapshot(original.revision)).notes, undefined);
  const file = path.join(config.vault, note.id);
  fs.writeFileSync(file, "external [[Root]]");
  fs.writeFileSync(path.join(config.vault, "Root.md"), "target");
  const changed = await repo.snapshot(original.revision);
  assert.equal(buildVaultIndex(changed.notes).totalRealLinks, 1);
  assert.equal(
    (await repo.saveNote(edit(note, "local"))).conflict.externalContent,
    "external [[Root]]"
  );
  fs.renameSync(file, path.join(config.vault, "Renamed.md"));
  const removed = await repo.saveNote(edit(note, "do not recreate"));
  assert.equal(removed.note, null);
  assert.equal(removed.conflict?.deleted, true);
  assert.equal(fs.existsSync(file), false);
  assert.equal(
    buildVaultIndex(await repo.listNotes()).notesById["Renamed.md"].folder,
    "/"
  );
  fs.unlinkSync(path.join(config.vault, "Root.md"));
  assert.equal((await repo.listNotes()).length, 1);
});

test("local note embeds preserve raw Markdown and never resolve remote or escaping paths", async t => {
  const { repo } = setup(t);
  const { note } = await repo.saveNote({ ...input, folder: "/", title: "Local" });
  const rawContent = "![[./Local]] ![[../Local]] ![[https://invalid.example/a]] ![pixel](https://invalid.example/p.png) `![[Code]]`";
  const source = await repo.saveNote({ title: "Embeds", folder: "/", rawContent });
  const entry = buildVaultIndex(await repo.listNotes()).notesById[source.note.id];
  assert.deepEqual(entry.outgoingLinks.map(l => l.targetId), [note.id, null]);
  assert.equal(entry.rawContent, rawContent);
});

test("block references ignore code and refresh when the anchor changes", async t => {
  const { repo } = setup(t);
  const { note } = await repo.saveNote({ ...input, title: "Block", rawContent: "Line ^abc-1\n~~~\ncode ^hidden\n~~~" });
  const source = await repo.saveNote({ ...input, rawContent: "[[Block#^abc-1]] [[Block#^hidden]]" });
  const index = buildVaultIndex(await repo.listNotes());
  assert.deepEqual(index.notesById[source.note.id].outgoingLinks.map(l => l.status), ["resolved", "missing-heading"]);
  await repo.saveNote(edit(note, "Line ^abc-1\nRepeated ^abc-1"));
  const next = updateVaultIndex(await repo.listNotes(), index);
  assert.equal(next.notesById[source.note.id].outgoingLinks[0].status, "missing-heading");
});

test("relative links resolve inside the indexed vault only", async t => {
  const { repo } = setup(t);
  const { note } = await repo.saveNote({ ...input, folder: "Docs", title: "Two Words", rawContent: "# Plan" });
  const rawContent = "[[../Two Words]] [go](../Two%20Words.md#Plan) [[../../../Docs/Two Words]] [remote](https://invalid.example/a.md) `[[./code]]`";
  const source = await repo.saveNote({ ...input, folder: "Docs/Sub", rawContent });
  const entry = buildVaultIndex(await repo.listNotes()).notesById[source.note.id];
  assert.deepEqual(entry.outgoingLinks.map(l => l.targetId), [note.id, note.id, null]);
  assert.equal(entry.rawContent, rawContent);
});

test("an explicit root path resolves a duplicate title", async t => {
  const { repo } = setup(t);
  await repo.saveNote({ ...input, title: "Target" });
  await repo.saveNote({ ...input, title: "Target", folder: "/" });
  const { note } = await repo.saveNote({ ...input, rawContent: "[[/Target]]" });
  assert.equal(buildVaultIndex(await repo.listNotes()).notesById[note.id].outgoingLinks[0].targetId, "Target.md");
});

test("duplicate filenames, ambiguous titles, heading links, aliases, code and search", async (t) => {
  const { repo } = setup(t);
  const { note } = await repo.saveNote({
    ...input,
    title: "Target",
    rawContent:
      "---\naliases:\n  - Unique\ntags: [dev]\n---\n## Heading\nសួស្តី #work/project",
  });
  const duplicate = await repo.saveNote({ ...input, title: "target" });
  assert.equal(duplicate.note.title, "target 2");
  await repo.saveNote({ ...input, folder: "Other", title: "Target" });
  const source = (
    await repo.saveNote({
      title: "Source",
      folder: "/",
      rawContent:
        "# Local\n[[Target]] [[Unique#Heading|go]] [[Work/2026/Target]] [[Unique#Absent]] [[Missing]] [[#Local]]\n`[[Inline]]`\n~~~ts\n[[Hidden]] #hidden\n~~~",
    })
  ).note;
  const index = buildVaultIndex(await repo.listNotes());
  const links = index.notesById[source.id].outgoingLinks;
  assert.deepEqual(
    links.map((l) => l.status),
    [
      "ambiguous",
      "resolved",
      "resolved",
      "missing-heading",
      "unresolved",
      "resolved",
    ]
  );
  assert.equal(links[0].targetId, null);
  assert.deepEqual(new Set(links[0].candidateIds), new Set([note.id, "Other/Target.md"]));
  assert.equal(index.notesById[note.id].hasDuplicateTitle, true);
  assert.equal(index.notesById[source.id].hasDuplicateTitle, false);
  for (const path of ["work/2026/target.md", "Work/2026/Target", "Other/Target.md"]) {
    assert.equal(searchNotes(index.notes, path)[0].id, path.startsWith("Other") ? "Other/Target.md" : note.id);
  }
  assert.equal(links[1].label, "go");
  assert.equal(index.notesById[note.id].backlinks.length, 2);
  assert.equal(index.totalRealLinks, 1);
  assert.equal(
    searchNotes(index.notes, "សួស្តី", input.folder, "dev")[0].id,
    note.id
  );
  assert.equal(searchNotes(index.notes, "Unique")[0].id, note.id);
  assert.equal(searchNotes(index.notes, "#work/project")[0].id, note.id);
  assert.equal(searchNotes(index.notes, "target", "Other").length, 1);
  for (const mode of ["graph", "black-hole", "galaxy"]) {
    const layout = computeSpatialLayout(
      mode,
      "galaxy",
      index.notes,
      index.edges,
      index.unresolvedNodes
    );
    assert.equal(Object.keys(layout.notePositions).length, 4);
    assert.equal(layout.clusterAnchors.length, 3);
    assert.ok(
      Object.values(layout.notePositions).flat().every(Number.isFinite)
    );
  }
});

test("vault boundaries, read-only mode, links and settings validation", async (t) => {
  const { repo, dir, config } = setup(t);
  const outside = path.join(dir, "private.md");
  fs.writeFileSync(outside, "untouched");
  fs.symlinkSync(dir, path.join(config.vault, "escape"));
  fs.symlinkSync(outside, path.join(config.vault, "linked.md"));
  for (const id of [
    "../private.md",
    outside,
    ".obsidian/key.md",
    "escape/private.md",
    "linked.md",
    "file.txt",
    "a\\b.md",
    "a//b.md",
  ]) {
    await assert.rejects(repo.getNote(id));
    await assert.rejects(
      repo.saveNote({ ...input, id, expectedVersion: "bad" })
    );
  }
  for (const folder of ["../", ".git", "escape", "a/../b", "//", "/absolute"]) {
    await assert.rejects(repo.saveNote({ ...input, folder }));
  }
  assert.equal((await repo.listNotes()).length, 0);
  await assert.rejects(repo.saveNote({ ...input, title: "../private" }));
  await assert.rejects(repo.recover("ok.md", "../private.md"));
  await assert.rejects(repo.savePreferences({ mapMode: "invalid" }));
  await assert.rejects(repo.savePreferences({ vault: dir }));
  const readonly = new FilesystemRepository({ ...config, writable: false });
  await assert.rejects(readonly.saveNote(input));
  await assert.rejects(readonly.createFolder("No"));
  assert.throws(
    () => new FilesystemRepository({ ...config, vault: process.cwd() })
  );
  assert.equal(fs.readFileSync(outside, "utf8"), "untouched");
  fs.linkSync(outside, path.join(config.vault, "hard.md"));
  await assert.rejects(repo.getNote("hard.md"));
});

test("weekly review crosses years and excludes done, fenced and older tasks", async t => {
  const { repo } = setup(t);
  for (const title of ["2026-12-27", "2026-12-28", "2027-01-03", "2027-01-04"])
    await repo.saveNote({ title, folder: "Journal", rawContent:
      "- [ ] pending\n- [x] done\n[[Missing]]\n~~~\n- [ ] ignored\n~~~" });
  const result = weeklyReview(buildVaultIndex(await repo.listNotes()).notes, "Journal", new Date(2027, 0, 1));
  assert.equal(result.title, "Week of 2026-12-28");
  assert.deepEqual(result.days.map(d => d.note.title), ["2026-12-28", "2027-01-03"]);
  assert.deepEqual(result.days[0].items, ["- [ ] pending", "- Check `[[Missing]]`"]);
});

test("daily settings respect midnight and preserve an existing nested journal", async t => {
  const { repo, config } = setup(t);
  const before = getLocalTodayDateString(new Date(2026, 11, 31, 23, 59));
  const after = getLocalTodayDateString(new Date(2027, 0, 1));
  assert.equal(before, "2026-12-31");
  assert.equal(after, "2027-01-01");
  await repo.savePreferences({ journalFolder: "Notes/Daily", dailyTemplate: "# {{date}}" });
  const { journalFolder, dailyTemplate } = await new FilesystemRepository(config).getPreferences();
  const daily = { folder: journalFolder, title: after, openExisting: true,
    rawContent: buildDailyNoteTemplate(after, false, dailyTemplate) };
  const { note } = await repo.saveNote(daily);
  assert.equal(note.id, "Notes/Daily/2027-01-01.md");
  assert.equal((await repo.saveNote({ ...daily, rawContent: "changed" })).note.rawContent, "# 2027-01-01");
  assert.equal((await repo.listNotes()).length, 1);
  await assert.rejects(repo.savePreferences({ journalFolder: "../outside" }));
});

test("daily note creation is idempotent, linked drafts keep their source intact", async (t) => {
  const { repo } = setup(t);
  const daily = {
    title: "2026-12-29",
    folder: "Journal",
    rawContent: buildDailyNoteTemplate("2026-12-29", false),
    openExisting: true,
  };
  const { note } = await repo.saveNote(daily);
  assert.equal((await repo.saveNote(daily)).note.id, note.id);
  for (const agent of ["agy", "codex", "claude-code", "codex"]) {
    const draft = await repo.createLinkedDraft({
      sourceNoteId: note.id,
      sourceTitle: "false",
      agent,
      taskPrompt: "Review",
      responseMarkdown: "# Reviewed\nខ្មែរ",
    });
    assert.match(draft.path, /^AI Lab\/Drafts\//);
    assert.match(draft.rawContent, /reviewedAt: \d{4}-/);
    assert.ok(draft.rawContent.includes("ខ្មែរ"));
  }
  const index = buildVaultIndex(await repo.listNotes());
  assert.equal(index.notes.length, 5);
  assert.equal(index.notesById[note.id].backlinks.length, 4);
  assert.equal(index.notesById[note.id].rawContent, daily.rawContent);
});

test("disk demo seeds once, browser demo stays available", async (t) => {
  const { config } = setup(t);
  const demo = new FilesystemRepository({ dataDir: config.dataDir });
  assert.equal((await demo.listNotes()).length, 22);
  assert.equal((await new DemoVaultRepository().listNotes()).length, 22);
  const note = await demo.getNote("Projects/NovaChat.md");
  await demo.saveNote(edit(note, "edited"));
  const restarted = new FilesystemRepository({ dataDir: config.dataDir });
  assert.equal((await restarted.getNote(note.id)).rawContent, "edited");
});

test("body edits reuse layout while new links invalidate it", async (t) => {
  const { repo } = setup(t);
  await repo.saveNote(input);
  await repo.saveNote({ ...input, title: "Other" });
  const notes = await repo.listNotes();
  const first = buildVaultIndex(notes);
  const changed = { ...notes[0], rawContent: "updated text" };
  const next = updateVaultIndex([changed, notes[1]], first);
  assert.equal(next.spatialNotes, first.spatialNotes);
  assert.equal(next.notes[1], first.notes[1]);
  assert.equal(searchNotes(next.notes, "updated")[0].id, changed.id);
  const linked = updateVaultIndex(
    [{ ...changed, rawContent: `[[${notes[1].title}]]` }, notes[1]],
    next
  );
  assert.notEqual(linked.spatialNotes, next.spatialNotes);
  assert.equal(linked.totalRealLinks, 1);
});

test("API requires loopback origin, JSON, a matching vault and read-write permission", async (t) => {
  const { config } = setup(t);
  process.env.ORBIT_DATA_DIR = config.dataDir;
  process.env.ORBIT_VAULT_PATH = config.vault;
  delete process.env.ORBIT_ALLOW_WRITES;
  const { POST } = await import("../src/app/api/vault/route.ts");
  const request = (action, vaultKey, overrides = {}) => {
    const body = JSON.stringify({ action, vaultKey, input });
    const headers = {
      host: "127.0.0.1:3000",
      origin: "http://127.0.0.1:3000",
      "content-type": "application/json",
      "content-length": String(Buffer.byteLength(body)),
      ...overrides,
    };
    return POST(
      new Request("http://127.0.0.1:3000/api/vault", {
        method: "POST",
        headers,
        body,
      })
    );
  };
  for (const headers of [
    { host: "external.invalid" },
    { origin: "null" },
    { origin: "http://localhost:1234" },
    { "content-type": "text/plain" },
  ]) {
    assert.equal((await request("snapshot", undefined, headers)).status, 403);
  }
  const initial = await request("snapshot");
  assert.equal(initial.headers.get("cache-control"), "no-store");
  const { vaultKey, writable } = await initial.json();
  assert.equal(writable, false);
  assert.equal((await request("save", vaultKey)).status, 400);
  assert.equal((await request("save", "old")).status, 409);
  assert.equal((await request("snapshot", "old")).status, 409);
  assert.equal((await request("save")).status, 409);
  assert.deepEqual(fs.readdirSync(config.vault), []);
});

test("invalid data directories and symlink swaps cannot redirect saves", async (t) => {
  const { dir, repo, config } = setup(t);
  const { note } = await repo.saveNote(input);
  const folder = path.join(config.vault, "Work");
  fs.renameSync(folder, path.join(dir, "moved"));
  fs.symlinkSync(path.join(dir, "moved"), folder);
  await assert.rejects(repo.saveNote(edit(note, "redirected")));
  assert.equal(
    fs.readFileSync(path.join(dir, "moved", "2026", "គម្រោង.md"), "utf8"),
    input.rawContent
  );
  assert.equal((await repo.listNotes()).length, 0);
  const dataDir = path.join(config.vault, "settings");
  assert.throws(() => new FilesystemRepository({ ...config, dataDir }));
  assert.equal(fs.existsSync(dataDir), false);
});

test("invalid UTF-8 and invalid inputs fail without overwriting notes", async (t) => {
  const { config, repo } = setup(t);
  const bad = path.join(config.vault, "bad.md");
  const bytes = Buffer.from([0x80, 0xff]);
  fs.writeFileSync(bad, bytes);
  await assert.rejects(repo.getNote("bad.md"));
  await assert.rejects(
    repo.saveNote({ ...input, id: "bad.md", expectedVersion: "" })
  );
  assert.deepEqual(fs.readFileSync(bad), bytes);
  await assert.rejects(repo.saveNote({ ...input, rawContent: "abc\0def" }));
  await assert.rejects(repo.saveNote({ ...input, rawContent: "\ud800" }));
  await assert.rejects(repo.createLinkedDraft({ agent: "unknown" }));
});

test("replacing a vault at the same path invalidates the old client and server", async (t) => {
  const { repo, config, dir } = setup(t);
  const { note } = await repo.saveNote(input);
  await repo.toggleFavorite(note.id);
  await repo.savePreferences({ mapMode: "graph" });
  await repo.saveNote(edit(note, "updated"));
  await repo.saveDraft(note.id, "original draft");
  const history = await repo.history(note.id);
  assert.equal(history.length, 1);
  fs.renameSync(config.vault, path.join(dir, "original"));
  fs.mkdirSync(config.vault);
  const next = new FilesystemRepository(config);
  await next.saveNote(input);
  await assert.rejects(repo.saveNote(edit(note, "wrong vault")), /changed/);
  await assert.rejects(repo.snapshot(), /changed/);
  assert.notEqual(repo.vaultKey, next.vaultKey);
  await assert.rejects(repo.savePreferences({ mapMode: "graph" }), /changed/);
  assert.deepEqual(await next.getFavorites(), []);
  assert.deepEqual(await next.getPreferences(), {});
  assert.deepEqual(await next.history(note.id), []);
  assert.deepEqual((await next.listDrafts(note.id)).drafts, []);
  assert.equal((await next.getNote(note.id)).rawContent, input.rawContent);
  fs.renameSync(config.vault, path.join(dir, "replacement"));
  fs.renameSync(path.join(dir, "original"), config.vault);
  const restored = new FilesystemRepository(config);
  assert.deepEqual(await restored.history(note.id), history);
  assert.equal((await restored.getDraft(note.id)).rawContent, "original draft");
  assert.equal((await restored.getPreferences()).mapMode, "graph");
});

test("saved searches persist filters and rerun on current notes", async t => {
  const { repo, config } = setup(t);
  const savedSearch = { query: "idea", folder: "Work", tag: "plan" };
  await repo.savePreferences({ savedSearch });
  const restarted = new FilesystemRepository(config);
  const { query, folder, tag } = (await restarted.getPreferences()).savedSearch;
  const run = async () => searchNotes(buildVaultIndex(await repo.listNotes()).notes, query, folder, tag);
  assert.equal((await run()).length, 0);
  const { note } = await repo.saveNote({ folder, title: "Idea", rawContent: "#plan" });
  await repo.saveNote({ folder, title: "Idea", rawContent: "#other" });
  assert.equal((await run()).length, 1);
  fs.unlinkSync(path.join(config.vault, note.id));
  assert.equal((await run()).length, 0);
  await assert.rejects(repo.savePreferences({ savedSearch: { ...savedSearch, folder: [] } }));
  await repo.savePreferences({ savedSearch: null });
  assert.equal((await restarted.getPreferences()).savedSearch, null);
});

test("storage totals count checkpoints once and leave recovery files intact", async t => {
  const { repo, config, dir } = setup(t);
  assert.deepEqual(repo.storageUsage(), { revisions: 0, drafts: 0, bytes: 0 });
  const { note } = await repo.saveNote(input);
  await repo.saveNote(edit(note, "updated"));
  await repo.saveDraft(note.id, "pending");
  const outside = path.join(dir, "outside");
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "private.md"), "excluded");
  const files = fs.readdirSync(repo.state, { recursive: true })
    .map(name => path.join(repo.state, name)).filter(file => fs.lstatSync(file).isFile());
  const before = files.map(file => fs.readFileSync(file));
  fs.symlinkSync(outside, path.join(repo.state, "history", "link"));
  const readonly = new FilesystemRepository({ ...config, writable: false });
  assert.deepEqual(readonly.storageUsage(), {
    revisions: 1, drafts: 1, bytes: before.reduce((sum, b) => sum + b.length, 0),
  });
  assert.deepEqual(files.map(file => fs.readFileSync(file)), before);
});

test("legacy state remains available offline without attaching to a reused path", async (t) => {
  const { config, repo } = setup(t);
  const legacy = path.join(config.dataDir, createHash("sha256").update(repo.root).digest("hex"));
  fs.mkdirSync(legacy);
  const file = path.join(legacy, "settings.json");
  const settings = JSON.stringify({ favorites: ["Prior.md"], preferences: {} });
  fs.writeFileSync(file, settings);
  const next = new FilesystemRepository(config);
  assert.deepEqual(await next.getFavorites(), []);
  assert.equal(fs.readFileSync(file, "utf8"), settings);
});

test("unreadable and hard-linked notes are counted without losing healthy notes", async (t) => {
  const { config, repo } = setup(t);
  await repo.saveNote(input);
  fs.writeFileSync(path.join(config.vault, "bad.md"), Buffer.from([255]));
  const foreign = path.join(config.dataDir, "foreign");
  fs.writeFileSync(foreign, "unrelated");
  fs.linkSync(foreign, path.join(config.vault, "linked.md"));
  const snapshot = await repo.snapshot();
  assert.equal(snapshot.skipped, 2);
  assert.deepEqual(snapshot.skipReasons, { encoding: 1, linked: 1 });
  const large = path.join(config.vault, "large.md");
  fs.writeFileSync(large, "private fixture");
  fs.truncateSync(large, 8 * 1024 * 1024 + 1);
  const report = await repo.snapshot(snapshot.revision);
  assert.equal(report.skipped, 3);
  assert.deepEqual(report.skipReasons, { encoding: 1, linked: 1, oversized: 1 });
  assert.equal(report.notes, undefined);
  assert.ok(!JSON.stringify(report).includes(config.vault));
  assert.ok(!JSON.stringify(report).includes("private fixture"));
  assert.equal(snapshot.notes.length, 1);
  await assert.rejects(repo.getNote("linked.md"));
  fs.writeFileSync(path.join(config.vault, "bad.md"), "fixed");
  assert.equal((await repo.snapshot(snapshot.revision)).notes.length, 2);
});

test("unsaved snapshots survive deletion and restart and only restore as copies", async (t) => {
  const { repo, config } = setup(t);
  const { note } = await repo.saveNote(input);
  const draft = "Unsaved ខ្មែរ\n";
  await repo.rescue(note.id, draft);
  assert.equal((await repo.getNote(note.id)).rawContent, note.rawContent);
  fs.unlinkSync(path.join(config.vault, note.id));
  const restarted = new FilesystemRepository(config);
  const [revision] = await restarted.history(note.id);
  assert.match(revision, /-unsaved-/);
  const copy = await restarted.recover(note.id, revision);
  assert.equal(copy.rawContent, draft);
  assert.equal(await restarted.getNote(note.id), null);
  await assert.rejects(repo.rescue("../foo.md", "secret"));
  await assert.rejects(repo.rescue(note.id, "\0"));
  await assert.rejects(
    new FilesystemRepository({ ...config, writable: false }).rescue(
      note.id,
      draft
    )
  );
});

test("a failed publication preserves the original, cleans staging and retains history", async (t) => {
  const { repo, config } = setup(t);
  const { note } = await repo.saveNote(input);
  const file = path.join(repo.root, note.id);
  const rename = fs.renameSync;
  const failure = t.mock.method(fs, "renameSync", (from, to) => {
    if (to === file)
      throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
    return rename(from, to);
  });
  await assert.rejects(repo.saveNote(edit(note, "failed")), /disk full/);
  failure.mock.restore();
  assert.equal(fs.readFileSync(file, "utf8"), note.rawContent);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), [path.basename(file)]);
  assert.equal((await repo.history(note.id)).length, 1);
  const changed = t.mock.method(fs, "renameSync", (from, to) => {
    rename(from, to);
    if (to === file) fs.writeFileSync(file, "other editor");
  });
  const result = await repo.saveNote(edit(note, "mine"));
  changed.mock.restore();
  assert.equal(result.conflict.localContent, "mine");
  assert.equal(result.conflict.externalContent, "other editor");
});

test("a process killed before rename leaves a readable original and a restorable backup", async (t) => {
  const { spawnSync } = await import("node:child_process");
  const { repo, config, dir } = setup(t);
  const { note } = await repo.saveNote(input);
  const backup = path.join(dir, "backup");
  fs.cpSync(config.vault, backup, { recursive: true });
  const child = spawnSync(process.execPath, [
    "--input-type=module",
    "-e",
    `
    import fs from 'node:fs';
    import {FilesystemRepository} from './src/lib/vault/filesystem.ts';
    fs.renameSync=()=>process.kill(process.pid,"SIGKILL");
    await new FilesystemRepository(${JSON.stringify(config)}).saveNote(${JSON.stringify(edit(note, "interrupted"))});
  `,
  ]);
  assert.equal(child.signal, "SIGKILL");
  assert.equal(
    (await new FilesystemRepository(config).listNotes())[0].rawContent,
    note.rawContent
  );
  await repo.saveNote(edit(note, "changed"));
  const restored = path.join(dir, "restored");
  fs.cpSync(backup, restored, { recursive: true });
  assert.equal(
    (
      await new FilesystemRepository({ ...config, vault: restored }).getNote(
        note.id
      )
    ).rawContent,
    note.rawContent
  );
});

test("quoted aliases, empty and extended code fences, CR newlines", () => {
  const notes = [
    {
      ...input,
      id: "A.md",
      path: "A.md",
      title: "A",
      rawContent:
        "---\naliases: [\"Last, First\", 'Other, Name']\n---\n```\n```\n[[B]]\n  ~~~~\n[[hidden]] #hidden\n  ~~~~\n[[B]]",
    },
    {
      ...input,
      id: "B.md",
      path: "B.md",
      title: "B",
      rawContent: "[[Last, First]] [[Other, Name]]",
    },
  ];
  const index = buildVaultIndex(notes);
  assert.equal(index.notes[0].backlinks.length, 2);
  assert.equal(index.notes[1].backlinks.length, 2);
  assert.deepEqual(index.notes[0].tags, []);
  assert.equal(preserveLineEndings("A\rB\r", "A\nខ្មែរ\n"), "A\rខ្មែរ\r");
});

test("browser demo reports failed persistence without claiming a successful edit", async (t) => {
  const original = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    },
  };
  t.after(() => {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  });
  const repo = new DemoVaultRepository();
  const [note] = await repo.listNotes();
  await assert.rejects(repo.saveNote(edit(note, "unsaved")), /quota/);
  assert.equal((await repo.getNote(note.id)).rawContent, note.rawContent);
  await assert.rejects(repo.toggleFavorite(note.id), /quota/);
  await assert.rejects(repo.savePreferences({ paused: true }), /quota/);
});

test("phase 3.5 graph neighborhoods: isolated, single link, cycles, ambiguous titles and hubs", () => {
  const notes = [
    {
      id: "Projects/Hub.md",
      path: "Projects/Hub.md",
      folder: "Projects",
      title: "Hub",
      rawContent: "# Hub\n[[CycleA]] [[Leaf1]] [[Leaf2]] [[Dup]]",
      updatedAt: "2026-12-30T00:00:00.000Z",
      isDemo: true,
    },
    {
      id: "Projects/CycleA.md",
      path: "Projects/CycleA.md",
      folder: "Projects",
      title: "CycleA",
      rawContent: "# CycleA\n[[CycleB]]",
      updatedAt: "2026-12-30T00:00:00.000Z",
      isDemo: true,
    },
    {
      id: "Projects/CycleB.md",
      path: "Projects/CycleB.md",
      folder: "Projects",
      title: "CycleB",
      rawContent: "# CycleB\n[[CycleC]]",
      updatedAt: "2026-12-30T00:00:00.000Z",
      isDemo: true,
    },
    {
      id: "Projects/CycleC.md",
      path: "Projects/CycleC.md",
      folder: "Projects",
      title: "CycleC",
      rawContent: "# CycleC\n[[CycleA]]",
      updatedAt: "2026-12-30T00:00:00.000Z",
      isDemo: true,
    },
    {
      id: "Development/Leaf1.md",
      path: "Development/Leaf1.md",
      folder: "Development",
      title: "Leaf1",
      rawContent: "# Leaf1\n[[SecondHop]]",
      updatedAt: "2026-12-30T00:00:00.000Z",
      isDemo: true,
    },
    {
      id: "Development/Leaf2.md",
      path: "Development/Leaf2.md",
      folder: "Development",
      title: "Leaf2",
      rawContent: "# Leaf2",
      updatedAt: "2026-12-30T00:00:00.000Z",
      isDemo: true,
    },
    {
      id: "Development/SecondHop.md",
      path: "Development/SecondHop.md",
      folder: "Development",
      title: "SecondHop",
      rawContent: "# SecondHop",
      updatedAt: "2026-12-30T00:00:00.000Z",
      isDemo: true,
    },
    {
      id: "Resources/Dup.md",
      path: "Resources/Dup.md",
      folder: "Resources",
      title: "Dup",
      rawContent: "# Dup A",
      updatedAt: "2026-12-30T00:00:00.000Z",
      isDemo: true,
    },
    {
      id: "University/Dup.md",
      path: "University/Dup.md",
      folder: "University",
      title: "Dup",
      rawContent: "# Dup B",
      updatedAt: "2026-12-30T00:00:00.000Z",
      isDemo: true,
    },
    {
      id: "Journal/Isolated.md",
      path: "Journal/Isolated.md",
      folder: "Journal",
      title: "Isolated",
      rawContent: "# Isolated\nNo outgoing or incoming links.",
      updatedAt: "2026-12-30T00:00:00.000Z",
      isDemo: true,
    },
  ];

  const index = buildVaultIndex(notes);
  const validIds = new Set(index.notes.map((n) => n.id));

  // 1. Isolated note has 0 direct and 0 second-degree neighbors
  const isolated = computeGraphNeighborhood("Journal/Isolated.md", validIds, index.edges);
  assert.equal(isolated.directIds.length, 0);
  assert.equal(isolated.secondIds.length, 0);

  // 2. Single-link leaf (SecondHop <- Leaf1 <- Hub)
  const singleLink = computeGraphNeighborhood("Development/SecondHop.md", validIds, index.edges);
  assert.deepEqual(singleLink.directIds, ["Development/Leaf1.md"]);
  assert.deepEqual(singleLink.secondIds, ["Projects/Hub.md"]);

  // 3. Hub with ambiguous [[Dup]]: ambiguous links must NEVER fabricate graph edges
  const hub = computeGraphNeighborhood("Projects/Hub.md", validIds, index.edges);
  assert.deepEqual(hub.directIds, [
    "Development/Leaf1.md",
    "Development/Leaf2.md",
    "Projects/CycleA.md",
  ]);
  assert.ok(!hub.directIds.includes("Resources/Dup.md"));
  assert.ok(!hub.directIds.includes("University/Dup.md"));
  assert.deepEqual(hub.secondIds, [
    "Development/SecondHop.md",
    "Projects/CycleB.md",
    "Projects/CycleC.md",
  ]);

  // 4. Cycle A -> B -> C -> A: center and 1st-degree nodes never leak into 2nd-degree
  const cycle = computeGraphNeighborhood("Projects/CycleA.md", validIds, index.edges);
  assert.deepEqual(cycle.directIds, [
    "Projects/CycleB.md",
    "Projects/CycleC.md",
    "Projects/Hub.md",
  ]);
  for (const id of cycle.directIds) {
    assert.ok(!cycle.secondIds.includes(id));
  }
  assert.ok(!cycle.secondIds.includes("Projects/CycleA.md"));
});

test("phase 3.5 deterministic spatial layouts, solar-system roles and zero decorative leakage", () => {
  const demoIndex = buildVaultIndex(DEMO_VAULT_NOTES);
  assert.equal(demoIndex.notes.length, 22);

  for (const mode of ["black-hole", "galaxy", "graph"]) {
    const first = computeSpatialLayout(
      mode,
      "galaxy",
      demoIndex.notes,
      demoIndex.edges,
      demoIndex.unresolvedNodes
    );
    const second = computeSpatialLayout(
      mode,
      "galaxy",
      [...demoIndex.notes],
      [...demoIndex.edges],
      demoIndex.unresolvedNodes
    );
    assert.equal(
      Object.keys(first.notePositions).length,
      demoIndex.notes.length,
      `Mode ${mode} must emit exact real note count without decorative stars`
    );
    assert.deepEqual(first.notePositions, second.notePositions);

    if (mode === "black-hole") {
      for (const [id, pos] of Object.entries(first.notePositions)) {
        const radial = Math.hypot(pos[0], pos[1], pos[2]);
        assert.ok(
          radial > 6.5,
          `Black Hole note ${id} must orbit outside central shadow (got r=${radial})`
        );
      }
    }
  }

  // Focused Solar-System Orrery on NovaChat
  const novaId = "Projects/NovaChat.md";
  const focused = computeSpatialLayout(
    "graph",
    "galaxy",
    demoIndex.notes,
    demoIndex.edges,
    demoIndex.unresolvedNodes,
    { focusedNoteId: novaId, neighborDepth: 2 }
  );
  assert.deepEqual(focused.notePositions[novaId], [0, 0, 0]);
  assert.equal(focused.nodeRoles[novaId], "center");

  const demoValidIds = new Set(demoIndex.notes.map((n) => n.id));
  const novaNeighborhood = computeGraphNeighborhood(novaId, demoValidIds, demoIndex.edges);
  assert.ok(novaNeighborhood.directIds.includes("Development/WebSockets.md"));
  for (const d1 of novaNeighborhood.directIds) {
    assert.equal(focused.nodeRoles[d1], "direct");
    const r1 = Math.hypot(...focused.notePositions[d1]);
    assert.ok(r1 > 4.5 && r1 < 9.2, `Direct neighbor ${d1} on inner orbit (r=${r1})`);
  }
  for (const d2 of novaNeighborhood.secondIds) {
    assert.equal(focused.nodeRoles[d2], "second");
    const r2 = Math.hypot(...focused.notePositions[d2]);
    assert.ok(r2 > 9.5 && r2 < 15.0, `Second neighbor ${d2} on outer orbit (r=${r2})`);
  }

  // Scale invariant: 1,000 and 10,000 benchmark generators keep exact real note counts
  for (const count of [1000, 10000]) {
    const bench = buildVaultIndex(generateBenchmarkNotes(count));
    assert.equal(bench.notes.length, count);
    const folderSum = Object.values(bench.folderCounts).reduce((a, b) => a + b, 0);
    assert.equal(folderSum, count);
  }
});

test("focused hub keeps 64 neighbors on stable orbits when input order changes", () => {
  const notes = generateBenchmarkNotes(100).slice(0, 65);
  const [hub, ...neighbors] = notes;
  const edges = neighbors.map(({ id }) => ({
    id,
    kind: "wikilink",
    sourceId: hub.id,
    targetId: id,
  }));
  const focus = (items) =>
    computeSpatialLayout("graph", "galaxy", items, edges, [], {
      focusedNoteId: hub.id,
      neighborDepth: 1,
    });
  const layout = focus(notes);
  assert.deepEqual(layout.notePositions, focus(notes.toReversed()).notePositions);
  assert.ok(layout.orbitalRings.length > 1);
  assert.equal(new Set(Object.values(layout.notePositions).map(String)).size, 65);
  for (const { id } of neighbors) assert.equal(layout.nodeRoles[id], "direct");
});

test("phase 3.5 view history Back stack restores exact node, camera pose, zoom and filters", async (t) => {
  let stack = [];
  const novaSnap = {
    mapMode: "graph",
    selectedNoteId: "Projects/NovaChat.md",
    selectedFolder: null,
    focusedAnchorId: "Projects/NovaChat.md",
    focusedFolder: null,
    cameraPose: {
      position: [1.4, 3.8, 12.6],
      target: [0, 0, 0],
    },
    neighborDepth: 2,
    hiddenFolders: ["Journal"],
    showOrphans: true,
    showUnresolved: false,
  };

  stack = pushViewHistory(stack, novaSnap);
  // Mutating original arrays after pushing must not corrupt stored snapshot
  novaSnap.cameraPose.position[2] = 999;
  novaSnap.hiddenFolders.push("Resources");

  const webSocketsSnap = {
    ...novaSnap,
    selectedNoteId: "Development/WebSockets.md",
    focusedAnchorId: "Development/WebSockets.md",
    cameraPose: {
      position: [-2.5, 4.1, 11.2],
      target: [5.8, 0.2, -1.1],
    },
    hiddenFolders: ["Journal"],
  };
  stack = pushViewHistory(stack, webSocketsSnap);
  assert.equal(stack.length, 2);

  const step1 = popViewHistory(stack);
  assert.equal(step1.entry.selectedNoteId, "Development/WebSockets.md");
  assert.deepEqual(step1.entry.cameraPose.position, [-2.5, 4.1, 11.2]);

  const step2 = popViewHistory(step1.remaining);
  assert.equal(step2.entry.selectedNoteId, "Projects/NovaChat.md");
  assert.equal(step2.entry.focusedAnchorId, "Projects/NovaChat.md");
  assert.deepEqual(step2.entry.cameraPose.position, [1.4, 3.8, 12.6]);
  assert.deepEqual(step2.entry.cameraPose.target, [0, 0, 0]);
  assert.equal(step2.entry.neighborDepth, 2);
  assert.deepEqual(step2.entry.hiddenFolders, ["Journal"]);
  assert.equal(step2.remaining.length, 0);
  assert.equal(popViewHistory(step2.remaining).entry, null);

  // Also verify showOrbitalGuides preference + demo note save & reopen roundtrip
  const { config, repo } = setup(t);
  const created = await repo.saveNote({
    title: "NovaChat",
    folder: "Projects",
    rawContent: "# NovaChat\nReal link to [[WebSockets]]",
  });
  await repo.savePreferences({ showOrbitalGuides: false, neighborDepth: 2 });
  const reopened = new FilesystemRepository(config);
  const prefs = await reopened.getPreferences();
  assert.equal(prefs.showOrbitalGuides, false);
  assert.equal(prefs.neighborDepth, 2);
  const reloadedNote = await reopened.getNote(created.note.id);
  assert.equal(reloadedNote.rawContent, "# NovaChat\nReal link to [[WebSockets]]");
});

test("phase 4.2 durable draft checkpoints, crash recovery, deduplicated rescueDraft and read-only guard", async (t) => {
  const { config, repo } = setup(t);
  const { note } = await repo.saveNote({
    title: "DraftTarget",
    folder: "Projects",
    rawContent: "# DraftTarget\nOriginal content សួស្តី\n",
  });

  // Save a large (>60 KiB) in-progress draft without altering the disk Markdown file
  const largeDraft = "# DraftTarget\nខ្មែរ " + "y".repeat(72000);
  await repo.saveDraft(note.id, largeDraft, note.version);
  assert.equal(
    (await repo.getNote(note.id)).rawContent,
    "# DraftTarget\nOriginal content សួស្តី\n"
  );

  // Fresh repository instance (simulated restart / crash) recovers exact draft
  const restarted = new FilesystemRepository(config);
  const draft = await restarted.getDraft(note.id);
  assert.equal(draft?.id, note.id);
  assert.equal(draft?.rawContent, largeDraft);
  assert.equal(draft?.baseVersion, note.version);

  // rescueDraft promotes the durable draft to unsaved history and deduplicates repeats
  await restarted.rescueDraft(note.id);
  await restarted.rescueDraft(note.id);
  const history = await restarted.history(note.id);
  assert.equal(history.length, 1);
  assert.ok(history[0].includes("-unsaved-"));
  const recoveredCopy = await restarted.recover(note.id, history[0]);
  assert.equal(recoveredCopy.rawContent, largeDraft);

  // Read-only mode permits reading history/drafts but rejects mutations
  const readonly = new FilesystemRepository({ ...config, writable: false });
  assert.equal((await readonly.getDraft(note.id))?.rawContent, largeDraft);
  assert.equal((await readonly.history(note.id)).length, 1);
  await assert.rejects(readonly.saveDraft(note.id, "nope"));
  await assert.rejects(readonly.clearDraft(note.id));
  await assert.rejects(readonly.rescueDraft(note.id));
  await assert.rejects(readonly.recover(note.id, history[0]));

  // Saving the note cleanly with the matching sessionId clears only that session's draft slot
  const saved = await restarted.saveNote({
    ...edit(note, "# DraftTarget\nSaved cleanly\n"),
    sessionId: "default-session",
  });
  assert.equal(saved.conflict, undefined);
  assert.equal(await restarted.getDraft(note.id, "default-session"), null);
});

test("phase 4.2 external deletion, parent removal and mid-save race return structured conflicts", async (t) => {
  const { config, repo } = setup(t);
  const { note } = await repo.saveNote({
    title: "Vanishing",
    folder: "Projects/Nested",
    rawContent: "v1",
  });

  // Delete note externally -> saveNote returns deleted conflict instead of throwing
  fs.unlinkSync(path.join(config.vault, note.id));
  const delRes = await repo.saveNote(edit(note, "local unsaved edit"));
  assert.equal(delRes.note, null);
  assert.equal(delRes.conflict?.deleted, true);
  assert.equal(delRes.conflict?.localContent, "local unsaved edit");

  // Also remove parent directory externally -> still returns deleted conflict cleanly
  fs.rmSync(path.join(config.vault, "Projects/Nested"), { recursive: true, force: true });
  const dirRes = await repo.saveNote(edit(note, "still kept"));
  assert.equal(dirRes.note, null);
  assert.equal(dirRes.conflict?.deleted, true);

  // Rapid repeated edits & file permission preservation (0o644)
  const { note: permNote } = await repo.saveNote({
    title: "PermCheck",
    folder: "Projects",
    rawContent: "step 0",
  });
  const permFile = path.join(config.vault, permNote.id);
  fs.chmodSync(permFile, 0o644);
  let cur = permNote;
  for (let i = 1; i <= 6; i++) {
    const res = await repo.saveNote(edit(cur, `step ${i} ខ្មែរ`));
    assert.equal(res.conflict, undefined);
    cur = res.note;
  }
  assert.equal(cur.rawContent, "step 6 ខ្មែរ");
  assert.equal(fs.statSync(permFile).mode & 0o777, 0o644);
  assert.equal((await repo.history(permNote.id)).length, 6);
});

test("phase 4.2 safe copy titles for Obsidian special chars, long Khmer names and concurrent EEXIST", async (t) => {
  const { config, repo } = setup(t);
  fs.mkdirSync(path.join(config.vault, "Projects"), { recursive: true });

  // Pre-existing Obsidian file containing [, ], #, |
  const specialPath = path.join(config.vault, "Projects/Meeting [2026] #1 | Draft.md");
  fs.writeFileSync(specialPath, "original special");
  const special = await repo.getNote("Projects/Meeting [2026] #1 | Draft.md");
  assert.ok(special);
  await repo.saveNote(edit(special, "updated special"));
  const specialHist = await repo.history(special.id);
  assert.equal(specialHist.length, 1);
  const specialRecovered = await repo.recover(special.id, specialHist[0]);
  assert.equal(specialRecovered.rawContent, "original special");

  // Long Khmer UTF-8 filename (> 210 bytes) safely trims below 255 bytes on recovery copy
  const longKhmerTitle = "កំណត់ហេតុ".repeat(9); // 81 chars * 3 = 243 bytes!
  const safeTitle = makeSafeCopyTitle(longKhmerTitle, " (Orbit copy)");
  assert.ok(Buffer.byteLength(`${safeTitle} 999.md`) <= 255);
  assert.equal(Buffer.from(safeTitle).toString(), safeTitle);

  const longFile = path.join(config.vault, "Projects", `${longKhmerTitle.slice(0, 78)}.md`);
  fs.writeFileSync(longFile, "khmer v1");
  const longNote = await repo.getNote(`Projects/${path.basename(longFile)}`);
  await repo.saveNote(edit(longNote, "khmer v2"));
  const longHist = await repo.history(longNote.id);
  const longRec = await repo.recover(longNote.id, longHist[0]);
  assert.equal(longRec.rawContent, "khmer v1");

  // Concurrent EEXIST resilience on linkSync for openExisting (Today) and new notes
  const originalLink = fs.linkSync;
  let injected = false;
  fs.linkSync = (src, dest) => {
    if (!injected && String(dest).endsWith("Concurrent.md")) {
      injected = true;
      fs.writeFileSync(dest, "created by peer tab");
      const err = new Error("EEXIST");
      err.code = "EEXIST";
      throw err;
    }
    return originalLink(src, dest);
  };
  t.after(() => {
    fs.linkSync = originalLink;
  });
  const created = await repo.saveNote({
    title: "Concurrent",
    folder: "Projects",
    rawContent: "my new note",
  });
  assert.equal(created.note.id, "Projects/Concurrent 2.md");
  assert.equal(created.note.rawContent, "my new note");
  assert.equal(
    fs.readFileSync(path.join(config.vault, "Projects/Concurrent.md"), "utf8"),
    "created by peer tab"
  );
});

test("phase 4.2 unreadable/odd subdirectories and corrupt settings.json do not block vault access", async (t) => {
  const { config, repo } = setup(t);
  await repo.saveNote({
    title: "Healthy",
    folder: "Projects",
    rawContent: "# Healthy\nStill readable!",
  });

  // Oddly named folder (leading/trailing space) + restricted 0o000 folder
  const spaceDir = path.join(config.vault, "Archive ");
  fs.mkdirSync(spaceDir);
  fs.writeFileSync(path.join(spaceDir, "Hidden.md"), "ignored");
  const lockedDir = path.join(config.vault, "Locked");
  fs.mkdirSync(lockedDir);
  fs.writeFileSync(path.join(lockedDir, "Secret.md"), "locked");
  fs.chmodSync(lockedDir, 0o000);
  let snap;
  try {
    snap = await repo.snapshot();
  } finally {
    fs.chmodSync(lockedDir, 0o700);
  }
  assert.equal(snap.notes.length, 1);
  assert.equal(snap.notes[0].id, "Projects/Healthy.md");
  assert.equal(snap.skipped, 2);
  assert.deepEqual(snap.skipReasons, { unsupported: 1, folder: 1 });

  // Corrupt settings.json is moved aside as backup and falls back to defaults
  const settingsFile = path.join(repo.state, "settings.json");
  fs.writeFileSync(settingsFile, "{broken json");
  const prefs = await repo.getPreferences();
  assert.deepEqual(prefs, {});
  assert.ok(
    fs
      .readdirSync(repo.state)
      .some((f) => f.startsWith("settings.corrupt-") && f.endsWith(".json"))
  );
  // Incoming invalid preference patch is still strictly rejected
  await assert.rejects(repo.savePreferences({ mapMode: "bogus" }));
});

test("phase 4.2 backup copy, restore and Markdown/YAML/Khmer round-trip integrity", async (t) => {
  const { dir, config, repo } = setup(t);
  const raw =
    "\uFEFF---\r\ntags: [ខ្មែរ, reliability]\r\naliases: ['Plan, 2026']\r\ncustom_field: keep\r\n---\r\n# Backup Test\r\nLine 1 [[Target]]\r\nLine 2\n";
  const { note } = await repo.saveNote({
    title: "RoundTrip",
    folder: "Projects",
    rawContent: raw,
  });
  await repo.saveNote(edit(note, raw + "Added line\r\n"));
  await repo.savePreferences({ neighborDepth: 2, showOrbitalGuides: false });

  // Copy vault + state to a brand-new restored location
  const restoredVault = path.join(dir, "restored-notes");
  const restoredState = path.join(dir, "restored-state");
  fs.cpSync(config.vault, restoredVault, { recursive: true });
  fs.cpSync(config.dataDir, restoredState, { recursive: true });

  const restoredReadonly = new FilesystemRepository({
    vault: restoredVault,
    dataDir: restoredState,
    writable: false,
  });
  const loaded = await restoredReadonly.getNote(note.id);
  assert.equal(loaded.rawContent, raw + "Added line\r\n");
  await assert.rejects(restoredReadonly.saveNote(edit(loaded, "blocked")));
});

test("phase 4.2 API route handles draft endpoints, charset JSON header and malformed inputs", async (t) => {
  const { config } = setup(t);
  const prevEnv = {
    ORBIT_DATA_DIR: process.env.ORBIT_DATA_DIR,
    ORBIT_VAULT_PATH: process.env.ORBIT_VAULT_PATH,
    ORBIT_ALLOW_WRITES: process.env.ORBIT_ALLOW_WRITES,
  };
  process.env.ORBIT_DATA_DIR = config.dataDir;
  process.env.ORBIT_VAULT_PATH = config.vault;
  process.env.ORBIT_ALLOW_WRITES = "1";
  t.after(() => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const route = await import(`../src/app/api/vault/route.ts?phase42=${Date.now()}`);
  const call = (body, contentType = "application/json; charset=utf-8") => {
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return route.POST(
      new Request("http://127.0.0.1:3000/api/vault", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          origin: "http://127.0.0.1:3000",
          "content-type": contentType,
          "content-length": String(Buffer.byteLength(text)),
        },
        body: text,
      })
    );
  };

  const snapRes = await call({ action: "snapshot" });
  assert.equal(snapRes.status, 200);
  const { vaultKey } = await snapRes.json();

  // Malformed JSON returns 400 (not 500)
  const badJson = await call("{not-valid");
  assert.equal(badJson.status, 400);

  // Missing input on rescue returns 400 (not 500)
  const badRescue = await call({ action: "rescue", vaultKey });
  assert.equal(badRescue.status, 400);

  // Draft save -> get -> rescueDraft -> clear roundtrip via API
  const ds = await call({
    action: "draftSave",
    vaultKey,
    input: { id: "Projects/ApiDraft.md", rawContent: "API ខ្មែរ draft" },
  });
  assert.equal(ds.status, 200);
  const dg = await call({ action: "draftGet", vaultKey, input: "Projects/ApiDraft.md" });
  assert.equal((await dg.json()).rawContent, "API ខ្មែរ draft");
  const dr = await call({ action: "rescueDraft", vaultKey, input: { id: "Projects/ApiDraft.md" } });
  assert.equal(dr.status, 200);
  const hist = await (
    await call({ action: "history", vaultKey, input: "Projects/ApiDraft.md" })
  ).json();
  assert.equal(hist.length, 1);
  const dc = await call({ action: "draftClear", vaultKey, input: "Projects/ApiDraft.md" });
  assert.equal(dc.status, 200);
  const dg2 = await call({ action: "draftGet", vaultKey, input: "Projects/ApiDraft.md" });
  assert.equal(await dg2.json(), null);
});

test("phase 4.2.1 multi-tab draft isolation: Tab B save never clears Tab A draft", async (t) => {
  const { config, repo } = setup(t);
  const { note } = await repo.saveNote({
    title: "SharedNote",
    folder: "Projects",
    rawContent: "v0 base content",
  });

  const tabA = "tab-session-aaaa";
  const tabB = "tab-session-bbbb";

  // Tab A saves an unsaved draft; Tab B saves its own draft and then commits the note
  await repo.saveDraft(note.id, "Tab A unsaved work ខ្មែរ", note.version, tabA);
  await repo.saveDraft(note.id, "Tab B in-progress", note.version, tabB);

  const savedB = await repo.saveNote({
    ...edit(note, "Tab B committed save"),
    sessionId: tabB,
  });
  assert.equal(savedB.conflict, undefined);
  assert.equal(savedB.note.rawContent, "Tab B committed save");

  // Tab B's own draft is cleared, while Tab A's draft remains intact with original baseVersion!
  assert.equal(await repo.getDraft(note.id, tabB), null);
  const draftA = await repo.getDraft(note.id, tabA);
  assert.equal(draftA?.rawContent, "Tab A unsaved work ខ្មែរ");
  assert.equal(draftA?.baseVersion, note.version);
  assert.notEqual(draftA?.baseVersion, savedB.note.version);

  // Saving without a sessionId or clearing Tab B also leaves Tab A untouched
  await repo.saveNote(edit(savedB.note, "Third edit without session"));
  await repo.clearDraft(note.id, tabB);
  assert.equal((await repo.getDraft(note.id, tabA))?.rawContent, "Tab A unsaved work ខ្មែរ");

  // Invalid session identifiers are strictly rejected
  await assert.rejects(repo.saveDraft(note.id, "x", note.version, "../escape"));
  await assert.rejects(repo.saveDraft(note.id, "x", note.version, "short"));
  await assert.rejects(repo.clearDraft(note.id, "bad/session"));

  // Fresh instance lists Tab A's draft cleanly
  const reopened = new FilesystemRepository(config);
  const listed = await reopened.listDrafts(note.id);
  assert.equal(listed.unreadableCount, 0);
  assert.equal(listed.drafts.length, 1);
  assert.equal(listed.drafts[0].sessionId, tabA);
});

test("phase 4.2.1 large 6.6 MB multiline draft recovers intact and unreadable drafts never report null", async (t) => {
  const { config, repo } = setup(t);
  const { note } = await repo.saveNote({
    title: "HugeMultiline",
    folder: "Projects",
    rawContent: "# Base\n",
  });

  // Exact Codex reproduction: "ab\n".repeat(2_200_000) = 6,600,000 bytes raw (> 8 MiB if JSON-escaped!)
  const hugeMultiline = "ab\n".repeat(2_200_000);
  assert.equal(Buffer.byteLength(hugeMultiline), 6_600_000);
  const session = "tab-session-huge";
  await repo.saveDraft(note.id, hugeMultiline, note.version, session);

  const recovered = await repo.getDraft(note.id, session);
  assert.ok(recovered);
  assert.equal(recovered.rawContent.length, hugeMultiline.length);
  assert.equal(recovered.rawContent, hugeMultiline);
  assert.equal(recovered.baseVersion, note.version);

  const listed = await repo.listDrafts(note.id);
  assert.equal(listed.unreadableCount, 0);
  assert.equal(listed.drafts.length, 1);
  assert.equal(listed.drafts[0].rawContent.length, 6_600_000);

  // Markdown 8 MiB safety limit is still strictly enforced
  await assert.rejects(
    repo.saveDraft(note.id, "x".repeat(8 * 1024 * 1024 + 1), note.version, session)
  );

  // Corrupting a draft metadata file must NEVER silently return null from getDraft
  const draftsBase = path.join(repo.state, "drafts");
  const noteDraftDirs = fs.readdirSync(draftsBase);
  assert.equal(noteDraftDirs.length, 1);
  const metaPath = path.join(draftsBase, noteDraftDirs[0], `${session}.meta.json`);
  fs.writeFileSync(metaPath, "{corrupt json");

  const corruptList = await repo.listDrafts(note.id);
  assert.equal(corruptList.drafts.length, 0);
  assert.equal(corruptList.unreadableCount, 1);
  await assert.rejects(repo.getDraft(note.id, session), /unreadable unsaved draft/i);
  await assert.rejects(repo.getDraft(note.id), /unreadable unsaved draft/i);

  // Read-only mode can inspect listDrafts and reports unreadable drafts without modifying anything
  const ro = new FilesystemRepository({ ...config, writable: false });
  assert.equal((await ro.listDrafts(note.id)).unreadableCount, 1);
  await assert.rejects(ro.clearDraft(note.id, session));
});

test("phase 4.2.1 API route handles 6.6 MB multiline draftSave and draftList end-to-end", async (t) => {
  const { config } = setup(t);
  const prevEnv = {
    ORBIT_DATA_DIR: process.env.ORBIT_DATA_DIR,
    ORBIT_VAULT_PATH: process.env.ORBIT_VAULT_PATH,
    ORBIT_ALLOW_WRITES: process.env.ORBIT_ALLOW_WRITES,
  };
  process.env.ORBIT_DATA_DIR = config.dataDir;
  process.env.ORBIT_VAULT_PATH = config.vault;
  process.env.ORBIT_ALLOW_WRITES = "1";
  t.after(() => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const route = await import(`../src/app/api/vault/route.ts?phase421=${Date.now()}`);
  const call = (body) => {
    const text = JSON.stringify(body);
    return route.POST(
      new Request("http://127.0.0.1:3000/api/vault", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          origin: "http://127.0.0.1:3000",
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(text)),
        },
        body: text,
      })
    );
  };

  const { vaultKey } = await (await call({ action: "snapshot" })).json();
  const hugeMultiline = "ab\n".repeat(2_200_000);
  const saveRes = await call({
    action: "draftSave",
    vaultKey,
    input: {
      id: "Projects/BigMultiline.md",
      rawContent: hugeMultiline,
      baseVersion: "v1",
      sessionId: "api-huge-session",
    },
  });
  assert.equal(saveRes.status, 200);

  const listRes = await call({
    action: "draftList",
    vaultKey,
    input: "Projects/BigMultiline.md",
  });
  assert.equal(listRes.status, 200);
  const listed = await listRes.json();
  assert.equal(listed.unreadableCount, 0);
  assert.equal(listed.drafts.length, 1);
  assert.equal(listed.drafts[0].rawContent.length, 6_600_000);
});

test("repeated links share one graph edge and keep each source line", async t => {
  const { repo } = setup(t);
  const { note } = await repo.saveNote({ ...input, title: "Destination", rawContent: "Target" });
  await repo.saveNote({ ...input, rawContent: "First [[Destination]].\n\nAlso [[Destination]]." });
  const index = buildVaultIndex(await repo.listNotes());
  assert.equal(index.edges.length, 1);
  assert.deepEqual(index.notesById[note.id].backlinks.map(b => [b.line, b.excerpt]), [
    [1, "First [[Destination]]."], [3, "Also [[Destination]]."],
  ]);
});

test("overview springs skip filtered and decorative edges without losing valid pairs", () => {
  const { notes, edges, constellationEdges } = buildVaultIndex(DEMO_VAULT_NOTES);
  const visible = notes.slice(1);
  const ids = new Set(visible.map(n => n.id));
  const real = edges.filter(e => ids.has(e.sourceId) && ids.has(e.targetId));
  assert.ok(real.length && real.length < edges.length);
  const layout = links => computeSpatialLayout("graph", "galaxy", visible, links, []).notePositions;
  assert.deepEqual(layout([...constellationEdges, ...edges]), layout(real));
  assert.notDeepEqual(layout(real), layout([]));
});

test("performance profiles: lowPowerMode migration, AutoTierController hysteresis, and preference persistence", async (t) => {
  // 1. Legacy lowPowerMode migration without losing user preferences
  assert.deepEqual(migratePerformancePreferences({ lowPowerMode: true }), {
    performanceProfile: "eco",
    lowPowerMode: true,
  });
  assert.deepEqual(migratePerformancePreferences({ lowPowerMode: false }), {
    performanceProfile: "balanced",
    lowPowerMode: false,
  });
  assert.deepEqual(
    migratePerformancePreferences({ performanceProfile: "performance", lowPowerMode: true }),
    { performanceProfile: "performance", lowPowerMode: false }
  );
  assert.deepEqual(normalizePerformancePatch({ lowPowerMode: true }), {
    lowPowerMode: true,
    performanceProfile: "eco",
  });
  assert.deepEqual(normalizePerformancePatch({ performanceProfile: "auto" }), {
    performanceProfile: "auto",
    lowPowerMode: false,
  });
  assert.deepEqual(normalizePerformancePatch({ performanceProfile: "local-ai" }), {
    performanceProfile: "local-ai",
    lowPowerMode: true,
  });
  assert.deepEqual(migratePerformancePreferences({ performanceProfile: "local-ai" }), {
    performanceProfile: "local-ai",
    lowPowerMode: true,
  });

  // 2. DPR resolution and Local AI zero-idle budgets
  assert.equal(QUALITY_PRESETS["local-ai"].idleAnimFps, 0);
  assert.equal(QUALITY_PRESETS["local-ai"].activeAnimFps, 0);
  assert.equal(QUALITY_PRESETS["local-ai"].drawerBgFps, 0);
  assert.equal(QUALITY_PRESETS["local-ai"].ambientAnimation, false);
  assert.equal(QUALITY_PRESETS["local-ai"].allowStarPulse, false);
  assert.equal(QUALITY_PRESETS["local-ai"].allowAutoOrbit, false);
  assert.deepEqual(resolveDprForMode(QUALITY_PRESETS["local-ai"], "black-hole"), [0.75, 0.75]);
  assert.deepEqual(resolveDprForMode(QUALITY_PRESETS["local-ai"], "galaxy"), [0.75, 0.85]);
  assert.deepEqual(resolveDprForMode(QUALITY_PRESETS.eco, "black-hole"), [0.75, 0.85]);
  assert.deepEqual(resolveDprForMode(QUALITY_PRESETS.balanced, "black-hole"), [0.75, 1.15]);
  assert.deepEqual(resolveDprForMode(QUALITY_PRESETS.performance, "galaxy"), [0.75, 1.75]);

  // 3. AutoTierController hysteresis & cooldown prevent oscillation
  const ctrl = new AutoTierController();
  assert.equal(ctrl.tier, "balanced");
  // Two slow windows should NOT downgrade yet (requires 3 consecutive)
  assert.equal(ctrl.evaluate({ avgFrameRenderMs: 22, prefersReducedMotion: false, lowBattery: false, nowMs: 1000 }), "balanced");
  assert.equal(ctrl.evaluate({ avgFrameRenderMs: 22, prefersReducedMotion: false, lowBattery: false, nowMs: 2000 }), "balanced");
  assert.equal(ctrl.evaluate({ avgFrameRenderMs: 22, prefersReducedMotion: false, lowBattery: false, nowMs: 3000 }), "eco");
  // Fast frames inside 12s cooldown must NOT immediately upgrade back
  for (let i = 0; i < 6; i++) {
    assert.equal(
      ctrl.evaluate({ avgFrameRenderMs: 4, prefersReducedMotion: false, lowBattery: false, nowMs: 4000 + i * 500 }),
      "eco"
    );
  }
  // After cooldown expires (>12s since downgrade at 3000ms), sustained fast frames upgrade smoothly
  assert.equal(
    ctrl.evaluate({ avgFrameRenderMs: 4, prefersReducedMotion: false, lowBattery: false, nowMs: 16000 }),
    "balanced"
  );
  // Reduced motion or low battery immediately steps down to eco
  assert.equal(
    ctrl.evaluate({ avgFrameRenderMs: 3, prefersReducedMotion: true, lowBattery: false, nowMs: 17000 }),
    "eco"
  );

  // 4. FilesystemRepository persists & validates performanceProfile (including local-ai) + showPerfMonitor
  const { config, repo } = setup(t);
  await repo.savePreferences({ performanceProfile: "local-ai", showPerfMonitor: true });
  const reloadedLocalAi = new FilesystemRepository(config);
  assert.equal((await reloadedLocalAi.getPreferences()).performanceProfile, "local-ai");
  await repo.savePreferences({ performanceProfile: "auto", showPerfMonitor: true });
  const reloaded = new FilesystemRepository(config);
  const prefs = await reloaded.getPreferences();
  assert.equal(prefs.performanceProfile, "auto");
  assert.equal(prefs.showPerfMonitor, true);
  await assert.rejects(() =>
    repo.savePreferences({ performanceProfile: "turbo" })
  );

  // 5. Visual style & ASCII density defaults, migration, presets, and persistence
  assert.deepEqual(migrateVisualStylePreferences({}), {
    visualStyle: "cinematic",
    asciiDensity: "medium",
  });
  assert.deepEqual(
    migrateVisualStylePreferences({ visualStyle: "ascii", asciiDensity: "high" }),
    { visualStyle: "ascii", asciiDensity: "high" }
  );
  assert.equal(ASCII_QUALITY_PRESETS["local-ai"].ambientFps, 0);
  assert.equal(ASCII_QUALITY_PRESETS["local-ai"].ambientAnimation, false);
  assert.ok(ASCII_QUALITY_PRESETS["local-ai"].interactionFps >= 20);
  assert.ok(ASCII_QUALITY_PRESETS.balanced.ambientFps > 0);
  assert.ok(ASCII_QUALITY_PRESETS.performance.ambientFps > ASCII_QUALITY_PRESETS.balanced.ambientFps);

  await repo.savePreferences({ visualStyle: "ascii", asciiDensity: "high" });
  const reloadedAscii = new FilesystemRepository(config);
  const asciiPrefs = await reloadedAscii.getPreferences();
  assert.equal(asciiPrefs.visualStyle, "ascii");
  assert.equal(asciiPrefs.asciiDensity, "high");
  await assert.rejects(() =>
    repo.savePreferences({ visualStyle: "retro" })
  );
  await assert.rejects(() =>
    repo.savePreferences({ asciiDensity: "ultra" })
  );
});

test("adaptive vault poller resumes active cadence promptly after Local AI idle without keystroke spam", async () => {
  assert.equal(getPollingIntervalMs("local-ai", true), 5000);
  assert.equal(getPollingIntervalMs("local-ai", false), 45_000);
  assert.equal(getPollingIntervalMs("balanced", true), 3500);
  assert.equal(getPollingIntervalMs("balanced", false), 12_000);

  let clock = 0;
  let hidden = false;
  let drawerOpen = false;
  let profile = "local-ai";
  let nextId = 1;
  let polls = 0;
  const timers = new Map();

  const poller = new AdaptiveVaultPoller({
    now: () => clock,
    isHidden: () => hidden,
    isActiveContext: () => drawerOpen,
    getProfile: () => profile,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { fn, ms, fireAt: clock + ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    runPoll: async () => {
      polls += 1;
    },
  });

  // Start -> active cadence (5s)
  poller.start();
  assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0].ms, 5000);

  // Advance past 20s idle threshold and complete a poll -> schedules 45s idle timer
  clock = 25_000;
  const firstTimer = [...timers.values()][0];
  timers.clear();
  firstTimer.fn();
  await Promise.resolve();
  assert.equal(polls, 1);
  assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0].ms, 45_000);

  // Scenario A: 1s into 45s idle wait, user opens note -> shortens timer to 4s (not 44s!)
  clock = 26_000;
  drawerOpen = true;
  poller.notifyActivity(false);
  assert.equal(polls, 1);
  assert.equal(timers.size, 1);
  assert.equal([...timers.values()][0].ms, 4000);

  // Rapid repeated keystrokes while already on active timer must NOT reset/spam timers or polls
  const activeTimerId = [...timers.keys()][0];
  for (let i = 0; i < 20; i++) {
    clock += 50;
    poller.notifyActivity(true);
  }
  assert.equal(polls, 1);
  assert.equal([...timers.keys()][0], activeTimerId);

  // Go idle again -> schedules 45s idle timer
  drawerOpen = false;
  clock = 60_000;
  const activeTimer = [...timers.values()][0];
  timers.clear();
  activeTimer.fn();
  await Promise.resolve();
  assert.equal(polls, 2);
  assert.equal([...timers.values()][0].ms, 45_000);

  // Scenario B: 10s into 45s idle wait (>5s since last poll), user opens note -> polls IMMEDIATELY!
  clock = 70_000;
  drawerOpen = true;
  poller.notifyActivity(false);
  await Promise.resolve();
  assert.equal(polls, 3);
  assert.equal([...timers.values()][0].ms, 5000);

  // Hidden tab cancels all timers; visibility restore wakes and polls immediately
  hidden = true;
  poller.onVisibilityOrFocusWake();
  assert.equal(timers.size, 0);
  hidden = false;
  poller.onVisibilityOrFocusWake();
  await Promise.resolve();
  assert.equal(polls, 4);
  assert.equal(timers.size, 1);

  poller.stop();
  assert.equal(timers.size, 0);
});

test("ASCII mathematical fields for Event Horizon, Spiral Bloom, and Graph projection are deterministic and bounded", () => {
  const bh1 = buildBlackHoleField(1280, 800, 640, 396.8, 168, 4.65);
  const bh2 = buildBlackHoleField(1280, 800, 640, 396.8, 168, 4.65);
  assert.ok(bh1.count > 1000 && bh1.count < 25000);
  assert.equal(bh1.count, bh2.count);
  assert.deepEqual(bh1.cellX.slice(0, 20), bh2.cellX.slice(0, 20));
  for (let i = 0; i < Math.min(200, bh1.count); i++) {
    assert.ok(Number.isFinite(bh1.cellX[i]) && Number.isFinite(bh1.cellY[i]));
    assert.ok(Number.isFinite(bh1.ring[i]) && Number.isFinite(bh1.side[i]));
  }

  const gal1 = buildGalaxyField(1280, 800, 640, 396.8, 400, 4.65, "galaxy");
  const gal2 = buildGalaxyField(1280, 800, 640, 396.8, 400, 4.65, "galaxy");
  assert.ok(gal1.count > 1000 && gal1.count < 35000);
  assert.equal(gal1.count, gal2.count);
  assert.deepEqual(gal1.pBase.slice(0, 20), gal2.pBase.slice(0, 20));

  const pt = projectAsciiPoint(4, 2, -3, { yaw: 0.4, pitch: 0.3, zoom: 1.1, panX: 0, panY: 0 }, 640, 400, 800);
  assert.equal(pt.visible, true);
  assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y) && pt.scale > 0);
});
