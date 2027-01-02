// Optional production smoke test. Supply Playwright via NODE_PATH (see docs/QA.md).
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-browser-"));
const vault = path.join(root, "test");
const state = path.join(root, "state");
fs.mkdirSync(vault);
const port = 39119;
const url = `http://127.0.0.1:${port}`;
let server;
function vaultSnapshot() {
  const entries = new Map();
  for (const name of fs.readdirSync(vault, { recursive: true })) {
    const file = path.join(vault, name);
    const info = fs.lstatSync(file);
    assert.ok(info.isDirectory() || info.isFile());
    entries.set(name, info.isDirectory() ? null : fs.readFileSync(file));
  }
  return entries;
}

async function start(writable = true) {
  server = spawn(
    process.execPath,
    [
      require.resolve("next/dist/bin/next"),
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    {
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: "1",
        ORBIT_DATA_DIR: state,
        ORBIT_VAULT_PATH: vault,
        ORBIT_ALLOW_WRITES: writable ? "1" : "0",
      },
      stdio: ["ignore", "pipe", "inherit"],
    }
  );
  await new Promise((resolve, reject) => {
    server.once("exit", () => reject(Error("Test server failed to start")));
    server.stdout.on("data", (data) => {
      if (data.toString().includes("Ready in")) resolve();
    });
  });
}
async function stop() {
  if (server?.exitCode === null && !server.signalCode) {
    const exited = once(server, "exit");
    server.kill();
    await exited;
  }
}
async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await wait(75);
  }
  assert.fail("Timed out waiting for " + check);
}
const read = (file) => fs.readFileSync(file, "utf8");
const button = (p, name) =>
  p.getByRole("button", { name, exact: typeof name === "string" }).first();
