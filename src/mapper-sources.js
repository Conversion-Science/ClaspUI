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
      tree: commit.commit.tree.sha, scope, refType };
  }

  async function captureGithub(request, resolved, wholeBranch, maxBlobs = MAX_BLOBS) {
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
    let bytes = 0;
    let blobs = 0;
    let rateLimited = false;
    for (const item of data.tree) {
      if (item.type === 'tree') continue;
      const path = scope ? scope + '/' + item.path : item.path;
      const url = 'https://github.com/' + resolved.contentRepo + '/blob/' + resolved.sha + '/' + encodePath(path);
      const file = { path, url };
      files.push(file);
      if (sensitiveFile(path)) file.omitted = 'credential file';
      else if (item.type !== 'blob' || item.mode === '120000') file.omitted = 'unsupported';
      else if (item.size > MAX_FILE || bytes + item.size > MAX_TOTAL) file.omitted = 'size limit';
      else if (rateLimited) file.omitted = 'rate limit';
      else if (blobs >= maxBlobs) file.omitted = 'request limit';
      else {
        blobs++;
        let blob;
        try {
          blob = await request(base + '/git/blobs/' + item.sha);
        } catch (error) {
          if (!error.rateLimit) throw error;
          rateLimited = true;
          file.omitted = 'rate limit';
          continue;
        }
        const limit = Math.min(MAX_FILE, MAX_TOTAL - bytes);
        if (blob.size > limit) file.omitted = 'size limit';
        else if (blob.encoding !== 'base64') file.omitted = 'unsupported';
        else {
          const raw = atob(blob.content.replace(/\s/g, ''));
          if (raw.length > limit) file.omitted = 'size limit';
          else if (raw.includes('\0')) file.omitted = 'binary';
          else {
            try {
              file.source = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(raw, char => char.charCodeAt(0)));
              bytes += raw.length;
            } catch {
              file.omitted = 'binary';
            }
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
  const api = { repoRoute, resolveGithub, captureGithub, inventory, parseSnapshot, sensitiveFile };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.ClaspMapperSources = api;
})();

