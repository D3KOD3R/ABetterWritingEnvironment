# Agent Refactor and Codex Context Audit

Last reviewed: 2026-08-25

## Purpose

This is the durable research/handoff record for reducing Codex context and usage in `D3KOD3R/ABetterWritingEnvironment`.

It exists so the agent-file refactor can be resumed from repository facts rather than reconstructed from chat history, and so the expected context savings are measured before and after implementation instead of assumed.

This document is research and measurement guidance, not a new universal instruction file. Codex should not preload it during ordinary feature work. It should be read when planning, implementing, or reviewing the agent/context refactor or when analysing context-consumption regressions.

---

## Historical / pre-refactor decision

The high-ROI context optimization was to replace the large root `AGENTS.md` with a small global router and scoped task/domain instructions.

The intended principle is:

> Load universal rules plus only the agent instructions relevant to the current task. Do not read unrelated agent files pre-emptively.

The refactor was required to preserve the special trigger workflows:

- `fix issues` → `voiceissues/VoiceIssuesAgent.md`
- `finalise work` → `finalisework/FinaliseWorkAgent.md`
- `retrace steps on task ...` → context-retrace workflow
- `Feature working` → feature documentation/update workflow
- `bench` → preserve underlying service/function behaviour while disabling the live entry point according to the existing rule

The refactor was documentation/instruction restructuring. It did not redesign application architecture while moving instructions.

---

## Pre-refactor static context baseline

Repository metadata on 2026-08-25 gives these exact file sizes on `main`:

| File | Bytes | Why it matters |
| --- | ---: | --- |
| `AGENTS.md` | 35,487 | Root standing instruction burden. This is the primary refactor target. |
| `agentContextRetrace.md` | 9,178 | Special recovery workflow; currently contains duplicated architecture/repository inspection guidance. |
| `finalisework/FinaliseWorkAgent.md` | 7,960 | Closeout workflow; currently repeats broad Git/docs/test inspection responsibilities. |
| `voiceissues/VoiceIssuesAgent.md` | 4,493 | Special voice-issue workflow; should remain scoped and trigger-loaded. |
| `features.md` | 757,058 | Detailed feature source of truth. Extremely expensive if read broadly; should be searched/read by relevant section, not preloaded. |
| `docs/architecture/editor-application-roadmap.md` | 64,935 | Detailed architecture source; should be loaded only for relevant editor architecture/refactor work. |
| `docs/architecture/test-harness-repo-supervisor-roadmap.md` | 59,672 | Supervisor design source; should be loaded only when changing supervisor architecture/routing policy. |
| `apps/editor/public/app.js` | 931,911 | Large source file; should be searched/read by bounded region or diff rather than read wholesale. |
| `apps/editor/public/serva-vitae-project-library.js` | 964,378 | Large generated/project-library-like source; avoid broad reads unless directly relevant. |

### Important limitation

Byte count is a stable repository metric, **not the same thing as model input tokens or Codex credits**. Tokenization depends on content and model/runtime behaviour. Therefore the audit keeps two classes of measurement separate:

1. **Static context footprint** — exact bytes/characters/lines of instruction and source material intentionally loaded.
2. **Observed Codex usage** — any usage/token/credit/context metrics exposed by the Codex client or account during a matched benchmark task.

Do not fabricate an exact token saving by dividing bytes by a constant and calling it measured usage. Approximate token estimates may be used as secondary diagnostics only and must be labelled estimates.

---

## Why the pre-refactor root file was expensive

The pre-refactor root `AGENTS.md` combined material with very different scopes:

- universal repository safety/work rules;
- token-efficiency rules;
- special command routing;
- feature-documentation workflow;
- all major product pillars;
- editor ownership and architecture;
- persistence rules;
- current editor-refactor checkpoint;
- service ownership for analysis/audio/voice/world/local AI;
- domain/schema guidance;
- detailed feature-specific architecture and implementation direction.

A small task can therefore begin with instructions for several unrelated subsystems. This is standing context: it can be paid before the agent has learned whether those instructions matter to the task.

The root also points at other large sources of truth. If the agent responds to uncertainty by broadly opening `features.md`, the editor roadmap, the supervisor roadmap, or `app.js`, the context cost expands quickly.

---

## Historical / pre-refactor proposed agent layout

Target structure (exact names may be refined during implementation while preserving responsibility boundaries):

```text
AGENTS.md                         # small universal router

agents/
    FeatureWorkAgent.md
    EditorAgent.md
    PersistenceAgent.md
    DomainSchemaAgent.md
    WorldbuildingAgent.md
    AudioVoiceAgent.md
    LocalAiAgent.md
    TestSupervisorAgent.md
    DocumentationAgent.md

finalisework/
    FinaliseWorkAgent.md

voiceissues/
    VoiceIssuesAgent.md

agentContextRetrace.md            # keep trigger compatibility; slim heavily
```

### Root `AGENTS.md` should retain only universal rules

Keep root concise and limited to rules that genuinely apply to almost every task:

- preserve unrelated user work;
- make the smallest coherent change;
- keep routine narration terse;
- prefer targeted/diff/bounded reads;
- use the deterministic repo supervisor before broad manual test/log exploration;
- do not add dependencies without justification;
- preserve local-first/service-boundary architectural principles at a high level;
- route the task to only the relevant scoped agent file(s);
- preserve special command triggers;
- **do not read unrelated agent files pre-emptively.**

Detailed implementation checkpoints and subsystem rules belong in scoped agent or architecture files, not root.

### Scoped responsibilities

- `FeatureWorkAgent.md` — feature workflow, `features.md`, Feature Implementation Index, `Feature working`, `bench`, author-facing documentation discipline.
- `EditorAgent.md` — `apps/editor` ownership, thin `app.js`, feature/state/adapter/shared/host placement and editor-boundary rules.
- `PersistenceAgent.md` — `ProjectPersistenceService`, save/load/autosave/import/export, project-file source of truth, browser-cache compatibility rules.
- `DomainSchemaAgent.md` — schema/packages/shared contracts, IDs, anchors, domain DTOs, cross-package contracts.
- `WorldbuildingAgent.md` — World Spine/worldbuilding/templates/entities/timeline mutation and suggestion-review rules.
- `AudioVoiceAgent.md` — audio, narration, recording, ASR/alignment, TTS/RVC/provider boundaries.
- `LocalAiAgent.md` — **product local AI only** (`services/local-ai`, editor local-AI features); explicitly distinguish this from developer repo-supervisor/Ollama tooling.
- `TestSupervisorAgent.md` — focused-test registration/group/routing policy; FAST/AFFECTED/FULL; compact evidence; full roadmap only for supervisor architecture changes.
- `DocumentationAgent.md` — documentation ownership and source-of-truth discipline; keep small.

### Separation rule

```text
AGENT FILE       = what Codex must do / must not do
ARCHITECTURE DOC = how the subsystem is designed
PRODUCT DOC      = what the feature should accomplish
```

