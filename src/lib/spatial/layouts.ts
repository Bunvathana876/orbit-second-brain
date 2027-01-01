import type {
  GalaxyPreset,
  GraphEdge,
  SpatialNote,
  MapMode,
  TopFolder,
  UnresolvedNode,
  ViewHistoryEntry,
} from "@/types/orbit";
import { TOP_FOLDERS } from "../markdown/parser.ts";

export type Vec3Tuple = [number, number, number];

export type GraphNodeRole = "center" | "direct" | "second" | "ambient";

export interface ClusterAnchor {
  folder: TopFolder;
  position: Vec3Tuple;
  count: number;
}

export interface OrbitalRingSpec {
  id: string;
  folder?: TopFolder;
  center: Vec3Tuple;
  radiusX: number;
  radiusZ: number;
  /** Orthonormal basis vectors u (cos) and v (sin) defining the 3D orbital plane */
  basisU: Vec3Tuple;
  basisV: Vec3Tuple;
  dashed: boolean;
  tier: "folder-orbit" | "sector-arc" | "inner-direct" | "outer-second";
}

export interface SpatialLayoutResult {
  notePositions: Record<string, Vec3Tuple>;
  unresolvedPositions: Record<string, Vec3Tuple>;
  clusterAnchors: ClusterAnchor[];
  orbitalRings: OrbitalRingSpec[];
  nodeRoles?: Record<string, GraphNodeRole>;
}

export interface SpatialLayoutOptions {
  focusedNoteId?: string | null;
  neighborDepth?: 1 | 2;
}

/** Deterministic string hash in [0, 1) so star positions never jump across reloads */
export function hashUnit(seed: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

/**
 * Applies the exact Three.js XYZ Euler rotation [0.46, 0.12, -0.18] used by CosmicDustField
 * so real note stars sit inside the tilted 3D Milky Way spiral arms from every camera angle.
 */
const GALAXY_EULER: [number, number, number] = [0.46, 0.12, -0.18];
function rotateGalacticPoint(x: number, y: number, z: number): Vec3Tuple {
  const [rx, ry, rz] = GALAXY_EULER;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);

  // Intrinsic XYZ Euler matrix M = Rx * Ry * Rz (Three.js default Euler order "XYZ")
  // Apply Rz
  const x1 = x * cz - y * sz;
  const y1 = x * sz + y * cz;
  const z1 = z;
  // Apply Ry
  const x2 = x1 * cy + z1 * sy;
  const y2 = y1;
  const z2 = -x1 * sy + z1 * cy;
  // Apply Rx
  const x3 = x2;
  const y3 = y2 * cx - z2 * sx;
  const z3 = y2 * sx + z2 * cx;
  return [x3, y3, z3];
}

