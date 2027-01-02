"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  FileCheck2,
  Lock,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { useOrbit, useUnsavedWarning } from "@/context/OrbitContext";
import { AgentId } from "@/types/orbit";

const AGENT_META: Record<
  AgentId,
  {
    name: string;
    purpose: string;
    defaultTask: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }
> = {
  agy: {
    name: "AGY",
    purpose: "Planning & architecture",
    defaultTask:
      "Review this note excerpt and propose a simple, step-by-step plan with clear trade-offs and zero unnecessary abstractions.",
    icon: Sparkles,
  },
  codex: {
    name: "Codex",
    purpose: "Coding practice & implementation",
    defaultTask:
      "Explain why a message might appear twice after reconnecting. Give me one small TypeScript exercise and two test cases. Let me try before showing the solution.",
    icon: Code2,
  },
  "claude-code": {
    name: "Claude Code",
    purpose: "Independent review & edge cases",
    defaultTask:
      "Audit this excerpt for edge cases, data integrity bugs, or missing test coverage. List concrete findings in order of severity.",
    icon: ShieldCheck,
  },
};

const SAMPLE_CODEX_RESPONSE = `### Why duplicate messages happen after reconnecting

When a socket drops *after* the server writes the message to storage—but *before* the client receives the delivery acknowledgement—the client leaves the message in its optimistic outbox and resends it on reconnect. Without an idempotency check keyed by \`(roomId, clientMsgId)\`, the server inserts a second copy.

### Small TypeScript Exercise

Implement \`recordIdempotentMessage\` so repeated retries with the same \`clientMsgId\` return the original stored record instead of creating a duplicate:

\`\`\`typescript
export interface ChatMessage {
  clientMsgId: string;
  roomId: string;
  body: string;
}

export function recordIdempotentMessage(
  seenKeys: Set<string>,
  timeline: ChatMessage[],
  incoming: ChatMessage
): { deduplicated: boolean; timeline: ChatMessage[] } {
  // TODO: Try implementing your deduplication key check here before peeking!
  const compositeKey = \`\${incoming.roomId}:\${incoming.clientMsgId}\`;
  if (seenKeys.has(compositeKey)) {
    return { deduplicated: true, timeline };
  }
  seenKeys.add(compositeKey);
  timeline.push(incoming);
  return { deduplicated: false, timeline };
}
\`\`\`

### Two Test Cases to Verify

1. **Fresh message** — Sending \`clientMsgId: "m-101"\` once returns \`deduplicated: false\` and \`timeline.length === 1\`.
2. **Reconnect retry** — Sending \`clientMsgId: "m-101"\` a second time in the same room returns \`deduplicated: true\` and keeps \`timeline.length === 1\`.`;

