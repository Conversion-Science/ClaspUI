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
  // Clasp stores credentials in ~/.clasprc.json
  clasprcPath: path.join(os.homedir(), '.clasprc.json'),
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
    show: false
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  // Show window when ready to prevent visual flash
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Open DevTools in development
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
 * @param {string} command - The command to execute
 * @param {object} options - Execution options
 * @returns {Promise<{stdout: string, stderr: string}>}
 */
function executeCommand(command, options = {}) {
  return new Promise((resolve, reject) => {
    const execOptions = {
      timeout: options.timeout || 120000,
      maxBuffer: 1024 * 1024 * 10, // 10MB buffer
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
 * @returns {Promise<{installed: boolean, version: string|null}>}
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
 * Uses multiple methods to detect login status for different clasp versions
 * @returns {Promise<{loggedIn: boolean, email: string|null}>}
 */
async function checkLoginStatus() {
  console.log('[LOGIN CHECK] Starting login status check...');
  
  // Method 1: Check .clasprc.json file with multiple token structures
  try {
    if (fs.existsSync(CONFIG.clasprcPath)) {
      console.log('[LOGIN CHECK] Found .clasprc.json at:', CONFIG.clasprcPath);
      const content = fs.readFileSync(CONFIG.clasprcPath, 'utf-8');
      console.log('[LOGIN CHECK] File content structure:', Object.keys(JSON.parse(content)));
      
      const clasprc = JSON.parse(content);
      
      // Clasp v3.x structure: { token: { access_token, ... } }
      if (clasprc.token && clasprc.token.access_token) {
        console.log('[LOGIN CHECK] Found token.access_token structure');
        return {
          loggedIn: true,
          email: clasprc.token.email || clasprc.token.id_token_email || 'Unknown'
        };
      }
      
      // Alternative structure: { oauth2Client: { credentials: { access_token, ... } } }
      if (clasprc.oauth2Client && clasprc.oauth2Client.credentials && clasprc.oauth2Client.credentials.access_token) {
        console.log('[LOGIN CHECK] Found oauth2Client.credentials structure');
        return {
          loggedIn: true,
          email: clasprc.oauth2Client.credentials.email || 'Unknown'
        };
      }
      
      // Direct structure: { access_token, ... }
      if (clasprc.access_token) {
        console.log('[LOGIN CHECK] Found direct access_token structure');
        return {
          loggedIn: true,
          email: clasprc.email || 'Unknown'
        };
      }
      
      // If file exists but no valid tokens, might be corrupted
      console.log('[LOGIN CHECK] .clasprc.json exists but no valid token structure found');
      console.log('[LOGIN CHECK] Full structure:', JSON.stringify(clasprc, null, 2));
    } else {
      console.log('[LOGIN CHECK] .clasprc.json not found at:', CONFIG.clasprcPath);
    }
  } catch (error) {
    console.log('[LOGIN CHECK] Error reading .clasprc.json:', error.message);
  }

  // Method 2: Try running 'clasp login --status' (clasp v3.x feature)
  try {
    console.log('[LOGIN CHECK] Trying clasp login --status...');
    const result = await executeCommand('clasp login --status', { timeout: 10000 });
    const output = result.stdout + result.stderr;
    console.log('[LOGIN CHECK] Status output:', output);
    
    // Look for "You are logged in as X" pattern
    const loggedInMatch = output.match(/You are logged in as\s+([^\s]+)/i);
    if (loggedInMatch) {
      console.log('[LOGIN CHECK] Detected logged in via status command:', loggedInMatch[1]);
      return {
        loggedIn: true,
        email: loggedInMatch[1]
      };
    }
  } catch (error) {
    console.log('[LOGIN CHECK] clasp login --status failed:', error);
  }

  // Method 3: Try running 'clasp list' as a login test
  try {
    console.log('[LOGIN CHECK] Trying clasp list as login test...');
    const result = await executeCommand('clasp list', { timeout: 15000 });
    
    // If clasp list works without error, we're logged in
    if (result.stdout && !result.stdout.includes('not logged in')) {
      console.log('[LOGIN CHECK] clasp list succeeded - user is logged in');
      
      // Try to get email from the output or return Unknown
      return {
        loggedIn: true,
        email: 'Authenticated' // We know they're logged in but may not know the email
      };
    }
  } catch (error) {
    console.log('[LOGIN CHECK] clasp list failed:', error);
    // If it fails with auth error, user is not logged in
  }

  console.log('[LOGIN CHECK] All methods failed - user is not logged in');
  return { loggedIn: false, email: null };
}

/**
 * Parse clasp list output into structured data
 * @param {string} rawOutput - Raw stdout from clasp list
 * @returns {Array<{name: string, id: string, url: string}>}
 */
function parseClaspList(rawOutput) {
  const projects = [];
  const lines = rawOutput.split('\n').filter(line => line.trim());

  for (const line of lines) {
    // Match pattern: "Project Name - https://script.google.com/d/SCRIPT_ID/edit"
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
 * @param {string} input - URL or script ID
 * @returns {string|null} - Extracted script ID or null
 */
function extractScriptId(input) {
  if (!input || typeof input !== 'string') return null;
  
  input = input.trim();
  
  // Direct script ID (alphanumeric with underscores and hyphens, typically 50+ chars)
  if (/^[a-zA-Z0-9_-]{30,}$/.test(input)) {
    return input;
  }
  
  // URL format: https://script.google.com/d/SCRIPT_ID/edit
  const urlMatch = input.match(/script\.google\.com\/d\/([a-zA-Z0-9_-]+)/);
  if (urlMatch) {
    return urlMatch[1];
  }
  
  // URL format: https://script.google.com/macros/d/SCRIPT_ID/edit
  const macrosMatch = input.match(/script\.google\.com\/macros\/d\/([a-zA-Z0-9_-]+)/);
  if (macrosMatch) {
    return macrosMatch[1];
  }
  
  // URL format with home: https://script.google.com/home/projects/SCRIPT_ID/edit
  const homeMatch = input.match(/script\.google\.com\/home\/projects\/([a-zA-Z0-9_-]+)/);
  if (homeMatch) {
    return homeMatch[1];
  }
  
  return null;
}

/**
 * Sanitize project name for use as folder name
 * @param {string} name - Project name
 * @returns {string} - Sanitized folder name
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
 * @param {string} dirPath - Directory path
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
 * Merge all code files in a directory into a single file
 * @param {string} projectDir - Directory containing the project files
 * @param {string} projectName - Name of the project for the output file
 * @returns {Promise<{success: boolean, outputFile: string, filesMerged: number}>}
 */
async function mergeProjectFiles(projectDir, projectName) {
  try {
    const files = fs.readdirSync(projectDir);
    const codeFiles = files
      .filter(f => CONFIG.mergeExtensions.includes(path.extname(f).toLowerCase()))
      .sort(); // Alphabetical order for consistency

    if (codeFiles.length === 0) {
      return {
        success: true,
        outputFile: null,
        filesMerged: 0,
        message: 'No code files found to merge'
      };
    }

    let mergedContent = '';
    const separator = '\n' + '='.repeat(80) + '\n';
    const timestamp = new Date().toISOString();

    // Header
    mergedContent += `/**\n`;
    mergedContent += ` * ClaspUI Merged File\n`;
    mergedContent += ` * Project: ${projectName}\n`;
    mergedContent += ` * Generated: ${timestamp}\n`;
    mergedContent += ` * Files Merged: ${codeFiles.length}\n`;
    mergedContent += ` * \n`;
    mergedContent += ` * File Order:\n`;
    codeFiles.forEach((f, i) => {
      mergedContent += ` *   ${i + 1}. ${f}\n`;
    });
    mergedContent += ` */\n`;
    mergedContent += separator;

    // Merge each file
    for (const file of codeFiles) {
      const filePath = path.join(projectDir, file);
      const content = fs.readFileSync(filePath, 'utf-8');

      mergedContent += `\n// ============================================================================\n`;
      mergedContent += `// FILE: ${file}\n`;
      mergedContent += `// ============================================================================\n\n`;
      mergedContent += content;
      mergedContent += '\n';
    }

    // Write merged file
    const sanitizedName = sanitizeFolderName(projectName);
    const outputFileName = `${sanitizedName}_MERGED.gs`;
    const outputPath = path.join(projectDir, outputFileName);

    fs.writeFileSync(outputPath, mergedContent, 'utf-8');

    return {
      success: true,
      outputFile: outputPath,
      outputFileName,
      filesMerged: codeFiles.length,
      filesIncluded: codeFiles
    };
  } catch (error) {
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Create project info file with metadata
 * @param {string} projectDir - Project directory
 * @param {object} projectInfo - Project information
 */
function createProjectInfoFile(projectDir, projectInfo) {
  const infoContent = {
    claspui: {
      version: '1.0.0',
      downloadedAt: new Date().toISOString()
    },
    project: projectInfo
  };

  fs.writeFileSync(
    path.join(projectDir, '.claspui-info.json'),
    JSON.stringify(infoContent, null, 2),
    'utf-8'
  );
}

/**
 * Download project using clasp clone with proper error handling
 * @param {string} projectId - Script ID
 * @param {string} projectDir - Target directory
 * @returns {Promise<{success: boolean, files: string[], error?: string}>}
 */
async function cloneProject(projectId, projectDir) {
  // Ensure directory exists and is empty
  if (fs.existsSync(projectDir)) {
    cleanDirectory(projectDir);
  } else {
    fs.mkdirSync(projectDir, { recursive: true });
  }

  try {
    // Method 1: Try clasp clone directly
    console.log(`[CLONE] Attempting clasp clone ${projectId} in ${projectDir}`);
    
    const cloneResult = await executeCommand(`clasp clone ${projectId}`, {
      cwd: projectDir,
      timeout: 120000
    });

    // Check if .clasp.json was created (indicates successful clone)
    const claspJsonPath = path.join(projectDir, '.clasp.json');
    if (fs.existsSync(claspJsonPath)) {
      console.log('[CLONE] .clasp.json found - clone successful');
      
      // Now pull to ensure we have all files
      try {
        await executeCommand('clasp pull', {
          cwd: projectDir,
          timeout: 120000
        });
        console.log('[CLONE] Pull completed');
      } catch (pullError) {
        console.log('[CLONE] Pull failed (may be okay):', pullError);
      }
      
      const files = fs.readdirSync(projectDir);
      const codeFiles = files.filter(f => 
        CONFIG.supportedExtensions.includes(path.extname(f).toLowerCase()) ||
        f.endsWith('.json')
      );
      
      return {
        success: true,
        files: files,
        codeFiles: codeFiles,
        stdout: cloneResult.stdout,
        stderr: cloneResult.stderr
      };
    }
    
    // If clone appeared to succeed but no .clasp.json, try manual approach
    console.log('[CLONE] No .clasp.json found, trying manual method...');
    
  } catch (cloneError) {
    console.log('[CLONE] Clone command failed:', cloneError);
  }

  // Method 2: Manual .clasp.json creation + pull
  try {
    console.log('[CLONE] Trying manual .clasp.json creation + pull');
    
    // Create .clasp.json manually
    const claspConfig = {
      scriptId: projectId,
      rootDir: projectDir
    };
    
    fs.writeFileSync(
      path.join(projectDir, '.clasp.json'),
      JSON.stringify(claspConfig, null, 2),
      'utf-8'
    );
    
    // Now try clasp pull
    const pullResult = await executeCommand('clasp pull', {
      cwd: projectDir,
      timeout: 120000
    });
    
    const files = fs.readdirSync(projectDir);
    const codeFiles = files.filter(f => 
      CONFIG.supportedExtensions.includes(path.extname(f).toLowerCase())
    );
    
    if (codeFiles.length > 0) {
      console.log(`[CLONE] Manual method successful - found ${codeFiles.length} code files`);
      return {
        success: true,
        files: files,
        codeFiles: codeFiles,
        method: 'manual',
        stdout: pullResult.stdout,
        stderr: pullResult.stderr
      };
    }
    
    // Check stderr for actual errors
    if (pullResult.stderr && pullResult.stderr.includes('Error')) {
      throw new Error(pullResult.stderr);
    }
    
    // If we got here with no files, something's wrong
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

// Check system status (clasp installed, login status)
ipcMain.handle('system:checkStatus', async () => {
  const claspStatus = await checkClaspInstalled();
  const loginStatus = await checkLoginStatus();

  console.log('[STATUS] Clasp:', claspStatus);
  console.log('[STATUS] Login:', loginStatus);

  return {
    clasp: claspStatus,
    login: loginStatus,
    backupDir: CONFIG.defaultBackupDir
  };
});

// Login to clasp
ipcMain.handle('clasp:login', async () => {
  console.log('[LOGIN] Starting login process...');
  
  try {
    // First, check if already logged in
    const currentStatus = await checkLoginStatus();
    if (currentStatus.loggedIn) {
      console.log('[LOGIN] Already logged in as:', currentStatus.email);
      return {
        success: true,
        message: `Already logged in as ${currentStatus.email}`,
        email: currentStatus.email,
        alreadyLoggedIn: true
      };
    }

    // Run clasp login and capture the auth URL
    return new Promise((resolve) => {
      console.log('[LOGIN] Spawning clasp login process...');
      
      let stdout = '';
      let stderr = '';
      let authUrl = null;
      let resolved = false;

      // Use exec instead of spawn for better Windows compatibility
      const loginProcess = exec('clasp login', {
        timeout: 180000, // 3 minutes timeout
        shell: true,
        windowsHide: true
      });

      loginProcess.stdout.on('data', (data) => {
        const chunk = data.toString();
        stdout += chunk;
        console.log('[LOGIN] stdout:', chunk);
        
        // Look for the auth URL in output
        const urlMatch = chunk.match(/(https:\/\/accounts\.google\.com\/[^\s]+)/);
        if (urlMatch && !authUrl) {
          authUrl = urlMatch[1];
          console.log('[LOGIN] Found auth URL:', authUrl);
          // Open the URL in the default browser
          shell.openExternal(authUrl);
        }
      });

      loginProcess.stderr.on('data', (data) => {
        const chunk = data.toString();
        stderr += chunk;
        console.log('[LOGIN] stderr:', chunk);
        
        // Also check stderr for auth URL (clasp sometimes outputs there)
        const urlMatch = chunk.match(/(https:\/\/accounts\.google\.com\/[^\s]+)/);
        if (urlMatch && !authUrl) {
          authUrl = urlMatch[1];
          console.log('[LOGIN] Found auth URL in stderr:', authUrl);
          shell.openExternal(authUrl);
        }
        
        // Check for success message
        if (chunk.includes('You are logged in') || chunk.includes('Logged in')) {
          console.log('[LOGIN] Detected successful login message');
        }
      });

      loginProcess.on('close', async (code) => {
        if (resolved) return;
        resolved = true;
        
        console.log('[LOGIN] Process closed with code:', code);
        console.log('[LOGIN] Final stdout:', stdout);
        console.log('[LOGIN] Final stderr:', stderr);

        // Wait a bit for the credentials file to be written
        await new Promise(r => setTimeout(r, 2000));

        // Check login status
        const loginStatus = await checkLoginStatus();
        console.log('[LOGIN] Post-login status:', loginStatus);

        if (loginStatus.loggedIn) {
          resolve({
            success: true,
            message: 'Login successful!',
            email: loginStatus.email,
            stdout,
            stderr
          });
        } else {
          // Even if status check fails, the user might have completed auth
          // Check the combined output for success indicators
          const combinedOutput = stdout + stderr;
          if (combinedOutput.includes('You are logged in') || combinedOutput.includes('Authorization successful')) {
            resolve({
              success: true,
              message: 'Login appears successful. Please refresh if needed.',
              email: 'Unknown',
              stdout,
              stderr
            });
          } else {
            resolve({
              success: false,
              message: 'Login may have failed. Please complete the authentication in your browser and try again.',
              authUrl: authUrl,
              stdout,
              stderr
            });
          }
        }
      });

      loginProcess.on('error', (error) => {
        if (resolved) return;
        resolved = true;
        
        console.log('[LOGIN] Process error:', error);
        resolve({
          success: false,
          error: error.message,
          stdout,
          stderr
        });
      });

      // Safety timeout - if nothing happens in 2 minutes, resolve with partial info
      setTimeout(async () => {
        if (resolved) return;
        resolved = true;
        
        console.log('[LOGIN] Timeout reached, checking status...');
        
        const loginStatus = await checkLoginStatus();
        
        resolve({
          success: loginStatus.loggedIn,
          message: loginStatus.loggedIn 
            ? 'Login successful!' 
            : 'Login timed out. If you completed the browser authentication, click Login again.',
          email: loginStatus.email,
          authUrl: authUrl,
          stdout,
          stderr,
          timedOut: true
        });
      }, 120000); // 2 minute timeout
    });
  } catch (error) {
    console.log('[LOGIN] Exception:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// Logout from clasp
ipcMain.handle('clasp:logout', async () => {
  try {
    console.log('[LOGOUT] Starting logout...');
    
    // Run clasp logout
    try {
      await executeCommand('clasp logout');
    } catch (e) {
      console.log('[LOGOUT] clasp logout command result:', e);
    }

    // Also remove the clasprc file to ensure clean logout
    if (fs.existsSync(CONFIG.clasprcPath)) {
      console.log('[LOGOUT] Removing .clasprc.json...');
      fs.unlinkSync(CONFIG.clasprcPath);
    }

    return {
      success: true,
      message: 'Logged out successfully'
    };
  } catch (error) {
    console.log('[LOGOUT] Error:', error);
    return {
      success: false,
      error: error.error || error.message
    };
  }
});

// List all projects
ipcMain.handle('clasp:listProjects', async () => {
  try {
    const result = await executeCommand('clasp list', { timeout: 60000 });
    const projects = parseClaspList(result.stdout);

    return {
      success: true,
      projects,
      count: projects.length,
      raw: result.stdout
    };
  } catch (error) {
    return {
      success: false,
      error: error.error || 'Failed to list projects. Are you logged in?',
      stderr: error.stderr
    };
  }
});

// Select backup directory
ipcMain.handle('dialog:selectDirectory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    title: 'Select Backup Directory',
    defaultPath: CONFIG.defaultBackupDir
  });

  if (result.canceled) {
    return { success: false, canceled: true };
  }

  return {
    success: true,
    path: result.filePaths[0]
  };
});

// Validate and extract script ID from input
ipcMain.handle('clasp:validateScriptId', async (event, input) => {
  const scriptId = extractScriptId(input);
  
  if (!scriptId) {
    return {
      success: false,
      error: 'Invalid script ID or URL format'
    };
  }
  
  return {
    success: true,
    scriptId: scriptId,
    url: `https://script.google.com/d/${scriptId}/edit`
  };
});

// Download and backup a project
ipcMain.handle('clasp:downloadProject', async (event, { projectId, projectName, backupDir }) => {
  const sanitizedName = sanitizeFolderName(projectName);
  const projectDir = path.join(backupDir, sanitizedName);
  const steps = [];

  console.log(`[DOWNLOAD] Starting download for ${projectName} (${projectId})`);
  console.log(`[DOWNLOAD] Target directory: ${projectDir}`);

  try {
    // Step 1: Prepare project directory
    steps.push({ step: 'Preparing directory', status: 'running' });
    event.sender.send('download:progress', { steps, current: 0 });

    // Clean or create directory
    if (fs.existsSync(projectDir)) {
      cleanDirectory(projectDir);
    } else {
      fs.mkdirSync(projectDir, { recursive: true });
    }

    steps[0].status = 'complete';
    event.sender.send('download:progress', { steps, current: 1 });

    // Step 2: Clone/Download the project
    steps.push({ step: 'Downloading project files', status: 'running' });
    event.sender.send('download:progress', { steps, current: 1 });

    const cloneResult = await cloneProject(projectId, projectDir);

    if (!cloneResult.success) {
      steps[1].status = 'error';
      event.sender.send('download:progress', { steps, error: true });
      
      return {
        success: false,
        error: cloneResult.error || 'Failed to download project files',
        projectDir,
        steps,
        debugInfo: {
          stdout: cloneResult.stdout,
          stderr: cloneResult.stderr,
          files: cloneResult.files
        }
      };
    }

    // Verify we actually got code files
    const codeFilesCount = cloneResult.codeFiles?.length || 0;
    console.log(`[DOWNLOAD] Downloaded ${codeFilesCount} code files`);

    if (codeFilesCount === 0) {
      steps[1].status = 'error';
      event.sender.send('download:progress', { steps, error: true });
      
      return {
        success: false,
        error: 'No code files were downloaded. The project may be empty or you may not have access.',
        projectDir,
        steps
      };
    }

    steps[1].status = 'complete';
    event.sender.send('download:progress', { steps, current: 2 });

    // Step 3: Merge files
    steps.push({ step: 'Merging code files', status: 'running' });
    event.sender.send('download:progress', { steps, current: 2 });

    const mergeResult = await mergeProjectFiles(projectDir, projectName);

    steps[2].status = 'complete';
    event.sender.send('download:progress', { steps, current: 3 });

    // Step 4: Create info file
    steps.push({ step: 'Finalizing', status: 'running' });
    event.sender.send('download:progress', { steps, current: 3 });

    createProjectInfoFile(projectDir, {
      id: projectId,
      name: projectName,
      originalName: projectName,
      filesDownloaded: cloneResult.files.length,
      codeFilesCount: codeFilesCount
    });

    steps[3].status = 'complete';
    event.sender.send('download:progress', { steps, current: 4 });

    // Get final list of files
    const downloadedFiles = fs.readdirSync(projectDir);

    return {
      success: true,
      projectDir,
      files: downloadedFiles,
      codeFiles: cloneResult.codeFiles,
      mergeResult,
      message: `Successfully downloaded "${projectName}" (${codeFilesCount} code files)`
    };

  } catch (error) {
    console.log('[DOWNLOAD] Error:', error);
    
    // Mark current step as failed
    const currentStep = steps.findIndex(s => s.status === 'running');
    if (currentStep >= 0) {
      steps[currentStep].status = 'error';
    }

    event.sender.send('download:progress', { steps, error: true });

    return {
      success: false,
      error: error.error || error.message,
      stderr: error.stderr,
      projectDir,
      steps
    };
  }
});

// Batch download multiple projects
ipcMain.handle('clasp:batchDownload', async (event, { projects, backupDir }) => {
  const results = [];

  for (let i = 0; i < projects.length; i++) {
    const project = projects[i];

    event.sender.send('batch:progress', {
      current: i,
      total: projects.length,
      projectName: project.name
    });

    try {
      // Call the download handler directly instead of through IPC
      const result = await downloadProjectInternal(event, {
        projectId: project.id,
        projectName: project.name,
        backupDir
      });

      results.push({
        project: project.name,
        ...result
      });
    } catch (error) {
      results.push({
        project: project.name,
        success: false,
        error: error.message
      });
    }
  }

  return {
    success: true,
    results,
    totalDownloaded: results.filter(r => r.success).length,
    totalFailed: results.filter(r => !r.success).length
  };
});

// Internal download function for batch processing
async function downloadProjectInternal(event, params) {
  // This is a copy of the download logic for batch use
  const { projectId, projectName, backupDir } = params;
  const sanitizedName = sanitizeFolderName(projectName);
  const projectDir = path.join(backupDir, sanitizedName);

  if (fs.existsSync(projectDir)) {
    cleanDirectory(projectDir);
  } else {
    fs.mkdirSync(projectDir, { recursive: true });
  }

  const cloneResult = await cloneProject(projectId, projectDir);
  
  if (!cloneResult.success) {
    return { success: false, error: cloneResult.error };
  }

  await mergeProjectFiles(projectDir, projectName);
  createProjectInfoFile(projectDir, { id: projectId, name: projectName });

  return {
    success: true,
    projectDir,
    files: fs.readdirSync(projectDir)
  };
}

// Open folder in system file explorer
ipcMain.handle('system:openFolder', async (event, folderPath) => {
  try {
    await shell.openPath(folderPath);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Open URL in default browser
ipcMain.handle('system:openExternal', async (event, url) => {
  try {
    await shell.openExternal(url);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Get app info
ipcMain.handle('app:getInfo', () => {
  return {
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    electronVersion: process.versions.electron,
    nodeVersion: process.versions.node
  };
});