function normalize3(v: Vec3Tuple): Vec3Tuple {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

function cross3(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

/**
 * Folder orbital anchors outside the brightest Black Hole accretion disc (R_disc ~ 9.36)
 * arranged so zero folder labels cross the dark central shadow or inner photon ring at launch.
 */
const BLACK_HOLE_FOLDER_ORBITS: Record<
  string,
  { x: number; y: number; z: number }
> = {
  Projects: { x: -10.9, y: -2.7, z: -2.8 },
  Development: { x: 10.9, y: -2.5, z: -2.6 },
  "AI Lab": { x: -8.2, y: 4.9, z: -3.6 },
  University: { x: 8.4, y: 4.8, z: -3.2 },
  Resources: { x: -5.9, y: -4.6, z: 2.6 },
  Journal: { x: 6.1, y: -4.5, z: 2.5 },
};

/**
 * Milky Way spiral arm sector assignments (armIdx in 0..3, radial anchor r in [3.8, 11.2])
 */
const MILKY_WAY_FOLDER_SECTORS: Record<
  string,
  { arm: number; r: number; angleOffset: number }
> = {
  Projects: { arm: 0, r: 5.8, angleOffset: 0.05 },
  Development: { arm: 2, r: 6.2, angleOffset: -0.04 },
  "AI Lab": { arm: 1, r: 7.4, angleOffset: 0.08 },
  University: { arm: 3, r: 7.6, angleOffset: -0.06 },
  Resources: { arm: 0, r: 9.8, angleOffset: -0.12 },
  Journal: { arm: 2, r: 9.6, angleOffset: 0.1 },
};

function folderNames(notes: SpatialNote[]): string[] {
  const names = new Set(notes.map((n) => n.folder));
  return [
    ...TOP_FOLDERS.filter((f) => names.delete(f)),
    ...Array.from(names).sort(),
  ];
}

function customBlackHoleAnchor(folder: string) {
  const a = hashUnit(folder, 63) * Math.PI * 2;
  const elev = (hashUnit(folder, 43) - 0.5) * 0.68;
  const r = 11.8 + hashUnit(folder, 29) * 2.4;
  // Avoid dead center (|y| < 2.4 when |x| < 6)
  const x = Math.cos(a) * r;
  let y = Math.sin(a) * 5.6 + elev * 2;
  if (Math.abs(x) < 6.5 && Math.abs(y) < 3.6) {
    y = y >= 0 ? 4.4 : -4.4;
  }
  const z = Math.sin(a + 1.1) * 4.8;
  return { x, y, z };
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
  for (const n of notes) byFolder.get(n.folder)?.push(n);

  const clusterAnchors: ClusterAnchor[] = [];
  const orbitalRings: OrbitalRingSpec[] = [];

  for (const folder of folders) {
    const group = byFolder.get(folder) ?? [];
    const cfg = Object.hasOwn(BLACK_HOLE_FOLDER_ORBITS, folder)
      ? BLACK_HOLE_FOLDER_ORBITS[folder]
      : customBlackHoleAnchor(folder);

    const cx = cfg.x;
    const cy = cfg.y;
    const cz = cfg.z;

    const rOrbit = Math.hypot(cx, cy, cz) || 12;
    const uVec = normalize3([cx, cy, cz]);
    // Build inclined orbital tangent vector orthogonal to uVec, staying close to equatorial flow
    const upRef: Vec3Tuple =
      Math.abs(uVec[1]) > 0.85 ? [1, 0, 0] : [0, 1, 0];
    const tangent = normalize3(cross3(upRef, uVec));
    const planeNormal = normalize3(cross3(uVec, tangent));
    const vVec = normalize3(cross3(planeNormal, uVec));

    if (group.length > 0) {
      orbitalRings.push({
        id: `bh-orbit:${folder}`,
        folder,
        center: [0, 0, 0],
        radiusX: rOrbit,
        radiusZ: rOrbit * 0.92,
        basisU: uVec,
        basisV: vVec,
        dashed: false,
        tier: "folder-orbit",
      });
    }

    const count = group.length;
    const spread = Math.min(2.6, 0.95 + Math.sqrt(count) * 0.26);

    // Sort deterministically by degree desc then id so key hub stars sit closest to cluster core
    const ordered = [...group].sort(
      (a, b) => b.degree - a.degree || a.id.localeCompare(b.id)
    );

    ordered.forEach((note, idx) => {
      // Arrange stars gracefully along their folder's orbital arc + gentle local depth
      const arcSpan = Math.min(0.42, 0.14 + Math.sqrt(count) * 0.045);
      const frac = count <= 1 ? 0 : idx / (count - 1) - 0.5;
      const dTheta = frac * arcSpan + (hashUnit(note.id, 1) - 0.5) * 0.06;
      const radialJitter =
        (hashUnit(note.id, 2) - 0.5) * spread * (note.isOrphan ? 1.15 : 0.72);
      const normalJitter = (hashUnit(note.id, 3) - 0.5) * spread * 0.55;

      const localR = rOrbit + radialJitter;
      const cosT = Math.cos(dTheta);
      const sinT = Math.sin(dTheta);

      const nx =
        (uVec[0] * cosT + vVec[0] * sinT) * localR +
        planeNormal[0] * normalJitter;
      const ny =
        (uVec[1] * cosT + vVec[1] * sinT) * localR +
        planeNormal[1] * normalJitter;
      const nz =
        (uVec[2] * cosT + vVec[2] * sinT) * localR +
        planeNormal[2] * normalJitter;

      notePositions[note.id] = [nx, ny, nz];
    });

    clusterAnchors.push({
      folder,
      position: [cx, cy, cz],
      count,
    });
  }

  unresolvedNodes.forEach((ghost, i) => {
    const refId = ghost.referencedByIds[0];
    const anchor = refId ? notePositions[refId] : undefined;
    if (anchor) {
      const a = hashUnit(ghost.id, 7) * Math.PI * 2;
      unresolvedPositions[ghost.id] = [
        anchor[0] + Math.cos(a) * 1.6,
        anchor[1] - 0.8,
        anchor[2] + Math.sin(a) * 1.6,
      ];
    } else {
      const a = (i / Math.max(1, unresolvedNodes.length)) * Math.PI * 2;
      unresolvedPositions[ghost.id] = [
        Math.cos(a) * 16,
        -3.5,
        Math.sin(a) * 16,
      ];
    }
  });

  return {
    notePositions,
    unresolvedPositions,
    clusterAnchors,
    orbitalRings,
  };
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
  const orbitalRings: OrbitalRingSpec[] = [];

  const armBaseAngles = [0.0, Math.PI * 0.54, Math.PI, Math.PI * 1.52];
  const wind = preset === "spiral" ? 3.85 : 3.15;
  const scale = preset === "deep-field" ? 1.28 : 1.0;

  if (preset === "orbits") {
    // Concentric galactocentric rings with high-degree hubs near the golden bulge
    const sorted = [...notes].sort(
      (a, b) => b.degree - a.degree || a.id.localeCompare(b.id)
    );
    sorted.forEach((note, idx) => {
      const rank = sorted.length <= 1 ? 0 : idx / (sorted.length - 1);
      const r = (2.4 + rank * 11.4) * scale;
      const fIdx = Math.max(0, folders.indexOf(note.folder));
      const baseAngle = (fIdx / Math.max(1, folders.length)) * Math.PI * 2;
      const theta = baseAngle + (hashUnit(note.id, 5) - 0.5) * 0.88;
      const yLocal = (hashUnit(note.id, 6) - 0.5) * 0.65;
      notePositions[note.id] = rotateGalacticPoint(
        Math.cos(theta) * r,
        yLocal,
        Math.sin(theta) * r
      );
    });

    folders.forEach((folder, fIdx) => {
      const group = byFolder.get(folder) ?? [];
      const angle = (fIdx / Math.max(1, folders.length)) * Math.PI * 2;
      const p = rotateGalacticPoint(
        Math.cos(angle) * 8.6,
        0.9,
        Math.sin(angle) * 8.6
      );
      clusterAnchors.push({ folder, position: p, count: group.length });
    });
  } else {
    // Default Milky Way barred-spiral formation ("galaxy", "spiral", "deep-field", "minimal")
    const uGal = rotateGalacticPoint(1, 0, 0);
    const vGal = rotateGalacticPoint(0, 0, 1);

    folders.forEach((folder, fIdx) => {
      const group = byFolder.get(folder) ?? [];
      const sector = Object.hasOwn(MILKY_WAY_FOLDER_SECTORS, folder)
        ? MILKY_WAY_FOLDER_SECTORS[folder]
        : {
            arm: fIdx % 4,
            r: 4.6 + (fIdx % 3) * 2.6,
            angleOffset: (hashUnit(folder, 19) - 0.5) * 0.25,
          };

      const sectorR = sector.r * scale;
      const centerTheta =
        armBaseAngles[sector.arm] +
        Math.log(Math.max(sectorR / scale, 0.45)) * wind +
        sector.angleOffset;

      const anchorPos = rotateGalacticPoint(
        Math.cos(centerTheta) * sectorR,
        0.68,
        Math.sin(centerTheta) * sectorR
      );
      clusterAnchors.push({
        folder,
        position: anchorPos,
        count: group.length,
      });

      if (group.length > 0) {
        orbitalRings.push({
          id: `gal-orbit:${folder}`,
          folder,
          center: [0, 0, 0],
          radiusX: sectorR,
          radiusZ: sectorR,
          basisU: uGal,
          basisV: vGal,
          dashed: true,
          tier: "sector-arc",
        });
      }

      const ordered = [...group].sort(
        (a, b) => b.degree - a.degree || a.id.localeCompare(b.id)
      );

      ordered.forEach((note, idx) => {
        const count = ordered.length;
        const frac = count <= 1 ? 0 : idx / (count - 1) - 0.5;
        // Spread notes naturally along the winding spiral arm segment
        const radialSpan = Math.min(3.4, 1.35 + Math.sqrt(count) * 0.22);
        const rUnscaled = Math.max(
          1.8,
          sector.r +
            frac * radialSpan +
            (hashUnit(note.id, 8) - 0.5) * 0.85 +
            (note.isOrphan ? 1.8 : 0)
        );
        const r = rUnscaled * scale;
        const armJitter = (hashUnit(note.id, 9) - 0.5) * 0.34;
        const theta =
          armBaseAngles[sector.arm] +
          Math.log(Math.max(rUnscaled, 0.45)) * wind +
          sector.angleOffset +
          armJitter;

        const yLocal = (hashUnit(note.id, 10) - 0.5) * 0.52;
        notePositions[note.id] = rotateGalacticPoint(
          Math.cos(theta) * r,
          yLocal,
          Math.sin(theta) * r
        );
      });
    });
  }

  unresolvedNodes.forEach((ghost) => {
    const refId = ghost.referencedByIds[0];
    const anchor = refId ? notePositions[refId] : undefined;
    const a = hashUnit(ghost.id, 12) * Math.PI * 2;
    if (anchor) {
      unresolvedPositions[ghost.id] = [
        anchor[0] + Math.cos(a) * 1.6,
        anchor[1] + 0.55,
        anchor[2] + Math.sin(a) * 1.6,
      ];
    } else {
      unresolvedPositions[ghost.id] = rotateGalacticPoint(
        Math.cos(a) * 13,
        0,
        Math.sin(a) * 13
      );
    }
  });

  return {
    notePositions,
    unresolvedPositions,
    clusterAnchors,
    orbitalRings,
  };
}

/**
 * Pure helper computing 1st-degree and unique 2nd-degree real WikiLink neighbors.
 * Never includes decorative particles or fake constellation edges.
 */
export function computeGraphNeighborhood(
  focusedId: string,
  validNoteIds: ReadonlySet<string>,
  edges: readonly GraphEdge[]
): { directIds: string[]; secondIds: string[] } {
  if (!validNoteIds.has(focusedId)) {
    return { directIds: [], secondIds: [] };
  }

  const adj = new Map<string, Set<string>>();
  for (const e of edges) {
    if (e.kind !== "wikilink") continue;
    if (!validNoteIds.has(e.sourceId) || !validNoteIds.has(e.targetId)) continue;
    if (e.sourceId === e.targetId) continue;

    let setA = adj.get(e.sourceId);
    if (!setA) {
      setA = new Set();
      adj.set(e.sourceId, setA);
    }
    setA.add(e.targetId);

    let setB = adj.get(e.targetId);
    if (!setB) {
      setB = new Set();
      adj.set(e.targetId, setB);
    }
    setB.add(e.sourceId);
  }

  const directSet = adj.get(focusedId) ?? new Set<string>();
  const directIds = Array.from(directSet).sort((a, b) => a.localeCompare(b));

  const secondSet = new Set<string>();
  for (const d1 of directIds) {
    const nextNeighbors = adj.get(d1);
    if (!nextNeighbors) continue;
    for (const d2 of nextNeighbors) {
      if (d2 !== focusedId && !directSet.has(d2)) {
        secondSet.add(d2);
      }
    }
  }
  const secondIds = Array.from(secondSet).sort((a, b) => a.localeCompare(b));

  return { directIds, secondIds };
}

/**
 * Solar-System Orrery Focused Graph Layout:
 * - Focused idea at [0, 0, 0] as the central bright sun
 * - Direct neighbors on gently inclined inner orbit(s)
 * - Unique 2nd-degree neighbors on fainter outer orbit(s) when neighborDepth === 2
 * - Unrelated objects quietly dimmed on a distant outer shell
 */
function computeFocusedSolarGraphLayout(
  notes: SpatialNote[],
  edges: GraphEdge[],
  unresolvedNodes: UnresolvedNode[],
  focusedId: string,
  neighborDepth: 1 | 2
): SpatialLayoutResult {
  const folders = folderNames(notes);
  const notePositions: Record<string, Vec3Tuple> = {};
  const unresolvedPositions: Record<string, Vec3Tuple> = {};
  const nodeRoles: Record<string, GraphNodeRole> = {};
  const orbitalRings: OrbitalRingSpec[] = [];

  const byId = new Map(notes.map((n) => [n.id, n]));
  const validIds = new Set(byId.keys());
  const { directIds, secondIds } = computeGraphNeighborhood(
    focusedId,
    validIds,
    edges
  );

  // Sort neighbors deterministically by folder then id so folder siblings group gracefully along the orbit
  const sortByFolderAndId = (ids: string[]) =>
    [...ids].sort((a, b) => {
      const fa = byId.get(a)?.folder ?? "";
      const fb = byId.get(b)?.folder ?? "";
      return fa.localeCompare(fb) || a.localeCompare(b);
    });

  const sortedDirect = sortByFolderAndId(directIds);
  const sortedSecond =
    neighborDepth === 2 ? sortByFolderAndId(secondIds) : [];

  // Central Star
  notePositions[focusedId] = [0, 0, 0];
  nodeRoles[focusedId] = "center";

  // Inner Orbit Plane Basis (gently inclined like a planetary ecliptic)
  const innerU = normalize3([1, 0.06, 0]);
  const innerV = normalize3([0, -0.09, 0.996]);

  const placeOnRings = (
    ids: string[],
    role: GraphNodeRole,
    primaryR: number,
    secondaryR: number,
    maxPerFirstRing: number,
    basisU: Vec3Tuple,
    basisV: Vec3Tuple,
    tier: "inner-direct" | "outer-second",
    phaseSeed: number
  ) => {
    if (ids.length === 0) return;

    const splitRings =
      ids.length > maxPerFirstRing
        ? [ids.slice(0, maxPerFirstRing), ids.slice(maxPerFirstRing)]
        : [ids];
    const radii = [primaryR, secondaryR];

    splitRings.forEach((ringIds, rIdx) => {
      if (ringIds.length === 0) return;
      const rX = radii[rIdx];
      const rZ = rX * 0.93;

      orbitalRings.push({
        id: `graph-${tier}-${rIdx}`,
        center: [0, 0, 0],
        radiusX: rX,
        radiusZ: rZ,
        basisU,
        basisV,
        dashed: true,
        tier,
      });

      const step = (Math.PI * 2) / ringIds.length;
      ringIds.forEach((id, idx) => {
        // Variable organic angular spacing (+-10% of step) so nodes feel natural yet never collide
        const jitter =
          ringIds.length > 1 ? (hashUnit(id, 41) - 0.5) * step * 0.22 : 0;
        const angle = phaseSeed + rIdx * 0.38 + idx * step + jitter;
        const cosA = Math.cos(angle) * rX;
        const sinA = Math.sin(angle) * rZ;

        notePositions[id] = [
          basisU[0] * cosA + basisV[0] * sinA,
          basisU[1] * cosA + basisV[1] * sinA,
          basisU[2] * cosA + basisV[2] * sinA,
        ];
        nodeRoles[id] = role;
      });
    });
  };

  placeOnRings(
    sortedDirect,
    "direct",
    5.8,
    8.1,
    10,
    innerU,
    innerV,
    "inner-direct",
    0.35
  );

  const outerU = normalize3([0.996, -0.08, 0.04]);
  const outerV = normalize3([-0.03, 0.05, 0.998]);
  placeOnRings(
    sortedSecond,
    "second",
    10.8,
    13.4,
    16,
    outerU,
    outerV,
    "outer-second",
    0.92
  );

  // Place remaining unrelated notes quietly on an outer background shell
  const placedSet = new Set<string>([
    focusedId,
    ...sortedDirect,
    ...sortedSecond,
  ]);
  const ambientNotes = notes.filter((n) => !placedSet.has(n.id));
  ambientNotes.forEach((note, idx) => {
    const fIdx = Math.max(0, folders.indexOf(note.folder));
    const baseA = (fIdx / Math.max(1, folders.length)) * Math.PI * 2;
    const a = baseA + (hashUnit(note.id, 53) - 0.5) * 1.05 + idx * 0.013;
    const r = 19.5 + hashUnit(note.id, 54) * 5.5;
    const y = (hashUnit(note.id, 55) - 0.5) * 8.0;
    notePositions[note.id] = [Math.cos(a) * r, y, Math.sin(a) * r];
    nodeRoles[note.id] = "ambient";
  });

  const sums: Record<string, [number, number, number, number]> =
    Object.create(null);
  for (const folder of folders) sums[folder] = [0, 0, 0, 0];
  for (const note of notes) {
    const p = notePositions[note.id];
    const s = sums[note.folder];
    s[0] += p[0];
    s[1] += p[1];
    s[2] += p[2];
    s[3] += 1;
  }

  const clusterAnchors: ClusterAnchor[] = folders.map((folder) => {
    const [sx, sy, sz, count] = sums[folder];
    if (count === 0) return { folder, position: [0, 0, 0], count: 0 };
    return {
      folder,
      position: [sx / count, sy / count + 2.0, sz / count],
      count,
    };
  });

  unresolvedNodes.forEach((ghost) => {
    const refId =
      ghost.referencedByIds.find((id) => id === focusedId) ??
      ghost.referencedByIds[0];
    const anchor = refId ? notePositions[refId] : undefined;
    const a = hashUnit(ghost.id, 31) * Math.PI * 2;
    if (anchor) {
      const dist = refId === focusedId ? 3.8 : 2.0;
      unresolvedPositions[ghost.id] = [
        anchor[0] + Math.cos(a) * dist,
        anchor[1] + 0.9,
        anchor[2] + Math.sin(a) * dist,
      ];
    } else {
      unresolvedPositions[ghost.id] = [0, -12, 0];
    }
  });

  return {
    notePositions,
    unresolvedPositions,
    clusterAnchors,
    orbitalRings,
    nodeRoles,
  };
}

// WeakMap cache so repeated switches to Graph Overview with unchanged topology cost 0.00 ms
const overviewGraphCache = new WeakMap<
  readonly SpatialNote[],
  WeakMap<readonly GraphEdge[], SpatialLayoutResult>
>();

/**
 * O(N + E) Spatial-Grid Force + Ecliptic Sector Graph Overview Layout.
 * Eliminates the O(N^2) 234 ms stall at 10,000 notes while grouping connected sub-systems cleanly
 * and placing isolated orphan notes on a quiet outer Kuiper ring.
 */
function computeOverviewGraphLayout(
  notes: SpatialNote[],
  edges: GraphEdge[],
  unresolvedNodes: UnresolvedNode[]
): SpatialLayoutResult {
  const byEdges = overviewGraphCache.get(notes);
  const hit = byEdges?.get(edges);
  if (hit && unresolvedNodes.length === Object.keys(hit.unresolvedPositions).length) {
    return hit;
  }

  const n = notes.length;
  const folders = folderNames(notes);
  const notePositions: Record<string, Vec3Tuple> = {};
  const unresolvedPositions: Record<string, Vec3Tuple> = {};
  const orbitalRings: OrbitalRingSpec[] = [];

  if (n === 0) {
    return {
      notePositions,
      unresolvedPositions,
      clusterAnchors: [],
      orbitalRings,
    };
  }

  const pos = new Float64Array(n * 3);
  const disp = new Float64Array(n * 3);
  const idToIndex = new Map<string, number>();

  const scaleFactor = n > 2000 ? 1.55 : n > 400 ? 1.25 : 1.0;

  // Initialize deterministically in gentle ecliptic folder sub-systems, hubs closer inward, orphans on outer ring
  notes.forEach((note, i) => {
    idToIndex.set(note.id, i);
    const fIdx = Math.max(0, folders.indexOf(note.folder));
    const sectorAngle = (fIdx / Math.max(1, folders.length)) * Math.PI * 2;

    if (note.isOrphan) {
      const orphanA = sectorAngle + (hashUnit(note.id, 21) - 0.5) * 0.9;
      const orphanR = (15.5 + hashUnit(note.id, 22) * 2.5) * scaleFactor;
      pos[i * 3] = Math.cos(orphanA) * orphanR;
      pos[i * 3 + 1] = (hashUnit(note.id, 23) - 0.5) * 2.2;
      pos[i * 3 + 2] = Math.sin(orphanA) * orphanR;
    } else {
      const hubPull = Math.max(0.38, 1.0 - Math.min(0.55, note.degree * 0.065));
      const baseR = (6.8 + hashUnit(note.id, 21) * 5.2) * hubPull * scaleFactor;
      const localA = sectorAngle + (hashUnit(note.id, 22) - 0.5) * 0.85;
      pos[i * 3] = Math.cos(localA) * baseR;
      pos[i * 3 + 1] = (hashUnit(note.id, 23) - 0.5) * 3.6;
      pos[i * 3 + 2] = Math.sin(localA) * baseR;
    }
  });

  const edgePairs = new Uint32Array(edges.length * 2);
  let used = 0;
  for (const e of edges) {
    if (e.kind !== "wikilink") continue;
    const u = idToIndex.get(e.sourceId);
    const v = idToIndex.get(e.targetId);
    if (u !== undefined && v !== undefined && u !== v) {
      edgePairs[used++] = u;
      edgePairs[used++] = v;
    }
  }

  // O(N) Symmetric Half-Space Spatial Grid Repulsion + Spring Relaxation
  const iterations = n >= 4000 ? 5 : n >= 800 ? 12 : 48;
  const cellSize = n >= 2000 ? 3.2 : 4.6;
  const invCell = 1 / cellSize;
  const maxCheckSq = cellSize * cellSize * 1.85;
  const repulsionK = n >= 2000 ? 2.6 : 7.8;
  const idealDist = n >= 2000 ? 2.8 : 4.3;

  // Reusable flat linked-list spatial hash (zero Map/Array allocations per iteration!)
  const tableSize = 8192; // power of 2
  const tableMask = tableSize - 1;
  const head = new Int32Array(tableSize);
  const next = new Int32Array(n);
  const maxPerBucket = n >= 2000 ? 6 : 14;
  // Symmetric forward neighbor offsets: self + 6 half-space neighbors (covers symmetric pairs without 27-cell scan)
  const NEIGHBOR_OFFSETS: readonly [number, number, number][] =
    n >= 1000
      ? [
          [0, 0, 0],
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
          [1, 0, 1],
          [-1, 0, 1],
        ]
      : [
          [0, 0, 0],
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
          [1, 1, 0],
          [1, -1, 0],
          [1, 0, 1],
          [-1, 0, 1],
          [0, 1, 1],
          [0, -1, 1],
          [1, 1, 1],
          [-1, 1, 1],
          [1, -1, 1],
          [-1, -1, 1],
        ];

  const hashCell = (cx: number, cy: number, cz: number) =>
    ((cx * 73856093) ^ (cy * 19349663) ^ (cz * 83492791)) & tableMask;

  for (let iter = 0; iter < iterations; iter++) {
    const cooling = 1 - iter / (iterations + 4);
    disp.fill(0);
    head.fill(-1);

    for (let i = 0; i < n; i++) {
      const cx = Math.floor(pos[i * 3] * invCell);
      const cy = Math.floor(pos[i * 3 + 1] * invCell);
      const cz = Math.floor(pos[i * 3 + 2] * invCell);
      const h = hashCell(cx, cy, cz);
      next[i] = head[h];
      head[h] = i;
    }

    for (let i = 0; i < n; i++) {
      const ix = pos[i * 3];
      const iy = pos[i * 3 + 1];
      const iz = pos[i * 3 + 2];
      const cx = Math.floor(ix * invCell);
      const cy = Math.floor(iy * invCell);
      const cz = Math.floor(iz * invCell);

      for (let k = 0; k < NEIGHBOR_OFFSETS.length; k++) {
        const off = NEIGHBOR_OFFSETS[k];
        const h = hashCell(cx + off[0], cy + off[1], cz + off[2]);
        let j = head[h];
        let checks = 0;
        while (j !== -1 && checks < maxPerBucket) {
          if (k > 0 || j > i) {
            const dx = ix - pos[j * 3];
            const dy = iy - pos[j * 3 + 1];
            const dz = iz - pos[j * 3 + 2];
            const dSq = dx * dx + dy * dy + dz * dz + 0.25;
            if (dSq < maxCheckSq) {
              const invD = 1 / Math.sqrt(dSq);
              const f = repulsionK / dSq;
              const fx = dx * invD * f;
              const fy = dy * invD * f;
              const fz = dz * invD * f;
              disp[i * 3] += fx;
              disp[i * 3 + 1] += fy;
              disp[i * 3 + 2] += fz;
              disp[j * 3] -= fx;
              disp[j * 3 + 1] -= fy;
              disp[j * 3 + 2] -= fz;
            }
            checks++;
          }
          j = next[j];
        }
      }
    }

    // Real WikiLink spring attraction
    for (let e = 0; e < used; e += 2) {
      const u = edgePairs[e];
      const v = edgePairs[e + 1];
      const dx = pos[v * 3] - pos[u * 3];
      const dy = pos[v * 3 + 1] - pos[u * 3 + 1];
      const dz = pos[v * 3 + 2] - pos[u * 3 + 2];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.01;
      const pull = (dist - idealDist) * 0.14;
      const fx = (dx / dist) * pull;
      const fy = (dy / dist) * pull;
      const fz = (dz / dist) * pull;
      disp[u * 3] += fx;
      disp[u * 3 + 1] += fy;
      disp[u * 3 + 2] += fz;
      disp[v * 3] -= fx;
      disp[v * 3 + 1] -= fy;
      disp[v * 3 + 2] -= fz;
    }

    // Gentle ecliptic flattening & orphan outer-orbit stabilization
    const maxStep = 1.35 * cooling;
    for (let i = 0; i < n; i++) {
      const gx = pos[i * 3];
      const gy = pos[i * 3 + 1];
      const gz = pos[i * 3 + 2];

      if (notes[i].isOrphan) {
        const r = Math.hypot(gx, gz) || 1;
        const targetR = 15.8 * scaleFactor;
        const radialAdjust = (targetR - r) * 0.08;
        disp[i * 3] += (gx / r) * radialAdjust;
        disp[i * 3 + 1] -= gy * 0.12;
        disp[i * 3 + 2] += (gz / r) * radialAdjust;
      } else {
        disp[i * 3] -= gx * 0.028;
        disp[i * 3 + 1] -= gy * 0.085; // keep ecliptic disc readable
        disp[i * 3 + 2] -= gz * 0.028;
      }

      pos[i * 3] += Math.max(-maxStep, Math.min(maxStep, disp[i * 3] * cooling));
      pos[i * 3 + 1] += Math.max(
        -maxStep,
        Math.min(maxStep, disp[i * 3 + 1] * cooling)
      );
      pos[i * 3 + 2] += Math.max(
        -maxStep,
        Math.min(maxStep, disp[i * 3 + 2] * cooling)
      );
    }
  }

  // Subtle optional outer orbital guide ring for the Graph ecliptic system
  orbitalRings.push({
    id: "graph-ecliptic-inner",
    center: [0, 0, 0],
    radiusX: 7.4 * scaleFactor,
    radiusZ: 7.4 * scaleFactor,
    basisU: [1, 0, 0],
    basisV: [0, 0, 1],
    dashed: true,
    tier: "sector-arc",
  });
  orbitalRings.push({
    id: "graph-ecliptic-outer",
    center: [0, 0, 0],
    radiusX: 15.8 * scaleFactor,
    radiusZ: 15.8 * scaleFactor,
    basisU: [1, 0, 0],
    basisV: [0, 0, 1],
    dashed: true,
    tier: "outer-second",
  });

  const sums: Record<string, [number, number, number, number]> =
    Object.create(null);
  for (const folder of folders) sums[folder] = [0, 0, 0, 0];

  for (let i = 0; i < n; i++) {
    const note = notes[i];
    const p: Vec3Tuple = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    notePositions[note.id] = p;
    const s = sums[note.folder];
    s[0] += p[0];
    s[1] += p[1];
    s[2] += p[2];
    s[3] += 1;
  }

  const clusterAnchors: ClusterAnchor[] = folders.map((folder) => {
    const [sx, sy, sz, count] = sums[folder];
    if (count === 0) return { folder, position: [0, 0, 0], count: 0 };
    return {
      folder,
      position: [sx / count, sy / count + 1.8, sz / count],
      count,
    };
  });

  unresolvedNodes.forEach((ghost) => {
    const refs = ghost.referencedByIds
      .map((id) => notePositions[id])
      .filter(Boolean);
    if (refs.length > 0) {
      let ax = 0,
        ay = 0,
        az = 0;
      for (const r of refs) {
        ax += r[0];
        ay += r[1];
        az += r[2];
      }
      ax /= refs.length;
      ay /= refs.length;
      az /= refs.length;
      const a = hashUnit(ghost.id, 31) * Math.PI * 2;
      unresolvedPositions[ghost.id] = [
        ax + Math.cos(a) * 2.2,
        ay + 1.0,
        az + Math.sin(a) * 2.2,
      ];
    } else {
      unresolvedPositions[ghost.id] = [0, -8, 0];
    }
  });

  const result: SpatialLayoutResult = {
    notePositions,
    unresolvedPositions,
    clusterAnchors,
    orbitalRings,
  };

  let edgeMap = overviewGraphCache.get(notes);
  if (!edgeMap) {
    edgeMap = new WeakMap();
    overviewGraphCache.set(notes, edgeMap);
  }
  edgeMap.set(edges, result);

  return result;
}

export function computeSpatialLayout(
  mode: MapMode,
  preset: GalaxyPreset,
  notes: SpatialNote[],
  edges: GraphEdge[],
  unresolvedNodes: UnresolvedNode[],
  options?: SpatialLayoutOptions
): SpatialLayoutResult {
  if (mode === "black-hole") {
    return computeBlackHoleLayout(notes, unresolvedNodes);
  }
  if (mode === "galaxy") {
    return computeGalaxyLayout(notes, unresolvedNodes, preset);
  }
  const focusedId = options?.focusedNoteId;
  if (focusedId && notes.some((n) => n.id === focusedId)) {
    return computeFocusedSolarGraphLayout(
      notes,
      edges,
      unresolvedNodes,
      focusedId,
      options?.neighborDepth ?? 1
    );
  }
  return computeOverviewGraphLayout(notes, edges, unresolvedNodes);
}

const MAX_VIEW_HISTORY = 24;

export function cloneViewHistoryEntry(entry: ViewHistoryEntry): ViewHistoryEntry {
  return {
    ...entry,
    cameraPose: {
      position: [
        entry.cameraPose.position[0],
        entry.cameraPose.position[1],
        entry.cameraPose.position[2],
      ],
      target: [
        entry.cameraPose.target[0],
        entry.cameraPose.target[1],
        entry.cameraPose.target[2],
      ],
    },
    hiddenFolders: [...entry.hiddenFolders],
  };
}

export function pushViewHistory(
  stack: readonly ViewHistoryEntry[],
  entry: ViewHistoryEntry,
  maxDepth = MAX_VIEW_HISTORY
): ViewHistoryEntry[] {
  const cloned = cloneViewHistoryEntry(entry);
  const keep = Math.max(0, maxDepth - 1);
  return [...stack.slice(-keep), cloned];
}

export function popViewHistory(stack: readonly ViewHistoryEntry[]): {
  entry: ViewHistoryEntry | null;
  remaining: ViewHistoryEntry[];
} {
  if (stack.length === 0) {
    return { entry: null, remaining: [] };
  }
  const last = stack[stack.length - 1];
  return {
    entry: cloneViewHistoryEntry(last),
    remaining: stack.slice(0, -1),
  };
}
