import type { IndexedNote } from "@/types/orbit";

export function searchNotes(
  notes: IndexedNote[],
  query: string,
  folder = "",
  selectedTag: string | null = null,
  favorites: string[] = [],
  limit = Infinity
) {
  const q = query.trim().toLowerCase();
  const pathQuery = q.normalize().replace(/\.md$/, "");
  const scored: { note: IndexedNote; score: number }[] = [];

  for (const note of notes) {
    if (folder && note.folder !== folder) continue;
    if (selectedTag && !note.tags.includes(selectedTag)) continue;

    if (!q) {
      const favBonus = favorites.includes(note.id) ? 20 : 0;
      scored.push({ note, score: favBonus + note.degree });
      continue;
    }

    let score = 0;
    const titleLower = note.search.title;
    const folderLower = note.search.folder;
    const bodyLower = note.search.body;

    if (note.search.path === pathQuery && (q.includes("/") || q.endsWith(".md"))) score += 260;
    else if (titleLower === q) score += 120;
    else if (titleLower.startsWith(q)) score += 80;
    else if (titleLower.includes(q)) score += 55;

    if (note.search.aliases.some((a) => a.includes(q))) {
      score += 45;
    }
    if (note.tags.some((t) => t.includes(q.replace(/^#/, "")))) {
      score += 38;
    }
    if (folderLower.includes(q)) score += 20;
    if (bodyLower.includes(q)) score += 16;

    if (score > 0) {
      scored.push({ note, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.note);
}
