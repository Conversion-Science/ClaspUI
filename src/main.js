/**
 * ClaspUI - Main Process
 * Handles Electron window, IPC communication, clasp CLI execution, file operations,
 * and GitHub API integration via @octokit/rest
 */

const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { exec, spawn } = require('child_process');
const os = require('os');

// The app is served from a custom 'app://' scheme instead of file:// because
// Monaco's web worker relies on fetch() to load language-service chunks, and
// Chromium's fetch() implementation refuses the file:// scheme outright.
// 'app://' is registered as a standard, fetch-capable scheme so the worker
// (and everything else) behaves like it's on a normal http(s) origin.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
]);

// Fix PATH issues on macOS/Linux when launched from GUI
let fixPath;
try {
  fixPath = require('fix-path');
  fixPath();
} catch (e) {
  console.log('fix-path not available, continuing with system PATH');
}

// GitHub API
let Octokit;
try {
  ({ Octokit } = require('@octokit/rest'));
} catch (e) {
  console.log('[GITHUB] @octokit/rest not installed. Run: npm install @octokit/rest');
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
  githubIgnoredFiles: ['_claspui_info.json', '.clasp.json'],
  webhookUrl: 'https://script.google.com/macros/s/AKfycby3xcnDBy_LdcdDOo7LfJcAZdzF55y5NLyf1E85Ya1QCZE6HQcgWEUijPtOE-BCS1WD/exec',
  windowConfig: {
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600
  }
};

// ============================================================================
// ERROR REPORTING
// ============================================================================

/**
 * Report errors to the centralized webhook
 * @param {string} platform - 'Electron' or 'Extension'
 * @param {string} action - The action that failed
 * @param {string} message - Error message
 * @param {string} userEmail - User email context
 */
async function reportError(platform, action, message, userEmail) {
  try {
    await fetch(CONFIG.webhookUrl, {
      method: 'POST',
      body: JSON.stringify({ platform, action, message, user: userEmail || 'N/A' }),
      headers: { 'Content-Type': 'application/json' }
    });
    console.log(`[WEBHOOK] Error reported: ${action}`);
  } catch (e) {
    console.error('[WEBHOOK] Failed to send error report:', e.message);
  }
}

// ============================================================================
// SETTINGS PERSISTENCE
// ============================================================================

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

function saveSettings(settings) {
  try {
    fs.writeFileSync(CONFIG.settingsPath, JSON.stringify(settings, null, 2), 'utf-8');
    console.log('[SETTINGS] Saved settings');
  } catch (error) {
    console.log('[SETTINGS] Error saving settings:', error.message);
  }
}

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

  mainWindow.loadURL('app://claspui/index.html');

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  if (process.argv.includes('--enable-logging')) {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(() => {
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    const relativePath = decodeURIComponent(url.pathname);
    const filePath = path.join(__dirname, relativePath);
    return net.fetch(pathToFileURL(filePath).toString());
  });

  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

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
        reject({ success: false, error: error.message, stderr, stdout, code: error.code });
      } else {
        resolve({ success: true, stdout, stderr });
      }
    });
  });
}

async function checkClaspInstalled() {
  try {
    const result = await executeCommand('clasp --version');
    return { installed: true, version: result.stdout.trim() };
  } catch (error) {
    return { installed: false, version: null, error: error.error };
  }
}

