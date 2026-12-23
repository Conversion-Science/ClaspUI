# ClaspUI

<img src="images/claspui-logo.jpg" alt="ClaspUI" width="136">

ClaspUI helps you back up, format, sync, and map Apps Script and GitHub projects. Code Mapper also analyzes local source folders in the desktop app. Use the browser extension from the Apps Script editor or the desktop app with Google's clasp CLI. ClaspUI is maintained by Conversion Science and is independent of Google.

| | Browser extension | Desktop app |
| --- | --- | --- |
| Works in | Chrome and Firefox desktop | Electron |
| Google access | Connect Google from the extension | Sign in with clasp |
| Project files | Download as Markdown or ZIP, upload, format, or sync with GitHub | Back up, edit locally, push to Apps Script, or sync with GitHub |
| Setup | Browser extension and Apps Script API access | Node.js 22.12+, npm, and clasp for Google project operations |

## Browser extension

Chrome Web Store and Firefox Add-ons listings are pending.

- **Chrome** — Open `chrome://extensions`, enable Developer mode, select **Load unpacked**, and choose `chrome-extension/LATEST_claspUI-extension`.
- **Firefox** — Run `python chrome-extension/package-stores.py`. Extract the Firefox ZIP, open `about:debugging#/runtime/this-firefox`, select **Load Temporary Add-on**, and open the extracted `manifest.json`. Live Google sign-in requires the publisher's configured Firefox OAuth redirect.
- Open an Apps Script project. The ClaspUI toolbar provides Download, Upload, Format, GitHub Push, and GitHub Pull. Click ClaspUI in the browser toolbar for Google connection help. Enable the [Apps Script API in your Google account settings](https://script.google.com/home/usersettings) if prompted.

Use **Shift+Alt+F** to format the active editor file locally, or **Format** to format saved project files. Upload and GitHub Pull replace the saved project files. Back up the project and save any editor changes before running either operation.

## Desktop app

From the repository root, use Node.js 22.12+ to install dependencies and start Electron.

```sh
npm ci
npm start
```

The desktop app checks for clasp on startup. Choose **Install Clasp Automatically** if clasp is missing, then choose **Login to Google**. Keep the app open until the browser authentication finishes. If installing from a terminal, run `npm install -g @google/clasp@3` and use **Check Again** in the app.

Choose **Open Code Mapper** on the setup screen to map a local folder or GitHub repo without setting up Google. To use **GitHub CLI session**, install the GitHub CLI (gh) and choose **Sign in with GitHub CLI** or reuse an existing login.

Choose a backup directory, then download from **Projects** or enter a Script ID or Apps Script URL in **Manual Add**. Use **Push Code** with a local project folder containing `.clasp.json`. Run `npm run dist:win`, `npm run dist:mac`, or `npm run dist:linux` on a suitable build machine to create installers in `dist/`.

## GitHub sync

Create a personal access token with access only to the repositories you use. Give it Contents read access for pulling and Contents write access for pushing. Connect it in ClaspUI, then choose a repository and branch. Repository visibility determines who can see code you push.

## Code Mapper

1. In the desktop app, open **Code Mapper** and choose **Local folder**, **Apps Script**, or **GitHub**. In the extension, open a GitHub repository or saved Apps Script editor and choose **Map**.
2. Capture the source scope. GitHub captures are pinned to a commit. The extension can map the current folder or entire ref. Apps Script capture uses the latest saved project files.
3. Use **Source Tree** or **File Index** under **Outline**. Under **Mind Map**, choose **Grouped by File**, **Focused Symbol**, or **Entry-point Flow**. Select a node to see line references, relationships, and unresolved calls. Inferred connections are labeled. The analysis is static, so it can miss dynamic calls and unsupported syntax.
4. Choose **Export map** for Markdown, SVG, PNG, PDF, or offline interactive HTML. Select multiple formats for a ZIP. Browser users can open the snapshot in a new tab to export. Map exports contain analysis metadata, while **Save snapshot with source** explicitly includes captured code.
5. Optionally use **AI settings** to connect an OpenAI, Claude, Gemini, or OpenRouter key for the current session. Choose **Explain excerpt with AI** or **Review excerpt for issues** on a symbol. Review the exact preview and confirm to send a bounded excerpt. Local analysis and exports work without a key. Gemini requires a billing-enabled project.

Private GitHub capture requires an authorized connection. The desktop app can use the active GitHub CLI account or a configured token. The browser uses a configured GitHub token for private repositories. See the [Code Mapper delivery notes](docs/code-mapper/phase-06-delivery.md) for verified environments and pending live checks.

## Privacy and support

- [Privacy policy](PRIVACY.md)
- [Browser release and reviewer checklist](chrome-extension/RELEASING.md)
- [Report an issue](https://github.com/Conversion-Science/ClaspUI/issues)

ClaspUI uses [clasp](https://github.com/google/clasp), [Electron](https://www.electronjs.org/), [Monaco Editor](https://microsoft.github.io/monaco-editor/), and [Prettier](https://prettier.io/).
