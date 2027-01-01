import {
  configuredRepository,
  VaultError,
} from "../../../lib/vault/filesystem.ts";

export const runtime = "nodejs";
let repository: ReturnType<typeof configuredRepository> | undefined;

function reply(value: unknown, status = 200) {
  return Response.json(value ?? null, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request) {
  const host = request.headers.get("host");
  const contentType = request.headers.get("content-type") ?? "";
  if (
    !host ||
    !/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host) ||
    request.headers.get("origin") !== "http://" + host ||
    !(
      contentType === "application/json" ||
      contentType.startsWith("application/json;")
    )
  ) {
    return reply("Local requests only.", 403);
  }

  const maxBodyBytes = 20 * 1024 * 1024;
  const lengthHeader = request.headers.get("content-length");
  if (lengthHeader !== null) {
    const length = Number(lengthHeader);
    if (!Number.isSafeInteger(length) || length <= 0 || length > maxBodyBytes) {
      return reply("Invalid request size.", 413);
    }
  }

  try {
    const rawBytes = await request.arrayBuffer();
    if (rawBytes.byteLength <= 0 || rawBytes.byteLength > maxBodyBytes) {
      return reply("Invalid request size.", 413);
    }
    const { action, input, vaultKey } = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(rawBytes)
    );
    const vault = (repository ??= configuredRepository());
    if (
      vaultKey !== vault.vaultKey &&
      (vaultKey !== undefined || action !== "snapshot")
    ) {
      return reply(
        "Vault changed. Copy any unsaved text before reloading.",
        409
      );
    }
    switch (action) {
      case "snapshot":
        return reply(await vault.snapshot(input));
      case "get":
        return reply(await vault.getNote(input));
      case "save":
        return reply(await vault.saveNote(input));
      case "folder":
        return reply(await vault.createFolder(input));
      case "draft":
        return reply(await vault.createLinkedDraft(input));
      case "draftSave":
        return reply(
          await vault.saveDraft(
            input?.id,
            input?.rawContent,
            input?.baseVersion,
            input?.sessionId
          )
        );
      case "draftGet":
        return reply(
          await vault.getDraft(
            typeof input === "string" ? input : input?.id,
            typeof input === "string" ? undefined : input?.sessionId
          )
        );
      case "draftList":
        return reply(await vault.listDrafts(input));
      case "draftClear":
        return reply(
          await vault.clearDraft(
            typeof input === "string" ? input : input?.id,
            typeof input === "string" ? undefined : input?.sessionId
          )
        );
      case "rescue":
        return reply(await vault.rescue(input?.id, input?.rawContent));
      case "rescueDraft":
        return reply(await vault.rescueDraft(input?.id, input?.sessionId));
      case "usage":
        return reply(vault.storageUsage());
      case "history":
        return reply(await vault.history(input));
      case "recover":
        return reply(await vault.recover(input?.id, input?.revision));
      case "favorites":
        return reply(await vault.getFavorites());
      case "star":
        return reply(await vault.toggleFavorite(input));
      case "preferences":
        return reply(await vault.getPreferences());
      case "settings":
        return reply(await vault.savePreferences(input));
      default:
        return reply("Unknown vault action.", 400);
    }
  } catch (error) {
    if (error instanceof VaultError) return reply(error.message, 400);
    if (error instanceof SyntaxError) return reply("Invalid JSON request.", 400);
    return reply(
      "Cannot access vault. Check configuration, file permissions and UTF-8 encoding.",
      500
    );
  }
}