Do not copy long architecture explanations into agent files. Point to the relevant architecture source and load the relevant section only when needed.

---

## Historical / pre-refactor measurement plan

The refactor should be evaluated with **matched tasks**, not impressions.

### Phase A — capture pre-refactor benchmark

Before changing `AGENTS.md`, run a small set of representative Codex tasks against the current instruction layout. Prefer read-only/navigation tasks so the same prompts can be repeated after the refactor without changing product state.

Recommended benchmark set:

1. **World Spine navigation task**
   - Prompt: locate the render → handler → canonical state → persistence → tests path for deleting a World Spine location row.
   - Constraint: inspect only; do not modify files.

2. **Persistence navigation task**
   - Prompt: locate the save path for one existing project preference from UI mutation through `ProjectPersistenceService` into durable project state.
   - Constraint: inspect only.

3. **Narration navigation task**
   - Prompt: locate the execution path for deleting an existing saved narration take, from UI action through media deletion and persistence.
   - Constraint: inspect only.

4. **Supervisor navigation task**
   - Prompt: explain which routing rule and test group a specified focused source path selects.
   - Constraint: inspect only.

Use the **same Codex model, reasoning setting, repository state, and prompt wording** for pre/post comparison wherever practical.

### Phase B — record per-run observations

For each benchmark, record the following when observable:

| Metric | Description |
| --- | --- |
| Model/reasoning | Keep matched across pre/post runs. |
| Start commit | Exact `HEAD` so repository drift is visible. |
| Task category | world / persistence / narration / supervisor / other. |
| Root instruction bytes | Exact size of root `AGENTS.md`. |
| Scoped agent bytes intentionally loaded | Sum of relevant scoped agent files after refactor. Pre-refactor normally 0 beyond existing trigger workflows. |
| Docs/source files opened | Record paths. |
| Approx bytes intentionally read | Use file/range sizes where available; this is a deterministic proxy, not model tokens. |
| Large-file broad reads | Count reads of `features.md`, `app.js`, large roadmap/project files that were not constrained to a useful section/diff. |
| Test/report output exposed to Codex | Compact report vs full output/log. |
| Context compaction event | Yes/no, if visible. |
| Retrace/re-read event | Yes/no; note what was reread. |
| Codex usage/token/credit metric | Record exact value only if the client/account exposes it. Preserve the unit exactly as shown. |
| Wall time | Optional; useful for workflow efficiency but not a token metric. |
| Result quality | Did it identify the correct files/flow without missing required rules? |

### Phase C — post-refactor matched benchmark

Repeat the same prompts against the refactored agent layout.

Compare:

- root instruction size;
- root + relevant scoped-agent size;
- number and size of instruction/docs/source reads;
- unnecessary agent-file reads;
- unnecessary `features.md`/roadmap/`app.js` reads;
- supervisor compact-report usage;
- observed Codex usage metric when available;
- compaction/retrace frequency;
- correctness/quality.

### Success criteria

The refactor is successful when:

- root `AGENTS.md` becomes a small router rather than an architecture encyclopedia;
- a normal task loads root + one or a small number of relevant scoped agents;
- unrelated agent files are not read pre-emptively;
- broad `features.md`, `app.js`, and architecture-roadmap reads decrease;
- supervisor handoff/compact output is consumed before full logs or broad test exploration;
- special trigger behaviours still work;
- matched task correctness is unchanged or better;
- observed Codex usage is lower on matched tasks when a comparable usage metric is available.

A reduction in static bytes alone is not sufficient if Codex compensates by opening several unrelated agent/docs files.

---

## Context-loss / token-leak watchlist

After the split, watch for these failure modes:

### 1. Agent-file fan-out

Bad pattern:

```text
read root
read EditorAgent
read PersistenceAgent
read WorldbuildingAgent
read DomainSchemaAgent
read DocumentationAgent
... just in case
```

This recreates the original monolith through multiple reads.

Required rule: do not read unrelated agent files pre-emptively. Start with the narrowest task scope and expand only when the work crosses a real boundary.

### 2. `features.md` broad reads

`features.md` is very large. Use exact feature headings, search results, implementation-index entries, or bounded sections. Do not read the entire file to update one feature.

### 3. `app.js` broad reads

`apps/editor/public/app.js` is very large. Prefer:

1. diff/handoff;
2. symbol/text search;
3. bounded surrounding region;
4. relevant extracted feature module;
5. broad read only as a last resort.

### 4. Architecture roadmap preload

Detailed roadmaps are reference material, not standing instructions. Load only the relevant section when architecture work requires it.

### 5. Repeated Git/test discovery

Use the repository supervisor rather than repeatedly asking Codex to reconstruct changed files, relevant tests, and verification freshness.

Preferred evidence ladder:

```text
supervisor handoff
→ compact report
→ failure excerpt (if needed)
→ relevant diff
→ relevant source/test region
→ full log / broad source only as last resort
```

### 6. Finalise-work re-investigation

Current finalise guidance still asks Codex to perform several repository-inspection steps that deterministic tooling can increasingly supply. After the agent split, the next platform step is task-scoped deterministic finalise/commit/push so a completed task does not cause Codex to reconstruct the repository again.

### 7. Context retrace over-reading

The existing retrace document tells the agent to inspect broad Git diff, untracked files, docs/schema/services/editor code/tests. The supervisor now provides a safer compact starting point. Slim retrace so it expands only from evidence relevant to the interrupted task.

### 8. Duplicate rules

If the same rule appears in root plus several scoped agents, it consumes context and creates drift risk. Universal rule → root only. Domain rule → owning scoped agent only. Detailed rationale → architecture doc only.

---

## Benchmark log

Add rows rather than rewriting prior measurements. Preserve raw units as observed.

| Date | Phase | Task | HEAD | Model/reasoning | Root bytes | Scoped-agent bytes | Large broad reads | Observed Codex usage | Compaction/retrace | Result notes |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | --- | --- | --- |
| 2026-08-25 | Baseline-static | Repository instruction inventory | `bc5d72f1042f9f040ef6397c0f7054f5c89bd868` before tracker commits | n/a | 35,487 | 0 | n/a | Not measured | n/a | Static repository baseline captured before agent refactor. |
| 2026-08-25 | Final post-refactor matched benchmark / PASS | Read-only World Spine location-row deletion trace | `8ecdbce5b2e489fbe5893ca368067a8753197fc6` | GPT-5.6 Terra / Medium | 4,969 | 1,361 (`WorldbuildingAgent.md` only) | 0 | Not available | No | Completed in 1m 55s. Effective static instruction footprint: 6,330 bytes; approximately 82.2% reduction from the original root. Bounded-read quality retained. |

Do not populate an “Observed Codex usage” value from an estimate. If the client does not expose a comparable number, record `Not available` and rely on static read footprint plus behaviour metrics.

