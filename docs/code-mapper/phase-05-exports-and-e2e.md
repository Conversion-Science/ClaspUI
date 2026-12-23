# Phase 5 · Exports and end-to-end acceptance

## Decisions

- The export dialog reads the current, cached analysis and identifies the project, pinned commit when present, and capture time. Full scope means the captured map regardless of layout or filter. Selection includes the selected item, its descendants when applicable, incident relationships, and supporting nodes. The selector identifies the source path and line.
- Export produces Markdown, SVG, PDF, PNG, and offline interactive HTML. A single format saves or downloads directly, while multiple formats are bundled in a ZIP. The browser export control lives in the extension-owned snapshot tab.
- Export data uses an explicit metadata projection. It excludes raw source, source notes, AI requests and answers, and provider credentials. Dynamic unresolved targets are generalized to avoid serializing raw expressions. GitHub source links are reconstructed from validated repo, commit, and path metadata. The existing **Save snapshot with source** option remains distinct.
- Filenames preserve GitHub repository, ref, short SHA and capture date where present. Apps Script filenames use capture date, script ID, and project title. Selection names are added within per-field length limits.
- Markdown and offline HTML retain detailed relationships. SVG and PNG group large maps by file or folder. PDF includes a diagram and paginated inventory and evidence. Pages that need Unicode glyphs use rendered text images. HTML contains the cached map and local view implementation, so the downloaded file can open and navigate offline.
- jsPDF 4.2.1 and fflate 0.8.4 are bundled locally in both packages with licenses. Files can be generated without source or network reads. The desktop app asks for a native save location and validates data and filename at the trusted main-frame IPC boundary.

## Sequential reviews

1. **Projection and formats.** Replaced raw dynamic targets with a placeholder, escaped Markdown path parentheses, included selected class descendants, and kept flat projects grouped per file instead of collapsing every top-level file into one card. Added targeted regressions.
2. **Workflow and keyboard.** Added explicit snapshot identity and selection location, invalidated idle dialogs on capture changes, split filename length budgets to retain date and SHA, moved focus during generation and after completion, and distinguished a browser download start from a confirmed desktop save.
3. **Integration and rendering.** Loaded vendor UMD bundles before Monaco’s AMD loader, permitted local blob images in Electron’s image policy, and corrected upward and same-row diagram arrow direction. Verified actual PDF, PNG, and ZIP output in Windows Electron.

## Acceptance results

- **Windows Electron:** Local mixed-language capture, source snapshot save and reopen, selection Markdown, all five export formats in one ZIP, and local export after a simulated provider quota failure passed. The end-to-end test also found an AI dialog close/reopen race, which was fixed before rerunning acceptance.
- **PDF and offline HTML:** Rendered and visually checked the two-page A4 report. The exact Windows HTML export opened offline in Edge and supported graph navigation and symbol details.
- **Chromium:** An isolated Edge profile loaded the actual extension and tested a seeded private-style snapshot. It verified the cross-package relationship, exact commit-pinned links, ZIP download, cached second tab, and offline HTML graph. The contents used synthetic source.
- **Browser package fixtures:** Fresh Chromium and Firefox background bundles passed authorized branch and folder fixtures, cached pop-out without refetching, and saved Apps Script retry and reauthorization with synthetic responses. A live Firefox profile was unavailable.
- **NorthStar:** Authorized GitHub API checks used the actual main branch and docs folder. The samples inventoried 31 and 19 files with correct commit-pinned links. The bounded NorthStar sample contained no representative cross-package call edges, so the cross-package acceptance case used the browser fixture.
- **SpendTally:** The saved local fixture traced main to SpreadsheetApp in two edges. The authorized Google account did not list the named live Apps Script fixtures. Live editor save/retry remains unverified.
- **Regression suite:** 20 analyzer, AI, and export tests passed. Both browser packages and the Firefox source package built successfully. Live AI provider calls with user credentials remain pending from Phase 4.

## Final Phase 5 review

Shareable diagrams display the snapshot ref or project, capture date, scope, and commit when available. Export summaries also identify PR head and base or the Apps Script project ID when available. External HTTP references are reduced to origins and private paths and queries remain outside the shared artifact. See the [Phase 6 delivery record](phase-06-delivery.md) for the later live browser checks.
