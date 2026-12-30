import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const OUT_DIR = process.argv[2];
if (!OUT_DIR) throw new Error("Pass a new evidence directory as the first argument.");
fs.mkdirSync(OUT_DIR);
const CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const APP_PORT = 3196;
const CDP_PORT = 9358;
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-qa-after-"));
const PROFILE_DIR = path.join(TMP_ROOT, "chrome-profile");
const STATE_DIR = path.join(TMP_ROOT, "state");


const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForJson(url, retries = 50) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => {
      this.ws.addEventListener("open", res, { once: true });
      this.ws.addEventListener("error", rej, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async setViewport(width, height, deviceScaleFactor = 2) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor,
      mobile: width < 600,
    });
  }
  async evalJs(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error("JS exception: " + JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }
  async screenshot(name) {
    const { data } = await this.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
    });
    const full = path.join(OUT_DIR, name);
    fs.writeFileSync(full, Buffer.from(data, "base64"));
    console.log("Captured AFTER:", full);
  }
  close() {
    this.ws?.close();
  }
}

async function applyPreset(cdp, label) {
  await cdp.evalJs(`(() => {
    const viewBtn = document.querySelector('button[aria-label="View"]');
    if (viewBtn && viewBtn.getAttribute("aria-expanded") !== "true") viewBtn.click();
  })()`);
  await sleep(180);
  await cdp.evalJs(`(() => {
    const btn = Array.from(document.querySelectorAll('aside[aria-label="View and appearance settings"] button'))
      .find(b => b.textContent?.trim() === ${JSON.stringify(label)});
    if (!btn) throw new Error("Missing camera preset button: " + ${JSON.stringify(label)});
    btn.click();
  })()`);
  await sleep(150);
  await cdp.evalJs(`(() => {
    const closeBtn = document.querySelector('button[aria-label="Close view settings"]');
    closeBtn?.click();
  })()`);
  await sleep(1000);
}

async function selectMode(cdp, labelRegexSource) {
  await cdp.evalJs(`(() => {
    const re = new RegExp(${JSON.stringify(labelRegexSource)}, "i");
    const tab = Array.from(document.querySelectorAll('[role="tab"]')).find(t => re.test(t.textContent || t.getAttribute("aria-label") || ""));
    if (!tab) throw new Error("Missing tab: " + ${JSON.stringify(labelRegexSource)});
    tab.click();
  })()`);
  await sleep(1200);
}