export function AgentHandoffModal() {
  const {
    index,
    writable,
    datasetScale,
    selectedNote,
    agentModalOpen,
    activeAgent,
    agentInitialTask,
    closeAgentModal,
    setActiveAgent,
    saveAgentDraft,
    openNoteInDrawer,
  } = useOrbit();

  const dialogRef = useRef<HTMLDialogElement>(null);

  const [targetNoteId, setTargetNoteId] = useState("");
  const [taskPrompt, setTaskPrompt] = useState<string>(
    AGENT_META[activeAgent].defaultTask
  );
  const [selectedParagraphIndices, setSelectedParagraphIndices] = useState<
    number[]
  >([]);
  const [includeTagsContext, setIncludeTagsContext] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const [pastedResponse, setPastedResponse] = useState("");

  useEffect(() => {
    if (!agentModalOpen) {
      setPastedResponse("");
      setTargetNoteId("");
    } else if (!targetNoteId) {
      setTargetNoteId(
        selectedNote?.id ??
          index.notesById["Projects/NovaChat.md"]?.id ??
          index.notes[0]?.id ??
          ""
      );
    }
  }, [agentModalOpen, selectedNote?.id, targetNoteId, index]);

  const canClose = () =>
    !saving &&
    (!pastedResponse || window.confirm("Discard the unsaved response?"));
  const locked = saving || !!pastedResponse;
  useUnsavedWarning(agentModalOpen && !!pastedResponse);

  useEffect(() => {
    setTaskPrompt(agentInitialTask || AGENT_META[activeAgent].defaultTask);
  }, [activeAgent, agentInitialTask, agentModalOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (agentModalOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [agentModalOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onClose = () => {
      if (!dialog.open) closeAgentModal();
    };
    dialog.addEventListener("close", onClose);
    return () => dialog.removeEventListener("close", onClose);
  }, [closeAgentModal]);

  const sourceNote = index.notesById[targetNoteId] ?? null;

  // Split note body into selectable chunks so unselected content, backlinks,
  // and local file paths are excluded by default (Section 3 privacy requirement)
  const excerptChunks = useMemo(() => {
    if (!agentModalOpen || !sourceNote) return [];
    return sourceNote.body
      .split(/\r?\n\r?\n+/)
      .map((c) => c.trim())
      .filter((c) => c.length > 0 && !c.startsWith("> [!NOTE] Demo vault"));
  }, [agentModalOpen, sourceNote]);

  React.useLayoutEffect(() => {
    setSelectedParagraphIndices([]);
    setIncludeTagsContext(false);
    setFailure("");
  }, [sourceNote?.rawContent, targetNoteId, agentModalOpen]);

  const toggleChunk = (idx: number) => {
    setSelectedParagraphIndices((prev) =>
      prev.includes(idx)
        ? prev.filter((i) => i !== idx)
        : [...prev, idx].sort((a, b) => a - b)
    );
  };

  // Exact verbatim outgoing prompt shown in full before manual copy
  const { outgoingPrompt, excerptBytes } = useMemo(() => {
    const agentInfo = AGENT_META[activeAgent];
    const selectedText = selectedParagraphIndices
      .map((idx) => excerptChunks[idx])
      .filter(Boolean)
      .join("\n\n");

    const lines: string[] = [`Role: ${agentInfo.name} (${agentInfo.purpose})`];

    if (includeTagsContext && sourceNote && sourceNote.tags.length > 0) {
      lines.push(`Tags: ${sourceNote.tags.map((t) => `#${t}`).join(", ")}`);
    }

    lines.push("", "Task:", taskPrompt.trim());

    if (selectedText) {
      lines.push("", "Approved note excerpt:", "---", selectedText, "---");
    } else {
      lines.push("", "(No note excerpt selected — sharing task only)");
    }

    return {
      outgoingPrompt: lines.join("\n"),
      excerptBytes: new TextEncoder().encode(selectedText).length,
    };
  }, [
    activeAgent,
    excerptChunks,
    includeTagsContext,
    selectedParagraphIndices,
    sourceNote,
    taskPrompt,
  ]);

  useEffect(() => {
    setCopiedPrompt(false);
  }, [outgoingPrompt]);

  const handleCopyPrompt = async () => {
    setFailure("");
    try {
      await navigator.clipboard.writeText(outgoingPrompt);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2600);
    } catch {
      setCopiedPrompt(false);
      setFailure(
        "Clipboard unavailable. Select and copy the preview manually."
      );
    }
  };

  const handleSaveAsLinkedDraft = async () => {
    if (!sourceNote || !pastedResponse.trim()) return;
    setSaving(true);
    try {
      const saved = await saveAgentDraft({
        sourceNoteId: sourceNote.id,
        sourceTitle: sourceNote.title,
        agent: activeAgent,
        taskPrompt,
        responseMarkdown: pastedResponse,
      });
      setPastedResponse("");
      closeAgentModal();
      openNoteInDrawer(saved.id, "read", saved);
    } catch (error) {
      setFailure(
        error instanceof Error ? error.message : "Could not save the response."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => {
        if (!canClose()) e.preventDefault();
      }}
      aria-labelledby="orbit-agent-handoff-title"
      className="m-auto w-[820px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-2rem)] overflow-hidden rounded-2xl bg-orbit-panel p-0 text-orbit-text ring-1 ring-white/[0.12] shadow-[0_24px_64px_rgba(0,0,0,0.8)] backdrop:bg-black/65 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div>
            <h1
              id="orbit-agent-handoff-title"
              className="text-[16px] font-medium text-orbit-ivory"
            >
              Ask an agent (manual privacy-first handoff)
            </h1>
            <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-orbit-secondary">
              <Lock
                className="h-3 w-3 text-orbit-university"
                strokeWidth={1.6}
              />
              Zero automatic transmission · No API keys · Review selected text
              for private paths
            </p>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => {
              if (canClose()) closeAgentModal();
            }}
            aria-label="Close agent handoff dialog"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-orbit-muted hover:bg-orbit-hover hover:text-orbit-text"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Scrollable Two-Stage Workflow */}
        <div className="overflow-y-auto p-5 space-y-5 text-[13.5px]">
          {/* Step 1: Choose Agent & Source Note */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {(Object.keys(AGENT_META) as AgentId[]).map((id) => {
              const info = AGENT_META[id];
              const Icon = info.icon;
              const active = activeAgent === id;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={locked}
                  aria-pressed={active}
                  onClick={() => setActiveAgent(id)}
                  className={`flex items-start gap-2.5 rounded-xl p-3 text-left transition-colors ${
                    active
                      ? "bg-orbit-hover ring-1 ring-orbit-ailab/60"
                      : "bg-orbit-elevated/70 ring-1 ring-white/[0.07] hover:bg-orbit-hover/60"
                  }`}
                >
                  <Icon
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      active ? "text-orbit-ailab" : "text-orbit-muted"
                    }`}
                    strokeWidth={1.6}
                  />
                  <div>
                    <div className="font-medium text-orbit-ivory">
                      {info.name}
                    </div>
                    <div className="text-[11.5px] text-orbit-muted">
                      {info.purpose}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Source Note Selector & Task Input */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="agent-source-note"
                  className="mb-1 block text-[12px] font-medium text-orbit-secondary"
                >
                  1. Source note & approved excerpt
                </label>
                <select
                  id="agent-source-note"
                  disabled={locked}
                  value={sourceNote?.id ?? ""}
                  onChange={(e) => setTargetNoteId(e.target.value)}
                  className="h-9 w-full rounded-lg bg-orbit-elevated px-2.5 text-[13px] text-orbit-ivory ring-1 ring-white/[0.09] focus:outline-none focus:ring-2 focus:ring-orbit-accent"
                >
                  {!sourceNote && (
                    <option value="">Choose an available note</option>
                  )}
                  {(agentModalOpen ? index.notes : []).map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.path}
                    </option>
                  ))}
                </select>
              </div>

              {/* Selectable Paragraph Excerpts */}
              <div className="max-h-[195px] overflow-y-auto rounded-xl bg-orbit-void/70 p-2.5 ring-1 ring-white/[0.07] space-y-1.5">
                <div className="flex items-center justify-between px-1 text-[11px] text-orbit-muted">
                  <span>Check only the blocks you approve sharing:</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedParagraphIndices(
                          excerptChunks.map((_, idx) => idx)
                        )
                      }
                      className="text-orbit-accent hover:underline"
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedParagraphIndices([])}
                      className="text-orbit-secondary hover:underline"
                    >
                      None
                    </button>
                  </div>
                </div>

                {excerptChunks.map((chunk, idx) => {
                  const checked = selectedParagraphIndices.includes(idx);
                  return (
                    <label
                      key={idx}
                      className={`flex cursor-pointer items-start gap-2 rounded-lg p-2 text-[12px] transition-colors ${
                        checked
                          ? "bg-orbit-elevated text-orbit-text ring-1 ring-orbit-ailab/35"
                          : "text-orbit-muted hover:bg-orbit-elevated/40"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleChunk(idx)}
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-orbit-accent"
                      />
                      <span className="line-clamp-2 font-mono text-[11.5px]">
                        {chunk}
                      </span>
                    </label>
                  );
                })}
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-orbit-secondary">
                <input
                  type="checkbox"
                  checked={includeTagsContext}
                  onChange={(e) => setIncludeTagsContext(e.target.checked)}
                  className="h-3.5 w-3.5 accent-orbit-accent"
                />
                Include note #tags in outgoing prompt
              </label>
            </div>

            {/* Step 2: Edit Task */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="agent-task-textarea"
                  className="text-[12px] font-medium text-orbit-secondary"
                >
                  2. Edit task instructions
                </label>
                <button
                  type="button"
                  disabled={locked || !index.notesById["Projects/NovaChat.md"]}
                  onClick={() => {
                    setActiveAgent("codex");
                    setTargetNoteId("Projects/NovaChat.md");
                    setTaskPrompt(AGENT_META.codex.defaultTask);
                  }}
                  className="text-[11px] text-orbit-accent hover:underline"
                >
                  Load NovaChat drill preset
                </button>
              </div>
              <textarea
                id="agent-task-textarea"
                rows={6}
                value={taskPrompt}
                onChange={(e) => setTaskPrompt(e.target.value)}
                className="w-full rounded-xl bg-orbit-elevated p-3 text-[13px] leading-relaxed text-orbit-ivory ring-1 ring-white/[0.09] focus:outline-none focus:ring-2 focus:ring-orbit-accent"
              />
            </div>
          </div>

          {/* Step 3: Verbatim Outgoing Prompt Inspection & Manual Copy */}
          <div className="rounded-xl bg-[#0A0B10] p-3.5 ring-1 ring-white/[0.08]">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-orbit-secondary">
                3. Full outgoing prompt preview (copied verbatim — nothing else
                is shared)
              </span>
              <button
                type="button"
                onClick={() => void handleCopyPrompt()}
                className="flex h-8 items-center gap-1.5 rounded-lg bg-orbit-accent px-3 text-[12.5px] font-medium text-orbit-void transition-transform hover:bg-orbit-ivory active:scale-95"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="h-3.5 w-3.5" strokeWidth={1.8} />
                    <span>
                      Copied prompt for {AGENT_META[activeAgent].name}
                    </span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.6} />
                    <span>Copy reviewed prompt</span>
                  </>
                )}
              </button>
            </div>
            <p role="status" className="mb-2 break-all text-xs text-orbit-secondary">
              {sourceNote?.path ?? "No source"} · {selectedParagraphIndices.length} selected · {excerptBytes} UTF-8 bytes of excerpts
            </p>
            <pre className="max-h-[160px] overflow-y-auto whitespace-pre-wrap rounded-lg bg-orbit-void p-3 font-mono text-[11.5px] leading-relaxed text-orbit-secondary">
              {outgoingPrompt}
            </pre>
          </div>

          {failure && (
            <p role="alert" className="text-orbit-resources">
              {failure}
            </p>
          )}
          {/* Step 4: Paste Response & Save as Linked Draft under AI Lab/Drafts/ */}
          <div className="border-t border-white/[0.07] pt-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="agent-response-paste"
                className="text-[12.5px] font-medium text-orbit-ivory"
              >
                4. Paste and review response → Save as linked draft under{" "}
                <code className="font-mono text-orbit-ailab">
                  AI Lab/Drafts/
                </code>
              </label>
              <button
                type="button"
                disabled={locked || activeAgent !== "codex" || !sourceNote}
                className="text-[11.5px] text-orbit-ailab hover:underline disabled:hidden"
                onClick={() => setPastedResponse(SAMPLE_CODEX_RESPONSE)}
              >
                Insert sample Codex answer to test draft link
              </button>
            </div>

            <textarea
              id="agent-response-paste"
              rows={5}
              readOnly={saving || (!sourceNote && !pastedResponse)}
              value={pastedResponse}
              onChange={(e) => setPastedResponse(e.target.value)}
              placeholder={`Paste ${AGENT_META[activeAgent].name}'s Markdown response here after running it in an external session...`}
              className="w-full rounded-xl bg-orbit-elevated p-3 font-mono text-[12.5px] leading-relaxed text-orbit-ivory ring-1 ring-white/[0.09] placeholder:text-orbit-muted focus:outline-none focus:ring-2 focus:ring-orbit-accent"
            />

            {pastedResponse && (
              <p className="text-xs text-orbit-secondary">
                Clear the response to change the agent or source note.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11.5px] text-orbit-muted">
                Creates a unique collision-free file linked to{" "}
                <strong className="font-normal text-orbit-secondary">
                  [[{sourceNote?.title}]]
                </strong>{" "}
                without modifying your original note
              </span>
              <button
                type="button"
                disabled={
                  !pastedResponse.trim() ||
                  !writable ||
                  !sourceNote ||
                  saving ||
                  datasetScale !== "demo"
                }
                onClick={() => void handleSaveAsLinkedDraft()}
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-orbit-ailab px-3.5 text-[12.5px] font-medium text-orbit-void transition-opacity disabled:opacity-40 hover:opacity-95 active:scale-95"
              >
                <FileCheck2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                Save as linked draft
              </button>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
