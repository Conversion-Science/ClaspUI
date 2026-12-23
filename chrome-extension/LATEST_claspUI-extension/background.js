const extension = globalThis.browser ?? chrome;

const CONFIG = {
  mergeExtensions: ['.gs', '.js'],
  gasFileTypeMap: { SERVER_JS: '.gs', HTML: '.html', JSON: '.json' }
};

const scope = 'https://www.googleapis.com/auth/script.projects';
const webClientId = '731507155155-76huo3pq8guma95nci873qh864erhqus.apps.googleusercontent.com';
const chromiumTestId = 'lmdbofepfglfedaplgogjaabpakmbglo';
const firefox = extension.runtime.getManifest().browser_specific_settings?.gecko != null;
const edge = /\bEdg(?:A|iOS)?\//.test(globalThis.navigator?.userAgent || '');
const chromeBrand = globalThis.navigator?.userAgentData?.brands?.some(item => item.brand === 'Google Chrome');
let pendingSignIn;
extension.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});

function googleError(code, message) {
  return Object.assign(new Error(message), { code });
}

function webRedirect() {
  const redirect = extension.identity.getRedirectURL();
  return firefox ? 'http://127.0.0.1/mozoauth2/' + new URL(redirect).hostname.split('.')[0] : redirect;
}

async function webGoogleSignIn() {
  const redirect = new URL(webRedirect());
  const state = crypto.randomUUID();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: webClientId, redirect_uri: redirect.href, response_type: 'token',
    scope, state, prompt: 'select_account'
  });
  let result;
  try {
    result = new URL(await extension.identity.launchWebAuthFlow({ interactive: true, url: url.href }));
  } catch (error) {
    if (/cancel|closed|did not approve/i.test(error.message || '')) {
      throw googleError('GOOGLE_SIGN_IN_CANCELLED', 'Google authorization was closed or declined. If Google showed an error, record its code and retry from ClaspUI setup.');
    }
    throw googleError('GOOGLE_OAUTH_REDIRECT', 'Google authorization could not finish. Check that this build’s redirect is registered: ' + redirect.href);
  }
  const fields = new URLSearchParams(result.hash.slice(1));
  if (result.origin !== redirect.origin || result.pathname !== redirect.pathname ||
      (fields.get('state') || result.searchParams.get('state')) !== state) {
    throw googleError('GOOGLE_OAUTH_RESPONSE', 'Google returned an unexpected sign-in response. Start a new connection from ClaspUI.');
  }
  if (fields.get('error') || result.searchParams.get('error')) {
    throw googleError('GOOGLE_SCOPE_DENIED', 'Google declined authorization. Check the account, OAuth audience, and Apps Script project permission.');
  }
  const token = fields.get('access_token');
  const lifetime = Number(fields.get('expires_in'));
  if (!token || !fields.get('scope')?.split(' ').includes(scope) || !Number.isFinite(lifetime) || lifetime <= 0 || lifetime > 86400) {
    throw googleError('GOOGLE_SCOPE_DENIED', 'Google did not grant the Apps Script project scope. Retry and allow project access.');
  }
  await extension.storage.session.set({ googleSession: { token, expiresAt: Date.now() + lifetime * 1000 } });
  return token;
}

async function checkGoogleInstall() {
  if (firefox || extension.runtime.id === chromiumTestId || !extension.management?.getSelf) return;
  const install = await extension.management.getSelf().catch(() => null);
  if (install?.installType === 'development') {
    throw googleError('GOOGLE_EXTENSION_ID', 'This unpacked build has ID ' + extension.runtime.id +
      '. Load the claspui Chromium test ZIP unpacked. Its Google OAuth ID is ' + chromiumTestId + '.');
  }
}

async function getGoogleAuthToken(interactive = false) {
  if (interactive) await checkGoogleInstall();
  const { googleSession } = await extension.storage.session.get('googleSession');
  if (googleSession?.expiresAt > Date.now() + 30000) return googleSession.token;
  if (!firefox && !edge && extension.identity.getAuthToken) {
    try {
      const response = await extension.identity.getAuthToken({ interactive: interactive && chromeBrand === true });
      const token = typeof response === 'string' ? response : response?.token;
      if (token) return token;
    } catch (error) {
      if (interactive && /cancel|closed|did not approve/i.test(error.message || '')) {
        throw googleError('GOOGLE_SIGN_IN_CANCELLED', 'Google authorization was closed or declined.');
      }
    }
  }
  if (interactive) return webGoogleSignIn();
  throw googleError('AUTH_REQUIRED', 'Connect Google to ClaspUI to read saved Apps Script files.');
}

async function clearGoogleSession(token) {
  await extension.storage.session.remove('googleSession');
  if (token && extension.identity.removeCachedAuthToken && !edge && !firefox) {
    try { await extension.identity.removeCachedAuthToken({ token }); } catch { /* This browser can lack profile-token support. */ }
  }
}

async function googleConnection() {
  const status = await getGoogleAuthToken().then(() => 'connected', () => 'disconnected');
  const { googleSession } = await extension.storage.session.get('googleSession');
  const expiresAt = status === 'connected' && googleSession?.expiresAt > Date.now() + 30000 ? new Date(googleSession.expiresAt).toISOString() : undefined;
  return { google: { status, redirect: webRedirect(), extensionId: extension.runtime.id, expiresAt } };
}

async function connectGoogle() {
  pendingSignIn ??= getGoogleAuthToken(true).finally(() => { pendingSignIn = undefined; });
  await pendingSignIn;
  return googleConnection();
}

