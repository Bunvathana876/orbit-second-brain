import type { TopFolder, VaultNote } from "@/types/orbit";
import { TOP_FOLDERS } from "../markdown/parser.ts";

export const DEMO_VAULT_NOTES: VaultNote[] = [
  // ======================== PROJECTS ========================
  {
    id: "Projects/NovaChat.md",
    path: "Projects/NovaChat.md",
    folder: "Projects",
    title: "NovaChat",
    createdAt: "2026-11-14",
    updatedAt: "2026-12-28",
    isDemo: true,
    rawContent: `---
tags: [realtime, typescript, architecture, demo]
aliases: [NovaChat Realtime, Chat Engine]
demo: true
created: 2026-11-14
updated: 2026-12-28
---

> [!NOTE] Demo vault note
> Sample engineering note for Orbit Phase 1 testing. No private vault files are accessed.

# NovaChat

Low-latency team messaging prototype focused on predictable reconnection, idempotent delivery, and clean state recovery across unstable mobile networks.

## Core architecture

NovaChat pairs a browser client queue with [[WebSockets]] transport and a modular [[NestJS]] gateway layer. Before shipping new endpoints, we verify payload contracts against our [[API checklist]].

For multi-node presence coordination, we still need to research [[Distributed Locking]] so duplicate worker heartbeats cannot race during rolling restarts.

## Reconnection State Machine

\`\`\`
[Connected] --(socket drop)--> [Backoff Queue] --(handshake + cursor)--> [Catch-up Sync]
     ^                                                                          |
     +-----------------------------(dedupe by clientMsgId)----------------------+
\`\`\`

When a client drops offline mid-send, messages remain in an optimistic outbox keyed by \`clientMsgId\`:

\`\`\`typescript
// Links inside code blocks like [[IgnoredCodeLink]] or #ignoredtag are never indexed
export interface OutboxEnvelope {
  clientMsgId: string;
  roomId: string;
  sentAtIso: string;
  body: string;
}

export function mergeIncomingBatch(
  existing: Map<string, OutboxEnvelope>,
  incoming: OutboxEnvelope[]
) {
  for (const msg of incoming) {
    if (!existing.has(msg.clientMsgId)) {
      existing.set(msg.clientMsgId, msg);
    }
  }
  return Array.from(existing.values());
}
\`\`\`

## Open questions for practice

1. If the server commits a message right before the TCP connection drops, the client never receives the ACK and retries after reconnecting.
2. Without an idempotency key on the server insert, the room timeline displays the same message twice.
3. See [[Prompt patterns]] for how we turn bugs like this into focused coding drills.
`,
  },
  {
    id: "Projects/Wedding Management.md",
    path: "Projects/Wedding Management.md",
    folder: "Projects",
    title: "Wedding Management",
    createdAt: "2026-10-20",
    updatedAt: "2026-12-22",
    isDemo: true,
    rawContent: `---
tags: [fullstack, planning, database, demo]
aliases: [Wedding Planner App]
demo: true
created: 2026-10-20
updated: 2026-12-22
---

> [!NOTE] Demo vault note
> Sample project note illustrating cross-folder links between Projects, Development, and University.

# Wedding Management

Event operations platform for Cambodian wedding venues: guest table seating, RSVP family groups, vendor payment milestones, and bilingual invitation tracking.

## Data integrity priorities

Guest RSVP counts and cash-gift ledger entries rely on strict transactional constraints in [[PostgreSQL]]. Early user interviews also shaped our usability framing in [[Research questions]].

## Key workflows

- **Household grouping** — Invitees often reply as an extended family rather than single seats.
- **Vendor schedule timeline** — Catering, photography, and traditional ceremony segments share explicit buffer windows.
- **Case study summary** — Distilled lessons for [[Portfolio stories]] focusing on real-world operational calm under deadline pressure.
`,
  },
  {
    id: "Projects/School Management.md",
    path: "Projects/School Management.md",
    folder: "Projects",
    title: "School Management",
    createdAt: "2026-10-08",
    updatedAt: "2026-12-24",
    isDemo: true,
    rawContent: `---
tags: [education, backend, thesis, demo]
aliases: [Campus Portal]
demo: true
created: 2026-10-08
updated: 2026-12-24
---

> [!NOTE] Demo vault note
> Sample academic & software engineering project note.

# School Management

Academic administration module covering attendance registers, term gradebooks, teacher timetables, and parent progress summaries.

## Architecture & academic alignment

The domain model serves as the primary empirical case in [[Thesis outline]]. Role-based guards are structured in [[NestJS]] while historical grade snapshots live in [[PostgreSQL]] with append-only audit rows.

## Design lessons

| Module | Bottleneck discovered | Mitigation |
| --- | --- | --- |
| Term report cards | N+1 queries per classroom | Single window-function query in Postgres |
| Attendance entry | Slow mobile forms on weak Wi-Fi | Compact keyboard-first row toggles |
| Role permissions | Homeroom vs subject teacher overlap | Scoped policy guards per section |
`,
  },
  {
    id: "Projects/Orbit Architecture.md",
    path: "Projects/Orbit Architecture.md",
    folder: "Projects",
    title: "Orbit Architecture",
    createdAt: "2026-12-18",
    updatedAt: "2026-12-29",
    isDemo: true,
    rawContent: `---
tags: [orbit, webgl, threejs, local-first, demo]
aliases: [Orbit Design]
demo: true
created: 2026-12-18
updated: 2026-12-29
---

> [!NOTE] Demo vault note
> Architectural blueprint note inside the Orbit demo dataset.

# Orbit Architecture

Local-first spatial Second Brain where every Markdown file is a star, every top-level folder is a constellation, and every WikiLink forms a navigable filament.

## Guiding constraints

1. **Portable Markdown** — Zero proprietary lock-in; plain UTF-8 files work identically in Obsidian and Orbit.
2. **Quiet chrome** — Keep panels neutral (\`#101117\`) so the black hole accretion disc and star constellations hold visual focus.
3. **Human-reviewed AI** — Prompts follow our [[Agent workflow]] and [[Prompt patterns]] without silent background uploads.
4. **Future experiments** — Collected in [[Idea garden]].
`,
  },

  // ======================== DEVELOPMENT ========================
  {
    id: "Development/WebSockets.md",
    path: "Development/WebSockets.md",
    folder: "Development",
    title: "WebSockets",
    createdAt: "2026-11-02",
    updatedAt: "2026-12-27",
    isDemo: true,
    rawContent: `---
tags: [networking, realtime, protocols, demo]
aliases: [WS, Socket Transport]
demo: true
created: 2026-11-02
updated: 2026-12-27
---

> [!NOTE] Demo vault note
> Reference engineering note in the Development constellation.

# WebSockets

Persistent full-duplex framing over a single TCP connection, ideal for presence, live collaboration, and event streams when paired with explicit heartbeats and cursor recovery.

## Practical checklist

- **Heartbeats & zombie sockets** — Half-open connections fail silently on mobile handoffs; send periodic ping frames and close after missed pongs.
- **Jittered backoff** — Never reconnect thousands of clients on an exact 2000 ms timer; add random jitter.
- **Resume cursors** — Pair transport reconnects with the [[NovaChat#Reconnection State Machine|NovaChat reconnection flow]] so missed frames replay cleanly.
- **Gateway integration** — See [[NestJS]] for room lifecycle hooks and [[TypeScript Patterns]] for discriminated event unions.
`,
  },
  {
    id: "Development/NestJS.md",
    path: "Development/NestJS.md",
    folder: "Development",
    title: "NestJS",
    createdAt: "2026-10-15",
    updatedAt: "2026-12-21",
    isDemo: true,
    rawContent: `---
tags: [backend, nodejs, typescript, demo]
aliases: [Nest]
demo: true
created: 2026-10-15
updated: 2026-12-21
---

> [!NOTE] Demo vault note
> Backend architecture reference note.

# NestJS

Structured Node.js framework using modules, dependency injection, guards, and pipes to keep medium-sized TypeScript backends predictable.

## Where we use it

- Realtime room gateways and auth handshake validation in [[NovaChat]] over [[WebSockets]].
- Classroom permission boundaries in [[School Management]].
- Transaction boundary services backed by [[PostgreSQL]] and verified with [[API checklist]].

\`\`\`typescript
export class RoomAccessGuard {
  canActivate(userId: string, allowedMembers: ReadonlySet<string>): boolean {
    return allowedMembers.has(userId);
  }
}
\`\`\`
`,
  },
  {
    id: "Development/PostgreSQL.md",
    path: "Development/PostgreSQL.md",
    folder: "Development",
    title: "PostgreSQL",
    createdAt: "2026-10-04",
    updatedAt: "2026-12-25",
    isDemo: true,
    rawContent: `---
tags: [database, sql, performance, demo]
aliases: [Postgres, pg]
demo: true
created: 2026-10-04
updated: 2026-12-25
---

> [!NOTE] Demo vault note
> Relational database design & indexing notes.

# PostgreSQL

Our primary relational engine for workloads that cannot afford silent race conditions or ambiguous constraints.

## Production habits

- **Idempotency keys** — Unique composite indexes \`(room_id, client_msg_id)\` prevent duplicate writes on retry.
- **Composite B-Tree order** — Equality columns first, range/sort columns second.
- **Applied schemas** — Ledger & seating tables in [[Wedding Management]], term grade snapshots in [[School Management]], and query latency checks in [[API checklist]].
- **Weekly SQL drills** — Logged inside [[Learning log]].
`,
  },
  {
    id: "Development/TypeScript Patterns.md",
    path: "Development/TypeScript Patterns.md",
    folder: "Development",
    title: "TypeScript Patterns",
    createdAt: "2026-11-19",
    updatedAt: "2026-12-19",
    isDemo: true,
    rawContent: `---
tags: [typescript, clean-code, testing, demo]
aliases: [TS Patterns]
demo: true
created: 2026-11-19
updated: 2026-12-19
---

> [!NOTE] Demo vault note
> Idiomatic TypeScript patterns for maintainable domain models.

# TypeScript Patterns

Keep types honest and readable so a teammate—or future self—can understand control flow at a glance.

## Discriminated unions for socket events

Used extensively alongside [[WebSockets]] and validated against cases in [[Evaluation set]]:

\`\`\`typescript
export type SyncState =
  | { status: "idle" }
  | { status: "reconnecting"; attempt: number; nextRetryMs: number }
  | { status: "live"; lastCursor: string };
\`\`\`
`,
  },

  // ======================== AI LAB ========================
  {
    id: "AI Lab/Agent workflow.md",
    path: "AI Lab/Agent workflow.md",
    folder: "AI Lab",
    title: "Agent workflow",
    createdAt: "2026-12-01",
    updatedAt: "2026-12-29",
    isDemo: true,
    rawContent: `---
tags: [ai, agents, workflow, demo]
aliases: [Multi-Agent Handoff]
demo: true
created: 2026-12-01
updated: 2026-12-29
---

> [!NOTE] Demo vault note
> Multi-agent division of responsibilities used to build and use Orbit.

# Agent workflow

Separate creative interface design, backend storage engineering, and adversarial verification so each session stays sharp and accountable.

## Three-tool cadence

1. **AGY** — Architecture exploration, spatial UI/UX design, and frontend prototyping ([[Orbit Architecture]]).
2. **Codex** — Focused implementation drills, local Markdown storage, and unit tests using [[Prompt patterns]].
3. **Claude Code** — Independent QA, security boundary audits, and regression checks scored against [[Evaluation set]].

## Privacy rule

Always inspect the full outgoing prompt before copying. Share only the selected excerpt, and store reviewed answers as linked drafts under \`AI Lab/Drafts/\`.
`,
  },
  {
    id: "AI Lab/Prompt patterns.md",
    path: "AI Lab/Prompt patterns.md",
    folder: "AI Lab",
    title: "Prompt patterns",
    createdAt: "2026-12-05",
    updatedAt: "2026-12-28",
    isDemo: true,
    rawContent: `---
tags: [ai, prompts, learning, demo]
aliases: [Prompt Templates]
demo: true
created: 2026-12-05
updated: 2026-12-28
---

> [!NOTE] Demo vault note
> Reusable human-in-the-loop prompt structures.

# Prompt patterns

Prompts work best for deep learning when they ask for a small exercise and test cases *before* revealing the answer.

## Socratic debugging template

Used while studying message deduplication in [[NovaChat]] and documented in [[Learning log]]:

> Explain why a message might appear twice after reconnecting. Give me one small TypeScript exercise and two test cases. Let me try before showing the solution.

## Architectural review template

Paired with [[Agent workflow]] when checking edge cases before merging changes.
`,
  },
  {
    id: "AI Lab/Evaluation set.md",
    path: "AI Lab/Evaluation set.md",
    folder: "AI Lab",
    title: "Evaluation set",
    createdAt: "2026-12-10",
    updatedAt: "2026-12-26",
    isDemo: true,
    rawContent: `---
tags: [ai, testing, quality, demo]
aliases: [Eval Rubric]
demo: true
created: 2026-12-10
updated: 2026-12-26
---

> [!NOTE] Demo vault note
> Quality benchmark cases for verifying agent suggestions and Markdown parsers.

# Evaluation set

Concrete test scenarios ensure tools stay reliable as complexity grows.

## Core test cases

- **UTF-8 round trip** — English and Khmer text preserve exact bytes and YAML frontmatter.
- **Code fence isolation** — WikiLinks inside code blocks never pollute backlinks ([[TypeScript Patterns]]).
- **Methodology alignment** — Connects directly to empirical metrics in [[Research questions]] and [[Agent workflow]].
`,
  },

  // ======================== UNIVERSITY ========================
  {
    id: "University/Thesis outline.md",
    path: "University/Thesis outline.md",
    folder: "University",
    title: "Thesis outline",
    createdAt: "2026-09-25",
    updatedAt: "2026-12-26",
    isDemo: true,
    rawContent: `---
tags: [university, thesis, research, demo]
aliases: [Senior Thesis]
demo: true
created: 2026-09-25
updated: 2026-12-26
---

> [!NOTE] Demo vault note
> University capstone structure note.

# Thesis outline

**Working topic:** *Practical Local-First & Resilient Web Architectures for Educational Operations in Bandwidth-Constrained Environments.*

## Chapter map

1. **Problem statement & field context** — Motivated by classroom workflows in [[School Management]].
2. **Literature & formal framing** — Anchored by [[Research questions]].
3. **System prototype & measurements** — Latency, offline tolerance, and data integrity benchmarks.
4. **Defense narrative** — Rehearsed weekly using [[Presentation practice]] and reviewed in [[Weekly review]].
`,
  },
  {
    id: "University/Research questions.md",
    path: "University/Research questions.md",
    folder: "University",
    title: "Research questions",
    createdAt: "2026-10-02",
    updatedAt: "2026-12-23",
    isDemo: true,
    rawContent: `---
tags: [university, methodology, metrics, demo]
aliases: [RQ List]
demo: true
created: 2026-10-02
updated: 2026-12-23
---

> [!NOTE] Demo vault note
> Research inquiry notes linking academic criteria to real software systems.

# Research questions

1. **RQ1 (Reliability)** — How much duplicate-submission error is eliminated by client-generated idempotency tokens under intermittent Wi-Fi?
2. **RQ2 (Usability)** — Which keyboard and form patterns reduce administrative entry time in [[Wedding Management]] and [[Thesis outline]] field trials?
3. **RQ3 (Verification)** — How can small reproducible test suites ([[Evaluation set]]) catch regressions before deployment?
`,
  },
  {
    id: "University/Presentation practice.md",
    path: "University/Presentation practice.md",
    folder: "University",
    title: "Presentation practice",
    createdAt: "2026-11-28",
    updatedAt: "2026-12-24",
    isDemo: true,
    rawContent: `---
tags: [university, speaking, defense, demo]
aliases: [Defense Prep]
demo: true
created: 2026-11-28
updated: 2026-12-24
---

> [!NOTE] Demo vault note
> Rehearsal notes for thesis defense and technical demos.

# Presentation practice

 Twelve minutes total: 3 minutes context, 5 minutes live architecture walkthrough, 4 minutes measured outcomes.

## Pacing reminders

- Open with one concrete story from [[Thesis outline]] rather than abstract slides.
- Reuse clear before/after metrics refined in [[Portfolio stories]].
- Keep a calm offline fallback screen ready in case projector Wi-Fi drops.
`,
  },

  // ======================== RESOURCES ========================
  {
    id: "Resources/API checklist.md",
    path: "Resources/API checklist.md",
    folder: "Resources",
    title: "API checklist",
    createdAt: "2026-10-12",
    updatedAt: "2026-12-20",
    isDemo: true,
    rawContent: `---
tags: [api, security, backend, checklist, demo]
aliases: [Endpoint Checklist]
demo: true
created: 2026-10-12
updated: 2026-12-20
---

> [!NOTE] Demo vault note
> Pre-merge backend verification list.

# API checklist

- Validate every request body and query parameter at the [[NestJS]] boundary.
- Enforce idempotency keys on state-mutating POST endpoints ([[NovaChat]]).
- Verify \`EXPLAIN (ANALYZE, BUFFERS)\` on new [[PostgreSQL]] queries before shipping.
- Keep commit history atomic following [[Git essentials]].
`,
  },
  {
    id: "Resources/Git essentials.md",
    path: "Resources/Git essentials.md",
    folder: "Resources",
    title: "Git essentials",
    createdAt: "2026-09-18",
    updatedAt: "2026-12-15",
    isDemo: true,
    rawContent: `---
tags: [git, workflow, tooling, demo]
aliases: [Git Habits]
demo: true
created: 2026-09-18
updated: 2026-12-15
---

> [!NOTE] Demo vault note
> Clean version-control habits for solo and multi-agent development.

# Git essentials

- Commit small, verifiable slices that pass typecheck and build.
- Keep large reference videos and private vaults in \`.gitignore\`.
- Pair pre-push checks with [[API checklist]] and summarize shipped milestones in [[Weekly review]].
`,
  },
  {
    id: "Resources/Portfolio stories.md",
    path: "Resources/Portfolio stories.md",
    folder: "Resources",
    title: "Portfolio stories",
    createdAt: "2026-11-09",
    updatedAt: "2026-12-27",
    isDemo: true,
    rawContent: `---
tags: [career, storytelling, projects, demo]
aliases: [Case Studies]
demo: true
created: 2026-11-09
updated: 2026-12-27
---

> [!NOTE] Demo vault note
> Structured engineering narratives for interviews and demos.

# Portfolio stories

Frame each project around **Constraint → Decision → Measured Result**:

- **Realtime resilience** — Deduplicating reconnect retries in [[NovaChat]].
- **Transactional clarity** — Family RSVP and payment milestones in [[Wedding Management]].
- **Clear delivery** — Spoken walkthrough structure practiced in [[Presentation practice]].
`,
  },
  {
    id: "Resources/Offline field notes.md",
    path: "Resources/Offline field notes.md",
    folder: "Resources",
    title: "Offline field notes",
    createdAt: "2026-12-12",
    updatedAt: "2026-12-16",
    isDemo: true,
    rawContent: `---
tags: [orphan-demo, reading, hardware, demo]
aliases: [Unlinked Demo Note]
demo: true
created: 2026-12-12
updated: 2026-12-16
---

> [!NOTE] Demo vault note (Unlinked orphan example)
> This note intentionally has zero incoming or outgoing WikiLinks so you can verify orphan detection and filtering in Orbit.

# Offline field notes

Battery and thermal observations on MacBook Pro M1 Pro during long cafe study sessions:

- Clamping WebGL pixel ratio in Low-power mode keeps chassis temperatures cool and silent.
- Pausing background canvas frames when switching browser tabs saves significant energy over a four-hour writing block.
`,
  },

  // ======================== JOURNAL ========================
  {
    id: "Journal/Weekly review.md",
    path: "Journal/Weekly review.md",
    folder: "Journal",
    title: "Weekly review",
    createdAt: "2026-12-21",
    updatedAt: "2026-12-28",
    isDemo: true,
    rawContent: `---
tags: [journal, review, reflection, demo]
aliases: [Sunday Review]
demo: true
created: 2026-12-21
updated: 2026-12-28
---

> [!NOTE] Demo vault note
> Weekly synthesis note in the Journal constellation.

# Weekly review

## Highlights

- Traced duplicate message edge cases in [[NovaChat]] and documented the fix in [[Learning log]].
- Refined chapter transitions in [[Thesis outline]] and cleaned up branch hygiene per [[Git essentials]].

## Next week

- Test Orbit's three spatial views with demo notes before connecting local storage.
`,
  },
  {
    id: "Journal/Learning log.md",
    path: "Journal/Learning log.md",
    folder: "Journal",
    title: "Learning log",
    createdAt: "2026-12-14",
    updatedAt: "2026-12-29",
    isDemo: true,
    rawContent: `---
tags: [journal, learning, engineering, demo]
aliases: [Study Log]
demo: true
created: 2026-12-14
updated: 2026-12-29
---

> [!NOTE] Demo vault note
> Continuous engineering learning log.

# Learning log

- **2026-12-28** — Tested socket cursor replay in [[WebSockets]] alongside unique indexes in [[PostgreSQL]].
- **2026-12-26** — Wrote bilingual architectural reflections in [[កំណត់ហេតុសិក្សាប្រព័ន្ធ]].
- **2026-12-22** — Improved Socratic coding exercises in [[Prompt patterns]] and summarized takeaways in [[Weekly review]].
`,
  },
  {
    id: "Journal/Idea garden.md",
    path: "Journal/Idea garden.md",
    folder: "Journal",
    title: "Idea garden",
    createdAt: "2026-12-08",
    updatedAt: "2026-12-27",
    isDemo: true,
    rawContent: `---
tags: [journal, ideas, design, demo]
aliases: [Seeds]
demo: true
created: 2026-12-08
updated: 2026-12-27
---

> [!NOTE] Demo vault note
> Early-stage concepts maturing into projects.

# Idea garden

- **Constellation time-lapse** — Replay how notes in [[Orbit Architecture]] connected over a semester.
- **Socratic drill cards** — Generate small self-check exercises from [[Prompt patterns]] without leaving the reading flow.
`,
  },
  {
    id: "Journal/កំណត់ហេតុសិក្សាប្រព័ន្ធ.md",
    path: "Journal/កំណត់ហេតុសិក្សាប្រព័ន្ធ.md",
    folder: "Journal",
    title: "កំណត់ហេតុសិក្សាប្រព័ន្ធ",
    createdAt: "2026-12-26",
    updatedAt: "2026-12-29",
    isDemo: true,
    rawContent: `---
tags: [khmer, journal, architecture, demo]
aliases: [Khmer System Journal, System Reflection]
demo: true
created: 2026-12-26
updated: 2026-12-29
---

> [!NOTE] Demo vault note (UTF-8 Khmer & English)
> គំរូកំណត់ហេតុសាកល្បងជាភាសាខ្មែរ និងអង់គ្លេស សម្រាប់ផ្ទៀងផ្ទាត់ការស្វែងរក និងការរក្សាទុកអត្ថបទ UTF-8 ក្នុង Orbit។

# កំណត់ហេតុសិក្សាប្រព័ន្ធ

ការរចនាប្រព័ន្ធ **Second Brain** ដែលល្អ គួរតែជួយឱ្យយើងគិតបានច្បាស់ និងស្ងប់ស្ងាត់ ដោយមិនធ្វើឱ្យស្មុគស្មាញដល់ការសរសេរប្រចាំថ្ងៃឡើយ។ រាល់ឯកសារ Markdown គឺជាផ្កាយមួយដួងដែលតភ្ជាប់គំនិតពីគម្រោង [[Projects/NovaChat|NovaChat]] ទៅកាន់ការស្រាវជ្រាវក្នុង [[Thesis outline]]។

## ចំណុចសំខាន់ៗដែលបានរៀន

- ការរក្សាទុកទិន្នន័យជា UTF-8 Markdown ធ្វើឱ្យអក្សរខ្មែរ និងកូដបច្ចេកទេសអាចប្រើរួមគ្នាបានយ៉ាងរលូនជាមួយ Obsidian។
- នៅពេលបណ្តាញអ៊ីនធឺណិតដាច់ភ្លាមៗ ការប្រើប្រាស់លេខសម្គាល់សារ (\`clientMsgId\`) ជួយការពារកុំឱ្យសារលោតស្ទួនពីរដង។
- កត់ត្រាបន្តនៅក្នុង [[Learning log]] សម្រាប់ការពិនិត្យឡើងវិញនៅចុងសប្តាហ៍។
`,
  },
];

