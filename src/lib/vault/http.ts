import type {
  CreateDraftInput,
  OrbitPreferences,
  SaveNoteInput,
  VaultNote,
  VaultRepository,
} from "@/types/orbit";
import { DemoVaultRepository } from "./repository";

interface Snapshot {
  vaultKey: string;
  demo: boolean;
  writable: boolean;
  notes?: VaultNote[];
  skipped: number;
  revision: string;
}

class HttpVaultRepository implements VaultRepository {
  readonly kind = "filesystem";
  private vaultKey?: string;
  demo = false;
  writable = false;

  private async request<T>(action: string, input?: unknown): Promise<T> {
    const response = await fetch("/api/vault", {
      method: "POST",
      keepalive: action === "settings",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, input, vaultKey: this.vaultKey }),
    });
    const value = await response.json();
    if (!response.ok)
      throw new Error(
        typeof value === "string" ? value : "Vault request failed."
      );
    return value;
  }

  async snapshot(revision?: string) {
    const snapshot = await this.request<Snapshot>("snapshot", revision);
    this.vaultKey = snapshot.vaultKey;
    this.demo = snapshot.demo;
    this.writable = snapshot.writable;
    return snapshot;
  }

  async listNotes() {
    return (await this.snapshot()).notes!;
  }
  getNote(id: string) {
    return this.request<VaultNote | null>("get", id);
  }
  saveNote(input: SaveNoteInput) {
    return this.request<Awaited<ReturnType<VaultRepository["saveNote"]>>>(
      "save",
      input
    );
  }
  createLinkedDraft(input: CreateDraftInput) {
    return this.request<VaultNote>("draft", input);
  }
  getFavorites() {
    return this.request<string[]>("favorites");
  }
  toggleFavorite(id: string) {
    return this.request<string[]>("star", id);
  }
  getPreferences() {
    return this.request<Partial<OrbitPreferences>>("preferences");
  }
  savePreferences(patch: Partial<OrbitPreferences>) {
    return this.request<void>("settings", patch);
  }
  createFolder(folder: string) {
    return this.request<void>("folder", folder);
  }
  // Start oversized requests while the close warning is still open.
  async rescue(id: string, rawContent: string, phase: string) {
    const body = JSON.stringify({
      action: "rescue",
      input: { id, rawContent },
      vaultKey: this.vaultKey,
    });
    const payload = new Blob([body], { type: "application/json" });
    if (payload.size > 60 * 1024) {
      if (phase === "beforeunload") await this.request("rescue", { id, rawContent });
    } else if (phase === "pagehide" && !navigator.sendBeacon("/api/vault", payload)) {
      throw new Error("Exit snapshot could not be queued. Save before closing.");
    }
  }
  history(id: string) {
    return this.request<string[]>("history", id);
  }
  recover(id: string, revision: string) {
    return this.request<VaultNote>("recover", { id, revision });
  }
}

export const defaultRepository =
  process.env.NEXT_PUBLIC_ORBIT_BROWSER_DEMO === "1"
    ? new DemoVaultRepository()
    : new HttpVaultRepository();
