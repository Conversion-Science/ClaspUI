if (typeof importScripts === 'function') importScripts('mapper-sources.js', 'mapper-ai.js');
const extension = globalThis.browser ?? chrome;

const CONFIG = {
  mergeExtensions: ['.gs', '.js'],
  gasFileTypeMap: { SERVER_JS: '.gs', HTML: '.html', JSON: '.json' },
  editorUrlPattern: /^https:\/\/script\.google\.com\/(?:u\/\d+\/)?home\/projects\/([a-zA-Z0-9_-]+)\/edit(?:[/?#]|$)/
};

const scope = 'https://www.googleapis.com/auth/script.projects';
const firefox = typeof browser !== 'undefined' && !extension.identity.getAuthToken;
let pendingSignIn;
extension.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' }).catch(() => {});

async function getGoogleAuthToken(interactive = false) {
  if (!firefox) {
    try {
      const { token } = await extension.identity.getAuthToken({ interactive });
      if (token) return token;
    } catch (error) {
      if (interactive) throw new Error('Google sign-in failed. Check your browser account and try again.');
    }
  } else {
    const { googleSession } = await extension.storage.session.get('googleSession');
    if (googleSession?.expiresAt > Date.now() + 30000) return googleSession.token;

    if (interactive) {
      const clientId = globalThis.claspuiFirefoxClientId;
      if (!clientId) throw new Error('This Firefox build needs a Google OAuth client.');
      const subdomain = new URL(extension.identity.getRedirectURL()).hostname.split('.')[0];
      const redirect = 'http://127.0.0.1/mozoauth2/' + subdomain;
      const state = crypto.randomUUID();
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.search = new URLSearchParams({
        client_id: clientId, redirect_uri: redirect, response_type: 'token',
        scope, state, prompt: 'select_account'
      });
      const result = new URL(await extension.identity.launchWebAuthFlow({ interactive: true, url: url.href }));
      const expected = new URL(redirect);
      const fields = new URLSearchParams(result.hash.slice(1));
      const token = fields.get('access_token');
      const lifetime = Number(fields.get('expires_in'));
      if (result.origin !== expected.origin || result.pathname !== expected.pathname ||
          fields.get('state') !== state || !token || !fields.get('scope')?.split(' ').includes(scope) ||
          !Number.isFinite(lifetime) || lifetime <= 0) {
        throw new Error('Google did not grant Apps Script project access. Try signing in again.');
      }
      await extension.storage.session.set({ googleSession: { token, expiresAt: Date.now() + lifetime * 1000 } });
      return token;
    }
  }
  throw Object.assign(new Error('Connect your Google account and try again.'), { code: 'AUTH_REQUIRED' });
}

async function connectGoogle() {
  pendingSignIn ??= getGoogleAuthToken(true).finally(() => { pendingSignIn = undefined; });
  await pendingSignIn;
  return {};
}

async function gasRequest(scriptId, suffix = '', options = {}) {
  const token = await getGoogleAuthToken();
  const response = await fetch('https://script.googleapis.com/v1/projects/' + scriptId + suffix, {
    ...options,
    signal: AbortSignal.timeout(25000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
  });
  if (response.status === 401) {
    if (firefox) await extension.storage.session.remove('googleSession');
    else await extension.identity.removeCachedAuthToken({ token });
    throw Object.assign(new Error('Your Google session expired. Sign in again and retry.'), { code: 'AUTH_REQUIRED' });
  }
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    throw Object.assign(new Error(details.error?.message || 'Apps Script API error: ' + response.status), { status: response.status });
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

async function githubRequest(token, endpoint, options = {}) {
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
    const error = await response.json().catch(() => ({}));
    throw Object.assign(new Error(error.message || 'GitHub API error: ' + response.status), { status: response.status, rateLimit: response.status === 429 || (response.status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after'))) });
  }
  return response.json();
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

extension.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (typeof request?.action === 'string' && request.action.startsWith('mapper:')) {
    mapperMessage(request, sender).then(result => sendResponse({ success: true, ...result }))
      .catch(error => sendResponse({ success: false, error: error.message, code: error.code }));
    return true;
  }
  const projectId = sender.url?.match(CONFIG.editorUrlPattern)?.[1];
  const fromSetup = sender.url?.split(/[?#]/)[0] === extension.runtime.getURL('setup.html');
  if (!request || typeof request.action !== 'string') return false;
  const setupActions = ['gas:connect', 'gas:status', 'github:openSettings', 'github:connect', 'github:disconnect', 'github:connection'];
  if (fromSetup ? !setupActions.includes(request.action) : !projectId || sender.frameId !== 0) return false;
  if (!fromSetup && ['github:connect', 'github:disconnect'].includes(request.action)) return false;
  request.scriptId = projectId;

  const handlers = {
    'gas:connect': connectGoogle,
    'gas:status': async () => { await getGoogleAuthToken(); return {}; },
    'github:openSettings': async () => {
      await extension.tabs.create({ url: extension.runtime.getURL('setup.html') + '#github' });
      return {};
    },
    'github:connect': async ({ candidate }) => {
      if (typeof candidate !== 'string' || !candidate.trim()) throw new Error('Enter a GitHub token.');
      const { login } = await githubRequest(candidate.trim(), '/user');
      await extension.storage.local.set({ claspui_github_token: candidate.trim() });
      return { login };
    },
    'github:disconnect': async () => {
      await extension.storage.local.remove('claspui_github_token');
      return {};
    },
    'github:connection': async ({ token }) => {
      if (!token) return { connected: false };
      const { login } = await githubRequest(token, '/user');
      return { connected: true, login };
    },
    'github:listRepos': async ({ token }) => {
      const repos = await githubRequest(token, '/user/repos?sort=updated&per_page=100&affiliation=owner,collaborator,organization_member');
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
      const { claspui_github_token: token } = await extension.storage.local.get('claspui_github_token');
      if (!token && request.action !== 'github:connection') throw new Error('Connect GitHub in ClaspUI setup first.');
      request.token = token;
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
  extension.tabs.create({ url: extension.runtime.getURL('setup.html') });
});

// Phase 2 source capture. Host pages receive status and inventory only.
let mapperStorage = Promise.resolve();

async function mapperGithubRequest(token, endpoint) {
  try {
    return await githubRequest(token, endpoint);
  } catch (error) {
    if (error.rateLimit) throw Object.assign(new Error('GitHub rate limit reached. Wait before preparing another snapshot or use a connected account.'), { rateLimit: true });
    if (error.status === 401 || error.status === 404 || error.status === 403) {
      const failure = new Error(error.status === 404 ? 'GitHub source is unavailable. Check the current ref and repository access.' :
        'GitHub source access was denied or rate-limited. Check the ClaspUI connection and retry.');
      failure.code = 'GITHUB_ACCESS';
      failure.rateLimit = error.rateLimit;
      throw failure;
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

async function mapperMessage(request, sender) {
  const mapper = globalThis.ClaspMapperSources;
  const url = sender.url || '';
  const scriptId = url.match(CONFIG.editorUrlPattern)?.[1];
  const fromViewer = url.split(/[?#]/)[0] === extension.runtime.getURL('mapper.html');
  if (fromViewer && request.action.startsWith('mapper:ai:')) return mapperAiRequest(request,sender);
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
  const github = !scriptId && mapper.repoRoute(url);
  const tabId = sender.tab.id;
  switch (request.action) {
    case 'mapper:prepare': {
      if (scriptId) return { title: 'Apps Script project', detail: 'Latest saved files' };
      const { claspui_github_token: token } = await extension.storage.local.get('claspui_github_token');
      const target = await mapper.resolveGithub(endpoint => mapperGithubRequest(token, endpoint), github);
      await extension.storage.session.set({ ['mapperTarget:' + tabId]: { url, target } });
      return { title: target.title, ref: target.ref, sha: target.sha, detail: target.detail, scope: target.scope };
    }
    case 'mapper:connect':
      if (scriptId) {
        if (request.reconnect === true) {
          if (pendingSignIn) await pendingSignIn.catch(() => {});
          if (firefox) await extension.storage.session.remove('googleSession');
          else {
            const token = await getGoogleAuthToken().catch(() => null);
            if (token) await extension.identity.removeCachedAuthToken({ token });
          }
        }
        return connectGoogle();
      }
      await extension.tabs.create({ url: extension.runtime.getURL('setup.html') + '#github' });
      return {};
    case 'mapper:capture': {
      let snapshot;
      if (scriptId) {
        let project;
        try {
          project = await fetchProjectContent(scriptId);
        } catch (error) {
          if (error.status === 403 || error.status === 404) {
            throw new Error('This Google session cannot read the project. Check project sharing and Apps Script API access, then reconnect the account.');
          }
          throw error;
        }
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
        const { claspui_github_token: token } = await extension.storage.local.get('claspui_github_token');
        snapshot = await mapper.captureGithub(endpoint => mapperGithubRequest(token, endpoint), prepared.target,
          request.wholeBranch === true, token ? undefined : 40);
      }
      const id = await saveMapperSnapshot(snapshot,tabId);
      return { id, count: snapshot.files.length, capturedAt: snapshot.capturedAt,
        omitted: snapshot.files.filter(file => file.omitted).length };
    }
    case 'mapper:open':
      await getMapperSnapshot(request.id,tabId);
      const theme = ['github-light','github-dark','apps'].includes(request.theme) ? request.theme : '';
      await extension.tabs.create({ url: extension.runtime.getURL('mapper.html') + '?theme=' + theme + '#' + encodeURIComponent(request.id) });
      return {};
    default:
      throw new Error('Unknown Code Mapper action.');
  }
}

extension.tabs.onRemoved.addListener(tabId => {
  extension.storage.session.remove('mapperTarget:' + tabId).catch(() => {});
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
  browser:true,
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
