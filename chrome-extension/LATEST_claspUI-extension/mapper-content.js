'use strict';

(() => {
  const extension = globalThis.browser ?? chrome;
  const github = location.hostname === 'github.com';
  const cache = new Map();
  let currentDialog;
  let currentUrl;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  async function message(action, data = {}) {
    const result = await extension.runtime.sendMessage({ action: 'mapper:' + action, ...data });
    if (!result?.success) throw Object.assign(new Error(result?.error || 'No response from ClaspUI. Refresh the page if the extension was updated.'), { code: result?.code });
    return result;
  }

  function openMapper() {
    if (currentDialog?.open) return;
    const url = location.href;
    const panel = element('dialog', '', 'claspui-mapper ' + (github ? 'claspui-mapper-github' : 'claspui-mapper-apps'));
    currentDialog = panel;
    panel.setAttribute('aria-label', 'Code Mapper');
    const close = element('button', 'Close');
    const title = element('h2', 'Code Mapper');
    const header = element('div', '', 'claspui-mapper-actions');
    header.append(title, close);
    const details = element('p', github ? 'Loading the current GitHub ref…' : 'Uses all latest saved project files. Save in Apps Script before capturing to include your edits.');
    const status = element('p');
    status.setAttribute('role', 'status');
    const select = element('select');
    select.setAttribute('aria-label', 'Scan scope');
    select.hidden = true;
    const capture = element('button', github ? 'Capture snapshot' : 'Map saved version');
    const connect = element('button', github ? 'GitHub settings' : 'Sign in to Google');
    const reconnect = element('button', 'Reconnect Google');
    reconnect.hidden = github;
    const refresh = element('button', 'Refresh scope');
    const open = element('button', 'Open snapshot in new tab');
    const actions = element('div', '', 'claspui-mapper-actions');
    const summary = element('p');
    const frame = element('iframe',null,'claspui-mapper-frame');
    frame.title = 'Code Mapper views';
    frame.hidden = true;
    const colorMode = document.documentElement.dataset.colorMode;
    const theme = !github ? 'apps' : colorMode === 'dark' || (colorMode !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'github-dark' : 'github-light';
    actions.append(select, capture, connect, reconnect, refresh, open);
    panel.append(header, details, actions, status, summary, frame);
    let last = cache.get(url);
    let ready = false;
    let busy = false;

    function update() {
      capture.disabled = busy || !ready;
      refresh.disabled = busy;
      connect.disabled = busy;
      reconnect.disabled = busy;
      open.disabled = busy || !last;
      frame.hidden = !last;
      if (last && frame.dataset.snapshot !== last.id) {
        frame.dataset.snapshot = last.id;
        frame.src = extension.runtime.getURL('mapper.html') + '?embedded=1&theme=' + theme + '#' + encodeURIComponent(last.id);
      }
      summary.textContent = last ? 'Captured ' + last.count + ' entries · ' + last.capturedAt +
        (last.omitted ? ' · ' + last.omitted + ' entries without captured source' : '') : '';
    }
    async function act(work) {
      if (busy) return;
      busy = true;
      status.textContent = 'Working…';
      update();
      try {
        status.textContent = (await work()) || '';
      } catch (error) {
        status.textContent = error.message;
      } finally {
        busy = false;
        update();
      }
    }
    async function prepare() {
      ready = false;
      const target = await message('prepare');
      if (github) {
        details.textContent = [target.title, target.detail || target.ref, target.sha?.slice(0, 12)].filter(Boolean).join(' · ');
        select.replaceChildren();
        if (target.scope) select.add(new Option('Current folder: ' + target.scope, 'folder'));
        select.add(new Option(target.detail ? 'Pull request head' : 'Entire snapshot', 'whole'));
        select.hidden = !target.scope;
      }
      ready = true;
    }
    close.addEventListener('click', () => panel.close());
    panel.addEventListener('close', () => panel.remove(), { once: true });
    const trustedClick = (button, action) => button.addEventListener('click', event => {
      if (event.isTrusted) act(action);
    });
    trustedClick(refresh, prepare);
    trustedClick(connect, async () => {
      await message('connect');
      if (github) return 'After updating the GitHub connection, return here and refresh the scope.';
      return 'Google connected. You can capture the saved project.';
    });
    trustedClick(reconnect, async () => {
      await message('connect', { reconnect: true });
      return 'Google reconnected. On Chromium, check the browser profile if project access is still denied.';
    });
    trustedClick(capture, async () => {
      last = await message('capture', { wholeBranch: select.value === 'whole' });
      if (cache.size >= 2 && !cache.has(url)) cache.delete(cache.keys().next().value);
      cache.set(url, last);
      return 'Snapshot captured.';
    });
    trustedClick(open, async () => {
      try {
        await message('open', { id: last.id, theme });
        return 'Snapshot opened.';
      } catch (error) {
        if (error.code === 'SNAPSHOT_EXPIRED') {
          last = undefined;
          cache.delete(url);
        }
        throw error;
      }
    });
    document.body.append(panel);
    panel.showModal();
    close.focus();
    act(prepare);
  }

  function mount() {
    if (!extension.runtime?.id) return;
    if (currentUrl !== location.href) {
      currentUrl = location.href;
      currentDialog?.close();
    }
    let host;
    if (github) {
      try { ClaspMapperSources.repoRoute(currentUrl); } catch {
        document.getElementById('claspui-mapper-trigger')?.remove();
        return;
      }
      const links = [...document.querySelectorAll('a[href$="/branches"]')];
      const parts = location.pathname.split('/').filter(Boolean);
      const branchPath = '/' + parts.slice(0, 2).join('/') + '/branches';
      const branch = links.find(link => link.pathname === branchPath && link.getClientRects().length > 0);
      const fallback = document.querySelector('main');
      host = parts.length <= 2 || ['tree','commit','pull','releases'].includes(parts[2]) ?
        (branch?.parentElement || (document.querySelector('meta[name="octolytics-dimension-repository_nwo"]') && fallback)) : null;
    } else {
      host = document.getElementById('claspui-ext-root');
    }
    const existing = document.getElementById('claspui-mapper-trigger');
    if (!host) {
      existing?.remove();
      return;
    }
    if (existing?.parentElement === host) return;
    existing?.remove();
    const button = element('button', 'Map', 'claspui-mapper-trigger');
    button.type = 'button';
    button.id = 'claspui-mapper-trigger';
    button.setAttribute('aria-haspopup', 'dialog');
    button.addEventListener('click', event => { if (event.isTrusted) openMapper(); });
    if (github && host.tagName === 'MAIN') host.prepend(button);
    else host.append(button);
  }

  mount();
  const poll = setInterval(() => {
    if (!extension.runtime?.id) {
      clearInterval(poll);
      currentDialog?.close();
      document.getElementById('claspui-mapper-trigger')?.remove();
      return;
    }
    mount();
  }, 700);
})();

