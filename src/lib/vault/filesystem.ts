import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import type {
  CreateDraftInput,
  DraftLookupResult,
  DurableDraft,
  OrbitPreferences,
  SaveNoteInput,
  SkipCounts,
  SkipReason,
  VaultConflict,
  VaultNote,
  VaultRepository,
} from "@/types/orbit";
import { buildDraft, DEFAULT_PREFERENCES } from "./repository.ts";
import { DEFAULT_FAVORITE_IDS, DEMO_VAULT_NOTES } from "./demoVaultData.ts";

export class VaultError extends Error {
  readonly reason: SkipReason;
  constructor(message: string, reason: SkipReason = "unsupported") {
    super(message);
    this.reason = reason;
  }
}

function check(
  condition: unknown,
  message = "Invalid vault request.",
  reason?: SkipReason
): asserts condition {
  if (!condition) throw new VaultError(message, reason);
}

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const maxSize = 8 * 1024 * 1024;
const stat = (file: string) => fs.lstatSync(file, { throwIfNoEntry: false });

function checkSegment(name: string) {
  check(
    typeof name === "string" &&
      name &&
      name === name.trim() &&
      !name.startsWith(".") &&
      !/[\\/:\x00-\x1f]/.test(name) &&
      Buffer.byteLength(name) <= 255,
    "Use a visible file or folder name without slashes, colons or outer spaces."
  );
}

function checkId(id: string) {
  check(
    typeof id === "string" && /\.md$/i.test(id),
    "Expected a relative Markdown path."
  );
  id.split("/").forEach(checkSegment);
}

const DEFAULT_DRAFT_SESSION = "default-session";

function checkSessionId(sessionId: unknown): asserts sessionId is string {
  check(
    typeof sessionId === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(sessionId),
    "Invalid editing session identifier."
  );
}

function directory(root: string, parts: string[], create = false) {
  let current = root;
  check(
    fs.realpathSync(root) === root && stat(root)?.isDirectory(),
    "Vault directory changed. Restart Orbit."
  );
  for (const part of parts) {
    checkSegment(part);
    current = path.join(current, part);
    if (create && !stat(current)) fs.mkdirSync(current, { mode: 0o700 });
    check(stat(current)?.isDirectory(), "Missing or unsafe folder.");
  }
  check(fs.realpathSync(current) === current, "Unsafe directory.");
  return current;
}

function readText(file: string) {
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK
  );
  try {
    const info = fs.fstatSync(fd);
    check(
      info.isFile() && info.nlink === 1,
      "Linked and special files are blocked.",
      "linked"
    );
    check(info.size <= maxSize, "A file exceeds the 8 MiB limit.", "oversized");
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      fs.readFileSync(fd)
    );
  } finally {
    fs.closeSync(fd);
  }
}

