import {
  ASCII_GLYPHS,
  ATLAS_CELL_H,
  ATLAS_CELL_W,
  drawRadialHaze,
  FOLDER_COLOR_TO_ATLAS_ROW,
} from "@/lib/ascii/atlas";
import { folderColor } from "@/lib/markdown/parser";
import type { SpatialLayoutResult } from "@/lib/spatial/layouts";
import type {
  GraphEdge,
  IndexedNote,
  TopFolder,
  UnresolvedNode,
} from "@/types/orbit";

export interface AsciiGraphCamera {
  yaw: number;
  pitch: number;
  zoom: number;
  panX: number;
  panY: number;
}

export interface ProjectedAsciiPoint {
  x: number;
  y: number;
  depth: number;
  scale: number;
  visible: boolean;
}

/**
 * Projects a 3D Orbit spatial coordinate onto 2D viewport coordinates using a calm,
 * perspective-correct camera orbit so dragging, zooming, Focus, and Back feel tangible.
 */
export function projectAsciiPoint(
  px: number,
  py: number,
  pz: number,
  cam: AsciiGraphCamera,
  cx: number,
  cy: number,
  viewportMin: number
): ProjectedAsciiPoint {
  const cosY = Math.cos(cam.yaw);
  const sinY = Math.sin(cam.yaw);
  const cosP = Math.cos(cam.pitch);
  const sinP = Math.sin(cam.pitch);

  // Rotate around Y (yaw) then X (pitch)
  const rx = px * cosY - pz * sinY;
  const rz0 = px * sinY + pz * cosY;
  const ry = py * cosP - rz0 * sinP;
  const rz = py * sinP + rz0 * cosP;

  const camDist = 26 / Math.max(0.45, Math.min(2.8, cam.zoom));
  const zDepth = camDist - rz;
  if (zDepth <= 1.2) {
    return { x: -9999, y: -9999, depth: zDepth, scale: 0, visible: false };
  }

  const focal = viewportMin * 1.08;
  const scale = focal / zDepth;
  const x = cx + cam.panX + rx * scale;
  const y = cy + cam.panY - ry * scale;
  return { x, y, depth: zDepth, scale, visible: true };
}

export interface DrawAsciiGraphParams {
  ctx: CanvasRenderingContext2D;
  atlas: HTMLCanvasElement;
  w: number;
  h: number;
  cx: number;
  cy: number;
  cam: AsciiGraphCamera;
  notes: IndexedNote[];
  edges: GraphEdge[];
  unresolvedNodes: UnresolvedNode[];
  layout: SpatialLayoutResult;
  favorites: Set<string>;
  selectedNoteId: string | null;
  selectedFolder: TopFolder | null;
  hoveredNoteId: string | null;
  focusedAnchorId: string | null;
  focusedFolder: TopFolder | null;
  directNeighborIds: Set<string>;
  focusedNeighborIds: Set<string>;
  showOrbitalGuides: boolean;
  showUnresolved: boolean;
  glowIntensity: number;
  projectedOut: Map<string, ProjectedAsciiPoint>;
  unresolvedProjectedOut: Map<string, ProjectedAsciiPoint>;
}

const GLYPH_AT = ASCII_GLYPHS.indexOf("@");
const GLYPH_O_BIG = ASCII_GLYPHS.indexOf("O");
const GLYPH_O_SMALL = ASCII_GLYPHS.indexOf("o");
const GLYPH_PLUS = ASCII_GLYPHS.indexOf("+");
const GLYPH_COLON = ASCII_GLYPHS.indexOf(":");
const GLYPH_DOT = ASCII_GLYPHS.indexOf(".");

/**
 * Renders Orbit's real Markdown Knowledge Graph in a refined ASCII celestial aesthetic.
 * Preserves all real WikiLinks, folder colors, direct/2nd-degree hierarchy, orbital guides,
 * and unresolved targets without introducing any fake relationships.
 */