async function gasRequest(scriptId, suffix = '', options = {}) {
  const token = await getGoogleAuthToken();
  const response = await fetch('https://script.googleapis.com/v1/projects/' + scriptId + suffix, {
    ...options,
    signal: AbortSignal.timeout(25000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
  });
  if (response.status === 401) {
    await clearGoogleSession(token);
    throw Object.assign(new Error('Your Google session expired. Sign in again and retry.'), { code: 'AUTH_REQUIRED' });
  }
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    const info = Array.isArray(details.error?.details) ? details.error.details : [];
    const reasons = new Set(info.map(item => item?.reason));
    if (reasons.has('SERVICE_DISABLED')) {
      throw googleError('GOOGLE_API_DISABLED', 'Enable the Apps Script API in the Google Cloud project that owns the extension OAuth client.');
    }
    if (reasons.has('ACCESS_TOKEN_SCOPE_INSUFFICIENT')) {
      throw googleError('GOOGLE_SCOPE_DENIED', 'Reconnect Google and allow Apps Script project access.');
    }
    if (response.status === 403 || response.status === 404) {
      throw googleError('GOOGLE_PROJECT_ACCESS', 'The connected Google account cannot read this saved project. Check sharing and the Apps Script API setting for that account.');
    }
    throw googleError('GOOGLE_API_ERROR', 'Apps Script could not complete the request (HTTP ' + response.status + ').');
  }
  return response.json();
}

function fetchProjectContent(scriptId) {
  return gasRequest(scriptId, '/content');
}

function updateProjectContent(scriptId, files) {
  return gasRequest(scriptId, '/content', { method: 'PUT', body: JSON.stringify({ files }) });
}

// ============================================================================
// GAS DOWNLOAD
// ============================================================================

async function downloadGasProject(scriptId) {
  let projectName = 'Untitled Project';
  try {
    const metadata = await gasRequest(scriptId);
    projectName = metadata.title || projectName;
  } catch (e) {
    console.warn('[GAS DOWNLOAD] Could not fetch metadata:', e.message);
  }

  const project = await fetchProjectContent(scriptId);
  const files = project.files || [];

  if (files.length === 0) {
    throw new Error('No files found in project. It may be empty or inaccessible.');
  }

  const fileList = files.map(f => {
    const ext = CONFIG.gasFileTypeMap[f.type] || '.txt';
    return { name: f.name, fullName: f.name + ext, type: f.type, source: f.source ?? '', ext };
  });

  const codeFiles = fileList.filter(f => CONFIG.mergeExtensions.includes(f.ext));
  const mergedMarkdown = generateMergedMarkdown(projectName, codeFiles, fileList);

  return {
    projectName, scriptId, files: fileList,
    codeFilesCount: codeFiles.length, totalFilesCount: fileList.length,
    mergedMarkdown, mergedFileName: sanitizeFolderName(projectName) + '_MERGED.md'
  };
}

function generateMergedMarkdown(projectName, codeFiles, allFiles) {
  const timestamp = new Date().toISOString();
  let content = `# ${projectName}\n\n`;
  content += `**Generated by ClaspUI Extension**\n\n`;
  content += `- **Date:** ${timestamp}\n`;
  content += `- **Total Files:** ${allFiles.length}\n`;
  content += `- **Code Files Merged:** ${codeFiles.length}\n\n`;
  content += `---\n\n`;

  if (codeFiles.length > 0) {
    content += `## Table of Contents\n\n`;
    codeFiles.forEach((f, i) => {
      const anchor = f.fullName.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();
      content += `${i + 1}. [${f.fullName}](#${anchor})\n`;
    });
    content += `\n---\n\n`;

    for (const file of codeFiles) {
      content += `## ${file.fullName}\n\n`;
      content += '```javascript\n';
      content += file.source;
      if (!file.source.endsWith('\n')) content += '\n';
      content += '```\n\n---\n\n';
    }
  }

  const nonCodeFiles = allFiles.filter(f => !CONFIG.mergeExtensions.includes(f.ext));
  if (nonCodeFiles.length > 0) {
    content += `## Appendix: Other Files\n\n`;
    for (const file of nonCodeFiles) {
      content += `### ${file.fullName}\n\n`;
      const lang = file.ext === '.html' ? 'html' : file.ext === '.json' ? 'json' : 'text';
      content += `\`\`\`${lang}\n`;
      content += file.source;
      if (!file.source.endsWith('\n')) content += '\n';
      content += '```\n\n';
    }
  }

  return content;
}

function sanitizeFolderName(name) {
  return name.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').trim() || 'Unnamed_Project';
}

// ============================================================================
// GAS UPLOAD
// ============================================================================

async function uploadToGasProject(scriptId, uploadFiles, preserveManifest) {
  const gasFiles = uploadFiles.map(({ name, type, source }) => ({ name, type, source }));
  if (!gasFiles.length) throw new Error('No valid files to upload');
  const names = new Set();
  for (const file of gasFiles) {
    if (!file.name || names.has(file.name)) throw new Error('Each Apps Script file must have a unique name.');
    names.add(file.name);
  }
  if (!gasFiles.some(f => f.name === 'appsscript' && f.type === 'JSON')) {
    if (preserveManifest === false) throw new Error('Include appsscript.json or enable manifest preservation.');
    const currentProject = await fetchProjectContent(scriptId);
    const manifest = currentProject.files?.find(f => f.name === 'appsscript' && f.type === 'JSON');
    if (!manifest) throw new Error('The current Apps Script manifest could not be found.');
    gasFiles.push({ name: manifest.name, type: manifest.type, source: manifest.source });
  }
  await updateProjectContent(scriptId, gasFiles);
  return { filesUploaded: gasFiles.length, fileNames: gasFiles.map(f => f.name) };
}

