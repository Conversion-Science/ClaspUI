# Phase 2 · Source access and snapshots

## Scope

Final mockup approved. This phase delivers authenticated source access, scoped capture, saved snapshots, and source inventory. The Outline and graph analysis belong to Phase 3.

## Decisions and implementation

- Desktop starts with existing ClaspUI Google and GitHub access. The Apps Script source calls the existing clasp login and checks the authorized account. A capture clones saved files into a scoped temporary directory, which is removed after reading. The UI links back to Google setup if clasp is unavailable.
- Desktop GitHub supports the existing ClaspUI token and the active github.com GitHub CLI account. Explicit CLI connection checks the CLI account independent of any saved token. If login is needed, the installed GitHub CLI opens its official browser/device flow. Mapper IPC returns status and inventory, never the CLI token.
- Code Mapper is accessible before Google setup for GitHub and local-folder capture. Local work uses a native chooser or a folder previously explicitly selected in the IDE. Snapshots do not follow symlinks. Common credential filenames are inventoried but excluded from source capture.
- The extension gives Apps Script a Map button alongside Push and Pull. It uses the existing browser-specific Google authorization path and captures only the saved API project. When editor draft status is unavailable, the source picker states that it uses saved files. Save must occur in Apps Script itself.
- On GitHub, the extension places Map near branch controls with a repository-page fallback. Public access uses the GitHub API without a token when no connection exists. Private access requires an authorized ClaspUI GitHub token. An open browser login does not by itself authorize the extension's API calls. Root defaults to the selected/default ref and folders default to the current folder. Tag, commit, and PR views preserve a pinned commit. PR scope describes head/base before capture.
- A failed capture preserves the prior successful snapshot. Source is bounded by file size, total size, and GitHub blob request limits. The inventory labels excluded entries, binary content, and size/request limits. GitHub truncated inventories fail with instructions to use a narrower folder.
- Extension snapshots are retained within the browser session and reused in an extension-owned tab. Explicit JSON save includes captured source and allows reopening offline. Desktop can also save and reopen JSON snapshots. Product code does not call an AI provider in Phase 2.

## Verification record

- Existing Windows clasp authorization and the active GitHub CLI keyring account verified without exposing credentials.
- Authenticated private NorthStar branch and folder ref resolution verified. Fixture tests covered slash-containing refs, PR fork head, pinned links, and truncated inventories.
- Desktop local capture, exclusion, JSON save, and reopen exercised through Electron IPC handlers with dialogs stubbed.
- Chromium and Firefox service-worker/background message paths exercised against mock provider responses. The fixture checked anonymous GitHub access, saved Google project files, page isolation, and pop-out reuse.
- Chromium and Firefox package generation passed. Anonymous simulations and package checks do not exercise live extension OAuth or a private repository from a browser profile.

## Sequential reviews

1. Desktop review covered credential selection, onboarding recovery, local folder authorization, file errors, large inventories, and credential exclusions. Accepted explicit credential selection, Google setup access, native-picker roots, per-entry unavailable labels, pagination, and credential-file exclusions.
2. Browser review caught the GitHub setup fragment mismatch, snapshot eviction, and host-page inventory exposure. Fixed the setup sender match, gated host actions on trusted clicks, and kept inventory and source in the extension-owned viewer. Open viewers retain their loaded snapshot for saving. The browser session retains up to two recent snapshots subject to storage quota; an evicted one can be reopened from an explicitly saved file. The host scroll lock remains as approved in the mockup.
3. Shared capture review caught worker restart invalidation, rate limits, and ref type loss on reimport. Stored pinned scope in session storage, added explicit tag and PR input and preserved ref metadata on reopen. Public GitHub captures allow 40 blob requests per snapshot. Rate-limited blob reads leave an explicitly partial inventory instead of discarding observed entries. An ambiguous tree route defaults to the branch; the releases tag URL or an explicit refs/tags ref selects the tag.


## Final verification and remaining acceptance

- Headless Edge exercised the real desktop renderer with a stubbed Electron bridge, including access before Google setup, selection of the GitHub CLI credential, capture result rendering, and navigation.
- An authorized live NorthStar docs folder snapshot inventoried 19 paths and sampled four source files. Source links were pinned to the resolved commit. No private source was printed or written to a test artifact.
- Final mocked Chromium and Firefox tests exercised restoring prepared scope after a background restart, opening a private-source viewer only from extension context, correctly handling eviction, and accepting GitHub settings opened with the fragment.
- Built fresh Chromium and Firefox ZIPs in a temporary output directory and checked JavaScript syntax, shared module parity, and package inclusion.
- The active Google account validated through clasp but did not list the named Ga_FB or SpendTally fixtures. Live Apps Script capture for those fixtures and interactive OAuth in installed Chromium and Firefox profiles remain pending. Phase 3 has not started.

## Final independent Phase 2 review

A fourth, independent reviewer examined the completed desktop and browser flow after the original three reviews. Accepted and fixed canonical folder scopes, GitHub links rebuilt from repository and pinned-commit metadata on reopen, and explicit Apps Script reconnection after project-access failure. Desktop source-capture/serialization and Chromium/Firefox background simulations passed again. The live browser OAuth and named Apps Script fixture limitations above still apply.