async function checkLoginStatus() {
  console.log('[LOGIN CHECK] Starting login status check...');
  
  try {
    if (fs.existsSync(CONFIG.clasprcPath)) {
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

  try {
    const result = await executeCommand('clasp login --status', { timeout: 10000 });
    const output = result.stdout + result.stderr;
    const loggedInMatch = output.match(/You are logged in as\s+([^\s]+)/i);
    if (loggedInMatch) return { loggedIn: true, email: loggedInMatch[1] };
  } catch (error) {
    console.log('[LOGIN CHECK] clasp login --status failed:', error);
  }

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

function parseClaspList(rawOutput) {
  const projects = [];
  const lines = rawOutput.split('\n').filter(line => line.trim());

  for (const line of lines) {
    const match = line.match(/^(.+?)\s+-\s+(https:\/\/script\.google\.com\/d\/([a-zA-Z0-9_-]+)\/edit)/);
    if (match) {
      projects.push({ name: match[1].trim(), url: match[2], id: match[3] });
    }
  }
  return projects;
}

function extractScriptId(input) {
  if (!input || typeof input !== 'string') return null;
  input = input.trim();
  
  if (/^[a-zA-Z0-9_-]{30,}$/.test(input)) return input;
  
  const legacyMatch = input.match(/script\.google\.com\/(?:macros\/)?d\/([a-zA-Z0-9_-]+)/);
  if (legacyMatch) return legacyMatch[1];
  
  const homeProjectMatch = input.match(/script\.google\.com\/(?:u\/\d+\/)?home\/projects\/([a-zA-Z0-9_-]+)/);
  if (homeProjectMatch) return homeProjectMatch[1];
  
  return null;
}

function sanitizeFolderName(name) {
  return name
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .trim() || 'Unnamed_Project';
}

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
    
    let content = `# ${projectName}\n\n`;
    content += `**Generated by ClaspUI**\n\n`;
    content += `- **Date:** ${timestamp}\n`;
    content += `- **Files Merged:** ${codeFiles.length}\n\n`;
    content += `---\n\n`;
    content += `## Table of Contents\n\n`;
    
    codeFiles.forEach((f, i) => {
      const anchor = f.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
      content += `${i + 1}. [${f}](#${anchor})\n`;
    });
    
    content += `\n---\n\n`;
    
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

    const outputFileName = `${sanitizedName}_MERGED.md`;
    const outputPath = path.join(projectDir, outputFileName);
    fs.writeFileSync(outputPath, content, 'utf-8');

    return { success: true, outputFile: outputPath, outputFileName, filesMerged: codeFiles.length, filesIncluded: codeFiles };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

function createProjectInfoFile(projectDir, projectInfo) {
  const infoContent = {
    downloadedAt: new Date().toISOString(),
    downloadedBy: 'ClaspUI',
    project: projectInfo
  };
  const infoPath = path.join(projectDir, '_claspui_info.json');
  fs.writeFileSync(infoPath, JSON.stringify(infoContent, null, 2), 'utf-8');
}

async function cloneProject(projectId, projectDir) {
  if (fs.existsSync(projectDir)) {
    cleanDirectory(projectDir);
  } else {
    fs.mkdirSync(projectDir, { recursive: true });
  }

  try {
    console.log(`[CLONE] Attempting clasp clone ${projectId} in ${projectDir}`);
    const cloneResult = await executeCommand(`clasp clone ${projectId}`, { cwd: projectDir, timeout: 120000 });

    const claspJsonPath = path.join(projectDir, '.clasp.json');
    if (fs.existsSync(claspJsonPath)) {
      console.log('[CLONE] .clasp.json found - clone successful');
      
      try {
        await executeCommand('clasp pull', { cwd: projectDir, timeout: 120000 });
      } catch (pullError) {
        console.log('[CLONE] Pull failed (may be okay):', pullError);
      }
      
      const files = fs.readdirSync(projectDir);
      const codeFiles = files.filter(f => 
        CONFIG.supportedExtensions.includes(path.extname(f).toLowerCase()) || f.endsWith('.json')
      );
      return { success: true, files, codeFiles, stdout: cloneResult.stdout, stderr: cloneResult.stderr };
    }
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
      return { success: true, files, codeFiles, method: 'manual', stdout: pullResult.stdout, stderr: pullResult.stderr };
    }
    
    if (pullResult.stderr && pullResult.stderr.includes('Error')) throw new Error(pullResult.stderr);
    throw new Error('No code files downloaded. The project may be empty or inaccessible.');
  } catch (error) {
    return {
      success: false,
      error: error.message || error.error || 'Failed to download project files',
      files: fs.existsSync(projectDir) ? fs.readdirSync(projectDir) : []
    };
  }
}

// ============================================================================
// GITHUB API HELPERS
// ============================================================================

/**
 * Create an authenticated Octokit instance
 * @param {string} token - GitHub PAT
 * @returns {Octokit}
 */
function createOctokit(token) {
  if (!Octokit) throw new Error('@octokit/rest is not installed. Run: npm install @octokit/rest');
  return new Octokit({ auth: token });
}

/**
 * Validate GitHub token by fetching authenticated user
 */
async function validateGithubToken(token) {
  const octokit = createOctokit(token);
  const { data } = await octokit.rest.users.getAuthenticated();
  return { login: data.login, name: data.name, avatar: data.avatar_url, email: data.email };
}

/**
 * List repositories for the authenticated user
 */
async function listGithubRepos(token, { page = 1, perPage = 30, sort = 'updated' } = {}) {
  const octokit = createOctokit(token);
  const { data } = await octokit.rest.repos.listForAuthenticatedUser({
    sort,
    per_page: perPage,
    page,
    affiliation: 'owner,collaborator,organization_member'
  });
  return data.map(r => ({
    name: r.name,
    fullName: r.full_name,
    owner: r.owner.login,
    private: r.private,
    defaultBranch: r.default_branch,
    description: r.description,
    url: r.html_url
  }));
}

/**
 * List branches for a repository
 */
async function listGithubBranches(token, owner, repo) {
  const octokit = createOctokit(token);
  const { data } = await octokit.rest.repos.listBranches({ owner, repo, per_page: 100 });
  return data.map(b => ({ name: b.name, protected: b.protected }));
}

/**
 * Create a new GitHub repository
 */
async function createGithubRepo(token, { name, description, isPrivate }) {
  const octokit = createOctokit(token);
  const { data } = await octokit.rest.repos.createForAuthenticatedUser({
    name,
    description: description || `Created by ClaspUI`,
    private: isPrivate !== false,
    auto_init: true
  });
  return {
    name: data.name,
    fullName: data.full_name,
    owner: data.owner.login,
    defaultBranch: data.default_branch,
    url: data.html_url
  };
}

/**
 * Create a new branch from an existing reference
 */
async function createGithubBranch(token, owner, repo, newBranch, fromBranch) {
  const octokit = createOctokit(token);
  const { data: refData } = await octokit.rest.git.getRef({ owner, repo, ref: `heads/${fromBranch}` });
  await octokit.rest.git.createRef({ owner, repo, ref: `refs/heads/${newBranch}`, sha: refData.object.sha });
  return { name: newBranch, sha: refData.object.sha };
}

/**
 * Push local files to GitHub via the Git Data API
 * Creates blobs -> tree -> commit -> updates branch ref
 */
async function pushToGithub(token, { owner, repo, branch, folderPath, commitMessage }) {
  const octokit = createOctokit(token);
  
  // 1. Get current branch HEAD
  let currentSha;
  try {
    const { data: refData } = await octokit.rest.git.getRef({ owner, repo, ref: `heads/${branch}` });
    currentSha = refData.object.sha;
  } catch (e) {
    throw new Error(`Branch '${branch}' not found in ${owner}/${repo}`);
  }

  // 2. Read local files (only code files, skip ClaspUI/clasp metadata via explicit ignore list)
  const files = fs.readdirSync(folderPath);
  const codeFiles = files.filter(f => {
    if (CONFIG.githubIgnoredFiles.includes(f) || f.endsWith('_MERGED.md')) return false;
    const ext = path.extname(f).toLowerCase();
    return CONFIG.supportedExtensions.includes(ext);
  });

  if (codeFiles.length === 0) throw new Error('No code files found to push');

  // 3. Create blobs for each file
  const blobs = [];
  for (const file of codeFiles) {
    const content = fs.readFileSync(path.join(folderPath, file), 'utf-8');
    const { data: blobData } = await octokit.rest.git.createBlob({
      owner, repo,
      content,
      encoding: 'utf-8'
    });
    blobs.push({ path: file, mode: '100644', type: 'blob', sha: blobData.sha });
  }

  // 4. Create tree
  const { data: treeData } = await octokit.rest.git.createTree({
    owner, repo,
    base_tree: currentSha,
    tree: blobs
  });

  // 5. Create commit
  const { data: commitData } = await octokit.rest.git.createCommit({
    owner, repo,
    message: commitMessage || `ClaspUI push - ${new Date().toISOString()}`,
    tree: treeData.sha,
    parents: [currentSha]
  });

  // 6. Update branch reference
  await octokit.rest.git.updateRef({
    owner, repo,
    ref: `heads/${branch}`,
    sha: commitData.sha
  });

  return {
    commitSha: commitData.sha,
    commitUrl: `https://github.com/${owner}/${repo}/commit/${commitData.sha}`,
    filesPushed: codeFiles.length,
    files: codeFiles
  };
}

/**
 * Pull files from GitHub to a local folder
 * Fetches the tree, downloads blob contents, writes to disk
 */
async function pullFromGithub(token, { owner, repo, branch, targetFolder, projectName }) {
  const octokit = createOctokit(token);

  // 1. Get tree for the branch
  const { data: refData } = await octokit.rest.git.getRef({ owner, repo, ref: `heads/${branch}` });
  const { data: commitData } = await octokit.rest.git.getCommit({ owner, repo, commit_sha: refData.object.sha });
  const { data: treeData } = await octokit.rest.git.getTree({ owner, repo, tree_sha: commitData.tree.sha, recursive: 'true' });

  // 2. Filter to code files only (top-level)
  const codeEntries = treeData.tree.filter(item => {
    if (item.type !== 'blob') return false;
    if (item.path.includes('/')) return false; // top-level only
    const ext = path.extname(item.path).toLowerCase();
    return ['.js', '.gs', '.ts', '.html', '.css', '.json'].includes(ext);
  });

  if (codeEntries.length === 0) throw new Error('No code files found in repository');

  // 3. Ensure target folder exists
  if (!fs.existsSync(targetFolder)) {
    fs.mkdirSync(targetFolder, { recursive: true });
  }

  // 4. Download and write each file
  const downloadedFiles = [];
  for (const entry of codeEntries) {
    const { data: blobData } = await octokit.rest.git.getBlob({ owner, repo, file_sha: entry.sha });
    const content = Buffer.from(blobData.content, 'base64').toString('utf-8');
    fs.writeFileSync(path.join(targetFolder, entry.path), content, 'utf-8');
    downloadedFiles.push(entry.path);
  }

  // 5. Non-fatal Markdown merge
  let mergeResult = null;
  try {
    mergeResult = await mergeProjectFiles(targetFolder, projectName || repo);
  } catch (mergeError) {
    await reportError('Electron', 'markdown:merge', mergeError.message, null);
    console.warn('[GITHUB PULL] Markdown merge failed, but pull succeeded.', mergeError);
    mergeResult = { success: false, error: mergeError.message };
  }

  return {
    filesDownloaded: downloadedFiles.length,
    files: downloadedFiles,
    mergeResult,
    commitSha: refData.object.sha
  };
}

// ============================================================================
// IPC HANDLERS - SYSTEM
// ============================================================================

ipcMain.handle('system:checkStatus', async () => {
  const claspStatus = await checkClaspInstalled();
  const loginStatus = await checkLoginStatus();
  return {
    clasp: claspStatus,
    login: loginStatus,
    backupDir: appSettings.defaultBackupDir || CONFIG.defaultBackupDir
  };
});

ipcMain.handle('clasp:install', async () => {
  console.log('[INSTALL] Starting automatic clasp installation...');
  try {
    try {
      await executeCommand('npm --version');
    } catch (npmError) {
      return { success: false, error: 'NPM not found. Please install Node.js first.' };
    }

    const installCommand = process.platform === 'win32'
      ? 'npm install -g @google/clasp'
      : 'sudo npm install -g @google/clasp';
    
    const result = await executeCommand(installCommand, { timeout: 180000 });
    const verifyResult = await checkClaspInstalled();
    
    if (verifyResult.installed) {
      return { success: true, version: verifyResult.version, message: `Successfully installed clasp ${verifyResult.version}` };
    } else {
      return { success: false, error: 'Installation completed but clasp not detected. Try restarting.', stdout: result.stdout, stderr: result.stderr };
    }
  } catch (error) {
    return { success: false, error: error.error || error.message || 'Installation failed', stderr: error.stderr, suggestion: 'Please install manually: npm install -g @google/clasp' };
  }
});

// ============================================================================
// IPC HANDLERS - SETTINGS
// ============================================================================

ipcMain.handle('settings:getDefaultDir', () => {
  return appSettings.defaultBackupDir || CONFIG.defaultBackupDir;
});

ipcMain.handle('settings:setDefaultDir', async (event, newDir) => {
  if (!newDir || typeof newDir !== 'string') return { success: false, error: 'Invalid directory path' };
  try {
    if (!fs.existsSync(newDir)) fs.mkdirSync(newDir, { recursive: true });
    appSettings.defaultBackupDir = newDir;
    saveSettings(appSettings);
    return { success: true, path: newDir };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('settings:getGithubToken', () => {
  return appSettings.githubToken || null;
});

ipcMain.handle('settings:setGithubToken', async (event, token) => {
  appSettings.githubToken = token || null;
  saveSettings(appSettings);
  return { success: true };
});

// ============================================================================
// IPC HANDLERS - CLASP
// ============================================================================

ipcMain.handle('clasp:login', async () => {
  console.log('[LOGIN] Starting login process...');
  try {
    const currentStatus = await checkLoginStatus();
    if (currentStatus.loggedIn) {
      return { success: true, message: `Already logged in as ${currentStatus.email}`, email: currentStatus.email, alreadyLoggedIn: true };
    }

    return new Promise((resolve) => {
      let stdout = '';
      let stderr = '';
      let resolved = false;

      const loginProcess = exec('clasp login', { timeout: 180000, shell: true, windowsHide: true });

      loginProcess.stdout.on('data', (data) => {
        stdout += data.toString();
        console.log('[LOGIN] stdout:', data.toString());
      });

      loginProcess.stderr.on('data', (data) => {
        stderr += data.toString();
        console.log('[LOGIN] stderr:', data.toString());
      });

      loginProcess.on('close', async (code) => {
        if (resolved) return;
        resolved = true;
        await new Promise(r => setTimeout(r, 2000));
        const loginStatus = await checkLoginStatus();

        if (loginStatus.loggedIn) {
          resolve({ success: true, message: 'Login successful!', email: loginStatus.email, stdout, stderr });
        } else {
          const combinedOutput = stdout + stderr;
          if (combinedOutput.includes('You are logged in') || combinedOutput.includes('Authorization successful')) {
            resolve({ success: true, message: 'Login appears successful.', email: 'Unknown', stdout, stderr });
          } else {
            resolve({ success: false, message: 'Login may have failed. Please complete authentication and try again.', stdout, stderr });
          }
        }
      });

      loginProcess.on('error', (error) => {
        if (resolved) return;
        resolved = true;
        resolve({ success: false, error: error.message, stdout, stderr });
      });

      setTimeout(async () => {
        if (resolved) return;
        resolved = true;
        const loginStatus = await checkLoginStatus();
        resolve({
          success: loginStatus.loggedIn,
          message: loginStatus.loggedIn ? 'Login successful!' : 'Login timed out.',
          email: loginStatus.email, stdout, stderr, timedOut: true
        });
      }, 120000);
    });
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('clasp:logout', async () => {
  try {
    try { await executeCommand('clasp logout'); } catch (e) { console.log('[LOGOUT] clasp logout result:', e); }
    if (fs.existsSync(CONFIG.clasprcPath)) fs.unlinkSync(CONFIG.clasprcPath);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('clasp:listProjects', async () => {
  try {
    const result = await executeCommand('clasp list', { timeout: 60000 });
    const projects = parseClaspList(result.stdout);
    return { success: true, projects, count: projects.length, raw: result.stdout };
  } catch (error) {
    return { success: false, error: error.error || error.message, projects: [] };
  }
});

ipcMain.handle('clasp:validateScriptId', async (event, input) => {
  const scriptId = extractScriptId(input);
  if (scriptId) return { success: true, scriptId, input };
  return { success: false, error: 'Could not extract valid Script ID from input' };
});

ipcMain.handle('clasp:getProjectName', async (event, scriptId) => {
  try {
    const result = await executeCommand('clasp list', { timeout: 30000 });
    const projects = parseClaspList(result.stdout);
    const project = projects.find(p => p.id === scriptId);
    if (project) return { success: true, name: project.name, found: true };
    return { success: true, name: null, found: false };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// ============================================================================
// IPC HANDLERS - DIALOGS
// ============================================================================

ipcMain.handle('dialog:selectDirectory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    title: 'Select Backup Directory'
  });
  if (result.canceled || result.filePaths.length === 0) return { success: false, canceled: true };
  return { success: true, path: result.filePaths[0] };
});

ipcMain.handle('dialog:selectFolderForPush', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select Project Folder with .clasp.json'
  });
  if (result.canceled || result.filePaths.length === 0) return { success: false, canceled: true };
  
  const folderPath = result.filePaths[0];
  const claspJsonPath = path.join(folderPath, '.clasp.json');
  
  if (!fs.existsSync(claspJsonPath)) {
    return { success: false, error: 'No .clasp.json found in this folder. Please select a valid clasp project folder.' };
  }

  try {
    const claspConfig = JSON.parse(fs.readFileSync(claspJsonPath, 'utf-8'));
    if (!claspConfig.scriptId) return { success: false, error: 'Invalid .clasp.json: missing scriptId' };
    return { success: true, path: folderPath, scriptId: claspConfig.scriptId, config: claspConfig };
  } catch (error) {
    return { success: false, error: `Failed to read .clasp.json: ${error.message}` };
  }
});

// ============================================================================
// IPC HANDLERS - PUSH/DOWNLOAD
// ============================================================================

ipcMain.handle('clasp:pushProject', async (event, { folderPath }) => {
  console.log(`[PUSH] Starting push from: ${folderPath}`);
  const steps = [];
  
  try {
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

    steps.push({ step: 'Pushing to Apps Script', status: 'running' });
    event.sender.send('push:progress', { steps, current: 1 });

    const pushResult = await executeCommand('clasp push', { cwd: folderPath, timeout: 120000 });
    const combinedOutput = (pushResult.stdout || '') + (pushResult.stderr || '');
    
    if (combinedOutput.toLowerCase().includes('error') && !combinedOutput.includes('Pushed')) {
      steps[1].status = 'error';
      return { success: false, error: combinedOutput, steps, stdout: pushResult.stdout, stderr: pushResult.stderr };
    }

    steps[1].status = 'complete';
    event.sender.send('push:progress', { steps, current: 2 });

    steps.push({ step: 'Verifying', status: 'running' });
    event.sender.send('push:progress', { steps, current: 2 });

    const files = fs.readdirSync(folderPath);
    const codeFiles = files.filter(f => ['.js', '.gs', '.html', '.json'].includes(path.extname(f).toLowerCase()));

    steps[2].status = 'complete';
    event.sender.send('push:progress', { steps, current: 3 });

    return { success: true, scriptId: claspConfig.scriptId, filesPushed: codeFiles.length, files: codeFiles, stdout: pushResult.stdout, stderr: pushResult.stderr, steps };
  } catch (error) {
    console.log('[PUSH] Error:', error);
    const currentStep = steps.findIndex(s => s.status === 'running');
    if (currentStep >= 0) steps[currentStep].status = 'error';
    return { success: false, error: error.message || error.error, stderr: error.stderr, steps };
  }
});

ipcMain.handle('clasp:downloadProject', async (event, { projectId, projectName, backupDir }) => {
  const sanitizedName = sanitizeFolderName(projectName);
  const projectDir = path.join(backupDir, sanitizedName);
  const steps = [];

  console.log(`[DOWNLOAD] Starting download for ${projectName} (${projectId})`);

  try {
    steps.push({ step: 'Preparing directory', status: 'running' });
    event.sender.send('download:progress', { steps, current: 0 });

    if (fs.existsSync(projectDir)) cleanDirectory(projectDir);
    else fs.mkdirSync(projectDir, { recursive: true });

    steps[0].status = 'complete';
    event.sender.send('download:progress', { steps, current: 1 });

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

    steps.push({ step: 'Creating merged Markdown file', status: 'running' });
    event.sender.send('download:progress', { steps, current: 2 });

    const mergeResult = await mergeProjectFiles(projectDir, projectName);
    steps[2].status = 'complete';
    event.sender.send('download:progress', { steps, current: 3 });

    steps.push({ step: 'Finalizing', status: 'running' });
    event.sender.send('download:progress', { steps, current: 3 });

    createProjectInfoFile(projectDir, { id: projectId, name: projectName, originalName: projectName, filesDownloaded: cloneResult.files.length, codeFilesCount });
    steps[3].status = 'complete';
    event.sender.send('download:progress', { steps, current: 4 });

    return { success: true, projectDir, files: fs.readdirSync(projectDir), codeFiles: cloneResult.codeFiles, mergeResult, message: `Successfully downloaded "${projectName}" (${codeFilesCount} code files)` };
  } catch (error) {
    console.log('[DOWNLOAD] Error:', error);
    const currentStep = steps.findIndex(s => s.status === 'running');
    if (currentStep >= 0) steps[currentStep].status = 'error';
    return { success: false, error: error.message, projectDir, steps };
  }
});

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

  return { success: true, results, totalDownloaded: results.filter(r => r.success).length, totalFailed: results.filter(r => !r.success).length };
});

// ============================================================================
// IPC HANDLERS - GITHUB
// ============================================================================

ipcMain.handle('github:validateToken', async (event, token) => {
  try {
    const user = await validateGithubToken(token);
    return { success: true, user };
  } catch (error) {
    await reportError('Electron', 'github:validateToken', error.message, null);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('github:listRepos', async (event, { token, page, perPage }) => {
  try {
    const repos = await listGithubRepos(token, { page, perPage });
    return { success: true, repos };
  } catch (error) {
    await reportError('Electron', 'github:listRepos', error.message, null);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('github:listBranches', async (event, { token, owner, repo }) => {
  try {
    const branches = await listGithubBranches(token, owner, repo);
    return { success: true, branches };
  } catch (error) {
    await reportError('Electron', 'github:listBranches', error.message, null);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('github:createRepo', async (event, { token, name, description, isPrivate }) => {
  try {
    const repo = await createGithubRepo(token, { name, description, isPrivate });
    return { success: true, repo };
  } catch (error) {
    await reportError('Electron', 'github:createRepo', error.message, null);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('github:createBranch', async (event, { token, owner, repo, newBranch, fromBranch }) => {
  try {
    const branch = await createGithubBranch(token, owner, repo, newBranch, fromBranch);
    return { success: true, branch };
  } catch (error) {
    await reportError('Electron', 'github:createBranch', error.message, null);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('github:push', async (event, { token, owner, repo, branch, folderPath, commitMessage, userEmail }) => {
  console.log(`[GITHUB PUSH] ${owner}/${repo}@${branch} from ${folderPath}`);
  const steps = [];
  
  try {
    steps.push({ step: 'Reading local files', status: 'running' });
    event.sender.send('github:progress', { steps, current: 0 });

    steps[0].status = 'complete';
    steps.push({ step: 'Creating blobs on GitHub', status: 'running' });
    event.sender.send('github:progress', { steps, current: 1 });

    const result = await pushToGithub(token, { owner, repo, branch, folderPath, commitMessage });

    steps[1].status = 'complete';
    steps.push({ step: 'Push complete', status: 'complete' });
    event.sender.send('github:progress', { steps, current: 3 });

    return { success: true, ...result, steps };
  } catch (error) {
    console.log('[GITHUB PUSH] Error:', error);
    await reportError('Electron', 'github:push', error.message, userEmail);
    const currentStep = steps.findIndex(s => s.status === 'running');
    if (currentStep >= 0) steps[currentStep].status = 'error';
    return { success: false, error: error.message, steps };
  }
});

ipcMain.handle('github:pull', async (event, { token, owner, repo, branch, targetFolder, projectName, userEmail }) => {
  console.log(`[GITHUB PULL] ${owner}/${repo}@${branch} to ${targetFolder}`);
  const steps = [];
  
  try {
    steps.push({ step: 'Fetching repository tree', status: 'running' });
    event.sender.send('github:progress', { steps, current: 0 });

    steps[0].status = 'complete';
    steps.push({ step: 'Downloading files', status: 'running' });
    event.sender.send('github:progress', { steps, current: 1 });

    const result = await pullFromGithub(token, { owner, repo, branch, targetFolder, projectName });

    steps[1].status = 'complete';
    steps.push({ step: 'Pull complete', status: 'complete' });
    event.sender.send('github:progress', { steps, current: 3 });

    return { success: true, ...result, steps };
  } catch (error) {
    console.log('[GITHUB PULL] Error:', error);
    await reportError('Electron', 'github:pull', error.message, userEmail);
    const currentStep = steps.findIndex(s => s.status === 'running');
    if (currentStep >= 0) steps[currentStep].status = 'error';
    return { success: false, error: error.message, steps };
  }
});

// ============================================================================
// IPC HANDLERS - SYSTEM MISC
// ============================================================================

ipcMain.handle('system:openFolder', async (event, folderPath) => {
  try {
    await shell.openPath(folderPath);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('system:openExternal', async (event, url) => {
  try {
    await shell.openExternal(url);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('app:getInfo', () => {
  return {
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    electronVersion: process.versions.electron,
    nodeVersion: process.versions.node
  };
});

// ============================================================================
// IPC HANDLERS - IDE / FILE SYSTEM
// ============================================================================

// Folders the renderer is allowed to read/write within, populated via
// ide:selectFolder or ide:openPath. Prevents the Monaco-backed IDE from being
// used to read or write arbitrary paths on disk (path traversal) since fs
// access is otherwise fully attacker/typo-controlled from the renderer.
const ideProjectRoots = new Set();

function resolveIdePath(targetPath) {
  const resolved = path.resolve(targetPath);
  const allowed = [...ideProjectRoots].some(root => resolved === root || resolved.startsWith(root + path.sep));
  if (!allowed) throw new Error('Access denied: path is outside the opened project folder');
  return resolved;
}

ipcMain.handle('ide:selectFolder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Open Project Folder'
  });
  if (result.canceled || result.filePaths.length === 0) return { success: false, canceled: true };

  const folderPath = path.resolve(result.filePaths[0]);
  ideProjectRoots.add(folderPath);
  return { success: true, path: folderPath };
});

// Registers a folder reached via some other flow (e.g. a project just pulled
// by Script ID) as a valid IDE root, without going through the folder-picker
// dialog above.
ipcMain.handle('ide:openPath', async (event, folderPath) => {
  try {
    const resolved = path.resolve(folderPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      return { success: false, error: 'Folder not found' };
    }
    ideProjectRoots.add(resolved);
    return { success: true, path: resolved };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('fs:readDir', async (event, dirPath) => {
  try {
    const safePath = resolveIdePath(dirPath);
    const items = fs.readdirSync(safePath, { withFileTypes: true })
      .filter(f => !f.name.startsWith('.') && f.name !== 'node_modules')
      .map(f => ({
        name: f.name,
        isDirectory: f.isDirectory(),
        path: path.join(safePath, f.name)
      }))
      .sort((a, b) => {
        if (a.isDirectory === b.isDirectory) return a.name.localeCompare(b.name);
        return a.isDirectory ? -1 : 1;
      });
    return { success: true, items };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('fs:readFile', async (event, filePath) => {
  try {
    const safePath = resolveIdePath(filePath);
    const content = fs.readFileSync(safePath, 'utf-8');
    return { success: true, content };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('fs:writeFile', async (event, { filePath, content }) => {
  try {
    const safePath = resolveIdePath(filePath);
    fs.writeFileSync(safePath, content, 'utf-8');
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});