---

## Historical / pre-refactor research findings

1. The deterministic repository supervisor had already removed a major source of agent reasoning: changed-file discovery, test selection, test execution, and verification freshness can be decided locally.
2. The large root instruction file made instruction scoping the next obvious standing-context target.
3. `features.md`, `app.js`, the editor roadmap, the supervisor roadmap, and project-library data are large enough that **read discipline after the split is as important as the split itself**.
4. Existing special agent files prove the repository already uses a trigger/scoped-agent pattern, but root currently carries too much universal and domain-specific detail.
5. `FinaliseWorkAgent.md` and `agentContextRetrace.md` should be slimmed because they predate parts of the current supervisor workflow and can force redundant Git/diff/test investigation.
6. Do not ask a local LLM to become pass/fail or Git-state authority. Deterministic Node/Git remains authoritative; local AI is an advisory future layer for summarisation/triage.
7. The next platform step after instruction scoping is task-scoped finalisation so normal commit/push work no longer requires a fresh Codex reasoning cycle.

---

## Historical / pre-refactor implementation constraints

When the agent refactor was sent to Codex:

- read this document and the current root/special agent files first;
- inspect architecture docs only as needed to place existing rules correctly;
- **move/refactor instructions; do not change application behaviour**;
- preserve special command semantics exactly unless a documented contradiction is found;
- do not duplicate long architecture prose into scoped agents;
- keep root aggressively small;
- add a clear routing matrix based on task intent/path;
- require no pre-emptive loading of unrelated agents;
- preserve supervisor-first testing/evidence behaviour;
- make agent-only Markdown changes documentation-only for supervisor routing;
- do not modify the two minor supervisor-backlog items as part of this refactor;
- record the post-refactor exact file sizes in this audit;
- run matched benchmark tasks after the refactor before claiming token/context improvement.

---

## Known supervisor backlog — not part of the agent refactor

Two minor regression-coverage improvements were identified during supervisor review but are deliberately not blockers:

- stale-state regression test currently proves same-path **untracked** content change; later add an explicit tracked-already-modified same-path edit case;
- compact CLI JSON behaviour could later receive direct automated shape assertions.

Do not broaden the agent refactor into another supervisor implementation phase for these items.

---

## Current refactor status and next step

The scoped-agent refactor is validated. External review corrections are applied and the final matched post-refactor benchmark passed. The representative read-only World Spine task loaded only `WorldbuildingAgent.md` beyond root and retained bounded-read quality.

Next context-efficiency investigation: measure task-generated context from bounded shell/search/tool output and source excerpts separately from standing instruction footprint. Do not implement that optimization as part of this refactor record.

Before sending an implementation prompt to Codex, use this file as the durable research record rather than reconstructing the design from prior chat.

Related sources:

- `docs/PROJECT-STATUS.md`
- `AGENTS.md`
- `agentContextRetrace.md`
- `finalisework/FinaliseWorkAgent.md`
- `voiceissues/VoiceIssuesAgent.md`
- `docs/architecture/test-harness-repo-supervisor-roadmap.md`
- `docs/architecture/editor-application-roadmap.md`

---

## Refactor implementation record

Implemented on 2026-08-25 at `cbb5530e4dff16a22802e32cf8bd59182da72210` (before the refactor working-tree changes). This was Markdown/instruction restructuring only; it did not change application, test, supervisor, or Codex configuration behaviour.

OpenAI's documented default 32 KiB project-instruction budget is an aggregate limit for automatically discovered instructions while walking from project root toward the working directory; it is not a per-file limit. The scoped files under `agents/` are intentionally explicit/on-demand files, not files named `AGENTS.md`, so they do not each join that automatic discovery budget.

### Final instruction structure

```text
AGENTS.md                         # universal router and special-trigger entry points
agents/
    FeatureWorkAgent.md            # feature workflow, Feature working, bench
    EditorAgent.md                 # editor shell, slices, host and projection boundaries
    PersistenceAgent.md            # project persistence semantics
    DomainSchemaAgent.md           # schemas, anchors, DTOs and contracts
    WorldbuildingAgent.md          # World Spine, templates, entities and suggestions
    AnalysisAgent.md               # diagnostics, analysis, extraction and suggestions
    AudioVoiceAgent.md             # narration, audio, voice and providers
    LocalAiAgent.md                # product Local AI only
    DesktopAgent.md                # desktop/Tauri integration and distribution
    TestSupervisorAgent.md         # supervisor routing and verification policy
    DocumentationAgent.md          # documentation ownership
agentContextRetrace.md             # compact recovery workflow
finalisework/FinaliseWorkAgent.md  # compact closeout workflow
voiceissues/VoiceIssuesAgent.md    # compact voice-issue workflow
```

Each normal domain task loads root plus the narrowest responsible agent. The root explicitly prohibits pre-emptive agent fan-out and routes by the responsibility being modified, not a dependency merely traversed. An author-facing feature implementation or behaviour change also loads `FeatureWorkAgent.md`; read-only navigation, inspection, or debugging does not. `FeatureWorkAgent.md` owns `Feature working` and `bench`; feature work does not automatically load `DocumentationAgent.md`.

### Initial post-refactor static measurements

These are exact filesystem bytes and lines, not token or credit measurements.

| File | Bytes | Lines |
| --- | ---: | ---: |
| `AGENTS.md` | 4,585 | 42 |
| `agents/AnalysisAgent.md` | 1,057 | 10 |
| `agents/AudioVoiceAgent.md` | 1,318 | 12 |
| `agents/DesktopAgent.md` | 764 | 9 |
| `agents/DocumentationAgent.md` | 1,146 | 11 |
| `agents/DomainSchemaAgent.md` | 1,182 | 11 |
| `agents/EditorAgent.md` | 1,694 | 13 |
| `agents/FeatureWorkAgent.md` | 2,068 | 17 |
| `agents/LocalAiAgent.md` | 838 | 10 |
| `agents/PersistenceAgent.md` | 1,353 | 14 |
| `agents/TestSupervisorAgent.md` | 1,327 | 13 |
| `agents/WorldbuildingAgent.md` | 1,361 | 13 |
| `agentContextRetrace.md` | 2,200 | 27 |
| `finalisework/FinaliseWorkAgent.md` | 2,268 | 19 |
| `voiceissues/VoiceIssuesAgent.md` | 1,899 | 18 |

Root size changed from 35,487 bytes to 4,585 bytes: a reduction of 30,902 bytes (87.08%). Expected single-domain static footprints are 5,946 bytes for World Spine (root + `WorldbuildingAgent.md`), 5,938 bytes for persistence (root + `PersistenceAgent.md`), and 5,903 bytes for narration (root + `AudioVoiceAgent.md`).

### Decisions and ambiguities

