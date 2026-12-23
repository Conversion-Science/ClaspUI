# ClaspUI privacy policy

ClaspUI is maintained by Conversion Science. This policy covers the ClaspUI browser extension and desktop app distributed from the ClaspUI project.

## What ClaspUI handles

- **Google account access and Apps Script projects.** When you connect Google and ask ClaspUI to work on a project, it uses an authorization token and processes the project's ID, title, code, and manifest. It sends your project requests to Google Apps Script. The desktop app uses Google's clasp CLI and may show the Google account email reported by clasp. ClaspUI does not ask for your Google password.
- **GitHub.** If you connect GitHub, ClaspUI sends your personal access token to GitHub to authenticate and retrieve account, repository, and branch information. Push sends selected Apps Script or local project files and commit information to your selected GitHub repository and branch. Pull retrieves files from GitHub and applies them to the destination you choose. Readers of the destination repository can access committed code according to its visibility and permissions.
- **Local files, preferences, and credentials.** Browser downloads go to your browser's download destination. The extension stores a GitHub token in local extension storage if you connect GitHub. Chrome manages Google credentials through its Identity API. Firefox keeps the short-lived Google access token in browser-session extension storage. The desktop app saves preferences and a GitHub token locally. The clasp CLI manages its own local Google credentials. Desktop backups remain in your chosen folder. The desktop UI loads fonts from Google Fonts.

The extension formats code locally with bundled Prettier. Code Mapper analyzes captured snapshots on your device. A browser tab can restore a recent snapshot from extension session storage. Map exports include metadata such as project names, filenames, symbol names, and relationships. **Save snapshot with source** explicitly creates a file that contains captured code.

**Optional Code Mapper AI.** You may supply a key for OpenAI, Claude, Gemini, or OpenRouter. ClaspUI keeps that key for the current app or browser session. A connection check sends the key to its provider without project source. When you ask for an explanation or issue review, ClaspUI previews one bounded, filtered excerpt and sends it only after you confirm. Automatic filtering can miss sensitive content. Review the full preview and share only code you are authorized to disclose. OpenRouter may forward the approved excerpt to an eligible model provider. Provider terms and data policies apply.

ClaspUI has no analytics, advertising, automatic error-reporting service, or hosted project storage. Google and GitHub handle requests under their own privacy terms.

## Your controls

You can remove the browser extension to clear its local extension data and revoke ClaspUI's Google access in your Google Account. Revoke personal access tokens from GitHub settings. Use **Disconnect** in Code Mapper AI settings to clear the session provider connection. On desktop, sign out of clasp and disconnect GitHub in ClaspUI. Downloaded files, desktop backups, and commits you created remain in the locations you selected until you remove them.

ClaspUI's use of information received from Google APIs adheres to the Chrome Web Store User Data Policy, including the Limited Use requirements.

For privacy questions, use the support contact on the listing or download page where you obtained ClaspUI. Keep tokens and private source code out of support messages.
