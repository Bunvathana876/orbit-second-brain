import type {
  GalaxyPreset,
  GraphEdge,
  SpatialNote,
  MapMode,
  TopFolder,
  UnresolvedNode,
} from "@/types/orbit";
import { TOP_FOLDERS } from "../markdown/parser.ts";

export type Vec3Tuple = [number, number, number];

export interface ClusterAnchor {
  folder: TopFolder;
  position: Vec3Tuple;
  count: number;
}

export interface SpatialLayoutResult {
  notePositions: Record<string, Vec3Tuple>;
  unresolvedPositions: Record<string, Vec3Tuple>;
  clusterAnchors: ClusterAnchor[];
}

/** Deterministic string hash in [0, 1) so star layouts never jump on re-render */
export function hashUnit(seed: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

const BLACK_HOLE_FOLDER_ORBITS: Record<
  TopFolder,
  { x: number; y: number; z: number }
> = {
  Projects: { x: -10.4, y: -2.4, z: 2.2 },
  Development: { x: 10.6, y: -2.2, z: -1.8 },
  "AI Lab": { x: -7.6, y: 5.4, z: -2.4 },
  University: { x: 7.8, y: 5.3, z: 2.0 },
  Resources: { x: 0.4, y: 7.2, z: -3.2 },
  Journal: { x: -0.6, y: -6.8, z: -2.6 },
};

const GALAXY_SECTOR_VECTORS: Record<TopFolder, Vec3Tuple> = {
  Projects: [8.4, 2.8, 3.6],
  Development: [-7.8, 3.4, 4.2],
  "AI Lab": [-6.2, -3.6, 6.8],
  University: [6.8, -4.2, -5.4],
  Resources: [1.5, 6.5, -7.2],
  Journal: [-2.4, -6.2, -6.4],
};

function folderNames(notes: SpatialNote[]) {
  const names = new Set(notes.map(n => n.folder));
  return [...TOP_FOLDERS.filter(f => names.delete(f)), ...Array.from(names).sort()];
}

function customAnchor(folder: string) {
  const angle = hashUnit(folder, 63) * Math.PI * 2;
  return { x: 11 * Math.cos(angle), y: 7 * Math.sin(angle), z: hashUnit(folder, 43) * 12 - 6 };
}

function computeBlackHoleLayout(
  notes: SpatialNote[],
  unresolvedNodes: UnresolvedNode[]
): SpatialLayoutResult {
  const folders = folderNames(notes);
  const notePositions: Record<string, Vec3Tuple> = {};
  const unresolvedPositions: Record<string, Vec3Tuple> = {};
  const byFolder = new Map<TopFolder, SpatialNote[]>();

  for (const folder of folders) byFolder.set(folder, []);
  for (const n of notes) {
    byFolder.get(n.folder)?.push(n);
  }

  const clusterAnchors: ClusterAnchor[] = [];

  for (const folder of folders) {
    const group = byFolder.get(folder) ?? [];
    const cfg = Object.hasOwn(BLACK_HOLE_FOLDER_ORBITS, folder)
      ? BLACK_HOLE_FOLDER_ORBITS[folder] : customAnchor(folder);
    const cx = cfg.x;
    const cy = cfg.y;
    const cz = cfg.z;

    const count = group.length;
    const spread = Math.min(3.8, 1.45 + Math.sqrt(count) * 0.38);

    group.forEach((note, idx) => {
      // Golden-angle constellation distribution around folder anchor
      const phi = idx * 2.3999632 + hashUnit(note.id, 1) * 0.45;
      const rNorm = count <= 1 ? 0 : Math.sqrt((idx + 0.5) / count);
      const r = (note.isOrphan ? spread * 1.25 : rNorm * spread) + 0.28;
      const zOffset = (hashUnit(note.id, 2) - 0.5) * spread * 0.85;

      const nx = cx + Math.cos(phi) * r * 1.12;
      const ny = cy + Math.sin(phi) * r * 0.72;
      const nz = cz + zOffset;
      notePositions[note.id] = [nx, ny, nz];
    });

    clusterAnchors.push({
      folder,
      position: [cx, cy + spread * 0.72 + 1.05, cz],
      count,
    });
  }

  unresolvedNodes.forEach((ghost, i) => {
    const refId = ghost.referencedByIds[0];
    const anchor = refId ? notePositions[refId] : undefined;
    if (anchor) {
      const a = hashUnit(ghost.id, 7) * Math.PI * 2;
      unresolvedPositions[ghost.id] = [
        anchor[0] + Math.cos(a) * 2.1,
        anchor[1] - 1.1,
        anchor[2] + Math.sin(a) * 2.1,
      ];
    } else {
      const a = (i / Math.max(1, unresolvedNodes.length)) * Math.PI * 2;
      unresolvedPositions[ghost.id] = [Math.cos(a) * 20, -3.5, Math.sin(a) * 20];
    }
  });

  return { notePositions, unresolvedPositions, clusterAnchors };
}

function computeGalaxyLayout(
  notes: SpatialNote[],
  unresolvedNodes: UnresolvedNode[],
  preset: GalaxyPreset
): SpatialLayoutResult {
  const folders = folderNames(notes);
  const notePositions: Record<string, Vec3Tuple> = {};
  const unresolvedPositions: Record<string, Vec3Tuple> = {};
  const byFolder = new Map<TopFolder, SpatialNote[]>();

  for (const folder of folders) byFolder.set(folder, []);
  for (const n of notes) byFolder.get(n.folder)?.push(n);

  const clusterAnchors: ClusterAnchor[] = [];

  if (preset === "spiral") {
    // Logarithmic 3-arm spiral galaxy where folders coil along golden arms
    folders.forEach((folder, fIdx) => {
      const group = byFolder.get(folder) ?? [];
      const armAngle = (fIdx / folders.length) * Math.PI * 2;
      const baseR = 6.5 + (fIdx % 2) * 3.8;
      const spiralTheta = armAngle + baseR * 0.16;
      const cx = Math.cos(spiralTheta) * baseR * 1.35;
      const cz = Math.sin(spiralTheta) * baseR * 1.35;
      const cy = (hashUnit(folder, 11) - 0.5) * 3.2;

      const spread = Math.min(4.8, 1.9 + Math.sqrt(group.length) * 0.42);
      group.forEach((note, idx) => {
        const t = group.length <= 1 ? 0.5 : idx / group.length;
        const localR = baseR * 0.7 + t * 8.5;
        const theta = armAngle + localR * 0.22 + (hashUnit(note.id, 3) - 0.5) * 0.42;
        const nx = Math.cos(theta) * localR * 1.15;
        const nz = Math.sin(theta) * localR * 1.15;
        const ny = cy * 0.5 + (hashUnit(note.id, 4) - 0.5) * spread * 0.55;
        notePositions[note.id] = [nx, ny, nz];
      });

      clusterAnchors.push({
        folder,
        position: [cx, cy + 2.4, cz],
        count: group.length,
      });
    });
  } else if (preset === "orbits") {
    // Hubs near core, less-connected notes on outer concentric orbital shells
    const sorted = [...notes].sort((a, b) => b.degree - a.degree);
    sorted.forEach((note, idx) => {
      const rank = sorted.length <= 1 ? 0 : idx / (sorted.length - 1);
      const shellR = 3.2 + rank * 14.5;
      const folderIdx = folders.indexOf(note.folder);
      const sectorBase = (folderIdx / folders.length) * Math.PI * 2;
      const theta = sectorBase + (hashUnit(note.id, 5) - 0.5) * 0.95;
      const elev = (hashUnit(note.id, 6) - 0.5) * (3.5 + rank * 4.5);
      notePositions[note.id] = [
        Math.cos(theta) * shellR,
        elev,
        Math.sin(theta) * shellR,
      ];
    });

    folders.forEach((folder, fIdx) => {
      const group = byFolder.get(folder) ?? [];
      const angle = (fIdx / folders.length) * Math.PI * 2;
      clusterAnchors.push({
        folder,
        position: [Math.cos(angle) * 12.5, 3.8, Math.sin(angle) * 12.5],
        count: group.length,
      });
    });
  } else {
    // Default spherical Galaxy ("galaxy", "deep-field", "minimal") inspired by 00:23-00:27
    const scale = preset === "deep-field" ? 1.42 : 1.0;

    for (const folder of folders) {
      const group = byFolder.get(folder) ?? [];
      const { x, y, z } = customAnchor(folder);
      const base = Object.hasOwn(GALAXY_SECTOR_VECTORS, folder)
        ? GALAXY_SECTOR_VECTORS[folder] : [x, y, z];
      const cx = base[0] * scale;
      const cy = base[1] * scale;
      const cz = base[2] * scale;

      const spread = Math.min(5.6, 2.0 + Math.sqrt(group.length) * 0.45) * scale;

      group.forEach((note, idx) => {
        // Fibonacci sphere cluster around sector centroid
        const u = hashUnit(note.id, 8);
        const v = hashUnit(note.id, 9);
        const theta = u * Math.PI * 2 + idx * 1.618;
        const phi = Math.acos(2 * v - 1);
        const r =
          (0.3 + 0.7 * Math.cbrt((idx + 0.5) / Math.max(1, group.length))) *
          spread *
          (note.isOrphan ? 1.25 : 1);

        notePositions[note.id] = [
          cx + r * Math.sin(phi) * Math.cos(theta),
          cy + r * Math.cos(phi) * 0.85,
          cz + r * Math.sin(phi) * Math.sin(theta),
        ];
      });

      clusterAnchors.push({
        folder,
        position: [cx, cy + spread * 0.75 + 1.1, cz],
        count: group.length,
      });
    }
  }

  unresolvedNodes.forEach((ghost) => {
    const refId = ghost.referencedByIds[0];
    const anchor = refId ? notePositions[refId] : undefined;
    const a = hashUnit(ghost.id, 12) * Math.PI * 2;
    if (anchor) {
      unresolvedPositions[ghost.id] = [
        anchor[0] + Math.cos(a) * 2.2,
        anchor[1] + 1.2,
        anchor[2] + Math.sin(a) * 2.2,
      ];
    } else {
      unresolvedPositions[ghost.id] = [Math.cos(a) * 16, 0, Math.sin(a) * 16];
    }
  });

  return { notePositions, unresolvedPositions, clusterAnchors };
}

function computeKnowledgeGraphLayout(
  notes: SpatialNote[],
  edges: GraphEdge[],
  unresolvedNodes: UnresolvedNode[]
): SpatialLayoutResult {
  const n = notes.length;
  const folders = folderNames(notes);
  const notePositions: Record<string, Vec3Tuple> = {};
  const unresolvedPositions: Record<string, Vec3Tuple> = {};

  if (n === 0) {
    return { notePositions, unresolvedPositions, clusterAnchors: [] };
  }

  // Initialize deterministically around folder sectors so cross-folder hubs bridge cleanly
  const pos: Float64Array = new Float64Array(n * 3);
  const vel: Float64Array = new Float64Array(n * 3);
  const idToIndex = new Map<string, number>();

  notes.forEach((note, i) => {
    idToIndex.set(note.id, i);
    const fIdx = folders.indexOf(note.folder);
    const angle = (fIdx / folders.length) * Math.PI * 2;
    const r = note.isOrphan ? 17.5 : 8.5 + hashUnit(note.id, 21) * 5.0;
    pos[i * 3] = Math.cos(angle) * r + (hashUnit(note.id, 22) - 0.5) * 3.5;
    pos[i * 3 + 1] = (hashUnit(note.id, 23) - 0.5) * 7.5;
    pos[i * 3 + 2] = Math.sin(angle) * r + (hashUnit(note.id, 24) - 0.5) * 3.5;
  });

  const edgePairs: [number, number][] = [];
  for (const e of edges) {
    const u = idToIndex.get(e.sourceId);
    const v = idToIndex.get(e.targetId);
    if (u !== undefined && v !== undefined && u !== v) {
      edgePairs.push([u, v]);
    }
  }

  // Bound repulsion samples per star for large vaults.
  const iterations = n > 300 ? 22 : n > 80 ? 48 : 85;
  const idealDist = n > 300 ? 3.0 : 4.6;
  const repulsionK = n > 300 ? 7.5 : 16.5;

  for (let iter = 0; iter < iterations; iter++) {
    const cooling = 1 - iter / (iterations + 8);
    vel.fill(0);

    // Repulsion (sampled stride when N > 350 to stay instant)
    const stride = n > 400 ? Math.max(4, Math.ceil(n / 220)) : 1;
    for (let i = 0; i < n; i++) {
      const ix = pos[i * 3];
      const iy = pos[i * 3 + 1];
      const iz = pos[i * 3 + 2];

      for (let j = i + 1; j < n; j += stride) {
        const dx = ix - pos[j * 3];
        const dy = iy - pos[j * 3 + 1];
        const dz = iz - pos[j * 3 + 2];
        const distSq = dx * dx + dy * dy + dz * dz + 0.35;
        if (distSq > 260) continue;
        const force = (repulsionK * stride) / distSq;
        const invDist = 1 / Math.sqrt(distSq);
        const fx = dx * invDist * force;
        const fy = dy * invDist * force;
        const fz = dz * invDist * force;

        vel[i * 3] += fx;
        vel[i * 3 + 1] += fy;
        vel[i * 3 + 2] += fz;
        vel[j * 3] -= fx;
        vel[j * 3 + 1] -= fy;
        vel[j * 3 + 2] -= fz;
      }
    }

    // Spring attraction along real WikiLinks
    for (const [u, v] of edgePairs) {
      const dx = pos[v * 3] - pos[u * 3];
      const dy = pos[v * 3 + 1] - pos[u * 3 + 1];
      const dz = pos[v * 3 + 2] - pos[u * 3 + 2];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.01;
      const displacement = (dist - idealDist) * 0.16;
      const fx = (dx / dist) * displacement;
      const fy = (dy / dist) * displacement;
      const fz = (dz / dist) * displacement;

      vel[u * 3] += fx;
      vel[u * 3 + 1] += fy;
      vel[u * 3 + 2] += fz;
      vel[v * 3] -= fx;
      vel[v * 3 + 1] -= fy;
      vel[v * 3 + 2] -= fz;
    }

    // Mild centering gravity (orphans kept gently on outer quiet ring)
    for (let i = 0; i < n; i++) {
      const isOrphan = notes[i].isOrphan;
      const gx = pos[i * 3];
      const gy = pos[i * 3 + 1];
      const gz = pos[i * 3 + 2];
      if (isOrphan) {
        const r = Math.sqrt(gx * gx + gz * gz) || 1;
        const targetR = n > 300 ? 22 : 16.5;
        const pull = (targetR - r) * 0.05;
        vel[i * 3] += (gx / r) * pull;
        vel[i * 3 + 1] -= gy * 0.06;
        vel[i * 3 + 2] += (gz / r) * pull;
      } else {
        vel[i * 3] -= gx * 0.032;
        vel[i * 3 + 1] -= gy * 0.045;
        vel[i * 3 + 2] -= gz * 0.032;
      }

      const maxStep = 1.6 * cooling;
      const vx = Math.max(-maxStep, Math.min(maxStep, vel[i * 3] * cooling));
      const vy = Math.max(-maxStep, Math.min(maxStep, vel[i * 3 + 1] * cooling));
      const vz = Math.max(-maxStep, Math.min(maxStep, vel[i * 3 + 2] * cooling));

      pos[i * 3] += vx;
      pos[i * 3 + 1] += vy;
      pos[i * 3 + 2] += vz;
    }
  }

  const sums: Record<string, [number, number, number, number]> = Object.create(null);
  for (const folder of folders) sums[folder] = [0, 0, 0, 0];

  notes.forEach((note, i) => {
    const p: Vec3Tuple = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    notePositions[note.id] = p;
    const s = sums[note.folder];
    s[0] += p[0];
    s[1] += p[1];
    s[2] += p[2];
    s[3] += 1;
  });

  const clusterAnchors: ClusterAnchor[] = folders.map((folder) => {
    const [sx, sy, sz, count] = sums[folder];
    if (count === 0) {
      return { folder, position: [0, 0, 0], count: 0 };
    }
    return {
      folder,
      position: [sx / count, sy / count + 2.6, sz / count],
      count,
    };
  });

  unresolvedNodes.forEach((ghost) => {
    const refs = ghost.referencedByIds
      .map((id) => notePositions[id])
      .filter(Boolean);
    if (refs.length > 0) {
      const avg: Vec3Tuple = [0, 0, 0];
      for (const r of refs) {
        avg[0] += r[0];
        avg[1] += r[1];
        avg[2] += r[2];
      }
      avg[0] /= refs.length;
      avg[1] /= refs.length;
      avg[2] /= refs.length;
      const a = hashUnit(ghost.id, 31) * Math.PI * 2;
      unresolvedPositions[ghost.id] = [
        avg[0] + Math.cos(a) * 2.8,
        avg[1] + 1.4,
        avg[2] + Math.sin(a) * 2.8,
      ];
    } else {
      unresolvedPositions[ghost.id] = [0, -8, 0];
    }
  });

  return { notePositions, unresolvedPositions, clusterAnchors };
}

export function computeSpatialLayout(
  mode: MapMode,
  preset: GalaxyPreset,
  notes: SpatialNote[],
  edges: GraphEdge[],
  unresolvedNodes: UnresolvedNode[]
): SpatialLayoutResult {
  if (mode === "black-hole") {
    return computeBlackHoleLayout(notes, unresolvedNodes);
  }
  if (mode === "galaxy") {
    return computeGalaxyLayout(notes, unresolvedNodes, preset);
  }
  return computeKnowledgeGraphLayout(notes, edges, unresolvedNodes);
}
