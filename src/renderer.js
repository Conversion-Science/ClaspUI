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
  defaultDir: '',
  debugEnabled: false,
  debugLogs: [],
  manualScriptId: null,
  manualValidated: false,
  manualProjectName: null,
  validationPending: false,
  // Push state
  pushFolderPath: '',
  pushScriptId: '',
  pushConfig: null
};

// Debounce timer for auto-validation
let validationDebounceTimer = null;
const VALIDATION_DEBOUNCE_MS = 500;

// Current download directory for modal
let currentDownloadDir = null;

// ============================================================================
// DOM ELEMENTS
// ============================================================================

const elements = {
  statusBadge: document.getElementById('statusBadge'),
  initScreen: document.getElementById('initScreen'),
  dashboardScreen: document.getElementById('dashboardScreen'),
  initStatus: document.getElementById('initStatus'),
  initActions: document.getElementById('initActions'),
  userEmail: document.getElementById('userEmail'),
  navItems: document.querySelectorAll('.nav-item'),
  projectsView: document.getElementById('projectsView'),
  manualView: document.getElementById('manualView'),
  pushView: document.getElementById('pushView'),
  settingsView: document.getElementById('settingsView'),
  githubView: document.getElementById('githubView'),
  ideView: document.getElementById('ideView'),
  projectCount: document.getElementById('projectCount'),
  searchInput: document.getElementById('searchInput'),
  refreshBtn: document.getElementById('refreshBtn'),
  backupDirInput: document.getElementById('backupDirInput'),
  selectDirBtn: document.getElementById('selectDirBtn'),
  projectsLoading: document.getElementById('projectsLoading'),
  projectsEmpty: document.getElementById('projectsEmpty'),
  projectsList: document.getElementById('projectsList'),
  manualInput: document.getElementById('manualInput'),
  manualProjectName: document.getElementById('manualProjectName'),
  manualBackupDir: document.getElementById('manualBackupDir'),
  manualSelectDirBtn: document.getElementById('manualSelectDirBtn'),
  validateBtn: document.getElementById('validateBtn'),
  manualDownloadBtn: document.getElementById('manualDownloadBtn'),
  validationResult: document.getElementById('validationResult'),
  // Push elements
  pushSelectFolderBtn: document.getElementById('pushSelectFolderBtn'),
  pushFolderPath: document.getElementById('pushFolderPath'),
  pushScriptId: document.getElementById('pushScriptId'),
  pushBtn: document.getElementById('pushBtn'),
  pushResult: document.getElementById('pushResult'),
  // IDE elements
  ideOpenProjectBtn: document.getElementById('ideOpenProjectBtn'),
  ideOpenByIdBtn: document.getElementById('ideOpenByIdBtn'),
  ideProjectLabel: document.getElementById('ideProjectLabel'),
  ideProjectName: document.getElementById('ideProjectName'),
  ideFileTree: document.getElementById('ideFileTree'),
  ideCurrentFileName: document.getElementById('ideCurrentFileName'),
  ideSaveStatus: document.getElementById('ideSaveStatus'),
  ideMonacoContainer: document.getElementById('ideMonacoContainer'),
  // Settings elements
  debugToggle: document.getElementById('debugToggle'),
  debugSection: document.getElementById('debugSection'),
  debugLogs: document.getElementById('debugLogs'),
  clearLogsBtn: document.getElementById('clearLogsBtn'),
  appVersion: document.getElementById('appVersion'),
  appPlatform: document.getElementById('appPlatform'),
  appElectron: document.getElementById('appElectron'),
  defaultDirInput: document.getElementById('defaultDirInput'),
  defaultDirSelectBtn: document.getElementById('defaultDirSelectBtn'),
  defaultDirSaveBtn: document.getElementById('defaultDirSaveBtn'),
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

function addLog(message, type = 'info') {
  const timestamp = new Date().toLocaleTimeString();
  const logEntry = `[${timestamp}] [${type.toUpperCase()}] ${message}`;
  state.debugLogs.push(logEntry);

  if (state.debugEnabled && elements.debugLogs) {
    const pre = elements.debugLogs.querySelector('pre');
    if (pre) {
      pre.textContent = state.debugLogs.join('\n');
      elements.debugLogs.scrollTop = elements.debugLogs.scrollHeight;
    }
  }

  console.log(logEntry);
}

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
  toast.querySelector('.toast-close').addEventListener('click', () => removeToast(toast));
  setTimeout(() => removeToast(toast), duration);
}

function removeToast(toast) {
  toast.classList.add('removing');
  setTimeout(() => toast.remove(), 200);
}

