# Phase 4 · Optional AI and issue review

## Decisions

- Code Mapper remains usable with no provider connection. Desktop exposes AI settings and source-backed inspector actions. In browser previews, use the extension-owned snapshot tab for credentials and AI actions. The embedded host-site frame offers a link to that tab.
- OpenAI, Claude, and Gemini have direct adapters. OpenRouter uses its own API and requires routes with data collection denied. The provider and model are explicit, and model IDs are editable. There is one active connection per app or browser session.
- Desktop keeps the provider key in main-process memory. The extension keeps it in trusted session storage and asks for access to only the chosen provider origin when connecting. Connection checks send a key and model identifier where required. They send no source. Credentials are excluded from responses, stored maps, and logs.
- The analyzer selects one numbered source excerpt around a user-selected file or symbol. A backend limit caps it at nine lines, with up to 440 source characters per line. The whole-file guard excludes captures with fewer than two nonblank lines and always leaves some file content outside the excerpt. The same policy applies to all capture types, including private repositories.
- Skip credential files and filter likely secrets locally. The preview shows the exact excerpt, provider, model, local source location, and output-token limit. Project identity and file path remain in the app. Each send requires separate confirmation and a single-use consent record scoped to the snapshot, client, action, and provider configuration.
- Issue review is separately opt-in from a symbol inspector. It looks at correctness, reliability, and maintainability in the excerpt. It has a higher output limit than an explanation. Results are plain text for verification against source.
- OpenAI requests use stateless responses. Gemini use requires the user to confirm their project has active Cloud Billing. Provider settings and terms still apply to approved excerpts. Filtering cannot identify every private value, so users see and approve the exact outbound text.
- Any allowance, input limits, preview state, and error behavior are implemented in the privileged process. The shared desktop and browser adapters and UI files are byte-identical.

## Provider references

- [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) and [API data controls](https://developers.openai.com/api/docs/guides/your-data).
- [Claude Messages API](https://platform.claude.com/docs/en/api/messages) and [API data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention).
- [Gemini GenerateContent API](https://aistudio.google.com/api-reference/generate-content) and [Gemini terms for paid and unpaid API usage](https://aistudio.google.com/docs/terms).
- [OpenRouter API authentication](https://www.openrouter.ai/docs/api_reference/authentication) and [provider routing and data policy](https://openrouter.ai/docs/guides/routing/provider-selection).

## Verification and review

Provider contract tests use synthetic responses and record the exact outbound request for all four adapters. Sequential review findings and acceptance tests follow.


### Sequential review outcomes

1. **Privacy and consent.** Reproduced a multiline credential filtering gap and a possible preview/send mismatch when a backing snapshot changed under the same ID. Added continuation filtering for sensitive quoted and structured values, expanded excluded files, and bound confirmation to a digest of the redacted excerpt. OpenRouter consent now identifies the upstream model recipient and distinguishes the data-collection routing rule from zero retention.
2. **Workflow and accessibility.** Bound inspector entry points to the displayed snapshot, closed stale AI dialogs after desktop capture, added browser recovery for evicted imported snapshots, and restored focus after resizing or failed requests. The prompt now states that it reviews the excerpt and that closing after confirmation does not undo the sent request.
3. **Provider integration.** Added browser permission and revocation recovery, made OpenRouter key-only validation explicit, and distinguish provider refusal, output exhaustion, and malformed responses. Packaged manifests include only optional grants for the four provider origins.

### Final verification

- All 14 Node tests passed, including four provider contract tests, source-size and filtering guards, changed-preview byte matching, consent replay, and Phase 3 analyzer regressions.
- A hidden Windows Electron run exercised real IPC, local capture and worker analysis, session connection, excerpt preview, affirmative consent, and rendering an AI response from a synthetic provider.
- Chromium and Firefox background simulations exercised source-free connection checks, provider permission rejection and revocation, embedded and host-page denial, cross-tab protection, approved excerpt review, replay rejection, and session-key removal on disconnect.
- Fresh Chromium, Firefox, and Firefox source bundles were built. Package CRC, optional origins, loader resources, and parity of shared files were checked.
- Provider traffic was simulated. A live smoke test with the owner's provider keys and installed browser extension profiles remains pending. Gemini billing status is user-confirmed; model lookup does not verify the account's billing configuration. Earlier live Apps Script fixture and browser OAuth limitations remain in the Phase 2 record.


## Final independent Phase 4 review

Before Phase 5 a final reviewer found two provenance and lifecycle gaps. Consent and answers now retain the immutable commit or capture timestamp and approved file and line range. A pending imported snapshot cannot overwrite the AI cache ID after the viewer changes files. The exact preview states that automatic filtering can miss sensitive material. All nine AI tests passed again.
