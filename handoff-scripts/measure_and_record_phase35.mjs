import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const OUT_DIR = process.argv[2];
if (!OUT_DIR) throw new Error("Pass a new evidence directory as the first argument.");
fs.mkdirSync(OUT_DIR);
const VIDEO_OUT = path.join(OUT_DIR, "orbit-phase3.5-walkthrough.mp4");
const METRICS_OUT = path.join(OUT_DIR, "phase35-metrics.json");
const CHROME_BIN = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FFMPEG_BIN = "/opt/homebrew/bin/ffmpeg";
const APP_PORT = 3198;
const CDP_PORT = 9360;
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-perf-video-"));
const PROFILE_DIR = path.join(TMP_ROOT, "chrome-profile");
const STATE_DIR = path.join(TMP_ROOT, "state");
const FRAMES_DIR = path.join(TMP_ROOT, "frames");

fs.mkdirSync(FRAMES_DIR, { recursive: true });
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
  async setViewport(width, height, deviceScaleFactor = 1.5) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor,
      mobile: false,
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
  async dragOrbit(fromX, fromY, toX, toY, steps = 16, frameRecorder = null) {
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: fromX,
      y: fromY,
      button: "left",
      clickCount: 1,
    });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = Math.round(fromX + (toX - fromX) * t);
      const y = Math.round(fromY + (toY - fromY) * t);
      await this.send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x,
        y,
        button: "left",
        buttons: 1,
      });
      if (frameRecorder) await frameRecorder();
      else await sleep(22);
    }
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: toX,
      y: toY,
      button: "left",
      clickCount: 1,
    });
  }
  async wheelZoom(x, y, deltaY, steps = 6, frameRecorder = null) {
    for (let i = 0; i < steps; i++) {
      await this.send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x,
        y,
        deltaX: 0,
        deltaY: deltaY / steps,
      });
      if (frameRecorder) await frameRecorder();
      else await sleep(30);
    }
  }
  close() {
    this.ws?.close();
  }
}

async function selectMode(cdp, label) {
  await cdp.evalJs(`(() => {
    const tab = Array.from(document.querySelectorAll('[role="tab"]'))
      .find(t => (t.textContent || "").trim().toLowerCase() === ${JSON.stringify(label.toLowerCase())});
    if (!tab) throw new Error("Missing mode tab: " + ${JSON.stringify(label)});
    tab.click();
  })()`);
}

async function selectScale(cdp, scaleLabel) {
  await cdp.evalJs(`(() => {
    const viewBtn = document.querySelector('button[aria-label="View"]');
    if (viewBtn && viewBtn.getAttribute("aria-expanded") !== "true") viewBtn.click();
  })()`);
  await sleep(120);
  await cdp.evalJs(`(() => {
    const btn = Array.from(document.querySelectorAll('aside[aria-label="View and appearance settings"] button'))
      .find(b => b.textContent?.trim() === ${JSON.stringify(scaleLabel)});
    if (!btn) throw new Error("Missing scale button: " + ${JSON.stringify(scaleLabel)});
    window.scaleStart = performance.now();
    btn.click();
  })()`);
  const scaleMs = await cdp.evalJs(`new Promise(resolve => requestAnimationFrame(() =>
    requestAnimationFrame(() => resolve(+(performance.now() - window.scaleStart).toFixed(1)))))`);
  await sleep(120);
  await cdp.evalJs(`(() => {
    document.querySelector('button[aria-label="Close view settings"]')?.click();
  })()`);
  await sleep(550);
  return scaleMs;
}