function updateStatusBadge(status, text) {
  elements.statusBadge.className = `status-badge ${status}`;
  elements.statusBadge.querySelector('.status-text').textContent = text;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ============================================================================
// MODAL SYSTEM
// ============================================================================

/**
 * Show a custom modal dialog
 * @param {string} title - Modal title
 * @param {string} content - HTML content for the modal body
 * @param {Array} buttons - Array of button configurations {text, action, primary, danger}
 */
function showModal(title, content, buttons = []) {
  // Remove existing modal if any
  const existingModal = document.getElementById('customModal');
  if (existingModal) {
    existingModal.remove();
  }

  const modal = document.createElement('div');
  modal.id = 'customModal';
  modal.className = 'modal';
  
  const buttonsHtml = buttons.map(btn => {
    const btnClass = btn.danger ? 'btn btn-danger' : (btn.primary ? 'btn btn-primary' : 'btn btn-secondary');
    return `<button class="${btnClass}" data-action="${btn.text}">${btn.text}</button>`;
  }).join('');

  modal.innerHTML = `
    <div class="modal-backdrop"></div>
    <div class="modal-content">
      <div class="modal-header">
        <h3>${title}</h3>
      </div>
      <div class="modal-body">
        ${content}
      </div>
      <div class="modal-footer">
        ${buttonsHtml}
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  // Add event listeners to buttons
  buttons.forEach(btn => {
    const buttonEl = modal.querySelector(`[data-action="${btn.text}"]`);
    if (buttonEl && btn.action) {
      buttonEl.addEventListener('click', () => {
        btn.action();
        if (!btn.keepOpen) {
          hideModal('customModal');
        }
      });
    }
  });

  // Close on backdrop click (unless explicitly prevented)
  modal.querySelector('.modal-backdrop').addEventListener('click', () => {
    hideModal('customModal');
  });
}

/**
 * Show a confirmation modal
 * @param {string} title - Confirmation title
 * @param {string} message - Confirmation message
 * @param {Function} onConfirm - Callback when confirmed
 * @param {string} confirmText - Text for confirm button (default: 'Confirm')
 * @param {string} cancelText - Text for cancel button (default: 'Cancel')
 * @param {boolean} isDangerous - Whether this is a dangerous action (red button)
 */
function showConfirmModal(title, message, onConfirm, confirmText = 'Confirm', cancelText = 'Cancel', isDangerous = false) {
  // Remove existing modal if any
  const existingModal = document.getElementById('confirmModal');
  if (existingModal) {
    existingModal.remove();
  }

  const modal = document.createElement('div');
  modal.id = 'confirmModal';
  modal.className = 'modal';

  const iconColor = isDangerous ? 'var(--error)' : 'var(--warning)';
  const iconBg = isDangerous ? 'var(--error-bg)' : 'var(--warning-bg)';

  modal.innerHTML = `
    <div class="modal-backdrop"></div>
    <div class="modal-content confirm-modal">
      <div class="modal-body">
        <div class="confirm-icon" style="background: ${iconBg}; color: ${iconColor};">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 9v4m0 4h.01M12 2l10 18H2L12 2z"/>
          </svg>
        </div>
        <div class="confirm-title">${title}</div>
        <p class="confirm-message">${message}</p>
      </div>
      <div class="modal-footer">
        <button class="btn btn-secondary" id="confirmCancelBtn">${cancelText}</button>
        <button class="btn ${isDangerous ? 'btn-danger' : 'btn-primary'}" id="confirmOkBtn">${confirmText}</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  // Event listeners
  modal.querySelector('#confirmCancelBtn').addEventListener('click', () => {
    hideModal('confirmModal');
  });

  modal.querySelector('#confirmOkBtn').addEventListener('click', () => {
    hideModal('confirmModal');
    if (onConfirm) onConfirm();
  });

  modal.querySelector('.modal-backdrop').addEventListener('click', () => {
    hideModal('confirmModal');
  });
}

/**
 * Hide a modal by ID
 */
function hideModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.remove();
  }
}

// ============================================================================
// SCREEN MANAGEMENT
// ============================================================================

function showInitScreen() {
  elements.initScreen.classList.remove('hidden');
  elements.dashboardScreen.classList.add('hidden');
  renderInitStatus();
  renderInitActions();
}

function showDashboard() {
  elements.initScreen.classList.add('hidden');
  elements.dashboardScreen.classList.remove('hidden');
  elements.userEmail.textContent = state.userEmail || 'Unknown';
  updateStatusBadge('connected', 'Connected');
}

function switchView(viewName) {
  elements.navItems.forEach(item => {
    item.classList.toggle('active', item.dataset.view === viewName);
  });

  // Hide all views
  ['projectsView', 'manualView', 'pushView', 'settingsView', 'githubView', 'ideView'].forEach(view => {
    if (elements[view]) {
      elements[view].classList.add('hidden');
      elements[view].classList.remove('active');
    }
  });

  // Show selected view
  const viewMap = {
    projects: elements.projectsView,
    manual: elements.manualView,
    push: elements.pushView,
    settings: elements.settingsView,
    github: elements.githubView,
    ide: elements.ideView
  };

  if (viewMap[viewName]) {
    viewMap[viewName].classList.remove('hidden');
    viewMap[viewName].classList.add('active');

    // Sync backup directory when switching to manual view
    if (viewName === 'manual' && elements.manualBackupDir) {
      elements.manualBackupDir.value = state.backupDir || state.defaultDir;
    }

    // Monaco's automaticLayout only reacts to window resize, not the container
    // going from display:none to visible, so force a relayout here.
    if (viewName === 'ide' && ideEditor) {
      ideEditor.layout();
    }
  }
}

// ============================================================================
// INITIALIZATION STATUS
// ============================================================================

