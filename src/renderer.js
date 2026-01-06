/**
 * ClaspUI - Renderer Process
 * Handles all UI interactions and communicates with the main process via IPC
 */

// ============================================================================
// STATE MANAGEMENT
// ============================================================================

const state = {
  isLoggedIn: false,
  userEmail: null,
  claspInstalled: false,
  claspVersion: null,
  projects: [],
  filteredProjects: [],
  backupDir: '',
  debugEnabled: false,
  debugLogs: [],
  manualScriptId: null,
  manualValidated: false
};

// ============================================================================
// DOM ELEMENTS
// ============================================================================

const elements = {
  // Status
  statusBadge: document.getElementById('statusBadge'),

  // Screens
  initScreen: document.getElementById('initScreen'),
  dashboardScreen: document.getElementById('dashboardScreen'),
  initStatus: document.getElementById('initStatus'),
  initActions: document.getElementById('initActions'),

  // User info
  userEmail: document.getElementById('userEmail'),

  // Navigation
  navItems: document.querySelectorAll('.nav-item'),
  projectsView: document.getElementById('projectsView'),
  manualView: document.getElementById('manualView'),
  settingsView: document.getElementById('settingsView'),

  // Projects
  projectCount: document.getElementById('projectCount'),
  searchInput: document.getElementById('searchInput'),
  refreshBtn: document.getElementById('refreshBtn'),
  backupDirInput: document.getElementById('backupDirInput'),
  selectDirBtn: document.getElementById('selectDirBtn'),
  projectsLoading: document.getElementById('projectsLoading'),
  projectsEmpty: document.getElementById('projectsEmpty'),
  projectsList: document.getElementById('projectsList'),

  // Manual Add
  manualInput: document.getElementById('manualInput'),
  manualProjectName: document.getElementById('manualProjectName'),
  manualBackupDir: document.getElementById('manualBackupDir'),
  manualSelectDirBtn: document.getElementById('manualSelectDirBtn'),
  validateBtn: document.getElementById('validateBtn'),
  manualDownloadBtn: document.getElementById('manualDownloadBtn'),
  validationResult: document.getElementById('validationResult'),

  // Settings
  debugToggle: document.getElementById('debugToggle'),
  debugSection: document.getElementById('debugSection'),
  debugLogs: document.getElementById('debugLogs'),
  clearLogsBtn: document.getElementById('clearLogsBtn'),
  appVersion: document.getElementById('appVersion'),
  appPlatform: document.getElementById('appPlatform'),
  appElectron: document.getElementById('appElectron'),

  // Modal
  downloadModal: document.getElementById('downloadModal'),
  downloadProjectName: document.getElementById('downloadProjectName'),
  downloadSteps: document.getElementById('downloadSteps'),
  downloadError: document.getElementById('downloadError'),
  downloadErrorText: document.getElementById('downloadErrorText'),
  downloadCloseBtn: document.getElementById('downloadCloseBtn'),
  downloadOpenFolderBtn: document.getElementById('downloadOpenFolderBtn'),

  // Other
  logoutBtn: document.getElementById('logoutBtn'),
  toastContainer: document.getElementById('toastContainer')
};

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Add a log entry to debug logs
 * @param {string} message - Log message
 * @param {string} type - Log type (info, success, error)
 */
function addLog(message, type = 'info') {
  const timestamp = new Date().toLocaleTimeString();
  const logEntry = `[${timestamp}] [${type.toUpperCase()}] ${message}`;
  state.debugLogs.push(logEntry);

  if (state.debugEnabled) {
    elements.debugLogs.querySelector('pre').textContent = state.debugLogs.join('\n');
    elements.debugLogs.scrollTop = elements.debugLogs.scrollHeight;
  }

  console.log(logEntry);
}

/**
 * Show a toast notification
 * @param {object} options - Toast options
 * @param {string} options.title - Toast title
 * @param {string} options.message - Toast message
 * @param {string} options.type - Toast type (success, error, warning)
 * @param {number} options.duration - Duration in ms (default: 4000)
 */