export function drawAsciiGraph({
  ctx,
  atlas,
  w,
  h,
  cx,
  cy,
  cam,
  notes,
  edges,
  unresolvedNodes,
  layout,
  favorites,
  selectedNoteId,
  selectedFolder,
  hoveredNoteId,
  focusedAnchorId,
  focusedFolder,
  directNeighborIds,
  focusedNeighborIds,
  showOrbitalGuides,
  showUnresolved,
  glowIntensity,
  projectedOut,
  unresolvedProjectedOut,
}: DrawAsciiGraphParams): number {
  projectedOut.clear();
  unresolvedProjectedOut.clear();

  const viewportMin = Math.min(w, h);
  const noteById = new Map<string, IndexedNote>();

  // 1. Project all real vault notes
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    noteById.set(note.id, note);
    const pos = layout.notePositions[note.id] ?? [0, 0, 0];
    projectedOut.set(
      note.id,
      projectAsciiPoint(pos[0], pos[1], pos[2], cam, cx, cy, viewportMin)
    );
  }

  const activeFolder = selectedFolder ?? focusedFolder;
  const hasNoteFocus = Boolean(selectedNoteId || focusedAnchorId);
  const activeInspectId = hoveredNoteId ?? selectedNoteId ?? focusedAnchorId;

  // 2. Subtle ASCII-styled orbital guide ellipses (matching Orbit's spatial layout rings)
  if (showOrbitalGuides && layout.orbitalRings.length > 0) {
    ctx.save();
    ctx.lineWidth = 1;
    const segments = 72;
    for (const ring of layout.orbitalRings) {
      const isHi = Boolean(
        ring.folder && activeFolder && ring.folder === activeFolder
      );
      ctx.strokeStyle =
        ring.tier === "inner-direct"
          ? "rgba(116, 239, 255, 0.24)"
          : isHi
            ? "rgba(255, 190, 129, 0.34)"
            : "rgba(130, 165, 215, 0.14)";
      ctx.setLineDash(ring.dashed ? [3, 6] : [2, 5]);
      ctx.beginPath();
      let started = false;
      for (let s = 0; s <= segments; s++) {
        const a = (s / segments) * Math.PI * 2;
        const c = Math.cos(a) * ring.radiusX;
        const sn = Math.sin(a) * ring.radiusZ;
        const wx = ring.center[0] + ring.basisU[0] * c + ring.basisV[0] * sn;
        const wy = ring.center[1] + ring.basisU[1] * c + ring.basisV[1] * sn;
        const wz = ring.center[2] + ring.basisU[2] * c + ring.basisV[2] * sn;
        const pt = projectAsciiPoint(wx, wy, wz, cam, cx, cy, viewportMin);
        if (!pt.visible) {
          started = false;
          continue;
        }
        if (!started) {
          ctx.moveTo(pt.x, pt.y);
          started = true;
        } else {
          ctx.lineTo(pt.x, pt.y);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. Real Markdown WikiLink edges ONLY (zero fake relationships)
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    if (edge.kind !== "wikilink") continue;
    if (
      focusedAnchorId &&
      (!focusedNeighborIds.has(edge.sourceId) ||
        !focusedNeighborIds.has(edge.targetId))
    ) {
      continue;
    }
    const pA = projectedOut.get(edge.sourceId);
    const pB = projectedOut.get(edge.targetId);
    if (!pA?.visible || !pB?.visible) continue;
    if (
      (pA.x < -80 && pB.x < -80) ||
      (pA.x > w + 80 && pB.x > w + 80) ||
      (pA.y < -80 && pB.y < -80) ||
      (pA.y > h + 80 && pB.y > h + 80)
    ) {
      continue;
    }

    const touchesInspect =
      activeInspectId !== null &&
      (edge.sourceId === activeInspectId || edge.targetId === activeInspectId);
    const bothInFocus =
      hasNoteFocus &&
      focusedNeighborIds.has(edge.sourceId) &&
      focusedNeighborIds.has(edge.targetId);

    if (touchesInspect) {
      ctx.strokeStyle = "rgba(255, 198, 130, 0.62)";
      ctx.lineWidth = 1.25;
      ctx.setLineDash([]);
    } else if (bothInFocus) {
      ctx.strokeStyle = "rgba(116, 239, 255, 0.28)";
      ctx.lineWidth = 0.9;
      ctx.setLineDash([2, 3]);
    } else if (hasNoteFocus) {
      ctx.strokeStyle = "rgba(120, 148, 190, 0.06)";
      ctx.lineWidth = 0.7;
      ctx.setLineDash([]);
    } else {
      const srcNote = noteById.get(edge.sourceId);
      const col = srcNote ? folderColor(srcNote.folder) : "#94ACFF";
      ctx.strokeStyle = col + "38";
      ctx.lineWidth = 0.85;
      ctx.setLineDash([]);
    }

    ctx.beginPath();
    ctx.moveTo(pA.x, pA.y);
    ctx.lineTo(pB.x, pB.y);
    ctx.stroke();

    // Subtle ASCII mid-edge chevron marker on highlighted connections
    if (touchesInspect) {
      const dx = pB.x - pA.x;
      const dy = pB.y - pA.y;
      const len = Math.hypot(dx, dy);
      if (len > 42) {
        const mx = pA.x + dx * 0.62;
        const my = pA.y + dy * 0.62;
        const ux = dx / len;
        const uy = dy / len;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx - ux * 5.5 - uy * 3, my - uy * 5.5 + ux * 3);
        ctx.moveTo(mx, my);
        ctx.lineTo(mx - ux * 5.5 + uy * 3, my - uy * 5.5 - ux * 3);
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  // 4. Unresolved ghost nodes (when enabled & <= 100 notes)
  if (showUnresolved && notes.length <= 100) {
    ctx.save();
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const ghost of unresolvedNodes) {
      const refId = ghost.referencedByIds.find((id) => projectedOut.has(id));
      if (!refId) continue;
      const gPos = layout.unresolvedPositions[ghost.id] ?? [0, -5, 0];
      const pt = projectAsciiPoint(gPos[0], gPos[1], gPos[2], cam, cx, cy, viewportMin);
      unresolvedProjectedOut.set(ghost.id, pt);
      if (!pt.visible || pt.x < -40 || pt.x > w + 40 || pt.y < -40 || pt.y > h + 40) continue;

      const refPt = projectedOut.get(refId);
      if (refPt?.visible) {
        ctx.strokeStyle = "rgba(252, 146, 181, 0.24)";
        ctx.lineWidth = 0.8;
        ctx.setLineDash([2, 5]);
        ctx.beginPath();
        ctx.moveTo(refPt.x, refPt.y);
        ctx.lineTo(pt.x, pt.y);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(252, 146, 181, 0.72)";
      ctx.fillText("?", pt.x, pt.y);
    }
    ctx.restore();
  }

  // 5. Real note ASCII stellar glyphs
  ctx.globalCompositeOperation = "lighter";
  const glowGain = Math.max(0.45, Math.min(1.4, glowIntensity / 0.9));
  let drawn = 0;

  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    const pt = projectedOut.get(note.id);
    if (!pt?.visible || pt.x < -30 || pt.x > w + 30 || pt.y < -30 || pt.y > h + 30) {
      continue;
    }

    const isSelected = note.id === selectedNoteId;
    const isFocused = note.id === focusedAnchorId;
    const isHovered = note.id === hoveredNoteId;
    const isDirect = hasNoteFocus && directNeighborIds.has(note.id);
    const isSecond =
      hasNoteFocus &&
      !isSelected &&
      !isFocused &&
      !isDirect &&
      focusedNeighborIds.has(note.id);
    const inActiveFolder = Boolean(activeFolder && note.folder === activeFolder);
    const isFav = favorites.has(note.id);

    const folderHex = folderColor(note.folder);
    const baseRow = FOLDER_COLOR_TO_ATLAS_ROW[folderHex] ?? 13;

    let glyphIdx = note.degree >= 6 ? GLYPH_O_BIG : note.degree >= 3 ? GLYPH_O_SMALL : note.degree >= 1 ? GLYPH_PLUS : GLYPH_COLON;
    let atlasRow = baseRow;
    let alpha = 0.78;
    let charSize = Math.max(9, Math.min(15, 9.5 + note.degree * 0.45 + (isFav ? 1.5 : 0)));

    if (isSelected || isFocused) {
      glyphIdx = GLYPH_AT;
      atlasRow = 4; // incandescent warm ivory
      alpha = 1.0;
      charSize = 18;
    } else if (isHovered) {
      glyphIdx = GLYPH_O_BIG;
      atlasRow = 11; // bright cyan-white
      alpha = 0.98;
      charSize = 15.5;
    } else if (isDirect) {
      glyphIdx = note.degree >= 3 ? GLYPH_O_BIG : GLYPH_O_SMALL;
      alpha = 0.94;
      charSize = Math.max(12, charSize + 2);
    } else if (isSecond) {
      glyphIdx = GLYPH_PLUS;
      alpha = 0.52;
      charSize = 10.5;
    } else if (hasNoteFocus) {
      glyphIdx = GLYPH_DOT;
      alpha = 0.22;
      charSize = 9;
    } else if (activeFolder && !inActiveFolder) {
      glyphIdx = GLYPH_DOT;
      alpha = 0.24;
      charSize = 9.5;
    }

    // Soft stellar halo for selected, hovered, focused, or high-degree hubs
    if (isSelected || isFocused || isHovered || (isDirect && glowIntensity > 0.35)) {
      const haloR = isSelected || isFocused ? 26 * glowGain : isHovered ? 18 * glowGain : 13 * glowGain;
      const haloTint = isSelected || isFocused ? "#ffbe8152" : isHovered ? "#91e7ff44" : folderHex + "34";
      ctx.globalAlpha = 0.85;
      drawRadialHaze(ctx, pt.x, pt.y, haloR, haloR, haloTint);
    }

    // Crisp ASCII reticle ring around active hub
    if (isSelected || isFocused || isHovered) {
      ctx.save();
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = isSelected || isFocused ? "rgba(255, 190, 129, 0.72)" : "rgba(145, 231, 255, 0.65)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isSelected || isFocused ? 14 : 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const cw = charSize * 0.72;
    const ch = charSize * 1.12;
    ctx.globalAlpha = alpha;
    ctx.drawImage(
      atlas,
      ATLAS_CELL_W * glyphIdx,
      ATLAS_CELL_H * atlasRow,
      ATLAS_CELL_W,
      ATLAS_CELL_H,
      pt.x - cw * 0.5,
      pt.y - ch * 0.5,
      cw,
      ch
    );
    drawn++;
  }

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  return drawn;
}
