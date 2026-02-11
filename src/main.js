/**
 * ClaspUI - Main Process
 * Handles Electron window, IPC communication, clasp CLI execution, and file operations
 */

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { exec, spawn } = require('child_process');
const os = require('os');

// Fix PATH issues on macOS/Linux when launched from GUI
let fixPath;
try {
  fixPath = require('fix-path');
  fixPath();
} catch (e) {
  console.log('fix-path not available, continuing with system PATH');
}

// ============================================================================
// CONFIGURATION
// ============================================================================

const CONFIG = {
  clasprcPath: path.join(os.homedir(), '.clasprc.json'),
  settingsPath: path.join(os.homedir(), '.claspui-settings.json'),
  defaultBackupDir: path.join(os.homedir(), 'ClaspUI_Backups'),
  supportedExtensions: ['.js', '.gs', '.ts', '.html', '.css', '.json'],
  mergeExtensions: ['.js', '.gs'],
  windowConfig: {
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600
  }
};

// ============================================================================
// SETTINGS PERSISTENCE
// ============================================================================

/**
 * Load settings from persistent storage
 * @returns {object} Settings object
 */
function loadSettings() {
  try {
    if (fs.existsSync(CONFIG.settingsPath)) {
      const content = fs.readFileSync(CONFIG.settingsPath, 'utf-8');
      return JSON.parse(content);
    }
  } catch (error) {
    console.log('[SETTINGS] Error loading settings:', error.message);
  }
  return { defaultBackupDir: CONFIG.defaultBackupDir };
}

/**
 * Save settings to persistent storage
 * @param {object} settings - Settings to save
 */
function saveSettings(settings) {
  try {
    fs.writeFileSync(CONFIG.settingsPath, JSON.stringify(settings, null, 2), 'utf-8');
    console.log('[SETTINGS] Saved settings:', settings);
  } catch (error) {
    console.log('[SETTINGS] Error saving settings:', error.message);
  }
}

// Load settings on startup
let appSettings = loadSettings();

