# Code Mapper phased plan

The user approved this plan with desktop sign-in as the first access priority, browser sign-in or reauthorization where required, and sequential reviews after each phase. The final refined mockup is the current approval gate. The PR will target the default branch of Conversion-Science/ClaspUI.

## Review process

Complete the initial work for the phase. Run three sub-agent reviews one at a time, covering correctness, gaps, and redundant implementation. Record findings and which changes were accepted or deferred. If necessary changes expand the agreed scope, propose them for user approval. The design round uses the same review process. Product implementation starts after approval of the refined mockup.

## 1. Wireframes and design gate

The initial gallery explored three Outline and three Mind Map layouts. The agreed design retains Source Tree and File Index, plus Grouped by File, Focused Symbol, and Entry-point Flow. Keep ClaspUI desktop styling and derive browser styles from GitHub light/dark and Apps Script. On constrained widths, open symbol details in a popup. On wide panes, show the details rail. Test responsive behavior at the end of the design round.

## 2. Source access and snapshots

Prioritize real desktop Google and GitHub sign-in or reuse an authorized session. Evaluate GitHub CLI as an optional desktop sign-in path. On browser surfaces, identify the project or repository from its page and prompt for supported authorization only when required. Verify private repository access, account/scope mismatch, retry, failure, and reauthorization.

GitHub Map appears by branch controls. Default to the entire current branch at root or the current folder on a folder page. Make the alternative visible before fetching. Resolve branch names containing slashes. Pin source and jumps to the exact commit. Tags, commits, and PRs can open distinct snapshots; show PR head and base.

Apps Script Map appears by Push and Pull. Map every saved file. On dirty state, offer Map saved version or Save in Apps Script, then retry. Label unknown status as saved files. Preserve prior snapshots after failures. Desktop also maps user-selected local folders. Reuse snapshots across tabs and explicit local saves, with an explicit refresh for new source.

## 3. Source analysis and local views

Index the full selected scope locally. Build the folder/file/symbol Outline and the call graph without an API key. Include classes, methods, functions, and relevant variables. Map imports, routes, packages, CDNs, and outbound APIs. Note material Apps Script services or triggers. Label uncertain and partially analyzed content. Link symbol details and calls to source, and distinguish project/package scope from external dependencies.

Use folders/packages as the initial level when large graphs need progressive expansion. Test with A-Team, Ga_FB, SpendTally, and authorized NorthStar. The named coverage matrix is Apps Script, JavaScript, TypeScript, HTML, CSS, Python, Go, Java, C, C++, Rust, C#, Ruby, PHP, Kotlin, Swift, Shell, SQL, Lua, and Dart. Define each language's expected structure, symbols, and call coverage. Exercise React, Node, and monorepos separately.

## 4. Optional AI and issue review

Support bring-your-own-key OpenRouter, OpenAI, Claude, and Gemini in the first test, including direct connections for OpenAI, Claude, and Gemini. Keep the local map usable without a provider. Verify terms and data handling for launch providers. Show provider, model, project, and outbound scope before sharing. Private source sharing is snippets-only in the first test. Filter secret-bearing content and keep credentials out of page contexts, logs, and exports. Keep AI findings linked to evidence, and make the token-using correctness and maintainability review separately opt-in.

## 5. Exports, review, and acceptance

Export Markdown, SVG, PDF, PNG, and offline interactive HTML using cached analysis. Offer full mapped scope and current selection. Download one format directly and multiple formats as ZIP by default. GitHub filenames include repo, branch, short commit SHA, and date. Apps Script filenames include date, script ID, and project name.

- Windows: scan a local mixed-language project without AI, reopen saved state, test provider failure, and export single and combined formats.
- Chromium and Firefox: map a NorthStar branch and folder using authorized access, verify representative cross-package calls and exact source links, and reuse the map in a second tab without refetching.
- Apps Script: trace a SpendTally flow from the entry point to a data read or write, verify the inspector and source, and test save/retry on a permitted live or staging project.
- Run the three sequential phase reviews before completing the test release.

## 6. Documentation, delivery, and follow-up

Update the end-user README with source selection, sign-in, views, AI consent, coverage, exports, and first-test limitations. Push the reviewed feature branch and open a PR against the default branch. Validate macOS and Linux after Windows, Chromium, and Firefox pass.

