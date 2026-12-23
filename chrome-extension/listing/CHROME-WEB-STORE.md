# ClaspUI 1.6.6 — Chrome Web Store fields

## Package

Upload `claspui-1.6.6-chrome.zip` from `releases/extensions/1.6.6/` to the existing draft. The archive contains manifest 1.6.6 and requires Chrome 116 or later. Use the pinned Chromium ZIP for local QA and the separate Firefox ZIP for Firefox.

**Before submitting:** Confirm that the Google OAuth Chrome Extension client in this ZIP is bound to the existing Web Store item ID shown in the dashboard. The documented unpacked test ID differs from the draft's item ID. If the Chrome client is bound only to the unpacked ID, configure a production client for the existing store item and rebuild the store ZIP. Verify Google sign-in with a store-signed install. Confirm the external Google OAuth audience and Apps Script scope verification status. For browsers that use the web authorization fallback, register the corresponding callback as described in the repository's browser release guide.

## Store listing

| Field | Value |
| --- | --- |
| Title from package | ClaspUI Web Extension |
| Summary from package | Back up and format Apps Script, sync with GitHub, and build local code maps for Apps Script and GitHub repositories. |
| Category | Developer Tools |
| Language | English |
| Homepage URL | https://jelliapps.com/claspui/ |
| Support URL | https://github.com/Conversion-Science/ClaspUI/issues |
| Official URL | Select jelliapps.com if the publisher account can select the verified site. |
| Mature content | Off |
| Global promo video | Leave blank. |
| Item support | Enable if you want the Chrome Web Store support surface visible. The GitHub Issues URL is the project support destination. |

### Description

```text
ClaspUI adds backup, formatting, GitHub sync, and code mapping to your Google Apps Script workflow.

• Back up saved Apps Script files as a ZIP or one Markdown document, or upload files to a project.
• Format the active editor file locally, or format the saved project files.
• Push project files to a GitHub branch or pull files from a branch into Apps Script.
• Open Code Mapper from an Apps Script project or GitHub repository. Browse the source outline, trace relationships in an interactive map, and export it as Markdown, SVG, PNG, PDF, or offline interactive HTML.

Code Mapper analyzes source in your browser. Optional AI explanations and reviews use your own provider key. You can inspect the request before choosing to send it to OpenAI, Claude, Gemini, or OpenRouter.

Connect Google and enable the Apps Script API for project operations. GitHub access depends on the repository and whether you are reading or writing. Back up your work before uploading or pulling files because these actions replace saved project files.

ClaspUI is maintained by Conversion Science and is independent of Google.
```

### Graphics

Use the numbered 1280×800 screenshots in order, plus `store-icon-128.png`, `small-promo-440x280.png`, and `marquee-1400x560.png`. The screenshots show the extension rendering a fictional project. No account or private project is shown.

## Privacy practices

### Single purpose

```text
ClaspUI helps developers manage and understand the source code of Google Apps Script projects and GitHub repositories. It backs up, uploads, and formats Apps Script files, transfers project files between Apps Script and a selected GitHub branch, and builds local source maps for those projects and repositories. Optional AI explanations and reviews use excerpts the user approves.
```

### storage

```text
ClaspUI uses extension storage on the device for settings, the optional GitHub personal access token, and an encrypted vault for provider keys the user chooses to save. Session storage holds temporary authorization data, recent Code Mapper snapshots, and the unlocked vault state for the current browser session.
```

### identity

```text
ClaspUI uses Chrome Identity to authorize Google access when the user connects their account. It requests the Apps Script projects scope to read or update the project for a user-initiated backup, upload, formatting, sync, or mapping action.
```

### scripting

```text
ClaspUI runs code in the active Google Apps Script editor to read and replace the active Monaco editor file when the user invokes Format current file. Bundled Prettier formats the file locally.
```

### contextMenus

```text
ClaspUI adds a right-click formatting command in the Google Apps Script editor so the user can format the active file directly.
```

### downloads

```text
After the user downloads an Apps Script backup, ClaspUI looks up that specific browser download to show its status and support Open file and Show in folder. It does not inspect unrelated downloads.
```

### downloads.open

```text
ClaspUI opens the specific Apps Script backup when the user clicks Open file on the completed download.
```

### Host permission justification

```text
script.google.com allows ClaspUI to add the project toolbar and operate the active editor. script.googleapis.com allows user-requested access to saved Apps Script source and project details. The github.com page match adds the Map action to repositories, and its optional host access supports GitHub App device sign-in. api.github.com supports GitHub account, repository, branch, and file operations. raw.githubusercontent.com can retrieve public source for the selected commit. Optional access to api.openai.com, api.anthropic.com, generativelanguage.googleapis.com, and openrouter.ai supports the provider the user connects for model discovery and approved Code Mapper AI requests.
```

### Remote code

Select **No** if prompted for the audited build. The executable JavaScript and WebAssembly for formatting and mapping are bundled. Service responses and captured source are processed as data.

### Data usage

Select **Personally identifiable information** (GitHub login/account identifier), **Authentication information** (OAuth grants, optional GitHub token and provider keys), and **Website content** (project and repository source, manifests, and related project metadata).

Leave **Health information**, **Financial and payment information**, **Personal communications**, **Location**, **Web history**, and **User activity** unchecked based on the audited build. The extension uses the active Apps Script or GitHub page to identify a project or repository and acts on the user's feature requests. It does not maintain a browsing history or collect behavioral analytics.

The publisher should verify and check all three Limited Use certifications in the dashboard. Privacy policy URL:

```text
https://jelliapps.com/claspui/privacy.html
```

## Private reviewer instructions

```text
Open a saved, disposable Apps Script project in Chrome. Use a reviewer Google account with the Apps Script API enabled and authorized for the extension’s OAuth audience. In the editor, select ClaspUI → Download and confirm that a ZIP or Markdown backup completes. On the completed backup, try Open file or Show in folder. Use Shift+Alt+F to format the active editor file locally. Use Map to open Code Mapper, switch between Outline and Mind Map, and try Export map.

For a GitHub test, open a public repository and use Map to capture the selected ref or folder. To test Push and Pull, connect GitHub from ClaspUI Home and use a disposable repository and branch with the required access. Upload and Pull replace saved Apps Script files, so perform write tests only in the disposable project.

Core mapping and export do not require an AI account. To test optional AI with a reviewer-supplied key, open AI settings and connect a provider. In Code Mapper select a file or symbol, choose Explain selection or Find issues, then review the request via View before sending. Do not use production source or credentials in the reviewer form.
```

Supply any necessary test access through the private reviewer fields. The draft screenshots did not show the Distribution or Test instructions pages, so confirm their current settings in the dashboard.

[Chrome listing fields](https://developer.chrome.com/docs/webstore/cws-dashboard-listing) · [Privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) · [User data guidance](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
