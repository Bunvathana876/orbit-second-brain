import {
  ASCII_COLORS,
  ASCII_GLYPHS,
  ATLAS_CELL_H,
  ATLAS_CELL_W,
  bell,
  createSeededRng,
} from "@/lib/ascii/atlas";
import type { GalaxyPreset } from "@/types/orbit";

/**
 * Precomputed Spiral Bloom ASCII Galaxy cell field.
 * Stores ONLY cells inside the galactic ellipse (d <= 1.42) in flat Float32Arrays
 * so animated frames evaluate only 2 trig ops per active cell with zero allocations.
 */
export interface GalaxyField {
  count: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  r: number;
  step: number;
  sy: number;
  cellX: Float32Array;
  cellY: Float32Array;
  d: Float32Array;
  pBase: Float32Array;
  falloffClumpQ: Float32Array;
  staticLum: Float32Array;
  dustBoostMask: Uint8Array;
  dustRand: Float32Array;
  isViolet: Uint8Array;
}

/**
 * Builds the Spiral Bloom ASCII Galaxy cell field using the approved Orbit ASCII V2
 * logarithmic spiral mathematics, while respecting Orbit's galaxyPreset & interactive camera tilt.
 */
export function buildGalaxyField(
  w: number,
  h: number,
  cx: number,
  cy: number,
  r: number,
  step: number,
  galaxyPreset: GalaxyPreset = "galaxy",
  tiltOffset = 0,
  squashScale = 1.0,
  dustDensity = 0.85
): GalaxyField {
  const sy = step * 1.38;
  const rand = createSeededRng(8033);

  // V2 tilted ellipse: u = 0.93*x + 0.368*y, v = (0.93*y - 0.368*x) / 0.68
  const baseAngle = 0.3768 + tiltOffset;
  const cosA = Math.cos(baseAngle);
  const sinA = Math.sin(baseAngle);
  const squash = Math.max(0.32, Math.min(1.0, 0.68 * squashScale));

  const windFactor =
    galaxyPreset === "spiral"
      ? 6.9
      : galaxyPreset === "orbits"
        ? 4.6
        : 5.8;
  const armCount = galaxyPreset === "orbits" ? 3 : 2;
  const dustGain =
    (galaxyPreset === "minimal" ? 0.52 : 1.0) *
    (Math.max(0.2, Math.min(1.2, dustDensity)) / 0.85);

  const jMin = -Math.ceil(cy / sy);
  const jMax = Math.floor((h - cy) / sy);
  const iMin = -Math.ceil(cx / step);
  const iMax = Math.floor((w - cx) / step);
  const maxCells = Math.max(1, (jMax - jMin + 1) * (iMax - iMin + 1));

  const cellX = new Float32Array(maxCells);
  const cellY = new Float32Array(maxCells);
  const dArr = new Float32Array(maxCells);
  const pBaseArr = new Float32Array(maxCells);
  const falloffClumpQArr = new Float32Array(maxCells);
  const staticLumArr = new Float32Array(maxCells);
  const dustBoostMask = new Uint8Array(maxCells);
  const dustRandArr = new Float32Array(maxCells);
  const isViolet = new Uint8Array(maxCells);

  let count = 0;

  for (let j = jMin; j <= jMax; j++) {
    const y = (j * sy) / r;
    const Y = cy + j * sy;
    for (let i = iMin; i <= iMax; i++) {
      const x = (i * step) / r;
      const q = rand();
      const dust = rand();

      const u = cosA * x + sinA * y;
      const v = (cosA * y - sinA * x) / squash;
      const d = Math.hypot(u, v);
      if (d > 1.42) continue;

      const theta = Math.atan2(v, u);
      const ripple =
        0.15 * Math.sin(21 * d + 3 * theta) +
        0.09 * Math.sin(44 * d - 6 * theta);
      const pBase =
        armCount * theta - windFactor * Math.log(0.12 + d) + 1.65 + ripple;
      const clump =
        0.78 +
        0.21 * Math.sin(39 * d + theta * 5) +
        0.18 * Math.cos(48 * d - theta * 6);
      const falloff = 1 / (1 + Math.exp(13 * (d - 0.831)));
      const falloffClumpQ = falloff * clump * (0.21 + q * 1.29);
      const staticLum =
        0.17 * bell(d / 0.92) * dust * dustGain +
        (0.5 + q) * (0.53 * bell(d / 0.24) + 1.4 * bell(d / 0.095));

      cellX[count] = cx + i * step;
      cellY[count] = Y;
      dArr[count] = d;
      pBaseArr[count] = pBase;
      falloffClumpQArr[count] = falloffClumpQ;
      staticLumArr[count] = staticLum;
      dustBoostMask[count] = dust > 0.969 && d < 0.92 ? 1 : 0;
      dustRandArr[count] = dust;
      isViolet[count] = u + 0.085 * Math.sin(d * 12) < 0 ? 1 : 0;
      count++;
    }
  }

  return {
    count,
    w,
    h,
    cx,
    cy,
    r,
    step,
    sy,
    cellX: cellX.slice(0, count),
    cellY: cellY.slice(0, count),
    d: dArr.slice(0, count),
    pBase: pBaseArr.slice(0, count),
    falloffClumpQ: falloffClumpQArr.slice(0, count),
    staticLum: staticLumArr.slice(0, count),
    dustBoostMask: dustBoostMask.slice(0, count),
    dustRand: dustRandArr.slice(0, count),
    isViolet: isViolet.slice(0, count),
  };
}

