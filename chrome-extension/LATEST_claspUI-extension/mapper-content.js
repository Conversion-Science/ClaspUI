'use strict';

(() => {
  const extension = globalThis.browser ?? chrome;
  const { el,icon,button,iconButton,setBusy,notice } = ClaspUIKit;
  const { ask,showToast,showError,trusted,googleConnection,githubConnection,projectName,hostDialog } = ClaspExtensionUI;
  const github = location.hostname === 'github.com';
  // Captures belong to a page address, so they go on while the dialog is closed.
  const pages = new Map();
  const viewer = extension.runtime.getURL('mapper.html');
  let currentUrl;
  let currentDialog;

  function pageOf(url) {
    if (!pages.has(url)) {
      for (const [key,page] of pages) if (pages.size >= 3 && !page.capturing) pages.delete(key);
      pages.set(url,{});
    }
    return pages.get(url);
  }

  // Starts a capture, or joins the one that is already running for this page.
  function capturePage(url, wholeBranch) {
    const page = pageOf(url);
    page.error = page.news = undefined;
    page.capturing ??= ask('mapper:capture',{ wholeBranch }).then(capture => { page.last = capture;return capture; },error => {
      page.error = error;
      throw error;
    }).finally(() => {
      page.capturing = undefined;
      page.news = currentDialog?.open && currentUrl === url ? undefined : page.error ? 'error' : 'ready';
      markTrigger();
    });
    markTrigger();
    return page.capturing;
  }

  const triggerHints = { busy:'Capturing this code. Select to follow it.',ready:'The map is ready',error:'The capture did not finish. Select to see why.' };
  function markTrigger() {
    const trigger = document.getElementById('claspui-mapper-trigger');
    if (!trigger) return;
    const page = pages.get(location.href);
    const state = page?.capturing ? 'busy' : page?.news || '';
    if ((trigger.dataset.capture || '') === state) return;
    trigger.dataset.restingHint ??= trigger.dataset.hint;
    trigger.dataset.capture = state;
    trigger.dataset.hint = triggerHints[state] || trigger.dataset.restingHint;
  }

  extension.runtime.onMessage.addListener(message => {
    if (message?.action !== 'mapper:finished') return;
    const { url,capture,error,code,fromTab } = message;
    const failed = message.failed || Boolean(error);
    let action;
    if (fromTab != null) action = { label:'Go to that tab',icon:'external',run:() => void ask('mapper:showTab',{ tabId:fromTab }).catch(() => showToast('That tab was closed.','error')) };
    else {
      const page = pageOf(url);
      page.last = capture || page.last;
      if (location.href === url && currentDialog?.open) return;
      if (failed) page.error ??= Object.assign(new Error(error),{ code });
      page.news = failed ? 'error' : 'ready';
      markTrigger();
      if (location.href === url) action = { label:failed ? 'See why' : 'Open map',icon:'map',run:openMapper };
      else if (capture) action = { label:'Open map',icon:'external',run:() => void ask('mapper:open',{ id:capture.id,name:'' }).catch(() => showToast('Capture this page again.','error','The map is no longer available')) };
    }
    showToast(failed ? 'Nothing was changed. You can try again.' : fromTab != null ? 'It finished in another tab.' : capture.count + ' files captured.',
      failed ? 'error' : 'success',failed ? 'The capture did not finish' : 'Your code map is ready',action ? [action] : []);
  });

  function openMapper(event) {
    if (!event.isTrusted || currentDialog?.open) return;
    const url = location.href;
    const account = github ? githubConnection({ action:'mapper:connect',canCheck:false }) : googleConnection({ reconnect:true });
    const refresh = iconButton('refresh','Check this page again',trusted(() => void prepare()));
    const open = iconButton('external','Open the map in a new tab for AI and export',trusted(() => void openTab()));
    let target;
    const { dialog,label } = hostDialog({ title:'Code Mapper',iconName:'map',name:github ? location.pathname.split('/').slice(1,3).join('/') : projectName(),
      copy:github ? { label:'Copy repository name',value:() => location.pathname.split('/').slice(1,3).join('/') } :
        { label:'Copy Script ID',value:() => ClaspMapperSources.appsScriptId(url) },
      tools:[account.root,refresh,open],className:'claspui-mapper',opener:document.getElementById('claspui-mapper-trigger') || event.currentTarget });
    currentDialog = dialog;
    const repository = label.textContent;
    const scope = el('select',null,'kit-select');
    scope.setAttribute('aria-label','What to map');
    const capture = button('Capture snapshot',trusted(() => void captureSnapshot()),{ icon:'camera',className:'kit-button-primary' });
    const summary = el('p',null,'claspui-tool-limit');
    const actions = el('div',null,'claspui-mapper-actions');
    actions.append(scope,capture,summary);
    const status = el('div');
    const frameStatus = el('div');
    const frame = el('iframe',null,'claspui-mapper-frame');
    frame.title = 'Code map';
    frame.allowFullscreen = true;
    dialog.append(actions,status,frameStatus,frame);
    const page = pageOf(url);
    let last = page.last;
    let ready = false;
    let busy = false;
    let frameDeadline;
    const lifecycle = new AbortController();

    function update() {
      capture.disabled = busy || !ready;
      refresh.disabled = scope.disabled = busy;
      open.disabled = busy || !last;
      scope.hidden = scope.options.length < 2;
      frame.hidden = !last;
      summary.textContent = page.capturing ? 'You can close this. The capture goes on, and a message shows when it is ready.' : busy ? '' : last ? last.count + ' files · Captured ' + new Date(last.capturedAt).toLocaleString([],{ dateStyle:'medium',timeStyle:'short' }) +
        (last.omitted ? ' · ' + last.omitted + ' without source' : '') : github ? '' : 'Save your edits in Apps Script first. Unsaved edits are not included.';
      if (last ? frame.dataset.snapshot === last.id : !frame.dataset.snapshot) return;
      clearTimeout(frameDeadline);
      notice(frameStatus,'');
      if (!last) {
        frame.removeAttribute('src');
        delete frame.dataset.snapshot;
        return;
      }
      notice(frameStatus,'Drawing the map',{ tone:'busy' });
      frameDeadline = setTimeout(frameFailed,30000);
      frame.dataset.snapshot = last.id;
      frame.src = viewer + '?embedded=1&host=' + encodeURIComponent(location.origin) + '&name=' + encodeURIComponent(github ? '' : label.textContent) + '#' + encodeURIComponent(last.id);
    }
    function frameFailed() {
      showError(frameStatus,{ code:'MAP-EMBED',message:'Open it in a new tab instead.' },{ label:'Open in new tab',icon:'external',run:trusted(() => void openTab()) });
    }

    async function run(work) {
      if (busy) return;
      busy = true;
      notice(status,'');
      update();
      try {
        await work();
      } catch (error) {
        if (error.code === 'SNAPSHOT_EXPIRED') last = page.last = undefined;
        if (!github && error.code === 'AUTH_REQUIRED') void account.refresh();
        const connect = github ? /^GITHUB_(CONNECT_REQUIRED|AUTH|SSO|DISCONNECTED|REPO_ACCESS|RATE_LIMIT)$/.test(error.code) :
          ['GOOGLE_PROJECT_ACCESS','GOOGLE_SCOPE_DENIED'].includes(error.code);
        if (github && ['GITHUB_CONNECT_REQUIRED','GITHUB_AUTH'].includes(error.code)) account.set('disconnected','not connected','Connect GitHub, then check this page again.');
        showError(status,error,connect ? github ? { label:'Manage GitHub',icon:'settings',run:trusted(() => void account.manage()) } :
          { label:'Reconnect Google',icon:'refresh',run:trusted(() => void signIn(true)) } : undefined);
      }
      setBusy(capture);
      busy = false;
      update();
    }

    const prepare = () => run(async () => {
      ready = false;
      if (!github) {
        await account.refresh();
        ready = account.state === 'connected';
        return;
      }
      setBusy(capture,'Checking this page');
      target = await ask('mapper:prepare');
      label.textContent = [repository,target.detail || target.ref?.replace(/^refs\/(heads|tags)\//,'')].filter(Boolean).join(' · ');
      scope.replaceChildren(new Option(target.detail ? 'Pull request' : 'Entire repository','whole'));
      if (target.scope) scope.prepend(new Option('Folder ' + target.scope,'folder'));
      scope.selectedIndex = 0;
      ready = true;
    });

    const signIn = renew => account.connect(renew).then(() => notice(status,''),() => {});

    const captureSnapshot = () => run(async () => {
      setBusy(capture,'Capturing snapshot','camera');
      // Host pages receive the list and count only. The source stays inside the extension.
      const result = capturePage(url,scope.value === 'whole');
      update();
      last = await result;
      if (last.rateLimited) notice(status,'GitHub limited this capture, so ' + last.rateLimited + ' files have no source. Connect GitHub or try again later.',{ tone:'error',title:'Some files are missing' });
    });

    const openTab = () => run(() => ask('mapper:open',{ id:last.id,name:github ? '' : label.textContent }));

    // Google sign-in happens in this dialog, so the capture button unlocks as soon as it finishes.
    if (!github) account.onChange = () => {
      ready = account.state === 'connected';
      gate.hidden = account.state !== 'disconnected';
      update();
    };
    const gate = el('div',null,'claspui-gate');
    if (!github) {
      gate.append(icon('google'),el('p','Connect Google to map this project.'),button('Connect Google',trusted(() => void signIn()),{ className:'kit-button-primary' }));
      actions.before(gate);
    }
    gate.hidden = true;

    // GitHub is connected in another window, so check again when the person comes back.
    addEventListener('focus',() => { if (github && account.state === 'disconnected') void prepare(); },{ signal:lifecycle.signal });
    addEventListener('message',event => {
      if (event.source !== frame.contentWindow || event.origin !== extension.runtime.getURL('').replace(/\/$/,'') ||
          event.data?.type !== 'claspui-mapper-view' || event.data?.id !== last?.id) return;
      clearTimeout(frameDeadline);
      if (event.data.state === 'ready') notice(frameStatus,'');
      else if (event.data.code === 'SNAPSHOT_EXPIRED') {
        last = undefined;
        page.last = undefined;
        update();
        showError(status,{ code:'SNAPSHOT_EXPIRED',message:'Capture it again to see the map.' });
      } else if (event.data.state === 'error') frameFailed();
    },{ signal:lifecycle.signal });
    dialog.addEventListener('close',() => { lifecycle.abort();clearTimeout(frameDeadline); },{ once:true });
    // Shows the capture that finished or is still running from an earlier visit, also after the page was reloaded.
    async function resume() {
      const failed = page.error;
      page.error = page.news = undefined;
      markTrigger();
      const earlier = last || page.capturing || failed ? {} : await ask('mapper:latest').catch(() => ({}));
      if (!dialog.open) return;
      last ??= page.last = earlier.capture;
      update();
      if (page.capturing || earlier.capturing) await captureSnapshot();
      if (!dialog.open) return;
      const problem = [...status.childNodes];
      await prepare();
      if (failed) showError(status,failed);
      else if (problem.length && !status.childNodes.length) status.replaceChildren(...problem);
    }
    update();
    void resume();
  }

  globalThis.ClaspMapperLauncher = { open:openMapper };

  // Apps Script gets its Map button from content.js. GitHub pages change without reloading, so this looks for a place regularly.
  function mount() {
    if (currentUrl !== location.href) {
      currentUrl = location.href;
      currentDialog?.close();
    }
    markTrigger();
    if (!github) return;
    const existing = document.getElementById('claspui-mapper-trigger');
    try { ClaspMapperSources.repoRoute(currentUrl); } catch { existing?.remove();return; }
    const parts = location.pathname.split('/').filter(Boolean);
    const branchPath = '/' + parts.slice(0,2).join('/') + '/branches';
    const branch = [...document.querySelectorAll('a[href$="/branches"]')].find(link => link.pathname === branchPath && link.getClientRects().length > 0);
    const fallback = document.querySelector('meta[name="octolytics-dimension-repository_nwo"]') && document.querySelector('main');
    const host = parts.length <= 2 || ['tree','commit','pull','releases'].includes(parts[2]) ? branch?.parentElement || fallback : null;
    if (!host) { existing?.remove();return; }
    if (existing?.parentElement === host) return;
    existing?.remove();
    const trigger = el('button');
    trigger.type = 'button';
    trigger.id = 'claspui-mapper-trigger';
    trigger.className = 'claspui-github-trigger';
    trigger.dataset.hint = 'Map the code in this repository';
    trigger.setAttribute('aria-haspopup','dialog');
    trigger.append(icon('map'),el('span','Map'));
    trigger.addEventListener('click',openMapper);
    if (host.tagName === 'MAIN') host.prepend(trigger);
    else host.append(trigger);
  }

  mount();
  const poll = setInterval(() => {
    if (extension.runtime?.id) { mount();return; }
    clearInterval(poll);
    currentDialog?.close();
    document.getElementById('claspui-mapper-trigger')?.remove();
  },700);
})();
