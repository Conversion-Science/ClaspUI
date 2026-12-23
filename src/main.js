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
let claspMajorVersion;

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
      sandbox: true
    },
    backgroundColor: '#0f1419',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    frame: process.platform !== 'darwin',
    show: false,
    icon: path.join(__dirname, 'brand', 'icon.png')
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, destination) => {
    if (destination !== 'app://claspui/index.html') event.preventDefault();
  });
  mainWindow.loadURL('app://claspui/index.html');

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  if (process.argv.includes('--enable-logging')) {
    mainWindow.webContents.openDevTools();
  }
}

app.whenReady().then(async () => {
  if (process.platform !== 'win32') {
    try {
      const { default: fixPath } = await import('fix-path');
      fixPath();
    } catch (error) {
      console.warn('Could not load the shell PATH:', error.message);
    }
  }
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    const relativePath = decodeURIComponent(url.pathname);
    const filePath = path.resolve(__dirname, '.' + relativePath);
    if (url.hostname !== 'claspui' || !filePath.startsWith(__dirname + path.sep)) {
      return new Response('Not found', { status: 404 });
    }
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
      if (!options.quiet) {
        console.log(`[EXEC] stdout: ${stdout}`);
        console.log(`[EXEC] stderr: ${stderr}`);
      }
      
      if (error) {
        console.log(`[EXEC] Error: ${error.message}`);
        reject({ success: false, error: error.message, stderr, stdout, code: error.code, killed: error.killed });
      } else {
        resolve({ success: true, stdout, stderr });
      }
    });
  });
}

async function checkClaspInstalled() {
  try {
    const result = await executeCommand('clasp --version', { timeout: 10000, quiet: true });
    const version = result.stdout.trim();
    claspMajorVersion = Number.parseInt(version, 10);
    return { installed: true, version };
  } catch (error) {
    return { installed: false, version: null, error: error.error };
  }
}

async function checkLoginStatus(version) {
  if (Number.parseInt(version, 10) >= 3) {
    try {
      const { stdout } = await executeCommand('clasp show-authorized-user --json', { timeout: 15000, quiet: true });
      const status = JSON.parse(stdout);
      return { loggedIn: status.loggedIn === true, email: status.loggedIn ? status.email || 'Authenticated' : null };
    } catch {
      return { loggedIn: false, email: null };
    }
  }

  try {
    const { stdout, stderr } = await executeCommand('clasp login --status', { timeout: 15000, quiet: true });
    const email = (stdout + stderr).match(/You are logged in as\s+(\S+)/i)?.[1];
    return { loggedIn: Boolean(email), email: email || null };
  } catch {
    return { loggedIn: false, email: null };
  }
}

async function listClaspProjects(timeout) {
  const majorVersion = claspMajorVersion ?? Number.parseInt((await checkClaspInstalled()).version, 10);
  const json = majorVersion >= 3;
  const { stdout } = await executeCommand(json ? 'clasp list --json' : 'clasp list', { timeout, quiet: true });
  const projects = json ? JSON.parse(stdout).map(({ id, name }) => ({
    id, name, url: 'https://script.google.com/d/' + id + '/edit'
  })) : parseClaspList(stdout);
  return { projects, stdout };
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
  if (typeof projectId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(projectId)) {
    throw new Error('Invalid Apps Script project ID.');
  }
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
  const loginStatus = claspStatus.installed
    ? await checkLoginStatus(claspStatus.version)
    : { loggedIn: false, email: null };
  return {
    clasp: claspStatus,
    login: loginStatus,
    backupDir: appSettings.defaultBackupDir || CONFIG.defaultBackupDir
  };
});

let setupOperation;

async function runSetup(event, operation, work) {
  if (setupOperation) return { success: false, error: 'Another setup action is still running.' };
  setupOperation = operation;
  const report = message => {
    if (!event.sender.isDestroyed()) event.sender.send('setup:progress', { operation, message });
  };
  try {
    return await work(report);
  } finally {
    setupOperation = undefined;
  }
}

