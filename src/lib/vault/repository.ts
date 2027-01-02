import type {
  AgentId,
  CreateDraftInput,
  OrbitPreferences,
  SaveNoteInput,
  TopFolder,
  VaultConflict,
  VaultNote,
  VaultRepository,
} from "@/types/orbit";
import { DEFAULT_FAVORITE_IDS, DEMO_VAULT_NOTES } from "./demoVaultData.ts";

const NOTES_STORAGE_KEY = "orbit.phase1.demo.notes.v1";
const FAVORITES_STORAGE_KEY = "orbit.phase1.demo.favorites.v1";
const PREFS_STORAGE_KEY = "orbit.phase1.demo.preferences.v1";

export const DEFAULT_PREFERENCES: OrbitPreferences = {
  mapMode: "black-hole",
  visualStyle: "cinematic",
  asciiDensity: "medium",
  galaxyPreset: "galaxy",
  sidebarCollapsed: false,
  focusMode: false,
  lowPowerMode: false,
  performanceProfile: "balanced",
  showPerfMonitor: false,
  paused: false,
  autoOrbit: true,
  glowIntensity: 0.9,
  dustDensity: 0.85,
  labelDensity: "smart",
  showOrphans: true,
  showUnresolved: true,
  showOrbitalGuides: true,
  hiddenFolders: [],
  listViewFallback: false,
  fullWidthReader: false,
  recentNotes: [],
  savedSearch: null,
  journalFolder: "Journal",
  dailyTemplate: "",
  neighborDepth: 1,
  dismissedHint: false,
};

