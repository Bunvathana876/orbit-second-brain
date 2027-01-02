export type TopFolder = string;

export type MapMode = "black-hole" | "galaxy" | "graph";

export type VisualStyle = "cinematic" | "ascii";

export type AsciiDensity = "low" | "medium" | "high";

export type GalaxyPreset =
  | "galaxy"
  | "spiral"
  | "orbits"
  | "deep-field"
  | "minimal";

export type AgentId = "agy" | "codex" | "claude-code";

export type EditorMode = "read" | "edit" | "split";

export type DatasetScale = "demo" | "100" | "1000" | "5000" | "10000";

export type PerformanceProfile =
  | "local-ai"
  | "eco"
  | "balanced"
  | "performance"
  | "auto";

export type EffectiveQualityTier =
  | "local-ai"
  | "eco"
  | "balanced"
  | "performance";

export type RenderActivityState =
  | "active"
  | "animating"
  | "idle"
  | "paused"
  | "hidden";

export type SceneCameraPreset = "tilted" | "edge-on" | "overhead" | "close";

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
}

export interface ViewHistoryEntry {
  mapMode: MapMode;
  selectedNoteId: string | null;
  selectedFolder: TopFolder | null;
  focusedAnchorId: string | null;
  focusedFolder: TopFolder | null;
  cameraPose: CameraPose;
  neighborDepth: 1 | 2;
  hiddenFolders: TopFolder[];
  showOrphans: boolean;
  showUnresolved: boolean;
}

export interface FolderMeta {
  id: TopFolder;
  label: string;
  color: string;
  description: string;
}

export interface NoteFrontmatter {
  tags: string[];
  aliases: string[];
  demo?: boolean;
  created?: string;
  updated?: string;
  agent?: string;
  source?: string;
  properties: Record<string, string | string[] | boolean>;
}

export interface RawWikiLink {
  raw: string;
  target: string;
  heading?: string;
  label?: string;
  line: number;
  excerpt: string;
}

export type LinkResolutionStatus = "resolved" | "unresolved" | "ambiguous" | "missing-heading";

export interface ResolvedWikiLink extends RawWikiLink {
  sourceId: string;
  targetId: string | null;
  candidateIds?: string[];
  status: LinkResolutionStatus;
}

export interface BacklinkItem {
  sourceId: string;
  sourceTitle: string;
  sourcePath: string;
  sourceFolder: TopFolder;
  line: number;
  excerpt: string;
  heading?: string;
}

export interface NoteHeading {
  level: number;
  text: string;
  slug: string;
  line: number;
}

export type SkipReason = "encoding" | "oversized" | "linked" | "unsupported" | "file" | "folder";
export type SkipCounts = Partial<Record<SkipReason, number>>;

export interface VaultNote {
  /** Vault-relative path without leading slash, e.g. "Projects/NovaChat.md" */
  id: string;
  /** Vault-relative path, identical to id */
  path: string;
  /** Relative folder path, or / for the vault root */
  folder: TopFolder;
  /** Optional subfolder inside top folder, e.g. "Drafts" for "AI Lab/Drafts/..." */
  subfolder?: string;
  /** Display title (filename without .md) */
  title: string;
  /** Exact UTF-8 Markdown content including frontmatter and original line endings */
  rawContent: string;
  version?: string;
  /** Updated timestamp ISO or YYYY-MM-DD */
  updatedAt: string;
  /** Created timestamp ISO or YYYY-MM-DD */
  createdAt: string;
  /** Whether this note is part of the demo dataset */
  isDemo: boolean;
}

export interface IndexedNote extends VaultNote {
  hasDuplicateTitle: boolean;
  search: { title: string; path: string; body: string; folder: string; aliases: string[] };
  frontmatter: NoteFrontmatter;
  body: string;
  excerpt: string;
  tags: string[];
  headings: NoteHeading[];
  blockIds: string[];
  outgoingLinks: ResolvedWikiLink[];
  backlinks: BacklinkItem[];
  degree: number;
  isOrphan: boolean;
  wordCount: number;
}

