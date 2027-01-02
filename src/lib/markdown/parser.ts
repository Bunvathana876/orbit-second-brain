import type {
  BacklinkItem,
  GraphEdge,
  IndexedNote,
  NoteFrontmatter,
  NoteHeading,
  RawWikiLink,
  ResolvedWikiLink,
  TopFolder,
  UnresolvedNode,
  VaultIndex,
  VaultNote,
} from "@/types/orbit";

export const TOP_FOLDERS: TopFolder[] = [
  "Projects",
  "Development",
  "AI Lab",
  "University",
  "Resources",
  "Journal",
];

export const FOLDER_COLORS: Record<TopFolder, string> = {
  Projects: "#FFAE72",
  Development: "#94ACFF",
  "AI Lab": "#C496FF",
  University: "#65E4CB",
  Resources: "#FC92B5",
  Journal: "#F3D478",
};

export function folderColor(folder: string) {
  if (Object.hasOwn(FOLDER_COLORS, folder)) return FOLDER_COLORS[folder];
  const hash = Array.from(folder).reduce(
    (h, c) => (h * 31 + c.charCodeAt(0)) >>> 0,
    0
  );
  return FOLDER_COLORS[TOP_FOLDERS[hash % TOP_FOLDERS.length]];
}

export function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-");
}

