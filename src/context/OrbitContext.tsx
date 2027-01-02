"use client";

import React, {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AgentId,
  CameraPose,
  CreateDraftInput,
  DatasetScale,
  DurableDraft,
  EditorMode,
  IndexedNote,
  MapMode,
  OrbitPreferences,
  SceneCameraPreset,
  SkipCounts,
  SkipReason,
  TopFolder,
  VaultConflict,
  VaultIndex,
  VaultNote,
  ViewHistoryEntry,
} from "@/types/orbit";
import { updateVaultIndex } from "@/lib/markdown/parser";
import { popViewHistory, pushViewHistory } from "@/lib/spatial/layouts";
import {
  migratePerformancePreferences,
  normalizePerformancePatch,
  perfTelemetryStore,
} from "@/lib/spatial/performance";
import {
  buildDailyNoteTemplate,
  DEFAULT_PREFERENCES,
  getLocalTodayDateString,
} from "@/lib/vault/repository";
import { generateBenchmarkNotes } from "@/lib/vault/demoVaultData";
import { defaultRepository } from "@/lib/vault/http";

const disk = defaultRepository.kind === "filesystem" ? defaultRepository : null;
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Vault operation failed.";

const skipHelp: Record<SkipReason, string> = {
  encoding: "Invalid UTF-8. Convert a separate copy to UTF-8.",
  oversized: "Over 8 MiB. Split a copy into smaller notes.",
  linked: "Hard-linked or special file. Use an independent regular file.",
  unsupported: "Unsupported name or path. Check a copy for colons or outer spaces.",
  file: "Unavailable file. Check access and refresh after syncing.",
  folder: "Unavailable folder. Check access. Its contents were not counted.",
};

const LOCAL_DRAFT_PREFIX = "orbit.draft.v2:";
const MAX_LOCAL_DRAFT_CHARS = 3_500_000;

// Generate a strictly per-window/per-document session ID in memory (never stored in
// sessionStorage, which window.open and Duplicate Tab clone across concurrent windows).
function createWindowSessionId(): string {
  if (typeof window === "undefined") return "server-session";
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const WINDOW_SESSION_ID = createWindowSessionId();

function localDraftKey(
  vaultKey: string | undefined,
  sessionId: string,
  noteId: string
) {
  return `${LOCAL_DRAFT_PREFIX}${vaultKey ?? "local"}:${sessionId}:${noteId}`;
}

function writeLocalDraft(
  vaultKey: string | undefined,
  draft: DurableDraft
): void {
  if (typeof window === "undefined") return;
  if (draft.rawContent.length > MAX_LOCAL_DRAFT_CHARS) return;
  try {
    window.localStorage.setItem(
      localDraftKey(vaultKey, draft.sessionId, draft.id),
      JSON.stringify({ ...draft, source: "browser" })
    );
  } catch {
    // Never block editing if browser storage quota is exceeded.
  }
}

function readLocalDraftsForNote(
  vaultKey: string | undefined,
  noteId: string
): { drafts: DurableDraft[]; unreadableCount: number } {
  if (typeof window === "undefined") return { drafts: [], unreadableCount: 0 };
  const prefix = `${LOCAL_DRAFT_PREFIX}${vaultKey ?? "local"}:`;
  const suffix = `:${noteId}`;
  const legacyKey = `orbit.draft.v1:${vaultKey ?? "local"}:${noteId}`;
  const drafts: DurableDraft[] = [];
  let unreadableCount = 0;

  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      const isV2 = key.startsWith(prefix) && key.endsWith(suffix);
      const isLegacy = key === legacyKey;
      if (!isV2 && !isLegacy) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as Partial<DurableDraft>;
        if (
          !parsed ||
          parsed.id !== noteId ||
          typeof parsed.rawContent !== "string" ||
          typeof parsed.savedAt !== "string"
        ) {
          unreadableCount++;
          continue;
        }
        const parsedSession =
          typeof parsed.sessionId === "string" && parsed.sessionId
            ? parsed.sessionId
            : isLegacy
              ? "legacy-draft"
              : key.slice(prefix.length, key.length - suffix.length);
        drafts.push({
          id: noteId,
          sessionId: parsedSession,
          rawContent: parsed.rawContent,
          baseVersion:
            typeof parsed.baseVersion === "string"
              ? parsed.baseVersion
              : undefined,
          savedAt: parsed.savedAt,
          source: "browser",
        });
      } catch {
        unreadableCount++;
      }
    }
  } catch {
    // Browser storage inaccessible.
  }

  return { drafts, unreadableCount };
}

function clearLocalDraft(
  vaultKey: string | undefined,
  sessionId: string,
  noteId: string
): void {
  if (typeof window === "undefined") return;
  try {
    if (sessionId === "legacy-draft") {
      window.localStorage.removeItem(
        `orbit.draft.v1:${vaultKey ?? "local"}:${noteId}`
      );
    } else {
      window.localStorage.removeItem(localDraftKey(vaultKey, sessionId, noteId));
    }
  } catch {}
}

