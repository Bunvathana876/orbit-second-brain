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
      if (agent === "codex") {
        await p.evaluate(() => (window.deny = true));
        await button(p, "Copy reviewed prompt").click();
        await dialog.getByText(/Clipboard unavailable/).waitFor();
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

    const linkSource = path.join(vault, "Projects/LinkReview.md");
    const originalLink = "[[Brief#Plan|Project plan]]";
    fs.writeFileSync(linkSource, originalLink);
    for (const team of ["East", "West"]) {
      const folder = path.join(vault, "Projects", team);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, "Brief.md"), "## Plan\n" + team + " team");
    }
    await stop();
    await start(false);
    const restart = await context.newPage();
    await restart.goto(url);
    await button(restart, "Read-only").waitFor();
    await open(restart, "WindowIso", "WindowIso");
    await restart.getByText(/Read-only · Draft preserved/).waitFor();
    assert.equal(
      await restart.getByRole("button", { name: "Discard draft" }).count(),
      0
    );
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
    await open(restart, "Brief", "Projects/East/Brief.md");
    await restart.getByText("East team", { exact: true }).first().waitFor();
    await open(restart, "LinkReview", "LinkReview");
    const choose = button(restart, "Project plan · 2 matches");
    await choose.click();
    const dialog = restart.getByRole("dialog", { name: "Choose a linked note" });
    await dialog.waitFor();
    await restart.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await choose.click();
    await dialog.getByRole("button", { name: "Projects/West/Brief.md" }).click();
    await restart.getByText("West team", { exact: true }).first().waitFor();
    assert.equal(read(linkSource), originalLink);
    console.log("PASS duplicate title search and read-only WikiLink choices");
    assert.deepEqual(errors, []);
    console.log(
      "PASS exit rescue, recovery, restart, read-only, preference and star persistence"
    );
  } finally {
    await browser.close();
  }
}
test()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await stop();
    fs.rmSync(root, { recursive: true, force: true });
  });
