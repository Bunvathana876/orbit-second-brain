import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import type {
  CreateDraftInput,
  OrbitPreferences,
  SaveNoteInput,
  VaultNote,
  VaultRepository,
} from "@/types/orbit";
import { buildDraft, DEFAULT_PREFERENCES } from "./repository.ts";
import { DEFAULT_FAVORITE_IDS, DEMO_VAULT_NOTES } from "./demoVaultData.ts";

export class VaultError extends Error {}

function check(
  condition: unknown,
  message = "Invalid vault request."
): asserts condition {
  if (!condition) throw new VaultError(message);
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
      "Linked and special files are blocked."
    );
    check(info.size <= maxSize, "A file exceeds the 8 MiB limit.");
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      fs.readFileSync(fd)
    );
  } finally {
    fs.closeSync(fd);
  }
}

// New files use link(2) for exclusive publication. Updates replace only a rechecked version.
function publish(file: string, text: string, replace?: () => void) {
  const parent = path.dirname(file);
  const temp = path.join(parent, `.orbit-${randomUUID()}.tmp`);
  const fd = fs.openSync(temp, "wx", 0o600);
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
  } finally {
    if (fs.realpathSync(parent) === parent && stat(temp)) fs.unlinkSync(temp);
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
    galaxyPreset: ["galaxy", "spiral", "orbits", "deep-field", "minimal"],
    labelDensity: ["minimal", "smart", "all"],
    neighborDepth: [1, 2],
  };
  for (const [key, value] of Object.entries(patch)) {
    check(Object.hasOwn(DEFAULT_PREFERENCES, key));
    if (options[key]) check(options[key].includes(value));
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
  private skipped = 0;
  private cache = new Map<string, { stamp: string; note: VaultNote }>();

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
    this.state = directory(data, [digest(this.root)], true);
    if (this.demo && !stat(path.join(this.state, "seeded"))) {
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
      "Linked and special files are blocked."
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
    this.skipped = 0;
    const notes: VaultNote[] = [];
    const walk = (parts: string[]) => {
      const folder = directory(this.root, parts);
      for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
        if (item.name.startsWith(".") || item.isSymbolicLink()) continue;
        if (item.isDirectory()) walk([...parts, item.name]);
        else if (item.isFile() && /\.md$/i.test(item.name)) {
          const id = [...parts, item.name].join("/");
          try {
            checkId(id);
            const note = this.readNote(id, true);
            if (note) notes.push(note);
          } catch (error) {
            const code = (error as NodeJS.ErrnoException).code;
            if (
              !(error instanceof VaultError) &&
              ![
                "ERR_ENCODING_INVALID_ENCODED_DATA",
                "EACCES",
                "EPERM",
                "ENOENT",
              ].includes(code ?? "")
            )
              throw error;
            this.skipped++;
          }
        }
      }
    };
    walk([]);
    const ids = new Set(notes.map((n) => n.id));
    for (const id of this.cache.keys()) if (!ids.has(id)) this.cache.delete(id);
    return notes;
  }

  async snapshot(previous?: string) {
    const notes = await this.listNotes();
    const revision = digest(
      JSON.stringify(notes.map((n) => [n.id, n.version, n.updatedAt]))
    );
    return {
      revision,
      skipped: this.skipped,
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

  async rescue(id: string, text: string) {
    this.requireWrite();
    checkId(id);
    validateText(text);
    this.archive(id, text, true);
  }

  async saveNote(input: SaveNoteInput) {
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
      directory(this.root, parts);
      const current = this.readNote(id);
      check(
        current,
        "Note removed externally. Keep your text and save a copy."
      );
      const conflict = (note: VaultNote) => ({
        note,
        conflict: {
          noteId: id,
          localContent: rawContent,
          externalContent: note.rawContent,
          detectedAt: new Date().toISOString(),
        },
      });
      if (current.rawContent === rawContent) return { note: current };
      if (current.version !== input.expectedVersion) return conflict(current);
      this.archive(id, current.rawContent);
      publish(path.join(this.root, id), rawContent, () => {
        this.checkRoot();
        directory(this.root, parts);
        check(
          this.readNote(id)?.version === current.version,
          "Note changed during save. Retry to resolve the conflict."
        );
      });
      const saved = this.readNote(id);
      check(saved, "Note removed during save. Keep your text and save a copy.");
      return saved.rawContent === rawContent
        ? { note: saved }
        : conflict(saved);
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
    const names = new Map(
      fs
        .readdirSync(parent)
        .map((name) => [name.normalize().toLowerCase(), name])
    );
    for (let i = 1; ; i++) {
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
      publish(path.join(parent, name), rawContent);
      const saved = this.readNote([...parts, name].join("/"));
      check(
        saved?.rawContent === rawContent,
        "New note changed externally. Keep your draft and check the folder."
      );
      return { note: saved };
    }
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

  async recover(id: string, revision: string) {
    this.requireWrite();
    checkId(id);
    checkSegment(revision);
    check(revision.endsWith(".md"));
    const dir = directory(this.state, ["history", digest(id)]);
    const rawContent = readText(path.join(dir, revision));
    return (
      await this.saveNote({
        folder: id.includes("/") ? path.dirname(id) : "/",
        title: path.basename(id).slice(0, -3) + " (recovered)",
        rawContent,
      })
    ).note;
  }

  async createLinkedDraft(input: CreateDraftInput) {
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
    return (await this.saveNote(draft)).note;
  }

  private settings() {
    this.checkRoot();
    const file = path.join(directory(this.state, []), "settings.json");
    if (!stat(file))
      return {
        favorites: this.demo ? DEFAULT_FAVORITE_IDS : [],
        preferences: {},
      };
    const settings = JSON.parse(readText(file)) as {
      favorites: string[];
      preferences: Partial<OrbitPreferences>;
    };
    validatePreferences(settings.preferences);
    check(Array.isArray(settings.favorites));
    settings.favorites.forEach(checkId);
    return settings;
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