async function sampleActiveMovementMetrics(cdp) {
  // Start rAF frame-delta collector while actively orbiting, zooming & hovering
  await cdp.evalJs(`(() => {
    window.__rafDeltas = [];
    window.__rafActive = true;
    window.__drawStart = window.__glStats.draws;
    let last;
    function tick(now) {
      if (!window.__rafActive) return;
      const dt = now - last;
      last = now;
      if (dt > 0) window.__rafDeltas.push(dt);
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  })()`);

  // Perform active camera drag + wheel zoom + hover/selection during sampling!
  await cdp.dragOrbit(740, 440, 960, 350, 18);
  await cdp.wheelZoom(760, 440, -240, 6);
  const selectionMs = await cdp.evalJs(`(async () => {
    const start = performance.now();
    const nav = document.querySelector('aside[aria-label="Vault navigation"]');
    const nova = [...nav.querySelectorAll("button")].find(b => b.textContent.trim() === "NovaChat");
    nova.click();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (!document.querySelector("section h2")?.textContent.includes("NovaChat")) throw Error("Missing selection");
    return +(performance.now() - start).toFixed(1);
  })()`);
  await cdp.dragOrbit(960, 350, 620, 490, 18);
  await cdp.wheelZoom(760, 440, 180, 5);
  await cdp.evalJs(`document.querySelector('button[aria-label="Close inspector"]').click()`);
  await sleep(160);

  return await cdp.evalJs(`(() => {
    window.__rafActive = false;
    const arr = window.__rafDeltas.sort((a, b) => a - b);
    const draws = window.__glStats.draws - window.__drawStart;
    if (!draws || !arr.length) throw Error("No WebGL activity");
    const median = arr[Math.floor(arr.length * 0.5)];
    const p95 = arr[Math.min(arr.length - 1, Math.floor(arr.length * 0.95))];
    const mean = arr.reduce((s, v) => s + v, 0) / arr.length;
    const heapMiB = performance.memory ? +(performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1) : null;
    return {
      frames: arr.length,
      draws,
      estimatedMissed60Hz: arr.reduce((n, ms) => n + Math.max(0, Math.round(ms * 0.06) - 1), 0),
      longestMs: +arr.at(-1).toFixed(2),
      selectionMs: ${selectionMs},
      canvas: [window.orbitCanvas.width, window.orbitCanvas.height],
      medianMs: +median.toFixed(2),
      p95Ms: +p95.toFixed(2),
      avgFps: +(1000 / mean).toFixed(1),
      heapMiB,
      webglStats: { ...window.__glStats },
    };
  })()`);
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
      "--enable-precise-memory-info",
      "--window-size=1280,800",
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

    // Inject WebGL2 draw & resource lifecycle hooks BEFORE loading the app
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(() => {
        const stats = {
          draws: 0,
          liveBuffers: 0,
          liveTextures: 0,
          livePrograms: 0,
        };
        window.__glStats = stats;
        const proto = WebGL2RenderingContext.prototype;
        for (const fn of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) {
          const orig = proto[fn];
          proto[fn] = function(...args) {
            stats.draws++;
            return orig.apply(this, args);
          };
        }
        const cb = proto.createBuffer;
        proto.createBuffer = function(...a) { stats.liveBuffers++; return cb.apply(this, a); };
        const db = proto.deleteBuffer;
        proto.deleteBuffer = function(b) { if (b) stats.liveBuffers = Math.max(0, stats.liveBuffers - 1); return db.call(this, b); };

        const ct = proto.createTexture;
        proto.createTexture = function(...a) { stats.liveTextures++; return ct.apply(this, a); };
        const dt = proto.deleteTexture;
        proto.deleteTexture = function(t) { if (t) stats.liveTextures = Math.max(0, stats.liveTextures - 1); return dt.call(this, t); };

        const cp = proto.createProgram;
        proto.createProgram = function(...a) { stats.livePrograms++; return cp.apply(this, a); };
        const dp = proto.deleteProgram;
        proto.deleteProgram = function(p) { if (p) stats.livePrograms = Math.max(0, stats.livePrograms - 1); return dp.call(this, p); };
      })();`,
    });

    await cdp.setViewport(1280, 800, 1.5);
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${APP_PORT}` });
    await sleep(2400);
    const hardware = await cdp.evalJs(`(() => {
      if (!document.body.innerText.includes("Disk demo") || !document.body.innerText.includes("22 notes"))
        throw Error("Expected isolated 22-note disk demo");
      const canvas = document.querySelector("canvas");
      window.orbitCanvas = canvas;
      const gl = canvas.getContext("webgl2");
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        renderer: gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
        vendor: gl.getParameter(ext.UNMASKED_VENDOR_WEBGL),
        browser: navigator.userAgent
      };
    })()`);
    hardware.chrome = (await cdp.send("Browser.getVersion")).product;
    hardware.macOS = execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).trim();
    console.log(hardware);
    if (!/Metal Renderer: Apple M1 Pro/.test(hardware.renderer)) throw Error("M1 Pro Metal not confirmed");

    // =========================================================================
    // PART 1: Record Walkthrough Video (Black Hole -> Drag/Zoom -> Galaxy -> Graph -> NovaChat select (no jump) -> Focus -> WebSockets -> Back -> Open Note)
    // =========================================================================
    let frameIdx = 0;
    const captureVideoFrame = async (repeat = 1) => {
      const { data } = await cdp.send("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
      });
      const buf = Buffer.from(data, "base64");
      for (let r = 0; r < repeat; r++) {
        const name = `frame-${String(frameIdx++).padStart(4, "0")}.png`;
        fs.writeFileSync(path.join(FRAMES_DIR, name), buf);
      }
    };

    const recordSpan = async (ms, stepMs = 65) => {
      const steps = Math.max(1, Math.round(ms / stepMs));
      for (let i = 0; i < steps; i++) {
        await captureVideoFrame(1);
        await sleep(stepMs);
      }
    };

    // 1a. Black Hole live accretion swirl + drag orbit + zoom
    await recordSpan(750);
    await cdp.dragOrbit(680, 420, 890, 340, 12, () => captureVideoFrame(1));
    await cdp.wheelZoom(720, 420, -200, 5, () => captureVideoFrame(1));
    await recordSpan(450);

    // 1b. Switch to Milky Way Galaxy + orbit
    await selectMode(cdp, "Galaxy");
    await recordSpan(900);
    await cdp.dragOrbit(760, 420, 560, 320, 12, () => captureVideoFrame(1));
    await recordSpan(450);

    // 1c. Switch to Knowledge Graph -> single-click NovaChat (camera stays put!)
    await selectMode(cdp, "Graph");
    await recordSpan(900);
    await cdp.evalJs(`(() => {
      document.querySelector('button[aria-label="Expand Projects notes"]')?.click();
    })()`);
    await sleep(120);
    await cdp.evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('aside[aria-label="Vault navigation"] button'))
        .find(b => b.textContent?.trim() === "NovaChat");
      btn?.click();
    })()`);
    await recordSpan(650); // Shows inspector opened while camera did NOT jump!

    // 1d. Click Focus on NovaChat (2nd orbit) -> smooth ~720ms transition into Solar-System Orrery
    await cdp.evalJs(`(() => {
      const insp = document.querySelector('section[aria-label*="Selected note inspector"]');
      Array.from(insp?.querySelectorAll("button") || []).find(b => b.textContent?.trim() === "2nd orbit")?.click();
    })()`);
    await sleep(80);
    await cdp.evalJs(`(() => {
      const insp = document.querySelector('section[aria-label*="Selected note inspector"]');
      Array.from(insp?.querySelectorAll("button") || []).find(b => b.textContent?.trim() === "Focus")?.click();
    })()`);
    await recordSpan(950);

    // 1e. Click WebSockets chip -> Focus WebSockets -> Back to NovaChat!
    await cdp.evalJs(`(() => {
      const insp = document.querySelector('section[aria-label*="Selected note inspector"]');
      Array.from(insp?.querySelectorAll("button") || []).find(b => b.textContent?.trim() === "WebSockets")?.click();
    })()`);
    await recordSpan(450);
    await cdp.evalJs(`(() => {
      const insp = document.querySelector('section[aria-label*="Selected note inspector"]');
      Array.from(insp?.querySelectorAll("button") || []).find(b => b.textContent?.trim() === "Focus")?.click();
    })()`);
    await recordSpan(900);

    await cdp.evalJs(`(() => {
      document.querySelector('button[aria-label="Back to previous view"]')?.click();
    })()`);
    await recordSpan(950);

    // 1f. Click Open note on NovaChat -> inspect Markdown reader -> close drawer
    await cdp.evalJs(`(() => {
      const insp = document.querySelector('section[aria-label*="Selected note inspector"]');
      Array.from(insp?.querySelectorAll("button") || []).find(b => b.textContent?.includes("Open note"))?.click();
    })()`);
    await recordSpan(850);
    await cdp.evalJs(`(() => {
      document.querySelector('button[aria-label="Close note panel"]')?.click();
    })()`);
    await recordSpan(450);

    // Encode MP4 via ffmpeg (16 fps playback)
    execFileSync(FFMPEG_BIN, [
      "-n",
      "-framerate",
      "16",
      "-i",
      path.join(FRAMES_DIR, "frame-%04d.png"),
      "-c:v",
      "libx264",
      "-preset",
      "fast",
      "-crf",
      "21",
      "-pix_fmt",
      "yuv420p",
      VIDEO_OUT,
    ]);
    console.log("Encoded walkthrough MP4:", VIDEO_OUT, `(${frameIdx} frames)`);

    // =========================================================================
    // PART 2: Active-Movement Frame-Time Benchmarks at 22, 1,000, 5,000 & 10,000 Notes
    // =========================================================================
    await cdp.setViewport(1440, 900, 2);
    await cdp.evalJs(`(() => {
      document.querySelector('button[aria-label="Close inspector"]')?.click();
      document.querySelector('button[aria-label="Return to overview"]')?.click();
    })()`);
    await sleep(600);

    const scales = [
      { label: "Vault", count: 22 },
      { label: "1k", count: 1000 },
      { label: "5k", count: 5000 },
      { label: "10k", count: 10000 },
    ];
    const modes = ["Black hole", "Galaxy", "Graph"];
    const benchmarks = [];
    const scaleSwitchMs = {};

    for (const sc of scales) {
      scaleSwitchMs[sc.count] = await selectScale(cdp, sc.label);
      for (const m of modes) {
        await selectMode(cdp, m);
        await sleep(150);
        await cdp.evalJs(`(() => {
          if (!document.querySelector("footer").innerText.includes("${sc.count} notes") ||
              document.querySelector('header [aria-selected="true"]')?.textContent.trim() !== "${m}")
            throw Error("Wrong dataset or map");
          document.querySelector('button[aria-label="Reset camera"]').click();
          document.querySelector('button[aria-label="Expand Projects notes"]')?.click();
        })()`);
        await sleep(1050);
        const metrics = await sampleActiveMovementMetrics(cdp);
        const entry = { scale: sc.count, mode: m, ...metrics };
        console.log("Benchmark:", JSON.stringify(entry));
        benchmarks.push(entry);
      }
    }

    // =========================================================================
    // PART 3: Repeated Mode-Switch GPU Lifecycle & Idle 0-Draw Verification
    // =========================================================================
    await selectScale(cdp, "Vault");
    await sleep(400);
    for (const m of modes) {
      await selectMode(cdp, m);
      await sleep(180);
    }
    await sleep(900);
    const gpuBeforeSwitches = await cdp.evalJs(`({ ...window.__glStats })`);
    for (let cycle = 0; cycle < 5; cycle++) {
      for (const m of modes) {
        await selectMode(cdp, m);
        await sleep(160);
      }
    }
    await sleep(900);
    if (!await cdp.evalJs("window.orbitCanvas === document.querySelector('canvas') && !window.orbitCanvas.getContext('webgl2').isContextLost()"))
      throw Error("Canvas replaced or context lost");
    const gpuAfterSwitches = await cdp.evalJs(`({ ...window.__glStats })`);

    const hiddenDraws = await cdp.evalJs(`(async () => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      await new Promise(resolve => setTimeout(resolve, 250));
      const start = window.__glStats.draws;
      await new Promise(resolve => setTimeout(resolve, 450));
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
      return window.__glStats.draws - start;
    })()`);
    await sleep(250);
    // List view 0-draw verification
    await cdp.evalJs(`(() => {
      const listBtn = Array.from(document.querySelectorAll('aside[aria-label="Vault navigation"] button'))
        .find(b => b.textContent?.includes("List view"));
      listBtn?.click();
    })()`);
    await sleep(260);
    if (!await cdp.evalJs('document.body.innerText.includes("Return to 3D universe")')) throw Error("List did not open");
    const drawsStartList = await cdp.evalJs(`window.__glStats.draws`);
    await sleep(450);
    const drawsEndList = await cdp.evalJs(`window.__glStats.draws`);
    const listViewDraws = drawsEndList - drawsStartList;

    // Return to 3D map and verify full-width reader 0-draw
    await cdp.evalJs(`(() => {
      const retBtn = Array.from(document.querySelectorAll("button"))
        .find(b => b.textContent?.includes("Return to 3D universe"));
      retBtn?.click();
    })()`);
    await sleep(350);

    // =========================================================================
    // PART 4: Demo Note Save & Reopen Persistence + Full-Width Reader 0-Draw
    // =========================================================================
    await cdp.evalJs(`(() => {
      const exp = document.querySelector('button[aria-label="Expand Projects notes"]');
      exp?.click();
    })()`);
    await sleep(150);
    await cdp.evalJs(`(() => {
      const openNova = document.querySelector('button[aria-label="Open NovaChat"]');
      openNova?.click();
    })()`);
    await sleep(350);

    // Expand to full-width reader -> verify 0 WebGL draws while covered!
    await cdp.evalJs(`(() => {
      document.querySelector('button[aria-label="Expand to full-width reader"]')?.click();
    })()`);
    await sleep(280);
    if (!await cdp.evalJs("!!document.querySelector('main[inert]')")) throw Error("Reader not expanded");
    const drawsStartFull = await cdp.evalJs(`window.__glStats.draws`);
    await sleep(450);
    const drawsEndFull = await cdp.evalJs(`window.__glStats.draws`);
    const fullReaderDraws = drawsEndFull - drawsStartFull;

    await cdp.evalJs(`(() => {
      document.querySelector('button[aria-label="Exit full-width reader"]')?.click();
    })()`);
    await sleep(200);

    // Edit NovaChat and wait for 900ms Disk demo autosave, then reload and verify persisted Markdown!
    await cdp.evalJs(`(() => {
      const editTab = Array.from(document.querySelectorAll('[role="tab"]')).find(t => t.textContent?.trim() === "Edit");
      editTab?.click();
    })()`);
    await sleep(150);
    const marker = "Phase 3.5 solar verification note.";
    await cdp.evalJs(`(() => {
      const ta = document.querySelector("#orbit-markdown-editor");
      if (!ta) throw new Error("Missing markdown editor textarea");
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
      setter.call(ta, ta.value + "\\n" + ${JSON.stringify(marker)});
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await sleep(1450); // allow 900ms Disk demo autosave to complete

    await cdp.send("Page.reload", {});
    await sleep(2200);
    await cdp.evalJs(`(() => {
      document.querySelector('button[aria-label="Expand Projects notes"]')?.click();
    })()`);
    await sleep(150);
    await cdp.evalJs(`(() => {
      document.querySelector('button[aria-label="Open NovaChat"]')?.click();
    })()`);
    await sleep(350);
    const persistedOk = fs.readFileSync(path.join(STATE_DIR, "demo/Projects/NovaChat.md"), "utf8").includes(marker) &&
      await cdp.evalJs(`document.body.innerText.includes(${JSON.stringify(marker)})`);

    const report = {
      hardware,
      videoPath: path.basename(VIDEO_OUT),
      videoFrames: frameIdx,
      benchmarks,
      scaleSwitchMs,
      gpuLifecycle: {
        before15ModeSwitches: gpuBeforeSwitches,
        after15ModeSwitches: gpuAfterSwitches,
        simulatedHiddenDrawsDuring450ms: hiddenDraws,
        listViewDrawsDuring450ms: listViewDraws,
        fullWidthReaderDrawsDuring450ms: fullReaderDraws,
      },
      demoSaveAndReopenPersisted: persistedOk,
    };

    fs.writeFileSync(METRICS_OUT, JSON.stringify(report, null, 2));
    console.log("Saved metrics report:", METRICS_OUT);
    console.log(
      "GPU & Persistence summary:",
      JSON.stringify({
        gpuLifecycle: report.gpuLifecycle,
        demoSaveAndReopenPersisted: persistedOk,
      })
    );

    if (hiddenDraws !== 0 || listViewDraws !== 0 || fullReaderDraws !== 0 || !persistedOk) {
      throw new Error(
        `Failed idle draw or persistence check: list=${listViewDraws}, full=${fullReaderDraws}, persisted=${persistedOk}`
      );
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