// ============================================================================
// GITHUB API
// ============================================================================

function githubRef(branch) {
  return branch.split('/').map(encodeURIComponent).join('/');
}

async function githubRequest(token, endpoint, options = {}, account = false) {
  const response = await fetch(`https://api.github.com${endpoint}`, {
    ...options,
    signal: AbortSignal.timeout(25000),
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json',
      ...options.headers
    }
  });
  if (!response.ok) {
    const rateLimit = response.status === 429 || (response.status === 403 &&
      (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')));
    if (response.status === 401) throw Object.assign(new Error('GitHub rejected the saved token. Reconnect GitHub in ClaspUI settings.'),
      { status:401, code:'GITHUB_AUTH' });
    if (rateLimit) throw Object.assign(new Error('GitHub rate limit reached. Wait before retrying.'),
      { status:response.status, code:'GITHUB_RATE_LIMIT', rateLimit:true });
    if (response.headers.get('x-github-sso')?.startsWith('required')) {
      throw Object.assign(new Error('Authorize the saved GitHub connection for your organization’s single sign-on, then retry.'), { status:403, code:'GITHUB_SSO' });
    }
    const error = await response.json().catch(() => ({}));
    throw Object.assign(new Error(error.message || 'GitHub API error: ' + response.status), { status:response.status });
  }
  const data = await response.json();
  return account ? { login:data.login, expiresAt:globalThis.ClaspMapperSources.githubTokenExpiration(
    response.headers.get('github-authentication-token-expiration')) } : data;
}

async function pushToGithub(token, owner, repo, branch, gasFiles, commitMessage) {
  const refData = await githubRequest(token, `/repos/${owner}/${repo}/git/ref/heads/${githubRef(branch)}`);
  const currentSha = refData.object.sha;

  const baseCommit = await githubRequest(token, '/repos/' + owner + '/' + repo + '/git/commits/' + currentSha);
  const files = gasFiles.map(file => ({
    path: file.name + (CONFIG.gasFileTypeMap[file.type] ?? '.txt'),
    mode: '100644', type: 'blob', content: file.source ?? ''
  }));
  if (!files.length) throw new Error('No Apps Script files to push.');
  const treeData = await githubRequest(token, '/repos/' + owner + '/' + repo + '/git/trees', {
    method: 'POST', body: JSON.stringify({ base_tree: baseCommit.tree.sha, tree: files })
  });

  const commitData = await githubRequest(token, `/repos/${owner}/${repo}/git/commits`, {
    method: 'POST', body: JSON.stringify({
      message: commitMessage || `ClaspUI Extension push - ${new Date().toISOString()}`,
      tree: treeData.sha, parents: [currentSha]
    })
  });

  await githubRequest(token, `/repos/${owner}/${repo}/git/refs/heads/${githubRef(branch)}`, {
    method: 'PATCH', body: JSON.stringify({ sha: commitData.sha })
  });

  return { commitSha: commitData.sha, filesPushed: files.length };
}

async function pullFromGithub(token, owner, repo, branch, scriptId) {
  const refData = await githubRequest(token, `/repos/${owner}/${repo}/git/ref/heads/${githubRef(branch)}`);
  const commitData = await githubRequest(token, `/repos/${owner}/${repo}/git/commits/${refData.object.sha}`);
  const treeData = await githubRequest(token, `/repos/${owner}/${repo}/git/trees/${commitData.tree.sha}`);

  if (treeData.truncated) throw new Error('GitHub returned an incomplete file list.');
  const codeEntries = treeData.tree.filter(item => {
    if (item.type !== 'blob' || item.path.includes('/')) return false;
    return /\.(gs|js|html|json)$/i.test(item.path);
  });

  const gasFiles = [];
  for (const entry of codeEntries) {
    const blobData = await githubRequest(token, `/repos/${owner}/${repo}/git/blobs/${entry.sha}`);
    if (blobData.encoding !== 'base64') throw new Error('GitHub returned an unsupported file encoding.');
    const bytes = Uint8Array.from(atob(blobData.content.replace(/\s/g, '')), char => char.charCodeAt(0));
    const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const ext = entry.path.split('.').pop().toLowerCase();
    const name = entry.path.replace(/\.[^.]+$/, '');
    const type = (ext === 'gs' || ext === 'js') ? 'SERVER_JS' : ext === 'html' ? 'HTML' : ext === 'json' ? 'JSON' : 'SERVER_JS';
    gasFiles.push({ name, type, source: content });
  }

  const result = await uploadToGasProject(scriptId, gasFiles, true);
  return { filesUpdated: result.filesUploaded };
}

// ============================================================================
// MESSAGE LISTENERS
// ============================================================================

const ACCOUNT_SESSION = 'claspuiGithubAccount';
const GITHUB_AUTH_ORIGIN = 'https://github.com/*';
let githubDeviceQueue = Promise.resolve();
const deviceStarts = new Map();

async function githubCredentials() {
  const { claspui_github_token: savedToken, claspui_github_method: chosen } =
    await extension.storage.local.get(['claspui_github_token','claspui_github_method']);
  const method = chosen === 'account' ? 'account' : 'token';
  if (method !== 'account') return { method,token:savedToken,savedToken };
  const { [ACCOUNT_SESSION]: session } = await extension.storage.session.get(ACCOUNT_SESSION);
  if (!session || (session.expiresAt && session.expiresAt <= Date.now())) return { method,savedToken,expired:true };
  return { method,token:session.token,savedToken,expiresAt:session.expiresAt };
}

function githubDeviceAvailable() {
  return globalThis.ClaspGithubDevice?.configured(globalThis.claspGithubApp) === true;
}

function githubDeviceMessage(action, tabId) {
  const key = 'claspuiGithubDevice:' + tabId;
  if (action === 'github:device:cancel') {
    deviceStarts.delete(tabId);
    return extension.storage.session.remove(key).then(() => ({}));
  }
  const starting = action === 'github:device:start' ? {} : undefined;
  if (starting) deviceStarts.set(tabId,starting);
  const operation = githubDeviceQueue.then(async () => {
    if (!githubDeviceAvailable()) throw googleError('GITHUB_DEVICE_UNAVAILABLE','A ClaspUI GitHub App must be configured before you can sign in with an account.');
    if (!await extension.permissions.contains({ origins:[GITHUB_AUTH_ORIGIN] })) {
      throw googleError('GITHUB_DEVICE_PERMISSION','Allow GitHub sign-in access in your browser, then retry.');
    }
    if (action === 'github:device:start') {
      const { device,publicInfo } = await ClaspGithubDevice.start(claspGithubApp);
      if (deviceStarts.get(tabId) !== starting) throw googleError('GITHUB_DEVICE_DENIED','The setup window closed or sign-in was canceled.');
      await extension.storage.session.set({ [key]:device });
      return publicInfo;
    }
    const { [key]:device } = await extension.storage.session.get(key);
    let result;
    try { result = await ClaspGithubDevice.poll(claspGithubApp,device); }
    catch (error) {
      await extension.storage.session.remove(key);
      throw error;
    }
    const stillActive = async () => (await extension.storage.session.get(key))[key]?.secret === device.secret;
    if (!await stillActive()) throw googleError('GITHUB_DEVICE_DENIED','The setup window closed or sign-in was canceled.');
    if (result.status === 'pending') {
      await extension.storage.session.set({ [key]:device });
      return { status:'pending',delay:result.delay };
    }
    const { login } = await githubRequest(result.token,'/user');
    if (!await stillActive()) throw googleError('GITHUB_DEVICE_DENIED','The setup window closed or sign-in was canceled.');
    await extension.storage.session.set({ [ACCOUNT_SESSION]:{ token:result.token,expiresAt:result.expiresAt } });
    await extension.storage.local.set({ claspui_github_method:'account' });
    await extension.storage.session.remove(key);
    return { status:'connected', connected:true, method:'account',login,
      expiresAt:result.expiresAt ? new Date(result.expiresAt).toISOString() : undefined };
  });
  githubDeviceQueue = operation.catch(() => {});
  return operation.finally(() => {
    if (starting && deviceStarts.get(tabId) === starting) deviceStarts.delete(tabId);
  });
}

async function listGithubAppRepos(token) {
  const { installations } = await githubRequest(token,'/user/installations?per_page=100');
  if (!Array.isArray(installations) || !installations.length) {
    throw googleError('GITHUB_APP_NOT_INSTALLED','Install ClaspUI on the repositories you want to use, then refresh.');
  }
  const unique = new Map();
  for (const item of installations.slice(0,10)) {
    if (!Number.isSafeInteger(item.id) || item.id <= 0) continue;
    const { repositories } = await githubRequest(token,'/user/installations/' + item.id + '/repositories?per_page=100');
    for (const repo of repositories || []) unique.set(repo.full_name,repo);
  }
  return [...unique.values()];
}

let setupOpening = Promise.resolve();
const SETUP_WINDOW = 'claspuiSetupWindow';

function openSetup(section = '') {
  const url = extension.runtime.getURL('setup.html') + '?popup=1' + (section === 'github' ? '#github' : '');
  const operation = setupOpening.then(async () => {
    if (!extension.windows?.create) {
      await extension.tabs.create({ url });
      return;
    }
    const { [SETUP_WINDOW]: current } = await extension.storage.session.get(SETUP_WINDOW);
    if (current?.windowId != null && current?.tabId != null) {
      try {
        const window = await extension.windows.get(current.windowId);
        if (window.type === 'popup') {
          if (current.section !== section) {
            await extension.tabs.update(current.tabId,{ url });
            await extension.storage.session.set({ [SETUP_WINDOW]:{ ...current,section } });
          }
          await extension.windows.update(current.windowId,{ focused:true });
          return;
        }
      } catch {
        await extension.storage.session.remove(SETUP_WINDOW);
      }
    }
    const window = await extension.windows.create({ url,type:'popup',width:640,height:740,focused:true });
    if (window?.id != null) {
      const tab = window.tabs?.[0] ?? (await extension.tabs.query({ windowId:window.id }))[0];
      if (tab?.id != null) await extension.storage.session.set({ [SETUP_WINDOW]:{ windowId:window.id,tabId:tab.id,section } });
    }
  });
  setupOpening = operation.catch(() => {});
  return operation;
}

async function findDownload(url) {
  if (typeof url !== 'string' || !url.startsWith('blob:')) throw new Error('Download the file again.');
  for (let attempt = 0; attempt < 20; attempt++) {
    const [item] = await extension.downloads.search({ url });
    if (item) return { id:item.id };
    await new Promise(resolve => setTimeout(resolve,150));
  }
  throw new Error('The browser did not report this download. Look in its download list.');
}

// Opening starts before anything is awaited, because browsers only allow it directly after a click.
async function openDownload({ id, inFolder }) {
  const opening = inFolder ? undefined : extension.downloads.open(id);
  opening?.catch(() => {});
  const [item] = await extension.downloads.search({ id });
  if (item?.state === 'in_progress') throw Object.assign(new Error('The download is not finished yet. Try again in a moment.'),{ code:'DOWNLOAD_PENDING' });
  if (item?.state !== 'complete' || !item.exists) throw new Error('It was canceled, moved or deleted. Download it again.');
  if (inFolder) await extension.downloads.show(id);
  else await opening.catch(error => { if (/gesture|user (?:action|input)/i.test(error.message)) return extension.downloads.show(id); });
  return {};
}

extension.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request?.action === 'download:find' || request?.action === 'download:open') {
    (request.action === 'download:find' ? findDownload(request.url) : openDownload(request)).then(result => sendResponse({ success:true,...result }))
      .catch(error => sendResponse({ success:false,error:error.message,code:error.code }));
    return true;
  }
  if (typeof request?.action === 'string' && request.action.startsWith('mapper:')) {
    mapperMessage(request, sender).then(result => sendResponse({ success: true, ...result }))
      .catch(error => sendResponse({ success: false, error: error.message, code: error.code }));
    return true;
  }
  const projectId = globalThis.ClaspMapperSources.appsScriptId(sender.url);
  const fromSetup = sender.url?.split(/[?#]/)[0] === extension.runtime.getURL('setup.html');
  if (!request || typeof request.action !== 'string') return false;
  if (['github:device:start','github:device:poll','github:device:cancel'].includes(request.action)) {
    if (!fromSetup || sender.frameId !== 0 || !Number.isInteger(sender.tab?.id)) return false;
    githubDeviceMessage(request.action,sender.tab.id).then(result => sendResponse({ success:true, ...result }))
      .catch(error => sendResponse({ success:false, error:error.message, code:error.code }));
    return true;
  }
  const setupActions = ['gas:connect', 'gas:status', 'gas:connection', 'github:openSettings', 'github:connect', 'github:disconnect', 'github:useToken', 'github:connection'];
  if (sender.frameId !== 0 || (fromSetup ? !setupActions.includes(request.action) : !projectId)) return false;
  if (!fromSetup && ['github:connect', 'github:disconnect', 'github:useToken'].includes(request.action)) return false;
  request.scriptId = projectId;

  const handlers = {
    'gas:connect': connectGoogle,
    'gas:status': async () => {
      const result = await googleConnection();
      if (result.google.status !== 'connected') throw googleError('AUTH_REQUIRED', 'Connect Google to ClaspUI to read saved Apps Script files.');
      return result;
    },
    'gas:connection': googleConnection,
    'github:openSettings': async () => {
      await openSetup('github');
      return {};
    },
    'github:connect': async ({ candidate }) => {
      if (typeof candidate !== 'string' || !candidate.trim()) throw new Error('Enter a GitHub token.');
      const account = await githubRequest(candidate.trim(), '/user', {}, true);
      await extension.storage.local.set({ claspui_github_token:candidate.trim(), claspui_github_method:'token' });
      await extension.storage.session.remove(ACCOUNT_SESSION);
      return { ...account, connected:true, status:'connected', method:'token' };
    },
    'github:disconnect': async () => {
      const { method } = await githubCredentials();
      if (method === 'account') {
        await extension.storage.session.remove(ACCOUNT_SESSION);
      } else await extension.storage.local.remove('claspui_github_token');
      return {};
    },
    'github:useToken': async () => {
      const { savedToken } = await githubCredentials();
      if (!savedToken) throw googleError('GITHUB_DISCONNECTED','Enter a GitHub token to connect.');
      const account = await githubRequest(savedToken,'/user',{},true);
      await extension.storage.local.set({ claspui_github_method:'token' });
      await extension.storage.session.remove(ACCOUNT_SESSION);
      return { ...account, connected:true, status:'connected', method:'token' };
    },
    'github:connection': async ({ token, githubMethod, githubExpiry, canUseSavedToken }) => {
      const deviceAvailable = githubDeviceAvailable();
      const appInstallUrl = deviceAvailable ? 'https://github.com/apps/' + claspGithubApp.appSlug + '/installations/new' : undefined;
      const visual = { method:githubMethod, deviceAvailable, appInstallUrl, canUseSavedToken };
      if (!token) return { ...visual, connected:false, status:'disconnected' };
      try {
        const account = await githubRequest(token,'/user',{},true);
        return { ...account, ...visual, connected:true, status:'connected',
          expiresAt:githubExpiry ? new Date(githubExpiry).toISOString() : account.expiresAt };
      } catch (error) {
        if (error.code === 'GITHUB_AUTH') return { ...visual, connected:false, status:'reauthorize',code:error.code };
        throw error;
      }
    },
    'github:listRepos': async ({ token,githubMethod }) => {
      const repos = githubMethod === 'account' ? await listGithubAppRepos(token) : await githubRequest(token, '/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member');
      return { repos: repos.map(r => ({ name: r.name, fullName: r.full_name, owner: r.owner.login, private: r.private, defaultBranch: r.default_branch })) };
    },
    'github:listBranches': async ({ token, owner, repo }) => {
      const branches = await githubRequest(token, `/repos/${owner}/${repo}/branches?per_page=100`);
      return { branches: branches.map(b => ({ name: b.name })) };
    },
    'github:push': async ({ token, owner, repo, branch, scriptId, commitMessage }) => {
      const project = await fetchProjectContent(scriptId);
      return pushToGithub(token, owner, repo, branch, project.files, commitMessage);
    },
    'github:pull': async ({ token, owner, repo, branch, scriptId }) => {
      return pullFromGithub(token, owner, repo, branch, scriptId);
    },
    'gas:download': async ({ scriptId }) => downloadGasProject(scriptId),
    'gas:upload': async ({ scriptId, files, preserveManifest }) => uploadToGasProject(scriptId, files, preserveManifest)
  };

  // --- Monaco read/write (runs in MAIN world via extension.scripting) ---
  if (request.action === 'monaco:read') {
    const tabId = sender.tab?.id;
    if (!tabId) { sendResponse({ error: 'No tab ID' }); return false; }

    extension.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: () => {
        try {
          const editors = monaco.editor.getEditors ? monaco.editor.getEditors() : [];
          const editor = editors[0];
          if (!editor) return { error: 'No editor found' };
          const model = editor.getModel();
          if (!model) return { error: 'No model found' };
          return { source: model.getValue(), uri: model.uri.toString(), version: model.getVersionId() };
        } catch (e) { return { error: e.message }; }
      }
    }).then(results => {
      sendResponse(results?.[0]?.result || { error: 'Script execution failed' });
    }).catch(err => {
      sendResponse({ error: err.message });
    });
    return true;
  }

  if (request.action === 'monaco:write') {
    const tabId = sender.tab?.id;
    if (!tabId) { sendResponse({ error: 'No tab ID' }); return false; }
    const { text, uri, version } = request;

    extension.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: (text, uri, version) => {
        try {
          const editors = monaco.editor.getEditors ? monaco.editor.getEditors() : [];
          const editor = editors[0];
          if (!editor) return { error: 'No editor found' };
          const model = editor.getModel();
          if (!model) return { error: 'No model found' };
          if (model.uri.toString() !== uri || model.getVersionId() !== version) {
            return { error: 'The active file changed while formatting. Try again.' };
          }
          const fullRange = model.getFullModelRange();
          editor.executeEdits('claspui-format', [{ range: fullRange, text: text }]);
          return { success: true };
        } catch (e) { return { error: e.message }; }
      },
      args: [text, uri, version]
    }).then(results => {
      sendResponse(results?.[0]?.result || { error: 'Script execution failed' });
    }).catch(err => {
      sendResponse({ error: err.message });
    });
    return true;
  }

  const handler = handlers[request.action];
  if (!Object.hasOwn(handlers, request.action)) {
    sendResponse({ success: false, error: `Unknown action: ${request.action}` });
    return false;
  }

  async function dispatch() {
    if (['github:connection', 'github:listRepos', 'github:listBranches', 'github:push', 'github:pull'].includes(request.action)) {
      const { token,method,savedToken,expiresAt } = await githubCredentials();
      if (!token && request.action !== 'github:connection') throw Object.assign(new Error('Connect GitHub in ClaspUI setup first.'), { code:'GITHUB_DISCONNECTED' });
      request.token = token;
      request.githubMethod = method;
      request.githubExpiry = expiresAt;
      request.canUseSavedToken = method === 'account' && !!savedToken;
    }
    return handler(request);
  }
  dispatch()
    .then(result => sendResponse({ success: true, ...result }))
    .catch((error) => {
      sendResponse({ success: false, error: error.message, code: error.code });
    });

  return true;
});