/** Returns Mac local calendar date formatted as YYYY-MM-DD */
export function getLocalTodayDateString(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function buildDailyNoteTemplate(dateStr: string, demo = true, template = ""): string {
  if (template) return template.replaceAll("{{date}}", dateStr);
  return `---
tags: [daily, journal${demo ? ", demo" : ""}]${demo ? "\ndemo: true" : ""}
created: ${dateStr}
updated: ${dateStr}
---

# ${dateStr}

## Focus

- 

## What I learned

- 

## Tomorrow

- 
`;
}

function sanitizeNoteTitle(raw: string): string {
  return raw
    .trim()
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\.md$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function slugifyForFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "note";
}

const AGENT_DISPLAY: Record<AgentId, string> = {
  agy: "AGY",
  codex: "Codex",
  "claude-code": "Claude Code",
};

export function buildDraft(
  input: CreateDraftInput,
  notes: VaultNote[]
): SaveNoteInput {
  const dateStr = getLocalTodayDateString();
  const agentSlug = input.agent;
  const sourceSlug = Array.from(slugifyForFilename(input.sourceTitle))
    .slice(0, 40)
    .join("");
  const agentName = AGENT_DISPLAY[input.agent];

  let counter = 1;
  let draftTitle = `${dateStr}-${agentSlug}-${sourceSlug}-${counter}`;
  let draftPath = `AI Lab/Drafts/${draftTitle}.md`;

  while (notes.some((n) => n.path.toLowerCase() === draftPath.toLowerCase())) {
    counter++;
    draftTitle = `${dateStr}-${agentSlug}-${sourceSlug}-${counter}`;
    draftPath = `AI Lab/Drafts/${draftTitle}.md`;
  }

  const rawContent = `---
tags: [ai-draft, ${agentSlug}]
reviewedAt: ${new Date().toISOString()}
agent: ${agentName}
source: ${JSON.stringify(`[[${input.sourceNoteId.replace(/\.md$/i, "")}]]`)}
created: ${dateStr}
updated: ${dateStr}
---

> [!NOTE] Reviewed ${agentName} draft
> Linked to [[${input.sourceNoteId.replace(/\.md$/i, "")}|${input.sourceTitle}]] · Saved ${dateStr}

# ${agentName} Draft — ${input.sourceTitle} (#${counter})

## Prompt task

${input.taskPrompt.trim()}

## Reviewed response

${input.responseMarkdown.trim()}
`;

  return {
    title: draftTitle,
    folder: "AI Lab",
    subfolder: "Drafts",
    rawContent,
  };
}

/**
 * Isolated browser-only Demo Vault Repository for Phase 1.
 * Never reads or writes any real filesystem path.
 */
export class DemoVaultRepository implements VaultRepository {
  readonly kind = "demo" as const;
  private memoryNotes: VaultNote[] | null = null;

  private loadStoredNotes(): VaultNote[] {
    if (this.memoryNotes) return this.memoryNotes;
    if (typeof window === "undefined") {
      return DEMO_VAULT_NOTES;
    }
    try {
      const raw = window.localStorage.getItem(NOTES_STORAGE_KEY);
      if (!raw) {
        this.memoryNotes = [...DEMO_VAULT_NOTES];
        return this.memoryNotes;
      }
      const parsed = JSON.parse(raw) as VaultNote[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        this.memoryNotes = parsed;
        return parsed;
      }
    } catch {
      // Fallback cleanly to built-in demo notes
    }
    this.memoryNotes = [...DEMO_VAULT_NOTES];
    return this.memoryNotes;
  }

  private persistNotes(notes: VaultNote[]): void {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
    }
    this.memoryNotes = notes;
  }

  async listNotes(): Promise<VaultNote[]> {
    return [...this.loadStoredNotes()];
  }

  async getNote(id: string): Promise<VaultNote | null> {
    const found = this.loadStoredNotes().find((n) => n.id === id);
    return found ? { ...found } : null;
  }

  async saveNote(input: SaveNoteInput): Promise<{
    note: VaultNote;
    conflict?: VaultConflict;
  }> {
    const notes = [...this.loadStoredNotes()];
    const today = getLocalTodayDateString();
    const safeTitle = sanitizeNoteTitle(input.title) || "Untitled";
    const folder: TopFolder = input.folder;
    const subfolder = input.subfolder?.trim().replace(/^\/+|\/+$/g, "");
    const targetPath = subfolder
      ? `${folder}/${subfolder}/${safeTitle}.md`
      : folder === "/" ? `${safeTitle}.md` : `${folder}/${safeTitle}.md`;

    if (input.id) {
      const idx = notes.findIndex((n) => n.id === input.id);
      if (idx !== -1) {
        const existing = notes[idx];

        // Conflict guard if external timestamp changed while editor was open
        if (
          input.expectedUpdatedAt &&
          existing.updatedAt !== input.expectedUpdatedAt
        ) {
          return {
            note: existing,
            conflict: {
              noteId: existing.id,
              localContent: input.rawContent,
              externalContent: existing.rawContent,
              detectedAt: new Date().toISOString(),
            },
          };
        }

        const updatedNote: VaultNote = {
          ...existing,
          id: targetPath,
          path: targetPath,
          folder,
          subfolder: subfolder || undefined,
          title: safeTitle,
          rawContent: input.rawContent,
          updatedAt: `${today}T${new Date().toTimeString().slice(0, 8)}`,
        };
        notes[idx] = updatedNote;
        this.persistNotes(notes);
        return { note: updatedNote };
      }
    }

    if (input.openExisting) {
      const existing = notes.find(n => n.path.toLowerCase() === targetPath.toLowerCase());
      if (existing) return { note: existing };
    }

    // Creating a new note — ensure collision-free filename
    let finalTitle = safeTitle;
    let finalPath = targetPath;
    let suffix = 2;
    while (
      notes.some((n) => n.path.toLowerCase() === finalPath.toLowerCase())
    ) {
      finalTitle = `${safeTitle} ${suffix}`;
      finalPath = subfolder
        ? `${folder}/${subfolder}/${finalTitle}.md`
        : `${folder}/${finalTitle}.md`;
      suffix++;
    }

    const createdNote: VaultNote = {
      id: finalPath,
      path: finalPath,
      folder,
      subfolder: subfolder || undefined,
      title: finalTitle,
      rawContent: input.rawContent,
      createdAt: today,
      updatedAt: `${today}T${new Date().toTimeString().slice(0, 8)}`,
      isDemo: true,
    };

    notes.unshift(createdNote);
    this.persistNotes(notes);
    return { note: createdNote };
  }

  /**
   * Saves a reviewed AI response under AI Lab/Drafts/ with a unique filename.
   * Saving twice never overwrites a previous draft.
   */
  async createLinkedDraft(input: CreateDraftInput): Promise<VaultNote> {
    const notes = this.loadStoredNotes();
    return (await this.saveNote(buildDraft(input, notes))).note;
  }

  async getFavorites(): Promise<string[]> {
    if (typeof window === "undefined") return DEFAULT_FAVORITE_IDS;
    try {
      const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
      if (!raw) return [...DEFAULT_FAVORITE_IDS];
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Fallback
    }
    return [...DEFAULT_FAVORITE_IDS];
  }

  async toggleFavorite(noteId: string): Promise<string[]> {
    const current = await this.getFavorites();
    const exists = current.includes(noteId);
    const next = exists
      ? current.filter((id) => id !== noteId)
      : [noteId, ...current];
    if (typeof window !== "undefined") {
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
    }
    return next;
  }

  async getPreferences(): Promise<Partial<OrbitPreferences>> {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
      if (!raw) return {};
      return JSON.parse(raw) as Partial<OrbitPreferences>;
    } catch {
      return {};
    }
  }

  async savePreferences(prefs: Partial<OrbitPreferences>): Promise<void> {
    if (typeof window === "undefined") return;
    const existing = await this.getPreferences();
    window.localStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({ ...existing, ...prefs })
    );
  }

  async resetDemoVault(): Promise<VaultNote[]> {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(
        FAVORITES_STORAGE_KEY,
        JSON.stringify(DEFAULT_FAVORITE_IDS)
      );
      window.localStorage.removeItem(NOTES_STORAGE_KEY);
    }
    this.memoryNotes = [...DEMO_VAULT_NOTES];
    return [...this.memoryNotes];
  }

  /**
   * Demo helper to simulate an external Obsidian edit while a note is open in Orbit,
   * verifying conflict detection and "Save as copy" preservation.
   */
  async simulateExternalObsidianEdit(
    noteId: string
  ): Promise<VaultNote | null> {
    const notes = [...this.loadStoredNotes()];
    const idx = notes.findIndex((n) => n.id === noteId);
    if (idx === -1) return null;

    const target = notes[idx];
    const stamp = new Date().toTimeString().slice(0, 8);
    const updated: VaultNote = {
      ...target,
      updatedAt: `${getLocalTodayDateString()}T${stamp}-ext`,
      rawContent: `${target.rawContent.trimEnd()}\n\n> [!TIP] Simulated external edit from Obsidian (${stamp})\n> Added externally to test Orbit non-destructive conflict recovery.\n`,
    };
    notes[idx] = updated;
    this.persistNotes(notes);
    return updated;
  }
}