function parseYamlArray(rawVal: string): string[] {
  const trimmed = rawVal.trim();
  const value = trimmed.startsWith("[") && trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed;
  return (value.match(/(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^,"'])+/g) ?? [])
    .map(item => item.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

/**
 * Non-destructively separates YAML frontmatter and Markdown body.
 * Never mutates rawContent so round-trip edits preserve line endings and YAML.
 */
export function parseFrontmatter(rawContent: string): {
  frontmatter: NoteFrontmatter;
  body: string;
  bodyStartLine: number;
} {
  const empty: NoteFrontmatter = {
    tags: [],
    aliases: [],
    properties: {},
  };

  const match = rawContent.match(
    /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/
  );
  if (!match) {
    return { frontmatter: empty, body: rawContent, bodyStartLine: 1 };
  }

  const yamlBlock = match[1];
  const fullMatch = match[0];
  const body = rawContent.slice(fullMatch.length);
  const bodyStartLine = fullMatch.split(/\r?\n/).length;

  const properties: Record<string, string | string[] | boolean> =
    Object.create(null);
  const tags: string[] = [];
  const aliases: string[] = [];

  const lines = yamlBlock.split(/\r?\n/);
  let currentListKey: string | null = null;

  for (const line of lines) {
    const listItemMatch = line.match(/^\s*-\s+(.+)$/);
    if (listItemMatch && currentListKey) {
      const itemVal = listItemMatch[1].trim().replace(/^["']|["']$/g, "");
      if (itemVal) {
        const existing = properties[currentListKey];
        const nextArr = Array.isArray(existing)
          ? [...existing, itemVal]
          : [itemVal];
        properties[currentListKey] = nextArr;
        if (currentListKey === "tags") tags.push(itemVal.replace(/^#/, ""));
        if (currentListKey === "aliases") aliases.push(itemVal);
      }
      continue;
    }

    const kvMatch = line.match(/^([\p{L}\p{M}\p{N}_-][\p{L}\p{M}\p{N} _-]*)\s*:\s*(.*)$/u);
    if (!kvMatch) {
      currentListKey = null;
      continue;
    }

    const key = kvMatch[1].trim();
    const rawVal = kvMatch[2].trim();

    if (!rawVal) {
      currentListKey = key;
      properties[key] = [];
      continue;
    }

    currentListKey = null;

    if (key === "tags") {
      const parsed = parseYamlArray(rawVal).map((t) => t.replace(/^#/, ""));
      tags.push(...parsed);
      properties[key] = parsed;
    } else if (key === "aliases") {
      const parsed = parseYamlArray(rawVal);
      aliases.push(...parsed);
      properties[key] = parsed;
    } else if (rawVal === "true" || rawVal === "false") {
      properties[key] = rawVal === "true";
    } else if (rawVal.startsWith("[") && rawVal.endsWith("]")) {
      properties[key] = parseYamlArray(rawVal);
    } else {
      properties[key] = rawVal.replace(/^["']|["']$/g, "");
    }
  }

  return {
    frontmatter: {
      tags: Array.from(new Set(tags)),
      aliases: Array.from(new Set(aliases)),
      demo: properties.demo === true || properties.demo === "true",
      created:
        typeof properties.created === "string" ? properties.created : undefined,
      updated:
        typeof properties.updated === "string" ? properties.updated : undefined,
      agent:
        typeof properties.agent === "string" ? properties.agent : undefined,
      source:
        typeof properties.source === "string" ? properties.source : undefined,
      properties,
    },
    body,
    bodyStartLine,
  };
}

/**
 * Masks fenced code blocks (``` or ~~~) and inline code spans (`...`)
 * while preserving exact newlines so line numbers remain accurate and
 * WikiLinks or #tags inside code examples are ignored.
 */
export function maskCodeSegments(markdownBody: string): string {
  let fence = "";
  const withoutFences = markdownBody.replace(/[^\r\n]+/g, line => {
    const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!fence && !marker) return line;
    if (!fence) fence = marker![1];
    else if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = "";
    return " ".repeat(line.length);
  });

  // Mask inline code spans (`code`) without crossing blank lines
  return withoutFences.replace(/`+[^`\r\n]+`+/g, (segment) =>
    " ".repeat(segment.length)
  );
}

export function extractWikiLinks(
  body: string,
  bodyStartLine = 1,
  maskedBody?: string
): RawWikiLink[] {
  const masked = maskedBody ?? maskCodeSegments(body);
  const originalLines = body.split(/\r?\n/);
  const maskedLines = masked.split(/\r?\n/);
  const links: RawWikiLink[] = [];

  const wikiRegex = /!?\[\[([^\[\]\r\n]+)\]\]|(?<!!)\[([^\[\]\r\n]*)\]\(([^():?#\r\n]+\.md(?:#[^()\r\n]+)?)\)/gi;

  for (let i = 0; i < maskedLines.length; i++) {
    const lineText = maskedLines[i];
    const origLine = originalLines[i] ?? "";
    let match: RegExpExecArray | null;
    wikiRegex.lastIndex = 0;

    while ((match = wikiRegex.exec(lineText)) !== null) {
      let inner = match[1]?.trim();
      if (match[3]) {
        try {
          const path = decodeURIComponent(match[3]);
          if (path.startsWith("/") || /[:\\|\r\n]/.test(path)) continue;
          inner = "./" + path + "|" + match[2];
        } catch { continue; }
      }
      if (!inner) continue;

      const [targetAndHeading, labelPart] = inner.split("|");
      const [targetPart, headingPart] = (targetAndHeading ?? "").split("#");
      if (match[0].startsWith("!") && /[:\\]|^\/\//.test(targetPart.trim())) continue;
      const cleanTarget = (targetPart ?? "").trim().replace(/\.md$/i, "");
      if (!cleanTarget && !headingPart?.trim()) continue;

      links.push({
        raw: match[0],
        target: cleanTarget,
        heading: headingPart?.trim() || undefined,
        label: labelPart?.trim() || undefined,
        line: bodyStartLine + i,
        excerpt: origLine.trim().slice(0, 180),
      });
    }
  }

  return links;
}

export function extractInlineTags(body: string, maskedBody?: string): string[] {
  const masked = maskedBody ?? maskCodeSegments(body);
  const tags = new Set<string>();
  // Match #tag preceded by start-of-line or whitespace, supporting Unicode (Khmer + Latin),
  // while excluding pure hex color strings like #FFAE72 or #06070C when numeric/6-hex
  const tagRegex = /(?:^|[\s(])#([\p{L}\p{M}][\p{L}\p{M}\p{N}_/-]*)/gu;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(masked)) !== null) {
    const candidate = match[1];
    if (
      /^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(candidate) &&
      /[0-9]/.test(candidate)
    )
      continue;
    tags.add(candidate.toLowerCase());
  }

  return Array.from(tags);
}

export function extractHeadings(
  body: string,
  bodyStartLine = 1,
  maskedBody?: string
): NoteHeading[] {
  const masked = maskedBody ?? maskCodeSegments(body);
  const originalLines = body.split(/\r?\n/);
  const maskedLines = masked.split(/\r?\n/);
  const headings: NoteHeading[] = [];

  for (let i = 0; i < maskedLines.length; i++) {
    const m = maskedLines[i].match(/^(#{1,6})\s+(.+)$/);
    if (m) {
      const origMatch = (originalLines[i] ?? "").match(/^(#{1,6})\s+(.+)$/);
      const text = (origMatch ? origMatch[2] : m[2]).trim();
      headings.push({
        level: m[1].length,
        text,
        slug: slugifyHeading(text),
        line: bodyStartLine + i,
      });
    }
  }

  return headings;
}

export function createCleanExcerpt(
  body: string,
  fallbackTitle: string
): string {
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l.length > 0 &&
        !l.startsWith("#") &&
        !l.startsWith("```") &&
        !l.startsWith("~~~") &&
        !l.startsWith("---") &&
        !l.startsWith(">") &&
        !l.startsWith("|")
    );

  if (lines.length === 0) return fallbackTitle;

  const joined = lines.slice(0, 2).join(" ");
  return joined
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/^>\s*/, "")
    .replace(/[*_`~]/g, "")
    .slice(0, 165);
}

export function countWords(body: string): number {
  const cleaned = body.replace(/[#*`>\[\]|_-]/g, " ").trim();
  if (!cleaned) return 0;
  // Count space-delimited tokens + Khmer continuous script segments reasonably
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  return tokens.length;
}

function normalizeLookupKey(input: string): string {
  return input.normalize().trim().replace(/\.md$/i, "").toLowerCase();
}

function parseNote(note: VaultNote) {
  const { frontmatter, body, bodyStartLine } = parseFrontmatter(
    note.rawContent
  );
  const masked = maskCodeSegments(body);
  return {
    frontmatter,
    body,
    search: {
      title: note.title.toLowerCase(),
      path: normalizeLookupKey(note.path),
      body: body.toLowerCase(),
      folder: note.folder.toLowerCase(),
      aliases: frontmatter.aliases.map((a) => a.toLowerCase()),
    },
    rawLinks: extractWikiLinks(body, bodyStartLine, masked),
    tags: Array.from(
      new Set([
        ...frontmatter.tags.map((t) => t.toLowerCase()),
        ...extractInlineTags(body, masked),
      ])
    ),
    headings: extractHeadings(body, bodyStartLine, masked),
    blockIds: body.includes("^")
      ? Array.from(masked.matchAll(/(?:^|[ \t])(\^[A-Za-z0-9-]+)[ \t]*$/gm), m => m[1])
      : [],
    excerpt: createCleanExcerpt(body, note.title),
    wordCount: countWords(body),
  };
}

// Unchanged file objects survive polls and reuse their parsed Markdown.
const parsedNotes = new WeakMap<VaultNote, ReturnType<typeof parseNote>>();

// Ordinary prose edits update search and the reader without rerunning the force layout.
export function updateVaultIndex(
  notes: VaultNote[],
  previous?: VaultIndex
): VaultIndex {
  if (!previous || notes.length !== previous.notes.length)
    return buildVaultIndex(notes);
  let updated: IndexedNote[] | null = null;
  let updatedById: Record<string, IndexedNote> | null = null;
  for (const [i, note] of notes.entries()) {
    const prior = previous.notes[i];
    if (prior.id !== note.id) return buildVaultIndex(notes);
    if (
      prior.version === note.version &&
      prior.rawContent === note.rawContent &&
      prior.updatedAt === note.updatedAt
    )
      continue;
    const { rawLinks, ...parsed } = parseNote(note);
    parsedNotes.set(note, { rawLinks, ...parsed });
    if (
      JSON.stringify(parsed.frontmatter.aliases) !==
        JSON.stringify(prior.frontmatter.aliases) ||
      JSON.stringify(parsed.tags) !== JSON.stringify(prior.tags) ||
      JSON.stringify(parsed.blockIds) !== JSON.stringify(prior.blockIds) ||
      JSON.stringify(parsed.headings) !== JSON.stringify(prior.headings) ||
      rawLinks.length !== prior.outgoingLinks.length ||
      rawLinks.some((link, j) => {
        const old = prior.outgoingLinks[j];
        return (
          link.raw !== old.raw ||
          link.line !== old.line ||
          link.excerpt !== old.excerpt
        );
      })
    )
      return buildVaultIndex(notes);
    if (!updated) updated = previous.notes.slice();
    if (!updatedById) updatedById = { ...previous.notesById };
    const nextIndexed: IndexedNote = { ...prior, ...note, ...parsed };
    updated[i] = nextIndexed;
    updatedById[note.id] = nextIndexed;
  }
  if (!updated || !updatedById) return previous;
  return {
    ...previous,
    notes: updated,
    notesById: updatedById,
  };
}

/**
 * Builds the full in-memory search & link graph index across all notes.
 */
function relativePath(source: string, target: string) {
  const parts = normalizeLookupKey(source).split("/").slice(0, -1);
  for (const segment of target.split("/")) {
    if (segment === ".") continue;
    if (segment === "..") {
      if (!parts.length) return "";
      parts.pop();
    } else if (segment) parts.push(segment);
    else return "";
  }
  return parts.join("/");
}

export function buildVaultIndex(notes: VaultNote[]): VaultIndex {
  const byExactPath = new Map<string, VaultNote>();
  const byTitle = new Map<string, VaultNote[]>();
  const byAlias = new Map<string, VaultNote[]>();

  for (const note of notes) {
    const pathKey = normalizeLookupKey(note.path);
    byExactPath.set(pathKey, note);

    const titleKey = normalizeLookupKey(note.title);
    const titleBucket = byTitle.get(titleKey);
    if (titleBucket) titleBucket.push(note);
    else byTitle.set(titleKey, [note]);
  }

  const parsedMap = new Map<string, ReturnType<typeof parseNote>>();
  for (const note of notes) {
    const parsed = parsedNotes.get(note) ?? parseNote(note);
    parsedNotes.set(note, parsed);
    parsedMap.set(note.id, parsed);
    for (const alias of parsed.frontmatter.aliases) {
      const aliasKey = normalizeLookupKey(alias);
      if (aliasKey) {
        const aliasBucket = byAlias.get(aliasKey);
        if (aliasBucket) aliasBucket.push(note);
        else byAlias.set(aliasKey, [note]);
      }
    }
  }

  const backlinksByTarget = new Map<string, BacklinkItem[]>();
  const outgoingBySource = new Map<string, ResolvedWikiLink[]>();
  const edgeMap = new Map<string, GraphEdge>();
  const unresolvedMap = new Map<string, Set<string>>();

  for (const note of notes) {
    const parsed = parsedMap.get(note.id)!;
    const resolvedList: ResolvedWikiLink[] = [];

    for (const rawLink of parsed.rawLinks) {
      const key = normalizeLookupKey(rawLink.target);
      let targetId: string | null = null;
      let status: ResolvedWikiLink["status"] = "unresolved";
      let candidateIds: string[] | undefined;

      const relative = /^\.\.?\//.test(key);
      const exact = byExactPath.get(relative ? relativePath(note.path, key) : key.replace(/^\//, ""));
      const matches = !key
        ? [note]
        : relative ? (exact ? [exact] : [])
        : key.includes("/") && exact
          ? [exact]
          : (byTitle.get(key) ?? byAlias.get(key) ?? []);
      if (matches.length === 1) {
        targetId = matches[0].id;
        const heading = rawLink.heading;
        const target = parsedMap.get(targetId)!;
        const found = !heading || (heading.startsWith("^")
          ? target.blockIds.filter(id => id === heading).length === 1
          : target.headings.some(h => h.slug === slugifyHeading(heading)));
        status = found ? "resolved" : "missing-heading";
      } else if (matches.length > 1) {
        status = "ambiguous";
        candidateIds = matches.map((c) => c.id);
      }

      const resolved: ResolvedWikiLink = {
        ...rawLink,
        sourceId: note.id,
        targetId,
        candidateIds,
        status,
      };
      resolvedList.push(resolved);

      if (status === "resolved" && targetId && targetId !== note.id) {
        const pair = [note.id, targetId].sort();
        const edgeId = `link:${pair[0]}->${pair[1]}`;
        if (!edgeMap.has(edgeId)) {
          edgeMap.set(edgeId, {
            id: edgeId,
            sourceId: note.id,
            targetId,
            kind: "wikilink",
          });
        }

        const existingBacklinks = backlinksByTarget.get(targetId) ?? [];
        existingBacklinks.push({
          sourceId: note.id,
          sourceTitle: note.title,
          sourcePath: note.path,
          sourceFolder: note.folder,
          line: rawLink.line,
          excerpt: rawLink.excerpt,
          heading: rawLink.heading,
        });
        backlinksByTarget.set(targetId, existingBacklinks);
      } else if (!targetId) {
        const unresolvedTitle =
          rawLink.target.split("/").pop() ?? rawLink.target;
        const ghostId = `unresolved:${normalizeLookupKey(unresolvedTitle)}`;
        const refs = unresolvedMap.get(ghostId) ?? new Set<string>();
        refs.add(note.id);
        unresolvedMap.set(ghostId, refs);
      }
    }

    outgoingBySource.set(note.id, resolvedList);
  }

  const folderCounts: Record<string, number> = Object.create(null);
  for (const name of TOP_FOLDERS) {
    if (notes.some((note) => note.folder === name)) folderCounts[name] = 0;
  }

  const tagCounts = new Map<string, number>();
  const indexedNotes: IndexedNote[] = [];
  const notesById: Record<string, IndexedNote> = {};
  const notesByFolder = new Map<TopFolder, IndexedNote[]>();

  for (const note of notes) {
    const parsed = parsedMap.get(note.id)!;
    const outgoingLinks = outgoingBySource.get(note.id) ?? [];
    const backlinks = backlinksByTarget.get(note.id) ?? [];

    const uniqueNeighbors = new Set<string>();
    for (const out of outgoingLinks) {
      if (
        out.status === "resolved" &&
        out.targetId &&
        out.targetId !== note.id
      ) {
        uniqueNeighbors.add(out.targetId);
      }
    }
    for (const inc of backlinks) {
      if (inc.sourceId !== note.id) {
        uniqueNeighbors.add(inc.sourceId);
      }
    }

    const degree = uniqueNeighbors.size;
    const indexed: IndexedNote = {
      ...note,
      hasDuplicateTitle: byTitle.get(normalizeLookupKey(note.title))!.length > 1,
      search: parsed.search,
      frontmatter: parsed.frontmatter,
      body: parsed.body,
      excerpt: parsed.excerpt,
      tags: parsed.tags,
      headings: parsed.headings,
      blockIds: parsed.blockIds,
      outgoingLinks,
      backlinks,
      degree,
      isOrphan: degree === 0,
      wordCount: parsed.wordCount,
    };

    indexedNotes.push(indexed);
    notesById[note.id] = indexed;
    folderCounts[note.folder] = (folderCounts[note.folder] ?? 0) + 1;

    const folderGroup = notesByFolder.get(note.folder) ?? [];
    folderGroup.push(indexed);
    notesByFolder.set(note.folder, folderGroup);

    for (const t of parsed.tags) {
      tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
    }
  }

  // Build subtle intra-folder constellation filaments for Black Hole & Galaxy views
  // so each folder forms an organic star constellation mesh like reference/second-brain.mp4
  const constellationEdges: GraphEdge[] = [];
  for (const group of notesByFolder.values()) {
    if (group.length < 2) continue;

    // Connect notes within a folder into a light spanning constellation + real intra-folder links
    const nonOrphans = group.filter((n) => !n.isOrphan);
    const list = nonOrphans.length >= 2 ? nonOrphans : group;
    for (let i = 0; i < list.length - 1; i++) {
      // Skip connecting explicit orphan notes so unlinked notes visibly stand apart
      if (list[i].isOrphan || list[i + 1].isOrphan) continue;
      const a = list[i].id;
      const b = list[i + 1].id;
      constellationEdges.push({
        id: `constellation:${a}->${b}`,
        sourceId: a,
        targetId: b,
        kind: "constellation",
      });
      if (i + 2 < list.length && !list[i + 2].isOrphan && list.length <= 12) {
        const c = list[i + 2].id;
        constellationEdges.push({
          id: `constellation:${a}->${c}`,
          sourceId: a,
          targetId: c,
          kind: "constellation",
        });
      }
    }
  }

  const unresolvedNodes: UnresolvedNode[] = [];
  for (const [ghostId, refSet] of unresolvedMap.entries()) {
    const rawName = ghostId.replace(/^unresolved:/, "");
    // Recover original display casing from first note referencing it
    let prettyTitle = rawName;
    for (const refNoteId of refSet) {
      const found = (outgoingBySource.get(refNoteId) ?? []).find(
        (l) =>
          !l.targetId &&
          normalizeLookupKey(l.target.split("/").pop() ?? l.target) === rawName
      );
      if (found) {
        prettyTitle = found.target.split("/").pop() ?? found.target;
        break;
      }
    }
    unresolvedNodes.push({
      id: ghostId,
      title: prettyTitle,
      referencedByIds: Array.from(refSet),
    });
  }

  const edges = Array.from(edgeMap.values());
  const allTags = Array.from(tagCounts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

  return {
    spatialNotes: indexedNotes.map(({ id, folder, degree, isOrphan }) => ({
      id,
      folder,
      degree,
      isOrphan,
    })),
    notes: indexedNotes,
    notesById,
    edges,
    constellationEdges,
    unresolvedNodes,
    folderCounts,
    allTags,
    totalRealLinks: edges.length,
  };
}

// Textareas expose LF even when the source uses CRLF. Preserve unchanged lines byte-for-byte.
export function preserveLineEndings(original: string, next: string) {
  if (!original.includes("\r")) return next;
  const old = original.split(/(?<=\n)|(?<=\r)(?!\n)/);
  const lines = next.split(/(?<=\n)/);
  let start = 0;
  while (
    start < lines.length &&
    old[start]?.replace(/\r\n?/, "\n") === lines[start]
  )
    start++;
  let suffix = 0;
  while (
    suffix < Math.min(old.length, lines.length) - start &&
    old[old.length - 1 - suffix].replace(/\r\n?/, "\n") ===
      lines[lines.length - 1 - suffix]
  )
    suffix++;
  const ending = original.match(/\r\n?|\n/)?.[0] ?? "\n";
  return (
    old.slice(0, start).join("") +
    lines
      .slice(start, lines.length - suffix)
      .join("")
      .replaceAll("\n", ending) +
    old.slice(old.length - suffix).join("")
  );
}