function showToast({ title, message, type = 'info', duration = 4000 }) {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  const iconPath = {
    success: 'M20 6L9 17l-5-5',
    error: 'M18 6L6 18M6 6l12 12',
    warning: 'M12 9v4m0 4h.01M12 2l10 18H2L12 2z'
  }[type] || 'M12 2v10m0 4h.01';

  toast.innerHTML = `
    <svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="${iconPath}"/>
    </svg>
    <div class="toast-content">
      <div class="toast-title">${title}</div>
      ${message ? `<div class="toast-message">${message}</div>` : ''}
    </div>
    <button class="toast-close">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M18 6L6 18M6 6l12 12"/>
      </svg>
    </button>
  `;

  elements.toastContainer.appendChild(toast);

  const closeBtn = toast.querySelector('.toast-close');
  closeBtn.addEventListener('click', () => removeToast(toast));

  setTimeout(() => removeToast(toast), duration);
}

/**
 * Remove a toast notification
 * @param {HTMLElement} toast - Toast element
 */
function removeToast(toast) {
  toast.classList.add('removing');
  setTimeout(() => toast.remove(), 200);
}

/**
 * Update the status badge
 * @param {string} status - Status type (checking, connected, disconnected)
 * @param {string} text - Status text
 */
function updateStatusBadge(status, text) {
  elements.statusBadge.className = `status-badge ${status}`;
  elements.statusBadge.querySelector('.status-text').textContent = text;
}

/**
 * Render the initialization status items
 */
function renderInitStatus() {
  const items = [];

  // Clasp status
  if (state.claspInstalled) {
    items.push({
      status: 'success',
      icon: 'M20 6L9 17l-5-5',
      text: `clasp v${state.claspVersion} installed`
    });
  } else {
    items.push({
      status: 'error',
      icon: 'M18 6L6 18M6 6l12 12',
      text: 'clasp not found - install with: npm i -g @google/clasp'
    });
  }

  // Login status
  if (state.isLoggedIn) {
    items.push({
      status: 'success',
      icon: 'M20 6L9 17l-5-5',
      text: `Logged in as ${state.userEmail}`
    });
  } else if (state.claspInstalled) {
    items.push({
      status: 'pending',
      icon: 'M12 2v10m0 4h.01',
      text: 'Not logged in'
    });
  }

  elements.initStatus.innerHTML = items.map(item => `
    <div class="status-item ${item.status}">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="${item.icon}"/>
      </svg>
      <span>${item.text}</span>
    </div>
  `).join('');
}

/**
 * Render the initialization action buttons
 */
function renderInitActions() {
  let html = '';

  if (!state.claspInstalled) {
    html = `
      <button class="btn btn-primary btn-lg" onclick="window.claspui.openExternal('https://github.com/google/clasp#install')">
        View Installation Guide
      </button>
      <button class="btn btn-secondary btn-lg" onclick="checkSystemStatus()">
        Check Again
      </button>
    `;
  } else if (!state.isLoggedIn) {
    html = `
      <button class="btn btn-primary btn-lg" id="loginBtn">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/>
          <polyline points="10,17 15,12 10,7"/>
          <line x1="15" y1="12" x2="3" y2="12"/>
        </svg>
        <span>Login to Google</span>
      </button>
      <p style="color: var(--text-tertiary); font-size: var(--text-sm); margin-top: var(--space-md);">
        A browser window will open for Google authentication
      </p>
    `;
  }

  elements.initActions.innerHTML = html;

  // Attach login handler
  const loginBtn = document.getElementById('loginBtn');
  if (loginBtn) {
    loginBtn.addEventListener('click', handleLogin);
  }
}

// ============================================================================
// SCREEN MANAGEMENT
// ============================================================================

/**
 * Show the initialization screen
 */
function showInitScreen() {
  elements.initScreen.classList.remove('hidden');
  elements.dashboardScreen.classList.add('hidden');
  renderInitStatus();
  renderInitActions();
}

/**
 * Show the dashboard screen
 */
function showDashboard() {
  elements.initScreen.classList.add('hidden');
  elements.dashboardScreen.classList.remove('hidden');
  elements.userEmail.textContent = state.userEmail || 'Unknown';
  updateStatusBadge('connected', 'Connected');
}

/**
 * Switch between views (projects, manual, settings)
 * @param {string} viewName - View name
 */
function switchView(viewName) {
  elements.navItems.forEach(item => {
    item.classList.toggle('active', item.dataset.view === viewName);
  });

  // Hide all views
  elements.projectsView.classList.add('hidden');
  elements.projectsView.classList.remove('active');
  elements.manualView.classList.add('hidden');
  elements.manualView.classList.remove('active');
  elements.settingsView.classList.add('hidden');
  elements.settingsView.classList.remove('active');

  // Show selected view
  if (viewName === 'projects') {
    elements.projectsView.classList.remove('hidden');
    elements.projectsView.classList.add('active');
  } else if (viewName === 'manual') {
    elements.manualView.classList.remove('hidden');
    elements.manualView.classList.add('active');
    // Sync backup directory
    elements.manualBackupDir.value = state.backupDir;
  } else if (viewName === 'settings') {
    elements.settingsView.classList.remove('hidden');
    elements.settingsView.classList.add('active');
  }
}

