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
  nodeReady: false,
  setupCheck: 'checking', // checking, failed, or null when the result is known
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
let downloading = false;

// ============================================================================
// DOM ELEMENTS
// ============================================================================

const elements = {
  initScreen: document.getElementById('initScreen'),
  dashboardScreen: document.getElementById('dashboardScreen'),
  setupSteps: document.getElementById('setupSteps'),
  setupMessage: document.getElementById('setupMessage'),
  setupActions: document.getElementById('setupActions'),
  setupStatus: document.getElementById('setupStatus'),
  setupSkip: document.getElementById('setupSkip'),
  navItems: document.querySelectorAll('.nav-item'),
  projectsView: document.getElementById('projectsView'),
  manualView: document.getElementById('manualView'),
  pushView: document.getElementById('pushView'),
  settingsView: document.getElementById('settingsView'),
  githubView: document.getElementById('githubView'),
  mapperView: document.getElementById('mapperView'),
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
  ideCloseProjectBtn: document.getElementById('ideCloseProjectBtn'),
  ideTools: document.getElementById('ideTools'),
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

// Adds a GitHub request and its result to the debug logs.
async function logGithub(action, request) {
  addLog(`GitHub: ${action}`);
  try {
    const result = await request;
    addLog(`GitHub: ${action}, ${result.success ? 'done' : `failed: ${result.error}`}`, result.success ? 'success' : 'error');
    return result;
  } catch (error) {
    addLog(`GitHub: ${action}, failed: ${error.message}`, 'error');
    throw error;
  }
}

function showToast({ title, message, type = 'info', actions = [], duration = actions.length ? 12000 : 4000 }) {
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
      <div class="toast-title"></div>
      <div class="toast-message" hidden></div>
    </div>
    <button class="toast-close">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M18 6L6 18M6 6l12 12"/>
      </svg>
    </button>
  `;

  toast.querySelector('.toast-title').textContent = title;
  if (message) {
    const body = toast.querySelector('.toast-message');
    body.textContent = message;
    body.hidden = false;
  }
  if (actions.length) {
    const row = document.createElement('div');
    row.className = 'toast-actions';
    row.append(...actions.map(({ label, icon, run }) => ClaspUIKit.button(label, () => { removeToast(toast);run(); }, { icon })));
    toast.querySelector('.toast-content').append(row);
  }
  // Everything outside an open dialog is blocked, so the messages go inside it.
  const host = document.querySelector('dialog:modal') || document.body;
  if (elements.toastContainer.parentElement !== host) host.append(elements.toastContainer);
  if (!elements.toastContainer.matches(':popover-open')) elements.toastContainer.showPopover();
  elements.toastContainer.appendChild(toast);
  toast.querySelector('.toast-close').addEventListener('click', () => removeToast(toast));
  let timer;
  const start = () => { clearTimeout(timer);if (!document.hidden) timer = setTimeout(() => { document.removeEventListener('visibilitychange', start);removeToast(toast); }, duration); };
  document.addEventListener('visibilitychange', start);
  toast.addEventListener('pointerenter', () => clearTimeout(timer));
  toast.addEventListener('pointerleave', start);
  start();
}

function removeToast(toast) {
  toast.classList.add('removing');
  setTimeout(() => toast.remove(), 200);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ============================================================================
// MODAL SYSTEM
// ============================================================================

const modalOpeners = new WeakMap();

function openCustomModal(modal, label, defaultFocus) {
  modalOpeners.set(modal,document.activeElement);
  modal.setAttribute('role','dialog');
  modal.setAttribute('aria-modal','true');
  modal.setAttribute('aria-label',label);
  modal.tabIndex = -1;
  modal.addEventListener('keydown',event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    hideModal(modal);
  });
  document.body.appendChild(modal);
  (modal.querySelector(defaultFocus) || modal).focus();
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

  // Event listeners
  modal.querySelector('#confirmCancelBtn').addEventListener('click', () => {
    hideModal(modal);
  });

  modal.querySelector('#confirmOkBtn').addEventListener('click', () => {
    hideModal(modal);
    if (onConfirm) onConfirm();
  });

  modal.querySelector('.modal-backdrop').addEventListener('click', () => {
    hideModal(modal);
  });
  openCustomModal(modal,title,'#confirmCancelBtn');
}

function hideModal(modal) {
  if (!modal?.isConnected) return;
  const opener = modalOpeners.get(modal);
  modal.remove();
  if (opener?.isConnected) opener.focus({ preventScroll:true });
}

// ============================================================================
// SCREEN MANAGEMENT
// ============================================================================

function showInitScreen() {
  elements.initScreen.classList.remove('hidden');
  elements.dashboardScreen.classList.add('hidden');
  renderSetup();
}

function showDashboard() {
  elements.initScreen.classList.add('hidden');
  elements.dashboardScreen.classList.remove('hidden');
  document.getElementById('sidebarToggle').hidden = false;
  for (const item of elements.navItems) {
    item.hidden = !state.isLoggedIn && !['mapper', 'github', 'ide', 'settings'].includes(item.dataset.view);
  }
}

function switchView(viewName) {
  elements.navItems.forEach(item => {
    item.classList.toggle('active', item.dataset.view === viewName);
  });

  // Hide all views
  ['projectsView', 'manualView', 'pushView', 'settingsView', 'githubView', 'ideView', 'mapperView'].forEach(view => {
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
    mapper: elements.mapperView,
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

const setupTexts = {
  checking: ['Checking your setup'],
  failed: ['ClaspUI could not check your setup', 'Select Check again. If it keeps happening, restart ClaspUI.'],
  node: ['Please install Node.js', 'clasp needs Node.js 20 or newer. Install it, then restart ClaspUI.'],
  clasp: ['Please install clasp', 'clasp is Google\'s free tool for Apps Script. ClaspUI uses it to reach your projects.'],
  offline: ['You are offline', 'Connect to the internet to sign in. Your local files still work.'],
  login: ['Sign in to Google', 'Your browser opens so you can sign in.']
};

/** Finds the first thing that is missing before Apps Script projects can be used. */
function setupStage() {
  if (state.setupCheck) return state.setupCheck;
  if (!state.claspInstalled) return state.nodeReady ? 'clasp' : 'node';
  return navigator.onLine ? 'login' : 'offline';
}

function renderSetup() {
  const { el, icon, button, progressText } = ClaspUIKit;
  const stage = setupStage();
  const [title, message = ''] = setupTexts[stage];
  const known = !['checking', 'failed'].includes(stage);
  const step = (done, name, detail) => {
    const row = el('li');
    row.dataset.done = String(done);
    row.append(icon(done ? 'check' : 'warning'), el('strong', name), el('span', detail));
    return row;
  };
  elements.setupSteps.replaceChildren(...(known ? [
    ...(state.claspInstalled ? [] : [step(state.nodeReady, 'Node.js', state.nodeReady ? 'Installed' : 'Not installed')]),
    step(state.claspInstalled, 'clasp', state.claspInstalled ? 'Installed' : 'Not installed'),
    step(false, 'Google', 'Not signed in')
  ] : []));
  elements.setupMessage.replaceChildren(stage === 'checking' ? progressText(title) : el('strong', title), el('span', message));

  const again = button('Check again', () => void checkSystemStatus(), { icon: 'refresh' });
  const actions = {
    checking: [],
    failed: [again],
    node: [button('Get Node.js', () => window.claspui.openExternal('https://nodejs.org/en/download'), { icon: 'external', className: 'kit-button-primary' }), again],
    clasp: [button('Install clasp', handleAutoInstall, { icon: 'download', className: 'kit-button-primary' }),
      button('Manual steps', () => window.claspui.openExternal('https://github.com/google/clasp#install'), { icon: 'external' }), again],
    offline: [again],
    login: [button('Sign in to Google', handleLogin, { icon: 'google', className: 'kit-button-primary' })]
  };
  elements.setupActions.replaceChildren(...actions[stage]);
  const skip = button('Continue without signing in', () => { showDashboard();switchView('ide'); });
  skip.disabled = stage === 'checking';
  elements.setupSkip.replaceChildren(skip, el('p', 'You can edit local files, map code and use GitHub. Sign in later with the Google icon at the top right.'));
}

// ============================================================================
// PROJECT MANAGEMENT
// ============================================================================

function projectCard(project) {
  const { el, button, iconButton, copyButton } = ClaspUIKit;
  const name = project.name || 'Untitled project';
  const card = el('div', null, 'project-card');
  card.dataset.id = project.id;
  const info = el('div', null, 'project-info');
  const details = el('details', null, 'project-details');
  const values = el('dl', null, 'mapper-details');
  for (const [label, value] of [['Project name', name], ['Script ID', project.id]]) {
    const cell = el('dd');
    const copy = copyButton(`Copy ${label === 'Script ID' ? 'script ID' : 'project name'}`, () => value);
    const text = el('button', value, 'copy-value');
    text.type = 'button';
    text.tabIndex = -1;
    text.addEventListener('click', () => copy.click());
    cell.append(text, copy);
    values.append(el('dt', label), cell);
  }
  details.append(el('summary', 'Project details'), values);
  info.append(el('div', name, 'project-name'), details);
  const actions = el('div', null, 'project-actions');
  const open = iconButton('external', 'Open in browser');
  open.dataset.action = 'open';
  const download = button('Download', null, { icon: 'download', className: 'kit-button-primary' });
  download.dataset.action = 'download';
  actions.append(open, download);
  card.append(info, actions);
  return card;
}

function renderProjects() {
  const projects = state.filteredProjects.length > 0 || elements.searchInput.value
    ? state.filteredProjects
    : state.projects;

  elements.projectCount.textContent = `${projects.length} project${projects.length !== 1 ? 's' : ''}`;

  if (projects.length === 0) {
    elements.projectsList.classList.add('hidden');
    showProjectsEmpty(elements.searchInput.value ? 'No projects match your search' : 'No projects found',
      elements.searchInput.value ? 'Try part of the name or the Script ID.' : 'Your Apps Script projects will appear here.');
    return;
  }

  elements.projectsEmpty.classList.add('hidden');
  elements.projectsList.classList.remove('hidden');

  elements.projectsList.replaceChildren(...projects.map(projectCard));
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

function showProjectsEmpty(title, message, canRetry = false) {
  const { el, button } = ClaspUIKit;
  elements.projectsEmpty.replaceChildren(el('p', title), el('span', message), ...(canRetry ? [button('Try again', loadProjects, { icon: 'refresh' })] : []));
  elements.projectsEmpty.classList.remove('hidden');
}

async function loadProjects() {
  if (elements.refreshBtn.getAttribute('aria-busy')) return;
  elements.refreshBtn.setAttribute('aria-busy', 'true');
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
      showProjectsEmpty('Your projects could not be loaded', result.error, true);
    }
  } catch (error) {
    addLog(`Error loading projects: ${error.message}`, 'error');
    showProjectsEmpty('Your projects could not be loaded', error.message, true);
  } finally {
    elements.refreshBtn.removeAttribute('aria-busy');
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
  ClaspUIKit.setBusy(elements.validateBtn, 'Validating');
  elements.validationResult.classList.add('hidden');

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
    ClaspUIKit.setBusy(elements.validateBtn);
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
  
  elements.validationResult.classList.add('hidden');
  if (!input) return;
  
  // Debounce auto-validation
  validationDebounceTimer = setTimeout(() => {
    validateManualInput(true);
  }, VALIDATION_DEBOUNCE_MS);
}

function showValidationResult(success, message) {
  elements.validationResult.classList.remove('hidden', 'success', 'error');
  elements.validationResult.classList.add(success ? 'success' : 'error');
  elements.validationResult.querySelector('.validation-icon').replaceChildren(ClaspUIKit.icon(success ? 'check' : 'close'));
  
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

  const result = await handleDownload(state.manualScriptId, projectName, backupDir);
  if (!result?.success) return;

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
  pushResultEl.classList.remove('success', 'error');
  pushResultEl.classList.add('hidden');
  elements.pushBtn.disabled = true;
  ClaspUIKit.setBusy(elements.pushBtn, 'Pushing to Apps Script');
  
  addLog(`Starting push from: ${state.pushFolderPath}`);
  
  try {
    const result = await window.claspui.pushProject({ folderPath: state.pushFolderPath });
    
    if (result.success) {
      pushResultEl.classList.remove('hidden');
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
      pushResultEl.classList.remove('hidden');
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
    pushResultEl.classList.remove('hidden');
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
    ClaspUIKit.setBusy(elements.pushBtn);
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
  elements.downloadCloseBtn.textContent = 'Continue in background';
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
          ? '<span class="kit-spinner"></span>'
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

async function handleDownload(projectId, projectName, selectedDir) {
  const backupDir = selectedDir || elements.backupDirInput?.value || state.backupDir || state.defaultDir;

  if (!backupDir) {
    showToast({ title: 'No backup directory', message: 'Please select a backup directory first', type: 'warning' });
    return;
  }

  // One download runs at a time. Asking for another shows the one that is still running.
  if (downloading) { elements.downloadModal.classList.remove('hidden');return; }
  downloading = true;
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

      if (elements.downloadModal.classList.contains('hidden')) showToast({ title: 'Download complete', message: `${projectName}: ${codeFilesCount} code files saved`, type: 'success',
        actions: [{ label: 'Open folder', icon: 'folder', run: () => window.claspui.openFolder(result.projectDir) }] });
      elements.downloadOpenFolderBtn.classList.remove('hidden');
    } else {
      addLog(`Download failed: ${result.error}`, 'error');
      showDownloadError(result.error);
      showToast({ title: 'Download failed', message: result.error, type: 'error' });
    }
    return result;
  } catch (error) {
    addLog(`Download error: ${error.message}`, 'error');
    showDownloadError(error.message);
    showToast({ title: 'Download failed', message: error.message, type: 'error' });
  } finally {
    downloading = false;
    elements.downloadCloseBtn.textContent = 'Close';
  }
}

// ============================================================================
// AUTHENTICATION
// ============================================================================

async function handleLogin() {
  await runSetupAction('login', 'Preparing Google sign-in', () => window.claspui.login());
}

let activeSetupAction;

async function runSetupAction(operation, message, invoke) {
  if (activeSetupAction) return;
  activeSetupAction = operation;
  const { button, setBusy, notice } = ClaspUIKit;
  const buttons = [...elements.initScreen.querySelectorAll('.setup-actions button, .setup-skip button')];
  for (const control of buttons) control.disabled = true;
  if (buttons[0]) setBusy(buttons[0], message);
  if (operation === 'login') {
    const cancel = button('Cancel', async () => {
      cancel.disabled = true;
      const result = await window.claspui.cancelLogin().catch(() => ({}));
      cancel.disabled = Boolean(result.success);
    });
    elements.setupActions.append(cancel);
  }
  notice(elements.setupStatus, '');
  claspConnections.google.set('checking', operation === 'login' ? 'signing in' : 'installing clasp');

  let result;
  try {
    result = await invoke();
  } catch (error) {
    result = { detail: error.message };
  }
  if (result.success) await checkSystemStatus(true);
  else {
    void claspConnections.google.refresh();
    renderSetup();
    if (result.canceled) notice(elements.setupStatus, 'Sign-in canceled.');
    else notice(elements.setupStatus, result.error || 'Try again.', { tone: 'error', code: result.detail,
      title: result.title || (operation === 'login' ? 'You are not signed in yet' : 'clasp could not be installed') });
  }
  activeSetupAction = undefined;
}

/**
 * Handle logout with confirmation
 */
async function handleLogout() {
  if (!await ideConfirmLeave()) return;
  showConfirmModal(
    'Log out of Google?',
    'You will need to sign in again to use your Apps Script projects.',
    async () => {
      addLog('Logging out...');

      try {
        const result = await window.claspui.logout();
        if (!result.success) throw new Error(result.error || 'Google sign-out could not finish.');
        state.isLoggedIn = false;
        state.userEmail = null;
        state.projects = [];
        addLog('Logged out successfully', 'success');
        showToast({ title: 'Logged out', type: 'success' });
        claspConnections.google.show({ clasp: { installed: true }, login: { loggedIn: false } });
        showInitScreen();
      } catch (error) {
        addLog(`Logout error: ${error.message}`, 'error');
        showToast({ title: 'Error', message: error.message, type: 'error' });
      }
    },
    'Log out',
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

async function checkSystemStatus(fromSetup = false) {
  if (activeSetupAction && fromSetup !== true) return;
  ClaspUIKit.notice(elements.setupStatus, '');
  state.setupCheck = 'checking';
  if (!elements.initScreen.classList.contains('hidden') && fromSetup !== true) renderSetup();
  claspConnections.google.set('checking', 'checking the connection');
  addLog('Checking system status...');

  try {
    const status = await window.claspui.checkStatus();

    state.claspInstalled = status.clasp.installed;
    state.claspVersion = status.clasp.version;
    state.nodeReady = status.nodeReady;
    state.setupCheck = status.clasp.timedOut ? 'failed' : null;
    state.isLoggedIn = status.login.loggedIn;
    state.userEmail = status.login.email;
    state.backupDir = status.backupDir;
    state.defaultDir = status.backupDir;
    claspConnections.google.show(status);

    // Update all directory inputs
    if (elements.backupDirInput) elements.backupDirInput.value = state.backupDir;
    if (elements.manualBackupDir) elements.manualBackupDir.value = state.backupDir;
    if (elements.defaultDirInput) elements.defaultDirInput.value = state.backupDir;

    addLog(`clasp: ${state.claspInstalled ? `v${state.claspVersion}` : 'not found'}`);
    addLog(`Login: ${state.isLoggedIn ? state.userEmail : 'not logged in'}`);

    if (!state.claspInstalled) {
      showInitScreen();
    } else if (!state.isLoggedIn) {
      showInitScreen();
    } else {
      showDashboard();
      loadProjects();
    }
  } catch (error) {
    addLog(`Status check error: ${error.message}`, 'error');
    claspConnections.google.fail();
    state.setupCheck = 'failed';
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
let ideEmptyModel = null;
let ideCurrentFilePath = null;
let ideFileRequest = 0;
const ideSaves = new Map(); // filePath -> { model, savedContent, savedVersion }
let ideSaving = null;
let ideMayClose = false;
const ideTools = {};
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

    // Own the placeholder model so Monaco keeps it when a project's first file replaces it.
    ideEmptyModel = monaco.editor.createModel('// Open a project, then select a file from the Explorer to begin editing.','javascript');
    ideEditor = monaco.editor.create(elements.ideMonacoContainer, {
      model: ideEmptyModel,
      theme: 'vs-dark',
      automaticLayout: true,
      minimap: { enabled: false },
      scrollbar: { verticalScrollbarSize: 6, horizontalScrollbarSize: 6, useShadows: false },
      overviewRulerBorder: false,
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

const ideIsUnsaved = save => save.model.getAlternativeVersionId() !== save.savedVersion;
const ideUnsavedFiles = () => [...ideSaves].filter(([, save]) => ideIsUnsaved(save)).map(([filePath]) => filePath);

function ideSetSaveStatus(status, text) {
  elements.ideSaveStatus.textContent = text;
  elements.ideSaveStatus.className = `ide-save-status ${status}`;
}

function ideInitTools() {
  const { el, iconButton } = ClaspUIKit;
  ideTools.undo = iconButton('undo', 'Undo (Ctrl+Z)', () => ideChangeHistory('undo'));
  ideTools.redo = iconButton('redo', 'Redo (Ctrl+Y)', () => ideChangeHistory('redo'));
  ideTools.save = iconButton('save', 'Save (Ctrl+S)', () => void ideSaveChanges());
  elements.ideTools.append(ideTools.undo, ideTools.redo, el('span', null, 'ide-tools-divider'), ideTools.save);
  ideUpdateTools();
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 's' || !elements.ideView.classList.contains('active')) return;
    event.preventDefault();
    if (!document.querySelector('dialog[open]')) void ideSaveChanges();
  });
  // Electron cancels the close without a prompt, so ClaspUI asks and then closes the window itself.
  window.addEventListener('beforeunload', event => {
    if (ideMayClose || (!ideSaving && !ideUnsavedFiles().length)) return;
    event.preventDefault();
    setTimeout(async () => {
      ideMayClose = await ideConfirmLeave();
      if (ideMayClose) window.close();
    });
  });
}

function ideChangeHistory(direction) {
  ideEditor.focus();
  ideEditor.trigger('toolbar', direction);
}

function ideUpdateTools() {
  const model = ideCurrentFilePath ? ideFileModels[ideCurrentFilePath] : null;
  const unsaved = new Set(ideUnsavedFiles());
  ideTools.undo.disabled = !model?.canUndo();
  ideTools.redo.disabled = !model?.canRedo();
  ideTools.save.disabled = Boolean(ideSaving) || !unsaved.size;
  ideTools.save.classList.toggle('ide-saving', Boolean(ideSaving));
  if (ideSaving) ideSetSaveStatus('saving', 'Saving…');
  else if (unsaved.size) ideSetSaveStatus('', unsaved.size === 1 ? 'Unsaved changes' : `Unsaved changes in ${unsaved.size} files`);
  else if (elements.ideSaveStatus.className.includes('saving')) ideSetSaveStatus('saved', 'Saved');
  else if (!model) ideSetSaveStatus('', '');
  elements.ideFileTree.querySelectorAll('[data-path]').forEach(row => row.classList.toggle('unsaved', unsaved.has(row.dataset.path)));
}

async function ideWriteFile(filePath, save) {
  const version = save.model.getAlternativeVersionId();
  const content = save.model.getValue();
  try {
    const result = await window.claspui.writeFile({ filePath, content });
    if (!result.success) throw new Error(result.error);
    Object.assign(save, { savedContent: content, savedVersion: version });
  } catch (error) {
    showToast({ title: `Could not save ${filePath.split(/[\\/]/).pop()}`, message: error.message, type: 'error' });
  }
}

/** Saves every changed file. Resolves to true when nothing is left unsaved. */
async function ideSaveChanges() {
  while (ideSaving) await ideSaving;
  const changed = [...ideSaves].filter(([, save]) => ideIsUnsaved(save));
  if (!changed.length) return true;
  // The short wait keeps the icon's saving pulse visible when the disk is fast.
  ideSaving = Promise.all([new Promise(resolve => setTimeout(resolve, 500)), ...changed.map(([filePath, save]) => ideWriteFile(filePath, save))]);
  ideUpdateTools();
  await ideSaving;
  ideSaving = null;
  ideUpdateTools();
  return !ideUnsavedFiles().length;
}

function ideDiscardChanges() {
  for (const save of ideSaves.values()) {
    if (!ideIsUnsaved(save)) continue;
    save.model.setValue(save.savedContent);
    save.savedVersion = save.model.getAlternativeVersionId();
  }
  ideUpdateTools();
}

/** Asks what to do with unsaved changes. Resolves to true when it is safe to leave the files. */
async function ideConfirmLeave(opener) {
  if (ideSaving) await ideSaving;
  const files = ideUnsavedFiles();
  if (!files.length) return true;
  if (document.getElementById('ideUnsavedDialog')) return false;
  const { el, button, openDialog } = ClaspUIKit;
  const dialog = el('dialog', null, 'kit-dialog ide-unsaved-dialog');
  dialog.id = 'ideUnsavedDialog';
  const title = el('h3', 'Save your changes?');
  title.id = 'ideUnsavedTitle';
  dialog.setAttribute('aria-labelledby', title.id);
  const list = el('ul');
  list.append(...files.map(filePath => el('li', filePath.split(/[\\/]/).pop())));
  const actions = el('div', null, 'ide-open-actions');
  actions.append(...[['Cancel', 'cancel'], ['Discard changes', 'discard'], ['Save', 'save']].map(([label, value]) =>
    button(label, () => dialog.close(value), { className: value === 'save' ? 'kit-button-primary' : '' })));
  dialog.append(title, el('p', 'These files have changes that are not saved yet:'), list, actions);
  document.body.append(dialog);
  openDialog(dialog, opener);
  actions.lastElementChild.focus();
  await new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
  dialog.remove();
  if (dialog.returnValue === 'discard') ideDiscardChanges();
  return dialog.returnValue === 'discard' || (dialog.returnValue === 'save' && await ideSaveChanges());
}

async function ideOpenFile(filePath, fileName) {
  if (!ideEditor) return;
  const request = ++ideFileRequest;
  const model = ideFileModels[filePath];
  if (model) {
    ideShowFile(model, filePath, fileName);
    return;
  }

  try {
    const result = await window.claspui.readFile(filePath);
    if (request !== ideFileRequest) return;
    if (!result.success) throw new Error(result.error);
    ideShowFile(ideCreateFileModel(filePath, result.content), filePath, fileName);
  } catch (error) {
    if (request === ideFileRequest) showToast({ title: 'Error reading file', message: error.message, type: 'error' });
  }
}

function ideShowFile(model, filePath, fileName) {
  elements.ideCurrentFileName.textContent = fileName;
  ideCurrentFilePath = filePath;
  ideEditor.setModel(model);
  ideEditor.updateOptions({ readOnly: false });
  ideUpdateTools();
}

function ideCreateFileModel(filePath, content) {
  const model = monaco.editor.createModel(content, ideGetLanguage(filePath), monaco.Uri.file(filePath));
  ideSaves.set(filePath, { model, savedContent: content, savedVersion: model.getAlternativeVersionId() });
  model.onDidChangeContent(ideUpdateTools);
  ideFileModels[filePath] = model;
  return model;
}

function ideDisposeModels() {
  ideFileRequest++;
  ideEditor?.setModel(ideEmptyModel);
  ideSaves.clear();
  Object.values(ideFileModels).forEach(model => model.dispose());
  Object.keys(ideFileModels).forEach(key => delete ideFileModels[key]);
  ideCurrentFilePath = null;
  ideUpdateTools();
}

async function ideLoadDirectory(dirPath, container) {
  try {
    const result = await window.claspui.readDir(dirPath);
    if (!container.isConnected) return;
    if (!result.success) throw new Error(result.error);
    ideRenderDirectory(result.items, container);
  } catch (error) {
    if (container.isConnected) {
      container.dataset.loaded = 'false';
      container.textContent = error.message;
    }
  }
}

function ideRenderDirectory(items, container) {
  if (!items.length) {
    container.innerHTML = `<p class="ide-file-tree-empty">Empty folder</p>`;
    return;
  }

  container.innerHTML = '';
  items.forEach(item => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `ide-file-item ${item.isDirectory ? 'dir' : 'file'}`;
    row.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        ${item.isDirectory
          ? '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/>'
          : '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14,2 14,8 20,8"/>'}
      </svg>
      <span></span>
    `;
    row.querySelector('span').textContent = item.name;
    if (!item.isDirectory) row.dataset.path = item.path;
    container.appendChild(row);

    if (item.isDirectory) {
      row.setAttribute('aria-expanded', 'false');
      const childContainer = document.createElement('div');
      childContainer.className = 'ide-file-children hidden';
      childContainer.dataset.loaded = 'false';
      container.appendChild(childContainer);

      row.addEventListener('click', async () => {
        const isHidden = childContainer.classList.contains('hidden');
        if (!isHidden) {
          childContainer.classList.add('hidden');
          row.setAttribute('aria-expanded', 'false');
          return;
        }
        childContainer.classList.remove('hidden');
        row.setAttribute('aria-expanded', 'true');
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

async function ideCloseProject() {
  const button = elements.ideCloseProjectBtn;
  if (button.disabled) return;
  button.disabled = true;
  const canClose = await ideConfirmLeave(button);
  button.disabled = false;
  if (!canClose) return;
  ideDisposeModels();
  ideEmptyModel.setValue('// Open a project, then select a file from the Explorer to begin editing.');
  elements.ideCurrentFileName.textContent = 'No file selected';
  elements.ideProjectLabel.textContent = 'No project opened';
  elements.ideProjectName.textContent = '';
  elements.ideFileTree.replaceChildren(ClaspUIKit.el('p', 'Open a project folder to browse its files', 'ide-file-tree-empty'));
  const mapperFolder = document.getElementById('mapperUseIdeFolder');
  mapperFolder.checked = false;
  mapperFolder.disabled = true;
  button.hidden = elements.ideTools.hidden = true;
  elements.ideOpenProjectBtn.focus();
}

function ideOpenInEditor(project, content) {
  ideDisposeModels();
  ideEmptyModel.setValue('// Select a file from the Explorer to begin editing.');
  ideEditor.updateOptions({ readOnly: true });
  elements.ideCurrentFileName.textContent = 'No file selected';
  elements.ideProjectLabel.textContent = project.name;
  elements.ideProjectName.textContent = project.path;
  elements.ideCloseProjectBtn.hidden = elements.ideTools.hidden = false;
  const mapperFolder = document.getElementById('mapperUseIdeFolder');
  mapperFolder.disabled = project.kind !== 'folder';
  if (mapperFolder.disabled) mapperFolder.checked = false;
  if (project.kind === 'file') {
    ideRenderDirectory([{ name: project.name, path: project.path }], elements.ideFileTree);
    elements.ideFileTree.querySelector('.ide-file-item').classList.add('active');
    ideShowFile(ideCreateFileModel(project.path, content.content), project.path, project.name);
  } else {
    ideRenderDirectory(content.items, elements.ideFileTree);
  }
}

function initIdeOpenChooser() {
  const get = id => document.getElementById(id);
  const dialog = get('ideOpenDialog');
  const form = get('ideOpenForm');
  const source = get('ideOpenSource');
  const picker = ClaspUIKit.combobox({ label: 'Apps Script project', placeholder: 'Search by name or Script ID', empty: 'No Apps Script projects found.',
    onSelect: () => update(), onRefresh: () => { chooser.loaded = false; void loadProjects(chooser); } });
  get('ideProjectPicker').append(picker.root);
  const input = get('ideScriptIdInput');
  const status = get('ideOpenStatus');
  const submit = get('ideSubmitOpen');
  const file = get('ideChooseFile');
  const folder = get('ideChooseFolder');
  let chooser;

  const current = session => chooser === session && dialog.open;

  function update() {
    const { busy } = chooser;
    source.disabled = input.disabled = file.disabled = folder.disabled = busy;
    picker.setDisabled(busy || (chooser.loading && !chooser.projects.length));
    for (const group of dialog.querySelectorAll('[data-ide-source]')) group.hidden = group.dataset.ideSource !== source.value;
    submit.hidden = source.value === 'local';
    submit.disabled = busy || (source.value === 'account' ? !picker.value : !input.value.trim());
  }

  function renderProjects() {
    picker.setItems(chooser.projects.map(project => ({ value: project.id, label: project.name || 'Untitled project', hint: `ID ${project.id.slice(0, 6)}…${project.id.slice(-6)}` })));
    picker.setBusy(Boolean(chooser.loading));
    picker.setError(chooser.error);
    update();
  }

  async function loadProjects(session) {
    if (session.loaded) return;
    session.loaded = true;
    session.error = '';
    if (!state.isLoggedIn) {
      session.error = 'Connect Google in setup to list projects. You can open an existing backup by Script ID or choose local files.';
      renderProjects();
      return;
    }
    session.loading = true;
    renderProjects();
    try {
      const result = await window.claspui.listProjects();
      if (!current(session)) return;
      if (!result.success) throw new Error(result.error);
      session.projects = result.projects.filter(project => typeof project.id === 'string' && typeof project.name === 'string');
    } catch (error) {
      if (current(session)) session.error = error.message || 'Could not list Apps Script projects.';
    } finally {
      if (current(session)) {
        session.loading = false;
        renderProjects();
      }
    }
  }

  function close(cancel) {
    const session = chooser;
    if (!session) return;
    chooser = undefined;
    if (cancel && session.requestId) void window.claspui.ideCancelOpen(session.requestId).catch(() => {});
    if (dialog.open) dialog.close();
    if (session.opener.isConnected) session.opener.focus({ preventScroll: true });
  }

  async function openProject(work, message, requestId) {
    const session = chooser;
    if (!session || session.busy) return;
    if (!ideEditor) {
      status.textContent = 'The editor is still loading. Try again when it is ready.';
      return;
    }
    session.requestId = requestId;
    session.busy = true;
    ClaspUIKit.notice(status, message, { tone: 'busy' });
    update();
    try {
      const project = await work();
      if (!current(session) || project.canceled) return;
      if (!project.success) throw new Error(project.error);
      const content = await (project.kind === 'file' ? window.claspui.readFile(project.path) : window.claspui.readDir(project.path));
      if (!current(session)) return;
      if (!content.success) throw new Error(content.error);
      if (!await ideConfirmLeave(submit) || !current(session)) return;
      ideOpenInEditor(project, content);
      close(false);
    } catch (error) {
      if (current(session)) ClaspUIKit.notice(status, error.message || 'Try again.', { tone: 'error', title: 'This project could not be opened' });
    } finally {
      if (current(session)) {
        if (status.dataset.tone === 'busy') ClaspUIKit.notice(status, '');
        session.busy = false;
        session.requestId = undefined;
        update();
      }
    }
  }

  ideInitTools();
  elements.ideCloseProjectBtn.addEventListener('click', () => void ideCloseProject());
  elements.ideOpenProjectBtn.addEventListener('click', event => {
    if (dialog.open) return;
    chooser = { opener: event.currentTarget, projects: state.isLoggedIn ? state.projects : [], busy: false };
    source.value = state.isLoggedIn ? 'account' : 'local';
    input.value = '';
    picker.setValue(null);
    ClaspUIKit.notice(status, '');
    renderProjects();
    ClaspUIKit.openDialog(dialog, event.currentTarget);
    source.focus();
    if (source.value === 'account') void loadProjects(chooser);
  });
  get('ideCancelOpen').addEventListener('click', () => close(true));
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(true); });
  dialog.addEventListener('close', () => { if (!dialog.open) close(true); });
  source.addEventListener('change', () => {
    ClaspUIKit.notice(status, '');
    update();
    if (source.value === 'account') void loadProjects(chooser);
  });
  input.addEventListener('input', update);
  file.addEventListener('click', () => void openProject(() => window.claspui.ideSelectLocal('file'), 'Choosing a file…'));
  folder.addEventListener('click', () => void openProject(() => window.claspui.ideSelectLocal('folder'), 'Choosing a folder…'));
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (submit.hidden || submit.disabled) return;
    const requestId = crypto.randomUUID();
    const selected = source.value === 'account' ? chooser.projects.find(project => project.id === picker.value) : null;
    const options = { requestId, project: selected?.id || input.value.trim(), name: selected?.name,
      backupDir: elements.backupDirInput?.value || elements.manualBackupDir?.value || state.backupDir || state.defaultDir };
    void openProject(() => window.claspui.ideOpenAppsProject(options), 'Finding an existing backup or downloading the project…', requestId);
  });
}

// ============================================================================
// EVENT LISTENERS
// ============================================================================

function initEventListeners() {
  // Navigation
  elements.navItems.forEach(item => {
    item.addEventListener('click', async () => {
      const leavesEditor = elements.ideView.classList.contains('active') && item.dataset.view !== 'ide';
      if (!leavesEditor || await ideConfirmLeave(item)) switchView(item.dataset.view);
    });
  });

  for (const type of ['online', 'offline']) window.addEventListener(type, () => {
    if (!activeSetupAction && !elements.initScreen.classList.contains('hidden')) void checkSystemStatus();
  });

  // Title bar menu. Keeping focus in place lets Edit commands reach the open text field.
  const appMenuBtn = document.getElementById('appMenuBtn');
  appMenuBtn.addEventListener('mousedown', event => event.preventDefault());
  appMenuBtn.addEventListener('click', () => {
    const { left, bottom } = appMenuBtn.getBoundingClientRect();
    void window.claspui.showMenu({ x: left, y: bottom + 4 });
  });

  // The collapsed sidebar shows only icons, so each one gets its name as a hint.
  const sidebarToggle = document.getElementById('sidebarToggle');
  function collapseSidebar(collapsed) {
    elements.dashboardScreen.classList.toggle('sidebar-collapsed', collapsed);
    sidebarToggle.replaceChildren(ClaspUIKit.icon(collapsed ? 'sidebarOpen' : 'sidebarClose'));
    sidebarToggle.setAttribute('aria-expanded', String(!collapsed));
    ClaspUIKit.setHint(sidebarToggle, collapsed ? 'Expand sidebar' : 'Collapse sidebar');
    for (const item of elements.navItems) {
      if (collapsed) item.dataset.hint = item.textContent.trim();
      else delete item.dataset.hint;
    }
  }
  collapseSidebar(localStorage.getItem('claspui-sidebar') === 'collapsed');
  sidebarToggle.addEventListener('click', () => {
    const collapsed = !elements.dashboardScreen.classList.contains('sidebar-collapsed');
    localStorage.setItem('claspui-sidebar', collapsed ? 'collapsed' : 'open');
    collapseSidebar(collapsed);
  });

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
  initIdeOpenChooser();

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
      const scriptId = btn.closest('.project-card')?.dataset.id;
      const project = state.projects.find(item => item.id === scriptId);
      if (!project) return;

      if (action === 'open') {
        window.claspui.openExternal(project.url);
      } else if (action === 'download') {
        handleDownload(project.id, project.name);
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
      hideDownloadModal();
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

  // Copy logs
  const copyLogsBtn = document.getElementById('copyLogsBtn');
  copyLogsBtn.addEventListener('click', async () => {
    await ClaspUIKit.copyFrom(copyLogsBtn, () => state.debugLogs.join('\n') || 'No logs yet.');
    if (!copyLogsBtn.classList.contains('kit-copied')) return;
    copyLogsBtn.textContent = 'Copied';
    setTimeout(() => { copyLogsBtn.textContent = 'Copy logs'; }, 1400);
  });
  window.claspui.onDebugLog(({ message, type }) => addLog(message, type));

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
  await runSetupAction('install', 'Preparing the installation', () => window.claspui.installClasp());
}

// ============================================================================
// INITIALIZATION
// ============================================================================

for (const slot of document.querySelectorAll('[data-info]')) slot.replaceWith(ClaspUIKit.infoIcon(slot.dataset.info));
for (const content of document.querySelectorAll('[data-help]')) {
  const { iconButton, infoDialog, openDialog } = ClaspUIKit;
  const title = content.dataset.help;
  const dialog = infoDialog(title, content.children);
  content.parentElement.querySelector('.page-header').append(iconButton('help', title, event => openDialog(dialog, event.currentTarget)));
  content.replaceWith(dialog);
}

document.addEventListener('DOMContentLoaded', () => {
  initEventListeners();
  window.claspui.onSetupProgress(({ operation, message }) => {
    const running = elements.setupActions.querySelector('[aria-busy=true]');
    if (operation === activeSetupAction && running) ClaspUIKit.setBusy(running, message);
  });
  initMonaco();
  loadAppInfo();
  checkSystemStatus();
});

// Make checkSystemStatus available globally for retry button
window.checkSystemStatus = checkSystemStatus;