export const DEFAULT_FAVORITE_IDS: string[] = [
  "Projects/NovaChat.md",
  "Projects/Orbit Architecture.md",
  "AI Lab/Agent workflow.md",
  "Journal/កំណត់ហេតុសិក្សាប្រព័ន្ធ.md",
];

/**
 * Generates deterministic synthetic demo notes (100 or 1,000 total)
 * for M1 Pro WebGL frame-rate verification per Section 4 of the plan.
 */
export function generateBenchmarkNotes(totalTarget: 100 | 1000 | 5000 | 10000): VaultNote[] {
  const base = [...DEMO_VAULT_NOTES];
  const extraCount = Math.max(0, totalTarget - base.length);
  const topics = [
    "Consensus",
    "Indexing",
    "Shader Pipeline",
    "Latency Budget",
    "Queue Backpressure",
    "Schema Migration",
    "Prompt Calibration",
    "Field Observation",
    "Memory Profile",
    "State Machine",
  ];

  for (let i = 0; i < extraCount; i++) {
    const folder: TopFolder = TOP_FOLDERS[i % TOP_FOLDERS.length];
    const topic = topics[i % topics.length];
    const num = String(i + 1).padStart(3, "0");
    const title = `${topic} Note ${num}`;
    const id = `${folder}/${title}.md`;

    // Connect deterministically to 1-2 base or prior synthetic notes
    const linkA = base[i % base.length].title;
    const linkB =
      i > 5
        ? `${topics[(i - 3) % topics.length]} Note ${String(i - 2).padStart(3, "0")}`
        : base[(i + 3) % base.length].title;

    base.push({
      id,
      path: id,
      folder,
      title,
      createdAt: "2026-12-15",
      updatedAt: "2026-12-29",
      isDemo: true,
      rawContent: `---
tags: [benchmark, ${folder.toLowerCase().replace(/\s+/g, "-")}, demo]
demo: true
created: 2026-12-15
updated: 2026-12-29
---

# ${title}

Synthetic demo benchmark note #${num} for verifying smooth 30–60 fps rendering on MacBook Pro M1 Pro.

 Connects to [[${linkA}]] and [[${linkB}]].
`,
    });
  }

  return base;
}
