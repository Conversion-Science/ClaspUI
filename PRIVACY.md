# ClaspUI privacy policy

ClaspUI is maintained by Conversion Science. This policy covers the ClaspUI browser extension and desktop app distributed from the ClaspUI project.

## What ClaspUI handles

- **Google account access and Apps Script projects.** When you connect Google and ask ClaspUI to work on a project, it uses an authorization token and processes the project's ID, title, code, and manifest. It sends your project requests to Google Apps Script. The desktop app uses Google's clasp CLI and may show the Google account email reported by clasp. ClaspUI does not ask for your Google password.
- **GitHub.** If you connect GitHub, ClaspUI sends your personal access token to GitHub to authenticate and retrieve account, repository, and branch information, including your GitHub login or account identifier. Push sends selected Apps Script or local project files and commit information to your selected GitHub repository and branch. Pull retrieves files from GitHub and applies them to the destination you choose. Readers of the destination repository can access committed code according to its visibility and permissions.
- **Local files, preferences, and credentials.** Browser downloads go to your browser's download destination. When you select Open file or Show in folder, the extension looks up that download in your browser to open it. It does not read your other downloads. The extension stores a manually supplied GitHub token in local extension storage. If you authorize the ClaspUI GitHub App, its access token stays in browser-session extension storage. Chrome can manage Google credentials through its Identity API. The extension's web sign-in flow keeps its short-lived Google access token in browser-session extension storage. The desktop app saves preferences locally. It uses OS-backed protection to remember a GitHub token when available and otherwise keeps the token for the current app session. The clasp CLI manages its own local Google credentials. Desktop backups remain in your chosen folder. The desktop UI loads fonts from Google Fonts.

The extension formats code locally with bundled Prettier. Code Mapper analyzes captured snapshots on your device. A browser tab can restore a recent snapshot from extension session storage. Map exports include metadata such as project names, filenames, symbol names, and relationships. **Save snapshot with source** explicitly creates a file that contains captured code.

**Optional Code Mapper AI.** You may supply a key for OpenAI, Claude, Gemini, or OpenRouter. By default the key lasts for the current app or browser session. You can choose to save one key and model per provider. Desktop protects saved keys with the operating system credential store when available. The extension keeps an encrypted vault in local extension storage and unlocks it for the current browser session using your passphrase. The vault stays on this device. Model discovery and connection checks send the key to its provider without project source. For an explanation or issue review, ClaspUI can scan the captured project locally for related source. It previews the selected excerpt, optional related snippets, and your optional question. ClaspUI sends the previewed text only after you confirm. Automatic filtering can miss sensitive content. Review the full preview and share only code you are authorized to disclose. OpenRouter may forward the approved text to an eligible model provider. Provider terms and data policies apply.

ClaspUI has no analytics, advertising, automatic error-reporting service, or hosted project storage. Google and GitHub handle requests under their own privacy terms.

## Your controls

You can remove the browser extension to clear its local extension data and revoke ClaspUI's Google access in your Google Account. Revoke personal access tokens from GitHub settings. Use **Disconnect** in AI settings to clear the active connection and **Remove provider key** in the saved list to delete a saved key. The extension lets you lock its vault. On desktop, sign out of clasp and disconnect GitHub in ClaspUI. Downloaded files, desktop backups, and commits you created remain in the locations you selected until you remove them.

ClaspUI's use of information received from Google APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.

For privacy questions, contact Conversion Science through [ClaspUI support](https://github.com/Conversion-Science/ClaspUI/issues). Keep tokens and private source code out of support messages.
