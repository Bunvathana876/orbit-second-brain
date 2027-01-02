import {
  ASCII_COLORS,
  ASCII_GLYPHS,
  ATLAS_CELL_H,
  ATLAS_CELL_W,
  bell,
  createSeededRng,
} from "@/lib/ascii/atlas";

/**
 * Precomputed Event Horizon ASCII Black Hole cell field.
 * Stores ONLY active non-empty cells in flat Float32Arrays so animated frames
 * execute zero sqrt/atan2/rand calls and zero heap allocations.
 */
export interface BlackHoleField {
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
  u: Float32Array;
  d: Float32Array;
  angle: Float32Array;
  ring: Float32Array;
  line: Float32Array;
  side: Float32Array;
  diskEnv: Float32Array;
  diskNearBell: Float32Array;
  diskStatic: Float32Array;
  rimVal: Float32Array;
  dustTerm: Float32Array;
  qScale: Float32Array;
  dustRand: Float32Array;
}

/**
 * Builds the Event Horizon cell field using the exact approved Orbit ASCII V2 mathematics
 * (tilted accretion disk, asymmetric upper/lower gravitational lensing arches, relativistic
 * Doppler beaming, razor-thin inner photon ring, and subtle outer dust).
 */
export function buildBlackHoleField(
  w: number,
  h: number,
  cx: number,
  cy: number,
  r: number,
  step: number,
  tiltOffset = 0,
  dustDensity = 0.85
): BlackHoleField {
  const sy = step * 1.38;
  const rand = createSeededRng(8033);
  const cosT = Math.cos(0.125 + tiltOffset);
  const sinT = Math.sin(0.125 + tiltOffset);

  const jMin = -Math.ceil(cy / sy);
  const jMax = Math.floor((h - cy) / sy);
  const iMin = -Math.ceil(cx / step);
  const iMax = Math.floor((w - cx) / step);
  const maxCells = Math.max(1, (jMax - jMin + 1) * (iMax - iMin + 1));

  // Temporary tight buffers sized to worst-case visible cells, trimmed via subarray/slice once
  const cellX = new Float32Array(maxCells);
  const cellY = new Float32Array(maxCells);
  const uArr = new Float32Array(maxCells);
  const dArr = new Float32Array(maxCells);
  const angleArr = new Float32Array(maxCells);
  const ringArr = new Float32Array(maxCells);
  const lineArr = new Float32Array(maxCells);
  const sideArr = new Float32Array(maxCells);
  const diskEnvArr = new Float32Array(maxCells);
  const diskNearBellArr = new Float32Array(maxCells);
  const diskStaticArr = new Float32Array(maxCells);
  const rimValArr = new Float32Array(maxCells);
  const dustTermArr = new Float32Array(maxCells);
  const qScaleArr = new Float32Array(maxCells);
  const dustRandArr = new Float32Array(maxCells);

  const dustWeight = Math.max(0.15, Math.min(1.2, dustDensity)) / 0.85;
  let count = 0;

  for (let j = jMin; j <= jMax; j++) {
    const y = (j * sy) / r;
    const Y = cy + j * sy;
    for (let i = iMin; i <= iMax; i++) {
      const x = (i * step) / r;
      const q = rand();
      const dust = rand();

      // V2 tilted frame: u = 0.992*x - 0.125*y, v = 0.125*x + 0.992*y
      const u = cosT * x - sinT * y;
      const v = sinT * x + cosT * y;
      const d = Math.hypot(u, v);

      // Quick conservative spatial cull for outer dark void cells
      const absU = Math.abs(u);
      if (d > 3.6 && Math.abs(v) > 1.35) continue;

      const angle = Math.atan2(v, u);
      const ring = Math.sqrt(u * u + (v * v) / (v < 0 ? 1.22 : 0.94));
      const line = v - 0.075 - 0.12 * bell(u / 1.32);
      const side = 1 - (0.53 * u) / (0.62 + absU);
      const thick = 0.055 + 0.059 * absU;
      const rim = d > 0.93 ? 1.03 * bell((d - 0.945) / 0.022) : 0;
      const near = Math.abs(line) / thick;
      const diskEnv = bell(u / 2.6);
      const diskNearBell = 1.85 * bell(near);
      const diskStatic = 0.44 * bell(near / 2.3) + 0.25 * bell((near - 2) / 0.33);
      const dustTerm =
        0.13 * bell((d - 2.1) / 0.51) * dust * (1 + Math.cos(angle * 2 + 0.3)) * dustWeight;
      const qScale = 0.68 + 0.55 * q;

      // Conservative upper bound on peak luminance across all phases -> skip permanently invisible cells
      const maxArc =
        d > 0.93
          ? (1.05 * bell((ring - 1.064) / 0.14) +
              0.41 * bell((ring - 1.24) / 0.28) +
              0.13 * bell((ring - 1.55) / 0.44)) *
            1.04 *
            side
          : 0;
      const maxDisk = diskEnv * (diskNearBell * 1.14 + diskStatic) * side;
      const maxLum = (maxArc + rim + maxDisk + dustTerm) * qScale;
      if (maxLum < 0.078) continue;

      cellX[count] = cx + i * step;
      cellY[count] = Y;
      uArr[count] = u;
      dArr[count] = d;
      angleArr[count] = angle;
      ringArr[count] = ring;
      lineArr[count] = line;
      sideArr[count] = side;
      diskEnvArr[count] = diskEnv;
      diskNearBellArr[count] = diskNearBell;
      diskStaticArr[count] = diskStatic;
      rimValArr[count] = rim;
      dustTermArr[count] = dustTerm;
      qScaleArr[count] = qScale;
      dustRandArr[count] = dust;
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
    u: uArr.slice(0, count),
    d: dArr.slice(0, count),
    angle: angleArr.slice(0, count),
    ring: ringArr.slice(0, count),
    line: lineArr.slice(0, count),
    side: sideArr.slice(0, count),
    diskEnv: diskEnvArr.slice(0, count),
    diskNearBell: diskNearBellArr.slice(0, count),
    diskStatic: diskStaticArr.slice(0, count),
    rimVal: rimValArr.slice(0, count),
    dustTerm: dustTermArr.slice(0, count),
    qScale: qScaleArr.slice(0, count),
    dustRand: dustRandArr.slice(0, count),
  };
}

/**
 * Draws the Event Horizon ASCII Black Hole onto the main Canvas 2D context.
 * Returns the number of glyphs drawn this frame.
 */
export function drawBlackHoleField(
  ctx: CanvasRenderingContext2D,
  bloomCtx: CanvasRenderingContext2D | null,
  bloomCanvas: HTMLCanvasElement | null,
  atlas: HTMLCanvasElement,
  field: BlackHoleField,
  phase: number,
  glowIntensity: number,
  bloomScale: number,
  bloomBlurPx: number
): number {
  const {
    count,
    w,
    h,
    cx,
    cy,
    r,
    step,
    sy,
    cellX,
    cellY,
    u,
    d,
    angle,
    ring,
    line,
    side,
    diskEnv,
    diskNearBell,
    diskStatic,
    rimVal,
    dustTerm,
    qScale,
    dustRand,
  } = field;

  // Pitch-black central event horizon silhouette occluding background stars
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#010207";
  ctx.beginPath();
  ctx.ellipse(cx, cy, r * 0.934, r * 0.934, 0, 0, Math.PI * 2);
  ctx.fill();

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
    const dk = d[k];
    const sideK = side[k];
    let lum = 0;

    if (dk > 0.93) {
      const ang = angle[k];
      const path =
        ring[k] +
        0.014 * Math.sin(2 * ang + phase) +
        0.01 * Math.sin(5 * ang + phase * 0.45);
      const lanes =
        0.75 +
        0.16 * Math.sin(74 * path - 4 * ang - phase) +
        0.13 * Math.sin(142 * path + 3 * ang + phase);
      const arc =
        (1.05 * bell((path - 1.064) / 0.115) +
          0.41 * bell((path - 1.24) / 0.255) +
          0.13 * bell((path - 1.55) / 0.42)) *
        lanes;
      lum = arc * sideK + rimVal[k];
    }

    const lineK = line[k];
    const uk = u[k];
    const flow =
      0.77 +
      0.23 * Math.cos(98 * lineK + phase + 3 * uk) +
      0.14 * Math.sin(180 * lineK - 4 * uk + phase);
    const disk = diskEnv[k] * (diskNearBell[k] * flow + diskStatic[k]);
    lum = (lum + disk * sideK + dustTerm[k]) * qScale[k] * glowGain;

    if (lum < 0.086) continue;

    const tint =
      lum > 1.05 ? 4 : lum > 0.75 ? 3 : lum > 0.47 ? 2 : lum > 0.24 ? 1 : 0;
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
      // Zero-filter fast bilinear additive bloom for Eco / Local AI profiles
      ctx.drawImage(bloomCanvas, -2, -2, w + 4, h + 4);
    }
  }

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  return drawn;
}