function renderInitStatus() {
  const items = [];

  if (state.claspInstalled) {
    items.push({ status: 'success', icon: 'M20 6L9 17l-5-5', text: `clasp v${state.claspVersion} installed` });
  } else {
    items.push({ status: 'error', icon: 'M18 6L6 18M6 6l12 12', text: 'clasp not found - install with: npm i -g @google/clasp' });
  }

  if (state.isLoggedIn) {
    items.push({ status: 'success', icon: 'M20 6L9 17l-5-5', text: `Logged in as ${state.userEmail}` });
  } else if (state.claspInstalled) {
    items.push({ status: 'pending', icon: 'M12 2v10m0 4h.01', text: 'Not logged in' });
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

function renderInitActions() {
  let html = '';

  if (!state.claspInstalled) {
    html = `
      <div style="display: flex; flex-direction: column; gap: var(--space-md); align-items: center;">
        <button class="btn btn-primary btn-lg" id="autoInstallBtn">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7,10 12,15 17,10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          <span>Install Clasp Automatically</span>
        </button>
        
        <div style="display: flex; gap: var(--space-sm);">
          <button class="btn btn-secondary" onclick="window.claspui.openExternal('https://github.com/google/clasp#install')">
            View Manual Guide
          </button>
          <button class="btn btn-secondary" onclick="checkSystemStatus()">
            Check Again
          </button>
        </div>
        
        <p style="color: var(--text-tertiary); font-size: var(--text-sm); margin-top: var(--space-sm);">
          Automatic installation may require administrator privileges
        </p>
      </div>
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

  const loginBtn = document.getElementById('loginBtn');
  if (loginBtn) {
    loginBtn.addEventListener('click', handleLogin);
  }

  // ADD THIS: Attach auto-install handler
  const autoInstallBtn = document.getElementById('autoInstallBtn');
  if (autoInstallBtn) {
    autoInstallBtn.addEventListener('click', handleAutoInstall);
  }
}

// ============================================================================
// PROJECT MANAGEMENT
// ============================================================================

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
      showToast({ title: 'Failed to load projects', message: result.error, type: 'error' });
      elements.projectsEmpty.classList.remove('hidden');
    }
  } catch (error) {
    addLog(`Error loading projects: ${error.message}`, 'error');
    showToast({ title: 'Error', message: error.message, type: 'error' });
  } finally {
    elements.projectsLoading.classList.add('hidden');
  }
}

// ============================================================================
// MANUAL ADD - WITH AUTO-VALIDATION
// ============================================================================

/**
 * Validate the manual script ID input (can be called manually or auto-triggered)
 */
async function validateManualInput(isAutoValidate = false) {
  const input = elements.manualInput.value.trim();

  if (!input) {
    if (!isAutoValidate) {
      showValidationResult(false, 'Please enter a URL or Script ID');
    }
    return;
  }

  // Show validating state
  state.validationPending = true;
  elements.validateBtn.disabled = true;
  elements.validateBtn.innerHTML = `
    <div class="spinner" style="width:16px;height:16px;border-width:2px;"></div>
    <span>Validating...</span>
  `;
  
  if (isAutoValidate) {
    showValidationResult('pending', 'Validating...');
  }

  try {
    const result = await window.claspui.validateScriptId(input);

    if (result.success) {
      state.manualScriptId = result.scriptId;
      state.manualValidated = true;
      showValidationResult(true, 'Valid');
      elements.manualDownloadBtn.disabled = false;
      addLog(`Validated script ID: ${result.scriptId}`, 'success');
      
      // Auto-fetch project name
      await fetchProjectName(result.scriptId);
    } else {
      state.manualScriptId = null;
      state.manualValidated = false;
      showValidationResult(false, 'Invalid');
      elements.manualDownloadBtn.disabled = true;
      if (!isAutoValidate) {
        addLog(`Validation failed: ${result.error}`, 'error');
      }
    }
  } catch (error) {
    state.manualScriptId = null;
    state.manualValidated = false;
    showValidationResult(false, 'Invalid');
    elements.manualDownloadBtn.disabled = true;
    if (!isAutoValidate) {
      addLog(`Validation error: ${error.message}`, 'error');
    }
  } finally {
    state.validationPending = false;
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
 * Fetch project name from clasp list using script ID
 */
async function fetchProjectName(scriptId) {
  try {
    addLog(`Fetching project name for ${scriptId}...`);
    const result = await window.claspui.getProjectName(scriptId);
    
    if (result.success && result.name) {
      state.manualProjectName = result.name;
      elements.manualProjectName.value = result.name;
      addLog(`Found project name: ${result.name}`, 'success');
      
      // Update validation result to show just "Valid" with name context
      showValidationResult(true, `Valid - ${result.name}`);
    } else {
      addLog('Project name not found in your account', 'info');
    }
  } catch (error) {
    addLog(`Could not fetch project name: ${error.message}`, 'info');
  }
}

/**
 * Handle input change with debounced auto-validation
 */
function handleManualInputChange() {
  // Clear previous timer
  if (validationDebounceTimer) {
    clearTimeout(validationDebounceTimer);
  }
  
  // Reset validation state
  state.manualScriptId = null;
  state.manualValidated = false;
  state.manualProjectName = null;
  elements.manualDownloadBtn.disabled = true;
  
  const input = elements.manualInput.value.trim();
  
  if (!input) {
    elements.validationResult.classList.add('hidden');
    return;
  }
  
  // Show pending state immediately
  showValidationResult('pending', 'Will validate automatically...');
  
  // Debounce auto-validation
  validationDebounceTimer = setTimeout(() => {
    validateManualInput(true);
  }, VALIDATION_DEBOUNCE_MS);
}

function showValidationResult(success, message) {
  elements.validationResult.classList.remove('hidden', 'success', 'error', 'pending');
  
  if (success === 'pending') {
    elements.validationResult.classList.add('pending');
    elements.validationResult.querySelector('.validation-icon').innerHTML = `
      <div class="spinner" style="width:16px;height:16px;border-width:2px;"></div>
    `;
  } else {
    elements.validationResult.classList.add(success ? 'success' : 'error');
    elements.validationResult.querySelector('.validation-icon').innerHTML = success
      ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6L9 17l-5-5"/></svg>`
      : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>`;
  }
  
  elements.validationResult.querySelector('.validation-text').textContent = message;
}

async function handleManualDownload() {
  if (!state.manualScriptId || !state.manualValidated) {
    showToast({ title: 'Please validate first', message: 'Click Validate to verify the Script ID', type: 'warning' });
    return;
  }

  const projectName = elements.manualProjectName.value.trim() || `Manual_Project_${Date.now()}`;
  const backupDir = elements.manualBackupDir.value || state.backupDir || state.defaultDir;

  if (!backupDir) {
    showToast({ title: 'No backup directory', message: 'Please select a backup directory', type: 'warning' });
    return;
  }

  await handleDownload(state.manualScriptId, projectName);

  // Clear form
  elements.manualInput.value = '';
  elements.manualProjectName.value = '';
  state.manualScriptId = null;
  state.manualValidated = false;
  state.manualProjectName = null;
  elements.validationResult.classList.add('hidden');
  elements.manualDownloadBtn.disabled = true;
}

// ============================================================================
// PUSH CODE
// ============================================================================

async function handleSelectFolderForPush() {
  try {
    const result = await window.claspui.selectFolderForPush();
    
    if (result.canceled) {
      return;
    }
    
    if (!result.success) {
      showToast({ title: 'Invalid Folder', message: result.error, type: 'error' });
      elements.pushFolderPath.value = '';
      elements.pushBtn.disabled = true;
      document.getElementById('pushScriptIdGroup').style.display = 'none';
      return;
    }
    
    // Valid folder with .clasp.json
    state.pushFolderPath = result.path;
    state.pushScriptId = result.scriptId;
    state.pushConfig = result.config;
    
    elements.pushFolderPath.value = result.path;
    elements.pushScriptId.textContent = result.scriptId;
    document.getElementById('pushScriptIdGroup').style.display = 'block';
    elements.pushBtn.disabled = false;
    
    addLog(`Selected push folder: ${result.path}`, 'success');
    addLog(`Script ID: ${result.scriptId}`, 'info');
    
  } catch (error) {
    showToast({ title: 'Error', message: error.message, type: 'error' });
  }
}

async function handlePush() {
  if (!state.pushFolderPath || !state.pushScriptId) {
    showToast({ title: 'No folder selected', message: 'Please select a project folder first', type: 'warning' });
    return;
  }
  
  const pushResultEl = elements.pushResult;
  pushResultEl.classList.remove('hidden', 'success', 'error');
  pushResultEl.classList.add('pending');
  pushResultEl.innerHTML = `
    <div class="spinner" style="width:16px;height:16px;border-width:2px;"></div>
    <span>Pushing to Apps Script...</span>
  `;
  
  elements.pushBtn.disabled = true;
  
  addLog(`Starting push from: ${state.pushFolderPath}`);
  
  try {
    const result = await window.claspui.pushProject({ folderPath: state.pushFolderPath });
    
    if (result.success) {
      pushResultEl.classList.remove('pending');
      pushResultEl.classList.add('success');
      pushResultEl.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M20 6L9 17l-5-5"/>
        </svg>
        <span>Successfully pushed ${result.filesPushed} files to Apps Script</span>
      `;
      
      addLog(`Push successful: ${result.filesPushed} files pushed`, 'success');
      showToast({ title: 'Push successful', message: `${result.filesPushed} files pushed to Apps Script`, type: 'success' });
    } else {
      pushResultEl.classList.remove('pending');
      pushResultEl.classList.add('error');
      pushResultEl.innerHTML = `
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"/>
          <line x1="12" y1="8" x2="12" y2="12"/>
          <line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
        <span>${result.error}</span>
      `;
      
      addLog(`Push failed: ${result.error}`, 'error');
      showToast({ title: 'Push failed', message: result.error, type: 'error' });
    }
  } catch (error) {
    pushResultEl.classList.remove('pending');
    pushResultEl.classList.add('error');
    pushResultEl.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="12" cy="12" r="10"/>
        <line x1="12" y1="8" x2="12" y2="12"/>
        <line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
      <span>${error.message}</span>
    `;
    
    addLog(`Push error: ${error.message}`, 'error');
    showToast({ title: 'Error', message: error.message, type: 'error' });
  } finally {
    elements.pushBtn.disabled = false;
  }
}

// ============================================================================
// DOWNLOAD
// ============================================================================

function showDownloadModal(projectName) {
  currentDownloadDir = null;
  elements.downloadProjectName.textContent = projectName;
  elements.downloadSteps.innerHTML = '';
  elements.downloadError.classList.add('hidden');
  elements.downloadCloseBtn.classList.add('hidden');
  elements.downloadOpenFolderBtn.classList.add('hidden');
  elements.downloadModal.classList.remove('hidden');
}

function hideDownloadModal() {
  elements.downloadModal.classList.add('hidden');
}

function updateDownloadProgress(data) {
  const stepsHtml = data.steps.map((step, index) => `
    <div class="download-step ${step.status}">
      <div class="step-indicator">
        ${step.status === 'running' 
          ? '<div class="spinner" style="width:16px;height:16px;border-width:2px;"></div>'
          : step.status === 'complete'
            ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M20 6L9 17l-5-5"/></svg>'
            : step.status === 'error'
              ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M18 6L6 18M6 6l12 12"/></svg>'
              : index + 1
        }
      </div>
      <span class="step-label">${step.step}</span>
    </div>
  `).join('');
  
  elements.downloadSteps.innerHTML = stepsHtml;
}

function showDownloadError(error) {
  elements.downloadError.classList.remove('hidden');
  elements.downloadErrorText.textContent = error;
}

async function handleDownload(projectId, projectName) {
  const backupDir = elements.backupDirInput?.value || elements.manualBackupDir?.value || state.backupDir || state.defaultDir;

  if (!backupDir) {
    showToast({ title: 'No backup directory', message: 'Please select a backup directory first', type: 'warning' });
    return;
  }

  showDownloadModal(projectName);
  addLog(`Starting download: ${projectName}`);

  try {
    const result = await window.claspui.downloadProject({
      projectId,
      projectName,
      backupDir
    });

    if (result.success) {
      currentDownloadDir = result.projectDir;
      const codeFilesCount = result.codeFiles?.length || 0;
      addLog(`Downloaded ${codeFilesCount} code files to ${result.projectDir}`, 'success');

      if (result.mergeResult?.outputFile) {
        addLog(`Merged ${result.mergeResult.filesMerged} files into ${result.mergeResult.outputFileName}`, 'success');
      }

      showToast({ title: 'Download complete!', message: `${projectName} - ${codeFilesCount} code files saved`, type: 'success' });
      elements.downloadCloseBtn.classList.remove('hidden');
      elements.downloadOpenFolderBtn.classList.remove('hidden');
    } else {
      addLog(`Download failed: ${result.error}`, 'error');
      showDownloadError(result.error);
      showToast({ title: 'Download failed', message: result.error, type: 'error' });
      elements.downloadCloseBtn.classList.remove('hidden');
    }
  } catch (error) {
    addLog(`Download error: ${error.message}`, 'error');
    showDownloadError(error.message);
    showToast({ title: 'Error', message: error.message, type: 'error' });
    elements.downloadCloseBtn.classList.remove('hidden');
  }
}

// ============================================================================
// AUTHENTICATION
// ============================================================================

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

  try {
    const result = await window.claspui.login();

    if (result.success) {
      state.isLoggedIn = true;
      state.userEmail = result.email || 'Authenticated';
      addLog(`Login successful: ${result.email}`, 'success');
      showToast({ title: 'Login successful', message: `Logged in as ${result.email}`, type: 'success' });
      showDashboard();
      loadProjects();
    } else {
      addLog(`Login failed: ${result.error || result.message}`, 'error');
      showToast({ title: 'Login not completed', message: result.message || 'Please try again', type: 'warning', duration: 6000 });
      updateStatusBadge('disconnected', 'Not connected');
      renderInitActions();
    }
  } catch (error) {
    addLog(`Login error: ${error.message}`, 'error');
    showToast({ title: 'Error', message: error.message, type: 'error' });
    updateStatusBadge('disconnected', 'Error');
    renderInitActions();
  }
}

/**
 * Handle logout with confirmation
 */
async function handleLogout() {
  showConfirmModal(
    'Confirm Logout',
    'Are you sure you want to logout? You will need to authenticate again to access your projects.',
    async () => {
      addLog('Logging out...');

      try {
        await window.claspui.logout();
        state.isLoggedIn = false;
        state.userEmail = null;
        state.projects = [];
        addLog('Logged out successfully', 'success');
        showToast({ title: 'Logged out', type: 'success' });
        updateStatusBadge('disconnected', 'Disconnected');
        showInitScreen();
      } catch (error) {
        addLog(`Logout error: ${error.message}`, 'error');
        showToast({ title: 'Error', message: error.message, type: 'error' });
      }
    },
    'Logout',
    'Cancel',
    true // isDangerous - makes the button red
  );
}

// ============================================================================
// SETTINGS
// ============================================================================

async function handleSelectDefaultDir() {
  const result = await window.claspui.selectDirectory();
  if (result.success) {
    elements.defaultDirInput.value = result.path;
  }
}

async function handleSaveDefaultDir() {
  const newDir = elements.defaultDirInput.value.trim();
  
  if (!newDir) {
    showToast({ title: 'Invalid directory', message: 'Please enter a directory path', type: 'warning' });
    return;
  }
  
  try {
    const result = await window.claspui.setDefaultDir(newDir);
    
    if (result.success) {
      state.defaultDir = result.path;
      state.backupDir = result.path;
      
      // Sync to other inputs
      if (elements.backupDirInput) elements.backupDirInput.value = result.path;
      if (elements.manualBackupDir) elements.manualBackupDir.value = result.path;
      
      addLog(`Default directory saved: ${result.path}`, 'success');
      showToast({ title: 'Settings saved', message: 'Default directory updated', type: 'success' });
    } else {
      showToast({ title: 'Error', message: result.error, type: 'error' });
    }
  } catch (error) {
    showToast({ title: 'Error', message: error.message, type: 'error' });
  }
}

// ============================================================================
// SYSTEM STATUS
// ============================================================================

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
    state.defaultDir = status.backupDir;

    // Update all directory inputs
    if (elements.backupDirInput) elements.backupDirInput.value = state.backupDir;
    if (elements.manualBackupDir) elements.manualBackupDir.value = state.backupDir;
    if (elements.defaultDirInput) elements.defaultDirInput.value = state.backupDir;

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

async function loadAppInfo() {
  try {
    const info = await window.claspui.getAppInfo();
    if (elements.appVersion) elements.appVersion.textContent = info.version;
    if (elements.appPlatform) elements.appPlatform.textContent = `${info.platform} (${info.arch})`;
    if (elements.appElectron) elements.appElectron.textContent = info.electronVersion;
  } catch (error) {
    console.error('Failed to load app info:', error);
  }
}

// ============================================================================
// IDE (Monaco Editor & File Explorer)
// ============================================================================

let ideEditor = null;
let ideCurrentFilePath = null;
let ideSaveTimer = null;
const ideFileModels = {}; // filePath -> monaco.editor.ITextModel, keeps undo/redo history per file

function ideGetLanguage(filePath) {
  const ext = filePath.split('.').pop().toLowerCase();
  const map = { gs: 'javascript', js: 'javascript', ts: 'typescript', html: 'html', css: 'css', json: 'json' };
  return map[ext] || 'plaintext';
}

function initMonaco() {
  if (typeof require === 'undefined' || !require.config) {
    console.error('Monaco loader not found - vendor/vs/loader.js failed to load');
    return;
  }

  // Explicitly resolving the worker's URL (rather than relying on Monaco's
  // default AMD-relative computation) keeps it pointed at our vendored copy.
  self.MonacoEnvironment = {
    getWorkerUrl: (moduleId, label) => new URL('vendor/vs/base/worker/workerMain.js', document.baseURI).href
  };

  require.config({ paths: { vs: 'vendor/vs' } });
  require(['vs/editor/editor.main'], () => {
    // Apps Script globals (SpreadsheetApp, DriveApp, etc.) aren't in Monaco's
    // default TS lib, so semantic validation would flag them as undefined.
    // Syntax validation (real typos/mismatched braces) stays on.
    monaco.languages.typescript.javascriptDefaults.setDiagnosticsOptions({
      noSemanticValidation: true
    });

    ideEditor = monaco.editor.create(elements.ideMonacoContainer, {
      value: '// Open a project, then select a file from the Explorer to begin editing.',
      language: 'javascript',
      theme: 'vs-dark',
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      fontFamily: "'JetBrains Mono', monospace",
      readOnly: true
    });

    // Monaco measures glyph widths at creation time. 'JetBrains Mono' loads
    // asynchronously via the Google Fonts <link>, so if it swaps in after that
    // measurement, the cached widths go stale and the cursor drifts from the
    // text it's actually next to. Re-measuring once the font is ready fixes it.
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => monaco.editor.remeasureFonts());
    }
  });
}

function ideSetSaveStatus(status, text) {
  if (!elements.ideSaveStatus) return;
  elements.ideSaveStatus.textContent = text || '';
  elements.ideSaveStatus.className = `ide-save-status ${status || ''}`;
}

function ideAttachAutoSave(model, filePath) {
  let initialLoad = true;
  model.onDidChangeContent(() => {
    if (initialLoad) {
      initialLoad = false;
      return;
    }
    ideSetSaveStatus('saving', 'Saving...');
    clearTimeout(ideSaveTimer);
    ideSaveTimer = setTimeout(async () => {
      const result = await window.claspui.writeFile({ filePath, content: model.getValue() });
      if (result.success) {
        ideSetSaveStatus('saved', 'Saved');
        setTimeout(() => ideSetSaveStatus('', ''), 2000);
      } else {
        ideSetSaveStatus('error', 'Error saving');
        showToast({ title: 'Failed to save file', message: result.error, type: 'error' });
        addLog(`IDE save error (${filePath}): ${result.error}`, 'error');
      }
    }, 1000);
  });
}

async function ideOpenFile(filePath, fileName) {
  if (!ideEditor) return;

  elements.ideCurrentFileName.textContent = fileName;
  ideCurrentFilePath = filePath;
  ideEditor.updateOptions({ readOnly: false });

  // Reuse the cached model (if this file was already opened) so the user's
  // undo/redo history for it is preserved when switching between files.
  if (ideFileModels[filePath]) {
    ideEditor.setModel(ideFileModels[filePath]);
    return;
  }

  const result = await window.claspui.readFile(filePath);
  if (!result.success) {
    showToast({ title: 'Error reading file', message: result.error, type: 'error' });
    addLog(`IDE read error (${filePath}): ${result.error}`, 'error');
    return;
  }

  const model = monaco.editor.createModel(result.content, ideGetLanguage(filePath), monaco.Uri.file(filePath));
  ideAttachAutoSave(model, filePath);
  ideFileModels[filePath] = model;
  ideEditor.setModel(model);
}

function ideDisposeModels() {
  Object.values(ideFileModels).forEach(model => model.dispose());
  Object.keys(ideFileModels).forEach(key => delete ideFileModels[key]);
  ideCurrentFilePath = null;
}

async function ideLoadDirectory(dirPath, container) {
  const result = await window.claspui.readDir(dirPath);

  if (!result.success) {
    container.innerHTML = `<p class="ide-file-tree-empty">Error: ${result.error}</p>`;
    addLog(`IDE directory read error (${dirPath}): ${result.error}`, 'error');
    return;
  }

  if (result.items.length === 0) {
    container.innerHTML = `<p class="ide-file-tree-empty">Empty folder</p>`;
    return;
  }

  container.innerHTML = '';
  result.items.forEach(item => {
    const row = document.createElement('div');
    row.className = `ide-file-item ${item.isDirectory ? 'dir' : 'file'}`;
    row.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        ${item.isDirectory
          ? '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>'
          : '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14,2 14,8 20,8"/>'}
      </svg>
      <span>${item.name}</span>
    `;
    container.appendChild(row);

    if (item.isDirectory) {
      const childContainer = document.createElement('div');
      childContainer.className = 'ide-file-children hidden';
      childContainer.dataset.loaded = 'false';
      container.appendChild(childContainer);

      row.addEventListener('click', async () => {
        const isHidden = childContainer.classList.contains('hidden');
        if (!isHidden) {
          childContainer.classList.add('hidden');
          return;
        }
        childContainer.classList.remove('hidden');
        if (childContainer.dataset.loaded === 'false') {
          childContainer.dataset.loaded = 'true';
          await ideLoadDirectory(item.path, childContainer);
        }
      });
    } else {
      row.addEventListener('click', () => {
        elements.ideFileTree.querySelectorAll('.ide-file-item.active').forEach(el => el.classList.remove('active'));
        row.classList.add('active');
        ideOpenFile(item.path, item.name);
      });
    }
  });
}