function makeClientSafeCopyTitle(baseTitle: string, suffix: string): string {
  const cleaned = baseTitle
    .replace(/\.md$/i, "")
    .replace(/[\\/:[\]#|\x00-\x1f]/g, "-")
    .replace(/^\.+/, "")
    .trim();
  const stem = cleaned || "Untitled";
  const encoder = new TextEncoder();
  const maxStemBytes = Math.max(
    16,
    255 - encoder.encode(suffix).length - encoder.encode(" 999.md").length
  );
  let trimmed = "";
  let usedBytes = 0;
  for (const ch of Array.from(stem)) {
    const chBytes = encoder.encode(ch).length;
    if (usedBytes + chBytes > maxStemBytes) break;
    trimmed += ch;
    usedBytes += chBytes;
  }
  const safeStem = trimmed.trim().replace(/^\.+/, "") || "Untitled";
  return `${safeStem}${suffix}`;
}

export function useUnsavedWarning(enabled: boolean) {
  useLayoutEffect(() => {
    if (!enabled) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [enabled]);
}

function mergeNotes(previous: VaultNote[], incoming: VaultNote[]) {
  const old = new Map(previous.map((note) => [note.id, note]));
  const next = incoming.map((note) => {
    const prior = old.get(note.id);
    return prior &&
      prior.version === note.version &&
      prior.updatedAt === note.updatedAt &&
      prior.rawContent === note.rawContent
      ? prior
      : note;
  });
  return next.length === previous.length &&
    next.every((note, i) => note === previous[i])
    ? previous
    : next;
}

interface UnsavedPromptState {
  pendingActionLabel: string;
  proceed: () => void;
}

interface OrbitContextValue {
  storageLabel: string;
  writable: boolean;
  copying: boolean;
  busy: boolean;
  discardAndContinue: () => void;
  webgl: boolean;
  notes: VaultNote[];
  index: VaultIndex;
  visibleNotes: IndexedNote[];
  favorites: string[];
  preferences: OrbitPreferences;
  datasetScale: DatasetScale;
  selectedNoteId: string | null;
  selectedNote: IndexedNote | null;
  selectedFolder: TopFolder | null;
  hoveredNoteId: string | null;
  focusedAnchorId: string | null;
  focusedFolder: TopFolder | null;
  focusedNeighborIds: Set<string>;
  directNeighborIds: Set<string>;
  canGoBack: boolean;
  viewHistoryCount: number;
  controlsHidden: boolean;
  liveCameraPoseRef: React.MutableRefObject<CameraPose>;
  focusTransitionSeq: number;
  cameraPresetSignal: { seq: number; preset: SceneCameraPreset };
  restorePoseSignal: { seq: number; pose: CameraPose | null };
  drawerOpen: boolean;
  editorMode: EditorMode;
  isDirty: boolean;
  activeConflict: VaultConflict | null;
  lastSavedText?: string;
  recoveredDraft: DurableDraft | null;
  recoveryChoices: DurableDraft[];
  selectCheckpoint: (draft: DurableDraft) => void;
  recoveredDraftStale: boolean;
  draftLoadError: string;
  unsavedPrompt: UnsavedPromptState | null;
  searchOpen: boolean;
  newNoteOpen: boolean;
  newNotePrefillTitle: string;
  newNotePrefillFolder: TopFolder;
  customizeOpen: boolean;
  settingsOpen: boolean;
  agentModalOpen: boolean;
  activeAgent: AgentId;
  agentInitialTask: string;
  recenterSignal: number;
  zoomDeltaSignal: { seq: number; delta: number };
  prefersReducedMotion: boolean;
  isTabHidden: boolean;
  effectiveMotionPaused: boolean;
  toastMessage: string | null;

  // Actions
  setHoveredNoteId: (id: string | null) => void;
  selectStar: (id: string | null, opts?: { openDrawer?: boolean }) => void;
  selectFolder: (folder: TopFolder | null) => void;
  focusNote: (id: string) => void;
  focusFolder: (folder: TopFolder) => void;
  toggleFocusOnNote: (id: string | null) => void;
  goBackView: () => void;
  returnToOverview: () => void;
  applyCameraPreset: (preset: SceneCameraPreset) => void;
  setControlsHidden: (hidden: boolean) => void;
  openNoteInDrawer: (
    id: string,
    mode?: EditorMode,
    freshNoteOverride?: VaultNote,
    line?: number
  ) => void;
  closeDrawer: () => void;
  setEditorMode: (mode: EditorMode) => void;
  setDraftContent: (next: string) => void;
  saveActiveNote: () => Promise<boolean>;
  saveConflictAsCopy: () => Promise<void>;
  acceptExternalConflict: () => void;
  restoreRecoveredDraft: () => void;
  saveRecoveredDraftAsCopy: () => Promise<void>;
  discardRecoveredDraft: () => Promise<void>;
  registerRecoveredNote: (note: VaultNote) => void;
  dismissUnsavedPrompt: () => void;
  toggleFavorite: (id: string) => Promise<void>;
  updatePreferences: (patch: Partial<OrbitPreferences>) => void;
  setMapMode: (mode: MapMode) => void;
  setDatasetScale: (scale: DatasetScale) => void;
  openTodayNote: () => Promise<void>;
  createNewNote: (input: {
    title: string;
    folder: TopFolder;
    tags: string[];
    body: string;
    openExisting?: boolean;
  }) => Promise<VaultNote>;
  openNewNoteModal: (prefillTitle?: string, folder?: TopFolder) => void;
  closeNewNoteModal: () => void;
  setSearchOpen: (open: boolean) => void;
  setCustomizeOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  openAgentModal: (
    agent?: AgentId,
    noteId?: string,
    presetTask?: string
  ) => void;
  closeAgentModal: () => void;
  setActiveAgent: (agent: AgentId) => void;
  saveAgentDraft: (input: CreateDraftInput) => Promise<VaultNote>;
  triggerRecenter: () => void;
  triggerZoom: (delta: number) => void;
  resetDemoVault: () => Promise<void>;
  simulateExternalEdit: () => Promise<void>;
  showToast: (msg: string) => void;
}

export function FrameRate() {
  const telemetry = useSyncExternalStore(
    perfTelemetryStore.subscribe,
    perfTelemetryStore.getSnapshot,
    perfTelemetryStore.getSnapshot
  );
  return <>{telemetry.fps} fps</>;
}

const EditorDraftContext = createContext<string>("");
export function useEditorDraft(): string {
  return useContext(EditorDraftContext);
}

const OrbitContext = createContext<OrbitContextValue | null>(null);

type StableOrbitActions = Pick<
  OrbitContextValue,
  | "showToast"
  | "dismissUnsavedPrompt"
  | "discardAndContinue"
  | "selectStar"
  | "selectFolder"
  | "updatePreferences"
  | "focusNote"
  | "focusFolder"
  | "toggleFocusOnNote"
  | "goBackView"
  | "returnToOverview"
  | "applyCameraPreset"
  | "openNoteInDrawer"
  | "closeDrawer"
  | "saveActiveNote"
  | "saveConflictAsCopy"
  | "acceptExternalConflict"
  | "restoreRecoveredDraft"
  | "saveRecoveredDraftAsCopy"
  | "discardRecoveredDraft"
  | "registerRecoveredNote"
  | "toggleFavorite"
  | "setMapMode"
  | "setDatasetScale"
  | "openTodayNote"
  | "createNewNote"
  | "openNewNoteModal"
  | "closeNewNoteModal"
  | "openAgentModal"
  | "closeAgentModal"
  | "saveAgentDraft"
  | "triggerRecenter"
  | "triggerZoom"
  | "resetDemoVault"
  | "simulateExternalEdit"
>;

type OrbitActionHandlers = StableOrbitActions & {
  handleKeyDown: (e: KeyboardEvent) => void;
};

// Module-level wrapper factory so exported callbacks close ONLY over actionsRef
// rather than OrbitProvider's per-render lexical scope (prevents V8 closure-chain
// retention of prior VaultIndex objects across alternating edits and map switches).
function createStableOrbitActions(
  actionsRef: React.MutableRefObject<OrbitActionHandlers>
): StableOrbitActions {
  return {
    showToast: (msg) => actionsRef.current.showToast(msg),
    dismissUnsavedPrompt: () => actionsRef.current.dismissUnsavedPrompt(),
    discardAndContinue: () => actionsRef.current.discardAndContinue(),
    selectStar: (id, opts) => actionsRef.current.selectStar(id, opts),
    selectFolder: (folder) => actionsRef.current.selectFolder(folder),
    updatePreferences: (patch) => actionsRef.current.updatePreferences(patch),
    focusNote: (id) => actionsRef.current.focusNote(id),
    focusFolder: (folder) => actionsRef.current.focusFolder(folder),
    toggleFocusOnNote: (id) => actionsRef.current.toggleFocusOnNote(id),
    goBackView: () => actionsRef.current.goBackView(),
    returnToOverview: () => actionsRef.current.returnToOverview(),
    applyCameraPreset: (preset) => actionsRef.current.applyCameraPreset(preset),
    openNoteInDrawer: (id, mode, freshNoteOverride, line) =>
      actionsRef.current.openNoteInDrawer(id, mode, freshNoteOverride, line),
    closeDrawer: () => actionsRef.current.closeDrawer(),
    saveActiveNote: () => actionsRef.current.saveActiveNote(),
    saveConflictAsCopy: () => actionsRef.current.saveConflictAsCopy(),
    acceptExternalConflict: () => actionsRef.current.acceptExternalConflict(),
    restoreRecoveredDraft: () => actionsRef.current.restoreRecoveredDraft(),
    saveRecoveredDraftAsCopy: () =>
      actionsRef.current.saveRecoveredDraftAsCopy(),
    discardRecoveredDraft: () => actionsRef.current.discardRecoveredDraft(),
    registerRecoveredNote: (note) =>
      actionsRef.current.registerRecoveredNote(note),
    toggleFavorite: (id) => actionsRef.current.toggleFavorite(id),
    setMapMode: (mode) => actionsRef.current.setMapMode(mode),
    setDatasetScale: (scale) => actionsRef.current.setDatasetScale(scale),
    openTodayNote: () => actionsRef.current.openTodayNote(),
    createNewNote: (input) => actionsRef.current.createNewNote(input),
    openNewNoteModal: (prefillTitle, folder) =>
      actionsRef.current.openNewNoteModal(prefillTitle, folder),
    closeNewNoteModal: () => actionsRef.current.closeNewNoteModal(),
    openAgentModal: (agent, noteId, presetTask) =>
      actionsRef.current.openAgentModal(agent, noteId, presetTask),
    closeAgentModal: () => actionsRef.current.closeAgentModal(),
    saveAgentDraft: (input) => actionsRef.current.saveAgentDraft(input),
    triggerRecenter: () => actionsRef.current.triggerRecenter(),
    triggerZoom: (delta) => actionsRef.current.triggerZoom(delta),
    resetDemoVault: () => actionsRef.current.resetDemoVault(),
    simulateExternalEdit: () => actionsRef.current.simulateExternalEdit(),
  };
}

function bindGlobalKeydown(
  actionsRef: React.MutableRefObject<OrbitActionHandlers>
): () => void {
  const onKeyDown = (e: KeyboardEvent) => actionsRef.current.handleKeyDown(e);
  window.addEventListener("keydown", onKeyDown);
  return () => window.removeEventListener("keydown", onKeyDown);
}

function schedulePreferenceFlush(
  pendingPrefs: React.MutableRefObject<Partial<OrbitPreferences>>,
  onError: (msg: string) => void
): () => void {
  let timer: number | null = null;
  const flush = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    window.removeEventListener("pagehide", flush);
    const patch = pendingPrefs.current;
    if (!Object.keys(patch).length) return;
    pendingPrefs.current = {};
    void defaultRepository
      .savePreferences(patch)
      .catch((error) => onError(errorMessage(error)));
  };
  timer = window.setTimeout(flush, 180);
  window.addEventListener("pagehide", flush);
  return () => {
    if (timer !== null) window.clearTimeout(timer);
    window.removeEventListener("pagehide", flush);
  };
}

function startVaultPolling(deps: {
  revision: React.MutableRefObject<string | undefined>;
  mutation: React.MutableRefObject<number>;
  saving: React.MutableRefObject<boolean>;
  drawerOpenRef: React.MutableRefObject<boolean>;
  profileRef: React.MutableRefObject<OrbitPreferences["performanceProfile"]>;
  applySnapshot: React.MutableRefObject<(incoming: VaultNote[]) => void>;
  setSkipped: React.Dispatch<React.SetStateAction<SkipCounts | null>>;
  setLoadError: React.Dispatch<React.SetStateAction<string>>;
}): () => void {
  if (!disk) return () => {};
  const activeDisk = disk;
  let polling = false;
  let stopped = false;
  let timerId: number | null = null;
  let lastActivity = Date.now();

  const markActivity = () => {
    lastActivity = Date.now();
  };

  const scheduleNext = () => {
    if (stopped) return;
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    // Zero background polling timers while tab is hidden (visibilitychange wakes cleanly).
    if (document.hidden) return;
    const idleMs = Date.now() - lastActivity;
    const isActive = deps.drawerOpenRef.current || idleMs < 20_000;
    const profile = deps.profileRef.current;
    const nextDelay =
      profile === "local-ai"
        ? isActive
          ? 5000
          : 45_000
        : profile === "eco"
          ? isActive
            ? 4500
            : 24_000
          : isActive
            ? 3500
            : 12_000;
    timerId = window.setTimeout(() => {
      timerId = null;
      void poll();
    }, nextDelay);
  };

  const poll = async () => {
    if (stopped) return;
    if (document.hidden) {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      return;
    }
    if (polling || deps.saving.current) {
      scheduleNext();
      return;
    }
    polling = true;
    const generation = deps.mutation.current;
    try {
      const result = await activeDisk.snapshot(deps.revision.current);
      if (stopped || deps.saving.current || generation !== deps.mutation.current)
        return;
      deps.revision.current = result.revision;
      if (result.notes) deps.applySnapshot.current(result.notes);
      deps.setSkipped(result.skipped ? result.skipReasons : null);
      deps.setLoadError("");
    } catch (error) {
      if (!stopped) deps.setLoadError(errorMessage(error));
    } finally {
      polling = false;
      scheduleNext();
    }
  };

  const onWake = () => {
    if (document.hidden) {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      return;
    }
    markActivity();
    void poll();
  };

  scheduleNext();
  window.addEventListener("focus", onWake);
  document.addEventListener("visibilitychange", onWake);
  window.addEventListener("pointerdown", markActivity, { passive: true });
  window.addEventListener("keydown", markActivity, { passive: true });

  return () => {
    stopped = true;
    if (timerId !== null) window.clearTimeout(timerId);
    window.removeEventListener("focus", onWake);
    document.removeEventListener("visibilitychange", onWake);
    window.removeEventListener("pointerdown", markActivity);
    window.removeEventListener("keydown", markActivity);
  };
}

export function OrbitProvider({ children }: { children: React.ReactNode }) {
  const [baseNotes, setBaseNotes] = useState<VaultNote[]>([]);
  const [saveAnnouncement, setSaveAnnouncement] = useState("");
  const [saveFailure, setSaveFailure] = useState("");
  const [ready, setReady] = useState(false);
  const [webgl, setWebgl] = useState(false);
  const [skipped, setSkipped] = useState<SkipCounts | null>(null);
  const [loadError, setLoadError] = useState("");
  const [deletedNote, setDeletedNote] = useState<IndexedNote | null>(null);
  const revision = useRef<string | undefined>(undefined);
  const mutation = useRef(0);
  const saving = useRef(false);
  const draftContentRef = useRef("");
  const tabSessionIdRef = useRef<string>(WINDOW_SESSION_ID);
  const conflictDraftSessionRef = useRef<string | null>(null);
  const [pendingManualSave, setPendingManualSave] = useState(false);
  const [copying, setCopying] = useState(false);
  const [busy, setBusy] = useState(false);
  const writable = ready && (!disk || disk.writable);
  const storageLabel = !disk
    ? "Browser demo"
    : disk.demo
      ? "Disk demo"
      : writable
        ? "Local vault"
        : "Read-only";
  const [datasetScale, setDatasetScaleState] = useState<DatasetScale>("demo");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [preferences, setPreferences] =
    useState<OrbitPreferences>(DEFAULT_PREFERENCES);

  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<TopFolder | null>(null);
  const [hoveredNoteId, setHoveredNoteId] = useState<string | null>(null);
  const [focusedAnchorId, setFocusedAnchorId] = useState<string | null>(null);
  const [focusedFolder, setFocusedFolder] = useState<TopFolder | null>(null);

  const [viewHistory, setViewHistory] = useState<ViewHistoryEntry[]>([]);
  const [controlsHidden, setControlsHidden] = useState(false);
  const liveCameraPoseRef = useRef<CameraPose>({
    position: [0, 3.15, 21.8],
    target: [0, 0, 0],
  });
  const [focusTransitionSeq, setFocusTransitionSeq] = useState(0);
  const [cameraPresetSignal, setCameraPresetSignal] = useState<{
    seq: number;
    preset: SceneCameraPreset;
  }>({ seq: 0, preset: "tilted" });
  const [restorePoseSignal, setRestorePoseSignal] = useState<{
    seq: number;
    pose: CameraPose | null;
  }>({ seq: 0, pose: null });

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<EditorMode>("read");
  const [draftContent, setDraftContent] = useState("");
  const [openedNote, setOpenedNote] = useState<VaultNote | null>(null);
  const [activeConflict, setActiveConflict] = useState<VaultConflict | null>(
    null
  );
  const [recoveredDraft, setRecoveredDraft] = useState<DurableDraft | null>(
    null
  );
  const [recoveryChoices, setRecoveryChoices] = useState<DurableDraft[]>([]);
  const [draftLoadError, setDraftLoadError] = useState("");
  const [draftLookupSeq, setDraftLookupSeq] = useState(0);
  const [unsavedPrompt, setUnsavedPrompt] = useState<UnsavedPromptState | null>(
    null
  );

  const [searchOpen, setSearchOpen] = useState(false);
  const [newNoteOpen, setNewNoteOpen] = useState(false);
  const [newNotePrefillTitle, setNewNotePrefillTitle] = useState("");
  const [newNotePrefillFolder, setNewNotePrefillFolder] =
    useState<TopFolder>("Projects");
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [agentModalOpen, setAgentModalOpen] = useState(false);
  const [activeAgent, setActiveAgent] = useState<AgentId>("codex");
  const [agentInitialTask, setAgentInitialTask] = useState("");

  const [recenterSignal, setRecenterSignal] = useState(0);
  const [zoomDeltaSignal, setZoomDeltaSignal] = useState({ seq: 0, delta: 0 });
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const actionsRef = useRef<OrbitActionHandlers>(null!);
  const [actions] = useState(() => createStableOrbitActions(actionsRef));

  const showToast = (msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  };

  // Bind the browser session to a vault before requesting its settings.
  useEffect(() => {
    let mounted = true;
    (async () => {
      const snapshot = await disk?.snapshot();
      const loadedNotes =
        snapshot?.notes ?? (await defaultRepository.listNotes());
      if (!mounted) return;
      revision.current = snapshot?.revision;
      const [loadedFavs, loadedPrefs] = await Promise.all([
        defaultRepository.getFavorites(),
        defaultRepository.getPreferences(),
      ]);
      if (!mounted) return;
      setSkipped(snapshot?.skipped ? snapshot.skipReasons : null);
      setBaseNotes(loadedNotes);
      setFavorites(loadedFavs);

      // Check WebGL availability & narrow viewport fallback
      let webglSupported = true;
      try {
        const canvas = document.createElement("canvas");
        const gl = canvas.getContext("webgl2");
        webglSupported = Boolean(gl);
        gl?.getExtension("WEBGL_lose_context")?.loseContext();
      } catch {
        webglSupported = false;
      }

      setWebgl(webglSupported);
      const narrow = window.innerWidth < 900;
      const migratedPerf = migratePerformancePreferences(loadedPrefs);
      setPreferences({
        ...DEFAULT_PREFERENCES,
        ...loadedPrefs,
        ...migratedPerf,
        sidebarCollapsed: narrow || !!loadedPrefs.sidebarCollapsed,
        listViewFallback:
          narrow || !webglSupported || !!loadedPrefs.listViewFallback,
      });
      setReady(true);
    })().catch((error) => {
      if (mounted) setLoadError(errorMessage(error));
    });

    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(mq.matches);
    const onMqChange = (e: MediaQueryListEvent) =>
      setPrefersReducedMotion(e.matches);
    mq.addEventListener("change", onMqChange);

    const onVisChange = () => setIsTabHidden(document.hidden);
    onVisChange();
    document.addEventListener("visibilitychange", onVisChange);

    return () => {
      mounted = false;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      mq.removeEventListener("change", onMqChange);
      document.removeEventListener("visibilitychange", onVisChange);
    };
  }, []);

  const notes = useMemo(() => {
    if (datasetScale === "10000") return generateBenchmarkNotes(10000);
    if (datasetScale === "5000") return generateBenchmarkNotes(5000);
    if (datasetScale === "100") return generateBenchmarkNotes(100);
    if (datasetScale === "1000") return generateBenchmarkNotes(1000);
    return baseNotes;
  }, [baseNotes, datasetScale]);

  const previousIndex = useRef<VaultIndex | undefined>(undefined);
  const index = useMemo(
    () => updateVaultIndex(notes, previousIndex.current),
    [notes]
  );
  useLayoutEffect(() => {
    previousIndex.current = index;
  }, [index]);

  const visibleNotes = useMemo(() => {
    const hiddenSet = new Set(preferences.hiddenFolders);
    return index.notes.filter((note) => {
      if (hiddenSet.has(note.folder)) return false;
      if (!preferences.showOrphans && note.isOrphan) return false;
      return true;
    });
  }, [index.notes, preferences.hiddenFolders, preferences.showOrphans]);

  const selectedNote = useMemo(
    () =>
      selectedNoteId
        ? (index.notesById[selectedNoteId] ??
          (deletedNote?.id === selectedNoteId ? deletedNote : null))
        : null,
    [index.notesById, selectedNoteId, deletedNote]
  );

  const isDirty = useMemo(() => {
    if (!selectedNote || !drawerOpen) return false;
    return busy || !!activeConflict || draftContent !== selectedNote.rawContent;
  }, [activeConflict, busy, draftContent, drawerOpen, selectedNote]);

  const applySnapshot = useRef<(incoming: VaultNote[]) => void>(() => {});
  useLayoutEffect(() => {
    applySnapshot.current = (incoming) => {
      setBaseNotes((prev) => mergeNotes(prev, incoming));
      if (!selectedNote || datasetScale !== "demo") return;
      const next = incoming.find((note) => note.id === selectedNote.id);
      if (next && next.version === selectedNote.version && !deletedNote) return;
      const currentDraft = draftContentRef.current;
      if (isDirty && next?.rawContent !== currentDraft) {
        setDeletedNote(next ? null : selectedNote);
        setActiveConflict({
          noteId: selectedNote.id,
          localContent: currentDraft,
          externalContent: next?.rawContent ?? "",
          deleted: !next,
          detectedAt: new Date().toISOString(),
        });
      } else if (next) {
        setSaveFailure("");
        setDraftContent(next.rawContent);
        setOpenedNote(next);
        setActiveConflict(null);
        setDeletedNote(null);
      } else {
        setDrawerOpen(false);
        setOpenedNote(null);
        setSelectedNoteId(null);
        setFocusedAnchorId(null);
        actions.showToast("Note removed outside Orbit.");
      }
    };
  }, [
    selectedNote,
    datasetScale,
    isDirty,
    deletedNote,
    actions,
  ]);

  const drawerOpenRef = useRef(false);
  drawerOpenRef.current = drawerOpen;
  draftContentRef.current = draftContent;
  const profileRef = useRef<OrbitPreferences["performanceProfile"]>(
    preferences.performanceProfile
  );
  profileRef.current = preferences.performanceProfile;

  // Adaptive background vault polling: profile-aware cadence (Local AI backs off to 45s idle),
  // zero timers while tab is hidden, with immediate sync on window focus / visibility restore.
  useEffect(() => {
    if (!disk || !ready) return;
    return startVaultPolling({
      revision,
      mutation,
      saving,
      drawerOpenRef,
      profileRef,
      applySnapshot,
      setSkipped,
      setLoadError,
    });
  }, [ready]);

  useEffect(() => {
    if (!isDirty) setSaveFailure("");
  }, [isDirty]);

  // Durable in-progress draft checkpoint (independent of browser exit events):
  // Mirrors dirty text to localStorage + one atomic server draft slot so browser crashes,
  // refreshes, and oversized (>60 KiB) closes remain recoverable without spamming history.
  useEffect(() => {
    if (
      !isDirty ||
      !selectedNoteId ||
      !disk ||
      !writable ||
      datasetScale !== "demo"
    )
      return;

    const noteId = selectedNoteId;
    const content = draftContent;
    const baseVersion = openedNote?.version;
    const vaultKey = disk.getVaultKey();
    const sessionId = tabSessionIdRef.current;
    const isLarge = content.length > 55_000;

    const persistCheckpoint = () => {
      writeLocalDraft(vaultKey, {
        id: noteId,
        sessionId,
        rawContent: content,
        baseVersion,
        savedAt: new Date().toISOString(),
        source: "browser",
      });
      void disk.saveDraft(noteId, content, baseVersion, sessionId).catch(() => {
        // Best-effort durable checkpoint; local shadow remains intact.
      });
    };

    if (isLarge) {
      persistCheckpoint();
      return;
    }

    const timer = window.setTimeout(persistCheckpoint, 400);
    return () => window.clearTimeout(timer);
  }, [
    isDirty,
    selectedNoteId,
    draftContent,
    openedNote?.version,
    writable,
    datasetScale,
  ]);

  // Register exit rescue BEFORE useUnsavedWarning so oversized fetch/localShadow dispatches
  // before the leave-confirmation dialog returns and potentially tears down the renderer.
  useLayoutEffect(() => {
    if (
      !isDirty ||
      !selectedNoteId ||
      !disk ||
      !writable ||
      datasetScale !== "demo"
    )
      return;
    const vaultKey = disk.getVaultKey();
    const sessionId = tabSessionIdRef.current;
    const rescue = (event: Event) => {
      const latestDraft = draftContentRef.current;
      writeLocalDraft(vaultKey, {
        id: selectedNoteId,
        sessionId,
        rawContent: latestDraft,
        baseVersion: openedNote?.version,
        savedAt: new Date().toISOString(),
        source: "browser",
      });
      void disk
        .rescue(selectedNoteId, latestDraft, event.type, sessionId)
        .catch((error) => actions.showToast(errorMessage(error)));
    };
    window.addEventListener("beforeunload", rescue);
    window.addEventListener("pagehide", rescue);
    return () => {
      window.removeEventListener("beforeunload", rescue);
      window.removeEventListener("pagehide", rescue);
    };
  }, [
    isDirty,
    selectedNoteId,
    openedNote?.version,
    writable,
    datasetScale,
    actions,
  ]);
  useUnsavedWarning(isDirty);

  // Check for durable per-session crash/refresh drafts whenever opening a clean note.
  // Never silently hide unreadable drafts as nonexistent.
  useEffect(() => {
    if (!drawerOpen || !selectedNote || datasetScale !== "demo" || !disk) {
      setRecoveredDraft(null);
      setRecoveryChoices([]);
      setDraftLoadError("");
      return;
    }
    if (isDirty || activeConflict) return;

    let cancelled = false;
    const noteId = selectedNote.id;
    const diskContent = selectedNote.rawContent;
    const vaultKey = disk.getVaultKey();
    const ownSessionId = tabSessionIdRef.current;

    (async () => {
      const localLookup = readLocalDraftsForNote(vaultKey, noteId);
      let serverDrafts: DurableDraft[] = [];
      let serverUnreadable = 0;
      let fetchError = "";

      try {
        const res = await disk.listDrafts(noteId);
        serverDrafts = res.drafts;
        serverUnreadable = res.unreadableCount;
      } catch (error) {
        fetchError = errorMessage(error);
      }
      if (cancelled) return;

      const totalUnreadable = serverUnreadable + localLookup.unreadableCount;
      if (fetchError) {
        setDraftLoadError(
          `Could not check unsaved drafts: ${fetchError}`
        );
      } else if (totalUnreadable > 0) {
        setDraftLoadError(
          `Found ${totalUnreadable} unreadable unsaved draft file(s) for this note. Inspect Orbit's drafts folder before making changes.`
        );
      } else {
        setDraftLoadError("");
      }

      // Deduplicate by sessionId (preferring server disk draft over browser shadow for same session)
      const bySession = new Map<string, DurableDraft>();
      for (const d of localLookup.drafts) {
        if (d.rawContent === diskContent) {
          if (writable && d.sessionId === ownSessionId) {
            clearLocalDraft(vaultKey, ownSessionId, noteId);
          }
          continue;
        }
        bySession.set(d.sessionId, d);
      }
      for (const d of serverDrafts) {
        if (d.rawContent === diskContent) continue;
        const existing = bySession.get(d.sessionId);
        if (!existing || d.savedAt >= existing.savedAt) {
          bySession.set(d.sessionId, d);
        }
      }

      const candidates = Array.from(bySession.values());
      if (candidates.length === 0) {
        setRecoveredDraft(null);
        setRecoveryChoices([]);
        return;
      }
      // Prefer this window's own session draft first, then newest across sessions
      candidates.sort((a, b) => {
        if (a.sessionId === ownSessionId && b.sessionId !== ownSessionId)
          return -1;
        if (b.sessionId === ownSessionId && a.sessionId !== ownSessionId)
          return 1;
        return b.savedAt.localeCompare(a.savedAt);
      });
      setRecoveryChoices(candidates);
      setRecoveredDraft(candidates[0]);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    drawerOpen,
    selectedNote,
    datasetScale,
    isDirty,
    activeConflict,
    writable,
    draftLookupSeq,
  ]);

  // Direct 1st-degree and optional 2nd-degree neighborhood sets
  const { directNeighborIds, focusedNeighborIds } = useMemo(() => {
    const anchor = focusedAnchorId ?? selectedNoteId;
    const directSet = new Set<string>();
    const allSet = new Set<string>();
    if (!anchor || !index.notesById[anchor]) {
      return { directNeighborIds: directSet, focusedNeighborIds: allSet };
    }

    allSet.add(anchor);

    const getDirect = (id: string) => {
      const n = index.notesById[id];
      if (!n) return [];
      const direct: string[] = [];
      for (const out of n.outgoingLinks) {
        if (
          (out.status === "resolved" || out.status === "missing-heading") &&
          out.targetId
        ) {
          direct.push(out.targetId);
        }
      }
      for (const inc of n.backlinks) {
        direct.push(inc.sourceId);
      }
      return direct;
    };

    for (const d1 of getDirect(anchor)) {
      if (d1 !== anchor) {
        directSet.add(d1);
        allSet.add(d1);
      }
    }

    if (preferences.neighborDepth === 2) {
      for (const n1 of directSet) {
        for (const d2 of getDirect(n1)) {
          allSet.add(d2);
        }
      }
    }

    return { directNeighborIds: directSet, focusedNeighborIds: allSet };
  }, [
    focusedAnchorId,
    index.notesById,
    preferences.neighborDepth,
    selectedNoteId,
  ]);

  const captureHistoryEntry = (): ViewHistoryEntry => {
    return {
      mapMode: preferences.mapMode,
      selectedNoteId,
      selectedFolder,
      focusedAnchorId,
      focusedFolder,
      cameraPose: {
        position: [...liveCameraPoseRef.current.position],
        target: [...liveCameraPoseRef.current.target],
      },
      neighborDepth: preferences.neighborDepth,
      hiddenFolders: [...preferences.hiddenFolders],
      showOrphans: preferences.showOrphans,
      showUnresolved: preferences.showUnresolved,
    };
  };

  const guardUnsavedChanges = (actionLabel: string, proceed: () => void) => {
    if (saving.current) {
      showToast("Saving… Try again in a moment.");
      return;
    }
    if (!isDirty) {
      proceed();
      return;
    }
    setUnsavedPrompt({
      pendingActionLabel: actionLabel,
      proceed: () => {
        if (saving.current) return;
        setUnsavedPrompt(null);
        proceed();
      },
    });
  };

  const dismissUnsavedPrompt = () => {
    setUnsavedPrompt(null);
  };

  const discardAndContinue = () => {
    if (!unsavedPrompt || saving.current) return;
    setSaveFailure("");
    setActiveConflict(null);
    setRecoveredDraft(null);
    setDeletedNote(null);
    if (selectedNoteId && writable) {
      const ownSessionId = tabSessionIdRef.current;
      clearLocalDraft(disk?.getVaultKey(), ownSessionId, selectedNoteId);
      if (disk && datasetScale === "demo") {
        void disk.clearDraft(selectedNoteId, ownSessionId).catch(() => {});
        if (
          conflictDraftSessionRef.current &&
          conflictDraftSessionRef.current !== ownSessionId
        ) {
          clearLocalDraft(
            disk.getVaultKey(),
            conflictDraftSessionRef.current,
            selectedNoteId
          );
          void disk
            .clearDraft(selectedNoteId, conflictDraftSessionRef.current)
            .catch(() => {});
        }
      }
    }
    conflictDraftSessionRef.current = null;
    if (deletedNote) {
      setDrawerOpen(false);
      setSelectedNoteId(null);
    } else if (selectedNote) {
      setOpenedNote(selectedNote);
      setDraftContent(selectedNote.rawContent);
    }
    unsavedPrompt.proceed();
  };

  const applySelectAndSyncEditor = (
    id: string | null,
    openDrawerFlag: boolean,
    mode?: EditorMode,
    freshNoteOverride?: VaultNote
  ) => {
    setSaveFailure("");
    setSelectedNoteId(id);
    if (id) setSelectedFolder(null);
    setDeletedNote(null);
    setActiveConflict(null);
    setRecoveredDraft(null);
    setDraftLoadError("");
    conflictDraftSessionRef.current = null;
    if (!id) {
      setDrawerOpen(false);
      return;
    }
    const note = freshNoteOverride ?? previousIndex.current?.notesById[id];
    if (!note) {
      setSelectedNoteId(null);
      setDrawerOpen(false);
      showToast("Note no longer available.");
      return;
    }
    setDraftContent(note.rawContent);
    setOpenedNote(note);
    if (openDrawerFlag) {
      setDrawerOpen(true);
      if (mode) setEditorMode(mode);
    }
  };

  /** Single-click selects and updates inspector WITHOUT moving camera */
  const selectStar = (id: string | null, opts?: { openDrawer?: boolean }) => {
    if (id === selectedNoteId && !opts?.openDrawer) return;
    guardUnsavedChanges("switch notes", () => {
      if (!id) {
        setSelectedFolder(null);
        // Clicking empty space clears inspector selection without jarring camera jump
      }
      applySelectAndSyncEditor(id, Boolean(opts?.openDrawer));
    });
  };

  /** Selects a folder constellation in list + scene + inspector without unsolicited zoom */
  const selectFolder = (folder: TopFolder | null) => {
    if (folder === null && selectedFolder === null && !selectedNoteId) return;
    guardUnsavedChanges("select folder", () => {
      setSelectedNoteId(null);
      setDrawerOpen(false);
      setSelectedFolder((prev) => (prev === folder ? null : folder));
    });
  };

  const pendingPrefs = useRef<Partial<OrbitPreferences>>({});
  const updatePreferences = (patch: Partial<OrbitPreferences>) => {
    if (!webgl && patch.listViewFallback === false) {
      showToast("WebGL 2 unavailable. Using List view.");
      return;
    }
    const normalized = normalizePerformancePatch(patch);
    setPreferences((prev) => ({ ...prev, ...normalized }));
    Object.assign(pendingPrefs.current, normalized);
  };

  /** Focuses a note (moves camera smoothly in ~720ms & pushes exact previous state onto Back stack) */
  const focusNote = (id: string) => {
    if (!previousIndex.current?.notesById[id]) return;
    guardUnsavedChanges("focus note", () => {
      const snap = captureHistoryEntry();
      // If leaving a previously focused anchor (e.g. NovaChat -> preview WebSockets -> Focus WebSockets),
      // preserve that focused anchor as the selected inspector subject on Back!
      if (snap.focusedAnchorId && snap.focusedAnchorId !== id) {
        snap.selectedNoteId = snap.focusedAnchorId;
      }
      setViewHistory((prev) => pushViewHistory(prev, snap));
      setFocusedFolder(null);
      setFocusedAnchorId(id);
      applySelectAndSyncEditor(id, false);
      setFocusTransitionSeq((s) => s + 1);
    });
  };

  /** Focuses a folder constellation (moves camera closer & pushes previous state onto Back stack) */
  const focusFolder = (folder: TopFolder) => {
    guardUnsavedChanges("focus folder", () => {
      const snap = captureHistoryEntry();
      setViewHistory((prev) => pushViewHistory(prev, snap));
      setSelectedNoteId(null);
      setDrawerOpen(false);
      setSelectedFolder(folder);
      setFocusedAnchorId(null);
      setFocusedFolder(folder);
      setFocusTransitionSeq((s) => s + 1);
    });
  };

  const toggleFocusOnNote = (id: string | null) => {
    if (!id) {
      setFocusedAnchorId(null);
      setFocusedFolder(null);
      return;
    }
    if (focusedAnchorId === id) {
      // Re-focusing or unfocusing: unfocus back to overview without losing selection
      setFocusedAnchorId(null);
    } else {
      focusNote(id);
    }
  };

  /** Restores exact previous node, mode, filters, and 3D camera pose */
  const goBackView = () => {
    if (viewHistory.length === 0) return;
    guardUnsavedChanges("go back", () => {
      const { entry: target, remaining } = popViewHistory(viewHistory);
      if (!target) return;
      setViewHistory(remaining);

      updatePreferences({
        mapMode: target.mapMode,
        neighborDepth: target.neighborDepth,
        hiddenFolders: target.hiddenFolders,
        showOrphans: target.showOrphans,
        showUnresolved: target.showUnresolved,
        listViewFallback: false,
      });

      setFocusedAnchorId(target.focusedAnchorId);
      setFocusedFolder(target.focusedFolder);
      if (target.selectedNoteId) {
        applySelectAndSyncEditor(target.selectedNoteId, false);
      } else {
        setSelectedNoteId(null);
        setDrawerOpen(false);
        setSelectedFolder(target.selectedFolder);
      }
      setRestorePoseSignal((prev) => ({
        seq: prev.seq + 1,
        pose: target.cameraPose,
      }));
    });
  };

  const returnToOverview = () => {
    setFocusedAnchorId(null);
    setFocusedFolder(null);
    setRecenterSignal((s) => s + 1);
  };

  const applyCameraPreset = (preset: SceneCameraPreset) => {
    setFocusedAnchorId(null);
    setFocusedFolder(null);
    setCameraPresetSignal((prev) => ({ seq: prev.seq + 1, preset }));
  };

  const openNoteInDrawer = (
    id: string,
    mode?: EditorMode,
    freshNoteOverride?: VaultNote,
    line?: number
  ) => {
    function jumpToLine() {
      if (!line) return;
      requestAnimationFrame(() => {
        const editor = document.querySelector<HTMLTextAreaElement>("#orbit-markdown-editor");
        if (editor?.dataset.note !== id) return;
        const lines = editor.value.split("\n");
        const start = lines.slice(0, line - 1).join("\n").length + Number(line > 1);
        editor.focus();
        editor.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
        editor.scrollTop = (line - 1) * parseFloat(getComputedStyle(editor).lineHeight);
      });
    }
    if (id === selectedNoteId && drawerOpen && !freshNoteOverride) {
      if (mode) setEditorMode(mode);
      jumpToLine();
      return;
    }
    guardUnsavedChanges("open another note", () => {
      applySelectAndSyncEditor(id, true, mode ?? "read", freshNoteOverride);
      jumpToLine();
    });
  };

  const closeDrawer = () => {
    guardUnsavedChanges("close the editor", () => {
      setDrawerOpen(false);
      setActiveConflict(null);
      if (deletedNote) {
        setDeletedNote(null);
        setSelectedNoteId(null);
      }
    });
  };

  const rememberNote = (note: VaultNote) => {
    mutation.current++;
    revision.current = undefined;
    setBaseNotes((prev) =>
      prev.some((n) => n.id === note.id)
        ? prev.map((n) => (n.id === note.id ? note : n))
        : [...prev, note]
    );
  };

  const saveActiveNote = async (): Promise<boolean> => {
    if (
      !selectedNote ||
      activeConflict ||
      !writable ||
      datasetScale !== "demo"
    )
      return false;
    if (saving.current) {
      setPendingManualSave(true);
      return false;
    }
    if (!isDirty) return true;
    saving.current = true;
    setPendingManualSave(false);
    setBusy(true);
    const contentToSave = draftContentRef.current;
    const ownSessionId = tabSessionIdRef.current;
    try {
      setSaveAnnouncement("");
      const res = await defaultRepository.saveNote({
        id: selectedNote.id,
        title: selectedNote.title,
        folder: selectedNote.folder,
        subfolder: selectedNote.subfolder,
        rawContent: contentToSave,
        expectedUpdatedAt: openedNote?.updatedAt,
        expectedVersion: openedNote?.version,
        sessionId: ownSessionId,
      });
      setSaveFailure("");
      if (res.note) {
        rememberNote(res.note);
      }
      if (res.conflict) {
        if (res.conflict.deleted) setDeletedNote(selectedNote);
        setActiveConflict(res.conflict);
        return false;
      }
      if (res.note) {
        setOpenedNote(res.note);
        if (draftContentRef.current === res.note.rawContent) {
          setSaveAnnouncement("Note saved");
          clearLocalDraft(disk?.getVaultKey(), ownSessionId, selectedNote.id);
          const restoredSession = conflictDraftSessionRef.current;
          if (restoredSession && restoredSession !== ownSessionId) {
            clearLocalDraft(
              disk?.getVaultKey(),
              restoredSession,
              selectedNote.id
            );
            if (disk && datasetScale === "demo") {
              void disk
                .clearDraft(selectedNote.id, restoredSession)
                .catch(() => {});
            }
          }
          conflictDraftSessionRef.current = null;
          setRecoveredDraft((prev) =>
            prev?.sessionId === ownSessionId ||
            prev?.sessionId === restoredSession
              ? null
              : prev
          );
        }
      }
      return true;
    } catch (error) {
      setSaveFailure(errorMessage(error));
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  // If the user pressed Cmd+S while an earlier save was in flight, flush the latest
  // draft immediately after state updates with the fresh note version.
  useEffect(() => {
    if (
      !pendingManualSave ||
      busy ||
      !isDirty ||
      activeConflict ||
      saveFailure ||
      !writable ||
      datasetScale !== "demo"
    )
      return;
    setPendingManualSave(false);
    void actions.saveActiveNote();
  }, [
    pendingManualSave,
    busy,
    isDirty,
    activeConflict,
    saveFailure,
    writable,
    datasetScale,
    actions,
  ]);

  useEffect(() => {
    if (
      !disk ||
      !isDirty ||
      saveFailure ||
      busy ||
      newNoteOpen ||
      activeConflict ||
      unsavedPrompt ||
      !writable ||
      datasetScale !== "demo"
    )
      return;
    const timeout = window.setTimeout(
      () => void actions.saveActiveNote(),
      disk.demo ? 900 : 2600
    );
    return () => window.clearTimeout(timeout);
  }, [
    activeConflict,
    busy,
    saveFailure,
    datasetScale,
    isDirty,
    newNoteOpen,
    openedNote,
    selectedNoteId,
    actions,
    unsavedPrompt,
    writable,
  ]);

  const saveConflictAsCopy = async () => {
    if (!selectedNote || !activeConflict || saving.current) return;
    saving.current = true;
    setCopying(true);
    try {
      const { note } = await defaultRepository.saveNote({
        title: makeClientSafeCopyTitle(selectedNote.title, " (Orbit copy)"),
        folder: selectedNote.folder,
        subfolder: selectedNote.subfolder,
        rawContent: draftContentRef.current,
      });
      if (!note) throw new Error("Could not create conflict copy.");
      const ownSessionId = tabSessionIdRef.current;
      clearLocalDraft(disk?.getVaultKey(), ownSessionId, selectedNote.id);
      if (disk && writable && datasetScale === "demo") {
        void disk.clearDraft(selectedNote.id, ownSessionId).catch(() => {});
        if (
          conflictDraftSessionRef.current &&
          conflictDraftSessionRef.current !== ownSessionId
        ) {
          clearLocalDraft(
            disk.getVaultKey(),
            conflictDraftSessionRef.current,
            selectedNote.id
          );
          void disk
            .clearDraft(selectedNote.id, conflictDraftSessionRef.current)
            .catch(() => {});
        }
      }
      conflictDraftSessionRef.current = null;
      rememberNote(note);
      applySelectAndSyncEditor(note.id, true, "edit", note);
      showToast(`Saved copy · ${note.title}`);
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      saving.current = false;
      setCopying(false);
    }
  };

  const acceptExternalConflict = () => {
    if (
      !activeConflict ||
      saving.current ||
      !window.confirm("Discard your local edits and load the disk version?")
    )
      return;
    if (writable) {
      const ownSessionId = tabSessionIdRef.current;
      clearLocalDraft(disk?.getVaultKey(), ownSessionId, activeConflict.noteId);
      if (disk && datasetScale === "demo") {
        void disk
          .clearDraft(activeConflict.noteId, ownSessionId)
          .catch(() => {});
        if (
          conflictDraftSessionRef.current &&
          conflictDraftSessionRef.current !== ownSessionId
        ) {
          clearLocalDraft(
            disk.getVaultKey(),
            conflictDraftSessionRef.current,
            activeConflict.noteId
          );
          void disk
            .clearDraft(activeConflict.noteId, conflictDraftSessionRef.current)
            .catch(() => {});
        }
      }
    }
    conflictDraftSessionRef.current = null;
    applySelectAndSyncEditor(
      activeConflict.deleted ? null : activeConflict.noteId,
      true,
      "read"
    );
  };

  const recoveredDraftStale = useMemo(() => {
    if (!recoveredDraft || !selectedNote) return false;
    if (!recoveredDraft.baseVersion || !selectedNote.version) return true;
    return recoveredDraft.baseVersion !== selectedNote.version;
  }, [recoveredDraft, selectedNote]);

  const restoreRecoveredDraft = () => {
    if (!recoveredDraft || !selectedNote || !writable) return;
    const isStale =
      !recoveredDraft.baseVersion ||
      !selectedNote.version ||
      recoveredDraft.baseVersion !== selectedNote.version;
    setDraftContent(recoveredDraft.rawContent);
    setEditorMode("edit");
    conflictDraftSessionRef.current = recoveredDraft.sessionId;
    if (isStale) {
      // Never allow a stale draft to overwrite newer disk content automatically.
      // Enter explicit conflict mode so autosave is paused and the user must choose
      // "Save as copy" or "Load external".
      setActiveConflict({
        noteId: selectedNote.id,
        localContent: recoveredDraft.rawContent,
        externalContent: selectedNote.rawContent,
        detectedAt: new Date().toISOString(),
      });
      setRecoveredDraft(null);
      showToast(
        "Disk note changed after this draft. Save as copy to keep both versions."
      );
      return;
    }
    setRecoveredDraft(null);
    showToast("Restored unsaved draft into editor.");
  };

  const saveRecoveredDraftAsCopy = async () => {
    if (!selectedNote || !recoveredDraft || saving.current || !writable) return;
    saving.current = true;
    setCopying(true);
    try {
      const { note } = await defaultRepository.saveNote({
        title: makeClientSafeCopyTitle(selectedNote.title, " (recovered)"),
        folder: selectedNote.folder,
        subfolder: selectedNote.subfolder,
        rawContent: recoveredDraft.rawContent,
      });
      if (!note) throw new Error("Could not save recovered draft copy.");
      clearLocalDraft(
        disk?.getVaultKey(),
        recoveredDraft.sessionId,
        selectedNote.id
      );
      if (disk && datasetScale === "demo") {
        await disk
          .clearDraft(selectedNote.id, recoveredDraft.sessionId)
          .catch(() => {});
      }
      setRecoveredDraft(null);
      rememberNote(note);
      applySelectAndSyncEditor(note.id, true, "read", note);
      showToast(`Saved recovered draft as ${note.path}`);
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      saving.current = false;
      setCopying(false);
    }
  };

  const discardRecoveredDraft = async () => {
    if (!recoveredDraft) return;
    if (!writable) {
      showToast("Read-only mode cannot discard recovery data.");
      return;
    }
    const { id: noteId, sessionId } = recoveredDraft;
    clearLocalDraft(disk?.getVaultKey(), sessionId, noteId);
    if (disk && datasetScale === "demo") {
      await disk.clearDraft(noteId, sessionId).catch(() => {});
    }
    setRecoveredDraft(null);
    setDraftLookupSeq((s) => s + 1);
    showToast("Discarded unsaved draft.");
  };

  const registerRecoveredNote = (note: VaultNote) => {
    rememberNote(note);
  };

  const toggleFavorite = async (id: string) => {
    if (datasetScale !== "demo") return;
    try {
      const next = await defaultRepository.toggleFavorite(id);
      setFavorites(next);
      showToast(
        next.includes(id) ? "Added to Starred" : "Removed from Starred"
      );
    } catch (error) {
      showToast(errorMessage(error));
    }
  };

  useEffect(() => {
    if (!ready || !Object.keys(pendingPrefs.current).length) return;
    return schedulePreferenceFlush(pendingPrefs, actions.showToast);
  }, [preferences, ready, actions]);

  useEffect(() => {
    if (
      !drawerOpen ||
      !selectedNoteId ||
      datasetScale !== "demo" ||
      preferences.recentNotes[0] === selectedNoteId
    )
      return;
    actions.updatePreferences({
      recentNotes: [
        selectedNoteId,
        ...preferences.recentNotes.filter((id) => id !== selectedNoteId),
      ].slice(0, 8),
    });
  }, [
    drawerOpen,
    selectedNoteId,
    datasetScale,
    preferences.recentNotes,
    actions,
  ]);

  /** Keeps selectedNoteId intact across mode transitions */
  const setMapMode = (mode: MapMode) => {
    setFocusedFolder(null);
    updatePreferences({ mapMode: mode, listViewFallback: false });
  };

  const setDatasetScale = (scale: DatasetScale) => {
    guardUnsavedChanges("switch benchmark dataset", () => {
      setDatasetScaleState(scale);
      setActiveConflict(null);
      setDeletedNote(null);
      setSelectedNoteId(null);
      setSelectedFolder(null);
      setFocusedAnchorId(null);
      setFocusedFolder(null);
      setViewHistory([]);
      setDrawerOpen(false);
      showToast(
        scale === "demo"
          ? "Loaded vault"
          : `Loaded ${scale}-note M1 Pro performance benchmark`
      );
    });
  };

  const openTodayNote = async () => {
    const date = getLocalTodayDateString();
    const { journalFolder, dailyTemplate } = preferences;
    const todayPath = journalFolder === "/" ? `${date}.md` : `${journalFolder}/${date}.md`;
    if (
      selectedNoteId === todayPath &&
      drawerOpen &&
      datasetScale === "demo"
    ) {
      setEditorMode(writable ? "edit" : "read");
      return;
    }
    guardUnsavedChanges("open Today", async () => {
      try {
        saving.current = true;
        setCopying(true);
        const existing =
          disk && writable
            ? null
            : await defaultRepository.getNote(todayPath);
        const note =
          existing ??
          (
            await defaultRepository.saveNote({
              title: date,
              folder: journalFolder,
              openExisting: true,
              rawContent: buildDailyNoteTemplate(date, !disk || disk.demo, dailyTemplate),
            })
          ).note;
        if (!note) throw new Error("Could not open daily note.");
        setDatasetScaleState("demo");
        rememberNote(note);
        applySelectAndSyncEditor(
          note.id,
          true,
          writable ? "edit" : "read",
          note
        );
      } catch (error) {
        showToast(errorMessage(error));
      } finally {
        saving.current = false;
        setCopying(false);
      }
    });
  };

  const createNewNote = async (input: {
    title: string;
    folder: TopFolder;
    tags: string[];
    body: string;
    openExisting?: boolean;
  }): Promise<VaultNote> => {
    const today = getLocalTodayDateString();
    const tags = input.tags
      .map((t) => t.trim().replace(/^#/, ""))
      .filter(Boolean);
    const rawContent = `---
tags: ${JSON.stringify(tags)}
created: ${today}
updated: ${today}
---

# ${input.title.trim()}

${input.body}
`;
    const { note } = await defaultRepository.saveNote({
      title: input.title,
      folder: input.folder,
      openExisting: input.openExisting,
      rawContent,
    });
    if (!note) throw new Error("Could not create note.");
    setDatasetScaleState("demo");
    rememberNote(note);
    applySelectAndSyncEditor(note.id, true, "edit", note);
    setNewNoteOpen(false);
    showToast(`${input.openExisting ? "Opened" : "Created"} ${note.path}`);
    return note;
  };

  const openNewNoteModal = (
    prefillTitle = "",
    folder: TopFolder = "Projects"
  ) => {
    if (!writable) {
      showToast("This vault is read-only.");
      return;
    }
    guardUnsavedChanges("create a new note", () => {
      setNewNotePrefillTitle(prefillTitle);
      setNewNotePrefillFolder(folder);
      setNewNoteOpen(true);
    });
  };

  const closeNewNoteModal = () => {
    setNewNoteOpen(false);
  };

  const openAgentModal = (
    agent?: AgentId,
    noteId?: string,
    presetTask?: string
  ) => {
    if (agent) setActiveAgent(agent);
    if (noteId && noteId !== selectedNoteId) return;
    setAgentInitialTask(presetTask ?? "");
    setAgentModalOpen(true);
  };

  const closeAgentModal = () => {
    setAgentModalOpen(false);
  };

  const saveAgentDraft = async (input: CreateDraftInput): Promise<VaultNote> => {
    if (datasetScale !== "demo")
      throw new Error("Switch back to your vault to save drafts.");
    const created = await defaultRepository.createLinkedDraft(input);
    rememberNote(created);
    showToast(`Saved linked draft: ${created.path}`);
    return created;
  };

  const triggerRecenter = () => {
    setRecenterSignal((s) => s + 1);
  };

  const triggerZoom = (delta: number) => {
    setZoomDeltaSignal((prev) => ({ seq: prev.seq + 1, delta }));
  };

  const resetDemoVault = async () => {
    if (defaultRepository.kind !== "demo") return;
    const fresh = await defaultRepository.resetDemoVault!();
    const freshFavs = await defaultRepository.getFavorites();
    setDatasetScaleState("demo");
    setBaseNotes(fresh);
    setFavorites(freshFavs);
    setSelectedNoteId(null);
    setSelectedFolder(null);
    setFocusedAnchorId(null);
    setFocusedFolder(null);
    setViewHistory([]);
    setDrawerOpen(false);
    setDraftContent("");
    setUnsavedPrompt(null);
    setActiveConflict(null);
    showToast("Reset Demo Vault to initial 22 sample notes");
  };

  const simulateExternalEdit = async () => {
    if (!selectedNote) {
      showToast("Open a note first to test external Obsidian edit detection");
      return;
    }
    if (defaultRepository.kind !== "demo") return;
    const updated = await defaultRepository.simulateExternalObsidianEdit!(
      selectedNote.id
    );
    if (!updated) return;
    const list = await defaultRepository.listNotes();
    setBaseNotes(list);

    if (draftContentRef.current !== selectedNote.rawContent) {
      setActiveConflict({
        noteId: selectedNote.id,
        localContent: draftContentRef.current,
        externalContent: updated.rawContent,
        detectedAt: new Date().toISOString(),
      });
      showToast("External Obsidian edit detected while editing");
    } else {
      setDraftContent(updated.rawContent);
      setOpenedNote(updated);
      showToast("Reloaded note after simulated external Obsidian edit");
    }
  };

  // Global keyboard shortcuts & top-most Escape / H-hide controls contract
  const handleKeyDown = (e: KeyboardEvent) => {
    if (!ready) return;
    const openDialog = document.querySelector("dialog[open]");
    if (openDialog && !(searchOpen && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) {
      return;
    }

    const targetEl = e.target as HTMLElement | null;
    const isTextInput =
      targetEl?.tagName === "INPUT" &&
      !["checkbox", "radio", "range", "button", "submit", "reset"].includes(
        (targetEl as HTMLInputElement).type
      );
    const isTypingTarget = Boolean(
      targetEl &&
        (isTextInput ||
          targetEl.tagName === "TEXTAREA" ||
          targetEl.tagName === "SELECT" ||
          targetEl.isContentEditable)
    );

    const meta = e.metaKey || e.ctrlKey;
    if (meta && e.key.toLowerCase() === "k") {
      e.preventDefault();
      setSearchOpen((prev) => !prev);
      return;
    }
    if (meta && e.key.toLowerCase() === "b") {
      e.preventDefault();
      setControlsHidden(false);
      updatePreferences({ sidebarCollapsed: !preferences.sidebarCollapsed });
      return;
    }
    if (meta && e.key.toLowerCase() === "s" && drawerOpen) {
      e.preventDefault();
      void saveActiveNote();
      return;
    }
    if (meta && e.shiftKey && e.key.toLowerCase() === "d") {
      e.preventDefault();
      void openTodayNote();
      return;
    }
    if (
      meta &&
      e.altKey &&
      (e.code === "KeyN" || e.key.toLowerCase() === "n")
    ) {
      e.preventDefault();
      openNewNoteModal();
      return;
    }

    if (isTypingTarget) return;

    // Escape closes topmost overlay first without overriding unsaved-change protection
    if (e.key === "Escape") {
      if (customizeOpen) {
        e.preventDefault();
        setCustomizeOpen(false);
      } else if (drawerOpen) {
        e.preventDefault();
        closeDrawer();
      } else if (controlsHidden) {
        e.preventDefault();
        setControlsHidden(false);
      } else if (selectedNoteId || selectedFolder) {
        e.preventDefault();
        selectStar(null);
        setSelectedFolder(null);
      }
      return;
    }

    // 'H' toggles minimal controls visibility when canvas/workspace has focus
    if (!meta && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "h" && !drawerOpen) {
      e.preventDefault();
      setControlsHidden((prev) => !prev);
    }
  };

  actionsRef.current = {
    showToast,
    dismissUnsavedPrompt,
    discardAndContinue,
    selectStar,
    selectFolder,
    updatePreferences,
    focusNote,
    focusFolder,
    toggleFocusOnNote,
    goBackView,
    returnToOverview,
    applyCameraPreset,
    openNoteInDrawer,
    closeDrawer,
    saveActiveNote,
    saveConflictAsCopy,
    acceptExternalConflict,
    restoreRecoveredDraft,
    saveRecoveredDraftAsCopy,
    discardRecoveredDraft,
    registerRecoveredNote,
    toggleFavorite,
    setMapMode,
    setDatasetScale,
    openTodayNote,
    createNewNote,
    openNewNoteModal,
    closeNewNoteModal,
    openAgentModal,
    closeAgentModal,
    saveAgentDraft,
    triggerRecenter,
    triggerZoom,
    resetDemoVault,
    simulateExternalEdit,
    handleKeyDown,
  };

  useEffect(() => bindGlobalKeydown(actionsRef), []);

  const effectiveMotionPaused =
    preferences.paused || prefersReducedMotion || isTabHidden;

  const value = useMemo<OrbitContextValue>(
    () => ({
      storageLabel,
      writable,
      webgl,
      copying,
      busy,
      notes,
      index,
      visibleNotes,
      favorites,
      preferences,
      datasetScale,
      selectedNoteId,
      selectedNote,
      selectedFolder,
      hoveredNoteId,
      focusedAnchorId,
      focusedFolder,
      focusedNeighborIds,
      directNeighborIds,
      canGoBack: viewHistory.length > 0,
      viewHistoryCount: viewHistory.length,
      controlsHidden,
      liveCameraPoseRef,
      focusTransitionSeq,
      cameraPresetSignal,
      restorePoseSignal,
      drawerOpen,
      editorMode,
      isDirty,
      activeConflict,
      lastSavedText: openedNote?.rawContent,
      recoveredDraft,
      recoveryChoices,
      selectCheckpoint: setRecoveredDraft,
      recoveredDraftStale,
      draftLoadError,
      unsavedPrompt,
      searchOpen,
      newNoteOpen,
      newNotePrefillTitle,
      newNotePrefillFolder,
      customizeOpen,
      settingsOpen,
      agentModalOpen,
      activeAgent,
      agentInitialTask,
      recenterSignal,
      zoomDeltaSignal,
      prefersReducedMotion,
      isTabHidden,
      effectiveMotionPaused,
      toastMessage,
      setHoveredNoteId,
      setControlsHidden,
      setEditorMode,
      setDraftContent,
      setSearchOpen,
      setCustomizeOpen,
      setSettingsOpen,
      setActiveAgent,
      ...actions,
    }),
    [
      storageLabel,
      writable,
      webgl,
      copying,
      busy,
      activeAgent,
      openedNote,
      activeConflict,
      recoveredDraft,
      recoveryChoices,
      recoveredDraftStale,
      draftLoadError,
      agentInitialTask,
      agentModalOpen,
      cameraPresetSignal,
      controlsHidden,
      customizeOpen,
      datasetScale,
      directNeighborIds,
      drawerOpen,
      editorMode,
      effectiveMotionPaused,
      favorites,
      focusTransitionSeq,
      focusedAnchorId,
      focusedFolder,
      focusedNeighborIds,
      hoveredNoteId,
      index,
      isDirty,
      isTabHidden,
      newNoteOpen,
      newNotePrefillFolder,
      newNotePrefillTitle,
      notes,
      preferences,
      prefersReducedMotion,
      recenterSignal,
      restorePoseSignal,
      searchOpen,
      selectedFolder,
      selectedNote,
      selectedNoteId,
      settingsOpen,
      toastMessage,
      unsavedPrompt,
      viewHistory.length,
      visibleNotes,
      zoomDeltaSignal,
      actions,
    ]
  );

  return (
    <OrbitContext.Provider value={value}>
      <EditorDraftContext.Provider value={draftContent}>
        {ready && children}
      </EditorDraftContext.Provider>
      <span role="status" className="visually-hidden">{saveAnnouncement}</span>
      {saveFailure && isDirty && !activeConflict && (
        <div
          role="alert"
          className="fixed inset-x-0 bottom-0 z-50 bg-orbit-panel p-3 text-center text-sm text-orbit-resources"
        >
          {saveFailure} Autosave paused. Press Save to retry.
        </div>
      )}
      {skipped && !loadError && (
        <details className="fixed bottom-12 left-1/2 z-50 max-h-[60dvh] w-max max-w-[90vw] -translate-x-1/2 overflow-auto rounded bg-orbit-panel p-3 text-xs text-orbit-journal">
          <summary className="cursor-pointer">
            Skipped entries · {Object.values(skipped).reduce((sum, n) => sum + n, 0)}
          </summary>
          <ul className="mt-2 space-y-2 text-orbit-text">
            {(Object.keys(skipped) as SkipReason[]).map(reason => (
              <li key={reason}>{skipped[reason]} × {skipHelp[reason]}</li>
            ))}
          </ul>
          <p className="mt-2">Hidden paths and symbolic links are excluded by design.</p>
        </details>
      )}
      {loadError && (
        <div
          role="alert"
          className="fixed inset-x-0 bottom-0 z-50 bg-orbit-panel p-3 text-center text-sm text-orbit-resources"
        >
          {loadError} {ready ? "Retrying sync…" : "Reload to retry."}
        </div>
      )}
    </OrbitContext.Provider>
  );
}

export function useOrbit(): OrbitContextValue {
  const ctx = useContext(OrbitContext);
  if (!ctx) {
    throw new Error("useOrbit must be used inside <OrbitProvider>");
  }
  return ctx;
}
