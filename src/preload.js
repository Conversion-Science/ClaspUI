/**
 * ClaspUI - Preload Script
 * Secure bridge between Main and Renderer processes
 * Exposes specific API functions while maintaining context isolation
 */

const { contextBridge, ipcRenderer } = require('electron');

// ============================================================================
// API DEFINITION
// ============================================================================

const claspuiAPI = {
  // ---------------------------------------------------------------------------
  // System Operations
  // ---------------------------------------------------------------------------

  /**
   * Check system status (clasp installation, login status)
   */
  checkStatus: () => ipcRenderer.invoke('system:checkStatus'),

  /**
   * Installs Clasp when user does not have Clasp installed
   */
  installClasp: () => ipcRenderer.invoke('clasp:install'),

  /**
   * Open a folder in the system file explorer
   */
  openFolder: (folderPath) => ipcRenderer.invoke('system:openFolder', folderPath),

  /**
   * Open a URL in the default browser
   */
  openExternal: (url) => ipcRenderer.invoke('system:openExternal', url),

  /**
   * Get application information
   */
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),

  // ---------------------------------------------------------------------------
  // Settings Operations
  // ---------------------------------------------------------------------------

  /**
   * Get the default backup directory setting
   */
  getDefaultDir: () => ipcRenderer.invoke('settings:getDefaultDir'),

  /**
   * Set the default backup directory setting (persistent)
   */
  setDefaultDir: (newDir) => ipcRenderer.invoke('settings:setDefaultDir', newDir),

  // ---------------------------------------------------------------------------
  // Clasp Operations
  // ---------------------------------------------------------------------------

  /**
   * Login to clasp (opens browser for OAuth)
   */
  login: () => ipcRenderer.invoke('clasp:login'),

  /**
   * Logout from clasp
   */
  logout: () => ipcRenderer.invoke('clasp:logout'),

  /**
   * List all Apps Script projects
   */
  listProjects: () => ipcRenderer.invoke('clasp:listProjects'),

  /**
   * Validate and extract script ID from URL or direct ID
   */
  validateScriptId: (input) => ipcRenderer.invoke('clasp:validateScriptId', input),

  /**
   * Get project name by script ID (from clasp list)
   */
  getProjectName: (scriptId) => ipcRenderer.invoke('clasp:getProjectName', scriptId),

  /**
   * Download and backup a single project
   */
  downloadProject: (params) => ipcRenderer.invoke('clasp:downloadProject', params),

  /**
   * Batch download multiple projects
   */
  batchDownload: (params) => ipcRenderer.invoke('clasp:batchDownload', params),

  /**
   * Push local project to Apps Script
   */
  pushProject: (params) => ipcRenderer.invoke('clasp:pushProject', params),

  // ---------------------------------------------------------------------------
  // Dialog Operations
  // ---------------------------------------------------------------------------

  /**
   * Open directory selection dialog
   */
  selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),

  /**
   * Open folder selection dialog for push (validates .clasp.json)
   */
  selectFolderForPush: () => ipcRenderer.invoke('dialog:selectFolderForPush'),

  // ---------------------------------------------------------------------------
  // Event Listeners
  // ---------------------------------------------------------------------------

  /**
   * Listen for download progress updates
   */
  onDownloadProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('download:progress', handler);
    return () => ipcRenderer.removeListener('download:progress', handler);
  },

  /**
   * Listen for batch download progress updates
   */
  onBatchProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('batch:progress', handler);
    return () => ipcRenderer.removeListener('batch:progress', handler);
  },

  /**
   * Listen for push progress updates
   */
  onPushProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('push:progress', handler);
    return () => ipcRenderer.removeListener('push:progress', handler);
  }
};

// ============================================================================
// EXPOSE API
// ============================================================================

contextBridge.exposeInMainWorld('claspui', claspuiAPI);

console.log('ClaspUI preload script loaded successfully');