// ============================================================================
// PROJECT MANAGEMENT
// ============================================================================

/**
 * Render the projects list
 */
function renderProjects() {
  const projects = state.filteredProjects.length > 0 || elements.searchInput.value
    ? state.filteredProjects
    : state.projects;

  elements.projectCount.textContent = `${projects.length} project${projects.length !== 1 ? 's' : ''}`;

  if (projects.length === 0) {
    elements.projectsList.classList.add('hidden');
    elements.projectsEmpty.classList.remove('hidden');
    return;
  }

  elements.projectsEmpty.classList.add('hidden');
  elements.projectsList.classList.remove('hidden');

  elements.projectsList.innerHTML = projects.map(project => `
    <div class="project-card" data-id="${project.id}">
      <div class="project-info">
        <div class="project-name">${escapeHtml(project.name)}</div>
        <div class="project-id">${project.id}</div>
      </div>
      <div class="project-actions">
        <button class="btn btn-icon btn-secondary" title="Open in Browser" data-action="open" data-url="${project.url}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
            <polyline points="15,3 21,3 21,9"/>
            <line x1="10" y1="14" x2="21" y2="3"/>
          </svg>
        </button>
        <button class="btn btn-primary" data-action="download" data-id="${project.id}" data-name="${escapeHtml(project.name)}">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7,10 12,15 17,10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          <span>Download</span>
        </button>
      </div>
    </div>
  `).join('');
}

/**
 * Filter projects based on search input
 */
function filterProjects() {
  const query = elements.searchInput.value.toLowerCase().trim();

  if (!query) {
    state.filteredProjects = [];
  } else {
    state.filteredProjects = state.projects.filter(p =>
      p.name.toLowerCase().includes(query) ||
      p.id.toLowerCase().includes(query)
    );
  }

  renderProjects();
}

/**
 * Load projects from clasp
 */
async function loadProjects() {
  elements.projectsLoading.classList.remove('hidden');
  elements.projectsList.classList.add('hidden');
  elements.projectsEmpty.classList.add('hidden');

  addLog('Fetching projects list...');

  try {
    const result = await window.claspui.listProjects();

    if (result.success) {
      state.projects = result.projects;
      state.filteredProjects = [];
      addLog(`Loaded ${result.count} projects`, 'success');
      renderProjects();
    } else {
      addLog(`Failed to load projects: ${result.error}`, 'error');
      showToast({
        title: 'Failed to load projects',
        message: result.error,
        type: 'error'
      });
      elements.projectsEmpty.classList.remove('hidden');
    }
  } catch (error) {
    addLog(`Error loading projects: ${error.message}`, 'error');
    showToast({
      title: 'Error',
      message: error.message,
      type: 'error'
    });
  } finally {
    elements.projectsLoading.classList.add('hidden');
  }
}

// ============================================================================
// MANUAL ADD
// ============================================================================

/**
 * Validate the manual script ID input
 */