ipcMain.handle('clasp:install', event => runSetup(event, 'install', async report => {
  report('Checking Node.js and npm...');
  try {
    const { stdout } = await executeCommand('node --version', { timeout: 10000, quiet: true });
    if (Number.parseInt(stdout.trim().replace(/^v/, ''), 10) < 20) {
      return { success: false, error: 'Install Node.js 20 or newer, restart ClaspUI, and try again.' };
    }
    await executeCommand('npm --version', { timeout: 10000, quiet: true });
  } catch {
    return { success: false, error: 'Node.js or npm was not found. Install Node.js, restart ClaspUI, and try again.' };
  }

  try {
    report('Installing clasp with npm...');
    await executeCommand('npm install -g @google/clasp@3', { timeout: 180000, quiet: true });
    report('Verifying the installed clasp version...');
    const clasp = await checkClaspInstalled();
    if (clasp.installed) return { success: true, version: clasp.version };
    return { success: false, error: 'npm finished. Restart ClaspUI so it can pick up the updated PATH, then check again.' };
  } catch (error) {
    const detail = error.stderr || '';
    if (error.killed) return { success: false, error: 'Installation timed out. Check your network and try again.' };
    if (/EACCES|EPERM/i.test(detail)) {
      return { success: false, error: 'npm cannot write to its global install directory. Use the manual guide to set a user-writable npm prefix, then check again.' };
    }
    return { success: false, error: detail.trim().split('\n').slice(0, 3).join('\n') || error.error || 'npm could not install clasp.' };
  }
}));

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

ipcMain.handle('clasp:login', event => runSetup(event, 'login', async report => {
  report('Checking the current clasp session...');
  const clasp = await checkClaspInstalled();
  if (!clasp.installed) return { success: false, error: 'Install clasp first, then sign in.' };

  let status = await checkLoginStatus(clasp.version);
  if (status.loggedIn) return { success: true, email: status.email };

  report('Complete Google sign-in in your browser...');
  try {
    await executeCommand('clasp login', { timeout: 180000, quiet: true });
  } catch (error) {
    return {
      success: false,
      error: error.killed ? 'Google sign-in timed out. Close the old sign-in tab and try again.'
        : 'Google sign-in was not completed. Return to your browser or try again.'
    };
  }

  report('Verifying the Google session...');
  status = await checkLoginStatus(clasp.version);
  return status.loggedIn
    ? { success: true, email: status.email }
    : { success: false, error: 'clasp finished without a verified session. Try signing in again.' };
}));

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
    const { projects, stdout } = await listClaspProjects(60000);
    return { success: true, projects, count: projects.length, raw: stdout };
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
    const { projects } = await listClaspProjects(30000);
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
    return { success: false, error: error.message };
  }
});

