# Repository Agent Router

This repository is a local-first, open-source authoring environment: a writer's IDE for structured manuscripts, diagnostics, worldbuilding, narration, and character-voice audiobook production. Preserve that identity; do not design it as a generic document editor, notes app, chatbot shell, or voice-cloning frontend.

## Universal rules

- Preserve unrelated user work. Inspect the working tree before changing files; do not reset, clean, rebase, force-pull, delete, stage, commit, or overwrite work outside the task without explicit authorization.
- Make the smallest coherent change. Keep production, domain, UI, and provider responsibilities separated; do not add dependencies without a concrete need and justification.
- Preserve existing contracts unless a migration is intentional. Avoid speculative shared-schema renames; when evidence is insufficient, do not invent unsupported behaviour.
- Treat comments as durable context for human maintainers and future agents. Add concise comments for non-obvious intent, invariants, failure prevention, and meaningful stages inside functions/tests—especially persistence/filesystem authority, ordering/concurrency, compatibility, isolation, and deterministic harness logic. Explain why or what failure is prevented; do not narrate syntax.
- When substantially modifying a function or test, make a bounded pass for missing or stale intent comments in the affected code. Improve directly relevant nearby comments only; do not create repository-wide comment churn.
- Keep routine narration terse. Use targeted searches, diffs, symbols, and bounded reads. Do not broadly read `features.md`, `apps/editor/public/app.js`, architecture roadmaps, logs, or project data unless a specific task requires a bounded section.
- For source discovery, start with paths (`rg --files` with relevant globs) or matching filenames (`rg -l`), then search selected implementations, interfaces and tests. Expand scope deliberately when evidence is missing; state material exclusions when reporting completeness.
- Distinguish logic from content by purpose, not extension. For resource questions, inspect manifests, loaders, generators, schemas and attribution first; query selected records in content payloads (WordNet shards, spellcheck wordlists, bundled project JavaScript and project fixtures) only when needed. For generated artefacts, start with their producer/manifest; for diagnostics/session logs, start with the relevant run summary and provenance before targeted events.
- Compact JSON, minified files and content-bearing JavaScript can contain megabytes on one line: line limits alone are insufficient. Use filename discovery or structured field queries before printing payloads; use `rg --max-columns N --max-columns-preview` when line shape is uncertain. Keep tool-output budgets as secondary protection, identify omissions/truncation, and retrieve the needed field or source section before treating results as complete.
- For tasks with a matching `docs/implementation/active/` spec, read its execution contract first and expand into deeper diagnostic sections only when needed. Do not read `docs/implementation/archive/` during ordinary implementation; archived specs are opt-in historical evidence.
- Use native Git/shared repository utilities for repository/source facts and the repository supervisor for automated verification. Follow the scoped workspace route below for operating policy.
- Keep author-facing behaviour location-aware and durable where it affects structured project data. Keep UI rendering and model/provider mechanics behind the appropriate service, schema, or adapter boundaries.

## Scoped instruction routing

Read only the narrowest agent file for the responsibility being **modified**. Add another agent only when that responsibility also changes. Do not read unrelated agent files pre-emptively, and do not load an agent merely because code calls or reads that domain.

For repository/worktree operations, normal tool/test selection, controlled RUN execution, or workspace/RUN provenance interpretation, read `agents/RepositoryWorkspaceAgent.md`. Do not load it solely for ordinary read-only product/domain work.

| Responsibility being modified | Read |
| --- | --- |
| Author-facing feature addition or behaviour change, `Feature working`, or `bench` | `agents/FeatureWorkAgent.md` |
| Editor shell, host boundary, feature slice, editor state, or adapter | `agents/EditorAgent.md` |
| Save/load/autosave/import/export or project-cache semantics | `agents/PersistenceAgent.md` |
| Canonical schema, IDs, anchors, DTOs, or shared contracts | `agents/DomainSchemaAgent.md` |
| World Spine, templates, entities, timeline nodes/edges, or world suggestions | `agents/WorldbuildingAgent.md` |
| `services/analysis`, diagnostics, issue/event/continuity analysis, or extraction/suggestion analysis | `agents/AnalysisAgent.md` |
| Narration, recording, ASR/alignment, audio takes, TTS, voice conversion, or provider boundary | `agents/AudioVoiceAgent.md` |
| Product Local AI (`services/local-ai` or author-facing local-AI features) | `agents/LocalAiAgent.md` |
| Desktop/Tauri shell, lifecycle, filesystem integration, local desktop settings, packaging, or distribution | `agents/DesktopAgent.md` |
| Changing repository-supervisor implementation, routing configuration, test-group definitions/registration, verification policy, or supervisor architecture | `agents/TestSupervisorAgent.md` |
| Documentation architecture, source-of-truth placement, or public/product/architecture docs | `agents/DocumentationAgent.md` |

Examples: read-only World Spine navigation loads `WorldbuildingAgent.md`; implementing an author-facing World Spine behaviour loads `WorldbuildingAgent.md` + `FeatureWorkAgent.md`; changing which tests World Spine routes to loads `TestSupervisorAgent.md`. Add `PersistenceAgent.md` only when persistence semantics change. Narration/voice work loads `AudioVoiceAgent.md`, not automatically `EditorAgent.md`. Product Local AI work loads `LocalAiAgent.md`; developer tooling is not product Local AI. Feature documentation does not by itself require `DocumentationAgent.md`.

Do not load `TestSupervisorAgent.md` merely to use or run the existing supervisor, consume a supervisor handoff/report, inspect existing tests, identify existing coverage for ordinary feature work, or run focused tests.

## Special workflows

- `use the automated manual test process`: read `agents/RepositoryWorkspaceAgent.md`, then the **Automated manual test process** section of `docs/implementation/active/regression-workspace-logging.md` and the requested CASE contract. Use the existing RUN controller and browser runner; preserve explicit limits and keep browser acceptance separate from supervisor results.

- `fix issues`: read `voiceissues/VoiceIssuesAgent.md` before the active issue list and follow it.
- `finalise work`: read `finalisework/FinaliseWorkAgent.md` before closeout and follow it.
- `retrace steps on task ...`: read `agentContextRetrace.md` and follow its recovery procedure before continuing.
- `Feature working` and `bench`: read `agents/FeatureWorkAgent.md` before acting.

Agent files state what Codex must or must not do. Architecture documents explain how a subsystem works. Product documents explain what a feature is meant to accomplish. Keep each rule in its owning location wherever practical.