// ============================================================================
// CONTEXT MENU — "Format with ClaspUI" right-click option
// ============================================================================

extension.runtime.onInstalled.addListener(() => {
  extension.contextMenus.removeAll().then(() => extension.contextMenus.create({
    id: 'claspui-format-file',
    title: 'Format with ClaspUI (Shift+Alt+F)',
    contexts: ['page', 'editable'],
    documentUrlPatterns: ['https://script.google.com/*/edit*']
  })).catch(console.error);
});

extension.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'claspui-format-file' && tab?.id) {
    extension.tabs.sendMessage(tab.id, { action: 'contextMenu:formatFile' }).catch(() => {});
  }
});

extension.action.onClicked.addListener(() => {
  openSetup().catch(() => {});
});

// Phase 2 source capture. Host pages receive status and inventory only.
let mapperStorage = Promise.resolve();

async function mapperGithubRequest(token, endpoint) {
  try {
    return await githubRequest(token, endpoint);
  } catch (error) {
    if (error.rateLimit || ['GITHUB_AUTH','GITHUB_SSO'].includes(error.code)) throw error;
    if (error.status === 401 || error.status === 404 || error.status === 403) {
      if (!token) {
        throw Object.assign(new Error('Connect a GitHub account in ClaspUI, then refresh the map. GitHub website sign-in and ClaspUI repository authorization are separate.'),
          { code:'GITHUB_CONNECT_REQUIRED' });
      }
      const ref = /\/(?:commits|git\/matching-refs|pulls)(?:\/|$)/.test(endpoint) && error.status === 404;
      const message = ref ? 'Refresh the map or pick a branch, tag, or pull request you can open. This ref may have moved or require repository access.' :
        'Check that the connected account and its ClaspUI authorization can read this repository, then refresh the map.';
      throw Object.assign(new Error(message), { code:ref ? 'GITHUB_REF_UNAVAILABLE' : 'GITHUB_REPO_ACCESS' });
    }
    throw error;
  }
}

