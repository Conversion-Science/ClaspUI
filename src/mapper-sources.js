'use strict';

(() => {
  const MAX_TOTAL = 3 * 1024 * 1024;
  const MAX_FILE = 256 * 1024;
  const MAX_BLOBS = 300;
  const shaPattern = /^[a-f0-9]{40}$/i;
  const encodePath = value => value.split('/').map(encodeURIComponent).join('/');

  function canonicalFolder(value) {
    const segments = value.split('/').filter(Boolean);
    if (segments.some(segment => segment === '.' || segment === '..' || segment.includes('\\'))) {
      throw new Error('Enter a repository-relative folder path.');
    }
    return segments.join('/');
  }

  function sensitiveFile(path) {
    const parts = path.toLowerCase().split('/');
    const name = parts.at(-1);
    if (parts.some(part => ['.ssh','.aws','.gnupg'].includes(part))) return true;
    if (/^(?:credentials|secrets|tokens?)\.(?:json|ya?ml|toml)$/.test(name) || /^service[-_]?account.*\.json$/.test(name)) return true;
    return /^\.env(?:[._-]|$)/.test(name) || /^client_secret(?:[._-]|$)/.test(name) ||
      /^(?:\.clasprc\.json|github-pat\.md|id_(?:rsa|dsa|ecdsa|ed25519)|\.netrc|\.npmrc|\.pypirc)$/.test(name) ||
      /\.(?:pem|key|p12|pfx)$/.test(name);
  }

  function validContentRepo(value) {
    return typeof value === 'string' && /^[\w-]+\/[\w.-]+$/.test(value) && !['.','..'].includes(value.split('/')[1]);
  }

  function appsScriptId(url) {
    let parsed;
    try { parsed = new URL(url); } catch { return undefined; }
    if (parsed.origin !== 'https://script.google.com') return undefined;
    return /^\/(?:(?:u\/\d+\/)?home\/(?:u\/\d+\/)?projects|(?:macros\/)?d)\/([A-Za-z0-9_-]+)\/edit(?:\/|$)/.exec(parsed.pathname)?.[1];
  }

  function repoRoute(url) {
    const parsed = new URL(url);
    if (parsed.origin !== 'https://github.com') throw new Error('Open a GitHub repository on github.com.');
    const [owner, repo, route, ...parts] = parsed.pathname.split('/').slice(1).map(decodeURIComponent);
    if (!/^[\w-]+$/.test(owner || '') || !/^[\w.-]+$/.test(repo || '') || ['.','..'].includes(repo)) {
      throw new Error('Open a GitHub repository first.');
    }
    if (!route) return { owner, repo, route: 'root', parts: [] };
    if (route === 'releases' && parts[0] === 'tag' && parts[1]) return { owner, repo, route: 'tag', parts: parts.slice(1) };
    if (!['tree', 'commit', 'pull'].includes(route) || parts.length === 0) {
      throw new Error('Map from the repository root, a branch/folder, a commit, or a pull request.');
    }
    return { owner, repo, route, parts };
  }

  async function resolveGithub(request, source) {
    const { owner, repo } = source;
    if (!/^[\w-]+$/.test(owner || '') || !/^[\w.-]+$/.test(repo || '') || ['.','..'].includes(repo)) {
      throw new Error('Enter a valid GitHub owner and repository.');
    }
    const base = '/repos/' + owner + '/' + repo;
    let ref = source.ref;
    let scope = source.scope || '';
    let refType = /^refs\/tags\//.test(ref || '') ? 'tag' : shaPattern.test(ref || '') ? 'commit' : 'branch';
    let title = owner + '/' + repo;
    if (source.route === 'pull') {
      if (!/^[1-9]\d*$/.test(source.parts[0])) throw new Error('Invalid pull request.');
      const pr = await request(base + '/pulls/' + source.parts[0]);
      if (!validContentRepo(pr.head.repo?.full_name)) throw new Error('The pull request head repository is unavailable.');
      return {
        title, owner, repo, contentRepo: pr.head.repo.full_name, ref: pr.head.ref, sha: pr.head.sha,
        scope: canonicalFolder(scope), refType: 'pull', detail: 'PR #' + pr.number + ' · ' + pr.head.label + ' → ' + pr.base.label
      };
    }
    if (source.route === 'commit') {
      ref = source.parts[0];
      refType = 'commit';
    }
    if (source.route === 'tag') {
      ref = 'refs/tags/' + source.parts.join('/');
      refType = 'tag';
    }
    if (source.route === 'tree') {
      const parts = source.parts;
      if (shaPattern.test(parts[0])) {
        ref = parts[0];
        refType = 'commit';
        scope = parts.slice(1).join('/');
      } else {
        const explicit = parts[0] === 'refs' && (parts[1] === 'heads' || parts[1] === 'tags');
        const segments = explicit ? parts.slice(2) : parts;
        const prefix = segments[0]?.split('/')[0];
        if (!prefix) throw new Error('The GitHub ref is incomplete.');
        const refs = await Promise.all((explicit ? [parts[1]] : ['heads', 'tags']).map(async type => {
          const result = await request(base + '/git/matching-refs/' + type + '/' + encodeURIComponent(prefix));
          return result.map(item => ({ type, name: item.ref.slice(('refs/' + type + '/').length) }));
        }));
        const routePath = segments.join('/');
        const match = refs.flat().filter(item => routePath === item.name || routePath.startsWith(item.name + '/'))
          .sort((a, b) => b.name.length - a.name.length)[0];
        if (!match) throw new Error('This GitHub branch or tag could not be resolved.');
        ref = match.name;
        refType = match.type === 'heads' ? 'branch' : 'tag';
        scope = routePath.slice(ref.length).replace(/^\//, '');
        ref = 'refs/' + match.type + '/' + ref;
      }
    }
    if (!ref) ref = (await request(base)).default_branch;
    const commit = await request(base + '/commits/' + encodeURIComponent(ref));
    const label = ref.replace(/^refs\/(?:heads|tags)\//, '');
    return { title, owner, repo, contentRepo: owner + '/' + repo, ref: label, sha: commit.sha,
      tree: commit.commit.tree.sha, scope:canonicalFolder(scope), refType };
  }


  const imageTypes = {
    png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif',
    webp:'image/webp', ico:'image/x-icon', bmp:'image/bmp', avif:'image/avif', svg:'image/svg+xml'
  };
  const MAX_IMAGE = 1024 * 1024;

  function imageType(path) {
    const ext = path.split('.').at(-1)?.toLowerCase();
    return Object.hasOwn(imageTypes, ext) ? imageTypes[ext] : undefined;
  }

  function matchesImage(type, raw) {
    switch (type) {
      case 'image/png': return raw.startsWith('\x89PNG\r\n\x1a\n');
      case 'image/jpeg': return raw.startsWith('\xff\xd8\xff');
      case 'image/gif': return raw.startsWith('GIF87a') || raw.startsWith('GIF89a');
      case 'image/webp': return raw.startsWith('RIFF') && raw.slice(8,12) === 'WEBP';
      case 'image/x-icon': return raw.startsWith('\x00\x00\x01\x00');
      case 'image/bmp': return raw.startsWith('BM');
      case 'image/avif': return raw.slice(4,12) === 'ftypavif' || raw.slice(4,12) === 'ftypavis';
      case 'image/svg+xml':
        return /<svg(?:\s|>)/i.test(raw.slice(0,4096));
      default: return false;
    }
  }

  function gitFilePath(path) {
    return typeof path === 'string' && path.length <= 4096 &&
      path.split('/').every(part => part && part !== '.' && part !== '..' && !part.includes('\\') && !part.includes('\0'));
  }

  async function readPublicGithub(repo, sha, path, maxBytes) {
    if (!validContentRepo(repo) || !shaPattern.test(sha) || !gitFilePath(path)) throw new Error('Invalid GitHub source location.');
    const url = 'https://raw.githubusercontent.com/' + repo + '/' + sha + '/' + encodePath(path);
    const response = await fetch(url, {
      credentials:'omit', redirect:'error', signal:AbortSignal.timeout(15000)
    });
    if (!response.ok || !response.body) {
      void response.body?.cancel().catch(() => {});
      const error = new Error(response.status === 429 ? 'GitHub content is temporarily rate-limited. Wait and try again.' :
        'GitHub could not provide the file at the captured commit.');
      error.rateLimit = response.status === 429;
      error.unavailable = response.status === 404;
      throw error;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let bytes = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.length;
        if (bytes > maxBytes) {
          const error = new Error('This file exceeds the capture limit.');
          error.sizeLimit = true;
          throw error;
        }
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const output = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.length;
    }
    return output;
  }

  function byteString(bytes) {
    const parts = [];
    for (let i = 0; i < bytes.length; i += 8192) {
      parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
    }
    return parts.join('');
  }

  async function githubImage(snapshot, path, { request, readPublicFile } = {}) {
    if (snapshot.kind !== 'github' || !validContentRepo(snapshot.contentRepo) || !shaPattern.test(snapshot.sha) ||
        !gitFilePath(path) || sensitiveFile(path)) throw new Error('This file has no image preview.');
    const file = snapshot.files.find(item => item.path === path);
    const type = imageType(path);
    if (!type || !file?.preview || !shaPattern.test(file.preview.sha) || !Number.isSafeInteger(file.preview.size) ||
        file.preview.size <= 0 || file.preview.size > MAX_IMAGE) throw new Error('This image cannot be previewed.');
    let raw;
    if (readPublicFile) {
      raw = byteString(await readPublicFile(snapshot.contentRepo, snapshot.sha, path, file.preview.size));
    } else {
      const blob = await request('/repos/' + snapshot.contentRepo + '/git/blobs/' + file.preview.sha);
      if (blob.size !== file.preview.size || blob.encoding !== 'base64' || typeof blob.content !== 'string' ||
          blob.content.length > Math.ceil(MAX_IMAGE * 1.5)) throw new Error('GitHub did not return the expected image.');
      raw = atob(blob.content.replace(/\s/g,''));
    }
    if (raw.length !== file.preview.size || !matchesImage(type, raw)) throw new Error('The file is not a supported image.');
    return { type, base64:btoa(raw) };
  }

  function capturePriority(path) {
    if (/(?:^|\/)(?:vendor|vendors|node_modules|third.party|dist|build)\//i.test(path) || /\.min\.[a-z]+$/i.test(path)) return 2;
    return /\.(?:gs|[cm]?js|jsx|[cm]?ts|tsx|html?|css|py|go|java|c|cpp|h|hpp|rs|cs|rb|php|kt|swift|sh|sql|lua|dart)$/i.test(path) ? 0 : 1;
  }

  async function captureGithub(request, resolved, wholeBranch, maxBlobs = MAX_BLOBS, readPublicFile) {
    const scope = wholeBranch ? '' : canonicalFolder(resolved.scope || '');
    const base = '/repos/' + resolved.contentRepo;
    if (!shaPattern.test(resolved.sha) || !validContentRepo(resolved.contentRepo)) {
      throw new Error('GitHub did not return a valid commit.');
    }
    const treeSha = resolved.tree || (await request(base + '/commits/' + resolved.sha)).commit.tree.sha;
    let selectedTree = treeSha;
    for (const directory of scope.split('/').filter(Boolean)) {
      const tree = await request(base + '/git/trees/' + selectedTree);
      if (tree.truncated) throw new Error('GitHub truncated this folder listing. Select a narrower snapshot.');
      selectedTree = tree.tree.find(item => item.type === 'tree' && item.path === directory)?.sha;
      if (!selectedTree) throw new Error('That folder does not exist at the selected commit.');
    }
    const data = await request(base + '/git/trees/' + selectedTree + '?recursive=1');
    if (data.truncated) throw new Error('GitHub truncated this inventory. Select a narrower folder.');
    const files = [];
    const candidates = [];
    let bytes = 0;
    let blobs = 0;
    let rateLimited = false;
    for (const item of data.tree) {
      if (item.type === 'tree') continue;
      const path = scope ? scope + '/' + item.path : item.path;
      if (!gitFilePath(path)) continue;
      const url = 'https://github.com/' + resolved.contentRepo + '/blob/' + resolved.sha + '/' + encodePath(path);
      const file = { path, url };
      files.push(file);
      if (sensitiveFile(path)) file.omitted = 'credential file';
      else if (item.type !== 'blob' || item.mode === '120000' || !shaPattern.test(item.sha)) file.omitted = 'unsupported';
      else if (imageType(path)) {
        file.omitted = 'image';
        if (Number.isSafeInteger(item.size) && item.size > 0 && item.size <= MAX_IMAGE) {
          file.preview = { sha:item.sha, size:item.size };
        }
      } else if (/\.(?:zip|7z|gz|rar|pdf|exe|dll|so|dylib|wasm|woff2?|ttf|otf|mp[34]|webm|mov|wav|flac)$/i.test(path)) {
        file.omitted = 'binary';
      } else if (item.size > MAX_FILE) file.omitted = 'size limit';
      else candidates.push({ item,file,priority:capturePriority(path) });
    }
    candidates.sort((a,b) => a.priority-b.priority);
    for (const { item, file } of candidates) {
      const limit = Math.min(MAX_FILE, MAX_TOTAL - bytes);
      if (limit <= 0 || item.size > limit) file.omitted = 'size limit';
      else if (rateLimited) file.omitted = 'rate limit';
      else if (blobs >= maxBlobs) file.omitted = 'request limit';
      else {
        blobs++;
        let sourceBytes;
        try {
          if (readPublicFile) {
            sourceBytes = await readPublicFile(resolved.contentRepo, resolved.sha, file.path, limit);
            if (Number.isSafeInteger(item.size) && sourceBytes.length !== item.size) {
              file.omitted = 'content differs from tree';
              continue;
            }
          } else {
            const blob = await request(base + '/git/blobs/' + item.sha);
            if (blob.size > limit) { file.omitted = 'size limit'; continue; }
            if (blob.encoding !== 'base64' || typeof blob.content !== 'string') { file.omitted = 'unsupported'; continue; }
            sourceBytes = Uint8Array.from(atob(blob.content.replace(/\s/g, '')), char => char.charCodeAt(0));
          }
        } catch (error) {
          if (error.rateLimit) { rateLimited = true; file.omitted = 'rate limit'; continue; }
          if (error.sizeLimit) { file.omitted = 'size limit'; continue; }
          if (error.unavailable) { file.omitted = 'source unavailable'; continue; }
          throw error;
        }
        if (sourceBytes.length > limit) file.omitted = 'size limit';
        else if (sourceBytes.includes(0)) file.omitted = 'binary';
        else {
          try {
            file.source = new TextDecoder('utf-8', { fatal:true }).decode(sourceBytes);
            bytes += sourceBytes.length;
          } catch {
            file.omitted = 'binary';
          }
        }
      }
    }
    return { ...resolved, kind: 'github', scope, files, capturedAt: new Date().toISOString() };
  }

  function inventory(snapshot) {
    return { ...snapshot, files: snapshot.files.map(({ source, ...file }) => file) };
  }


  function parseSnapshot(text) {
    if (typeof text !== 'string' || text.length > 20 * 1024 * 1024) throw new Error('Snapshot is too large.');
    const data = JSON.parse(text);
    if (!data || !['github', 'apps', 'local'].includes(data.kind) || typeof data.title !== 'string' ||
        !Array.isArray(data.files) || data.files.length > 100000) throw new Error('Invalid Code Mapper snapshot.');
    const result = { kind: data.kind };
    for (const key of ['title', 'ref', 'scope', 'detail', 'projectId', 'sha', 'capturedAt']) {
      if (typeof data[key] === 'string') result[key] = data[key].slice(0, 1024);
    }
    if (['branch', 'tag', 'commit', 'pull'].includes(data.refType)) result.refType = data.refType;
    if (/^[\w-]+$/.test(data.owner || '')) result.owner = data.owner;
    if (/^[\w.-]+$/.test(data.repo || '') && !['.','..'].includes(data.repo)) result.repo = data.repo;
    if (validContentRepo(data.contentRepo)) result.contentRepo = data.contentRepo;
    result.files = data.files.map(file => {
      if (!file || typeof file.path !== 'string') throw new Error('Invalid snapshot entry.');
      const path = file.path.slice(0, 4096);
      const segments = path.split('/');
      const safePath = segments.every(part => part && part !== '.' && part !== '..' && !part.includes('\\'));
      const url = result.kind === 'github' && result.contentRepo && shaPattern.test(result.sha) && safePath
        ? 'https://github.com/' + result.contentRepo + '/blob/' + result.sha + '/' + encodePath(path) : undefined;
      return { path, url, omitted: typeof file.omitted === 'string' ? file.omitted.slice(0, 160) : undefined,
        source: typeof file.source === 'string' ? file.source : undefined };
    });
    return result;
  }
  function githubTokenExpiration(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}[ T]/.test(value)) return undefined;
    const expires = Date.parse(value);
    return Number.isFinite(expires) ? new Date(expires).toISOString() : undefined;
  }

  const api = { githubTokenExpiration, appsScriptId, repoRoute, resolveGithub, captureGithub, inventory, parseSnapshot, sensitiveFile, readPublicGithub, githubImage };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.ClaspMapperSources = api;
})();