async function ideOpenFolderInEditor(folderPath) {
  ideDisposeModels();
  if (ideEditor) {
    ideEditor.setValue('// Select a file from the Explorer to begin editing.');
    ideEditor.updateOptions({ readOnly: true });
  }
  elements.ideCurrentFileName.textContent = 'No file selected';
  ideSetSaveStatus('', '');

  const folderName = folderPath.split(/[\\/]/).pop();
  elements.ideProjectLabel.textContent = folderName;
  elements.ideProjectName.textContent = folderPath;

  await ideLoadDirectory(folderPath, elements.ideFileTree);
  addLog(`IDE project opened: ${folderPath}`, 'success');
}

async function handleIdeOpenProject() {
  const result = await window.claspui.ideSelectFolder();
  if (result.canceled) return;
  if (!result.success) {
    showToast({ title: 'Could not open project', message: result.error, type: 'error' });
    addLog(`IDE open project error: ${result.error}`, 'error');
    return;
  }

  await ideOpenFolderInEditor(result.path);
}

function handleIdeOpenById() {
  showModal('Open by Script ID', `
    <div class="form-group">
      <label>Apps Script ID or editor URL</label>
      <input type="text" id="ideScriptIdInput" placeholder="Paste Script ID or script editor URL" />
    </div>
    <p class="form-hint">The project will be pulled into your default backup directory and opened in the editor.</p>
  `, [
    { text: 'Cancel' },
    {
      text: 'Pull & Open',
      primary: true,
      keepOpen: true,
      action: () => {
        const input = document.getElementById('ideScriptIdInput')?.value.trim();
        if (!input) {
          showToast({ title: 'Script ID required', message: 'Enter a Script ID or editor URL', type: 'warning' });
          addLog('IDE open by Script ID: no input provided', 'warning');
          return;
        }
        hideModal('customModal');
        pullAndOpenInIde(input);
      }
    }
  ]);

  // showModal doesn't support autofocus declaratively, so do it post-render
  setTimeout(() => document.getElementById('ideScriptIdInput')?.focus(), 0);
}