/**
 * Draws the Spiral Bloom ASCII Galaxy onto the main Canvas 2D context.
 * Returns the number of glyphs drawn this frame.
 */
export function drawGalaxyField(
  ctx: CanvasRenderingContext2D,
  bloomCtx: CanvasRenderingContext2D | null,
  bloomCanvas: HTMLCanvasElement | null,
  atlas: HTMLCanvasElement,
  field: GalaxyField,
  phase: number,
  glowIntensity: number,
  bloomScale: number,
  bloomBlurPx: number
): number {
  const {
    count,
    w,
    h,
    step,
    sy,
    cellX,
    cellY,
    d,
    pBase,
    falloffClumpQ,
    staticLum,
    dustBoostMask,
    dustRand,
    isViolet,
  } = field;

  ctx.globalCompositeOperation = "lighter";
  if (bloomCtx && bloomCanvas) {
    bloomCtx.clearRect(0, 0, bloomCanvas.width, bloomCanvas.height);
  }

  const maxGlyphIdx = ASCII_GLYPHS.length - 1;
  const halfStep = step * 0.5;
  const halfSy = sy * 0.5;
  const bStep = step * bloomScale;
  const bSy = sy * bloomScale;
  const glowGain = Math.max(0.45, Math.min(1.4, glowIntensity / 0.9));
  let drawn = 0;

  for (let k = 0; k < count; k++) {
    const p = pBase[k] + phase;
    const arm = 1 - Math.cos(p);
    const ridge = bell(arm / 0.23);
    const mist = bell(arm / 0.86);
    const secondary = bell((1 - Math.cos(p + 0.91)) / 0.07);
    const band = 0.11 + 0.43 * mist + 0.81 * ridge + 0.27 * secondary;

    let lum = (falloffClumpQ[k] * band + staticLum[k]) * glowGain;
    if (dustBoostMask[k] === 1) {
      lum += 0.38 * mist * glowGain;
    }

    if (lum < 0.086) continue;

    const dk = d[k];
    const tint =
      dk < 0.111
        ? 12
        : dk < 0.164 || lum > 1.15
          ? 11
          : isViolet[k] === 1
            ? lum > 0.8
              ? 7
              : lum > 0.38
                ? 6
                : 5
            : lum > 0.77
              ? 10
              : lum > 0.38
                ? 9
                : 8;

    const clampedLum = lum < 1.1 ? lum : 1.1;
    let glyph = Math.floor(20 * clampedLum + dustRand[k] * 5);
    if (glyph > maxGlyphIdx) glyph = maxGlyphIdx;

    const X = cellX[k];
    const Y = cellY[k];
    ctx.globalAlpha = Math.min(1, 0.2 + lum * 1.25);
    ctx.drawImage(
      atlas,
      ATLAS_CELL_W * glyph,
      ATLAS_CELL_H * tint,
      ATLAS_CELL_W,
      ATLAS_CELL_H,
      X - halfStep,
      Y - halfSy,
      step,
      sy
    );
    drawn++;

    if (bloomCtx && lum > 0.3) {
      bloomCtx.fillStyle = ASCII_COLORS[tint];
      bloomCtx.globalAlpha = Math.min(0.74, 0.35 * lum);
      bloomCtx.fillRect(X * bloomScale, Y * bloomScale, bStep, bSy);
    }
  }

  if (bloomCanvas && glowIntensity > 0.15) {
    ctx.globalAlpha = Math.min(0.72, 0.52 * glowGain);
    if (bloomBlurPx > 0) {
      ctx.filter = `blur(${bloomBlurPx}px)`;
      ctx.drawImage(bloomCanvas, -3, -3, w, h);
      ctx.filter = "none";
    } else {
      ctx.drawImage(bloomCanvas, -2, -2, w + 4, h + 4);
    }
  }

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  return drawn;
}
