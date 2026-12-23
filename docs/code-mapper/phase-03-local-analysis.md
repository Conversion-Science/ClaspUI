# Phase 3 · Local analysis and views

## Decisions

- Added an offline Tree-sitter worker to both applications. The worker reads captured source and returns structure, symbol locations, and relationships. It requires no AI key and makes no provider requests. The desktop IPC hands the snapshot to the trusted app renderer. The extension viewer runs inside the extension origin, with an embedded mapper on supported pages and an extension-tab fallback.
- Pinned web-tree-sitter 0.25.10 and tree-sitter-wasm 2.0.5. Only the 21 grammar families used by the coverage map are shipped (including JSON metadata, base JavaScript for Apps Script/JSX, and separate TSX). Grammar files use deterministic gzip and load on demand from packaged resources. Runtime and grammar distribution notices are in mapper-vendor. The packaged extension CSP permits packaged WebAssembly while retaining self-only JavaScript.
- Both apps use the same worker, analysis module, rendering module, and style sheet. The independent packaging layouts mirror those files byte for byte. No graph library, CDN, or server dependency was added.
- Use the approved Outline family toggle and Source Tree/File Index layout selector. Mind Map supports Grouped by File, Focused Symbol, and Entry-point Flow. Grouped views limit initial file and node counts for readability; search and Outline selection narrow the displayed graph. Flow expands three call steps from an inferred entry or the chosen symbol.
- Show source location, evidence, declared parameters/returns when present, source excerpt, incoming/outgoing relations, and unresolved calls. GitHub excerpts link back to the pinned commit and exact source line. On narrow panes, show a native detail popup. Wide panes use the right rail. Graph connections also have a textual reading list.
- Treat call resolution as static inference, including local declarations, relative JS/TS imports, and Apps Script project globals. Show explicitly identified asset/import/API/service relationships separately. Limit fallbacks rather than guessing dynamic targets. Absolute dependency names, computed dispatch, framework conventions, and generated code can remain unresolved.
- Browser pop-outs reuse the stored snapshot. The extension keeps a bounded analysis cache, layout, and selection per retained snapshot. If an analysis is too large for the cache or has been replaced, the offline worker can rebuild it from already captured source, without refetching a repository. A host page receives capture counts, not raw source or symbol inventories. Embedded viewers are bound to the tab that captured the snapshot. Analysis or settings cache failures are surfaced in the viewer.

## Coverage and checks

Coverage is recorded per file: parsed, partial, or inventory only. File capture limits from Phase 2 still apply. The grammar matrix covers Apps Script, JavaScript/JSX, TypeScript/TSX, HTML, CSS, Python, Go, Java, C, C++, Rust, C#, Ruby, PHP, Kotlin, Swift, Bash, SQL, Lua, and Dart. Parser support does not imply whole-program type resolution. JSX/TSX provide React component symbols, while relative imports, simple routes, and file boundaries cover representative Node and workspace cases.

Initial tests exercised the named matrix, A-Team and SpendTally locally, packaged worker execution in Edge, and the five layouts from 320 to 1120 pixels. Review dispositions and final checks are recorded below.

## Sequential reviews



1. **Analyzer review.** Accepted fixes for parameters and variables shadowing an imported callable, independent route registrations, explicit unresolved dynamic calls, variable initializer reads, quoted C/C++ includes, TypeScript relative-module substitutions, and reporting truncated edge coverage. Added targeted regression tests at tests/mapper-analysis.test.mjs.
2. **View review.** Attached arrows to individual lane occurrences for reciprocal neighbors. Focused Symbol and Entry-point Flow now render their own evidence edges. Preserved tree expansion during rerenders and filters, restored focus to the originating node, and fell back to the new snapshot's inventory after analysis failure.
3. **Integration review.** Accepted per-snapshot model caching, serialized writes and eviction, visible cache failure status, capture-tab checks for embedded viewers, and parser provenance in the Firefox source package.

## Final verification

- Four analyzer regression tests passed with Node. The 20-language matrix parsed representative fixtures, alongside TSX and JSX coverage and SQL/Dart edge checks.
- A-Team produced 252 symbols and 571 relationships from nine source sections. SpendTally produced 2,006 symbols and 2,808 relationships from 27 source sections. The mapper surfaced unresolved sites. These are extraction counts, not whole-program accuracy measurements.
- The hidden Windows Electron runtime captured a test folder through real IPC and ran the packaged worker with the app protocol. The graph rendered from the resulting relationship.
- Headless Edge ran real packaged-source worker and WASM code. All five views rendered at 320, 390, 768, and 1120 pixels. Keyboard details and focus restoration passed.
- Chromium and Firefox background simulations covered same-snapshot reuse, two independent cached models, cache eviction, embedded tab isolation, and snapshot pop-out. Fresh ZIP builds for both passed. Live installed-browser OAuth and host iframe placement in those profiles remain separate acceptance checks. The extension's Open snapshot in new tab action is available if host page policies prevent embedding.
- Scope limits remain visible. Dynamic dispatch, external aliases, framework-generated routes, and cross-language linking can remain unresolved. Installed-browser Google OAuth and live access to the named Apps Script projects are still pending from Phase 2.

## Final independent Phase 3 review

Before Phase 4, a fourth reviewer verified incorrect edges for named-import member calls, unknown route handlers, and C/C++ pointer member calls, and found a stale search filter on new snapshots. Fixed those resolution and UI-state cases. A regression fixture covering the call and route issues passed alongside the earlier analyzer tests. The review found no source path back to host-page DOM.