async function pullAndOpenInIde(input) {
  if (!state.backupDir && !state.defaultDir) {
    showToast({ title: 'No default directory set', message: 'Set a default backup directory in Settings first', type: 'warning' });
    addLog('IDE open by Script ID: no default backup directory set', 'warning');
    return;
  }

  const validation = await window.claspui.validateScriptId(input);
  if (!validation.success) {
    showToast({ title: 'Invalid Script ID', message: validation.error || 'Could not validate this Script ID', type: 'error' });
    addLog(`IDE open by Script ID: invalid Script ID (${input}): ${validation.error || 'validation failed'}`, 'error');
    return;
  }

  const scriptId = validation.scriptId;
  let projectName = `Project_${scriptId.slice(0, 8)}`;
  const nameResult = await window.claspui.getProjectName(scriptId);
  if (nameResult.success && nameResult.name) {
    projectName = nameResult.name;
  }

  await handleDownload(scriptId, projectName);

  if (!currentDownloadDir) return;

  const registerResult = await window.claspui.ideOpenPath(currentDownloadDir);
  if (!registerResult.success) {
    showToast({ title: 'Could not open in editor', message: registerResult.error, type: 'error' });
    addLog(`IDE open by Script ID: could not register folder (${currentDownloadDir}): ${registerResult.error}`, 'error');
    return;
  }

  await ideOpenFolderInEditor(registerResult.path);
}

