# ClaspUI

A modern, professional Desktop GUI for the Google Apps Script CLI (`clasp`). Built with Electron for native terminal access and file system operations.

![ClaspUI Screenshot](assets/screenshot.png)

## Features

- **Invisible Terminal**: All CLI operations happen behind the scenes. You see buttons and progress bars, not terminal complexity.
- **Project Listing**: View all your Apps Script projects in a clean, searchable interface.
- **One-Click Backup**: Download and automatically merge project files for easy GitHub backup.
- **Auto-Merge**: All `.js` and `.gs` files are concatenated into a single `_MERGED.gs` file.
- **Debug Logs**: Toggle detailed command output for troubleshooting when needed.

## Prerequisites

Before using ClaspUI, you need to have **clasp** installed globally:

```bash
npm install -g @google/clasp
```

## Installation

### Option 1: Run from Source (Development)

1. **Clone or download** this repository

2. **Install dependencies**:
   ```bash
   cd claspui
   npm install
   ```

3. **Start the app**:
   ```bash
   npm start
   ```

   For development with DevTools:
   ```bash
   npm run dev
   ```

### Option 2: Build for Distribution

```bash
# Build for current platform
npm run dist

# Package without building installer
npm run pack
```

Built applications will be in the `dist/` folder.

## Project Structure

```
claspui/
├── package.json          # Project config & dependencies
├── src/
│   ├── main.js          # Electron main process (backend)
│   ├── preload.js       # Secure IPC bridge
│   ├── index.html       # Application UI
│   ├── styles.css       # Styling (dark theme)
│   └── renderer.js      # Frontend logic
├── assets/              # Icons and images (create manually)
└── dist/                # Built applications (generated)
```

## Usage

### First Launch

1. **Open ClaspUI** - The app will check if clasp is installed
2. **Login** - Click "Login to Google" to authenticate via OAuth
3. **Select Backup Directory** - Choose where to save your projects

### Downloading Projects

1. Browse or search your Apps Script projects
2. Click **Download** on any project
3. The app will:
   - Create a folder named after the project
   - Clone all project files using `clasp clone`
   - Merge all `.js`/`.gs` files into `[ProjectName]_MERGED.gs`
4. Open the folder or drag it to GitHub Desktop

### Settings

- **Debug Logs**: Enable to see detailed command output for troubleshooting

## Technical Details

### Architecture

- **Frontend**: Pure HTML/CSS/JS with a professional dark theme
- **Backend**: Node.js main process using `child_process` for shell commands
- **IPC**: Secure context-isolated communication between processes
- **File Merging**: Native Node.js implementation (no external libraries)

### Key Technologies

| Component | Technology |
|-----------|------------|
| Framework | Electron 28+ |
| UI | Custom CSS with CSS Variables |
| Fonts | Plus Jakarta Sans, JetBrains Mono |
| Shell | child_process.exec/spawn |
| File System | Node.js fs module |

### Security

- Context isolation enabled
- Node integration disabled
- Secure preload script exposes only specific APIs
- No arbitrary code execution from renderer

## Troubleshooting

### "clasp not found"

Ensure clasp is installed globally:
```bash
npm install -g @google/clasp
```

On macOS/Linux, you may need to restart the app for PATH changes to take effect.

### "Login failed"

1. Ensure you have a stable internet connection
2. Complete the OAuth flow in your browser
3. Return to ClaspUI - it should detect the login automatically

### Projects not loading

1. Check you're logged in (green status badge)
2. Try the Refresh button
3. Enable Debug Logs in Settings to see detailed error output

### PATH issues on macOS

The app uses `fix-path` to resolve shell PATH issues when launched from Finder. If you still have issues, try launching from terminal:
```bash
cd /path/to/claspui
npm start
```

## API Reference (for developers)

The renderer process has access to `window.claspui` with these methods:

```javascript
// System
await claspui.checkStatus()      // Check clasp & login status
await claspui.openFolder(path)   // Open folder in file explorer
await claspui.openExternal(url)  // Open URL in browser
await claspui.getAppInfo()       // Get app version info

// Clasp Operations
await claspui.login()            // Start OAuth login
await claspui.logout()           // Logout and clear credentials
await claspui.listProjects()     // List all Apps Script projects
await claspui.downloadProject({  // Download and merge a project
  projectId: 'xxx',
  projectName: 'My Project',
  backupDir: '/path/to/backups'
})

// Dialogs
await claspui.selectDirectory()  // Open folder selection dialog

// Events
claspui.onDownloadProgress(callback)  // Listen for download progress
claspui.onBatchProgress(callback)     // Listen for batch download progress
```

## Contributing

Contributions are welcome! Please feel free to submit issues and pull requests.

## License

MIT License - see LICENSE file for details.

## Acknowledgments

- [clasp](https://github.com/google/clasp) - The Apps Script CLI
- [Electron](https://www.electronjs.org/) - Cross-platform desktop apps
- [Code Combiner](https://github.com/chandrath/Simple-Code-Combiner) - Inspiration for file merging logic
