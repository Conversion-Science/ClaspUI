# Phase 6 · Delivery and cross-phase audit

## Review decisions

1. **Final Phase 5 review.** Added visible provenance to shareable diagrams and snapshot identity to export summaries. URL-backed APIs and external assets export their origin only. This preserves a useful dependency label while keeping paths, queries, and fragments out of shared files.
2. **Phase 2 review · Source access.** Applied the chosen folder to typed desktop pull-request refs, including fork heads. Rejected ambiguous repository links. Local capture reads at most the remaining allowance plus one byte and rechecks the file identity after opening.
3. **Phases 3 and 4 review · Analysis and AI consent.** Accounted for shadowed names before linking API calls. Matched cross-file calls only to exported symbols and recognized case-insensitive HTML script attributes. Locked the symbol and task while preparing the consent preview. An incomplete cross-file match remains unresolved.
4. **Phase 5 and delivery review · Artifacts and release.** Reviewed packaging and privacy notices for all four optional providers. Placed desktop sources at the upstream repo root, kept the extension in its existing directory, and included automated regression tests. Private fixtures, chat excerpts, and working archives stay in the local workspace.

The cross-phase reviewers ran in sequence. Each reviewed the findings and changes from earlier work where they affected that review.

## Delivery reviews

1. **Desktop and packaging.** Confirmed upstream root paths, package and lock versions, and bundled workers, parser, grammars, and export code in the Windows ASAR. Clarified how to enter Code Mapper without Google and how to connect the GitHub CLI.
2. **Browser and privacy.** Matched the three ZIPs to the candidate source, confirmed v1.5.0 and the four optional provider origins, and checked the snippets-only disclosures. Production OAuth and policy publication remain store-release steps.
3. **Release gate.** Verified the staged file scope, documentation links, and acceptance limits. Kept conversation notes, private fixtures and unrelated builds out of Git.

## Release candidate

- Desktop version: **1.1.0**. Browser extension version: **1.5.0**.
- Destination: Conversion-Science/ClaspUI. Pull request base: the repository default branch, **main**.
- Test Windows and desktop Chromium and Firefox first. The macOS and Linux installers and runtime checks follow the Windows and browser acceptance.

## Verification

- **Windows Electron:** Captured a local mixed-language folder, reopened its saved snapshot, exported all five formats, and exercised provider failure with a synthetic response. The authorized desktop GitHub CLI resolved live NorthStar branch and folder captures.
- **Regression tests:** Run `node --test tests/mapper-*.test.mjs` from the repository root. The suite covers four provider adapters, consent boundaries, source capture, analysis, and export redaction and packaging.
- **Apps Script:** Google account access worked through clasp. The account did not list the named live projects. The saved SpendTally fixture and synthetic editor save/reauthorization checks passed. Live editor save and the production OAuth redirects remain release acceptance checks.
- **Live AI:** Request URLs, payloads, cancellation, and quota failure were tested with synthetic responses. Live provider acceptance requires user-supplied keys and explicit approval of the previewed excerpts.

- **Microsoft Edge:** A live public GitHub capture, cached snapshot tab, Markdown download, and commit-pinned source links passed. The test exposed a GitHub responsive layout with hidden duplicate branch controls. Map now selects a visible branch control and falls back to the repository content.
- **Firefox:** Loaded the temporary add-on in a real browser. Live GitHub capture and opening a second snapshot tab passed. WebDriver denied script access to the extension-owned tab, so live export from that tab was not verified. Packaged Firefox fixture tests cover cached analysis and reopening.
- **Browser builds:** The Chromium, Firefox, and Firefox source ZIPs passed checksum validation. Mozilla web-ext lint reported zero errors and 18 warnings in the existing toolbar and bundled libraries. Store review remains pending.
- **Windows builds:** Electron Builder produced unsigned x64 setup and portable executables. The packaged app opened Code Mapper, captured a live GitHub project through the existing CLI session, ran the analysis worker, and opened the export dialog.