async function validateManualInput() {
  const input = elements.manualInput.value.trim();

  if (!input) {
    showValidationResult(false, 'Please enter a URL or Script ID');
    return;
  }

  elements.validateBtn.disabled = true;
  elements.validateBtn.innerHTML = `
    <div class="spinner" style="width:16px;height:16px;border-width:2px;"></div>
    <span>Validating...</span>
  `;

  try {
    const result = await window.claspui.validateScriptId(input);

    if (result.success) {
      state.manualScriptId = result.scriptId;
      state.manualValidated = true;
      showValidationResult(true, `Valid Script ID: ${result.scriptId}`);
      elements.manualDownloadBtn.disabled = false;
      addLog(`Validated script ID: ${result.scriptId}`, 'success');
    } else {
      state.manualScriptId = null;
      state.manualValidated = false;
      showValidationResult(false, result.error);
      elements.manualDownloadBtn.disabled = true;
      addLog(`Validation failed: ${result.error}`, 'error');
    }
  } catch (error) {
    state.manualScriptId = null;
    state.manualValidated = false;
    showValidationResult(false, error.message);
    elements.manualDownloadBtn.disabled = true;
    addLog(`Validation error: ${error.message}`, 'error');
  } finally {
    elements.validateBtn.disabled = false;
    elements.validateBtn.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M20 6L9 17l-5-5"/>
      </svg>
      <span>Validate</span>
    `;
  }
}

/**
 * Show validation result
 * @param {boolean} success - Whether validation succeeded
 * @param {string} message - Result message
 */
function showValidationResult(success, message) {
  elements.validationResult.classList.remove('hidden', 'success', 'error');
  elements.validationResult.classList.add(success ? 'success' : 'error');
  elements.validationResult.querySelector('.validation-text').textContent = message;
}

/**
 * Handle manual download
 */
async function handleManualDownload() {
  if (!state.manualScriptId || !state.manualValidated) {
    showToast({
      title: 'Please validate first',
      message: 'Click Validate to verify the Script ID',
      type: 'warning'
    });
    return;
  }

  const projectName = elements.manualProjectName.value.trim() || `Manual_Project_${Date.now()}`;
  const backupDir = elements.manualBackupDir.value || state.backupDir;

  if (!backupDir) {
    showToast({
      title: 'No backup directory',
      message: 'Please select a backup directory',
      type: 'warning'
    });
    return;
  }

  await handleDownload(state.manualScriptId, projectName);

  // Clear form on success
  elements.manualInput.value = '';
  elements.manualProjectName.value = '';
  elements.validationResult.classList.add('hidden');
  state.manualScriptId = null;
  state.manualValidated = false;
  elements.manualDownloadBtn.disabled = true;
}

// ============================================================================
// DOWNLOAD MANAGEMENT
// ============================================================================

let currentDownloadDir = '';

/**
 * Show the download modal
 * @param {string} projectName - Project name
 */
function showDownloadModal(projectName) {
  elements.downloadProjectName.textContent = projectName;
  elements.downloadSteps.innerHTML = '';
  elements.downloadError.classList.add('hidden');
  elements.downloadCloseBtn.classList.add('hidden');
  elements.downloadOpenFolderBtn.classList.add('hidden');
  elements.downloadModal.classList.remove('hidden');
}

/**
 * Hide the download modal
 */
function hideDownloadModal() {
  elements.downloadModal.classList.add('hidden');
}

/**
 * Update download progress in the modal
 * @param {object} data - Progress data
 */
function updateDownloadProgress(data) {
  const steps = data.steps || [];

  elements.downloadSteps.innerHTML = steps.map((step, index) => `
    <div class="download-step ${step.status}">
      <div class="step-indicator">
        ${step.status === 'complete' ? '✓' : step.status === 'error' ? '✗' : index + 1}
      </div>
      <div class="step-label">${step.step}</div>
    </div>
  `).join('');

  if (data.error) {
    elements.downloadCloseBtn.classList.remove('hidden');
  }
}

/**
 * Show download error
 * @param {string} message - Error message
 */
function showDownloadError(message) {
  elements.downloadError.classList.remove('hidden');
  elements.downloadErrorText.textContent = message;
}

/**
 * Handle project download
 * @param {string} projectId - Project script ID
 * @param {string} projectName - Project name
 */
async function handleDownload(projectId, projectName) {
  const backupDir = state.backupDir || elements.manualBackupDir.value;

  if (!backupDir) {
    showToast({
      title: 'No backup directory',
      message: 'Please select a backup directory first',
      type: 'warning'
    });
    return;
  }

  showDownloadModal(projectName);
  addLog(`Starting download: ${projectName} (${projectId})`);

  try {
    const result = await window.claspui.downloadProject({
      projectId,
      projectName,
      backupDir
    });

    if (result.success) {
      currentDownloadDir = result.projectDir;
      
      const codeFilesCount = result.codeFiles?.length || 0;
      addLog(`Download complete: ${result.files.length} files (${codeFilesCount} code files)`, 'success');

      if (result.mergeResult?.outputFile) {
        addLog(`Merged ${result.mergeResult.filesMerged} files into ${result.mergeResult.outputFileName}`, 'success');
      }

      showToast({
        title: 'Download complete!',
        message: `${projectName} - ${codeFilesCount} code files saved`,
        type: 'success'
      });

      elements.downloadCloseBtn.classList.remove('hidden');
      elements.downloadOpenFolderBtn.classList.remove('hidden');
    } else {
      addLog(`Download failed: ${result.error}`, 'error');
      
      // Log debug info if available
      if (result.debugInfo) {
        addLog(`Debug stdout: ${result.debugInfo.stdout}`, 'error');
        addLog(`Debug stderr: ${result.debugInfo.stderr}`, 'error');
      }

      showDownloadError(result.error);
      showToast({
        title: 'Download failed',
        message: result.error,
        type: 'error'
      });
      elements.downloadCloseBtn.classList.remove('hidden');
    }
  } catch (error) {
    addLog(`Download error: ${error.message}`, 'error');
    showDownloadError(error.message);
    showToast({
      title: 'Error',
      message: error.message,
      type: 'error'
    });
    elements.downloadCloseBtn.classList.remove('hidden');
  }
}

// ============================================================================
// AUTHENTICATION
// ============================================================================

/**
 * Handle login
 */
async function handleLogin() {
  const loginBtn = document.getElementById('loginBtn');
  if (loginBtn) {
    loginBtn.disabled = true;
    loginBtn.innerHTML = `
      <div class="spinner" style="width:18px;height:18px;border-width:2px;"></div>
      <span>Opening browser...</span>
    `;
  }

  updateStatusBadge('checking', 'Logging in...');
  addLog('Starting login process...');
  addLog('A browser window should open for Google authentication');

  try {
    const result = await window.claspui.login();

    // Log detailed result info
    addLog(`Login result: success=${result.success}, alreadyLoggedIn=${result.alreadyLoggedIn || false}`);
    if (result.email) addLog(`Email: ${result.email}`);
    if (result.authUrl) addLog(`Auth URL provided: ${result.authUrl ? 'yes' : 'no'}`);
    if (result.stdout) addLog(`stdout: ${result.stdout.substring(0, 200)}...`);
    if (result.stderr) addLog(`stderr: ${result.stderr.substring(0, 200)}...`);

    if (result.success) {
      state.isLoggedIn = true;
      state.userEmail = result.email || 'Authenticated';
      
      if (result.alreadyLoggedIn) {
        addLog(`Already logged in as: ${result.email}`, 'success');
        showToast({
          title: 'Already logged in',
          message: `Logged in as ${result.email}`,
          type: 'success'
        });
      } else {
        addLog(`Login successful: ${result.email}`, 'success');
        showToast({
          title: 'Login successful',
          message: `Logged in as ${result.email}`,
          type: 'success'
        });
      }
      
      showDashboard();
      loadProjects();
    } else {
      addLog(`Login failed: ${result.error || result.message}`, 'error');
      
      // Show more helpful message
      let message = result.error || result.message;
      if (result.authUrl) {
        message = 'Please complete authentication in your browser, then click Login again';
      }
      
      showToast({
        title: 'Login not completed',
        message: message,
        type: 'warning',
        duration: 6000
      });
      
      updateStatusBadge('disconnected', 'Not connected');
      renderInitActions();
    }
  } catch (error) {
    addLog(`Login error: ${error.message}`, 'error');
    showToast({
      title: 'Error',
      message: error.message,
      type: 'error'
    });
    updateStatusBadge('disconnected', 'Error');
    renderInitActions();
  }
}

/**
 * Handle logout
 */
async function handleLogout() {
  addLog('Logging out...');

  try {
    await window.claspui.logout();
    state.isLoggedIn = false;
    state.userEmail = null;
    state.projects = [];
    addLog('Logged out successfully', 'success');
    showToast({
      title: 'Logged out',
      type: 'success'
    });
    updateStatusBadge('disconnected', 'Disconnected');
    showInitScreen();
  } catch (error) {
    addLog(`Logout error: ${error.message}`, 'error');
  }
}

// ============================================================================
// SYSTEM STATUS
// ============================================================================

/**
 * Check system status (clasp installation, login status)
 */
async function checkSystemStatus() {
  updateStatusBadge('checking', 'Checking...');
  addLog('Checking system status...');

  try {
    const status = await window.claspui.checkStatus();

    state.claspInstalled = status.clasp.installed;
    state.claspVersion = status.clasp.version;
    state.isLoggedIn = status.login.loggedIn;
    state.userEmail = status.login.email;
    state.backupDir = status.backupDir;

    elements.backupDirInput.value = state.backupDir;
    elements.manualBackupDir.value = state.backupDir;

    addLog(`clasp: ${state.claspInstalled ? `v${state.claspVersion}` : 'not found'}`);
    addLog(`Login: ${state.isLoggedIn ? state.userEmail : 'not logged in'}`);

    if (!state.claspInstalled) {
      updateStatusBadge('disconnected', 'clasp not found');
      showInitScreen();
    } else if (!state.isLoggedIn) {
      updateStatusBadge('disconnected', 'Not logged in');
      showInitScreen();
    } else {
      updateStatusBadge('connected', 'Connected');
      showDashboard();
      loadProjects();
    }
  } catch (error) {
    addLog(`Status check error: ${error.message}`, 'error');
    updateStatusBadge('disconnected', 'Error');
    showInitScreen();
  }
}

/**
 * Load app info
 */
async function loadAppInfo() {
  try {
    const info = await window.claspui.getAppInfo();
    elements.appVersion.textContent = info.version;
    elements.appPlatform.textContent = `${info.platform} (${info.arch})`;
    elements.appElectron.textContent = info.electronVersion;
  } catch (error) {
    console.error('Failed to load app info:', error);
  }
}

// ============================================================================
// EVENT LISTENERS
// ============================================================================

/**
 * Escape HTML to prevent XSS
 * @param {string} text - Text to escape
 * @returns {string} - Escaped text
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Initialize event listeners
 */
function initEventListeners() {
  // Navigation
  elements.navItems.forEach(item => {
    item.addEventListener('click', () => switchView(item.dataset.view));
  });

  // Logout
  elements.logoutBtn.addEventListener('click', handleLogout);

  // Search
  elements.searchInput.addEventListener('input', filterProjects);

  // Refresh
  elements.refreshBtn.addEventListener('click', loadProjects);

  // Select directory (Projects view)
  elements.selectDirBtn.addEventListener('click', async () => {
    const result = await window.claspui.selectDirectory();
    if (result.success) {
      state.backupDir = result.path;
      elements.backupDirInput.value = result.path;
      elements.manualBackupDir.value = result.path;
      addLog(`Backup directory set: ${result.path}`, 'success');
    }
  });

  // Select directory (Manual view)
  elements.manualSelectDirBtn.addEventListener('click', async () => {
    const result = await window.claspui.selectDirectory();
    if (result.success) {
      state.backupDir = result.path;
      elements.backupDirInput.value = result.path;
      elements.manualBackupDir.value = result.path;
      addLog(`Backup directory set: ${result.path}`, 'success');
    }
  });

  // Manual Add - Validate
  elements.validateBtn.addEventListener('click', validateManualInput);

  // Manual Add - Download
  elements.manualDownloadBtn.addEventListener('click', handleManualDownload);

  // Manual Add - Input changes (reset validation)
  elements.manualInput.addEventListener('input', () => {
    state.manualScriptId = null;
    state.manualValidated = false;
    elements.manualDownloadBtn.disabled = true;
    elements.validationResult.classList.add('hidden');
  });

  // Manual Add - Enter key to validate
  elements.manualInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      validateManualInput();
    }
  });

  // Projects list delegation
  elements.projectsList.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;

    const action = btn.dataset.action;

    if (action === 'open') {
      window.claspui.openExternal(btn.dataset.url);
    } else if (action === 'download') {
      handleDownload(btn.dataset.id, btn.dataset.name);
    }
  });

  // Download modal
  elements.downloadCloseBtn.addEventListener('click', hideDownloadModal);
  elements.downloadOpenFolderBtn.addEventListener('click', () => {
    if (currentDownloadDir) {
      window.claspui.openFolder(currentDownloadDir);
    }
    hideDownloadModal();
  });
  elements.downloadModal.querySelector('.modal-backdrop').addEventListener('click', () => {
    if (!elements.downloadCloseBtn.classList.contains('hidden')) {
      hideDownloadModal();
    }
  });

  // Debug toggle
  elements.debugToggle.addEventListener('change', (e) => {
    state.debugEnabled = e.target.checked;
    elements.debugSection.classList.toggle('visible', state.debugEnabled);

    if (state.debugEnabled) {
      elements.debugLogs.querySelector('pre').textContent = state.debugLogs.join('\n') || 'No logs yet...';
    }
  });

  // Clear logs
  elements.clearLogsBtn.addEventListener('click', () => {
    state.debugLogs = [];
    elements.debugLogs.querySelector('pre').textContent = 'Logs cleared.';
  });

  // Download progress listener
  window.claspui.onDownloadProgress(updateDownloadProgress);
}

// ============================================================================
// INITIALIZATION
// ============================================================================

document.addEventListener('DOMContentLoaded', () => {
  initEventListeners();
  loadAppInfo();
  checkSystemStatus();
});