async function main() {
  if (fs.readdirSync(".").some(name => /^\.env($|\.(local|production)(\.local)?$)/.test(name))) {
    throw new Error("Run in a clean source copy without Next.js environment files.");
  }
  const env = { ...process.env, NEXT_PUBLIC_ORBIT_BROWSER_DEMO: "0", NEXT_TELEMETRY_DISABLED: "1", ORBIT_DATA_DIR: STATE_DIR };
  delete env.ORBIT_VAULT_PATH;
  delete env.ORBIT_ALLOW_WRITES;

  const server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(APP_PORT)],
    { env, stdio: ["ignore", "pipe", "inherit"] }
  );

  await new Promise((resolve, reject) => {
    server.once("exit", () => reject(new Error("Next server exited early")));
    server.stdout.on("data", (d) => {
      if (d.toString().includes("Ready in")) resolve();
    });
  });

  const chrome = spawn(
    CHROME_BIN,
    [
      "--headless=new",
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${PROFILE_DIR}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
      "--use-angle=metal",
      "--window-size=1440,900",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  try {
    const targets = await waitForJson(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const pageTarget = targets.find((t) => t.type === "page");
    const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    // Read the actual note mesh matrices once, without adding a camera API to Orbit.
    const pose = () => cdp.evalJs(`new Promise((resolve, reject) => {
      const proto = WebGL2RenderingContext.prototype;
      const draw = proto.drawElementsInstanced;
      const timer = setTimeout(() => reject(Error("Missing 22-star draw")), 2000);
      proto.drawElementsInstanced = function(...args) {
        if (args[4] === 22 && args[1] > 1000) {
          clearTimeout(timer);
          proto.drawElementsInstanced = draw;
          const program = this.getParameter(this.CURRENT_PROGRAM);
          resolve(["modelViewMatrix", "projectionMatrix"].flatMap(name =>
            Array.from(this.getUniform(program, this.getUniformLocation(program, name)))
          ));
        }
        return draw.apply(this, args);
      };
    })`);
    const samePose = (a, b) => a.length === 32 && a.every((x, i) => Math.abs(x - b[i]) < 0.00001);
    const consoleErrors = [];
    cdp.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.method === "Runtime.exceptionThrown") {
        consoleErrors.push(JSON.stringify(msg.params));
      }
    });

    await cdp.setViewport(1440, 900, 2);
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${APP_PORT}` });
    await sleep(2600);

    const storageCheck = await cdp.evalJs(`document.body.innerText.includes("Disk demo") && document.body.innerText.includes("22 notes")`);
    if (!storageCheck) {
      throw new Error("Expected Disk demo indicator in top strip!");
    }

    // Pause motion for deterministic still captures
    await cdp.evalJs(`(() => {
      const pauseBtn = document.querySelector('button[aria-label="Pause space motion"]');
      pauseBtn?.click();
    })()`);
    await sleep(450);

    // 1. Black Hole 1440x900 (Default Tilted)
    await cdp.screenshot("after-01-black-hole-1440x900.png");

    // Special Black Hole Angles (Close, Overhead, Edge-on)
    await applyPreset(cdp, "Close");
    await cdp.screenshot("after-09-black-hole-closeup.png");

    await applyPreset(cdp, "Overhead");
    await cdp.screenshot("after-10-black-hole-overhead.png");

    await applyPreset(cdp, "Edge-on");
    await cdp.screenshot("after-11-black-hole-edge-on.png");

    await applyPreset(cdp, "Tilted");

    // 2. Galaxy 1440x900 (Default Tilted Milky Way + Edge-on 3D bulge/dust rift)
    await selectMode(cdp, "^Galaxy$");
    await cdp.screenshot("after-02-galaxy-1440x900.png");

    await applyPreset(cdp, "Edge-on");
    await cdp.screenshot("after-12-galaxy-edge-on.png");

    await applyPreset(cdp, "Tilted");

    // 3. Graph Overview 1440x900
    await selectMode(cdp, "^Graph$");
    await cdp.screenshot("after-03-graph-overview-1440x900.png");

    const overview = await pose();
    // 4. Interaction Flow & Graph Focused Solar-System Orrery (NovaChat -> Focus -> WebSockets -> Back)
    // Expand Projects in left navigator and single-click NovaChat
    await cdp.evalJs(`(() => {
      const exp = document.querySelector('button[aria-label="Expand Projects notes"]');
      exp?.click();
    })()`);
    await sleep(200);
    await cdp.evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('aside[aria-label="Vault navigation"] button'))
        .find(b => b.textContent?.trim() === "NovaChat");
      if (!btn) throw new Error("NovaChat button not found in sidebar");
      btn.click();
    })()`);
    await sleep(450);

    // Verify inspector opened WITH NovaChat WITHOUT focusing yet
    const inspectorCheck = await cdp.evalJs(`(() => {
      const insp = document.querySelector('section[aria-label*="Selected note inspector"]');
      const focusBtn = Array.from(insp?.querySelectorAll("button") || []).find(b => b.textContent?.trim() === "Focus");
      return { hasInspector: Boolean(insp), hasFocusBtn: Boolean(focusBtn), text: insp?.innerText || "" };
    })()`);
    console.log("Single-click NovaChat inspector check:", {
      hasInspector: inspectorCheck.hasInspector,
      hasFocusBtn: inspectorCheck.hasFocusBtn,
    });
    if (!inspectorCheck.hasFocusBtn || !samePose(overview, await pose())) {
      throw Error("Selection moved the camera or did not open the inspector");
    }
    await cdp.screenshot("after-13a-novachat-selected-inspector.png");

    // Enable 2nd orbit ring and click Focus on NovaChat
    await cdp.evalJs(`(() => {
      const insp = document.querySelector('section[aria-label*="Selected note inspector"]');
      const secondBtn = Array.from(insp?.querySelectorAll("button") || []).find(b => b.textContent?.trim() === "2nd orbit");
      secondBtn?.click();
    })()`);
    await sleep(150);
    await cdp.evalJs(`(() => {
      const insp = document.querySelector('section[aria-label*="Selected note inspector"]');
      const focusBtn = Array.from(insp?.querySelectorAll("button") || []).find(b => b.textContent?.trim() === "Focus");
      focusBtn?.click();
    })()`);
    await sleep(1050);
    const focused = await pose();
    if (samePose(overview, focused)) throw Error("Focus did not move the camera");
    await cdp.screenshot("after-04-graph-novachat-focused-1440x900.png");

    // Follow WebSockets from connected chips (click to select, then Focus), then click Back!
    await cdp.evalJs(`(() => {
      const insp = document.querySelector('section[aria-label*="Selected note inspector"]');
      const wsChip = Array.from(insp?.querySelectorAll("button") || []).find(b => b.textContent?.trim() === "WebSockets");
      if (!wsChip) throw new Error("WebSockets neighbor chip not found!");
      wsChip.click();
    })()`);
    await sleep(300);
    await cdp.evalJs(`(() => {
      const insp = document.querySelector('section[aria-label*="Selected note inspector"]');
      const focusBtn = Array.from(insp?.querySelectorAll("button") || []).find(b => b.textContent?.trim() === "Focus");
      focusBtn?.click();
    })()`);
    await sleep(1000);
    if (!await cdp.evalJs(`document.querySelector("section h2")?.textContent === "WebSockets"`))
      throw Error("Expected WebSockets inspector");
    await cdp.screenshot("after-13b-websockets-focused.png");

    // Click Back and verify exact return to NovaChat focused state!
    await cdp.evalJs(`(() => {
      const backBtn = document.querySelector('button[aria-label="Back to previous view"]');
      if (!backBtn) throw new Error("Back button missing after focusing WebSockets!");
      backBtn.click();
    })()`);
    await sleep(1000);
    const backCheck = await cdp.evalJs(`(() => {
      const insp = document.querySelector('section[aria-label*="Selected note inspector"]');
      const focusedPressed = insp?.querySelector('button[aria-pressed="true"]')?.textContent?.trim();
      return {
        title: insp?.querySelector("h2")?.textContent?.trim(),
        focusedPressed,
      };
    })()`);
    console.log("Back button restoration check:", backCheck);
    if (backCheck.title !== "NovaChat" || backCheck.focusedPressed !== "Focused") {
      throw new Error("Back button did not restore NovaChat focused state: " + JSON.stringify(backCheck));
    }
    if (!samePose(focused, await pose())) throw Error("Back did not restore camera and zoom");
    console.log("Selection, Focus and Back verified against WebGL matrices");
    await cdp.screenshot("after-13c-back-restored-novachat.png");

    // Clear selection & return to overview for 1280x800 comparison shots
    await cdp.evalJs(`(() => {
      document.querySelector('button[aria-label="Close inspector"]')?.click();
      document.querySelector('button[aria-label="Return to overview"]')?.click();
      document.querySelector('button[aria-label="Collapse Projects notes"]')?.click();
    })()`);
    await sleep(900);

    // 1280x800 Views
    await cdp.setViewport(1280, 800, 2);
    await selectMode(cdp, "^Black hole$");
    await cdp.screenshot("after-05-black-hole-1280x800.png");

    await selectMode(cdp, "^Galaxy$");
    await cdp.screenshot("after-06-galaxy-1280x800.png");

    await selectMode(cdp, "^Graph$");
    await cdp.screenshot("after-07-graph-1280x800.png");

    // 390x844 Narrow layout (enable List view fallback as narrow default)
    await cdp.setViewport(390, 844, 2);
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${APP_PORT}` });
    await sleep(1800);
    await cdp.screenshot("after-08-narrow-390x844.png");

    if (consoleErrors.length > 0) {
      console.error("Console exceptions detected:", consoleErrors);
      throw new Error("Runtime exceptions occurred during QA capture!");
    }

    cdp.close();
  } finally {
    chrome.kill("SIGTERM");
    server.kill("SIGTERM");
    await sleep(600);
    try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch {}
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