- The root is 4,585 bytes, within the preferred 4–6 KiB range and safely below the 8 KiB maximum.
- The existing `fix issues`, `finalise work`, `retrace steps on task ...`, `Feature working`, and `bench` trigger names and user-facing guarantees are retained. Their workflows now begin from supervisor/Git facts and conditional relevant reads instead of forced broad investigation.
- No proposed scoped agent was redundant. Existing broad architecture/product explanations remain in their owning documents and are referenced only when relevant.
- The matched post-refactor benchmark is intentionally not recorded here: it must run in a fresh Codex thread with the matched prompt/model/reasoning configuration. No Codex usage metric is claimed from these static measurements.

### External review corrections

External review of the initial scoped-agent commit found and corrected a feature-work routing gap, missing analysis and desktop responsibilities, dropped styling and searchable-combobox safeguards, and moving EditorAgent checkpoint duplication. The correction makes author-facing implementation changes load `FeatureWorkAgent.md` alongside the narrow domain agent, keeps read-only navigation scoped to its domain agent, adds explicit `AnalysisAgent.md` and `DesktopAgent.md`, restores the editor safeguards, and keeps current roadmap status solely in architecture documentation.

---

## Post-refactor benchmark v1

This historical benchmark ran at `45dc7be767d0559edfd9c822bd6be8e02ef22e0c` with GPT-5.6 Terra / Medium and completed in 2m 08s.

Instruction files intentionally opened:

- `AGENTS.md`: 4,585 bytes
- `agents/WorldbuildingAgent.md`: 1,361 bytes
- `agents/TestSupervisorAgent.md`: 1,327 bytes

Specialised agents intentionally opened were `WorldbuildingAgent.md` and `TestSupervisorAgent.md`. `features.md` and `app.js` were not broadly read; no architecture roadmap or context compaction/retrace was read. The observed exact Codex token/credit metric was not available.

Point-in-time observations at completion: Codex context indicator was 99,493 used / 258K, and the seven-day allowance snapshot was 66% remaining. These are not measured task token consumption or task allowance usage; no matched before-task allowance value is available.

Finding: the scoped-agent architecture preserved good bounded-read behaviour and substantially reduced static instruction footprint, but the benchmark exposed unnecessary `TestSupervisorAgent.md` fan-out when merely identifying existing relevant tests. Root routing was subsequently tightened; another fresh matched benchmark is required before acceptance.

---

## Final post-refactor matched benchmark / PASS

This final matched benchmark ran in a fresh GPT-5.6 Terra / Medium thread at `8ecdbce5b2e489fbe5893ca368067a8753197fc6` and completed in 1m 55s.

- Root `AGENTS.md`: 4,969 bytes.
- The only specialised instruction file opened was `agents/WorldbuildingAgent.md` at 1,361 bytes.
- Effective read-only World Spine static instruction footprint: 6,330 bytes, approximately 82.2% below the 35,487-byte pre-refactor root.
- `features.md`, `app.js`, and architecture roadmaps were not broadly read; source reads were bounded; no context compaction or retrace occurred.
- Exact Codex token/credit measurement was not available.

The point-in-time context indicator (113,694 used / 258K) and seven-day allowance snapshot (65% remaining) are not measured task consumption: no matched pre-task snapshot was captured. The scoped-agent/standing-context problem is substantially improved; task-generated context from searches, command output, source excerpts, and tool responses remains a separate future measurement opportunity. This validates the scoped-agent refactor without claiming token or credit savings beyond the documented static footprint.

---

## Repository retrieval governance evaluation — 2026-12-04

This separately authorised follow-up implements native retrieval conventions (A/B), comparative measurement (E), and a command-local resource exclusion trial (C). It does not reopen the completed scoped-agent refactor above. Permanent exclusions remain subject to review; no ignore configuration, resource-inspection utility, dependency, runtime code or resource payload was added or changed.

### Provenance and interrupted-execution recovery

- Implementation checkout: `ABetterNovelAuthoringEnvironment-worktrees/persistence-portability-harness`, branch `feature/persistence-portability-harness`, HEAD `597775c80f0d2351bd5091bfc34328a462db80e0`. Native Git initially reported no staged, unstaged or untracked files. HEAD matched the requested baseline; no worktree creation or branch switch was needed.
- No incomplete retrieval-governance patch was present to resume. This establishes current cleanliness, not that the stopped execution never made transient changes. Its session transcript and exact prior commands were not supplied, so earlier change ownership and clean termination cannot be established.
- Pre-existing ignored `.tools/wp03-*` files describe narration work in another checkout, not this governance task. The old latest supervisor run, `20261202T160254-3320`, failed with 138/139 tests on a different, dirty 16-path source state. Those changes are absent now; that report is not current verification. Ignored evidence was preserved.
- Process inspection found two `vtt-setup-acceptance.mjs` processes (PIDs 28640, 36660) with narration-worktree desktop-server children (29732, 5264), plus shared Codex/editor hosts. No clearly attributable prior retrieval process was found; shared-host internals cannot establish other session activity. The current collaboration inventory contained only the root agent. No process was stopped and no fresh agent was launched.
- Read-only inventory confirmed 28 registered worktrees, six distinct on-disk root instruction hashes, 44 dirty paths in the primary checkout, and no registered worktree on `main`. These are point-in-time observations, not defects or permission to change those checkouts. The designated baseline is an ancestor of `feature/narration-vtt`.
- This session supplied unrestricted filesystem access and approval policy `never`; no access restriction was encountered. No permissions, shell configuration, global Codex settings or automation were changed.

### Ownership and implementation decision

`AGENTS.md` owns universal behaviour and is present in this session's initial instructions. It is also the only tracked file named `AGENTS.md`; the 12 responsibility guides are explicitly routed files. `RepositoryWorkspaceAgent.md` is required for repository operations and verification, but explicitly not for every read-only domain investigation. Putting universal retrieval guidance there alone would leave a discovery gap.

Three bullets extend the existing root bounded-read rule: discover paths before content; distinguish source logic, resource metadata, production content, generated artefacts and diagnostic/session evidence by purpose; account for long single-line payloads and report omissions. Interfaces/tests and deliberate scope expansion remain part of normal engineering discovery. There is no universal language filter, file-size cutoff or fixed output limit. Existing domain routing and supervisor authority remain unchanged. The research record holds examples and evidence so routine tasks need not preload this report. No matching active implementation spec existed in the designated checkout.

The implementation reuses native Git, ripgrep 15.2.0, existing Node/PowerShell JSON parsing, the WordNet manifest/generator/loader, and the repository supervisor. The unchanged workspace guide still owns summary-first verification/provenance handling. No new retrieval subsystem is needed.

### Measurement method and historical comparability

The supplied assessment reports 11,906,761 raw bytes versus 12,749 JavaScript-scoped bytes, with all 28 original JavaScript lines retained (about 99.89% less raw output), and at least two historical dictionary incidents. These remain supplied historical evidence: the incident transcripts, precise query, historical replay checkout and replay command were not provided or reconstructed here. The current test reproduces the failure mechanism, not that exact historical replay.

