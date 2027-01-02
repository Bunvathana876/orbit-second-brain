import type { MapMode } from "@/types/orbit";

/**
 * Approved Orbit ASCII V2 glyph luminance ramp (28 glyphs, bold above index 16).
 */
export const ASCII_GLYPHS = "..,:;'~-_=+^vixotszXOCU8WM#@";
export const ATLAS_CELL_W = 20;
export const ATLAS_CELL_H = 32;

/**
 * Approved Orbit ASCII V2 palette (0..12) + Orbit folder accents for Knowledge Graph (13..18).
 * - 0..4: Event Horizon amber -> gold -> warm ivory
 * - 5..7: Spiral Bloom violet -> lilac -> pale lavender
 * - 8..11: Spiral Bloom deep blue -> electric blue -> cyan -> incandescent white-cyan
 * - 12: Spiral Bloom warm golden core
 * - 13..18: Orbit constellation folder tones (Projects, Development, AI Lab, University, Resources, Journal)
 */
export const ASCII_COLORS = [
  "#a24821",
  "#ff762c",
  "#ffac51",
  "#ffd694",
  "#fff3cc",
  "#7438f4",
  "#b372ff",
  "#f3caff",
  "#295edc",
  "#45afff",
  "#74efff",
  "#ebffff",
  "#ffdd88",
  "#ffae72",
  "#94acff",
  "#c496ff",
  "#65e4cb",
  "#fc92b5",
  "#f3d478",
] as const;

export const FOLDER_COLOR_TO_ATLAS_ROW: Record<string, number> = {
  "#FFAE72": 13,
  "#94ACFF": 14,
  "#C496FF": 15,
  "#65E4CB": 16,
  "#FC92B5": 17,
  "#F3D478": 18,
};

let sharedAtlas: HTMLCanvasElement | null = null;

/**
 * Builds and caches the shared monospace glyph atlas once per browser session.
 */
export function getSharedAsciiAtlas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (sharedAtlas) return sharedAtlas;

  const atlas = document.createElement("canvas");
  atlas.width = ATLAS_CELL_W * ASCII_GLYPHS.length;
  atlas.height = ATLAS_CELL_H * ASCII_COLORS.length;
  const ctx = atlas.getContext("2d");
  if (!ctx) return null;

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let row = 0; row < ASCII_COLORS.length; row++) {
    ctx.fillStyle = ASCII_COLORS[row];
    for (let col = 0; col < ASCII_GLYPHS.length; col++) {
      ctx.font = (col > 16 ? "bold " : "") + "30px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(
        ASCII_GLYPHS[col],
        col * ATLAS_CELL_W + ATLAS_CELL_W / 2,
        row * ATLAS_CELL_H + ATLAS_CELL_H / 2
      );
    }
  }

  sharedAtlas = atlas;
  return sharedAtlas;
}

export function createSeededRng(initialSeed: number): () => number {
  let seed = initialSeed >>> 0;
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function bell(x: number): number {
  return Math.exp(-x * x);
}

export function drawRadialHaze(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: string,
  angle = 0
) {
  if (rx <= 0 || ry <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  if (angle !== 0) ctx.rotate(angle);
  ctx.scale(rx, ry);
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  grad.addColorStop(0, color);
  grad.addColorStop(1, "transparent");
  ctx.fillStyle = grad;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

/**
 * Renders the cached static deep-space starfield & atmospheric haze onto an offscreen canvas.
 * Called ONLY on resize, zoom, or mode change — blitted in <0.2ms on animated frames.
 */
export function renderAsciiSky(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cx: number,
  cy: number,
  r: number,
  mapMode: MapMode,
  dustDensity: number,
  tiltOffset = 0
) {
  const rand = createSeededRng(3903);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#02040a";
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = "lighter";
  drawRadialHaze(
    ctx,
    cx,
    cy,
    w * 0.74,
    h * 0.69,
    mapMode === "galaxy" ? "#080c26" : mapMode === "graph" ? "#060b18" : "#070810"
  );

  if (mapMode === "galaxy") {
    drawRadialHaze(ctx, cx, cy, r * 0.19, r * 0.16, "#ffd470");
    drawRadialHaze(ctx, cx, cy, r * 1.28, r * 0.78, "#201748", 0.32 + tiltOffset);
    drawRadialHaze(
      ctx,
      cx - r * 0.48,
      cy - r * 0.19,
      r * 0.66,
      r * 0.46,
      "#1c0537",
      0.5 + tiltOffset
    );
    drawRadialHaze(
      ctx,
      cx + r * 0.48,
      cy + r * 0.12,
      r * 0.63,
      r * 0.46,
      "#001c39",
      0.35 + tiltOffset
    );
  } else if (mapMode === "black-hole") {
    drawRadialHaze(ctx, cx, cy, r * 2.65, r * 1.95, "#311305");
    drawRadialHaze(ctx, cx, cy, r * 4.5, r * 0.42, "#561b05", -0.125 + tiltOffset);
  } else {
    drawRadialHaze(ctx, cx, cy, Math.min(w, h) * 0.48, Math.min(w, h) * 0.36, "#0d162a");
  }

  const densityScale = Math.max(0.2, Math.min(1.25, dustDensity));
  const modeStarFactor = mapMode === "graph" ? 0.55 : 1.0;
  const starCount = Math.min(
    4200,
    Math.round(((w * h) / 400) * densityScale * modeStarFactor)
  );

  for (let i = 0; i < starCount; i++) {
    const x = w * rand();
    const y = h * rand();
    const k = rand() ** 8;
    const tint = rand() > 0.76 ? "#ffc791" : "#9ac6ff";
    ctx.globalAlpha = 0.22 + k * 0.7;
    if (k > 0.77) {
      drawRadialHaze(ctx, x, y, 5 * k, 5 * k, tint + "58");
    }
    if (k > 0.974) {
      drawRadialHaze(ctx, x, y, 17, 17, tint + "40");
      drawRadialHaze(ctx, x, y, 1.1, 12, tint);
      drawRadialHaze(ctx, x, y, 9, 1.2, tint);
    }
    ctx.fillStyle = tint;
    ctx.fillRect(x, y, 0.55 + k, 0.55 + k);
  }

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}
