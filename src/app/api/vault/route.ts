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
  if (
    !host ||
    !/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host) ||
    request.headers.get("origin") !== "http://" + host ||
    request.headers.get("content-type") !== "application/json"
  ) {
    return reply("Local requests only.", 403);
  }

  const length = Number(request.headers.get("content-length"));
  if (
    !Number.isSafeInteger(length) ||
    length <= 0 ||
    length > 20 * 1024 * 1024
  ) {
    return reply("Invalid request size.", 413);
  }
  try {
    const { action, input, vaultKey } = await request.json();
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
      case "rescue":
        return reply(await vault.rescue(input.id, input.rawContent));
      case "history":
        return reply(await vault.history(input));
      case "recover":
        return reply(await vault.recover(input.id, input.revision));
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
    return reply(
      "Cannot access vault. Check configuration, file permissions and UTF-8 encoding.",
      500
    );
  }
}