export interface GraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: "wikilink" | "constellation" | "unresolved";
  unresolvedLabel?: string;
}

export interface UnresolvedNode {
  id: string;
  title: string;
  referencedByIds: string[];
}

export type SpatialNote = Pick<IndexedNote, "id" | "folder" | "degree" | "isOrphan">;

export interface VaultIndex {
  spatialNotes: SpatialNote[];
  notes: IndexedNote[];
  notesById: Record<string, IndexedNote>;
  edges: GraphEdge[];
  constellationEdges: GraphEdge[];
  unresolvedNodes: UnresolvedNode[];
  folderCounts: Record<TopFolder, number>;
  allTags: { tag: string; count: number }[];
  totalRealLinks: number;
}

export interface OrbitPreferences {
  mapMode: MapMode;
  visualStyle: VisualStyle;
  asciiDensity: AsciiDensity;
  galaxyPreset: GalaxyPreset;
  sidebarCollapsed: boolean;
  focusMode: boolean;
  lowPowerMode: boolean;
  performanceProfile: PerformanceProfile;
  showPerfMonitor: boolean;
  paused: boolean;
  autoOrbit: boolean;
  glowIntensity: number; // 0.2 to 1.4
  dustDensity: number; // 0 to 1.2
  labelDensity: "minimal" | "smart" | "all";
  showOrphans: boolean;
  showUnresolved: boolean;
  showOrbitalGuides: boolean;
  hiddenFolders: TopFolder[];
  listViewFallback: boolean;
  fullWidthReader: boolean;
  recentNotes: string[];
  journalFolder: string;
  dailyTemplate: string;
  savedSearch: { query: string; folder: string; tag: string | null } | null;
  neighborDepth: 1 | 2;
  dismissedHint: boolean;
}

export interface VaultConflict {
  noteId: string;
  localContent: string;
  externalContent: string;
  detectedAt: string;
  deleted?: boolean;
}

export interface DurableDraft {
  id: string;
  sessionId: string;
  rawContent: string;
  baseVersion?: string;
  savedAt: string;
  source?: "disk" | "browser";
}

export interface DraftLookupResult {
  drafts: DurableDraft[];
  unreadableCount: number;
}

export interface SaveNoteInput {
  /** Existing note id if updating, or undefined/desired path if creating */
  id?: string;
  title: string;
  folder: TopFolder;
  subfolder?: string;
  rawContent: string;
  expectedUpdatedAt?: string;
  expectedVersion?: string;
  openExisting?: boolean;
  sessionId?: string;
}

export interface CreateDraftInput {
  sourceNoteId: string;
  sourceTitle: string;
  agent: AgentId;
  taskPrompt: string;
  responseMarkdown: string;
}

/**
 * Modular data adapter boundary.
 * Phase 1 uses DemoVaultRepository (in-memory + isolated localStorage).
 * Phase 2 (Codex) swaps in an HTTP/Filesystem repository backed by local Markdown files.
 */
export interface VaultRepository {
  readonly kind: "demo" | "filesystem";
  listNotes(): Promise<VaultNote[]>;
  getNote(id: string): Promise<VaultNote | null>;
  saveNote(input: SaveNoteInput): Promise<{
    note: VaultNote | null;
    conflict?: VaultConflict;
  }>;
  createLinkedDraft(input: CreateDraftInput): Promise<VaultNote>;
  getFavorites(): Promise<string[]>;
  toggleFavorite(noteId: string): Promise<string[]>;
  getPreferences(): Promise<Partial<OrbitPreferences>>;
  savePreferences(prefs: Partial<OrbitPreferences>): Promise<void>;
  simulateExternalObsidianEdit?(id: string): Promise<VaultNote | null>;
  resetDemoVault?(): Promise<VaultNote[]>;
}