function queueMapper(work) {
  const operation = mapperStorage.then(work);
  mapperStorage = operation.catch(() => {});
  return operation;
}

async function evictMapperState(items) {
  const keys = items.flatMap(({ id }) => ['mapperModel:' + id, 'mapperView:' + id]);
  if (keys.length) await extension.storage.session.remove(keys);
}

function saveMapperSnapshot(snapshot, ownerTab) {
  const id = crypto.randomUUID();
  return queueMapper(async () => {
    const { mapperSnapshots = [] } = await extension.storage.session.get('mapperSnapshots');
    let next = [{ id, snapshot, ownerTab }, ...mapperSnapshots].slice(0, 2);
    await evictMapperState(mapperSnapshots.filter(old => !next.some(item => item.id === old.id)));
    try {
      await extension.storage.session.set({ mapperSnapshots: next });
    } catch {
      next = next.slice(0, 1);
      await evictMapperState(mapperSnapshots);
      await extension.storage.session.set({ mapperSnapshots: next });
    }
    return id;
  });
}

async function getMapperSnapshot(id, ownerTab) {
  const { mapperSnapshots = [] } = await extension.storage.session.get('mapperSnapshots');
  const snapshot = mapperSnapshots.find(item => item.id === id &&
    (ownerTab === undefined || ownerTab === item.ownerTab))?.snapshot;
  if (!snapshot) throw Object.assign(new Error('This session snapshot is unavailable. Capture it again or open a saved snapshot.'), { code: 'SNAPSHOT_EXPIRED' });
  return snapshot;
}

