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

  mapperGithub: (options) => ipcRenderer.invoke('mapper:github', options),
  mapperPicker: (options) => ipcRenderer.invoke('mapper:picker', options),
  mapperPreviewImage: (path, id) => ipcRenderer.invoke('mapper:previewImage', { path, id }),
  mapperExport: (payload) => ipcRenderer.invoke('mapper:export', payload),
  mapperOpenExport: inFolder => ipcRenderer.invoke('mapper:openExport',inFolder),
  mapperAi: (action, input) => ipcRenderer.invoke('mapper:ai', action, input),
  mapperAnalysisSnapshot: () => ipcRenderer.invoke('mapper:analysisSnapshot'),
  mapperCapture: (input) => ipcRenderer.invoke('mapper:capture', input),
  mapperSaved: (operation, name) => ipcRenderer.invoke('mapper:saved', operation, name),
  showMenu: position => ipcRenderer.invoke('window:showMenu', position),
  checkStatus: () => ipcRenderer.invoke('system:checkStatus'),
  installClasp: () => ipcRenderer.invoke('clasp:install'),
  openFolder: (folderPath) => ipcRenderer.invoke('system:openFolder', folderPath),
  openExternal: (url) => ipcRenderer.invoke('system:openExternal', url),
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),

  // ---------------------------------------------------------------------------
  // Settings Operations
  // ---------------------------------------------------------------------------

  getDefaultDir: () => ipcRenderer.invoke('settings:getDefaultDir'),
  setDefaultDir: (newDir) => ipcRenderer.invoke('settings:setDefaultDir', newDir),
  getGithubToken: () => ipcRenderer.invoke('settings:getGithubToken'),
  isGithubTokenStored: () => ipcRenderer.invoke('settings:githubTokenStored'),
  setGithubToken: (token) => ipcRenderer.invoke('settings:setGithubToken', token),

  // ---------------------------------------------------------------------------
  // Clasp Operations
  // ---------------------------------------------------------------------------

  login: () => ipcRenderer.invoke('clasp:login'),
  cancelLogin: () => ipcRenderer.invoke('clasp:cancelLogin'),
  logout: () => ipcRenderer.invoke('clasp:logout'),
  listProjects: () => ipcRenderer.invoke('clasp:listProjects'),
  validateScriptId: (input) => ipcRenderer.invoke('clasp:validateScriptId', input),
  getProjectName: (scriptId) => ipcRenderer.invoke('clasp:getProjectName', scriptId),
  downloadProject: (params) => ipcRenderer.invoke('clasp:downloadProject', params),
  batchDownload: (params) => ipcRenderer.invoke('clasp:batchDownload', params),
  pushProject: (params) => ipcRenderer.invoke('clasp:pushProject', params),

  // ---------------------------------------------------------------------------
  // GitHub Operations
  // ---------------------------------------------------------------------------

  githubValidateToken: (token) => ipcRenderer.invoke('github:validateToken', token),
  githubSyncConnection: (method) => ipcRenderer.invoke('github:syncConnection', method),
  githubSyncCliLogin: () => ipcRenderer.invoke('github:syncCliLogin'),
  githubSyncCliLogout: () => ipcRenderer.invoke('github:syncCliLogout'),
  githubCancelSyncCliLogin: () => ipcRenderer.invoke('github:cancelSyncCliLogin'),
  githubListRepos: (params) => ipcRenderer.invoke('github:listRepos', params),
  githubListBranches: (params) => ipcRenderer.invoke('github:listBranches', params),
  githubCreateRepo: (params) => ipcRenderer.invoke('github:createRepo', params),
  githubCreateBranch: (params) => ipcRenderer.invoke('github:createBranch', params),
  githubPush: (params) => ipcRenderer.invoke('github:push', params),
  githubPull: (params) => ipcRenderer.invoke('github:pull', params),

  // ---------------------------------------------------------------------------
  // Dialog Operations
  // ---------------------------------------------------------------------------

  selectDirectory: () => ipcRenderer.invoke('dialog:selectDirectory'),
  selectFolderForPush: () => ipcRenderer.invoke('dialog:selectFolderForPush'),

  // ---------------------------------------------------------------------------
  // IDE / File System Operations
  // ---------------------------------------------------------------------------

  ideSelectLocal: (kind) => ipcRenderer.invoke('ide:selectLocal', kind),
  ideOpenAppsProject: (input) => ipcRenderer.invoke('ide:openAppsProject', input),
  ideCancelOpen: (requestId) => ipcRenderer.invoke('ide:cancelOpen', requestId),
  readDir: (dirPath) => ipcRenderer.invoke('fs:readDir', dirPath),
  readFile: (filePath) => ipcRenderer.invoke('fs:readFile', filePath),
  writeFile: (params) => ipcRenderer.invoke('fs:writeFile', params),

  // ---------------------------------------------------------------------------
  // Event Listeners
  // ---------------------------------------------------------------------------

  onDebugLog: callback => ipcRenderer.on('debug:log', (_event, entry) => callback(entry)),

  onSetupProgress: callback => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('setup:progress', handler);
    return () => ipcRenderer.removeListener('setup:progress', handler);
  },

  onDownloadProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('download:progress', handler);
    return () => ipcRenderer.removeListener('download:progress', handler);
  },

  onBatchProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('batch:progress', handler);
    return () => ipcRenderer.removeListener('batch:progress', handler);
  },

  onPushProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('push:progress', handler);
    return () => ipcRenderer.removeListener('push:progress', handler);
  },

  onGithubProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('github:progress', handler);
    return () => ipcRenderer.removeListener('github:progress', handler);
  }
};

// ============================================================================
// EXPOSE API
// ============================================================================

contextBridge.exposeInMainWorld('claspui', claspuiAPI);

console.log('ClaspUI preload script loaded successfully');
