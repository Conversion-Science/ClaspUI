/**
 * ClaspUI - Main Process
 * Handles Electron window, IPC communication, clasp CLI execution, file operations,
 * and GitHub API integration via @octokit/rest
 */

const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, safeStorage, Menu, nativeTheme } = require('electron');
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
    const next = CONFIG.settingsPath + '.' + crypto.randomUUID() + '.tmp';
    try {
      fs.writeFileSync(next, JSON.stringify(settings, null, 2), { encoding:'utf8', mode:0o600, flag:'wx' });
      fs.renameSync(next, CONFIG.settingsPath);
    } finally {
      if (fs.existsSync(next)) fs.rmSync(next, { force:true });
    }
    console.log('[SETTINGS] Saved settings');
    return true;
  } catch (error) {
    console.log('[SETTINGS] Error saving settings:', error.message);
    return false;
  }
}

let appSettings = loadSettings();

let githubToken = typeof appSettings.githubToken === 'string' ? appSettings.githubToken : null;
delete appSettings.githubToken;
let githubSave = Promise.resolve();

async function canProtectGithubToken() {
  if (!await safeStorage.isAsyncEncryptionAvailable()) return false;
  return process.platform !== 'linux' || !['basic_text','unknown'].includes(safeStorage.getSelectedStorageBackend());
}

function rememberGithubToken(token, { rotating = false } = {}) {
  const update = githubSave.then(async () => {
    let protectedToken;
    if (token) {
      try {
        if (await canProtectGithubToken()) protectedToken = (await safeStorage.encryptStringAsync(token)).toString('base64');
      } catch {
        // The credential remains available for this app session.
      }
    }
    if (rotating && !protectedToken) return { success:true, persisted:Boolean(appSettings.protectedGithubToken) };
    const next = { ...appSettings };
    if (protectedToken) next.protectedGithubToken = protectedToken;
    else delete next.protectedGithubToken;
    if (!saveSettings(next)) throw new Error('ClaspUI could not update the saved GitHub connection.');
    appSettings = next;
    githubToken = token;
    return { success:true, persisted:Boolean(protectedToken) };
  });
  githubSave = update.catch(() => {});
  return update;
}

async function restoreGithubToken() {
  try {
    if (githubToken) {
      await rememberGithubToken(githubToken);
    } else if (appSettings.protectedGithubToken && await canProtectGithubToken()) {
      const decoded = await safeStorage.decryptStringAsync(Buffer.from(appSettings.protectedGithubToken,'base64'));
      githubToken = decoded.result || null;
      if (githubToken && decoded.shouldReEncrypt) await rememberGithubToken(githubToken,{ rotating:true });
    }
  } catch {
    console.warn('[GITHUB] The saved token could not be migrated or unlocked.');
  }
}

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
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    // Transparent, so the window buttons follow the title bar and dim with it behind a dialog.
    titleBarOverlay: { color: '#00000000', symbolColor: '#f0f3f6', height: 41 },
    show: false,
    icon: path.join(__dirname, 'brand', 'icon.png')
  });

  mainWindow.setMenuBarVisibility(false);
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

  nativeTheme.themeSource = 'dark';
  await restoreGithubToken();
  createWindow();
});