// A capture belongs to its tab and page, so it goes on after the map is closed or the page is reloaded.
const mapperCaptures = new Map();

function captureOnce(tabId, url, work) {
  const key = tabId + ' ' + url;
  if (!mapperCaptures.has(key)) {
    // Browsers stop an idle extension worker, and waiting for a slow answer counts as idle.
    const awake = setInterval(() => void extension.runtime.getPlatformInfo(),20000);
    mapperCaptures.set(key,work().then(async capture => {
      await extension.storage.session.set({ ['mapperLatest:' + tabId]:{ url,capture } }).catch(() => {});
      return capture;
    }).finally(() => { clearInterval(awake);mapperCaptures.delete(key); }));
    mapperCaptures.get(key).then(capture => reportCapture(tabId,{ url,capture }),error => reportCapture(tabId,{ url,error:error.message,code:error.code })).catch(() => {});
  }
  return mapperCaptures.get(key);
}

// Tells the page that started the capture, and the tab the person is looking at now.
async function reportCapture(tabId, result) {
  const [active] = await extension.tabs.query({ active:true,lastFocusedWindow:true });
  const send = (id,message) => extension.tabs.sendMessage(id,{ action:'mapper:finished',...message },{ frameId:0 }).catch(() => {});
  await send(tabId,result);
  if (active && active.id !== tabId) await send(active.id,{ fromTab:tabId,failed:Boolean(result.error) });
}