// Build a safe non-destructive copy title even if an existing Obsidian filename contains
// brackets/#/| or is a long Khmer UTF-8 filename approaching the 255-byte filesystem limit.
export function makeSafeCopyTitle(baseTitle: string, suffix: string): string {
  const cleaned = baseTitle
    .replace(/\.md$/i, "")
    .replace(/[\\/:[\]#|\x00-\x1f]/g, "-")
    .replace(/^\.+/, "")
    .trim();
  const stem = cleaned || "Untitled";
  // Reserve space for suffix, numeric collision counter (" 999"), and ".md"
  const maxStemBytes = Math.max(
    16,
    255 - Buffer.byteLength(suffix) - Buffer.byteLength(" 999.md")
  );
  let trimmed = "";
  let usedBytes = 0;
  for (const ch of Array.from(stem)) {
    const chBytes = Buffer.byteLength(ch);
    if (usedBytes + chBytes > maxStemBytes) break;
    trimmed += ch;
    usedBytes += chBytes;
  }
  const safeStem = trimmed.trim().replace(/^\.+/, "") || "Untitled";
  return `${safeStem}${suffix}`;
}

class ConflictError extends Error {
  readonly latest: VaultNote | null;
  constructor(latest: VaultNote | null) {
    super("Note changed during save.");
    this.latest = latest;
  }
}

function syncDirectory(dir: string) {
  let fd: number | undefined;
  try {
    fd = fs.openSync(dir, fs.constants.O_RDONLY);
    fs.fsyncSync(fd);
  } catch {
    // Best-effort: some virtual filesystems do not support directory fsync.
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

// New files use link(2) for exclusive publication. Updates replace only a rechecked version.
function publish(file: string, text: string, replace?: () => void) {
  const parent = path.dirname(file);
  const existingMode = replace ? stat(file)?.mode : undefined;
  const fileMode =
    existingMode !== undefined ? (existingMode & 0o666) || 0o600 : 0o600;
  const temp = path.join(parent, `.orbit-${randomUUID()}.tmp`);
  const fd = fs.openSync(temp, "wx", fileMode);
  try {
    try {
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    check(fs.realpathSync(parent) === parent, "Folder changed during save.");
    if (replace) {
      replace();
      fs.renameSync(temp, file);
    } else {
      fs.linkSync(temp, file);
    }
    syncDirectory(parent);
  } finally {
    try {
      if (fs.realpathSync(parent) === parent && stat(temp)) fs.unlinkSync(temp);
    } catch {
      // Never mask a primary save error during temporary file cleanup.
    }
  }
}

function ensureOutsideProject(root: string) {
  const project = fs.realpathSync(process.cwd());
  check(
    root !== path.parse(root).root &&
      root !== os.homedir() &&
      root !== project &&
      !root.startsWith(project + path.sep) &&
      !project.startsWith(root + path.sep),
    "Choose a dedicated vault outside the project."
  );
}

function validatePreferences(patch: Partial<OrbitPreferences>) {
  check(patch && typeof patch === "object" && !Array.isArray(patch));
  const options: Record<string, unknown[]> = {
    mapMode: ["black-hole", "galaxy", "graph"],
    visualStyle: ["cinematic", "ascii"],
    asciiDensity: ["low", "medium", "high"],
    galaxyPreset: ["galaxy", "spiral", "orbits", "deep-field", "minimal"],
    labelDensity: ["minimal", "smart", "all"],
    neighborDepth: [1, 2],
    performanceProfile: ["local-ai", "eco", "balanced", "performance", "auto"],
  };
  for (const [key, value] of Object.entries(patch)) {
    check(Object.hasOwn(DEFAULT_PREFERENCES, key));
    if (options[key]) check(options[key].includes(value));
    else if (key === "journalFolder") {
      check(typeof value === "string");
      if (value !== "/") value.split("/").forEach(checkSegment);
    } else if (key === "dailyTemplate") {
      validateText(value);
      check(value.length <= 16000);
    } else if (key === "savedSearch") {
      const search = patch.savedSearch;
      check(search === null || (search && Object.keys(search).length === 3 &&
        typeof search.query === "string" && typeof search.folder === "string" &&
        (search.tag === null || typeof search.tag === "string")));
    }
    else if (key === "hiddenFolders" || key === "recentNotes") {
      check(
        Array.isArray(value) && value.every((item) => typeof item === "string")
      );
    } else if (key === "dustDensity" || key === "glowIntensity") {
      check(typeof value === "number" && value >= 0 && value <= 1.4);
    } else check(typeof value === "boolean");
  }
}

function validateText(text: unknown): asserts text is string {
  check(
    typeof text === "string" &&
      !text.includes("\0") &&
      Buffer.byteLength(text) <= maxSize &&
      Buffer.from(text).toString() === text,
    "Notes must be valid UTF-8 text up to 8 MiB."
  );
}

function identity(root: string) {
  const info = stat(root);
  check(info && info.isDirectory(), "Vault changed. Restart Orbit.");
  return digest(`${root}:${info.dev}:${info.ino}`);
}

export class FilesystemRepository implements VaultRepository {
  readonly kind = "filesystem";
  readonly root: string;
  readonly state: string;
  readonly vaultKey: string;
  readonly demo: boolean;
  readonly writable: boolean;
  private skipReasons: SkipCounts = {};
  private cache = new Map<string, { stamp: string; note: VaultNote }>();
  private inFlightScan: Promise<{
    notes: VaultNote[];
    revision: string;
    skipReasons: SkipCounts;
  }> | null = null;

  constructor(config: { dataDir: string; vault?: string; writable?: boolean }) {
    const { dataDir, vault } = config;
    check(path.isAbsolute(dataDir));
    const resolved = path.resolve(dataDir);
    const data = path.join(
      fs.realpathSync(path.dirname(resolved)),
      path.basename(resolved)
    );
    ensureOutsideProject(data);
    check(!stat(data)?.isSymbolicLink(), "Use a dedicated data directory.");
    this.demo = vault === undefined;
    this.writable = this.demo || config.writable === true;
    let configuredRoot: string | undefined;
    if (vault !== undefined) {
      check(
        path.isAbsolute(vault) && stat(path.resolve(vault))?.isDirectory(),
        "Configure an existing absolute vault directory."
      );
      configuredRoot = fs.realpathSync(vault);
      ensureOutsideProject(configuredRoot);
      check(
        configuredRoot !== data &&
          !data.startsWith(configuredRoot + "/") &&
          !configuredRoot.startsWith(data + "/"),
        "Keep the configured vault separate from Orbit data."
      );
    }
    if (!stat(data)) fs.mkdirSync(data, { mode: 0o700 });
    this.root = configuredRoot ?? directory(data, ["demo"], true);
    this.vaultKey = identity(this.root);
    this.state = directory(data, [this.vaultKey], true);
    if (this.demo && !stat(path.join(this.state, "seeded"))) {
      // An upgraded demo may have intentionally removed sample files.
      const legacy = path.join(data, digest(this.root));
      if (stat(legacy)?.isDirectory() && stat(path.join(legacy, "seeded"))) {
        publish(path.join(this.state, "seeded"), "1");
        return;
      }
      for (const note of DEMO_VAULT_NOTES) {
        const parent = directory(this.root, [note.folder], true);
        const target = path.join(parent, path.basename(note.id));
        if (!stat(target)) publish(target, note.rawContent);
      }
      publish(path.join(this.state, "seeded"), "1");
    }
  }

  private checkRoot() {
    check(
      identity(this.root) === this.vaultKey,
      "Vault changed. Restart Orbit."
    );
  }

  private readNote(id: string, cached = false): VaultNote | null {
    const file = path.join(this.root, id);
    const info = stat(file);
    if (!info) return null;
    check(
      info.isFile() && info.nlink === 1,
      "Linked and special files are blocked.",
      "linked"
    );
    const stamp = [info.ino, info.size, info.mtimeMs, info.ctimeMs].join(":");
    const previous = this.cache.get(id);
    if (cached && previous?.stamp === stamp) return previous.note;
    const rawContent = readText(file);
    const note = {
      id,
      path: id,
      title: path.basename(id).slice(0, -3),
      folder: id.includes("/") ? path.dirname(id) : "/",
      createdAt: info.birthtime.toISOString(),
      updatedAt: info.mtime.toISOString(),
      rawContent,
      version: digest(rawContent),
      isDemo: this.demo,
    };
    this.cache.set(id, { stamp, note });
    return note;
  }

  async listNotes() {
    this.checkRoot();
    const counts: SkipCounts = {};
    this.skipReasons = counts;
    function skip(error: unknown, kind: "folder" | "file") {
      const code = (error as NodeJS.ErrnoException).code;
      let reason: SkipReason;
      if (error instanceof VaultError) reason = error.reason;
      else if (code === "ERR_ENCODING_INVALID_ENCODED_DATA") reason = "encoding";
      else if (["EACCES", "EPERM", "ENOENT", "ENOTDIR"].includes(code ?? "")) reason = kind;
      else throw error;
      counts[reason] = (counts[reason] ?? 0) + 1;
    }
    const notes: VaultNote[] = [];
    const seenIds = new Set<string>();
    const rootDir = directory(this.root, []);
    const walk = (folder: string, prefix: string) => {
      for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
        if (item.name.startsWith(".") || item.isSymbolicLink()) continue;
        if (item.isDirectory()) {
          try {
            checkSegment(item.name);
            const childDir = path.join(folder, item.name);
            check(stat(childDir)?.isDirectory(), "Missing or unsafe folder.");
            check(fs.realpathSync(childDir) === childDir, "Unsafe directory.");
            walk(childDir, prefix ? `${prefix}/${item.name}` : item.name);
          } catch (error) {
            skip(error, "folder");
          }
        } else if (item.isFile() && /\.md$/i.test(item.name)) {
          const id = prefix ? `${prefix}/${item.name}` : item.name;
          try {
            checkSegment(item.name);
            const note = this.readNote(id, true);
            if (note) {
              notes.push(note);
              seenIds.add(id);
            }
          } catch (error) {
            skip(error, "file");
          }
        }
      }
    };
    walk(rootDir, "");
    for (const id of this.cache.keys()) if (!seenIds.has(id)) this.cache.delete(id);
    return notes;
  }

  async snapshot(previous?: string) {
    if (!this.inFlightScan) {
      this.inFlightScan = (async () => {
        const notes = await this.listNotes();
        const revHash = createHash("sha256");
        for (let i = 0; i < notes.length; i++) {
          const n = notes[i];
          revHash.update(n.id);
          revHash.update("\0");
          revHash.update(n.version ?? "");
          revHash.update("\0");
          revHash.update(n.updatedAt);
          revHash.update("\n");
        }
        return {
          notes,
          revision: revHash.digest("hex"),
          skipReasons: this.skipReasons,
        };
      })().finally(() => {
        this.inFlightScan = null;
      });
    }
    const { notes, revision, skipReasons } = await this.inFlightScan;
    return {
      revision,
      skipped: Object.values(skipReasons).reduce((sum, n) => sum + n, 0),
      skipReasons,
      notes: previous === revision ? undefined : notes,
      demo: this.demo,
      writable: this.writable,
      vaultKey: this.vaultKey,
    };
  }

  async getNote(id: string) {
    this.checkRoot();
    checkId(id);
    let current = directory(this.root, []);
    for (const part of id.split("/").slice(0, -1)) {
      if (!stat(path.join(current, part))) return null;
      current = directory(current, [part]);
    }
    return this.readNote(id);
  }

  private requireWrite() {
    this.checkRoot();
    check(
      this.writable,
      "This vault is read-only. Enable writes in the server configuration."
    );
  }

  async createFolder(folder: string) {
    this.requireWrite();
    check(typeof folder === "string");
    const parts = folder.split("/");
    parts.forEach(checkSegment);
    directory(this.root, parts, true);
  }

  private archive(id: string, text: string, unsaved = false) {
    const history = directory(this.state, ["history", digest(id)], true);
    const stamp = new Date().toISOString().replaceAll(":", "-");
    const revision = `${stamp}-${unsaved ? "unsaved-" : ""}${randomUUID()}.md`;
    publish(path.join(history, revision), text);
  }

  private draftNoteDir(id: string, create = false) {
    return directory(this.state, ["drafts", digest(id)], create);
  }

  private legacyDraftPath(id: string) {
    return path.join(directory(this.state, ["drafts"]), `${digest(id)}.json`);
  }

  async saveDraft(
    id: string,
    text: string,
    baseVersion?: string,
    sessionId: string = DEFAULT_DRAFT_SESSION
  ) {
    this.requireWrite();
    checkId(id);
    validateText(text);
    checkSessionId(sessionId);
    const dir = this.draftNoteDir(id, true);
    const mdFile = path.join(dir, `${sessionId}.md`);
    const metaFile = path.join(dir, `${sessionId}.meta.json`);
    const meta = {
      id,
      sessionId,
      baseVersion: typeof baseVersion === "string" ? baseVersion : undefined,
      savedAt: new Date().toISOString(),
      contentDigest: digest(text),
    };
    // Store raw UTF-8 Markdown verbatim (no JSON escaping bloat) + tiny metadata sidecar.
    publish(mdFile, text, () => this.draftNoteDir(id, true));
    publish(metaFile, JSON.stringify(meta), () => this.draftNoteDir(id, true));
  }

  async listDrafts(id: string): Promise<DraftLookupResult> {
    this.checkRoot();
    checkId(id);
    const draftsRoot = path.join(directory(this.state, []), "drafts");
    if (!stat(draftsRoot)?.isDirectory()) {
      return { drafts: [], unreadableCount: 0 };
    }
    const drafts: DurableDraft[] = [];
    let unreadableCount = 0;

    // 1. Read per-session drafts inside <state>/drafts/<digest(id)>/
    const noteDirPath = path.join(directory(this.state, ["drafts"]), digest(id));
    if (stat(noteDirPath)?.isDirectory()) {
      const noteDir = this.draftNoteDir(id, false);
      const entries = fs.readdirSync(noteDir, { withFileTypes: true });
      const seenSessions = new Set<string>();

      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue;
        if (!entry.isFile()) {
          unreadableCount++;
          continue;
        }
        if (entry.name.endsWith(".meta.json")) {
          const sessionId = entry.name.slice(0, -".meta.json".length);
          seenSessions.add(sessionId);
          try {
            checkSessionId(sessionId);
            const metaRaw = readText(path.join(noteDir, entry.name));
            const meta = JSON.parse(metaRaw) as {
              id?: unknown;
              sessionId?: unknown;
              baseVersion?: unknown;
              savedAt?: unknown;
              contentDigest?: unknown;
            };
            check(
              meta &&
                meta.id === id &&
                meta.sessionId === sessionId &&
                typeof meta.savedAt === "string",
              "Corrupt draft metadata."
            );
            const mdPath = path.join(noteDir, `${sessionId}.md`);
            check(stat(mdPath)?.isFile(), "Missing draft content file.");
            const rawContent = readText(mdPath);
            if (typeof meta.contentDigest === "string") {
              check(
                digest(rawContent) === meta.contentDigest,
                "Draft checksum mismatch."
              );
            }
            drafts.push({
              id,
              sessionId,
              rawContent,
              baseVersion:
                typeof meta.baseVersion === "string"
                  ? meta.baseVersion
                  : undefined,
              savedAt: meta.savedAt,
              source: "disk",
            });
          } catch {
            unreadableCount++;
          }
        }
      }

      // Check for orphan .md files without a matching .meta.json (e.g. interrupted mid-checkpoint)
      for (const entry of entries) {
        if (entry.name.startsWith(".") || !entry.isFile()) continue;
        if (entry.name.endsWith(".md")) {
          const sessionId = entry.name.slice(0, -".md".length);
          if (seenSessions.has(sessionId)) continue;
          try {
            checkSessionId(sessionId);
            const mdPath = path.join(noteDir, entry.name);
            const rawContent = readText(mdPath);
            const info = stat(mdPath);
            drafts.push({
              id,
              sessionId,
              rawContent,
              baseVersion: undefined, // unknown baseVersion -> treated conservatively as stale!
              savedAt: info ? info.mtime.toISOString() : new Date().toISOString(),
              source: "disk",
            });
          } catch {
            unreadableCount++;
          }
        } else if (!entry.name.endsWith(".meta.json")) {
          unreadableCount++;
        }
      }
    } else if (stat(noteDirPath)) {
      unreadableCount++;
    }

    // 2. Also read any legacy Phase 4.2 single-file <state>/drafts/<digest(id)>.json
    const legacyFile = this.legacyDraftPath(id);
    if (stat(legacyFile)) {
      try {
        const parsed = JSON.parse(readText(legacyFile)) as DurableDraft;
        check(
          parsed &&
            parsed.id === id &&
            typeof parsed.rawContent === "string" &&
            typeof parsed.savedAt === "string",
          "Invalid legacy draft."
        );
        drafts.push({
          ...parsed,
          sessionId: parsed.sessionId || "legacy-draft",
          source: "disk",
        });
      } catch {
        unreadableCount++;
      }
    }

    drafts.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    return { drafts, unreadableCount };
  }

  async getDraft(id: string, sessionId?: string): Promise<DurableDraft | null> {
    if (sessionId !== undefined) checkSessionId(sessionId);
    const { drafts, unreadableCount } = await this.listDrafts(id);
    const match = sessionId
      ? drafts.find((d) => d.sessionId === sessionId) ?? null
      : drafts[0] ?? null;
    if (!match && unreadableCount > 0) {
      throw new VaultError(
        `Found ${unreadableCount} unreadable unsaved draft file(s) in Orbit state. Inspect the drafts folder before discarding.`
      );
    }
    return match;
  }

  async clearDraft(id: string, sessionId: string = DEFAULT_DRAFT_SESSION) {
    this.requireWrite();
    checkId(id);
    const draftsRoot = path.join(directory(this.state, []), "drafts");
    if (!stat(draftsRoot)?.isDirectory()) return;

    if (sessionId === "legacy-draft") {
      const legacyFile = this.legacyDraftPath(id);
      if (stat(legacyFile)?.isFile()) {
        fs.unlinkSync(legacyFile);
        syncDirectory(draftsRoot);
      }
      return;
    }

    checkSessionId(sessionId);
    const noteDirPath = path.join(directory(this.state, ["drafts"]), digest(id));
    if (!stat(noteDirPath)?.isDirectory()) return;
    const noteDir = this.draftNoteDir(id, false);
    let removed = false;
    for (const file of [
      path.join(noteDir, `${sessionId}.meta.json`),
      path.join(noteDir, `${sessionId}.md`),
    ]) {
      if (stat(file)?.isFile()) {
        fs.unlinkSync(file);
        removed = true;
      }
    }
    if (removed) {
      syncDirectory(noteDir);
      try {
        if (fs.readdirSync(noteDir).length === 0) {
          fs.rmdirSync(noteDir);
          syncDirectory(draftsRoot);
        }
      } catch {}
    }
  }

  async rescue(id: string, text: string) {
    this.requireWrite();
    checkId(id);
    validateText(text);
    this.archive(id, text, true);
  }

  async rescueDraft(id: string, sessionId?: string) {
    this.requireWrite();
    checkId(id);
    if (sessionId !== undefined) checkSessionId(sessionId);
    const { drafts } = await this.listDrafts(id);
    const draft = sessionId
      ? drafts.find((d) => d.sessionId === sessionId)
      : drafts[0];
    if (!draft) return;
    // Skip duplicate unsaved archive if the exact same text was just archived by direct rescue.
    const existing = await this.history(id);
    if (existing.length > 0 && existing[0].includes("-unsaved-")) {
      try {
        const latest = readText(
          path.join(directory(this.state, ["history", digest(id)]), existing[0])
        );
        if (latest === draft.rawContent) return;
      } catch {}
    }
    this.archive(id, draft.rawContent, true);
  }

  async saveNote(input: SaveNoteInput): Promise<{
    note: VaultNote | null;
    conflict?: VaultConflict;
  }> {
    this.requireWrite();
    check(input);
    const { rawContent } = input;
    validateText(rawContent);
    if (input.id !== undefined) {
      const id = input.id;
      checkId(id);
      check(
        typeof input.expectedVersion === "string",
        "Missing edit version. Reopen the note."
      );
      const parts = id.split("/").slice(0, -1);
      const conflict = (note: VaultNote | null) => ({
        note,
        conflict: {
          noteId: id,
          localContent: rawContent,
          externalContent: note?.rawContent ?? "",
          deleted: !note,
          detectedAt: new Date().toISOString(),
        },
      });
      // If parent folder or file was removed/renamed externally, return a deleted conflict immediately
      // so the UI offers "Save as copy" without forcing a dead-end retry.
      let parentExists = true;
      let walkDir = directory(this.root, []);
      for (const part of parts) {
        if (!stat(path.join(walkDir, part))) {
          parentExists = false;
          break;
        }
        walkDir = directory(walkDir, [part]);
      }
      if (!parentExists) return conflict(null);
      const current = this.readNote(id);
      if (!current) return conflict(null);
      if (current.rawContent === rawContent) {
        if (input.sessionId) {
          await this.clearDraft(id, input.sessionId).catch(() => {});
        }
        return { note: current };
      }
      if (current.version !== input.expectedVersion) return conflict(current);
      this.archive(id, current.rawContent);
      try {
        publish(path.join(this.root, id), rawContent, () => {
          this.checkRoot();
          directory(this.root, parts);
          const rechecked = this.readNote(id);
          if (!rechecked || rechecked.version !== current.version) {
            throw new ConflictError(rechecked);
          }
        });
      } catch (error) {
        if (error instanceof ConflictError) return conflict(error.latest);
        throw error;
      }
      const saved = this.readNote(id);
      if (!saved) return conflict(null);
      if (saved.rawContent !== rawContent) return conflict(saved);
      if (input.sessionId) {
        await this.clearDraft(id, input.sessionId).catch(() => {});
      }
      return { note: saved };
    }

    check(typeof input.folder === "string" && typeof input.title === "string");
    const title = input.title.replace(/\.md$/i, "");
    checkSegment(title);
    check(
      !/[\[\]#|]/.test(title),
      "Avoid brackets, # and | in new note titles."
    );
    const parts = input.folder === "/" ? [] : input.folder.split("/");
    if (input.subfolder !== undefined) {
      check(typeof input.subfolder === "string");
      parts.push(...input.subfolder.split("/"));
    }
    parts.forEach(checkSegment);
    const parent = directory(this.root, parts, true);
    const readNames = () =>
      new Map(
        fs
          .readdirSync(parent)
          .map((name) => [name.normalize().toLowerCase(), name])
      );
    let names = readNames();
    for (let i = 1; i <= 1000; i++) {
      const name = `${title}${i === 1 ? "" : " " + i}.md`;
      checkSegment(name);
      const found = names.get(name.normalize().toLowerCase());
      if (found) {
        if (input.openExisting === true) {
          const note = this.readNote([...parts, found].join("/"));
          check(note);
          return { note };
        }
        continue;
      }
      try {
        publish(path.join(parent, name), rawContent);
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code === "EEXIST") {
          names = readNames();
          if (input.openExisting === true) {
            const existingName = names.get(name.normalize().toLowerCase()) ?? name;
            const note = this.readNote([...parts, existingName].join("/"));
            if (note) return { note };
          }
          continue;
        }
        throw error;
      }
      const saved = this.readNote([...parts, name].join("/"));
      check(
        saved?.rawContent === rawContent,
        "New note changed externally. Keep your draft and check the folder."
      );
      return { note: saved };
    }
    throw new VaultError("Could not choose an unused filename. Pick another title.");
  }

  storageUsage() {
    this.checkRoot();
    const totals = { revisions: 0, drafts: 0, bytes: 0 };
    for (const group of ["history", "drafts"]) {
      if (!stat(path.join(directory(this.state, []), group))?.isDirectory()) continue;
      const base = directory(this.state, [group]);
      for (const name of fs.readdirSync(base)) {
        const entry = stat(path.join(base, name));
        if (group === "drafts" && /^[a-f0-9]{64}\.json$/.test(name) && entry?.isFile() && entry.nlink === 1) {
          totals.drafts++;
          totals.bytes += entry.size;
        }
        if (!entry?.isDirectory() || !/^[a-f0-9]{64}$/.test(name)) continue;
        const folder = directory(this.state, [group, name]);
        for (const file of fs.readdirSync(folder)) {
          if (file.startsWith(".")) continue;
          const info = stat(path.join(folder, file));
          if (!info?.isFile() || info.nlink !== 1) continue;
          totals.bytes += info.size;
          if (file.endsWith(".md")) totals[group === "history" ? "revisions" : "drafts"]++;
        }
      }
    }
    return totals;
  }

  async history(id: string) {
    this.checkRoot();
    checkId(id);
    const base = directory(this.state, ["history"], true);
    if (!stat(path.join(base, digest(id)))) return [];
    return fs
      .readdirSync(directory(base, [digest(id)]))
      .filter((n) => n.endsWith(".md"))
      .sort()
      .reverse();
  }

  async recover(id: string, revision: string): Promise<VaultNote> {
    this.requireWrite();
    checkId(id);
    checkSegment(revision);
    check(revision.endsWith(".md"));
    const dir = directory(this.state, ["history", digest(id)]);
    const rawContent = readText(path.join(dir, revision));
    const saved = (
      await this.saveNote({
        folder: id.includes("/") ? path.dirname(id) : "/",
        title: makeSafeCopyTitle(path.basename(id).slice(0, -3), " (recovered)"),
        rawContent,
      })
    ).note;
    check(saved, "Could not create recovered copy.");
    return saved;
  }

  async createLinkedDraft(input: CreateDraftInput): Promise<VaultNote> {
    this.requireWrite();
    check(
      input &&
        ["agy", "codex", "claude-code"].includes(input.agent) &&
        typeof input.taskPrompt === "string" &&
        typeof input.responseMarkdown === "string" &&
        input.responseMarkdown.trim()
    );
    const source = await this.getNote(input.sourceNoteId);
    check(source, "Source note no longer exists.");
    check(
      !/[#|\[\]]/.test(source.id),
      "This name cannot be represented safely as a WikiLink."
    );
    const draft = buildDraft(
      { ...input, sourceTitle: source.title },
      await this.listNotes()
    );
    const saved = (await this.saveNote(draft)).note;
    check(saved, "Could not create linked draft.");
    return saved;
  }

  private settings() {
    this.checkRoot();
    const stateDir = directory(this.state, []);
    const file = path.join(stateDir, "settings.json");
    const defaults = {
      favorites: this.demo ? DEFAULT_FAVORITE_IDS : [],
      preferences: {} as Partial<OrbitPreferences>,
    };
    if (!stat(file)) return defaults;
    try {
      const settings = JSON.parse(readText(file)) as {
        favorites: string[];
        preferences: Partial<OrbitPreferences>;
      };
      validatePreferences(settings.preferences);
      check(Array.isArray(settings.favorites));
      settings.favorites.forEach(checkId);
      return settings;
    } catch {
      // Preserve corrupt settings file outside active path and fall back to safe defaults
      // so corrupt preferences can never lock the user out of their vault.
      try {
        const stamp = new Date().toISOString().replaceAll(":", "-");
        fs.renameSync(file, path.join(stateDir, `settings.corrupt-${stamp}.json`));
      } catch {}
      return defaults;
    }
  }

  private writeSettings(
    settings: ReturnType<FilesystemRepository["settings"]>
  ) {
    publish(
      path.join(this.state, "settings.json"),
      JSON.stringify(settings),
      () => directory(this.state, [])
    );
  }

  async getFavorites() {
    return this.settings().favorites;
  }
  async getPreferences() {
    return this.settings().preferences;
  }

  async toggleFavorite(id: string) {
    this.checkRoot();
    checkId(id);
    directory(this.root, id.split("/").slice(0, -1));
    check(this.readNote(id));
    const settings = this.settings();
    settings.favorites = settings.favorites.includes(id)
      ? settings.favorites.filter((item) => item !== id)
      : [id, ...settings.favorites];
    this.writeSettings(settings);
    return settings.favorites;
  }

  async savePreferences(patch: Partial<OrbitPreferences>) {
    validatePreferences(patch);
    const settings = this.settings();
    settings.preferences = { ...settings.preferences, ...patch };
    this.writeSettings(settings);
  }
}

export function configuredRepository() {
  return new FilesystemRepository({
    dataDir:
      process.env.ORBIT_DATA_DIR ?? path.join(os.homedir(), ".orbit-local"),
    vault: process.env.ORBIT_VAULT_PATH,
    writable: process.env.ORBIT_ALLOW_WRITES === "1",
  });
}
