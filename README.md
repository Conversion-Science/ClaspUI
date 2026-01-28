# ClaspUI

A modern, professional Desktop GUI for the Google Apps Script CLI (`clasp`). Built with Electron for native terminal access and file system operations.

![ClaspUI Screenshot](assets/screenshot.png)

## Features

### Core Functionality
- **Invisible Terminal**: All CLI operations happen behind the scenes. You see buttons and progress bars, not terminal complexity.
- **Project Listing**: View all your Apps Script projects in a clean, searchable interface.
- **One-Click Backup**: Download and automatically merge project files for easy GitHub backup.
- **Auto-Merge**: All `.js` and `.gs` files are concatenated into a single `_MERGED.md` Markdown file with syntax highlighting.
- **Debug Logs**: Toggle detailed command output for troubleshooting when needed.

### Manual Project Download
- Download any Apps Script project by URL or Script ID
- **Auto-validation**: Validates input automatically as you type or paste
- **Project Name Auto-fetch**: Automatically retrieves the project name from your account
- Supports all Google Apps Script URL formats

### Push Code Feature
- Upload local code changes back to Apps Script projects
- Select folders with existing `.clasp.json` configuration
- Progress tracking with step-by-step status updates
- Warning prompts to prevent accidental overwrites

### Settings & Configuration
- **Persistent Settings**: Backup directory preferences saved across sessions
- **One-Click Clasp Installation**: Install clasp automatically if not detected
- **Default Backup Directory**: Set and save your preferred backup location

## Supported URL Formats

ClaspUI automatically extracts the Script ID from various URL formats:

```
https://script.google.com/d/SCRIPT_ID/edit
https://script.google.com/home/projects/SCRIPT_ID/edit
https://script.google.com/home/projects/SCRIPT_ID/settings
https://script.google.com/home/projects/SCRIPT_ID/triggers
https://script.google.com/home/projects/SCRIPT_ID/executions
https://script.google.com/home/projects/SCRIPT_ID/projecthistory
https://script.google.com/home/projects/SCRIPT_ID
https://script.google.com/u/0/home/projects/SCRIPT_ID/edit
https://script.google.com/u/1/home/projects/SCRIPT_ID/executions
https://script.google.com/macros/d/SCRIPT_ID/edit
```

Or simply paste the Script ID directly.

## Prerequisites

Before using ClaspUI, you need to have **Node.js** installed. ClaspUI can install clasp automatically, or you can install it manually:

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

# Build for specific platforms
npm run dist:win    # Windows
npm run dist:mac    # macOS
npm run dist:linux  # Linux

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
├── assets/              # Icons and images
│   ├── icon.ico         # Windows icon
│   ├── icon.icns        # macOS icon
│   └── icon.png         # Linux/general icon
└── dist/                # Built applications (generated)
```

## Usage

### First Launch

1. **Open ClaspUI** - The app will check if clasp is installed
2. **Install Clasp** (if needed) - Click "Install Clasp Automatically" or install manually
3. **Login** - Click "Login to Google" to authenticate via OAuth
4. **Select Backup Directory** - Choose where to save your projects

### Downloading Projects

#### From Project List
1. Browse or search your Apps Script projects
2. Click **Download** on any project
3. The app will:
   - Create a folder named after the project
   - Clone all project files using `clasp clone`
   - Merge all `.js`/`.gs` files into `[ProjectName]_MERGED.md`
4. Open the folder or drag it to GitHub Desktop

#### Manual Download
1. Navigate to the **Manual Add** tab
2. Paste a project URL or Script ID
3. The input auto-validates - wait for "Valid" indicator
4. Project name auto-fills if found in your account
5. Click **Download Project**

### Pushing Code

1. Navigate to the **Push Code** tab
2. Click **Browse** to select a project folder
3. The folder must contain a valid `.clasp.json` file
4. Verify the Script ID is detected
5. Click **Push to Apps Script**

> ⚠️ **Warning**: Pushing will overwrite the current code in Apps Script. Make sure you have a backup!

### Settings

- **Default Backup Directory**: Set where projects are downloaded by default
- **Debug Logs**: Enable to see detailed command output for troubleshooting

## Technical Details

### Architecture

- **Frontend**: Pure HTML/CSS/JS with a professional dark theme
- **Backend**: Node.js main process using `child_process` for shell commands
- **IPC**: Secure context-isolated communication between processes
- **File Merging**: Native Node.js implementation with Markdown output

### Key Technologies

| Component | Technology |
|-----------|------------|
| Framework | Electron 35+ |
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

Click "Install Clasp Automatically" in the app, or install manually:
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

### Push not working

1. Ensure the folder contains a valid `.clasp.json` file
2. Check that you have write access to the Apps Script project
3. Verify you're logged into the correct Google account

## API Reference (for developers)

The renderer process has access to `window.claspui` with these methods:

```javascript
// System
await claspui.checkStatus()      // Check clasp & login status
await claspui.installClasp()     // Auto-install clasp globally
await claspui.openFolder(path)   // Open folder in file explorer
await claspui.openExternal(url)  // Open URL in browser
await claspui.getAppInfo()       // Get app version info

// Settings
await claspui.getDefaultDir()    // Get default backup directory
await claspui.setDefaultDir(path)// Set default backup directory

// Clasp Operations
await claspui.login()            // Start OAuth login
await claspui.logout()           // Logout and clear credentials
await claspui.listProjects()     // List all Apps Script projects
await claspui.validateScriptId(input) // Validate URL or Script ID
await claspui.getProjectName(id) // Get project name by Script ID
await claspui.downloadProject({  // Download and merge a project
  projectId: 'xxx',
  projectName: 'My Project',
  backupDir: '/path/to/backups'
})
await claspui.pushProject({      // Push code to Apps Script
  folderPath: '/path/to/project'
})

// Dialogs
await claspui.selectDirectory()      // Open folder selection dialog
await claspui.selectFolderForPush()  // Select folder for push

// Events
claspui.onDownloadProgress(callback)  // Listen for download progress
claspui.onBatchProgress(callback)     // Listen for batch download progress
claspui.onPushProgress(callback)      // Listen for push progress
```

## Contributing

Contributions are welcome! Please feel free to submit issues and pull requests.

## License

MIT License - see LICENSE file for details.

## Acknowledgments

- [clasp](https://github.com/google/clasp) - The Apps Script CLI
- [Electron](https://www.electronjs.org/) - Cross-platform desktop apps
- [Code Combiner](https://github.com/chandrath/Simple-Code-Combiner) - Inspiration for file merging logic

## Changelog

### v1.0.3
- Added Push Code feature to upload local code to Apps Script
- Added one-click clasp installation
- Added persistent settings for default backup directory
- Auto-validation on script ID/URL input with debounce
- Auto-fetch project name from user's account
- Expanded supported URL formats (settings, triggers, executions, projecthistory)
- Simplified validation feedback (shows "Valid"/"Invalid")
- Improved UI spacing and layout consistency
- Fixed race conditions in login handler
- Custom application icons and branding