ipcMain.handle('github:listRepos', async (event, { token, page, perPage }) => {
  try {
    const repos = await listGithubRepos(token, { page, perPage });
    return { success: true, repos };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('github:listBranches', async (event, { token, owner, repo }) => {
  try {
    const branches = await listGithubBranches(token, owner, repo);
    return { success: true, branches };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('github:createRepo', async (event, { token, name, description, isPrivate }) => {
  try {
    const repo = await createGithubRepo(token, { name, description, isPrivate });
    return { success: true, repo };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('github:createBranch', async (event, { token, owner, repo, newBranch, fromBranch }) => {
  try {
    const branch = await createGithubBranch(token, owner, repo, newBranch, fromBranch);
    return { success: true, branch };
  } catch (error) {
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
    const destination = new URL(url);
    if (destination.protocol !== 'https:') return { success: false, error: 'Only HTTPS links are supported.' };
    await shell.openExternal(destination.href);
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
const mapperPickedRoots = new Set();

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
  mapperPickedRoots.add(folderPath);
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

const { ghToken, signInGithub, localFiles } = require('./mapper-desktop');
const mapper = require('./mapper-sources');
let mapperSnapshot;
let mapperSnapshotId;
let mapperBusy = false;

function mapperResult(work) {
  return async (event, value) => {
    if (mapperBusy) return { success: false, error: 'Another Code Mapper operation is running.' };
    mapperBusy = true;
    try {
      return { success: true, ...await work(event, value) };
    } catch (error) {
      return { success: false, error: error.message || 'Code Mapper could not complete the operation.' };
    } finally {
      mapperBusy = false;
    }
  };
}

async function mapperGithubSession(method) {
  const token = method === 'cli' ? await ghToken() : method === 'token' ? appSettings.githubToken : appSettings.githubToken || await ghToken();
  if (!token) throw new Error('Connect GitHub with GitHub CLI or enter a token in ClaspUI’s GitHub settings.');
  return token;
}

ipcMain.handle('mapper:github', mapperResult(async (_event, { interactive, method }) => {
  try {
    if (interactive === true) {
      method = 'cli';
      const token = await ghToken();
      if (token) {
        try {
          const user = await validateGithubToken(token);
          return { message: 'GitHub CLI connected as ' + user.login };
        } catch (error) {
          if (error.status !== 401) throw error;
        }
      }
      await signInGithub();
    }
    const user = await validateGithubToken(await mapperGithubSession(method));
    return { message: 'GitHub connected as ' + user.login };
  } catch (error) {
    if (error.status === 401) throw new Error('GitHub rejected the credential. Update the saved token or reconnect with GitHub CLI.');
    throw error;
  }
}));

ipcMain.handle('mapper:capture', mapperResult(async (_event, input) => {
  let snapshot;
  if (input.kind === 'github') {
    const [owner, repo, extra] = String(input.repo || '').split('/');
    if (extra !== undefined) throw new Error('Enter a GitHub repository as owner/repository.');
    const token = await mapperGithubSession(input.method);
    const request = async endpoint => {
      const response = await fetch('https://api.github.com' + endpoint, {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'ClaspUI' },
        signal: AbortSignal.timeout(25000)
      });
      if (!response.ok) throw Object.assign(new Error(response.status === 404 ? 'GitHub source is unavailable. Check the repository, ref, and account access.' :
        response.status === 401 ? 'GitHub rejected the credential. Reconnect and retry.' : 'GitHub could not return source (HTTP ' + response.status + ').'), {
        rateLimit: response.status === 429 || (response.status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')))
      });
      return response.json();
    };
    const pull = /^pull\/([1-9]\d*)$/.exec(input.ref || '');
    const target = await mapper.resolveGithub(request, pull ? { owner, repo, route: 'pull', parts: [pull[1]], scope: input.scope } :
      { owner, repo, ref: input.ref, scope: input.scope });
    snapshot = await mapper.captureGithub(request, target, false);
  } else if (input.kind === 'apps') {
    const projectId = extractScriptId(input.projectId);
    if (!projectId || !/^[A-Za-z0-9_-]+$/.test(projectId)) throw new Error('Enter a valid Apps Script project ID or editor URL.');
    const clasp = await checkClaspInstalled();
    if (!clasp.installed || !(await checkLoginStatus(clasp.version)).loggedIn) {
      throw new Error('Sign in to Google through ClaspUI before mapping this project.');
    }
    const tmp = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'claspui-map-'));
    try {
      try {
        await executeCommand('clasp clone ' + projectId, { cwd: tmp, quiet: true });
      } catch {
        throw new Error('Could not fetch this saved project. Check the project ID, Google account access, and Apps Script API settings.');
      }
      snapshot = { kind: 'apps', title: 'Apps Script ' + projectId, projectId, detail: 'Latest saved project',
        files: await localFiles(tmp), capturedAt: new Date().toISOString() };
    } finally {
      const resolved = path.resolve(tmp);
      if (path.dirname(resolved) === path.resolve(os.tmpdir()) && path.basename(resolved).startsWith('claspui-map-')) {
        await fs.promises.rm(resolved, { recursive: true, force: true });
      }
    }
  } else if (input.kind === 'local') {
    let folder;
    if (input.folder) {
      folder = resolveIdePath(input.folder);
      if (!mapperPickedRoots.has(folder)) throw new Error('Choose the folder with Code Mapper or the IDE folder picker first.');
    } else {
      const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
      if (result.canceled) return {};
      folder = result.filePaths[0];
    }
    snapshot = { kind: 'local', title: path.basename(folder) || folder,
      files: await localFiles(folder), capturedAt: new Date().toISOString() };
  } else throw new Error('Choose a Code Mapper source.');
  mapperSnapshot = snapshot;
  mapperSnapshotId = crypto.randomUUID();
  return { snapshot: mapper.inventory(snapshot), message: 'Captured ' + snapshot.files.length + ' entries.' };
}));

ipcMain.handle('mapper:saved', mapperResult(async (_event, operation) => {
  const filters = [{ name: 'Code Mapper snapshot', extensions: ['json'] }];
  if (operation === 'save' && mapperSnapshot) {
    const result = await dialog.showSaveDialog(mainWindow, { defaultPath: 'code-mapper-snapshot.json', filters,
      title: 'Save snapshot including captured source' });
    if (result.canceled) return {};
    await fs.promises.writeFile(result.filePath, JSON.stringify(mapperSnapshot), 'utf8');
    return { message: 'Snapshot saved.' };
  }
  if (operation !== 'open') throw new Error('Capture a snapshot first.');
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters });
  if (result.canceled) return {};
  const filename = result.filePaths[0];
  if ((await fs.promises.stat(filename)).size > 20 * 1024 * 1024) throw new Error('Snapshot is too large.');
  const restored = mapper.parseSnapshot(await fs.promises.readFile(filename, 'utf8'));
  mapperSnapshot = restored;
  mapperSnapshotId = crypto.randomUUID();
  return { snapshot: mapper.inventory(restored), message: 'Snapshot reopened from disk.' };
}));

ipcMain.handle('mapper:analysisSnapshot', (event) => {
  if (!event.senderFrame?.url.startsWith('app://claspui/') || !mapperSnapshot) {
    return { success: false, error: 'Capture or open a snapshot first.' };
  }
  return { success: true, snapshot: mapperSnapshot, snapshotId:mapperSnapshotId };
});

const { createService: createMapperAI } = require('./mapper-ai');
let mapperAiState;
const mapperAI = createMapperAI({
  readState: () => mapperAiState,
  writeState: state => { mapperAiState = state; },
  getSnapshot(id) {
    if (!mapperSnapshot || id !== mapperSnapshotId) throw new Error('The Code Mapper snapshot changed. Select source and preview it again.');
    return { id:mapperSnapshotId, snapshot:mapperSnapshot };
  },
  isSensitive:mapper.sensitiveFile
});

ipcMain.handle('mapper:ai', async (event, action, input) => {
  if (event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== 'app://claspui/index.html') {
    return { success:false, error:'Open AI from the ClaspUI Code Mapper.' };
  }
  try {
    return { success:true, ...await mapperAI.handle(action,input,{ owner:String(event.sender.id) }) };
  } catch (error) {
    return { success:false, error:error.message || 'The AI request could not be completed.' };
  }
});

ipcMain.handle('mapper:export',async (event,payload) => {
  if (event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== 'app://claspui/index.html') {
    return { success:false,error:'Open exports from the ClaspUI Code Mapper.' };
  }
  const name = payload?.name;
  const bytes = payload?.bytes;
  if (typeof name !== 'string' || !/^[a-z0-9_][a-z0-9_.-]{0,180}\.(?:md|svg|pdf|png|html|zip)$/i.test(name) ||
      !(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 100*1024*1024) {
    return { success:false,error:'This map export is invalid or exceeds the save limit.' };
  }
  try {
    const save = await dialog.showSaveDialog(mainWindow,{ title:'Save Code Mapper export',defaultPath:name,
      filters:[{name:'Code Mapper export',extensions:[path.extname(name).slice(1)]}] });
    if (save.canceled || !save.filePath) return {success:true,canceled:true};
    await fs.promises.writeFile(save.filePath,bytes);
    return {success:true};
  } catch (error) {
    return {success:false,error:'Could not save the map export. Check the destination and try again.'};
  }
});
