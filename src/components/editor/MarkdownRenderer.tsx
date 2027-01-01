"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  FilePlus2,
  Info,
  Lightbulb,
  Link2,
} from "lucide-react";
import { ResolvedWikiLink, VaultIndex } from "@/types/orbit";
import { slugifyHeading } from "@/lib/markdown/parser";

interface MarkdownRendererProps {
  body: string;
  outgoingLinks: ResolvedWikiLink[];
  index: VaultIndex;
  renderChoices: (label: string, ids: string[], heading?: string) => React.ReactNode;
  onNavigateNote: (noteId: string, heading?: string) => void;
  onCreateMissingNote: (title: string) => void;
}

function CodeBlockCard({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="my-4 overflow-hidden rounded-xl bg-[#0B0C12] ring-1 ring-white/[0.08]">
      <div className="flex items-center justify-between border-b border-white/[0.06] bg-orbit-elevated/50 px-3.5 py-1.5">
        <span className="font-mono text-[11px] text-orbit-muted">
          {lang || "text"}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label="Copy code block"
          className="flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[11px] text-orbit-secondary hover:bg-orbit-hover hover:text-orbit-ivory"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-orbit-university" strokeWidth={1.6} />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" strokeWidth={1.5} />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-[13px] leading-relaxed text-orbit-text/95">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Safe React AST Markdown renderer.
 * Never uses dangerouslySetInnerHTML, preventing executable HTML, remote tracking pixels,
 * or script injection from Markdown notes or pasted AI drafts.
 */
export function MarkdownRenderer({
  body,
  outgoingLinks,
  index,
  renderChoices,
  onNavigateNote,
  onCreateMissingNote,
}: MarkdownRendererProps) {
  const resolveInlineWikiLink = (rawInner: string) => {
    const [targetAndHeading, labelPart] = rawInner.split("|");
    const [targetPart, headingPart] = (targetAndHeading ?? "").split("#");
    const cleanTarget = (targetPart ?? "").trim().replace(/\.md$/i, "");
    const displayLabel =
      labelPart?.trim() ||
      (headingPart
        ? `${cleanTarget} § ${headingPart.trim()}`
        : cleanTarget.split("/").pop() || cleanTarget);

    // Match against pre-resolved links from the indexer first
    const matched = outgoingLinks.find(
      (l) =>
        l.target.toLowerCase() === cleanTarget.toLowerCase() &&
        (l.heading ?? "") === (headingPart?.trim() ?? "")
    );

    if (matched?.status === "ambiguous") {
      return renderChoices(displayLabel, matched.candidateIds ?? [], matched.heading);
    }
    if (matched?.targetId && index.notesById[matched.targetId]) {
      const missingHeading = matched.status === "missing-heading";
      return (
        <button
          type="button"
          onClick={() => onNavigateNote(matched.targetId!, matched.heading)}
          title={
            missingHeading
              ? `Missing heading — opens ${matched.targetId}`
              : `Open ${matched.targetId}`
          }
          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.93em] font-medium transition-colors ${
            missingHeading
              ? "bg-orbit-journal/15 text-orbit-journal ring-1 ring-orbit-journal/35 hover:bg-orbit-journal/25"
              : "bg-orbit-development/15 text-orbit-development hover:bg-orbit-development/25 hover:text-orbit-ivory"
          }`}
        >
          <Link2 className="h-3 w-3 shrink-0" strokeWidth={1.6} />
          <span>{displayLabel}</span>
          {missingHeading && (
            <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={1.6} />
          )}
        </button>
      );
    }

    // Fallback direct lookup in case live editor preview hasn't been saved yet
    const candidates = matched ? [] : index.notes.filter(
      (n) =>
        n.path.replace(/\.md$/i, "").toLowerCase() ===
          cleanTarget.toLowerCase() ||
        n.title.toLowerCase() === cleanTarget.toLowerCase()
    );
    if (candidates.length > 1) {
      return renderChoices(displayLabel, candidates.map((n) => n.id), headingPart?.trim());
    }
    const [directFound] = candidates;
    if (directFound) {
      return (
        <button
          type="button"
          onClick={() =>
            onNavigateNote(directFound.id, headingPart?.trim() || undefined)
          }
          className="inline-flex items-center gap-1 rounded bg-orbit-development/15 px-1.5 py-0.5 text-[0.93em] font-medium text-orbit-development transition-colors hover:bg-orbit-development/25 hover:text-orbit-ivory"
        >
          <Link2 className="h-3 w-3 shrink-0" strokeWidth={1.6} />
          <span>{displayLabel}</span>
        </button>
      );
    }

    // Unresolved / Missing link — clearly flagged with click-to-create
    return (
      <button
        type="button"
        onClick={() => onCreateMissingNote(cleanTarget)}
        title={`Unresolved link "${cleanTarget}" — click to create note`}
        className="inline-flex items-center gap-1 rounded border border-dashed border-orbit-resources/50 bg-orbit-resources/10 px-1.5 py-0.5 text-[0.92em] text-orbit-resources transition-colors hover:bg-orbit-resources/20"
      >
        <FilePlus2 className="h-3 w-3 shrink-0" strokeWidth={1.6} />
        <span>{displayLabel}</span>
      </button>
    );
  };

  const renderInline = (text: string, keyPrefix: string): React.ReactNode[] => {
    const block = text.match(/(?:^|[ \t])(\^[A-Za-z0-9-]+)[ \t]*$/);
    if (block) text = text.slice(0, block.index);
    // Tokenize inline code, WikiLinks, bold, italic, and #tags safely
    const tokenRegex =
      /(`[^`]+`|!?\[\[[^\[\]\r\n]+\]\]|(?<!!)\[[^\[\]\r\n]*\]\([^():?#\r\n]+\.[mM][dD](?:#[^()\r\n]+)?\)|\*\*[^*]+\*\*|\*[^*\s][^*]*\*|(?:^|\s)#[\p{L}\p{M}][\p{L}\p{M}\p{N}_/-]{1,40})/gu;
    const nodes: React.ReactNode[] = [];
    let lastIdx = 0;
    let match: RegExpExecArray | null;
    let part = 0;

    while ((match = tokenRegex.exec(text)) !== null) {
      if (match.index > lastIdx) {
        nodes.push(text.slice(lastIdx, match.index));
      }
      const token = match[0];
      const key = `${keyPrefix}-${part++}`;

      if (token.startsWith("`") && token.endsWith("`")) {
        nodes.push(
          <code
            key={key}
            className="rounded bg-orbit-elevated px-1.5 py-0.5 font-mono text-[0.86em] text-orbit-ivory ring-1 ring-white/[0.07]"
          >
            {token.slice(1, -1)}
          </code>
        );
      } else if (token.startsWith("![[")) {
        const link = outgoingLinks.find(l => l.raw === token);
        const target = link?.targetId && index.notesById[link.targetId];
        // Only preview indexed Markdown as text. Cycles cannot trigger nested loads.
        nodes.push(target && link.status === "resolved" ? (
          <button key={key} type="button"
            onClick={() => onNavigateNote(target.id, link.heading)}
            className="my-2 block w-full rounded border-l-2 border-orbit-development bg-orbit-elevated p-3 text-left text-sm">
            <span className="block text-orbit-development">{link.label || target.path}</span>
            <span className="line-clamp-4 whitespace-pre-wrap">{target.body.slice(0, 800)}</span>
          </button>
        ) : token);
      } else if (token.startsWith("[[") && token.endsWith("]]")) {
        nodes.push(
          <React.Fragment key={key}>
            {resolveInlineWikiLink(token.slice(2, -2))}
          </React.Fragment>
        );
      } else if (token.startsWith("[")) {
        const link = outgoingLinks.find(l => l.raw === token);
        nodes.push(link?.targetId ? (
          <button key={key} type="button" className="text-orbit-development underline"
            onClick={() => onNavigateNote(link.targetId!, link.heading)}>
            {link.label || link.target}
          </button>
        ) : token);
      } else if (token.startsWith("**") && token.endsWith("**")) {
        nodes.push(
          <strong key={key} className="font-semibold text-orbit-ivory">
            {renderInline(token.slice(2, -2), `${key}-b`)}
          </strong>
        );
      } else if (token.startsWith("*") && token.endsWith("*")) {
        nodes.push(
          <span key={key} className="text-orbit-ivory/95">
            {token.slice(1, -1)}
          </span>
        );
      } else if (token.trimStart().startsWith("#")) {
        const leadingSpace = token.startsWith(" ") ? " " : "";
        const tagText = token.trimStart();
        if (/^#[0-9a-fA-F]{3,8}$/.test(tagText)) {
          nodes.push(token);
        } else {
          nodes.push(
            <React.Fragment key={key}>
              {leadingSpace}
              <span className="rounded bg-orbit-elevated px-1.5 py-0.5 font-mono text-[0.82em] text-orbit-accent ring-1 ring-white/[0.06]">
                {tagText}
              </span>
            </React.Fragment>
          );
        }
      } else {
        nodes.push(token);
      }

      lastIdx = match.index + token.length;
    }

    if (lastIdx < text.length) {
      nodes.push(text.slice(lastIdx));
    }

    if (block) nodes.push(<span key="block" data-block={block[1]} />);
    return nodes;
  };

  // Block-level parser
  const lines = body.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})\s*([^\s`~]*)/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const lang = fenceMatch[2] ?? "";
      const codeLines: string[] = [];
      i++;
      const closing = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
      while (i < lines.length && !closing.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // consume closing fence
      blocks.push(
        <CodeBlockCard
          key={`code-${i}`}
          lang={lang}
          code={codeLines.join("\n")}
        />
      );
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const slug = slugifyHeading(text);
      i++;

      if (level === 1) {
        blocks.push(
          <h1
            key={`h1-${i}`}
            id={slug}
            className="mt-2 mb-4 border-b border-white/[0.07] pb-2.5 text-[23px] font-semibold tracking-tight text-orbit-ivory"
          >
            {renderInline(text, `h1-${i}`)}
          </h1>
        );
      } else if (level === 2) {
        blocks.push(
          <h2
            key={`h2-${i}`}
            id={slug}
            className="mt-6 mb-2.5 text-[17.5px] font-medium text-orbit-ivory"
          >
            {renderInline(text, `h2-${i}`)}
          </h2>
        );
      } else {
        blocks.push(
          <h3
            key={`h3-${i}`}
            id={slug}
            className="mt-4 mb-2 text-[15.5px] font-medium text-orbit-text"
          >
            {renderInline(text, `h3-${i}`)}
          </h3>
        );
      }
      continue;
    }

    // Obsidian Callouts & Blockquotes
    if (line.trimStart().startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith(">")) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      const first = quoteLines[0] ?? "";
      const calloutMatch = first.match(/^\[!([A-Za-z]+)\]\s*(.*)$/);
      if (calloutMatch) {
        const kind = calloutMatch[1].toUpperCase();
        const title = calloutMatch[2].trim() || kind;
        const bodyLines = quoteLines.slice(1);
        const isWarn = kind === "WARNING" || kind === "CAUTION";
        const isTip = kind === "TIP";

        blocks.push(
          <div
            key={`callout-${i}`}
            className={`my-4 rounded-xl p-3.5 ring-1 ${
              isWarn
                ? "bg-orbit-resources/10 ring-orbit-resources/30"
                : isTip
                  ? "bg-orbit-university/10 ring-orbit-university/30"
                  : "bg-orbit-elevated/80 ring-white/[0.08]"
            }`}
          >
            <div className="flex items-center gap-2 text-[13.5px] font-medium text-orbit-ivory">
              {isWarn ? (
                <AlertTriangle
                  className="h-4 w-4 text-orbit-resources"
                  strokeWidth={1.6}
                />
              ) : isTip ? (
                <Lightbulb
                  className="h-4 w-4 text-orbit-university"
                  strokeWidth={1.6}
                />
              ) : (
                <Info
                  className="h-4 w-4 text-orbit-development"
                  strokeWidth={1.6}
                />
              )}
              <span>{title}</span>
            </div>
            {bodyLines.length > 0 && (
              <div className="mt-1.5 space-y-1 text-[14.5px] leading-relaxed text-orbit-secondary">
                {bodyLines.map((bl, idx) => (
                  <p key={idx}>{renderInline(bl, `cb-${i}-${idx}`)}</p>
                ))}
              </div>
            )}
          </div>
        );
      } else {
        blocks.push(
          <blockquote
            key={`bq-${i}`}
            className="my-4 border-l-2 border-orbit-accent/60 pl-4 text-[15.5px] leading-relaxed text-orbit-secondary"
          >
            {quoteLines.map((ql, idx) => (
              <p key={idx}>{renderInline(ql, `bq-${i}-${idx}`)}</p>
            ))}
          </blockquote>
        );
      }
      continue;
    }

    // Markdown Tables
    if (
      line.trim().startsWith("|") &&
      i + 1 < lines.length &&
      /^\s*\|[\s:-]+\|/.test(lines[i + 1])
    ) {
      const parseCells = (row: string) =>
        row
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((c) => c.trim());

      const headers = parseCells(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(parseCells(lines[i]));
        i++;
      }

      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-4 overflow-x-auto rounded-xl bg-orbit-elevated/45 ring-1 ring-white/[0.08]"
        >
          <table className="w-full border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b border-white/[0.08] bg-orbit-elevated/80 text-[12.5px] text-orbit-secondary">
                {headers.map((h, hIdx) => (
                  <th key={hIdx} scope="col" className="px-3.5 py-2 font-medium">
                    {renderInline(h, `th-${i}-${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3.5 py-2 text-orbit-text/90"
                    >
                      {renderInline(cell, `td-${i}-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered Lists
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul
          key={`ul-${i}`}
          className="my-3 list-disc space-y-1.5 pl-5 text-[16px] leading-[1.72] text-orbit-text/92 marker:text-orbit-muted"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ul-${i}-${idx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered Lists
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol
          key={`ol-${i}`}
          className="my-3 list-decimal space-y-1.5 pl-5 text-[16px] leading-[1.72] text-orbit-text/92 marker:font-mono marker:text-[13px] marker:text-orbit-muted"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ol-${i}-${idx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Standard Paragraph
    const paraLines: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim().length > 0 &&
      !lines[i].startsWith("#") &&
      !/^ {0,3}(`{3,}|~{3,})/.test(lines[i]) &&
      !lines[i].trimStart().startsWith(">") &&
      !lines[i].trim().startsWith("|") &&
      !/^\s*[-*]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i++;
    }

    blocks.push(
      <p
        key={`p-${i}`}
        className="my-3 text-[16.5px] leading-[1.76] text-orbit-text/92"
      >
        {paraLines.map((part, lineIndex) => (
          <React.Fragment key={lineIndex}>
            {lineIndex > 0 && " "}{renderInline(part, `p-${i}-${lineIndex}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className="orbit-prose">{blocks}</div>;
}