async function latestCapture(tabId, url) {
  if (mapperCaptures.has(tabId + ' ' + url)) return { capturing:true };
  const key = 'mapperLatest:' + tabId;
  const latest = (await extension.storage.session.get(key))[key];
  if (latest?.url !== url || !await getMapperSnapshot(latest.capture.id,tabId).catch(() => null)) return {};
  return { capture:latest.capture };
}

async function openSnapshotTab({ id, name }, tabId) {
  await getMapperSnapshot(id,tabId);
  await extension.tabs.create({ url:extension.runtime.getURL('mapper.html') + '?name=' + encodeURIComponent(typeof name === 'string' ? name.slice(0,200) : '') + '#' + encodeURIComponent(id) });
  return {};
}

async function mapperMessage(request, sender) {
  const mapper = globalThis.ClaspMapperSources;
  const url = sender.url || '';
  const scriptId = mapper.appsScriptId(url);
  const fromViewer = url.split(/[?#]/)[0] === extension.runtime.getURL('mapper.html');
  if (fromViewer && request.action.startsWith('mapper:ai:')) return mapperAiRequest(request,sender);
  const fromHome = url.split(/[?#]/)[0] === extension.runtime.getURL('setup.html');
  if (fromHome && request.action.startsWith('mapper:ai:')) {
    const action = request.action.slice('mapper:ai:'.length);
    if (!['status','profiles','unlockProfiles','lockProfiles','rememberProfile','useProfile','removeProfile','models','selectModel','connect','disconnect'].includes(action)) {
      throw new Error('Open a Code Mapper snapshot to use this action.');
    }
    return mapperAiRequest(request,sender);
  }
  if (fromViewer) {
    const embedded = sender.frameId > 0;
    const ownerTab = embedded ? sender.tab?.id : undefined;
    if (embedded && ownerTab == null) throw new Error('Open the embedded mapper from its capture tab.');
    const snapshot = await getMapperSnapshot(request.id,ownerTab);
    const modelKey = 'mapperModel:' + request.id;
    const viewKey = 'mapperView:' + request.id;
    if (request.action === 'mapper:read') {
      const cached = await extension.storage.session.get([modelKey, viewKey]);
      return { snapshot: request.withSource === true ? snapshot : mapper.inventory(snapshot),
        analysis: cached[modelKey], view: cached[viewKey] };
    }
    if (request.action === 'mapper:previewImage') {
      const { token } = await githubCredentials();
      return mapper.githubImage(snapshot,request.path,token ? { request:endpoint => mapperGithubRequest(token,endpoint) } :
        { readPublicFile:mapper.readPublicGithub });
    }
    if (request.action === 'mapper:cacheAnalysis') {
      if (!request.analysis || new TextEncoder().encode(JSON.stringify(request.analysis)).length > 950000) {
        return { cacheSkipped:true };
      }
      return queueMapper(async () => {
        await getMapperSnapshot(request.id,ownerTab);
        await extension.storage.session.set({ [modelKey]: request.analysis });
        return {};
      });
    }
    if (request.action === 'mapper:saveView' && request.view && JSON.stringify(request.view).length <= 2000) {
      return queueMapper(async () => {
        await getMapperSnapshot(request.id,ownerTab);
        await extension.storage.session.set({ [viewKey]: request.view });
        return {};
      });
    }
    throw new Error('This action is unavailable in the snapshot viewer.');
  }
  if (sender.frameId !== 0 || sender.tab?.id == null) throw new Error('Open Code Mapper from the top-level host page.');
  if (request.action === 'mapper:showTab') {
    const tab = await extension.tabs.update(request.tabId,{ active:true });
    await extension.windows.update(tab.windowId,{ focused:true });
    return {};
  }
  if (request.action === 'mapper:open') return openSnapshotTab(request,sender.tab.id);
  let origin;
  try { origin = new URL(url).origin; } catch { throw new Error('Open Code Mapper from GitHub or an Apps Script editor.'); }
  if (origin === 'https://script.google.com' && !scriptId) {
    throw googleError('APPS_SCRIPT_EDITOR_REQUIRED', 'Open an Apps Script project in its editor and reload the page before mapping.');
  }
  const github = origin === 'https://github.com' ? mapper.repoRoute(url) : null;
  if (!scriptId && !github) throw new Error('Open Code Mapper from GitHub or an Apps Script editor.');
  const tabId = sender.tab.id;
  switch (request.action) {
    case 'mapper:prepare': {
      if (scriptId) return { title: 'Apps Script project', detail: 'Latest saved files', ...await googleConnection() };
      const { token } = await githubCredentials();
      const target = await mapper.resolveGithub(endpoint => mapperGithubRequest(token, endpoint), github);
      await extension.storage.session.set({ ['mapperTarget:' + tabId]: { url, target } });
      return { title: target.title, ref: target.ref, sha: target.sha, detail: target.detail, scope: target.scope };
    }
    case 'mapper:connect':
      if (scriptId) {
        if (request.reconnect === true) {
          if (pendingSignIn) await pendingSignIn.catch(() => {});
          await clearGoogleSession(await getGoogleAuthToken().catch(() => null));
        }
        return connectGoogle();
      }
      await openSetup('github');
      return {};
    case 'mapper:latest':
      return latestCapture(tabId,url);
    case 'mapper:capture': return captureOnce(tabId,url,async () => {
      let snapshot;
      if (scriptId) {
        const project = await fetchProjectContent(scriptId);
        let bytes = 0;
        const encoder = new TextEncoder();
        const files = (project.files || []).map(file => {
          const source = file.source ?? '';
          const size = encoder.encode(source).length;
          const path = file.name + (CONFIG.gasFileTypeMap[file.type] || '.txt');
          if (mapper.sensitiveFile(path)) return { path, omitted: 'credential file' };
          if (size > 256 * 1024 || bytes + size > 3 * 1024 * 1024) return { path, omitted: 'size limit' };
          bytes += size;
          return { path, source };
        });
        snapshot = { kind: 'apps', title: 'Apps Script ' + scriptId, projectId: scriptId,
          detail: 'Latest saved project', files, capturedAt: new Date().toISOString() };
      } else {
        const key = 'mapperTarget:' + tabId;
        const prepared = (await extension.storage.session.get(key))[key];
        if (!prepared || prepared.url !== url) throw new Error('Refresh the scope before capturing this GitHub page.');
        const { token } = await githubCredentials();
        snapshot = await mapper.captureGithub(endpoint => mapperGithubRequest(token, endpoint), prepared.target,
          request.wholeBranch === true, token ? undefined : 120, token ? undefined : mapper.readPublicGithub);
      }
      const id = await saveMapperSnapshot(snapshot,tabId);
      return { id, count: snapshot.files.length, capturedAt: snapshot.capturedAt,
        omitted: snapshot.files.filter(file => file.omitted).length,
        rateLimited: snapshot.files.filter(file => file.omitted === 'rate limit').length };
    });
    default:
      throw new Error('Unknown Code Mapper action.');
  }
}

extension.tabs.onRemoved.addListener(tabId => {
  deviceStarts.delete(tabId);
  extension.storage.session.remove(['mapperTarget:' + tabId,'mapperLatest:' + tabId,'claspuiGithubDevice:' + tabId]).catch(() => {});
});

const AI_STATE = 'mapperAiSession';
const mapperAI = globalThis.ClaspMapperAI.createService({
  async readState() { return (await extension.storage.session.get(AI_STATE))[AI_STATE]; },
  async writeState(state) {
    if (state.config) await extension.storage.session.set({ [AI_STATE]:state });
    else await extension.storage.session.remove(AI_STATE);
  },
  async getSnapshot(id) {
    if (!id) throw new Error('Capture or open a snapshot before selecting source.');
    return { id, snapshot:await getMapperSnapshot(id) };
  },
  isSensitive:globalThis.ClaspMapperSources.sensitiveFile,
  async analyze(snapshot) {
    const analyze = globalThis.claspAnalyzeForAI || (await import('./mapper-analysis.mjs')).analyze;
    return analyze(snapshot);
  },
  browser:true,
  profiles:globalThis.ClaspMapperAIVault?.createVault(extension.storage),
  async fetcher(url, options) {
    const origins = [new URL(url).origin + '/*'];
    if (!await extension.permissions.contains({ origins })) throw Object.assign(new Error('Provider permission was not granted.'),{ code:'AI_PERMISSION' });
    return fetch(url,options);
  }
});

async function mapperAiRequest(request, sender) {
  if (sender.frameId !== 0 || sender.tab?.id == null) {
    throw new Error('Open the snapshot in its own extension tab to use AI.');
  }
  const owner = String(sender.tab.id) + ':' + (sender.documentId || sender.url);
  const action = request.action.slice('mapper:ai:'.length);
  if (action === 'import') {
    const snapshot = globalThis.ClaspMapperSources.parseSnapshot(request.text);
    return { snapshotId:await saveMapperSnapshot(snapshot,sender.tab.id) };
  }
  return mapperAI.handle(action,request,{ owner });
}