// ============================================================================
// EVENT LISTENERS
// ============================================================================

function initEventListeners() {
  // Navigation
  elements.navItems.forEach(item => {
    item.addEventListener('click', () => switchView(item.dataset.view));
  });

  // Logout - with confirmation
  if (elements.logoutBtn) {
    elements.logoutBtn.addEventListener('click', handleLogout);
  }

  // Search
  if (elements.searchInput) {
    elements.searchInput.addEventListener('input', filterProjects);
  }

  // Refresh
  if (elements.refreshBtn) {
    elements.refreshBtn.addEventListener('click', loadProjects);
  }

  // Select directory (Projects view)
  if (elements.selectDirBtn) {
    elements.selectDirBtn.addEventListener('click', async () => {
      const result = await window.claspui.selectDirectory();
      if (result.success) {
        state.backupDir = result.path;
        elements.backupDirInput.value = result.path;
        if (elements.manualBackupDir) elements.manualBackupDir.value = result.path;
        addLog(`Backup directory set: ${result.path}`, 'success');
      }
    });
  }

  // Select directory (Manual view)
  if (elements.manualSelectDirBtn) {
    elements.manualSelectDirBtn.addEventListener('click', async () => {
      const result = await window.claspui.selectDirectory();
      if (result.success) {
        state.backupDir = result.path;
        if (elements.backupDirInput) elements.backupDirInput.value = result.path;
        elements.manualBackupDir.value = result.path;
        addLog(`Backup directory set: ${result.path}`, 'success');
      }
    });
  }

  // Manual Add - Auto-validate on input (with debounce)
  if (elements.manualInput) {
    elements.manualInput.addEventListener('input', handleManualInputChange);
    elements.manualInput.addEventListener('paste', () => {
      // Trigger validation slightly after paste completes
      setTimeout(() => handleManualInputChange(), 50);
    });
  }

  // Manual Add - Validate button (backup)
  if (elements.validateBtn) {
    elements.validateBtn.addEventListener('click', () => validateManualInput(false));
  }

  // Manual Add - Download
  if (elements.manualDownloadBtn) {
    elements.manualDownloadBtn.addEventListener('click', handleManualDownload);
  }

  // Manual Add - Enter key to validate
  if (elements.manualInput) {
    elements.manualInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter' && !state.validationPending) {
        validateManualInput(false);
      }
    });
  }

  // Push - Select folder
  if (elements.pushSelectFolderBtn) {
    elements.pushSelectFolderBtn.addEventListener('click', handleSelectFolderForPush);
  }

  // Push - Push button
  if (elements.pushBtn) {
    elements.pushBtn.addEventListener('click', handlePush);
  }

  // IDE - Open Project
  if (elements.ideOpenByIdBtn) {
    elements.ideOpenByIdBtn.addEventListener('click', handleIdeOpenById);
  }

  if (elements.ideOpenProjectBtn) {
    elements.ideOpenProjectBtn.addEventListener('click', handleIdeOpenProject);
  }

  // Settings - Default directory
  if (elements.defaultDirSelectBtn) {
    elements.defaultDirSelectBtn.addEventListener('click', handleSelectDefaultDir);
  }
  if (elements.defaultDirSaveBtn) {
    elements.defaultDirSaveBtn.addEventListener('click', handleSaveDefaultDir);
  }

  // Projects list delegation
  if (elements.projectsList) {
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
  }

  // Download modal
  if (elements.downloadCloseBtn) {
    elements.downloadCloseBtn.addEventListener('click', hideDownloadModal);
  }
  if (elements.downloadOpenFolderBtn) {
    elements.downloadOpenFolderBtn.addEventListener('click', () => {
      if (currentDownloadDir) {
        window.claspui.openFolder(currentDownloadDir);
      }
      hideDownloadModal();
    });
  }
  if (elements.downloadModal) {
    elements.downloadModal.querySelector('.modal-backdrop')?.addEventListener('click', () => {
      if (!elements.downloadCloseBtn.classList.contains('hidden')) {
        hideDownloadModal();
      }
    });
  }

  // Debug toggle
  if (elements.debugToggle) {
    elements.debugToggle.addEventListener('change', (e) => {
      state.debugEnabled = e.target.checked;
      if (elements.debugSection) {
        elements.debugSection.classList.toggle('visible', state.debugEnabled);
      }
      if (state.debugEnabled && elements.debugLogs) {
        const pre = elements.debugLogs.querySelector('pre');
        if (pre) pre.textContent = state.debugLogs.join('\n') || 'No logs yet...';
      }
    });
  }

  // Clear logs
  if (elements.clearLogsBtn) {
    elements.clearLogsBtn.addEventListener('click', () => {
      state.debugLogs = [];
      if (elements.debugLogs) {
        const pre = elements.debugLogs.querySelector('pre');
        if (pre) pre.textContent = 'Logs cleared.';
      }
    });
  }

  // Download progress listener
  window.claspui.onDownloadProgress(updateDownloadProgress);
  
  // Push progress listener
  window.claspui.onPushProgress((data) => {
    console.log('Push progress:', data);
  });
}

