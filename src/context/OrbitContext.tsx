"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AgentId,
  CameraPose,
  CreateDraftInput,
  DatasetScale,
  EditorMode,
  IndexedNote,
  MapMode,
  OrbitPreferences,
  SceneCameraPreset,
  TopFolder,
  VaultConflict,
  VaultIndex,
  VaultNote,
  ViewHistoryEntry,
} from "@/types/orbit";
import { updateVaultIndex } from "@/lib/markdown/parser";
import { popViewHistory, pushViewHistory } from "@/lib/spatial/layouts";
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
  draftContent: string;
  isDirty: boolean;
  activeConflict: VaultConflict | null;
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
    freshNoteOverride?: VaultNote
  ) => void;
  closeDrawer: () => void;
  setEditorMode: (mode: EditorMode) => void;
  setDraftContent: (next: string) => void;
  saveActiveNote: () => Promise<boolean>;
  saveConflictAsCopy: () => Promise<void>;
  acceptExternalConflict: () => void;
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
  reportFps: (fps: number) => void;
  showToast: (msg: string) => void;
}

const FpsContext = createContext(0);
export function FrameRate() {
  return <>{useContext(FpsContext)} fps</>;
}

const OrbitContext = createContext<OrbitContextValue | null>(null);

export function OrbitProvider({ children }: { children: React.ReactNode }) {
  const [baseNotes, setBaseNotes] = useState<VaultNote[]>([]);
  const [saveFailure, setSaveFailure] = useState("");
  const [ready, setReady] = useState(false);
  const [webgl, setWebgl] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [deletedNote, setDeletedNote] = useState<IndexedNote | null>(null);
  const revision = useRef<string | undefined>(undefined);
  const mutation = useRef(0);
  const saving = useRef(false);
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
  const [fps, setFps] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3200);
  }, []);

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
      setSkipped(snapshot?.skipped ?? 0);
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
      setPreferences({
        ...DEFAULT_PREFERENCES,
        ...loadedPrefs,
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
      if (isDirty && next?.rawContent !== draftContent) {
        setDeletedNote(next ? null : selectedNote);
        setActiveConflict({
          noteId: selectedNote.id,
          localContent: draftContent,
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
        showToast("Note removed outside Orbit.");
      }
    };
  }, [
    selectedNote,
    datasetScale,
    isDirty,
    draftContent,
    deletedNote,
    showToast,
  ]);

  useEffect(() => {
    if (!disk || !ready) return;
    let polling = false;
    let stopped = false;
    const poll = async () => {
      if (document.hidden || polling || saving.current) return;
      polling = true;
      const generation = mutation.current;
      try {
        const result = await disk.snapshot(revision.current);
        if (stopped || saving.current || generation !== mutation.current)
          return;
        revision.current = result.revision;
        if (result.notes) applySnapshot.current(result.notes);
        setSkipped(result.skipped);
        setLoadError("");
      } catch (error) {
        if (!stopped) setLoadError(errorMessage(error));
      } finally {
        polling = false;
      }
    };
    const interval = window.setInterval(poll, 3500);
    window.addEventListener("focus", poll);
    return () => {
      stopped = true;
      window.clearInterval(interval);
      window.removeEventListener("focus", poll);
    };
  }, [ready]);

  useEffect(() => {
    if (!isDirty) setSaveFailure("");
  }, [isDirty]);
  useUnsavedWarning(isDirty);

  // Tab closure can beat the debounce or the acknowledgment of an earlier edit.
  useLayoutEffect(() => {
    if (
      !isDirty ||
      !selectedNoteId ||
      !disk ||
      !writable ||
      datasetScale !== "demo"
    )
      return;
    const rescue = (event: Event) => {
      void disk
        .rescue(selectedNoteId, draftContent, event.type)
        .catch((error) => showToast(errorMessage(error)));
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
    draftContent,
    writable,
    datasetScale,
    showToast,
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

  const captureHistoryEntry = useCallback((): ViewHistoryEntry => {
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
  }, [
    focusedAnchorId,
    focusedFolder,
    preferences.hiddenFolders,
    preferences.mapMode,
    preferences.neighborDepth,
    preferences.showOrphans,
    preferences.showUnresolved,
    selectedFolder,
    selectedNoteId,
  ]);

  const guardUnsavedChanges = useCallback(
    (actionLabel: string, proceed: () => void) => {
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
    },
    [isDirty, showToast]
  );

  const dismissUnsavedPrompt = useCallback(() => {
    setUnsavedPrompt(null);
  }, []);

  const discardAndContinue = useCallback(() => {
    if (!unsavedPrompt || saving.current) return;
    setSaveFailure("");
    setActiveConflict(null);
    setDeletedNote(null);
    if (deletedNote) {
      setDrawerOpen(false);
      setSelectedNoteId(null);
    } else if (selectedNote) {
      setOpenedNote(selectedNote);
      setDraftContent(selectedNote.rawContent);
    }
    unsavedPrompt.proceed();
  }, [deletedNote, selectedNote, unsavedPrompt]);

  const applySelectAndSyncEditor = useCallback(
    (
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
    },
    [showToast]
  );

  /** Single-click selects and updates inspector WITHOUT moving camera */
  const selectStar = useCallback(
    (id: string | null, opts?: { openDrawer?: boolean }) => {
      if (id === selectedNoteId && !opts?.openDrawer) return;
      guardUnsavedChanges("switch notes", () => {
        if (!id) {
          setSelectedFolder(null);
          // Clicking empty space clears inspector selection without jarring camera jump
        }
        applySelectAndSyncEditor(id, Boolean(opts?.openDrawer));
      });
    },
    [applySelectAndSyncEditor, guardUnsavedChanges, selectedNoteId]
  );

  /** Selects a folder constellation in list + scene + inspector without unsolicited zoom */
  const selectFolder = useCallback(
    (folder: TopFolder | null) => {
      guardUnsavedChanges("select folder", () => {
        setSelectedNoteId(null);
        setDrawerOpen(false);
        setSelectedFolder((prev) => (prev === folder ? null : folder));
      });
    },
    [guardUnsavedChanges]
  );

  const pendingPrefs = useRef<Partial<OrbitPreferences>>({});
  const updatePreferences = useCallback(
    (patch: Partial<OrbitPreferences>) => {
      if (!webgl && patch.listViewFallback === false) {
        showToast("WebGL 2 unavailable. Using List view.");
        return;
      }
      setPreferences((prev) => ({ ...prev, ...patch }));
      Object.assign(pendingPrefs.current, patch);
    },
    [webgl, showToast]
  );

  /** Focuses a note (moves camera smoothly in ~720ms & pushes exact previous state onto Back stack) */
  const focusNote = useCallback(
    (id: string) => {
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
    },
    [applySelectAndSyncEditor, captureHistoryEntry, guardUnsavedChanges]
  );

  /** Focuses a folder constellation (moves camera closer & pushes previous state onto Back stack) */
  const focusFolder = useCallback(
    (folder: TopFolder) => {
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
    },
    [captureHistoryEntry, guardUnsavedChanges]
  );

  const toggleFocusOnNote = useCallback(
    (id: string | null) => {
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
    },
    [focusNote, focusedAnchorId]
  );

  /** Restores exact previous node, mode, filters, and 3D camera pose */
  const goBackView = useCallback(() => {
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
  }, [
    applySelectAndSyncEditor,
    guardUnsavedChanges,
    updatePreferences,
    viewHistory,
  ]);

  const returnToOverview = useCallback(() => {
    setFocusedAnchorId(null);
    setFocusedFolder(null);
    setRecenterSignal((s) => s + 1);
  }, []);

  const applyCameraPreset = useCallback((preset: SceneCameraPreset) => {
    setFocusedAnchorId(null);
    setFocusedFolder(null);
    setCameraPresetSignal((prev) => ({ seq: prev.seq + 1, preset }));
  }, []);

  const openNoteInDrawer = useCallback(
    (id: string, mode?: EditorMode, freshNoteOverride?: VaultNote) => {
      if (id === selectedNoteId && drawerOpen && !freshNoteOverride) {
        if (mode) setEditorMode(mode);
        return;
      }
      guardUnsavedChanges("open another note", () => {
        applySelectAndSyncEditor(id, true, mode ?? "read", freshNoteOverride);
      });
    },
    [applySelectAndSyncEditor, drawerOpen, guardUnsavedChanges, selectedNoteId]
  );

  const closeDrawer = useCallback(() => {
    guardUnsavedChanges("close the editor", () => {
      setDrawerOpen(false);
      setActiveConflict(null);
      if (deletedNote) {
        setDeletedNote(null);
        setSelectedNoteId(null);
      }
    });
  }, [guardUnsavedChanges, deletedNote]);

  const rememberNote = useCallback((note: VaultNote) => {
    mutation.current++;
    revision.current = undefined;
    setBaseNotes((prev) =>
      prev.some((n) => n.id === note.id)
        ? prev.map((n) => (n.id === note.id ? note : n))
        : [...prev, note]
    );
  }, []);

  const saveActiveNote = useCallback(async (): Promise<boolean> => {
    if (
      !selectedNote ||
      activeConflict ||
      saving.current ||
      !writable ||
      datasetScale !== "demo"
    )
      return false;
    if (!isDirty) return true;
    saving.current = true;
    setBusy(true);
    try {
      const res = await defaultRepository.saveNote({
        id: selectedNote.id,
        title: selectedNote.title,
        folder: selectedNote.folder,
        subfolder: selectedNote.subfolder,
        rawContent: draftContent,
        expectedUpdatedAt: openedNote?.updatedAt,
        expectedVersion: openedNote?.version,
      });
      setSaveFailure("");
      rememberNote(res.note);
      if (res.conflict) {
        setActiveConflict(res.conflict);
        return false;
      }
      setOpenedNote(res.note);
      return true;
    } catch (error) {
      setSaveFailure(errorMessage(error));
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }, [
    selectedNote,
    activeConflict,
    writable,
    datasetScale,
    isDirty,
    draftContent,
    openedNote,
    rememberNote,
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
      () => void saveActiveNote(),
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
    saveActiveNote,
    unsavedPrompt,
    writable,
  ]);

  const saveConflictAsCopy = useCallback(async () => {
    if (!selectedNote || !activeConflict || saving.current) return;
    saving.current = true;
    setCopying(true);
    try {
      const { note } = await defaultRepository.saveNote({
        title: selectedNote.title + " (Orbit copy)",
        folder: selectedNote.folder,
        subfolder: selectedNote.subfolder,
        rawContent: draftContent,
      });
      rememberNote(note);
      applySelectAndSyncEditor(note.id, true, "edit", note);
      showToast(`Saved copy · ${note.title}`);
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      saving.current = false;
      setCopying(false);
    }
  }, [
    activeConflict,
    selectedNote,
    draftContent,
    rememberNote,
    applySelectAndSyncEditor,
    showToast,
  ]);

  const acceptExternalConflict = useCallback(() => {
    if (
      !activeConflict ||
      saving.current ||
      !window.confirm("Discard your local edits and load the disk version?")
    )
      return;
    applySelectAndSyncEditor(
      activeConflict.deleted ? null : activeConflict.noteId,
      true,
      "read"
    );
  }, [activeConflict, applySelectAndSyncEditor]);

  const toggleFavorite = useCallback(
    async (id: string) => {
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
    },
    [datasetScale, showToast]
  );

  useEffect(() => {
    if (!ready || !Object.keys(pendingPrefs.current).length) return;
    const flush = () => {
      const patch = pendingPrefs.current;
      pendingPrefs.current = {};
      void defaultRepository
        .savePreferences(patch)
        .catch((error) => showToast(errorMessage(error)));
    };
    const timer = window.setTimeout(flush, 180);
    window.addEventListener("pagehide", flush);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", flush);
    };
  }, [preferences, ready, showToast]);

  useEffect(() => {
    if (
      !drawerOpen ||
      !selectedNoteId ||
      datasetScale !== "demo" ||
      preferences.recentNotes[0] === selectedNoteId
    )
      return;
    updatePreferences({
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
    updatePreferences,
  ]);

  /** Keeps selectedNoteId intact across mode transitions */
  const setMapMode = useCallback(
    (mode: MapMode) => {
      setFocusedFolder(null);
      updatePreferences({ mapMode: mode, listViewFallback: false });
    },
    [updatePreferences]
  );

  const setDatasetScale = useCallback(
    (scale: DatasetScale) => {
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
    },
    [guardUnsavedChanges, showToast]
  );

  const openTodayNote = useCallback(async () => {
    const date = getLocalTodayDateString();
    if (
      selectedNoteId === `Journal/${date}.md` &&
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
            : await defaultRepository.getNote(`Journal/${date}.md`);
        const note =
          existing ??
          (
            await defaultRepository.saveNote({
              title: date,
              folder: "Journal",
              openExisting: true,
              rawContent: buildDailyNoteTemplate(date, !disk || disk.demo),
            })
          ).note;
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
  }, [
    selectedNoteId,
    drawerOpen,
    datasetScale,
    guardUnsavedChanges,
    applySelectAndSyncEditor,
    rememberNote,
    showToast,
    writable,
  ]);

  const createNewNote = useCallback(
    async (input: {
      title: string;
      folder: TopFolder;
      tags: string[];
      body: string;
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
        rawContent,
      });
      setDatasetScaleState("demo");
      rememberNote(note);
      applySelectAndSyncEditor(note.id, true, "edit", note);
      setNewNoteOpen(false);
      showToast(`Created ${note.path}`);
      return note;
    },
    [applySelectAndSyncEditor, rememberNote, showToast]
  );

  const openNewNoteModal = useCallback(
    (prefillTitle = "", folder: TopFolder = "Projects") => {
      if (!writable) {
        showToast("This vault is read-only.");
        return;
      }
      guardUnsavedChanges("create a new note", () => {
        setNewNotePrefillTitle(prefillTitle);
        setNewNotePrefillFolder(folder);
        setNewNoteOpen(true);
      });
    },
    [guardUnsavedChanges, writable, showToast]
  );

  const closeNewNoteModal = useCallback(() => {
    setNewNoteOpen(false);
  }, []);

  const openAgentModal = useCallback(
    (agent?: AgentId, noteId?: string, presetTask?: string) => {
      if (agent) setActiveAgent(agent);
      if (noteId && noteId !== selectedNoteId) return;
      setAgentInitialTask(presetTask ?? "");
      setAgentModalOpen(true);
    },
    [selectedNoteId]
  );

  const closeAgentModal = useCallback(() => {
    setAgentModalOpen(false);
  }, []);

  const saveAgentDraft = useCallback(
    async (input: CreateDraftInput): Promise<VaultNote> => {
      if (datasetScale !== "demo")
        throw new Error("Switch back to your vault to save drafts.");
      const created = await defaultRepository.createLinkedDraft(input);
      rememberNote(created);
      showToast(`Saved linked draft: ${created.path}`);
      return created;
    },
    [datasetScale, rememberNote, showToast]
  );

  const triggerRecenter = useCallback(() => {
    setRecenterSignal((s) => s + 1);
  }, []);

  const triggerZoom = useCallback((delta: number) => {
    setZoomDeltaSignal((prev) => ({ seq: prev.seq + 1, delta }));
  }, []);

  const resetDemoVault = useCallback(async () => {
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
  }, [showToast]);

  const simulateExternalEdit = useCallback(async () => {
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

    if (draftContent !== selectedNote.rawContent) {
      setActiveConflict({
        noteId: selectedNote.id,
        localContent: draftContent,
        externalContent: updated.rawContent,
        detectedAt: new Date().toISOString(),
      });
      showToast("External Obsidian edit detected while editing");
    } else {
      setDraftContent(updated.rawContent);
      setOpenedNote(updated);
      showToast("Reloaded note after simulated external Obsidian edit");
    }
  }, [draftContent, selectedNote, showToast]);

  // Global keyboard shortcuts & top-most Escape / H-hide controls contract
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!ready) return;
      const openDialog = document.querySelector("dialog[open]");
      if (openDialog && !(searchOpen && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")) {
        return;
      }

      const targetEl = e.target as HTMLElement | null;
      const isTypingTarget = Boolean(
        targetEl &&
          (targetEl.tagName === "INPUT" ||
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
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    ready,
    searchOpen,
    customizeOpen,
    drawerOpen,
    controlsHidden,
    selectedNoteId,
    selectedFolder,
    closeDrawer,
    selectStar,
    openNewNoteModal,
    openTodayNote,
    preferences.sidebarCollapsed,
    saveActiveNote,
    updatePreferences,
  ]);

  const effectiveMotionPaused =
    preferences.paused || prefersReducedMotion || isTabHidden;

  const value = useMemo<OrbitContextValue>(
    () => ({
      storageLabel,
      writable,
      webgl,
      copying,
      busy,
      discardAndContinue,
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
      draftContent,
      isDirty,
      activeConflict,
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
      selectStar,
      selectFolder,
      focusNote,
      focusFolder,
      toggleFocusOnNote,
      goBackView,
      returnToOverview,
      applyCameraPreset,
      setControlsHidden,
      openNoteInDrawer,
      closeDrawer,
      setEditorMode,
      setDraftContent,
      saveActiveNote,
      saveConflictAsCopy,
      acceptExternalConflict,
      dismissUnsavedPrompt,
      toggleFavorite,
      updatePreferences,
      setMapMode,
      setDatasetScale,
      openTodayNote,
      createNewNote,
      openNewNoteModal,
      closeNewNoteModal,
      setSearchOpen,
      setCustomizeOpen,
      setSettingsOpen,
      openAgentModal,
      closeAgentModal,
      setActiveAgent,
      saveAgentDraft,
      triggerRecenter,
      triggerZoom,
      resetDemoVault,
      simulateExternalEdit,
      reportFps: setFps,
      showToast,
    }),
    [
      storageLabel,
      writable,
      webgl,
      copying,
      busy,
      discardAndContinue,
      acceptExternalConflict,
      activeAgent,
      activeConflict,
      agentInitialTask,
      agentModalOpen,
      applyCameraPreset,
      cameraPresetSignal,
      closeAgentModal,
      closeDrawer,
      closeNewNoteModal,
      controlsHidden,
      createNewNote,
      customizeOpen,
      datasetScale,
      directNeighborIds,
      dismissUnsavedPrompt,
      draftContent,
      drawerOpen,
      editorMode,
      effectiveMotionPaused,
      favorites,
      focusFolder,
      focusNote,
      focusTransitionSeq,
      focusedAnchorId,
      focusedFolder,
      focusedNeighborIds,
      goBackView,
      hoveredNoteId,
      index,
      isDirty,
      isTabHidden,
      newNoteOpen,
      newNotePrefillFolder,
      newNotePrefillTitle,
      notes,
      openAgentModal,
      openNewNoteModal,
      openNoteInDrawer,
      openTodayNote,
      preferences,
      prefersReducedMotion,
      recenterSignal,
      resetDemoVault,
      restorePoseSignal,
      returnToOverview,
      saveActiveNote,
      saveAgentDraft,
      saveConflictAsCopy,
      searchOpen,
      selectFolder,
      selectStar,
      selectedFolder,
      selectedNote,
      selectedNoteId,
      settingsOpen,
      setMapMode,
      setDatasetScale,
      showToast,
      simulateExternalEdit,
      toastMessage,
      toggleFavorite,
      toggleFocusOnNote,
      triggerRecenter,
      triggerZoom,
      unsavedPrompt,
      updatePreferences,
      viewHistory.length,
      visibleNotes,
      zoomDeltaSignal,
    ]
  );

  return (
    <OrbitContext.Provider value={value}>
      <FpsContext.Provider value={fps}>{ready && children}</FpsContext.Provider>
      {saveFailure && isDirty && !activeConflict && (
        <div
          role="alert"
          className="fixed inset-x-0 bottom-0 z-50 bg-orbit-panel p-3 text-center text-sm text-orbit-resources"
        >
          {saveFailure} Autosave paused. Press Save to retry.
        </div>
      )}
      {skipped > 0 && !loadError && (
        <div
          role="status"
          className="fixed bottom-12 left-1/2 z-50 -translate-x-1/2 rounded bg-orbit-panel p-2 text-xs text-orbit-journal"
        >
          Skipped {skipped} unreadable or unsupported Markdown file(s). Check
          encoding, links, names and size.
        </div>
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
