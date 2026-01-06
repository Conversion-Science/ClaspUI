/**
 * ClaspUI - Preload Script
 * Secure bridge between Main and Renderer processes
 * Exposes specific API functions while maintaining context isolation
 */

const { contextBridge, ipcRenderer } = require('electron');

// ============================================================================
// API DEFINITION
// ============================================================================

/**
 * ClaspUI API exposed to the renderer process
 * All functions are async and communicate via IPC
 */
const claspuiAPI = {
  // ---------------------------------------------------------------------------
  // System Operations
  // ---------------------------------------------------------------------------

  /**
   * Check system status (clasp installation, login status)
   * @returns {Promise<{clasp: {installed: boolean, version: string}, login: {loggedIn: boolean, email: string}}>}
   */
  checkStatus: () => ipcRenderer.invoke('system:checkStatus'),

  /**
   * Open a folder in the system file explorer
   * @param {string} folderPath - Path to the folder
   */
  openFolder: (folderPath) => ipcRenderer.invoke('system:openFolder', folderPath),

  /**
   * Open a URL in the default browser
   * @param {string} url - URL to open
   */
  openExternal: (url) => ipcRenderer.invoke('system:openExternal', url),

  /**
   * Get application information
   * @returns {Promise<{version: string, platform: string, arch: string}>}
   */
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),

  // ---------------------------------------------------------------------------
  // Clasp Operations
  // ---------------------------------------------------------------------------

  /**
   * Login to clasp (opens browser for OAuth)
   * @returns {Promise<{success: boolean, message: string, email?: string}>}
   */
  login: () => ipcRenderer.invoke('clasp:login'),

  /**
   * Logout from clasp
   * @returns {Promise<{success: boolean, message: string}>}
   */
  logout: () => ipcRenderer.invoke('clasp:logout'),

  /**
   * List all Apps Script projects
   * @returns {Promise<{success: boolean, projects: Array<{name: string, id: string, url: string}>, count: number}>}
   */
  listProjects: () => ipcRenderer.invoke('clasp:listProjects'),

  /**
   * Validate and extract script ID from URL or direct ID
   * @param {string} input - URL or script ID
   * @returns {Promise<{success: boolean, scriptId?: string, url?: string, error?: string}>}
   */
  validateScriptId: (input) => ipcRenderer.invoke('clasp:validateScriptId', input),

  /**
   * Download and backup a single project
   * @param {object} params - Download parameters
   * @param {string} params.projectId - Script ID
   * @param {string} params.projectName - Project name
   * @param {string} params.backupDir - Backup directory path
   * @returns {Promise<{success: boolean, projectDir: string, files: string[], mergeResult: object}>}
   */
  downloadProject: (params) => ipcRenderer.invoke('clasp:downloadProject', params),

  /**
   * Batch download multiple projects
   * @param {object} params - Batch parameters
   * @param {Array} params.projects - Array of projects to download
   * @param {string} params.backupDir - Backup directory path
   */
  batchDownload: (params) => ipcRenderer.invoke('clasp:batchDownload', params),

  // ---------------------------------------------------------------------------
  // Dialog Operations
  // ---------------------------------------------------------------------------

  /**
   * Open directory selection dialog
   * @returns {Promise<{success: boolean, path?: string, canceled?: boolean}>}
   */
  selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),

  // ---------------------------------------------------------------------------
  // Event Listeners
  // ---------------------------------------------------------------------------

  /**
   * Listen for download progress updates
   * @param {function} callback - Callback function receiving progress data
   * @returns {function} - Unsubscribe function
   */
  onDownloadProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('download:progress', handler);
    return () => ipcRenderer.removeListener('download:progress', handler);
  },

  /**
   * Listen for batch download progress updates
   * @param {function} callback - Callback function receiving progress data
   * @returns {function} - Unsubscribe function
   */
  onBatchProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('batch:progress', handler);
    return () => ipcRenderer.removeListener('batch:progress', handler);
  }
};

// ============================================================================
// EXPOSE API
// ============================================================================

contextBridge.exposeInMainWorld('claspui', claspuiAPI);

// Log that preload is ready (helpful for debugging)
console.log('ClaspUI preload script loaded successfully');