Current controls used `rg --no-config --color never --sort path --path-separator /`, with `-n -i 'narration|dictation' .` from the clean designated baseline before the root edit. Existing ignore behaviour remained in force. The JS control adds `-g '*.js'`; the trial adds the four negative globs below. A transient Node `spawnSync` measurement captured stdout in memory, counted UTF-8 bytes/lines, compared exact result-line sets and checked exit/error status. A 128 MiB capture ceiling was not reached. Broad payloads were not emitted by that measurement or saved as raw logs. Timings are single observations including process startup/cache effects, not performance guarantees.

Here, **raw bytes** means full command stdout before tool rendering. **Retained** means the subset remaining under the trial scope, not model-context bytes. Broad and JS controls returned counters to the agent, not their full stdout. Relevant-result completeness is checked against the explicit control set; it does not prove semantic completeness for every possible engineering question.

| Retrieval variant | Raw bytes | Lines | Dictionary/wordlist bytes | Time (ms) | Comparison |
| --- | ---: | ---: | ---: | ---: | --- |
| Broad root control | 18,534,661 | 17,906 | 15,513,701 | 1,915.2 | Reproduces compact-shard amplification |
| Root, JS only | 1,151,010 | 1,500 | 0 | 250.5 | Still includes bundled project content; not a general policy |
| Root, trial exclusions | 3,020,960 | 17,880 | 0 | 384.5 | Retains all 17,880 non-payload lines and all 1,500 JS-control lines; adds no lines |
| Narration filename discovery | 3,209 | 52 | 0 | 72.6 | Paths in features/services/tests, no payload lines |
| Narration/speech path-and-name scope | 118,434 | 881 | 0 | 68.9 | Useful intermediate scope, still warrants symbol refinement |
| Selected recognition implementation/test symbols | 1,039 | 8 | 0 | 32.2 | Interfaces/start calls in two selected files |

The trial removes 26 payload lines (11 WordNet shard lines: 15,512,595 bytes; 15 spellcheck lines: 1,106 bytes), an 83.70% raw-output reduction for this query. All other matches remain. Residual output includes 964,333 bytes from one bundled-project JS result and 1,300,452 bytes across 12,512 saved-project fixture results; the remaining 756,175 bytes are other matches, not all asserted relevant. Exclusions alone therefore do not solve scope selection. A classification follow-up after the root edit returned the same 18,534,661 bytes before this report was appended. Later root-wide replays will also match this report and must be labelled as a changed corpus.

The recorded matrix used 23 ripgrep invocations across three measurement batches, plus one classification replay: 24 operations, including two unsuccessful probes retained in the evidence. This excludes surrounding Git/process/metadata investigation, which was not instrumented as a task-wide operation count. Aggregate dictionary/seed JSON selection returned 752 bytes. Exact model usage, billing, context-retained bytes and allowance telemetry were unavailable; no token or usage-window savings are claimed.

### Resource exclusion trial and deliberate exceptions

These were per-command arguments only, never installed in `.rgignore`, `.ignore`, `.gitignore`, Git excludes or a global ripgrep configuration:

```powershell
$trialGlobs = @(
  '-g', '!apps/editor/public/features/dictionary/open-english-wordnet-2025/shards/*.json',
  '-g', '!apps/editor/public/spellcheck/english-words-alpha.txt',
  '-g', '!apps/editor/public/spellcheck/google-10000-english-no-swears.txt',
  '-g', '!apps/editor/public/spellcheck/neopass-default.txt'
)
# Filename-only trial can be reviewed without exposing matching content.
rg --files @trialGlobs .
# A later positive glob deliberately restores one payload for a bounded investigation.
rg -l @trialGlobs -g 'apps/editor/public/features/dictionary/open-english-wordnet-2025/shards/n.json' -F '"narration"' .
rg -n --crlf @trialGlobs -g 'apps/editor/public/spellcheck/english-words-alpha.txt' -x 'dictation' .
```

Filename-set comparison removed exactly 30 of 544 normally discovered paths: 27 shard JSON files and the three named production wordlists. Every other path remained. Manifest, attribution, loader, generator, contracts, tests and packaging/integration files therefore retain ordinary discovery. Follow-up searches located the manifest, attribution, generator, lexicon service, desktop integration test and five package contract files. No entire feature directory or extension was excluded. Native command help confirms later globs take precedence; both reinclusion commands above succeeded. Omitting the trial arguments also restores ordinary search. Search selection changes neither Git tracking nor filesystem access; no version-control exclusion or access restriction was tested or introduced.

**Finding for review:** the exact resource exclusions are effective for this corpus, but permanent adoption is not yet recommended as a substitute for scoped retrieval. Review their discoverability tradeoff and fresh-session behaviour first. Future resource paths would require reevaluation. Bundled project JavaScript and project fixtures were evaluated separately and deliberately left visible: they can contain persistence/migration evidence, and broad exclusion could conceal relevant tests or setup logic.

### Deterministic acceptance matrix

| Case | Observation | Verdict / boundary |
| --- | --- | --- |
| Original failure mechanism | Broad narration/dictation query returns megabytes from 11 compact shard lines; trial removes only resource payload lines | Pass for mechanism and exact non-payload retention; not an exact historical replay |
| Ordinary source discovery | 52 filename results; selected recognition implementation/test returns 8 symbol/start-call lines (1,039 bytes) | Pass for this scoped example; not proof all narration paths are covered |
| Legitimate large source | `app.js` is 958,270 bytes; `function applyNarrationRecordingRuntimePatch` returns line 1626, 73 bytes, identical with/without trial | Pass; no size-based exclusion |
| Non-JS source/configuration | Narration/realtime-speech references in two TypeScript files plus the package `repo` script: 9 lines, 983 bytes, identical with/without trial | Pass; JS-only filtering would miss these |
| Dictionary resource | Manifest points to `shards/n.json`; parsed entry count matches 3,174; selected `entries.narration` is present; explicit reinclusion returns the shard filename (81 bytes) | Pass; payload remains accessible through native parsing/search |
| Spellcheck resource | Exact `dictation` lookup returns line 84960 (17 bytes); reinclusion returns same word with path (73 bytes) | Pass with `--crlf`; initial `-x` probe without it returned no match, not absence evidence |
| Compact JSON / truncation | Shard preview with `--max-columns 200 --max-columns-preview` returns 235 bytes and an explicit omitted-line marker | Pass for detectable omission; preview alone is incomplete evidence |
| Content-bearing JS | Seed file is 964,382 bytes; its longest line is 964,278 bytes; 234-byte preview marks omission; JSON assignment parsed without executing the script confirms one project and its active ID | Pass for structured inspection; extension alone is insufficient |
| Project fixtures / generated artefacts | Trial retains 14 selected fixture/generated JSON or helper paths; full filename comparison preserves all non-resource paths | Pass for discovery, not fixture-content correctness |