const tab = (p, name) => p.getByRole("tab", { name, exact: true }).click();
const editor = (p) => p.locator("#orbit-markdown-editor");
async function open(p, query, name) {
  await p.keyboard.press("Meta+k");
  await p.locator("#orbit-command-input").fill(query);
  await button(p, "Read " + name).click();
}
async function test() {
  await start();
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    await context.route("**/*", (route) => {
      if (new URL(route.request().url()).origin !== url) {
        errors.push("off-origin request");
        return route.abort();
      }
      return route.continue();
    });
    context.on("page", (page) =>
      page.on("pageerror", (err) => errors.push(err.message))
    );
    context.setDefaultTimeout(8000);
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text) => {
            if (window.deny) throw Error("Denied");
            window.copied = text;
          },
        },
      });
    });
    const p = await context.newPage();
    await p.addInitScript(() => {
      window.draws = 0;
      const gl = WebGL2RenderingContext.prototype;
      const draw = gl.drawElementsInstanced;
      gl.drawElementsInstanced = function (...args) {
        window.draws++;
        return draw.apply(this, args);
      };
    });
    await p.goto(url);
    await button(p, "Local vault").waitFor();
    await button(p, /Today/).click();
    const template = await editor(p).inputValue();
    const day = template.match(/created: ([\d-]+)/)[1];
    const daily = path.join(vault, "Journal", day + ".md");
    const content =
      template +
      "Learning សួស្តី [[Projects/Test/NovaChat#Plan|Go to project]]\n";
    await editor(p).fill(content);
    await until(() => read(daily) === content);
    await button(p, "Add to Starred").click();
    await button(p, "Remove from Starred").waitFor();
    await editor(p).fill("do not save this");
    await button(p, /New note/).click();
    await button(p, "Discard edits").click();
    await button(p, "Cancel").click();
    assert.equal(await editor(p).inputValue(), content);
    await p.locator("#new-note-title-input").waitFor({ state: "hidden" });
    await p.keyboard.press("Meta+Alt+n");
    await p.locator("#new-note-title-input").fill("NovaChat");
    await p.locator("#new-note-folder-select").fill("Projects/Test");
    await p.locator("#new-note-tags-input").fill("project, ខ្មែរ");
    await p
      .locator("#new-note-body-textarea")
      .fill(
        "## Plan\n\nApproved words\n\nOmitted words\n\n  ~~~~\n[[hidden in code]]\n  ~~~~\n\n<img src='https://invalid.example/' onerror='alert(1)'>"
      );
    await button(p, "Create note").click();
    const project = path.join(vault, "Projects/Test/NovaChat.md");
    await until(() => fs.existsSync(project));
    await p.locator("footer").getByText("1 link", { exact: true }).waitFor();
    for (const mode of ["Galaxy", "Black hole", "Graph"]) await tab(p, mode);
    await p.waitForFunction(() => window.draws > 0);
    await p.emulateMedia({ reducedMotion: "reduce" });
    await button(p, "Pause space motion").click();
    await button(p, "Zoom in").click();
    await button(p, "Play space motion").click();
    await p.emulateMedia({ reducedMotion: "no-preference" });
    // Drive visibilitychange explicitly because headless tabs can all stay visible.
    await p.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await wait(300);
    const background = await p.evaluate(() => window.draws);
    await wait(300);
    assert.equal(await p.evaluate(() => window.draws), background);
    await p.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await p.waitForFunction(count => window.draws > count, background);
    await button(p, "Expand to full-width reader").click();
    await p.locator("main[inert]").waitFor({ state: "attached" });
    await wait(250);
    const stopped = await p.evaluate(() => window.draws);
    await wait(300);
    assert.equal(await p.evaluate(() => window.draws), stopped);
    await button(p, "Exit full-width reader").click();
    await p.waitForFunction((count) => window.draws > count, stopped);
    await tab(p, "Read");
    await p.getByText("Backlinks (1)").waitFor();
    assert.equal(await p.locator("aside img,aside script").count(), 0);
    await p
      .locator("aside pre code")
      .filter({ hasText: "[[hidden in code]]" })
      .waitFor();
    await p
      .locator('aside[aria-label^="Note reader"]')
      .getByRole("button", { name: new RegExp(day) })
      .first()
      .click();
    await button(p, "Go to project").click();
    await p.getByText("Backlinks (1)").waitFor();
    await open(p, "សួស្តី", day);
    await button(p, "Remove from Starred").waitFor();
    assert.equal(read(daily), content);
    console.log(
      "PASS daily, discard, bilingual search, nested capture, links and modes"
    );
    for (const [agent, label] of [
      ["codex", "Codex"],
      ["agy", "AGY"],
      ["claude-code", "Claude Code"],
    ]) {
      await open(p, "#project", "NovaChat");
      await button(p, "Ask an agent").click();
      const dialog = p.locator("dialog[open]");
      await dialog
        .getByRole("button", { name: new RegExp("^" + label) })
        .click();
      assert.equal(
        await p.locator("#agent-source-note").inputValue(),
        "Projects/Test/NovaChat.md"
      );
      assert.equal(await dialog.locator("input:checked").count(), 0);
      await dialog.getByText("Approved words", { exact: true }).click();
      await p.locator("#agent-task-textarea").fill("Review one excerpt");
      const preview = await dialog.locator("pre").innerText();
      assert.ok(
        preview.includes("Approved words") &&
          preview.includes(label) &&
          preview.includes("Review one excerpt")
      );
      assert.doesNotMatch(preview, /Omitted|Projects\/Test/);
      await dialog.getByText(/NovaChat.md · 1 selected · 14 UTF-8 bytes/).waitFor();
      if (agent === "codex") {
        const source = p.locator("#agent-source-note");
        await source.selectOption("Journal/" + day + ".md");
        await dialog.getByText(/0 selected · 0 UTF-8 bytes/).waitFor();
        assert.equal(await dialog.locator("input:checked").count(), 0);
        assert.doesNotMatch(await dialog.locator("pre").innerText(), /Approved words|Learning/);
        await source.selectOption("Projects/Test/NovaChat.md");
        assert.equal(await dialog.locator("input:checked").count(), 0);
        await dialog.getByText("Approved words", { exact: true }).click();
        await p.evaluate(() => (window.deny = true));
        await button(p, "Copy reviewed prompt").click();
        await dialog.getByText(/Clipboard unavailable/).waitFor();
        assert.equal(await dialog.locator("pre").innerText(), preview);
        await p.evaluate(() => (window.deny = false));
      }
      await button(p, "Copy reviewed prompt").click();
      assert.equal(await p.evaluate(() => window.copied), preview);
      await p
        .locator("#agent-response-paste")
        .fill("Reviewed " + label + " ខ្មែរ");
      assert.ok(await p.locator("#agent-source-note").isDisabled());
      await button(p, "Save as linked draft").click();
      await dialog.waitFor({ state: "hidden" });
      const folder = path.join(vault, "AI Lab", "Drafts");
      const draft = read(
        path.join(
          folder,
          fs.readdirSync(folder).find((n) => n.includes("-" + agent + "-"))
        )
      );
      assert.ok(
        draft.includes("agent: " + label) &&
          draft.includes("[[Projects/Test/NovaChat|NovaChat]]") &&
          draft.includes("Reviewed " + label + " ខ្មែរ")
      );
    }
    console.log(
      "PASS all three handoffs, selection, clipboard arguments and denial, linked drafts"
    );
    await open(p, "NovaChat", "NovaChat");
    await tab(p, "Edit");
    const first = read(project);
    let release,
      received = false;
    const gate = new Promise((resolve) => (release = resolve));
    await p.route("**/api/vault", async (route) => {
      if (!received && route.request().postDataJSON().action === "save") {
        const response = await route.fetch();
        received = true;
        await gate;
        await route.fulfill({ response });
      } else await route.continue();
    });
    await editor(p).fill(first + "pending");
    await p.keyboard.press("Meta+s");
    await until(() => received);
    await editor(p).fill(first);
    await button(p, "Close note panel").click();
    assert.ok(await editor(p).isVisible());
    release();
    await until(() => read(project) === first);
    await p.unroute("**/api/vault");
    const external = first + "outside";
    fs.writeFileSync(project, external);
    await until(async () => (await editor(p).inputValue()) === external);
    const second = await context.newPage();
    await second.goto(url);
    await button(second, "Local vault").waitFor();
    await open(second, "NovaChat", "NovaChat");
    await tab(second, "Edit");
    await editor(p).fill("local conflict");
    await editor(second).fill("other tab");
    await second.keyboard.press("Meta+s");
    await until(() => read(project) === "other tab");
    await p.keyboard.press("Meta+s");
    await button(p, "Compare versions").click();
    const versions = p.getByRole("dialog", { name: "Compare versions" });
    assert.equal(await versions.getByRole("textbox", { name: /Last saved/ }).inputValue(), external);
    assert.equal(await versions.getByRole("textbox", { name: "Disk version" }).inputValue(), "other tab");
    assert.equal(await versions.getByRole("textbox", { name: "Local edits" }).inputValue(), "local conflict");
    await button(p, "Close comparison").click();
    await button(p, "Save as copy").click();
    const copy = path.join(vault, "Projects/Test/NovaChat (Orbit copy).md");
    await until(() => fs.existsSync(copy));
    assert.equal(read(copy), "local conflict");
    assert.equal(read(project), "other tab");
    await second.close();
    console.log(
      "PASS delayed save, undo, external refresh and two-tab conflict"
    );
    const rescue = "closed immediately ខ្មែរ";
    await editor(p).fill(rescue);
    let warned = false;
    p.once("dialog", async (d) => {
      warned = d.type() === "beforeunload";
      await d.accept();
    });
    await p.reload();
    assert.ok(warned);
    await until(() =>
      fs
        .readdirSync(state, { recursive: true })
        .some(
          (f) => f.includes("-unsaved-") && read(path.join(state, f)) === rescue
        )
    );
    await button(p, "Local vault").waitFor();
    await open(p, "local conflict", "NovaChat (Orbit copy)");
    await button(p, "Local vault").click();
    await button(p, /Version history/).click();
    await button(p, /Unsaved · Recover as copy/).click();
    const restored = path.join(
      vault,
      "Projects/Test/NovaChat (Orbit copy) (recovered).md"
    );
    await until(() => fs.existsSync(restored));
    assert.equal(read(restored), rescue);
    assert.equal(read(copy), "local conflict");
    await open(p, "local conflict", "NovaChat (Orbit copy)");
    await tab(p, "Edit");
    await editor(p).fill("kept after rename");
    const moved = path.join(vault, "Moved.md");
    fs.renameSync(copy, moved);
    await button(p, "Compare versions").click();
    await versions.getByPlaceholder("Unavailable or removed").waitFor();
    await button(p, "Close comparison").click();
    await button(p, "Save as copy").click();
    const renamedCopy = path.join(
      vault,
      "Projects/Test/NovaChat (Orbit copy) (Orbit copy).md"
    );
    await until(() => fs.existsSync(renamedCopy));
    assert.equal(read(moved), "local conflict");
    assert.equal(read(renamedCopy), "kept after rename");
    assert.ok(!fs.existsSync(copy));
    console.log(
      "PASS external rename keeps both the old file and the local copy"
    );
    const large = "ខ្មែរ " + "x".repeat(70000);
    await editor(p).fill(large);
    p.once("dialog", (dialog) => dialog.accept());
    await p.close({ runBeforeUnload: true });
    await until(() =>
      fs.readdirSync(state, { recursive: true }).some(
        (f) => f.includes("-unsaved-") && read(path.join(state, f)) === large
      )
    );
    assert.equal(read(renamedCopy), "kept after rename");
    console.log("PASS large pending edit archived separately on close");

    // Permanent Phase 4.2.2 regression: window.open session isolation, refresh recovery,
    // stale-draft conflict protection and read-only recovery preservation.
    const isoFile = path.join(vault, "Projects/WindowIso.md");
    fs.writeFileSync(isoFile, "# WindowIso\nbase\n");
    const winA = await context.newPage();
    await winA.goto(url);
    await button(winA, "Local vault").waitFor();
    await open(winA, "WindowIso", "WindowIso");
    await tab(winA, "Edit");
    const draftA = "# WindowIso\ndraft from A ខ្មែរ\n";
    await editor(winA).fill(draftA);
    const readServerDrafts = () =>
      fs
        .readdirSync(state, { recursive: true })
        .filter((f) => String(f).includes("drafts/") && String(f).endsWith(".md"))
        .map((f) => read(path.join(state, String(f))));
    await until(() => readServerDrafts().includes(draftA));

    // Open Window B via window.open(location.href, "_blank") which clones sessionStorage
    const [winB] = await Promise.all([
      context.waitForEvent("page"),
      winA.evaluate(() => {
        window.open(location.href, "_blank");
      }),
    ]);
    await winB.waitForLoadState("domcontentloaded");
    await button(winB, "Local vault").waitFor();
    await open(winB, "WindowIso", "WindowIso");
    await tab(winB, "Edit");
    const draftB = "# WindowIso\ndraft from B\n";
    await editor(winB).fill(draftB);
    await until(() => {
      const all = readServerDrafts();
      return all.includes(draftA) && all.includes(draftB);
    });
    const localIsoKeys = await winB.evaluate(() =>
      Object.keys(localStorage).filter((k) => k.endsWith(":Projects/WindowIso.md"))
    );
    assert.ok(
      localIsoKeys.length >= 2,
      "window.open windows must keep separate localStorage draft keys"
    );

    // Saving Window B clears only Window B's draft; Window A's draft survives
    await winB.keyboard.press("Meta+s");
    await until(() => read(isoFile) === draftB);
    await until(() => !readServerDrafts().includes(draftB));
    assert.ok(
      readServerDrafts().includes(draftA),
      "Window A server draft must remain after Window B saves"
    );
    await winB.close();

    // Reload Window A -> stale-draft protection prevents silent overwrite of Window B's save
    winA.once("dialog", (d) => d.accept());
    await winA.reload();
    await button(winA, "Local vault").waitFor();
    await open(winA, "WindowIso", "WindowIso");
    await winA.getByText(/Older unsaved draft from/).waitFor();
    await button(winA, /Preview drafts/).click();
    const preview = winA.getByRole("dialog", { name: "Compare drafts" });
    assert.equal(await preview.getByLabel("Saved on disk").inputValue(), draftB);
    assert.equal(await preview.getByRole("textbox", { name: "Draft", exact: true }).inputValue(), draftA);
    await button(winA, "Cancel").click();
    assert.ok(readServerDrafts().includes(draftA));
    await button(winA, "Review in conflict mode").click();
    await winA.getByText(/File changed externally/).waitFor();
    await wait(3000);
    assert.equal(
      read(isoFile),
      draftB,
      "Stale draft must never silently overwrite newer disk content"
    );
    await button(winA, "Save as copy").click();
    const isoCopy = path.join(vault, "Projects/WindowIso (Orbit copy).md");
    await until(() => fs.existsSync(isoCopy));
    assert.equal(read(isoFile), draftB);
    assert.equal(read(isoCopy), draftA);

    // Normal refresh recovery: non-stale draft restores cleanly and clears after save
    await open(winA, "WindowIso", "WindowIso");
    await tab(winA, "Edit");
    const refreshDraft = "# WindowIso\nrefresh recovery ខ្មែរ\n";
    await editor(winA).fill(refreshDraft);
    await until(() => readServerDrafts().includes(refreshDraft));
    winA.once("dialog", (d) => d.accept());
    await winA.reload();
    await button(winA, "Local vault").waitFor();
    await open(winA, "WindowIso", "WindowIso");
    await winA.getByText(/Unsaved draft found from/).waitFor();
    await button(winA, "Restore draft").click();
    assert.equal(await editor(winA).inputValue(), refreshDraft);
    await winA.keyboard.press("Meta+s");
    await until(() => read(isoFile) === refreshDraft);
    await until(() => !readServerDrafts().includes(refreshDraft));

    // Leave a draft on WindowIso before Read-only restart to verify Read-only preserves it
    const roDraft = "# WindowIso\npreserved in read-only\n";
    await editor(winA).fill(roDraft);
    await until(() => readServerDrafts().includes(roDraft));
    winA.once("dialog", (d) => d.accept());
    await winA.close({ runBeforeUnload: true });
    console.log(
      "PASS window.open session isolation, stale-draft conflict and refresh recovery"
    );

    // Permanent Phase 4.5D.1 regression: New Note modal reset race & native undo/redo
    const editorTab = await context.newPage();
    await editorTab.goto(url);
    await button(editorTab, "Local vault").waitFor();

    // A. Rapid New Note open -> create -> immediately reopen with identical title -> cancel -> prefill
    await button(editorTab, /New note/).click();
    await editorTab.locator("#new-note-title-input").waitFor();
    await editorTab.locator("#new-note-title-input").fill("RapidNote");
    await editorTab.locator("#new-note-folder-select").fill("Projects/Rapid");
    await editorTab.locator("#new-note-body-textarea").fill("First rapid note [[PrefillTarget]]");
    await editorTab.locator("#new-note-tags-input").fill("rapid, second");
    editorTab.once("dialog", d => d.accept());
    await editorTab.reload();
    await button(editorTab, "Local vault").waitFor();
    await button(editorTab, /New note/).click();
    assert.equal(await editorTab.locator("#new-note-title-input").inputValue(), "RapidNote");
    assert.equal(await editorTab.locator("#new-note-folder-select").inputValue(), "Projects/Rapid");
    assert.equal(await editorTab.locator("#new-note-tags-input").inputValue(), "rapid, second");
    assert.equal(await editorTab.locator("#new-note-body-textarea").inputValue(), "First rapid note [[PrefillTarget]]");
    assert.ok(!fs.existsSync(path.join(vault, "Projects/Rapid/RapidNote.md")));
    await button(editorTab, "Create note").click();
    const rapid1 = path.join(vault, "Projects/Rapid/RapidNote.md");
    await until(() => fs.existsSync(rapid1));
    await button(editorTab, "Close note panel").click();

    // Reopen immediately with ZERO wait: must start empty, accept identical title, and create sibling
    await button(editorTab, /New note/).click();
    await editorTab.locator("#new-note-title-input").waitFor();
    assert.equal(
      await editorTab.locator("#new-note-title-input").inputValue(),
      "",
      "Reopened New Note modal must initialize empty before showing"
    );
    await editorTab.locator("#new-note-title-input").fill("RapidNote");
    await editorTab.locator("#new-note-folder-select").fill("Projects/Rapid");
    await editorTab.locator("#new-note-body-textarea").fill("Second rapid copy");
    await button(editorTab, "Create note").click();
    const rapid2 = path.join(vault, "Projects/Rapid/RapidNote 2.md");
    await until(() => fs.existsSync(rapid2));
    assert.ok(read(rapid1).includes("First rapid note"));
    assert.ok(read(rapid2).includes("Second rapid copy"));
    await button(editorTab, "Close note panel").click();

    // Rapid cancel with unsaved text -> reopen -> immediate keyboard typing preserved
    await button(editorTab, /New note/).click();
    await editorTab.locator("#new-note-title-input").waitFor();
    await editorTab.locator("#new-note-title-input").type("AbandonedDraft");
    editorTab.once("dialog", (dialog) => dialog.dismiss());
    await editorTab.keyboard.press("Escape");
    assert.equal(await editorTab.locator("#new-note-title-input").inputValue(), "AbandonedDraft");
    let cancelConfirmed = false;
    editorTab.once("dialog", async (d) => {
      cancelConfirmed = d.type() === "confirm";
      await d.accept();
    });
    await button(editorTab, "Cancel").click();
    assert.ok(cancelConfirmed, "Cancelling dirty New Note modal must prompt");
    await editorTab.locator("#new-note-title-input").waitFor({ state: "hidden" });

    await button(editorTab, /New note/).click();
    await editorTab.locator("#new-note-title-input").waitFor();
    assert.equal(await editorTab.locator("#new-note-title-input").inputValue(), "");
    await editorTab.locator("#new-note-title-input").type("TypedImmediate");
    await editorTab.locator("#new-note-folder-select").fill("Projects/Rapid");
    await button(editorTab, "Create note").click();
    const rapid3 = path.join(vault, "Projects/Rapid/TypedImmediate.md");
    await until(() => fs.existsSync(rapid3));
    await button(editorTab, "Close note panel").click();

    // Prefilled title and folder from unresolved WikiLink
    await open(editorTab, "RapidNote", "RapidNote");
    await editorTab
      .locator('aside[aria-label^="Note reader"]')
      .getByRole("button", { name: "PrefillTarget", exact: true })
      .first()
      .click();
    await editorTab.locator("#new-note-title-input").waitFor();
    assert.equal(
      await editorTab.locator("#new-note-title-input").inputValue(),
      "PrefillTarget"
    );
    assert.equal(
      await editorTab.locator("#new-note-folder-select").inputValue(),
      "Projects/Rapid"
    );
    await button(editorTab, "Cancel").click();
    await editorTab.locator("#new-note-title-input").waitFor({ state: "hidden" });

    // B. Native undo & redo: before autosave, after autosave, during in-flight save, cross-note isolation
    const undoA = path.join(vault, "Projects/UndoA.md");
    const undoB = path.join(vault, "Projects/UndoB.md");
    const undoBase = "# Undo Base\n";
    fs.writeFileSync(undoA, undoBase);
    fs.writeFileSync(undoB, undoBase);
    await editorTab.reload();
    await button(editorTab, "Local vault").waitFor();
    await open(editorTab, "UndoA", "UndoA");
    await tab(editorTab, "Edit");
    const ed = editor(editorTab);

    let saveReqCount = 0;
    const countSaves = (req) => {
      if (
        req.url().includes("/api/vault") &&
        req.method() === "POST" &&
        (req.postData() || "").includes('"action":"save"')
      ) {
        saveReqCount++;
      }
    };
    editorTab.on("request", countSaves);

    // Undo before autosave + multiple consecutive undos & redos
    await ed.click();
    await editorTab.keyboard.press("Meta+ArrowDown");
    await editorTab.keyboard.type("STEP1");
    assert.equal(await ed.inputValue(), undoBase + "STEP1");
    // Chrome may split one typed string across multiple undo entries.
    async function editUntil(shortcut, expected) {
      for (let i = 0; i < 15 && (await ed.inputValue()) !== expected; i++) {
        await editorTab.keyboard.press(shortcut);
      }
      assert.equal(await ed.inputValue(), expected);
    }
    await editUntil("Meta+z", undoBase);
    assert.equal(saveReqCount, 0, "Undoing before autosave must not trigger saves");
    await editUntil("Shift+Meta+z", undoBase + "STEP1");

    // Wait for autosave, then undo after autosave and verify disk reverts cleanly without duplicate saves
    await until(() => read(undoA) === undoBase + "STEP1");
    const savesAfterFirstAutosave = saveReqCount;
    assert.equal(savesAfterFirstAutosave, 1);
    await editUntil("Meta+z", undoBase);
    await until(() => read(undoA) === undoBase);
    await wait(300);
    assert.equal(saveReqCount, savesAfterFirstAutosave + 1);

    // Undo while a save request is in flight
    const savesBeforeFlight = saveReqCount;
    let holdSave = true;
    let saveInFlight = false;
    let releaseInFlight;
    let inFlightDone;
    const inFlightGate = new Promise((r) => (releaseInFlight = r));
    const inFlightFinished = new Promise((r) => (inFlightDone = r));
    const inFlightRoute = async (route) => {
      if (
        holdSave &&
        route.request().method() === "POST" &&
        (route.request().postData() || "").includes('"action":"save"')
      ) {
        holdSave = false;
        saveInFlight = true;
        await inFlightGate;
        await route.continue().catch(() => {});
        inFlightDone();
        return;
      }
      await route.continue().catch(() => {});
    };
    await editorTab.route("**/api/vault", inFlightRoute);
    await ed.click();
    await editorTab.keyboard.press("Meta+ArrowDown");
    await editorTab.keyboard.type("FLIGHT");
    await editorTab.keyboard.press("Meta+s");
    await until(() => saveInFlight);
    await editUntil("Meta+z", undoBase);
    releaseInFlight();
    await inFlightFinished;
    await editorTab.unroute("**/api/vault", inFlightRoute);
    await until(() => saveReqCount === savesBeforeFlight + 2);
    await until(() => read(undoA) === undoBase);
    await editorTab
      .locator('aside[aria-label^="Note reader"]')
      .getByText(/^(Saving…|Unsaved)$/)
      .waitFor({ state: "hidden" });
    editorTab.off("request", countSaves);

    // Cross-note undo/redo isolation when switching directly in Edit mode (textarea stays mounted unless keyed)
    await ed.click();
    await editorTab.keyboard.press("Meta+ArrowDown");
    await editorTab.keyboard.type("X");
    await editorTab.keyboard.press("Meta+z");
    assert.equal(await ed.inputValue(), undoBase);
    // Switch straight to Today (stays in Edit mode) and verify Redo cannot bleed "X" from UndoA
    await button(editorTab, /Today/).click();
    await until(async () => (await ed.inputValue()) === content);
    await ed.click();
    await editorTab.keyboard.press("Shift+Meta+z");
    await editorTab.keyboard.press("Meta+z");
    assert.equal(await ed.inputValue(), content, "Undo/redo history must never bleed across Edit-mode switches");
    // Also open UndoB (identical baseline content to UndoA) and confirm clean undo/redo isolation
    await open(editorTab, "UndoB", "UndoB");
    await tab(editorTab, "Edit");
    await ed.click();
    await editorTab.keyboard.press("Shift+Meta+z");
    await editorTab.keyboard.press("Meta+z");
    assert.equal(await ed.inputValue(), undoBase, "Undo/redo history must never bleed across notes");
    await editorTab.close();
    console.log(
      "PASS New Note modal immediate reopen/prefill and native undo/redo isolation"
    );

    // Simulate the usable area above a keyboard. Real phone behavior needs a device.
    for (const [width, height] of [[390, 490], [844, 190]]) {
      const narrow = await context.newPage();
      await narrow.setViewportSize({ width, height });
      await narrow.goto(url);
      await button(narrow, /New note/).click();
      await button(narrow, "Cancel").click();
      await button(narrow, /New note/).click();
      const title = "Narrow" + width;
      await narrow.locator("#new-note-title-input").fill(title);
      await narrow.locator("#new-note-body-textarea").fill("initial");
      await button(narrow, "Create note").click();
      await editor(narrow).fill("pending");
      const original = path.join(vault, "Projects", title + ".md");
      fs.writeFileSync(original, "external");
      await narrow.keyboard.press("Meta+s");
      await button(narrow, "Load external").click({ trial: true });
      await button(narrow, "Save as copy").click();
      const copyPath = path.join(vault, "Projects", title + " (Orbit copy).md");
      await until(() => fs.existsSync(copyPath));
      assert.equal(read(original), "external");
      assert.equal(read(copyPath), "pending");
      await narrow.close();
    }

    // Regression: alternating edits and map-mode switches must not retain prior render
    // scopes / VaultIndex snapshots in V8 closures across cycles.
    const memFile = path.join(vault, "Projects/MemCheck.md");
    fs.writeFileSync(memFile, "# MemCheck\n\nInitial\n");
    const memTab = await context.newPage();
    const memCdp = await context.newCDPSession(memTab);
    await memCdp.send("HeapProfiler.enable");
    await memTab.goto(url);
    await memTab.getByRole("tab", { name: "Galaxy", exact: true }).waitFor();
    await open(memTab, "MemCheck", "MemCheck");
    await tab(memTab, "Edit");
    const memModes = ["Black hole", "Galaxy", "Graph"];
    for (let c = 1; c <= 18; c++) {
      const marker = `ORBIT_MEMCHECK_CYCLE_${c}_END`;
      await editor(memTab).fill(`# MemCheck\n\n${marker}\n`);
      await memTab.keyboard.press("Meta+s");
      await until(() => read(memFile).includes(marker));
      await memTab
        .getByRole("tab", { name: memModes[(c - 1) % 3], exact: true })
        .click();
    }
    await button(memTab, "Close note panel").click();
    await wait(350); // allow debounced Graph preference flush
    await memCdp.send("HeapProfiler.collectGarbage");
    await memCdp.send("HeapProfiler.collectGarbage");
    const snapChunks = [];
    const onChunk = ({ chunk }) => snapChunks.push(chunk);
    memCdp.on("HeapProfiler.addHeapSnapshotChunk", onChunk);
    await memCdp.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
    memCdp.off("HeapProfiler.addHeapSnapshotChunk", onChunk);
    const snapStrings = JSON.parse(snapChunks.join("")).strings;
    const retainedOldCycles = [];
    for (let c = 1; c <= 14; c++) {
      const marker = `ORBIT_MEMCHECK_CYCLE_${c}_END`;
      if (snapStrings.some((s) => typeof s === "string" && s.includes(marker))) {
        retainedOldCycles.push(c);
      }
    }
    assert.deepEqual(
      retainedOldCycles,
      [],
      `Prior edit-cycle content must be GC'd after alternating edits and map switches (retained: ${retainedOldCycles.join(",")})`
    );
    await memCdp.detach();
    await memTab.close();
    console.log("PASS alternating edit/map-switch memory retention check");

    const linkSource = path.join(vault, "Projects/LinkReview.md");
    const originalLink = "[[Brief#Plan|Project plan]]";
    fs.writeFileSync(path.join(vault, "Projects/Embedded.md"), "Preview text ![[EmbedDemo]]");
    fs.writeFileSync(path.join(vault, "Projects/EmbedDemo.md"),
      "![[./Embedded|Local preview]] ![[https://invalid.example/pixel]] ![image](https://invalid.example/image)");
    const blockText = "Long paragraph\r\n\r\n".repeat(60) + "ពាក្យ ^block-1";
    fs.writeFileSync(path.join(vault, "Projects/EdgeSource.md"), "First [[Projects/East/Brief]].\nAlso [[Projects/East/Brief]].");
    const blockFile = path.join(vault, "Projects/BlockTarget.md");
    fs.writeFileSync(blockFile, blockText);
    fs.writeFileSync(path.join(vault, "Projects/BlockSource.md"), "[[BlockTarget#^block-1|Jump to block]]");
    fs.writeFileSync(linkSource, originalLink);
    for (const team of ["East", "West"]) {
      const folder = path.join(vault, "Projects", team);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, "Brief.md"), "## Plan\n" + team + " team");
    }
    await stop();
    fs.mkdirSync(path.join(vault, ".obsidian"));
    fs.writeFileSync(path.join(vault, ".obsidian/app.json"), "{}");
    const attachment = path.join(vault, "Projects/Test/sample.bin");
    const bytes = Buffer.from([0, 255, 13, 10]);
    fs.writeFileSync(path.join(vault, "invalid.md"), Buffer.from([255]));
    const withoutAttachment = vaultSnapshot();
    fs.writeFileSync(attachment, bytes);
    const withAttachment = vaultSnapshot();
    assert.notDeepEqual(withAttachment, withoutAttachment);
    fs.writeFileSync(attachment, Buffer.from([1, 255, 13, 10]));
    assert.notDeepEqual(vaultSnapshot(), withAttachment);
    fs.unlinkSync(attachment);
    assert.notDeepEqual(vaultSnapshot(), withAttachment);
    fs.writeFileSync(attachment, bytes);
    const beforeRestart = vaultSnapshot();
    assert.deepEqual(beforeRestart, withAttachment);
    await start(false);
    const restart = await context.newPage();
    await restart.goto(url);
    await button(restart, "Read-only").waitFor();
    const report = restart.locator("summary").filter({ hasText: "Skipped entries · 1" });
    await report.click();
    await restart.getByText(/Invalid UTF-8. Convert/).waitFor();
    await report.click();
    await open(restart, "WindowIso", "WindowIso");
    await restart.getByText(/Read-only · Draft preserved/).waitFor();
    assert.equal(
      await restart.getByRole("button", { name: "Discard draft" }).count(),
      0
    );
    await button(restart, /Preview drafts/).click();
    const inspect = restart.getByRole("dialog", { name: "Compare drafts" });
    assert.equal(await inspect.getByRole("button").count(), 1);
    assert.equal(await inspect.getByRole("textbox", { name: "Draft", exact: true }).inputValue(), roDraft);
    await button(restart, "Cancel").click();
    assert.ok(readServerDrafts().includes(roDraft));
    await button(restart, "Close note panel").click();
    await button(restart, /Today/).click();
    await button(restart, "Remove from Starred").waitFor();
    await tab(restart, "Edit");
    assert.ok(!(await editor(restart).isEditable()));
    assert.equal(await editor(restart).inputValue(), content);
    assert.equal(fs.readdirSync(path.dirname(daily)).length, 1);
    assert.equal(fs.readdirSync(path.join(vault, "AI Lab/Drafts")).length, 3);
    assert.equal(
      await restart
        .getByRole("tab", { name: "Graph", exact: true })
        .getAttribute("aria-selected"),
      "true"
    );
    await button(restart, "Close note panel").click();
    await restart.keyboard.press("Meta+k");
    await restart.locator("#orbit-command-input").fill("Projects/East/Brief.md");
    await button(restart, "Locate Projects/East/Brief.md on 3D map").click();
    await button(restart, "Open graph note Projects/East/Brief.md").click();
    await restart.getByText("East team", { exact: true }).first().waitFor();
    await button(restart, "Close note panel").click();
    await restart.getByText("Markdown link sources").click();
    await button(restart, /EdgeSource.md:1.*First/).waitFor();
    await button(restart, /EdgeSource.md:2.*Also/).click();
    await until(async () => (await restart.locator("#orbit-markdown-editor").inputValue()).startsWith("First [["));
    await button(restart, "Close note panel").click();
    await open(restart, "EmbedDemo", "EmbedDemo");
    await button(restart, /Local preview.*Preview text/).click();
    await button(restart, "Close note panel").click();
    await open(restart, "BlockSource", "BlockSource");
    await button(restart, "Jump to block").click();
    const anchor = restart.locator('[data-block="^block-1"]');
    await until(async () => {
      const box = await anchor.boundingBox();
      return box && box.y > 0 && box.y < 900;
    });
    assert.equal(read(blockFile), blockText);
    await restart.keyboard.press("Meta+k");
    await restart.locator("#orbit-command-input:focus").waitFor();
    await restart.keyboard.press("Meta+a");
    await restart.keyboard.type("Projects/East/Brief.md");
    await button(restart, "Read Projects/East/Brief.md").waitFor();
    await restart.keyboard.press("Enter");
    await until(() => restart.evaluate(() =>
      document.activeElement.getAttribute("role") === "tab" &&
      getComputedStyle(document.activeElement).outlineStyle !== "none"
    ));
    // Keyboard tablist navigation (Read -> Edit -> Read)
    await restart.keyboard.press("ArrowRight");
    assert.equal(
      await restart.getByRole("tab", { name: "Edit", exact: true }).getAttribute("aria-selected"),
      "true"
    );
    await restart.keyboard.press("ArrowLeft");
    assert.equal(
      await restart.getByRole("tab", { name: "Read", exact: true }).getAttribute("aria-selected"),
      "true"
    );
    await restart.getByText("East team", { exact: true }).first().waitFor();
    await button(restart, "Close note panel").click();
    // View panel keyboard focus move, Performance profile radiogroup arrows (including Local AI), and Escape restoration
    await button(restart, "View").focus();
    await restart.keyboard.press("Enter");
    await restart.locator('aside[aria-label="View and appearance settings"]').waitFor();
    await restart.getByRole("radio", { name: "Local AI", exact: true }).click();
    await restart
      .getByText("Local AI — Minimize background graphics and processing to leave more resources available for local AI models.")
      .waitFor();
    await restart.getByRole("radio", { name: "Balanced", exact: true }).click();
    await restart.getByRole("radio", { name: "Balanced", exact: true }).focus();
    await restart.keyboard.press("ArrowRight");
    assert.equal(
      await restart.getByRole("radio", { name: "Perf", exact: true }).getAttribute("aria-checked"),
      "true"
    );
    await restart.keyboard.press("ArrowLeft");
    assert.equal(
      await restart.getByRole("radio", { name: "Balanced", exact: true }).getAttribute("aria-checked"),
      "true"
    );
    await restart.keyboard.press("Escape");
    await restart.locator('aside[aria-label="View and appearance settings"]').waitFor({ state: "hidden" });
    await until(() => restart.evaluate(() =>
      document.activeElement?.getAttribute("aria-label") === "View"
    ));

    // ASCII visual style regression: Black Hole, Galaxy, Graph rendering, Local AI 0-FPS idle, interaction wakeup
    await button(restart, "View").click();
    await restart.getByRole("radio", { name: "ASCII", exact: true }).click();
    await restart.getByRole("radio", { name: "Local AI", exact: true }).click();
    await restart.keyboard.press("Escape");
    await restart.getByRole("tab", { name: "Black hole", exact: true }).click();
    await until(() => restart.evaluate(() => (window.__orbitAsciiMetrics?.activeCells ?? 0) > 500));
    await wait(600);
    await restart.evaluate(() => {
      if (window.__orbitAsciiMetrics) window.__orbitAsciiMetrics.drawCount = 0;
    });
    await wait(900);
    assert.equal(
      await restart.evaluate(() => window.__orbitAsciiMetrics?.drawCount ?? -1),
      0,
      "ASCII + Local AI must render 0 continuous frames once settled"
    );
    await restart.getByRole("tab", { name: "Galaxy", exact: true }).click();
    await until(() => restart.evaluate(() =>
      window.__orbitAsciiMetrics?.mode === "galaxy" && (window.__orbitAsciiMetrics?.drawCount ?? 0) > 0
    ));
    await restart.getByRole("tab", { name: "Graph", exact: true }).click();
    await until(() => restart.evaluate(() =>
      window.__orbitAsciiMetrics?.mode === "graph" && (window.__orbitAsciiMetrics?.activeCells ?? 0) > 0
    ));
    // Restore Cinematic 3D + Balanced before remaining checks
    await button(restart, "View").click();
    await restart.getByRole("radio", { name: "Cinematic 3D", exact: true }).click();
    await restart.getByRole("radio", { name: "Balanced", exact: true }).click();
    await restart.keyboard.press("Escape");
    console.log("PASS ASCII Black Hole, Galaxy, Graph rendering and Local AI zero-idle");
    await open(restart, "LinkReview", "LinkReview");
    const choose = button(restart, "Project plan · 2 matches");
    await choose.click();
    const dialog = restart.getByRole("dialog", { name: "Choose a linked note" });
    for (let attempt = 0; attempt < 5; attempt++) {
      await dialog.waitFor();
      await restart.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.ok(await choose.evaluate(el => el === document.activeElement));
      await restart.keyboard.press("Enter");
      await restart.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
    await dialog.getByRole("button", { name: "Projects/West/Brief.md" }).click();
    await restart.getByText("West team", { exact: true }).first().waitFor();
    assert.equal(read(linkSource), originalLink);
    console.log("PASS duplicate title search and read-only WikiLink choices");
    await open(restart, "kept after rename", "NovaChat (Orbit copy) (Orbit copy)");
    await button(restart, "Read-only").click();
    await button(restart, "Check recovery storage").click();
    await restart.getByText(/[1-9]\d* revisions · [1-9]\d* drafts · [1-9]\d* KiB/).waitFor();
    await button(restart, /Version history/).click();
    const revision = button(restart, /Unsaved · Read-only/);
    await revision.waitFor();
    assert.ok(await revision.isDisabled());
    const fallback = await context.newPage();
    await fallback.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        return kind === "webgl2" ? null : original.call(this, kind, ...args);
      };
    });
    await fallback.goto(url);
    await button(fallback, "WebGL 2 unavailable").waitFor();
    const expected = fs.readdirSync(vault, { recursive: true }).filter(name =>
      name.endsWith(".md") && name !== "invalid.md" && !name.startsWith(".")
    );
    assert.equal(await fallback.locator("tbody tr").count(), expected.length);
    for (const side of ["East", "West"]) {
      await button(fallback, "Open Projects/" + side + "/Brief.md").click();
      await fallback.getByText(side + " team", { exact: true }).first().waitFor();
      await button(fallback, "Close note panel").click();
    }
    await fallback.close();
    await restart.close();
    await stop();
    assert.deepEqual(vaultSnapshot(), beforeRestart);
    assert.deepEqual(errors, []);
    console.log(
      "PASS exit rescue, recovery, restart, read-only, preference and star persistence"
    );
  } finally {
    await browser.close();
  }
}
const run = process.argv.includes("--interactions") ? require("./interactions.cjs") : test;
run({ vault, url, start, stop, button, tab })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await stop();
    fs.rmSync(root, { recursive: true, force: true });
  });