async function handleAutoInstall() {
  const button = document.getElementById('autoInstallBtn');
  const originalHTML = button.innerHTML;
  
  try {
    button.disabled = true;
    button.innerHTML = `
      <svg class="animate-spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
      </svg>
      <span>Installing clasp...</span>
    `;

    showToast({ title: 'Installing clasp', message: 'This may take a minute...', type: 'info', duration: 5000 });

    const result = await window.claspui.installClasp();

    if (result.success) {
      showToast({ title: 'Success', message: result.message, type: 'success', duration: 5000 });
      setTimeout(() => checkSystemStatus(), 1000);
    } else {
      if (result.requiresSudo) {
        showModal(
          'Administrator Privileges Required',
          `
            <p style="margin-bottom: var(--space-md);">
              Installing clasp globally requires administrator privileges.
            </p>
            <div style="background: var(--bg-tertiary); padding: var(--space-md); border-radius: var(--radius-md); margin-bottom: var(--space-md); font-family: monospace; font-size: var(--text-sm);">
              ${result.suggestion}
            </div>
            <p style="color: var(--text-tertiary); font-size: var(--text-sm);">
              After running this command, click "Check Again" below.
            </p>
          `,
          [
            { text: 'Copy Command', action: () => navigator.clipboard.writeText('sudo npm install -g @google/clasp'), primary: true },
            { text: 'Check Again', action: () => checkSystemStatus() }
          ]
        );
      } else {
        showToast({ title: 'Installation failed', message: result.error, type: 'error', duration: 8000 });
      }
      button.disabled = false;
      button.innerHTML = originalHTML;
    }
  } catch (error) {
    showToast({ title: 'Error', message: 'Installation failed. Please try manual installation.', type: 'error' });
    button.disabled = false;
    button.innerHTML = originalHTML;
  }
}

// ============================================================================
// INITIALIZATION
// ============================================================================

document.addEventListener('DOMContentLoaded', () => {
  initEventListeners();
  initMonaco();
  loadAppInfo();
  checkSystemStatus();
});

// Make checkSystemStatus available globally for retry button
window.checkSystemStatus = checkSystemStatus;