// ============================================================================
// WINDOW MANAGEMENT
// ============================================================================

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: CONFIG.windowConfig.width,
    height: CONFIG.windowConfig.height,
    minWidth: CONFIG.windowConfig.minWidth,
    minHeight: CONFIG.windowConfig.minHeight,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    },
    backgroundColor: '#0f1419',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    frame: process.platform !== 'darwin',
    show: false,
    icon: path.join(__dirname, '..', 'assets', 'icon.png')
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  if (process.argv.includes('--enable-logging')) {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Execute a shell command and return a promise with detailed output
 */
function executeCommand(command, options = {}) {
  return new Promise((resolve, reject) => {
    const execOptions = {
      timeout: options.timeout || 120000,
      maxBuffer: 1024 * 1024 * 10,
      cwd: options.cwd || process.cwd(),
      env: { ...process.env, ...options.env },
      shell: true,
      windowsHide: true
    };

    console.log(`[EXEC] Running: ${command}`);
    console.log(`[EXEC] CWD: ${execOptions.cwd}`);

    exec(command, execOptions, (error, stdout, stderr) => {
      console.log(`[EXEC] stdout: ${stdout}`);
      console.log(`[EXEC] stderr: ${stderr}`);
      
      if (error) {
        console.log(`[EXEC] Error: ${error.message}`);
        reject({
          success: false,
          error: error.message,
          stderr: stderr,
          stdout: stdout,
          code: error.code
        });
      } else {
        resolve({
          success: true,
          stdout: stdout,
          stderr: stderr
        });
      }
    });
  });
}

/**
 * Check if clasp is installed globally
 */
async function checkClaspInstalled() {
  try {
    const result = await executeCommand('clasp --version');
    const version = result.stdout.trim();
    return { installed: true, version };
  } catch (error) {
    return { installed: false, version: null, error: error.error };
  }
}

/**
 * Check if user is logged into clasp
 */
async function checkLoginStatus() {
  console.log('[LOGIN CHECK] Starting login status check...');
  
  // Method 1: Check .clasprc.json file
  try {
    if (fs.existsSync(CONFIG.clasprcPath)) {
      console.log('[LOGIN CHECK] Found .clasprc.json at:', CONFIG.clasprcPath);
      const content = fs.readFileSync(CONFIG.clasprcPath, 'utf-8');
      const clasprc = JSON.parse(content);
      
      if (clasprc.token && clasprc.token.access_token) {
        return { loggedIn: true, email: clasprc.token.email || clasprc.token.id_token_email || 'Unknown' };
      }
      
      if (clasprc.oauth2Client && clasprc.oauth2Client.credentials && clasprc.oauth2Client.credentials.access_token) {
        return { loggedIn: true, email: clasprc.oauth2Client.credentials.email || 'Unknown' };
      }
      
      if (clasprc.access_token) {
        return { loggedIn: true, email: clasprc.email || 'Unknown' };
      }
    }
  } catch (error) {
    console.log('[LOGIN CHECK] Error reading .clasprc.json:', error.message);
  }

  // Method 2: Try clasp login --status
  try {
    const result = await executeCommand('clasp login --status', { timeout: 10000 });
    const output = result.stdout + result.stderr;
    const loggedInMatch = output.match(/You are logged in as\s+([^\s]+)/i);
    if (loggedInMatch) {
      return { loggedIn: true, email: loggedInMatch[1] };
    }
  } catch (error) {
    console.log('[LOGIN CHECK] clasp login --status failed:', error);
  }

  // Method 3: Try clasp list as login test
  try {
    const result = await executeCommand('clasp list', { timeout: 15000 });
    if (result.stdout && !result.stdout.includes('not logged in')) {
      return { loggedIn: true, email: 'Authenticated' };
    }
  } catch (error) {
    console.log('[LOGIN CHECK] clasp list failed:', error);
  }

  return { loggedIn: false, email: null };
}

/**
 * Parse clasp list output into structured data
 */
function parseClaspList(rawOutput) {
  const projects = [];
  const lines = rawOutput.split('\n').filter(line => line.trim());

  for (const line of lines) {
    const match = line.match(/^(.+?)\s+-\s+(https:\/\/script\.google\.com\/d\/([a-zA-Z0-9_-]+)\/edit)/);
    if (match) {
      projects.push({
        name: match[1].trim(),
        url: match[2],
        id: match[3]
      });
    }
  }

  return projects;
}

/**
 * Extract script ID from various input formats
 * Supports all Google Apps Script URL patterns:
 * - https://script.google.com/d/SCRIPT_ID/edit
 * - https://script.google.com/home/projects/SCRIPT_ID/edit
 * - https://script.google.com/macros/d/SCRIPT_ID/edit
 * - https://script.google.com/u/0/home/projects/SCRIPT_ID/edit
 * - https://script.google.com/u/0/home/projects/SCRIPT_ID/executions
 * - https://script.google.com/home/projects/SCRIPT_ID/settings
 * - https://script.google.com/home/projects/SCRIPT_ID
 * - https://script.google.com/home/projects/SCRIPT_ID/projecthistory
 * - https://script.google.com/home/projects/SCRIPT_ID/triggers
 */
function extractScriptId(input) {
  if (!input || typeof input !== 'string') return null;
  
  input = input.trim();
  
  // Direct script ID (alphanumeric with underscores/hyphens, typically 30+ chars)
  if (/^[a-zA-Z0-9_-]{30,}$/.test(input)) {
    return input;
  }
  
  // Pattern 1: /d/SCRIPT_ID/ format (legacy and macros URLs)
  // Matches: script.google.com/d/SCRIPT_ID/edit
  // Matches: script.google.com/macros/d/SCRIPT_ID/edit
  const legacyMatch = input.match(/script\.google\.com\/(?:macros\/)?d\/([a-zA-Z0-9_-]+)/);
  if (legacyMatch) return legacyMatch[1];
  
  // Pattern 2: /home/projects/SCRIPT_ID format (with optional /u/N/ prefix)
  // Matches: script.google.com/home/projects/SCRIPT_ID/edit
  // Matches: script.google.com/home/projects/SCRIPT_ID/settings
  // Matches: script.google.com/home/projects/SCRIPT_ID/triggers
  // Matches: script.google.com/home/projects/SCRIPT_ID/executions
  // Matches: script.google.com/home/projects/SCRIPT_ID/projecthistory
  // Matches: script.google.com/home/projects/SCRIPT_ID (no trailing path)
  // Matches: script.google.com/u/0/home/projects/SCRIPT_ID/edit
  // Matches: script.google.com/u/1/home/projects/SCRIPT_ID/executions
  const homeProjectMatch = input.match(/script\.google\.com\/(?:u\/\d+\/)?home\/projects\/([a-zA-Z0-9_-]+)/);
  if (homeProjectMatch) return homeProjectMatch[1];
  
  return null;
}

/**
 * Sanitize project name for use as folder name
 */
function sanitizeFolderName(name) {
  return name
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .trim() || 'Unnamed_Project';
}

/**
 * Clean a directory by removing all files
 */
function cleanDirectory(dirPath) {
  if (fs.existsSync(dirPath)) {
    const files = fs.readdirSync(dirPath);
    for (const file of files) {
      const filePath = path.join(dirPath, file);
      if (fs.lstatSync(filePath).isDirectory()) {
        fs.rmSync(filePath, { recursive: true, force: true });
      } else {
        fs.unlinkSync(filePath);
      }
    }
  }
}

/**
 * Merge all code files in a directory into a Markdown file
 */
async function mergeProjectFiles(projectDir, projectName) {
  try {
    const files = fs.readdirSync(projectDir);
    const codeFiles = files
      .filter(f => CONFIG.mergeExtensions.includes(path.extname(f).toLowerCase()))
      .sort();

    if (codeFiles.length === 0) {
      return { success: true, outputFile: null, filesMerged: 0, message: 'No code files found to merge' };
    }

    const timestamp = new Date().toISOString();
    const sanitizedName = sanitizeFolderName(projectName);
    
    // Build Markdown content
    let content = `# ${projectName}\n\n`;
    content += `**Generated by ClaspUI**\n\n`;
    content += `- **Date:** ${timestamp}\n`;
    content += `- **Files Merged:** ${codeFiles.length}\n\n`;
    content += `---\n\n`;
    content += `## Table of Contents\n\n`;
    
    // TOC
    codeFiles.forEach((f, i) => {
      const anchor = f.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
      content += `${i + 1}. [${f}](#${anchor})\n`;
    });
    
    content += `\n---\n\n`;
    
    // File contents
    for (const file of codeFiles) {
      const filePath = path.join(projectDir, file);
      const fileContent = fs.readFileSync(filePath, 'utf-8');
      const anchor = file.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
      
      content += `## ${file}\n\n`;
      content += `<a name="${anchor}"></a>\n\n`;
      content += '```javascript\n';
      content += fileContent;
      if (!fileContent.endsWith('\n')) content += '\n';
      content += '```\n\n';
      content += `---\n\n`;
    }

    // Write Markdown file
    const outputFileName = `${sanitizedName}_MERGED.md`;
    const outputPath = path.join(projectDir, outputFileName);
    fs.writeFileSync(outputPath, content, 'utf-8');

    return {
      success: true,
      outputFile: outputPath,
      outputFileName,
      filesMerged: codeFiles.length,
      filesIncluded: codeFiles
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

/**
 * Create project info file with metadata
 */
function createProjectInfoFile(projectDir, projectInfo) {
  const infoContent = {
    downloadedAt: new Date().toISOString(),
    downloadedBy: 'ClaspUI',
    project: projectInfo
  };

  const infoPath = path.join(projectDir, '_claspui_info.json');
  fs.writeFileSync(infoPath, JSON.stringify(infoContent, null, 2), 'utf-8');
}

/**
 * Clone a project using clasp
 */
async function cloneProject(projectId, projectDir) {
  if (fs.existsSync(projectDir)) {
    cleanDirectory(projectDir);
  } else {
    fs.mkdirSync(projectDir, { recursive: true });
  }

  try {
    console.log(`[CLONE] Attempting clasp clone ${projectId} in ${projectDir}`);
    
    const cloneResult = await executeCommand(`clasp clone ${projectId}`, {
      cwd: projectDir,
      timeout: 120000
    });

    const claspJsonPath = path.join(projectDir, '.clasp.json');
    if (fs.existsSync(claspJsonPath)) {
      console.log('[CLONE] .clasp.json found - clone successful');
      
      try {
        await executeCommand('clasp pull', { cwd: projectDir, timeout: 120000 });
        console.log('[CLONE] Pull completed');
      } catch (pullError) {
        console.log('[CLONE] Pull failed (may be okay):', pullError);
      }
      
      const files = fs.readdirSync(projectDir);
      const codeFiles = files.filter(f => 
        CONFIG.supportedExtensions.includes(path.extname(f).toLowerCase()) || f.endsWith('.json')
      );
      
      return { success: true, files, codeFiles, stdout: cloneResult.stdout, stderr: cloneResult.stderr };
    }
    
    console.log('[CLONE] No .clasp.json found, trying manual method...');
    
  } catch (cloneError) {
    console.log('[CLONE] Clone command failed:', cloneError);
  }

  // Method 2: Manual .clasp.json creation + pull
  try {
    console.log('[CLONE] Trying manual .clasp.json creation + pull');
    
    const claspConfig = { scriptId: projectId, rootDir: projectDir };
    fs.writeFileSync(path.join(projectDir, '.clasp.json'), JSON.stringify(claspConfig, null, 2), 'utf-8');
    
    const pullResult = await executeCommand('clasp pull', { cwd: projectDir, timeout: 120000 });
    
    const files = fs.readdirSync(projectDir);
    const codeFiles = files.filter(f => CONFIG.supportedExtensions.includes(path.extname(f).toLowerCase()));
    
    if (codeFiles.length > 0) {
      console.log(`[CLONE] Manual method successful - found ${codeFiles.length} code files`);
      return { success: true, files, codeFiles, method: 'manual', stdout: pullResult.stdout, stderr: pullResult.stderr };
    }
    
    if (pullResult.stderr && pullResult.stderr.includes('Error')) {
      throw new Error(pullResult.stderr);
    }
    
    throw new Error('No code files downloaded. The project may be empty or inaccessible.');
    
  } catch (error) {
    console.log('[CLONE] Manual method failed:', error);
    return {
      success: false,
      error: error.message || error.error || 'Failed to download project files',
      files: fs.existsSync(projectDir) ? fs.readdirSync(projectDir) : []
    };
  }
}

// ============================================================================
// IPC HANDLERS
// ============================================================================

// Check system status
ipcMain.handle('system:checkStatus', async () => {
  const claspStatus = await checkClaspInstalled();
  const loginStatus = await checkLoginStatus();

  return {
    clasp: claspStatus,
    login: loginStatus,
    backupDir: appSettings.defaultBackupDir || CONFIG.defaultBackupDir
  };
});

// Installs Clasp if user has not installed it
ipcMain.handle('clasp:install', async () => {
  console.log('[INSTALL] Starting automatic clasp installation...');
  
  try {
    // Check if npm is installed
    try {
      await executeCommand('npm --version');
    } catch (npmError) {
      return {
        success: false,
        error: 'NPM not found. Please install Node.js first.',
        installUrl: 'https://nodejs.org/'
      };
    }

    // Determine install command based on OS
    let installCommand;
    const isWindows = process.platform === 'win32';
    
    if (isWindows) {
      installCommand = 'npm install -g @google/clasp';
    } else {
      // Unix-based: check permissions first
      try {
        await executeCommand('npm config get prefix');
        installCommand = 'npm install -g @google/clasp';
      } catch {
        return {
          success: false,
          error: 'Installation requires administrator privileges.',
          suggestion: 'sudo npm install -g @google/clasp',
          requiresSudo: true
        };
      }
    }

    console.log(`[INSTALL] Running: ${installCommand}`);
    
    const result = await executeCommand(installCommand, {
      timeout: 180000 // 3 minutes
    });

    // Verify installation
    const verifyResult = await checkClaspInstalled();
    
    if (verifyResult.installed) {
      return {
        success: true,
        version: verifyResult.version,
        message: `Successfully installed clasp ${verifyResult.version}`
      };
    } else {
      return {
        success: false,
        error: 'Installation completed but clasp not detected. Try restarting.',
        stdout: result.stdout,
        stderr: result.stderr
      };
    }
    
  } catch (error) {
    return {
      success: false,
      error: error.error || error.message || 'Installation failed',
      stderr: error.stderr,
      suggestion: 'Please install manually: npm install -g @google/clasp'
    };
  }
});

// Get default directory setting
ipcMain.handle('settings:getDefaultDir', () => {
  return appSettings.defaultBackupDir || CONFIG.defaultBackupDir;
});

// Set default directory setting
ipcMain.handle('settings:setDefaultDir', async (event, newDir) => {
  if (!newDir || typeof newDir !== 'string') {
    return { success: false, error: 'Invalid directory path' };
  }
  
  // Verify directory exists or can be created
  try {
    if (!fs.existsSync(newDir)) {
      fs.mkdirSync(newDir, { recursive: true });
    }
    
    appSettings.defaultBackupDir = newDir;
    saveSettings(appSettings);
    
    return { success: true, path: newDir };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Login to clasp
// FIX: Removed manual shell.openExternal() call - clasp login already opens browser automatically
// This was causing duplicate browser tabs to open
ipcMain.handle('clasp:login', async () => {
  console.log('[LOGIN] Starting login process...');
  
  try {
    // Check if already logged in
    const currentStatus = await checkLoginStatus();
    if (currentStatus.loggedIn) {
      return { 
        success: true, 
        message: `Already logged in as ${currentStatus.email}`, 
        email: currentStatus.email, 
        alreadyLoggedIn: true 
      };
    }

    return new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let resolved = false;

      // Use spawn for better control over the process
      const loginProcess = exec('clasp login', { 
        timeout: 180000, 
        shell: true, 
        windowsHide: true 
      });

      // NOTE: We do NOT manually open the browser - clasp login handles this automatically
      // Previously we had shell.openExternal(authUrl) which caused duplicate tabs

      loginProcess.stdout.on('data', (data) => {
        const chunk = data.toString();
        stdout += chunk;
        console.log('[LOGIN] stdout:', chunk);
      });

      loginProcess.stderr.on('data', (data) => {
        const chunk = data.toString();
        stderr += chunk;
        console.log('[LOGIN] stderr:', chunk);
        
        if (chunk.includes('You are logged in') || chunk.includes('Logged in')) {
          console.log('[LOGIN] Detected successful login message');
        }
      });

      loginProcess.on('close', async (code) => {
        if (resolved) return;
        resolved = true;
        
        // Wait a bit for file to be written
        await new Promise(r => setTimeout(r, 2000));
        const loginStatus = await checkLoginStatus();

        if (loginStatus.loggedIn) {
          resolve({ 
            success: true, 
            message: 'Login successful!', 
            email: loginStatus.email, 
            stdout, 
            stderr 
          });
        } else {
          const combinedOutput = stdout + stderr;
          if (combinedOutput.includes('You are logged in') || combinedOutput.includes('Authorization successful')) {
            resolve({ 
              success: true, 
              message: 'Login appears successful.', 
              email: 'Unknown', 
              stdout, 
              stderr 
            });
          } else {
            resolve({ 
              success: false, 
              message: 'Login may have failed. Please complete authentication and try again.', 
              stdout, 
              stderr 
            });
          }
        }
      });

      loginProcess.on('error', (error) => {
        if (resolved) return;
        resolved = true;
        resolve({ success: false, error: error.message, stdout, stderr });
      });

      // Timeout after 2 minutes
      setTimeout(async () => {
        if (resolved) return;
        resolved = true;
        const loginStatus = await checkLoginStatus();
        resolve({
          success: loginStatus.loggedIn,
          message: loginStatus.loggedIn ? 'Login successful!' : 'Login timed out.',
          email: loginStatus.email,
          stdout, 
          stderr, 
          timedOut: true
        });
      }, 120000);
    });
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Logout
ipcMain.handle('clasp:logout', async () => {
  try {
    try { 
      await executeCommand('clasp logout'); 
    } catch (e) { 
      console.log('[LOGOUT] clasp logout result:', e); 
    }
    if (fs.existsSync(CONFIG.clasprcPath)) {
      fs.unlinkSync(CONFIG.clasprcPath);
    }
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// List projects
ipcMain.handle('clasp:listProjects', async () => {
  try {
    const result = await executeCommand('clasp list', { timeout: 60000 });
    const projects = parseClaspList(result.stdout);
    return { success: true, projects, count: projects.length, raw: result.stdout };
  } catch (error) {
    return { success: false, error: error.error || error.message, projects: [] };
  }
});

// Validate script ID
ipcMain.handle('clasp:validateScriptId', async (event, input) => {
  const scriptId = extractScriptId(input);
  if (scriptId) {
    return { success: true, scriptId, input };
  }
  return { success: false, error: 'Could not extract valid Script ID from input' };
});

// Get project name by script ID
ipcMain.handle('clasp:getProjectName', async (event, scriptId) => {
  try {
    const result = await executeCommand('clasp list', { timeout: 30000 });
    const projects = parseClaspList(result.stdout);
    const project = projects.find(p => p.id === scriptId);
    
    if (project) {
      return { success: true, name: project.name, found: true };
    }
    return { success: true, name: null, found: false };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Dialog handlers
ipcMain.handle('dialog:selectDirectory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    title: 'Select Backup Directory'
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { success: false, canceled: true };
  }

  return { success: true, path: result.filePaths[0] };
});

// Select folder for push (with validation)
ipcMain.handle('dialog:selectFolderForPush', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select Project Folder with .clasp.json'
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { success: false, canceled: true };
  }

  const folderPath = result.filePaths[0];
  const claspJsonPath = path.join(folderPath, '.clasp.json');
  
  if (!fs.existsSync(claspJsonPath)) {
    return { success: false, error: 'No .clasp.json found in this folder. Please select a valid clasp project folder.' };
  }

  try {
    const claspConfig = JSON.parse(fs.readFileSync(claspJsonPath, 'utf-8'));
    
    if (!claspConfig.scriptId) {
      return { success: false, error: 'Invalid .clasp.json: missing scriptId' };
    }

    return {
      success: true,
      path: folderPath,
      scriptId: claspConfig.scriptId,
      config: claspConfig
    };
  } catch (error) {
    return { success: false, error: `Failed to read .clasp.json: ${error.message}` };
  }
});

// Push project to Apps Script
ipcMain.handle('clasp:pushProject', async (event, { folderPath }) => {
  console.log(`[PUSH] Starting push from: ${folderPath}`);
  
  const steps = [];
  
  try {
    // Step 1: Validate folder
    steps.push({ step: 'Validating folder', status: 'running' });
    event.sender.send('push:progress', { steps, current: 0 });

    const claspJsonPath = path.join(folderPath, '.clasp.json');
    if (!fs.existsSync(claspJsonPath)) {
      steps[0].status = 'error';
      return { success: false, error: 'No .clasp.json found', steps };
    }

    const claspConfig = JSON.parse(fs.readFileSync(claspJsonPath, 'utf-8'));
    if (!claspConfig.scriptId) {
      steps[0].status = 'error';
      return { success: false, error: 'Invalid .clasp.json: missing scriptId', steps };
    }

    steps[0].status = 'complete';
    event.sender.send('push:progress', { steps, current: 1 });

    // Step 2: Push to Apps Script
    steps.push({ step: 'Pushing to Apps Script', status: 'running' });
    event.sender.send('push:progress', { steps, current: 1 });

    const pushResult = await executeCommand('clasp push', {
      cwd: folderPath,
      timeout: 120000
    });

    // Check for errors in output
    const combinedOutput = (pushResult.stdout || '') + (pushResult.stderr || '');
    if (combinedOutput.toLowerCase().includes('error') && !combinedOutput.includes('Pushed')) {
      steps[1].status = 'error';
      return {
        success: false,
        error: combinedOutput,
        steps,
        stdout: pushResult.stdout,
        stderr: pushResult.stderr
      };
    }

    steps[1].status = 'complete';
    event.sender.send('push:progress', { steps, current: 2 });

    // Step 3: Verify push
    steps.push({ step: 'Verifying', status: 'running' });
    event.sender.send('push:progress', { steps, current: 2 });

    // Count pushed files
    const files = fs.readdirSync(folderPath);
    const codeFiles = files.filter(f => ['.js', '.gs', '.html', '.json'].includes(path.extname(f).toLowerCase()));

    steps[2].status = 'complete';
    event.sender.send('push:progress', { steps, current: 3 });

    return {
      success: true,
      scriptId: claspConfig.scriptId,
      filesPushed: codeFiles.length,
      files: codeFiles,
      stdout: pushResult.stdout,
      stderr: pushResult.stderr,
      steps
    };

  } catch (error) {
    console.log('[PUSH] Error:', error);
    const currentStep = steps.findIndex(s => s.status === 'running');
    if (currentStep >= 0) steps[currentStep].status = 'error';
    
    return {
      success: false,
      error: error.message || error.error,
      stderr: error.stderr,
      steps
    };
  }
});

// Download project
ipcMain.handle('clasp:downloadProject', async (event, { projectId, projectName, backupDir }) => {
  const sanitizedName = sanitizeFolderName(projectName);
  const projectDir = path.join(backupDir, sanitizedName);
  const steps = [];

  console.log(`[DOWNLOAD] Starting download for ${projectName} (${projectId})`);

  try {
    // Step 1: Prepare directory
    steps.push({ step: 'Preparing directory', status: 'running' });
    event.sender.send('download:progress', { steps, current: 0 });

    if (fs.existsSync(projectDir)) {
      cleanDirectory(projectDir);
    } else {
      fs.mkdirSync(projectDir, { recursive: true });
    }

    steps[0].status = 'complete';
    event.sender.send('download:progress', { steps, current: 1 });

    // Step 2: Clone/Download
    steps.push({ step: 'Downloading project files', status: 'running' });
    event.sender.send('download:progress', { steps, current: 1 });

    const cloneResult = await cloneProject(projectId, projectDir);

    if (!cloneResult.success) {
      steps[1].status = 'error';
      return { success: false, error: cloneResult.error, projectDir, steps };
    }

    const codeFilesCount = cloneResult.codeFiles?.length || 0;

    if (codeFilesCount === 0) {
      steps[1].status = 'error';
      return { success: false, error: 'No code files were downloaded.', projectDir, steps };
    }

    steps[1].status = 'complete';
    event.sender.send('download:progress', { steps, current: 2 });

    // Step 3: Merge files (now as Markdown)
    steps.push({ step: 'Creating merged Markdown file', status: 'running' });
    event.sender.send('download:progress', { steps, current: 2 });

    const mergeResult = await mergeProjectFiles(projectDir, projectName);

    steps[2].status = 'complete';
    event.sender.send('download:progress', { steps, current: 3 });

    // Step 4: Finalize
    steps.push({ step: 'Finalizing', status: 'running' });
    event.sender.send('download:progress', { steps, current: 3 });

    createProjectInfoFile(projectDir, {
      id: projectId,
      name: projectName,
      originalName: projectName,
      filesDownloaded: cloneResult.files.length,
      codeFilesCount
    });

    steps[3].status = 'complete';
    event.sender.send('download:progress', { steps, current: 4 });

    return {
      success: true,
      projectDir,
      files: fs.readdirSync(projectDir),
      codeFiles: cloneResult.codeFiles,
      mergeResult,
      message: `Successfully downloaded "${projectName}" (${codeFilesCount} code files)`
    };

  } catch (error) {
    console.log('[DOWNLOAD] Error:', error);
    const currentStep = steps.findIndex(s => s.status === 'running');
    if (currentStep >= 0) steps[currentStep].status = 'error';
    return { success: false, error: error.message, projectDir, steps };
  }
});

// Batch download
ipcMain.handle('clasp:batchDownload', async (event, { projects, backupDir }) => {
  const results = [];

  for (let i = 0; i < projects.length; i++) {
    const project = projects[i];
    event.sender.send('batch:progress', { current: i, total: projects.length, projectName: project.name });

    try {
      const sanitizedName = sanitizeFolderName(project.name);
      const projectDir = path.join(backupDir, sanitizedName);

      if (fs.existsSync(projectDir)) cleanDirectory(projectDir);
      else fs.mkdirSync(projectDir, { recursive: true });

      const cloneResult = await cloneProject(project.id, projectDir);
      
      if (!cloneResult.success) {
        results.push({ project: project.name, success: false, error: cloneResult.error });
        continue;
      }

      await mergeProjectFiles(projectDir, project.name);
      createProjectInfoFile(projectDir, { id: project.id, name: project.name });

      results.push({ project: project.name, success: true, projectDir, files: fs.readdirSync(projectDir) });
    } catch (error) {
      results.push({ project: project.name, success: false, error: error.message });
    }
  }

  return {
    success: true,
    results,
    totalDownloaded: results.filter(r => r.success).length,
    totalFailed: results.filter(r => !r.success).length
  };
});

// Open folder
ipcMain.handle('system:openFolder', async (event, folderPath) => {
  try {
    await shell.openPath(folderPath);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Open URL
ipcMain.handle('system:openExternal', async (event, url) => {
  try {
    await shell.openExternal(url);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// App info
ipcMain.handle('app:getInfo', () => {
  return {
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    electronVersion: process.versions.electron,
    nodeVersion: process.versions.node
  };
});
