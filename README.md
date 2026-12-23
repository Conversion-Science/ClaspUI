# ClaspUI

<img src="images/claspui-logo.jpg" alt="ClaspUI" width="136">

ClaspUI helps you back up, format, sync, and map Apps Script and GitHub projects. Code Mapper also analyzes local source folders in the desktop app. Use the browser extension from the Apps Script editor or the desktop app with Google's clasp CLI. ClaspUI is maintained by Conversion Science and is independent of Google.


| | Browser extension | Desktop app |
| --- | --- | --- |
| Works in | Chrome and Firefox desktop | Electron |
| Google access | Connect Google from the extension | Sign in with clasp |
| Project files | Download as Markdown or ZIP, upload, format, or sync with GitHub | Back up, edit locally, push to Apps Script, or sync with GitHub |
| Setup | Browser extension and Apps Script API access | Node.js 22.12+, npm, and clasp for Google project operations |

## Downloads

| Build | Release | Direct downloads |
| --- | --- | --- |
| Browser extension 1.6.6 | [Browser release](https://github.com/Conversion-Science/ClaspUI/releases/tag/extension-v1.6.6) | [Chromium test ZIP](https://github.com/Conversion-Science/ClaspUI/releases/download/extension-v1.6.6/claspui-1.6.6-chromium-test.zip) · [Firefox ZIP](https://github.com/Conversion-Science/ClaspUI/releases/download/extension-v1.6.6/claspui-1.6.6-firefox.zip) |
| Windows desktop 1.1.14 | [Windows release](https://github.com/Conversion-Science/ClaspUI/releases/tag/desktop-v1.1.14) | [Installer](https://github.com/Conversion-Science/ClaspUI/releases/download/desktop-v1.1.14/ClaspUI-1.1.14-x64.exe) · [Portable EXE](https://github.com/Conversion-Science/ClaspUI/releases/download/desktop-v1.1.14/ClaspUI-1.1.14-Portable.exe) · [Unpacked ZIP](https://github.com/Conversion-Science/ClaspUI/releases/download/desktop-v1.1.14/ClaspUI-1.1.14-Windows-x64-unpacked.zip) |

[ClaspUI homepage](https://jelliapps.com/claspui/) · [Privacy policy](https://jelliapps.com/claspui/privacy.html) · [Support](https://github.com/Conversion-Science/ClaspUI/issues)

![Code Mapper showing the files and relationships in an example Apps Script project](chrome-extension/listing/03-code-mapper-mind-map.png)

## Browser extension

Chrome Web Store and Firefox Add-ons listings are pending.

- **Chromium test ZIP** — Extract the pinned *-chromium-test.zip for local Thorium, Edge or Chrome testing. The store-upload ZIP has a different purpose. See the [browser release guide](chrome-extension/RELEASING.md) if sign-in fails.
- **Chrome source** — Open `chrome://extensions`, enable Developer mode, select **Load unpacked**, and choose `chrome-extension/LATEST_claspUI-extension`.
- **Firefox** — Run `python chrome-extension/package-stores.py`. Extract the Firefox ZIP, open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on**, and open the extracted `manifest.json`. Live Google sign-in requires the publisher's configured Firefox OAuth redirect.
- Open an Apps Script project. The ClaspUI toolbar provides Download, Upload, Format, GitHub Push, and GitHub Pull. Click ClaspUI in the browser toolbar to open Home, manage Google and GitHub connections, open Code Mapper, or manage saved AI providers. Enable the [Apps Script API in your Google account settings](https://script.google.com/home/usersettings) if prompted.

Use **Shift+Alt+F** to format the active editor file locally, or **Format** to format saved project files. Upload and GitHub Pull replace the saved project files. Back up the project and save any editor changes before running either operation.

## Desktop app

From the repository root, use Node.js 22.12+ to install dependencies and start Electron.

```sh
npm ci
npm start
```

The desktop app checks for clasp on startup. Choose **Install Clasp Automatically** if clasp is missing, then choose **Login to Google**. Keep the app open until the browser authentication finishes. If installing from a terminal, run `npm install -g @google/clasp@3` and use **Check Again** in the app.

Choose **Open Code Mapper** on the setup screen to enter the desktop workspace without Google. For GitHub account sign-in, install the GitHub CLI (gh) and open **GitHub Sync → Sign in with GitHub**, or reuse your existing CLI login. ClaspUI remembers the selected CLI or token connection method. Code Mapper uses that preference when its connection setting is automatic.

Choose a backup directory, then download from **Projects** or enter a Script ID or Apps Script URL in **Manual Add**. In **Code Editor → Open Project**, choose an Apps Script project from your account, enter its Script ID or editor URL, or select a local file or folder. Apps Script opens use an existing backup by Script ID when available. Repeat downloads create a new folder. Use **Push Code** with a local project folder containing `.clasp.json`. Run `npm run dist:win`, `npm run dist:mac`, or `npm run dist:linux` on a suitable build machine to create installers in `dist/`.

## GitHub sync

Use your GitHub CLI account on desktop, or connect a personal access token scoped to the repositories you use. A token needs Contents read access for pulling and Contents write access for pushing. Choose a repository and branch after connecting. Repository visibility determines who can see code you push.

## Code Mapper

1. In the desktop app, open **Code Mapper** and choose **Local folder**, **Apps Script**, or **GitHub**. In the extension, open a GitHub repository or saved Apps Script editor and choose **Map**.
2. Capture the source scope. GitHub captures are pinned to a commit. The extension can map the current folder or entire ref. Apps Script capture uses the latest saved project files.
3. Use **Source Tree** or **File Index** under **Outline**. Under **Mind Map**, choose **Grouped by File**, **Focused Symbol**, or **Entry-point Flow**. Select a node to see line references, relationships, and unresolved calls. Inferred connections are labeled. The analysis is static, so it can miss dynamic calls and unsupported syntax.
4. Choose **Export map** for Markdown, SVG, PNG, PDF, or offline interactive HTML. Select multiple formats for a ZIP. Browser users can open the snapshot in a new tab to export. Map exports contain analysis metadata, while **Save snapshot with source** explicitly includes captured code.
5. Optionally connect OpenAI, Claude, Gemini, or OpenRouter. In desktop **Settings → Manage AI providers**, you can save a separate key and model for each provider using system credential protection. In the extension's Home, **Manage AI providers** lets you set up an encrypted vault. Unlock the browser vault once per session and select a saved provider to use it. In Code Mapper, review and confirm the exact text before sending an AI request. Local analysis and exports work without a key. Gemini requires a billing-enabled project.

Private GitHub capture requires an authorized connection. The desktop app can use the active GitHub CLI account or a configured token. The browser can use GitHub App sign-in or a configured token. GitHub App access respects the current browser session and GitHub's token expiry.

## Privacy and support

- [Privacy policy](PRIVACY.md)
- [Browser release and reviewer checklist](chrome-extension/RELEASING.md)
- [Report an issue](https://github.com/Conversion-Science/ClaspUI/issues)

ClaspUI uses [clasp](https://github.com/google/clasp), [Electron](https://www.electronjs.org/), [Monaco Editor](https://microsoft.github.io/monaco-editor/), and [Prettier](https://prettier.io/).
