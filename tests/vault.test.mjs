import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { FilesystemRepository } from "../src/lib/vault/filesystem.ts";
import {
  buildDailyNoteTemplate,
  DemoVaultRepository,
} from "../src/lib/vault/repository.ts";
import {
  buildVaultIndex,
  preserveLineEndings,
  updateVaultIndex,
} from "../src/lib/markdown/parser.ts";
import { searchNotes } from "../src/lib/markdown/search.ts";
import {
  computeGraphNeighborhood,
  computeSpatialLayout,
  popViewHistory,
  pushViewHistory,
} from "../src/lib/spatial/layouts.ts";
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
  await assert.rejects(repo.saveNote(edit(note, "do not recreate")));
  assert.equal(
    buildVaultIndex(await repo.listNotes()).notesById["Renamed.md"].folder,
    "/"
  );
  fs.unlinkSync(path.join(config.vault, "Root.md"));
  assert.equal((await repo.listNotes()).length, 1);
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
  fs.renameSync(config.vault, path.join(dir, "original"));
  fs.mkdirSync(config.vault);
  const next = new FilesystemRepository(config);
  await next.saveNote(input);
  await assert.rejects(repo.saveNote(edit(note, "wrong vault")), /changed/);
  await assert.rejects(repo.snapshot(), /changed/);
  assert.notEqual(repo.vaultKey, next.vaultKey);
  assert.equal((await next.getNote(note.id)).rawContent, input.rawContent);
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