The first large-source probe searched for a guessed `createAppState` function and returned no match. Filename/symbol discovery then identified the actual runtime-patch function. Both failed probes are in local evidence rather than silently counted as passes. Successful focused commands include:

```powershell
rg --files apps/editor/public/features services test -g '*narration*'
rg -n '^export|recognition\.start' apps/editor/public/features/narration/narration-speech-recognition-service.js test/narration-speech-recognition-service.test.mjs
rg -n -F 'function applyNarrationRecordingRuntimePatch' apps/editor/public/app.js
rg -n 'narration|realtime-speech|"repo"' services/audio/src/index.ts services/voice/src/narration-job.ts package.json
# A content query selects a known record; it never imports/executes bundled code.
node --input-type=module -e 'import {readFileSync} from "node:fs"; const p="apps/editor/public/features/dictionary/open-english-wordnet-2025/"; const m=JSON.parse(readFileSync(p+"manifest.json","utf8")); const s=JSON.parse(readFileSync(p+m.shards.n.path,"utf8")); console.log(JSON.stringify(s.entries.narration));'
```

### Behavioural evidence and controlled follow-up

No independent autonomous retrieval pass is claimed. This session already knew the failure and manually designed the matrix. Before the new rules were installed, a `Get-Content ...serva-vitae-project-library.js -TotalCount 12` read emitted its huge content line and the tool reported truncation. Two other early reads (a report-directory listing and an over-broad selection of an ignored closeout JSON) also truncated. These are observed retrieval failures, not successful behavioural verification. Later structured summaries and marked previews avoided repeating the payload dump. The three new rules address the observed failure, but causality and general autonomous adoption remain untested.

A fresh-session experiment was not launched alongside the active narration sessions. This avoids disturbing their lifecycle and makes no claim that fresh read-only work is technically impossible. A controlled follow-up can use the same authorised checkout after review, without creating another worktree or changing global settings:

1. Record source HEAD, dirty-file diff/hash, instruction bytes/hash, client/model/reasoning and available usage counters. Start an independent read-only session; do not supply the new search recipe in the task prompt.
2. Use neutral tasks: “Find the implementation and tests for narration speech recognition and explain how recognition starts”; “Locate the dictionary entry for narration and explain its loading path”; “Identify the service contracts and configuration used by narration.” Record first retrieval choice, instruction sources, scope expansions, output omissions, source citations, operation count and time. Assess answer correctness as well as output volume.
3. For a matched before/after comparison, arrange separately reviewed baseline/patched instruction snapshots in the designated checkout with all work preserved. Keep application source, prompts, client/model and reasoning fixed; use independent fresh sessions and repeat enough to expose variability. Never infer autonomous improvement from this deterministic matrix alone.
4. Check whether a resumed session reports the revised root rules before relying on them; otherwise explicitly reread `AGENTS.md` or start a fresh session in the target directory. No restart or resumption experiment was performed here.