// Opens the File, Edit, View and Window menus from the button in the title bar.
ipcMain.handle('window:showMenu', (event, { x, y }) => {
  if (event.senderFrame !== event.sender.mainFrame || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const zoom = event.sender.getZoomFactor();
  Menu.getApplicationMenu()?.popup({ window: mainWindow, x: Math.round(x * zoom), y: Math.round(y * zoom) });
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

    const child = exec(command, execOptions, (error, stdout, stderr) => {
      options.signal?.removeEventListener('abort',cancel);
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

    function cancel() {
      if (!child.pid || child.exitCode !== null) return;
      if (process.platform !== 'win32') {
        child.kill();
        return;
      }
      const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows','System32','taskkill.exe');
      const tree = spawn(taskkill,['/pid',String(child.pid),'/t','/f'],{ windowsHide:true,stdio:'ignore' });
      tree.once('error',() => child.kill());
    }

    if (options.signal?.aborted) cancel();
    else options.signal?.addEventListener('abort',cancel,{ once:true });
  });
}

async function checkClaspInstalled() {
  try {
    const result = await executeCommand('clasp --version', { timeout: 10000, quiet: true });
    const version = result.stdout.trim();
    claspMajorVersion = Number.parseInt(version, 10);
    return { installed: true, version };
  } catch (error) {
    return { installed: false, version: null, error: error.error, timedOut: Boolean(error.killed) };
  }
}

/** Installing clasp needs npm and Node.js 20 or newer. */
async function checkNodeReady() {
  try {
    const [node] = await Promise.all(['node --version', 'npm --version'].map(command => executeCommand(command, { timeout: 10000, quiet: true })));
    return Number.parseInt(node.stdout.trim().replace(/^v/, ''), 10) >= 20;
  } catch {
    return false;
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

function extractScriptId(input, { editorUrlOnly = false } = {}) {
  if (!input || typeof input !== 'string') return null;
  input = input.trim();
  
  if (/^[a-zA-Z0-9_-]{30,}$/.test(input)) return input;

  const editorId = parseAppsScriptEditorId(input);
  if (editorId || editorUrlOnly) return editorId || null;

  let url;
  try { url = new URL(input); } catch { return null; }
  if (url.origin !== 'https://script.google.com') return null;
  return /^\/(?:(?:u\/\d+\/)?home\/(?:u\/\d+\/)?projects|(?:macros\/)?d)\/([A-Za-z0-9_-]+)(?:\/edit)?\/?$/.exec(url.pathname)?.[1] || null;
}

function sanitizeFolderName(name) {
  const base = String(name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 110)
    .replace(/[. ]+$/g, '') || 'Unnamed_Project';
  return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base) ? '_' + base : base;
}

function createBackupDirectory(backupDir, projectName) {
  if (typeof backupDir !== 'string' || !backupDir.trim()) throw new Error('Choose a backup directory first.');
  const base = path.resolve(backupDir);
  fs.mkdirSync(base, { recursive:true });
  const name = sanitizeFolderName(projectName);
  for (let attempt = 0; attempt < 1000; attempt++) {
    const candidate = path.join(base,attempt ? name + '_' + (attempt + 1) : name);
    try {
      fs.mkdirSync(candidate);
      return candidate;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  throw new Error('Choose another backup directory. This project already has too many copies here.');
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

async function cloneProject(projectId, projectDir, signal) {
  signal?.throwIfAborted();
  if (typeof projectId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(projectId)) {
    throw new Error('Invalid Apps Script project ID.');
  }
  if (fs.readdirSync(projectDir).length) throw new Error('The backup folder is already in use. Try the download again.');

  try {
    console.log(`[CLONE] Attempting clasp clone ${projectId} in ${projectDir}`);
    const cloneResult = await executeCommand(`clasp clone ${projectId}`, { cwd: projectDir, timeout: 120000 });
    signal?.throwIfAborted();

    const claspJsonPath = path.join(projectDir, '.clasp.json');
    if (fs.existsSync(claspJsonPath)) {
      console.log('[CLONE] .clasp.json found - clone successful');
      
      try {
        await executeCommand('clasp pull', { cwd: projectDir, timeout: 120000 });
      } catch (pullError) {
        console.log('[CLONE] Pull failed (may be okay):', pullError);
      }
      
      signal?.throwIfAborted();
      const files = fs.readdirSync(projectDir);
      const codeFiles = files.filter(f => 
        CONFIG.supportedExtensions.includes(path.extname(f).toLowerCase()) || f.endsWith('.json')
      );
      return { success: true, files, codeFiles, stdout: cloneResult.stdout, stderr: cloneResult.stderr };
    }
  } catch (cloneError) {
    signal?.throwIfAborted();
    console.log('[CLONE] Clone command failed:', cloneError);
  }

  // Method 2: Manual .clasp.json creation + pull
  try {
    console.log('[CLONE] Trying manual .clasp.json creation + pull');
    const claspConfig = { scriptId: projectId, rootDir: projectDir };
    fs.writeFileSync(path.join(projectDir, '.clasp.json'), JSON.stringify(claspConfig, null, 2), 'utf-8');
    
    const pullResult = await executeCommand('clasp pull', { cwd: projectDir, timeout: 120000 });
    signal?.throwIfAborted();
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
  const { data,headers } = await octokit.rest.users.getAuthenticated();
  return { login:data.login, name:data.name, avatar:data.avatar_url, email:data.email,
    expiresAt:mapper.githubTokenExpiration(headers['github-authentication-token-expiration']) };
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
    nodeReady: claspStatus.installed || await checkNodeReady(),
    login: loginStatus,
    backupDir: appSettings.defaultBackupDir || CONFIG.defaultBackupDir
  };
});

let setupOperation;

async function runSetup(event, operation, work) {
  if (setupOperation) return { success: false, error: 'Another setup action is still running.' };
  const controller = new AbortController();
  setupOperation = { operation,owner:event.sender.id,controller };
  const report = message => {
    if (!controller.signal.aborted && !event.sender.isDestroyed()) event.sender.send('setup:progress', { operation, message });
  };
  try {
    return await work(report,controller.signal);
  } finally {
    setupOperation = undefined;
  }
}

ipcMain.handle('clasp:install', event => runSetup(event, 'install', async report => {
  report('Checking Node.js');
  if (!await checkNodeReady()) return { success: false, title: 'Please install Node.js', error: 'Install Node.js 20 or newer, then restart ClaspUI.' };

  try {
    report('Installing clasp');
    await executeCommand('npm install -g @google/clasp@3', { timeout: 180000, quiet: true });
    report('Checking the installation');
    const clasp = await checkClaspInstalled();
    if (clasp.installed) return { success: true, version: clasp.version };
    return { success: false, title: 'Please restart ClaspUI', error: 'clasp is installed, and ClaspUI finds it after a restart.' };
  } catch (error) {
    const detail = (error.stderr || error.error || '').trim().slice(0, 600);
    if (error.killed || /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRE|ENETUNREACH/i.test(detail)) {
      return { success: false, title: 'The download did not finish', error: 'Check your internet connection, then try again.', detail };
    }
    if (/EACCES|EPERM/i.test(detail)) {
      return { success: false, title: 'This computer blocked the installation', error: 'Follow the manual steps, or ask the person who manages this computer to install clasp.', detail };
    }
    return { success: false, title: 'clasp could not be installed', error: 'Try again, or follow the manual steps.', detail };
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
  return githubToken || null;
});

ipcMain.handle('settings:githubTokenStored', () => Boolean(githubToken || appSettings.protectedGithubToken));

ipcMain.handle('settings:setGithubToken', async (event, token) => {
  try {
    return await rememberGithubToken(typeof token === 'string' && token.trim() ? token.trim() : null);
  } catch (error) {
    return { success:false, error:error.message };
  }
});

// ============================================================================
// IPC HANDLERS - CLASP
// ============================================================================

ipcMain.handle('clasp:login', event => runSetup(event, 'login', async (report,signal) => {
  report('Checking your Google session');
  const clasp = await checkClaspInstalled();
  if (signal.aborted) return { success:false,canceled:true };
  if (!clasp.installed) return { success: false, title: 'Please install clasp', error: 'ClaspUI needs it to sign in to Google.' };

  let status = await checkLoginStatus(clasp.version);
  if (signal.aborted) return { success:false,canceled:true };
  if (status.loggedIn) return { success: true, email: status.email };

  report('Finish signing in to Google in your browser');
  try {
    const command = process.platform === 'win32' ? 'clasp login' : 'exec clasp login';
    await executeCommand(command, { timeout:180000,quiet:true,signal });
  } catch (error) {
    if (signal.aborted) return { success:false,canceled:true };
    return {
      success: false,
      error: error.killed ? 'Google sign-in timed out. Close the old sign-in tab and try again.'
        : 'Google sign-in was not completed. Return to your browser or try again.'
    };
  }
  if (signal.aborted) return { success:false,canceled:true };

  report('Checking your Google session');
  status = await checkLoginStatus(clasp.version);
  if (signal.aborted) return { success:false,canceled:true };
  return status.loggedIn
    ? { success: true, email: status.email }
    : { success: false, error: 'Google did not confirm the sign-in. Try again.' };
}));

ipcMain.handle('clasp:cancelLogin', event => {
  if (event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== 'app://claspui/index.html') {
    return { success:false,error:'Cancel Google sign-in from ClaspUI.' };
  }
  if (setupOperation?.operation === 'login' && setupOperation.owner === event.sender.id) setupOperation.controller.abort();
  return { success:true };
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
  let projectDir;
  const steps = [];

  console.log(`[DOWNLOAD] Starting download for ${projectName} (${projectId})`);

  try {
    steps.push({ step: 'Preparing directory', status: 'running' });
    event.sender.send('download:progress', { steps, current: 0 });

    projectDir = createBackupDirectory(backupDir,projectName);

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
      const projectDir = createBackupDirectory(backupDir,project.name);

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
    return { success:false, error:error.message, code:error.status === 401 ? 'GITHUB_AUTH' : undefined };
  }
});

function assertGithubSyncFrame(event) {
  if (event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== 'app://claspui/index.html') {
    throw new Error('Open GitHub Sync in ClaspUI.');
  }
}

function selectedGithubSyncMethod() {
  const configured = appSettings.githubSyncMethod;
  if (configured === 'cli' || configured === 'token') return configured;
  return githubToken || appSettings.protectedGithubToken ? 'token' : 'cli';
}

function rememberGithubSyncMethod(method) {
  if (method === appSettings.githubSyncMethod) return;
  const next = { ...appSettings, githubSyncMethod:method };
  if (!saveSettings(next)) throw new Error('ClaspUI could not save the selected GitHub connection.');
  appSettings = next;
}

async function syncGithubToken(method, legacyToken) {
  if (method === undefined && typeof legacyToken === 'string' && legacyToken) return legacyToken;
  if (method === 'token' && githubToken) return githubToken;
  if (method === 'cli') {
    const token = await ghToken();
    if (token) return token;
    throw new Error('No GitHub CLI account is connected. Use Sign in with GitHub, or choose Personal access token.');
  }
  throw new Error('Connect a personal access token in GitHub Sync first.');
}

function githubSyncFailure(error, method, write = false) {
  if (error.code === 'GITHUB_SIGN_IN_CANCELED') return { success:false, canceled:true };
  if (error.status === 401) return { success:false, error:method === 'cli'
    ? 'GitHub rejected the CLI session. Sign in with GitHub again.'
    : 'GitHub rejected the saved token. Replace it and try again.' };
  if (error.status === 429 || (error.status === 403 &&
      (error.response?.headers?.['x-ratelimit-remaining'] === '0' || error.response?.headers?.['retry-after']))) {
    return { success:false, error:'GitHub rate-limited the request. Wait and retry.' };
  }
  if (write && (error.status === 403 || error.status === 404)) {
    return { success:false, error:'GitHub denied the write. Check repository access and branch rules. ' +
      (method === 'cli' ? 'Authorize the GitHub CLI account for this repository, or choose a token with write access.'
        : 'Use a token with the required write permissions for this repository.') };
  }
  return { success:false, error:error.message };
}

let githubSyncSignIn;

ipcMain.handle('github:syncConnection', async (event, method) => {
  try {
    assertGithubSyncFrame(event);
    if (method === 'cli' || method === 'token') rememberGithubSyncMethod(method);
    const selected = selectedGithubSyncMethod();
    const hasToken = Boolean(githubToken || appSettings.protectedGithubToken);
    const token = selected === 'cli' ? await ghToken() : githubToken;
    if (!token) return { success:true, method:selected, hasToken, locked:selected === 'token' && hasToken };
    try {
      const user = await validateGithubToken(token);
      return { success:true, method:selected, hasToken, user };
    } catch (error) {
      return { ...githubSyncFailure(error, selected), method:selected, hasToken };
    }
  } catch (error) {
    return githubSyncFailure(error, method);
  }
});

ipcMain.handle('github:syncCliLogin', async event => {
  const method = 'cli';
  try {
    assertGithubSyncFrame(event);
    if (githubSyncSignIn) throw new Error('A GitHub sign-in is already running.');
    const controller = new AbortController();
    githubSyncSignIn = controller;
    try {
      let token = await ghToken();
      if (controller.signal.aborted) return { success:false, canceled:true };
      if (token) {
        try {
          const user = await validateGithubToken(token);
          if (controller.signal.aborted) return { success:false, canceled:true };
          rememberGithubSyncMethod(method);
          return { success:true, method, user };
        } catch (error) {
          if (error.status !== 401) throw error;
        }
      }
      await signInGithub(controller.signal);
      if (controller.signal.aborted) return { success:false, canceled:true };
      token = await syncGithubToken(method);
      const user = await validateGithubToken(token);
      if (controller.signal.aborted) return { success:false, canceled:true };
      rememberGithubSyncMethod(method);
      return { success:true, method, user };
    } finally {
      githubSyncSignIn = undefined;
    }
  } catch (error) {
    return githubSyncFailure(error, method);
  }
});

ipcMain.handle('github:syncCliLogout', async event => {
  try {
    assertGithubSyncFrame(event);
    const token = await ghToken();
    // The name picks the account when GitHub CLI holds several. Logging out still works while offline.
    if (token) await signOutGithub((await validateGithubToken(token).catch(() => null))?.login);
    return { success:true };
  } catch (error) {
    return githubSyncFailure(error, 'cli');
  }
});

ipcMain.handle('github:cancelSyncCliLogin', event => {
  try {
    assertGithubSyncFrame(event);
    githubSyncSignIn?.abort();
    return { success:true };
  } catch (error) {
    return githubSyncFailure(error, 'cli');
  }
});

ipcMain.handle('github:listRepos', async (event, { token, method, page, perPage }) => {
  try {
    assertGithubSyncFrame(event);
    const repos = await listGithubRepos(await syncGithubToken(method, token), { page, perPage });
    return { success: true, repos };
  } catch (error) {
    return githubSyncFailure(error, method);
  }
});

ipcMain.handle('github:listBranches', async (event, { token, method, owner, repo }) => {
  try {
    assertGithubSyncFrame(event);
    const branches = await listGithubBranches(await syncGithubToken(method, token), owner, repo);
    return { success: true, branches };
  } catch (error) {
    return githubSyncFailure(error, method);
  }
});

ipcMain.handle('github:createRepo', async (event, { token, method, name, description, isPrivate }) => {
  try {
    assertGithubSyncFrame(event);
    const repo = await createGithubRepo(await syncGithubToken(method, token), { name, description, isPrivate });
    return { success: true, repo };
  } catch (error) {
    return githubSyncFailure(error, method, true);
  }
});

ipcMain.handle('github:createBranch', async (event, { token, method, owner, repo, newBranch, fromBranch }) => {
  try {
    assertGithubSyncFrame(event);
    const branch = await createGithubBranch(await syncGithubToken(method, token), owner, repo, newBranch, fromBranch);
    return { success: true, branch };
  } catch (error) {
    return githubSyncFailure(error, method, true);
  }
});

ipcMain.handle('github:push', async (event, { token, method, owner, repo, branch, folderPath, commitMessage, userEmail }) => {
  const steps = [];
  try {
    assertGithubSyncFrame(event);
    const credential = await syncGithubToken(method, token);
    const octokit = createOctokit(credential);
    const { data:repository } = await octokit.rest.repos.get({ owner,repo });
    if (repository.permissions?.push === false) throw Object.assign(new Error('GitHub denied repository write access.'),{ status:403 });
    steps.push({ step: 'Reading local files', status: 'running' });
    event.sender.send('github:progress', { steps, current: 0 });

    steps[0].status = 'complete';
    steps.push({ step: 'Creating blobs on GitHub', status: 'running' });
    event.sender.send('github:progress', { steps, current: 1 });

    const result = await pushToGithub(credential, { owner, repo, branch, folderPath, commitMessage });

    steps[1].status = 'complete';
    steps.push({ step: 'Push complete', status: 'complete' });
    event.sender.send('github:progress', { steps, current: 3 });

    return { success: true, ...result, steps };
  } catch (error) {
    const currentStep = steps.findIndex(s => s.status === 'running');
    if (currentStep >= 0) steps[currentStep].status = 'error';
    return { ...githubSyncFailure(error, method, true), steps };
  }
});

ipcMain.handle('github:pull', async (event, { token, method, owner, repo, branch, targetFolder, projectName, userEmail }) => {
  const steps = [];
  try {
    assertGithubSyncFrame(event);
    const credential = await syncGithubToken(method, token);
    steps.push({ step: 'Fetching repository tree', status: 'running' });
    event.sender.send('github:progress', { steps, current: 0 });

    steps[0].status = 'complete';
    steps.push({ step: 'Downloading files', status: 'running' });
    event.sender.send('github:progress', { steps, current: 1 });

    const result = await pullFromGithub(credential, { owner, repo, branch, targetFolder, projectName });

    steps[1].status = 'complete';
    steps.push({ step: 'Pull complete', status: 'complete' });
    event.sender.send('github:progress', { steps, current: 3 });

    return { success: true, ...result, steps };
  } catch (error) {
    const currentStep = steps.findIndex(s => s.status === 'running');
    if (currentStep >= 0) steps[currentStep].status = 'error';
    return { ...githubSyncFailure(error, method), steps };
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

const { findLocalProject, stageProject } = require('./ide-projects');
const { appsScriptId: parseAppsScriptEditorId } = require('./mapper-sources');
const ideProjectRoots = new Set();
const ideSelectedFiles = new Set();
const ideOpenOperations = new Map();
const mapperPickedRoots = new Set();

function resolveIdePath(targetPath, directory = false) {
  const resolved = fs.realpathSync(targetPath);
  const allowed = (!directory && ideSelectedFiles.has(resolved)) || [...ideProjectRoots].some(root => {
    const relative = path.relative(root, resolved);
    return !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
  });
  if (!allowed) throw new Error('Access denied: path is outside the opened project folder');
  return resolved;
}

function isIdeFrame(event) {
  return event.senderFrame === event.sender.mainFrame && event.senderFrame?.url === 'app://claspui/index.html';
}

ipcMain.handle('ide:selectLocal', async (event, kind) => {
  if (!isIdeFrame(event) || !['file', 'folder'].includes(kind)) return { success: false, error: 'Choose a file or folder in Code Editor.' };
  try {
    const folder = kind === 'folder';
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: [folder ? 'openDirectory' : 'openFile'],
      title: folder ? 'Open Project Folder' : 'Open Local File'
    });
    if (result.canceled || !result.filePaths[0]) return { success: false, canceled: true };
    const selected = fs.realpathSync(result.filePaths[0]);
    const stat = fs.statSync(selected);
    if (folder) {
      if (!stat.isDirectory()) throw new Error('The selected folder is unavailable.');
      ideProjectRoots.add(selected);
      mapperPickedRoots.add(selected);
    } else {
      if (!stat.isFile()) throw new Error('The selected file is unavailable.');
      ideSelectedFiles.add(selected);
    }
    return { success: true, kind, path: selected, name: path.basename(selected) || selected };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('ide:cancelOpen', (event, requestId) => {
  if (isIdeFrame(event)) ideOpenOperations.get(`${event.sender.id}:${requestId}`)?.abort();
});

ipcMain.handle('ide:openAppsProject', async (event, input) => {
  if (!isIdeFrame(event) || !/^[a-f0-9-]{36}$/i.test(input?.requestId || '')) {
    return { success: false, error: 'Open the project from Code Editor.' };
  }
  const key = `${event.sender.id}:${input.requestId}`;
  if (ideOpenOperations.has(key)) return { success: false, error: 'This project request is already running.' };
  const controller = new AbortController();
  ideOpenOperations.set(key, controller);
  const { signal } = controller;
  const onDestroyed = () => controller.abort();
  event.sender.once('destroyed', onDestroyed);
  try {
    const scriptId = extractScriptId(input.project, { editorUrlOnly: true });
    if (!/^[A-Za-z0-9_][A-Za-z0-9_-]{0,199}$/.test(scriptId || '')) {
      throw new Error('Enter a valid Apps Script ID or editor URL.');
    }
    const backupDir = path.resolve(input.backupDir || appSettings.defaultBackupDir || CONFIG.defaultBackupDir);
    let name = typeof input.name === 'string' ? input.name.trim() : '';
    const folderName = () => {
      const sanitized = sanitizeFolderName(name || `Project_${scriptId.slice(0, 8)}`).replace(/^\.+|\.+$/g, '').slice(0, 80);
      return !sanitized || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(sanitized)
        ? `Project_${scriptId.slice(0, 8)}` : sanitized;
    };
    let folder = findLocalProject(backupDir, scriptId, folderName());
    if (!folder) {
      const clasp = await checkClaspInstalled();
      signal.throwIfAborted();
      if (!clasp.installed || !(await checkLoginStatus(clasp.version)).loggedIn) {
        throw new Error('Sign in to Google through ClaspUI to download this Apps Script project.');
      }
      signal.throwIfAborted();
      if (!name) {
        const { projects } = await listClaspProjects(15000).catch(() => ({ projects: [] }));
        signal.throwIfAborted();
        name = projects.find(project => project.id === scriptId)?.name || '';
      }
      folder = await stageProject(backupDir, folderName(), scriptId, {
        signal, clone: cloneProject,
        async finish(work, result) {
          await mergeProjectFiles(work, name || folderName());
          signal.throwIfAborted();
          createProjectInfoFile(work, { id: scriptId, name: name || folderName(), filesDownloaded: result.files.length,
            codeFilesCount: result.codeFiles.length });
        }
      });
    }
    signal.throwIfAborted();
    const selected = fs.realpathSync(folder);
    ideProjectRoots.add(selected);
    mapperPickedRoots.add(selected);
    return { success: true, kind: 'folder', path: selected, name: name || path.basename(selected) };
  } catch (error) {
    return signal.aborted ? { success: false, canceled: true } : { success: false, error: error.message };
  } finally {
    ideOpenOperations.delete(key);
    if (!event.sender.isDestroyed()) event.sender.removeListener('destroyed', onDestroyed);
  }
});

ipcMain.handle('fs:readDir', async (event, dirPath) => {
  try {
    const safePath = resolveIdePath(dirPath, true);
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
    const data = fs.readFileSync(safePath);
    if (data.includes(0)) throw new Error('Code Editor can only open text files.');
    let content;
    try {
      content = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
    } catch {
      throw new Error('Code Editor can only edit UTF-8 text files.');
    }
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

const { onGithubCommand, ghToken, signInGithub, signOutGithub, localFiles } = require('./mapper-desktop');
onGithubCommand((message, type) => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('debug:log', { message, type });
});
const mapper = require('./mapper-sources');
let mapperSnapshot;
let mapperSnapshotId;
let mapperSnapshotGithubMethod;
let mapperBusy = false;

function mapperResult(work) {
  return async (event, ...values) => {
    if (mapperBusy) return { success: false, error: 'Another Code Mapper operation is running.' };
    mapperBusy = true;
    try {
      return { success: true, ...await work(event, ...values) };
    } catch (error) {
      return { success:false, error:error.message || 'Code Mapper could not complete the operation.', code:error.code || 'MAPPER_OPERATION' };
    } finally {
      mapperBusy = false;
    }
  };
}

async function mapperGithubCredentials(method) {
  if (method === 'token') return { method, token:githubToken };
  if (method === 'cli') return { method, token:await ghToken() };
  const preferred = selectedGithubSyncMethod();
  if (preferred === 'token' && githubToken) return { method:'token', token:githubToken };
  const cli = await ghToken();
  if (cli) return { method:'cli', token:cli };
  return githubToken ? { method:'token', token:githubToken } : { method:preferred, token:null };
}

async function mapperGithubSession(method) {
  const { token } = await mapperGithubCredentials(method);
  if (!token) throw Object.assign(new Error('Connect GitHub with GitHub CLI or enter a token in ClaspUI’s GitHub settings.'), { code:'GITHUB_DISCONNECTED' });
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
          return { message:'GitHub CLI connected.', github:{ status:'connected', method:'cli', login:user.login } };
        } catch (error) {
          if (error.status !== 401) throw error;
        }
      }
      await signInGithub();
    }
    const user = await validateGithubToken(await mapperGithubSession(method));
    return { message:'GitHub connected.', github:{ status:'connected', login:user.login } };
  } catch (error) {
    if (error.status === 401) throw new Error('GitHub rejected the credential. Update the saved token or reconnect with GitHub CLI.');
    throw error;
  }
}));

async function queryMapperGithub(token, endpoint) {
  const response = await fetch('https://api.github.com' + endpoint, {
    headers: { Authorization:'Bearer ' + token, Accept:'application/vnd.github+json', 'User-Agent':'ClaspUI' },
    signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) {
    const rateLimit = response.status === 429 || (response.status === 403 &&
      (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')));
    const message = rateLimit ? 'GitHub rate limit reached. Wait and try again.' :
      response.status === 404 ? 'GitHub source is unavailable. Check the repository, ref, and account access.' :
      response.status === 401 ? 'GitHub rejected the credential. Reconnect and retry.' :
      'GitHub could not return source (HTTP ' + response.status + ').';
    const code = rateLimit ? 'GITHUB_RATE_LIMIT' : response.status === 401 ? 'GITHUB_AUTH' : 'GITHUB_ACCESS';
    throw Object.assign(new Error(message), { rateLimit, code });
  }
  return response.json();
}

function mapperGithubTarget(request, input) {
  const repoName = String(input.repo || '');
  if (!/^[\w-]+\/[\w.-]+$/.test(repoName)) throw new Error('Enter a GitHub repository as owner/repository.');
  const [owner, repo] = repoName.split('/');
  const pull = /^pull\/([1-9]\d*)$/.exec(input.ref || '');
  return mapper.resolveGithub(request, pull ? { owner, repo, route:'pull', parts:[pull[1]], scope:input.scope } :
    { owner, repo, ref:input.ref, scope:input.scope });
}

ipcMain.handle('mapper:picker', async (event, input = {}) => {
  if (event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== 'app://claspui/index.html') {
    return { success:false, code:'MAPPER_CONTEXT', error:'Open the source picker inside ClaspUI.' };
  }
  try {
    if (input.kind === 'connections') {
      const [google, github] = await Promise.allSettled([
        (async () => {
          const clasp = await checkClaspInstalled();
          if (!clasp.installed) return { status:'unavailable' };
          const login = await checkLoginStatus(clasp.version);
          return login.loggedIn ? { status:'connected', login:login.email } : { status:'disconnected' };
        })(),
        (async () => {
          const { method:selected,token } = await mapperGithubCredentials(input.method);
          if (!token) return { status:input.method !== 'cli' && appSettings.protectedGithubToken ? 'locked' : 'disconnected', method:selected };
          const { login,expiresAt } = await validateGithubToken(token);
          return { status:'connected', method:selected, login, expiresAt,
            ...(selected === 'token' ? { persisted:Boolean(appSettings.protectedGithubToken) } : {}) };
        })()
      ]);
      return { success:true, google:google.value || { status:'error' },
        github:github.value || { status:github.reason?.status === 401 ? 'disconnected' : 'error' } };
    }
    const token = await mapperGithubSession(input.method);
    const page = typeof input.page === 'number' && Number.isInteger(input.page) && input.page > 0 ? Math.min(input.page, 100) : 1;
    const perPage = 50;
    if (input.kind === 'repos') {
      const rows = await listGithubRepos(token, { page, perPage });
      return { success:true, repos:rows.map(({ fullName, defaultBranch, private:isPrivate }) => ({ fullName, defaultBranch, private:isPrivate })),
        nextPage:rows.length === perPage && page < 100 ? page + 1 : null };
    }
    const request = endpoint => queryMapperGithub(token, endpoint);
    if (input.kind === 'refs') {
      if (!/^[\w-]+\/[\w.-]+$/.test(input.repo || '') || /\/\.{1,2}$/.test(input.repo)) {
        throw new Error('Choose a valid GitHub repository.');
      }
      const base = '/repos/' + input.repo;
      const category = input.category || 'branches';
      if (!['branches','tags','pulls'].includes(category)) throw new Error('Choose branches, tags or pull requests.');
      const [repo, rows] = await Promise.all([request(base),request(base + '/' + category + '?per_page=' + perPage + '&page=' + page)]);
      const refs = rows.map(row => category === 'pulls' ? { value:'pull/' + row.number, label:'#' + row.number + ' ' + row.title } :
        { value:(category === 'tags' ? 'refs/tags/' : 'refs/heads/') + row.name, label:row.name });
      return { success:true, refs, defaultBranch:repo.default_branch,
        nextPage:rows.length === perPage && page < 100 ? page + 1 : null };
    }
    if (input.kind === 'folders') {
      const target = await mapperGithubTarget(request, input);
      if (input.expectedSha && input.expectedSha !== target.sha) throw Object.assign(
        new Error('This ref moved. Refresh the folder list before continuing.'), { code:'GITHUB_REF_MOVED' });
      const base = '/repos/' + target.contentRepo;
      let tree = target.tree || (await request(base + '/commits/' + target.sha)).commit.tree.sha;
      const scope = target.scope || '';
      const listTree = async sha => {
        const listing = await request(base + '/git/trees/' + sha);
        if (listing.truncated) throw new Error('GitHub could not list all folders at this level.');
        return listing.tree.filter(item => item.type === 'tree');
      };
      for (const segment of scope.split('/').filter(Boolean)) {
        tree = (await listTree(tree)).find(item => item.path === segment)?.sha;
        if (!tree) throw new Error('That folder does not exist at the selected ref.');
      }
      const folders = (await listTree(tree)).map(item => ({
        path:scope ? scope + '/' + item.path : item.path, name:item.path
      }));
      return { success:true, folders, scope, sha:target.sha };
    }
    throw new Error('Choose a Code Mapper picker.');
  } catch (error) {
    return { success:false, error:error.message, code:error.code || 'MAPPER_PICKER' };
  }
});

ipcMain.handle('mapper:capture', mapperResult(async (_event, input) => {
  let snapshot;
  if (input.kind === 'github') {
    const token = await mapperGithubSession(input.method);
    const request = endpoint => queryMapperGithub(token, endpoint);
    const target = await mapperGithubTarget(request, input);
    if (input.expectedSha && input.expectedSha !== target.sha) throw Object.assign(
      new Error('This ref moved. Refresh the folder listing before capturing.'), { code:'GITHUB_REF_MOVED' });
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
  mapperSnapshotGithubMethod = input.kind === 'github' ? input.method : undefined;
  mapperSnapshotId = crypto.randomUUID();
  return { snapshot: mapper.inventory(snapshot), message: 'Captured ' + snapshot.files.length + ' entries.' };
}));

ipcMain.handle('mapper:saved', mapperResult(async (_event, operation, name) => {
  const filters = [{ name: 'Code Mapper snapshot', extensions: ['json'] }];
  if (operation === 'save' && mapperSnapshot) {
    const result = await dialog.showSaveDialog(mainWindow, { defaultPath: typeof name === 'string' ? path.basename(name) : 'code-map_snapshot.json', filters,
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


ipcMain.handle('mapper:previewImage', async (event, payload = {}) => {
  if (event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== 'app://claspui/index.html' ||
      !mapperSnapshot || payload.id !== mapperSnapshotId) {
    return { success:false, error:'Open the current Code Mapper snapshot to preview this image.' };
  }
  const snapshot = mapperSnapshot;
  try {
    const token = await mapperGithubSession(mapperSnapshotGithubMethod);
    const result = await mapper.githubImage(snapshot,payload.path, { request:endpoint => queryMapperGithub(token,endpoint) });
    if (snapshot !== mapperSnapshot) throw new Error('The snapshot changed. Select the image again.');
    return { success:true, ...result };
  } catch (error) {
    return { success:false, error:error.message, code:error.code };
  }
});

ipcMain.handle('mapper:analysisSnapshot', (event) => {
  if (!event.senderFrame?.url.startsWith('app://claspui/') || !mapperSnapshot) {
    return { success: false, error: 'Capture or open a snapshot first.' };
  }
  return { success: true, snapshot: mapperSnapshot, snapshotId:mapperSnapshotId };
});

const { createService: createMapperAI } = require('./mapper-ai');
let mapperAiState;
const aiProfilesPath = () => path.join(app.getPath('userData'),'ai-providers.json');
function readAiProfiles() {
  try { return JSON.parse(fs.readFileSync(aiProfilesPath(),'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return {};
    throw new Error('ClaspUI could not read the saved AI providers.');
  }
}

function writeAiProfiles(records) {
  const destination = aiProfilesPath();
  const temporary = destination + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.mkdirSync(path.dirname(destination),{ recursive:true });
    fs.writeFileSync(temporary,JSON.stringify(records),{ encoding:'utf8',flag:'wx',mode:0o600 });
    fs.renameSync(temporary,destination);
  } finally {
    if (fs.existsSync(temporary)) fs.rmSync(temporary,{ force:true });
  }
}

const desktopAiProfiles = {
  async status() {
    const available = await canProtectGithubToken().catch(() => false);
    const records = readAiProfiles();
    return { available,locked:false,entries:Object.entries(records).map(([provider,record]) => ({ provider,model:record.model })) };
  },
  async load(provider) {
    const saved = readAiProfiles()[provider];
    if (!saved) return;
    if (!await canProtectGithubToken()) throw new Error('The system credential store is unavailable.');
    const decoded = await safeStorage.decryptStringAsync(Buffer.from(saved.data,'base64'));
    const credential = JSON.parse(decoded.result);
    if (credential.provider !== provider) throw new Error('The saved AI provider could not be read.');
    if (decoded.shouldReEncrypt) {
      try { await this.save(credential); } catch { /* Keep the original protected key. */ }
    }
    return credential;
  },
  async save({ provider,model,key }) {
    if (!await canProtectGithubToken()) throw new Error('The system credential store is unavailable. Connect without saving the key.');
    const protectedData = await safeStorage.encryptStringAsync(JSON.stringify({ provider,model,key }));
    writeAiProfiles({ ...readAiProfiles(),[provider]:{ model,data:protectedData.toString('base64') } });
  },
  async remove(provider) {
    const records = readAiProfiles();
    delete records[provider];
    writeAiProfiles(records);
  }
};

const mapperAI = createMapperAI({
  readState: () => mapperAiState,
  writeState: state => { mapperAiState = state; },
  getSnapshot(id) {
    if (!mapperSnapshot || id !== mapperSnapshotId) throw new Error('The Code Mapper snapshot changed. Select source and preview it again.');
    return { id:mapperSnapshotId, snapshot:mapperSnapshot };
  },
  isSensitive:mapper.sensitiveFile,
  async analyze(snapshot) {
    const { analyze } = await import('./mapper-analysis.mjs');
    return analyze(snapshot);
  },
  profiles:desktopAiProfiles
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

let mapperExportPath = '';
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
    mapperExportPath = save.filePath;
    return {success:true};
  } catch (error) {
    return {success:false,error:'Could not save the map export. Check the destination and try again.'};
  }
});

// Opens only the file that was just exported. A file saved under another extension is shown in its folder instead of being run.
ipcMain.handle('mapper:openExport',async (event,inFolder) => {
  if (event.senderFrame !== event.sender.mainFrame || event.senderFrame?.url !== 'app://claspui/index.html' || !mapperExportPath) {
    return { success:false,error:'Export the map first.' };
  }
  if (!fs.existsSync(mapperExportPath)) return { success:false,error:'It was moved or deleted. Export the map again.' };
  const known = /\.(?:md|svg|pdf|png|html|zip)$/i.test(mapperExportPath);
  if (inFolder === true || !known || await shell.openPath(mapperExportPath)) shell.showItemInFolder(mapperExportPath);
  return { success:true };
});
