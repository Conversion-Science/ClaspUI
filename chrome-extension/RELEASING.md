# ClaspUI browser release

## Build and review

1. Run `python chrome-extension/package-stores.py` with Python 3.9 or later. The Chrome and Firefox ZIPs have `manifest.json` at their root. The Firefox source ZIP includes the original application JavaScript, the bundled formatter, parser and export dependencies with licenses, and reproducible build instructions.
2. Load Chrome unpacked from `LATEST_claspUI-extension` to use its pinned development ID. Load the extracted Firefox ZIP temporarily using Firefox's debugging page. Run `npx web-ext lint --source-dir <extracted-firefox-directory>`.
3. Use a test Google account with the Apps Script API enabled. Verify sign-in cancel/retry, expiry/reconnect, project download, local formatting, and the write actions against a disposable project. Check GitHub push and pull against a disposable repository with a repository-scoped token. Confirm a pull containing UTF-8 source preserves it and an empty pull makes no writes. In desktop setup, exercise missing Node.js, missing clasp, install failure, signed-out launch, and an existing clasp login. Test a current Chrome install and Firefox 140 or later.
4. On GitHub, capture a public branch and an authorized private folder. Confirm the ref resolves to a commit, open the same snapshot in a new tab, and export Markdown and a ZIP containing offline HTML. In a disposable saved Apps Script project, verify Map, the saved-version prompt and retry, then reconnect if needed. Test both Outline layouts and all three Mind Map layouts.
5. In the extension-owned snapshot tab, connect an optional AI provider with a disposable key. Approve only a synthetic source excerpt and check denial, session-key removal, and export after a provider error. Confirm that a private project sends only the excerpt shown in the preview.
6. Capture current extension screenshots with a disposable project. Publish the draft privacy policy on the publisher's public site and provide test instructions or access through each store's private reviewer form.

## Google Cloud

- Use the existing ClaspUI Google Cloud project. Enable **Google Apps Script API**, configure the public application and support contact in **Google Auth Platform**, and request verification for `https://www.googleapis.com/auth/script.projects` as needed. Google requires a public homepage and privacy policy on a domain you can verify for OAuth branding. Ask the publisher for the public domain and support contact. The private GitHub repository cannot be used as the public policy URL. End users also enable the Apps Script API in their Apps Script account settings.
- **Chrome** uses **ClaspUI - Google Apps Script**, the Chrome Extension client already in the development manifest. The unpacked ID is `lmdbofepfglfedaplgogjaabpakmbglo`. The Chrome store package omits the development public key. Confirm the Developer Dashboard item ID, then bind the production OAuth client to that exact ID and update `manifest.json` if the ID or client differs. Test OAuth in a store-signed build before publishing.
- **Firefox** uses **ClaspUI Auth**, the existing Web application client. The Firefox extension ID is `claspui@conversion-science`. Add `http://127.0.0.1/mozoauth2/85d49c0f285c321e5bc4e724c06c56b4fde63164` under the Web client's **Authorized redirect URIs**. The Firefox extension uses the browser's loopback redirect and an ephemeral access token. Register and test this redirect before submission. Keep client secrets outside extension code, archives, and GitHub. Rotate any secret or GitHub token that was previously shared or committed.

Google Cloud is required for extension OAuth and the Apps Script API. The desktop app uses clasp's default credentials. The extension has no hosted backend.

## Listing copy

ClaspUI adds backup, formatting, and GitHub sync tools to the Google Apps Script editor. Code Mapper builds local outlines and relationship maps for saved Apps Script projects and GitHub repositories. Download project files as a ZIP or a combined Markdown document, upload files to a project, format the active editor file locally, and push to or pull from a GitHub branch. Google sign-in is required for project operations. GitHub sync uses your own GitHub personal access token.

Reviewer walkthrough: Open a disposable Apps Script project, select Download, and connect a Google test account with Apps Script API access. Confirm that a Markdown backup downloads. Use Format to verify the local formatter. Use a separate disposable project and repository for upload and GitHub sync, because upload and pull replace saved project files.

## Chrome Web Store

- Register the publisher account and enable two-step verification. Upload the Chrome ZIP and set the listing, distribution, and review options.
- Supply the 128×128 PNG from the extension's `icons/` folder, the 1280×800 setup screenshot at `listing/chrome-setup.png` and current editor screenshots, and the 440×280 image at `listing/chrome-promo.png`. Review the dashboard for the exact fields required at upload.
- Suggested single purpose — Manage and understand source from Apps Script projects and GitHub repositories.
- Explain permissions individually. `identity` connects Google. `storage` saves the optional GitHub credential locally. `scripting` reads and applies formatting to the active Monaco editor. `contextMenus` adds a formatting action. Apps Script and GitHub page matches let the extension add the Map entry point. The Apps Script and GitHub API host permissions cover user-directed project and repository operations. OpenAI, Claude, Gemini, and OpenRouter have optional host permissions for requests the user authorizes.
- Describe the actual data paths in the privacy form. The extension handles account authentication information and website content. Connecting optional GitHub sync also reads a GitHub account identifier and repository data. Optional AI requests include the selected provider key and the exact source excerpt the user approves. Enter the public privacy-policy URL and certify Limited Use only after verifying the disclosures.

## Firefox Add-ons

- Upload the Firefox ZIP as a listed desktop extension. Provide the Firefox source ZIP and instructions during review. Add listing text, screenshots, support, and the privacy-policy URL.
- The manifest declares the Firefox data categories for sign-in, GitHub account information, and project source. Confirm the declarations and provide a test account if Mozilla needs one to verify sign-in and project features.
- Use the stable add-on ID for all future Firefox versions. Use Mozilla's signed distribution for release.

## Release status

The first test packages are for Windows desktop and desktop Chromium and Firefox. Verify store-signed OAuth, public policy details, and the live editor flows before submitting to either store. See the [delivery record](../docs/code-mapper/phase-06-delivery.md) for Code Mapper acceptance checks.

## Official references

- [Chrome Web Store publishing](https://developer.chrome.com/docs/webstore/publish)
- [Chrome Web Store listing assets](https://developer.chrome.com/docs/webstore/cws-dashboard-listing)
- [Chrome Web Store privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy)
- [Firefox Add-on Policies](https://extensionworkshop.com/documentation/publish/add-on-policies/)
- [Firefox identity and OAuth redirects](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/identity)
- [Google Apps Script API setup](https://developers.google.com/apps-script/api/how-tos/enable)
- [Google OAuth client verification](https://developers.google.com/apps-script/guides/client-verification)