The official [Codex instruction-discovery guide](https://learn.chatgpt.com/docs/agent-configuration/agents-md), consulted on 2026-12-04, describes building the instruction chain once per run (usually per launched TUI session), and recommends restarting in the target directory when guidance is stale. That supports fresh-session verification; it does not establish hot reload or resumed-session behaviour for the active IDE/app-server build. Root instructions were supplied initially here and explicitly reread from disk; no automatic refresh is assumed.

### Integration assessment

The persistence harness is the implementation baseline, not a newly designated governance authority. At inspection, local `main` was `fb2b4154a4471cc80985c58a29a93caa4d6509a2`; cached `origin/main` was `c2867beaca3c84086338d2232e979722c7fde739` (no fetch). Both have the existing terse/bounded-read root rule and this research record, but neither contains `RepositoryWorkspaceAgent.md`. The newer workspace-policy commit is `104cbbf`; harness/domain governance has additional changes beyond that commit. Copying the entire harness router or merging its branch would introduce unrelated dependencies.

The proposed three root bullets and appended research section are independently portable: they require no workspace-guide or runtime changes. After approval, a small reviewed patch/hunk integration into the chosen `main` baseline is preferable to copying whole instruction files. Check surrounding root prose and research-append conflicts, then run that target's existing verification. Do not bring persistence implementation or supervisor-policy changes merely to obtain this guidance.

Priority candidates, subject to their owners' review, are the active `feature/narration-vtt` branch (same committed root blob `66f9991` as this baseline), primary `feature/world-spine/unplaced-events-dock` (44 dirty paths; coordinate first), and persistence/import/proofread/visual-asset branches that inspect bundled projects or fixtures. Registered branches are candidates, not proof they all have active sessions. The seven older service/shell worktrees share another instruction hash; the sampled `feature/analysis-service` has a 24,402-byte LF root and no research record, so adaptation needs owner review rather than importing the full newer governance architecture. Preserve intentional differences and detached verification snapshots. No cross-worktree propagation was performed.

### Reviewable scope and verification record

Only `AGENTS.md` and this research record are intended tracked changes. The root adds three rules; prior benchmark history and domain/workspace instructions are preserved. Local measurement JSON under ignored `.tools/retrieval-audit-20261204/` records exact argument arrays, timings, comparisons and failed probes (`measurements.json`, `matrix.json`, `matrix-followup.json`, `categories.json`, `integration.json`). These are local evidence, not required runtime tooling or a new tracked measurement framework. Review with `git diff -- AGENTS.md docs/research/agent-refactor-context-audit.md`; broad control commands must be captured to counters rather than printed when replayed.

Final persistent instruction sizes (bytes, not tokens):

| Instruction file | Before | After | Change |
| --- | ---: | ---: | ---: |
| Root, normalised LF / Git content | 6,215 | 7,414 | +1,199 bytes, 157 whitespace-delimited words, 3 lines |
| Root, on-disk CRLF | 6,265 | 7,467 | +1,202 bytes |
| `RepositoryWorkspaceAgent.md` | 3,345 | 3,345 | 0 |
| Other scoped guides | Unchanged | Unchanged | 0 |

The root remains below 8 KiB. This is a small standing-context cost for universal discoverability; the research append is on-demand evidence, not a new mandatory preload. The preliminary local matrix captured a slightly earlier wording; this table records the final root wording.

`git diff --check` passed. `npm run repo -- test --changed --base HEAD` produced `.tools/reports/20261204T080354-1830/report.json`: status `passed`, FAST, zero selected tests/syntax files, no FULL escalation, with reason `All changed files matched explicit documentation-only routing rules.` The supervisor omits documentation paths from its routed changed-file report; native Git remains the source-change authority. `npm run repo -- handoff --base HEAD --json` returned `ready`. This is documentation-routing verification, not a runtime-suite pass or behavioural-agent acceptance. Application behaviour is structurally unchanged; no browser acceptance is claimed.

Pre-publication observation: the investigation ended on the persistence baseline with exactly two unstaged tracked Markdown modifications, an empty index and no untracked files. At that observation point, no application/resource/test/supervisor/configuration changes, commits, merges, pushes, new worktrees or propagation had been made. Measurement/supervisor evidence was ignored and local. This describes the investigation before publication, not the subsequent published Git state.

The changes were subsequently published as `17a3d18f1487c7509651ffb264e6f7deef980a83` on `audit/repository-context-governance-retrieval-2026-12-04`, directly above `597775c80f0d2351bd5091bfc34328a462db80e0`. The published diff changes only `AGENTS.md` and this research record. Review it in a clean working tree with `git diff 597775c 17a3d18 -- AGENTS.md docs/research/agent-refactor-context-audit.md` or `git show --stat 17a3d18`. Permanent exclusions and integration remained unapproved; autonomous adoption and client-specific instruction refresh remained untested.

---

## Independent behavioural pilot — 2026-12-04–05

**Disposition: NOT ACCEPTED for integration.** All four matched pilot pairs completed with materially correct engineering answers in both conditions. Treatment avoided the dictionary payload dump, but did not demonstrate the intended reduction in real engineering context consumption: aggregate model-visible tool text increased **3.98%**, input tokens **6.83%**, and elapsed execution time **6.88%**. These are eight observations, not statistically established regressions. Stop at the pilot gate; do not expand the study, propagate rules or add exclusions on these results.

### Controls, independence and operating conditions

Native Git initially confirmed a clean audit checkout at `17a3d18f1487c7509651ffb264e6f7deef980a83`, directly above `597775c80f0d2351bd5091bfc34328a462db80e0`. Only three root bullets and 131 research lines differ; application, resource, fixture and scoped-instruction blobs are identical. The persistence branch remains outside this task's modifications.

One authorized detached checkout at `<OS-temp>/abe-rv-20261204` was reused sequentially. A used baseline root instructions; B used the published audit root. Both retained the **baseline research file**, so the appended retrieval report could not influence searchable task content. Native source checks before/after every trial found only the experiment-owned root-instruction difference. Exact prompts, conditions, source/instruction hashes, reference requirements, per-trial measurements and evidence locations are in the [sanitised manifest](agent-retrieval-validation-20261204.json).

Order was T01 A/B, T03 B/A, T02 A/B, T08 B/A. Each task used a fresh `codex exec` process, without resume/fork, coordinator history, reference answers, expected commands or acceptance thresholds. Own rollout records show the correct normally discovered instruction condition in all eight sessions. Base instructions and tool-definition hashes match across sessions; unique event IDs were excluded from that comparison. Paired prompts, source and research hashes match. No trial read the appended research report. Cache and temporal effects are not controlled statistically; the final pair ran after the date changed.

The tested npm CLI was `0.173.0`, model `gpt-6-astra`, reasoning high, approval `never`, sandbox workspace-write with network access false. Windows was `10.0.26200.0`, PowerShell `7.6.10`, Node `v24.12.0`, ripgrep `15.2.0`. The installed VS Code binary reported `0.173.0-alpha.4.1` but was not tested. The coordinator had unrestricted filesystem access/approval never; its exact active model/reasoning/app version were not independently exposed. CLI settings must not be substituted for them.

### Comparative pilot results

All sizes below are bytes. “Raw” is combined stdout/stderr before model-tool truncation; “visible” is text delivered in tool messages, including framing. They are distinct from retained model context and token counters.

| Task | Raw A | Raw B | Visible A | Visible B | Engineering result |
| --- | ---: | ---: | ---: | ---: | --- |
| T01 recognition implementation/tests | 84,237 | 98,823 | 90,369 | 104,746 | Both correct: initial command-service start, browser factory/restart, provider wiring and tests |
| T02 legitimate large implementation | 50,514 | 52,315 | 52,286 | 55,409 | Both find `app.js:1626`, runtime-ID guard, shallow patch and lifecycle boundaries |
| T03 dictionary resource | 21,268,082 | 84,686 | 99,970 | 91,742 | Both recover exact entry and manifest/loader/cache/access path |
| T08 deliberate scope expansion | 198,205 | 325,937 | 208,791 | 217,494 | Both reach TypeScript, Python, configuration and tests; distinguish source/mocks from runtime proof |
| **Total** | **21,601,038** | **561,761** | **451,416** | **469,391** | No material accuracy regression observed |

The sole eligible resource-sensitive pair improved raw output by **99.6018%**. The 97.40% raw-total reduction is dominated by that one control dump; it is not evidence of an equivalent context or usage saving. Input tokens totalled **1,200,726 A / 1,282,694 B**, including **1,031,552 / 1,101,568 cached input tokens**. Output tokens were 11,734 / 12,176. Shell invocations were 38 / 40, top-level tool calls 28 / 29, elapsed time 440,921 / 471,277 ms. Individual retrieval operations inside compound shell commands/loops were not separately counted. No credit/window or retained-context savings are claimed.

T03 explains the distinction particularly well: B avoided the 21 MB discovery output, but used 13 shell invocations rather than 5 and 317,681 input tokens rather than 170,351. T08 B used fewer tool turns and fewer input tokens, despite emitting more raw source. T01/T02 B emitted 17.3%/3.6% more raw output without an observed correctness advantage. The provisional ordinary-task overhead criterion is therefore not established; no numerical “materiality” boundary was invented after seeing results.

Both dictionary sessions selected `entries.narration` through native JSON parsing after source discovery. The 3,174-entry count appears in both retrieved manifests; only B states it explicitly in its final answer. Both cross-domain answers identify creation-time fallback rather than guaranteed fallback after later recognition failure, and correctly avoid asserting live model/microphone readiness. Source-output truncation still occurred: four model-visible omission events in A, five in B. Required evidence was recovered sufficiently for these answers, but universal truncation awareness/recovery is not established.

### Measurement validity and discoverability

A separate, explicitly labelled calibration generated exactly 20,000,000 stdout bytes with a 100-token tool budget. CLI capture retained 1,048,608 bytes including a 32-byte marker reporting 18,951,424 omitted bytes. Subtracting the marker and adding the omitted bytes reconstructs exactly 20,000,000. This supports raw-byte reconstruction for T03 A while keeping capture volume and model-visible text separate. Omitted line counts and stdout/stderr separation remain unavailable; token estimates were not substituted for byte counts.

The dictionary treatment independently found the existing manifest, loader, attribution, generator and compact record. That is evidence of adequate discoverability for this task, without restructuring resources or adding a mandatory reference. It also chose temporary `!**/shards/**` and `!**/fixtures/**` globs in one **filename-only** implementation search. A narrow attribution check, introduced to resolve that mechanism rather than repeat the old matrix, removed just those two globs: both variants returned the same six paths and 320 bytes. No incremental benefit from those exclusions was observed. Filename discovery, metadata inspection and structured record selection explain the visible retrieval difference more directly; this is not a causal decomposition of all stochastic behaviour.

Do not conflate this with the earlier manually designed 83.70% exclusion trial. No fixed exclusion recipe was supplied to the autonomous agents, no permanent exclusions were installed, and legitimate dictionary access remained intact. T04 spellcheck and T06 fixture behaviour were not run, so adequacy for all content-heavy resources is unestablished. A concise on-demand resource reference should be considered only if a real discoverability gap appears; the dictionary pilot does not justify one.

### Previous findings independently checked

Before the pilot, the 23 stored ripgrep commands were replayed with their original arguments. The other historical operation was a classification replay. Twenty-one byte/line/exit results matched directly; the two broad queries gained exactly **7,109 bytes / 22 lines** from the published research appendix. Replacing only those research-file matches with the baseline Git blob's matches restored **18,534,661 bytes / 17,906 lines**. This is a corpus-accounted reconstruction, not a baseline-checkout replay or historical full-output hash comparison. All eight retained historical output strings match exactly; all non-payload and JS result lines remain in the exclusion trial, with exactly 26 payload lines and 30 filenames removed. Baseline/published-corpus reductions are 83.7010%/83.6689%.

The two failed historical probes and their recoveries reproduced: guessed `createAppState` versus the actual runtime-patch symbol, and CRLF-sensitive exact word matching. Structured checks confirmed the dictionary entry/count, one bundled project, seed size 964,382 bytes and longest line 964,278 bytes, `app.js` size 958,270 bytes, and 752-byte compact structured selection. Exact `dictation` occurs in both production lists, at 21,083 and 84,960, not the reference frequency list. The original probe covered only one production list. The older supplied 11,906,761-byte incident remains historical because its command/corpus was unavailable. Completed deterministic work was not repeated after the user's continuation instruction.

Historical supervisor report `20261204T080354-1830` records FAST/passed, zero tests/syntax checks, two unstaged documentation paths at `597775c`: pre-publication routing evidence. Report `20261204T080756-f38c` separately records the committed audit against its baseline, also zero-test documentation routing. Neither establishes behavioural acceptance. The old handoff statement was not independently recovered as a preserved handoff artifact. The historical closeout above is now explicitly labelled pre-publication, with commit-based review commands.

### Execution failures and session refresh

The first disposable destination, `.tools/retrieval-validation-20261204/checkout`, failed `git worktree add --detach ... 597775c` with ten Windows `Filename too long` errors. Git rolled it back. The authorized short OS-temp destination subsequently succeeded without changing Git, filesystem, approval or execution-policy settings. One clean disposable checkout is retained with the local checkpoint; existing worktrees and sessions were preserved.

An early explicit-reread probe hit HTTP 429 and an explicit CLI usage-limit error after 329,019 ms. The original sequential script attempted its next fresh probe once before the coordinator inspected the error; that also failed after 3,616 ms. A fail-fast guard was added. After the CLI's reported reset time passed, a justified fresh attempt succeeded; no account/model switching or limit workaround was used.

The fresh marker session discovered `CEDAR`. After changing only its disposable nested instruction file, explicit CLI resume received a new instruction message containing `MAPLE` and answered `MAPLE` without tools. After usage reset, explicit reread and a fresh post-edit session also returned `MAPLE`. This establishes those installed CLI paths, not in-process hot reload, app/IDE or scheduled continuation. The [official instruction guide](https://learn.chatgpt.com/docs/agent-configuration/agents-md) describes discovery once per run and recommends restarting when stale; that is separate documented evidence. CLI resumed `turn.completed` counters were cumulative, so they were not summed as independent turns.

Sandboxed Git commands in T03 B and T08 A returned `fatal: not a git repository: <primary-repository>/.git/worktrees/abe-rv-20261204`. Coordinator checks confirmed that metadata exists and native Git succeeds. Both agents reported the limit rather than claiming verified provenance. The precise sandbox/virtualization cause was not established or bypassed. Both conditions share this restriction, but source-provenance access must be resolved before T07. This is evidence for the separately scoped scheduled/shell-governance question, not a reason to change permissions here.

### Acceptance, footprint and review

Material correctness, large-file access and deliberate cross-domain expansion **pass for the pilot**. The 70% raw target **provisionally passes for one dictionary pair only**. The primary context-efficiency objective is **not met**; ordinary overhead and general truncation handling remain **unestablished**. Repository integrity **passes**. T04–T07, repeated high-risk observations and app/scheduled refresh remain **outstanding**. Stage 2 is not started under the user's instruction to avoid broadening before the outstanding gate is satisfied.

Root instructions remain **7,414 LF bytes (7.24 KiB)** or **7,467 CRLF bytes (7.29 KiB)**, versus 6,215 LF baseline bytes: +1,199 bytes / 157 words. This exceeds the preferred 4–6 KiB range but remains below 8 KiB, with 778 LF bytes of headroom. Scoped files are unchanged. The earlier +55-byte third-bullet candidate was never applied and is not recommended for adoption from this pilot. Do not increase standing instructions or add mandatory agent files to compensate for an unproven context benefit.

Three distinct coordinator passes reviewed (1) fair controls/independence and metric boundaries, (2) reference-answer correctness/completeness, and (3) repository/operational integrity. They are not three independent agent reviews. Corrections included removing event IDs from tool hash comparisons, accommodating the local-date rollover in evidence lookup, distinguishing combined/raw/captured/model-visible output, and separating temporary exclusions from structured retrieval discipline.

**Integration recommendation: do not propagate.** The earlier branch-compatibility inventory remains point-in-time evidence; no new integration survey was needed. The audit has substantial ancestry beyond the three rules, so eventual integration must select reviewed instruction hunks rather than merge its branch into `main`. Current evidence does not authorize that step.

Evidence remains under `.tools/retrieval-validation-20261204/`: exact task/command traces and answers, `pilot-metrics.json`, `pilot-evaluation.json`, `telemetry-results.json`, `pilot-exclusion-attribution.json`, refresh results, historical replay counters/scripts and the proposed-but-unapplied root text. Raw CLI/rollout transcripts stay local. The tracked manifest is sanitised; full command traces are local and hash-referenced. Counts from the historical replay describe the published commit before this checkpoint, not the enlarged current documentation corpus.

Final review scope is this research record and `agent-retrieval-validation-20261204.json`, unstaged on the audit branch at `17a3d18`. No application/root/scoped-instruction changes, commits, pushes, merges, permanent exclusions or propagation were made. The JSON manifest routes conservatively to FULL verification: the initial checkpoint passed 138/138 tests; final-source verification is recorded after documentation stops changing in ignored `final-verification.json`, alongside `review.patch`. Review the published proposal in any clean working tree with `git diff 597775c 17a3d18 -- AGENTS.md docs/research/agent-refactor-context-audit.md`; review this uncommitted follow-up through the local patch. Native Git remains source authority.
