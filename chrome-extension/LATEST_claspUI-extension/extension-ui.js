'use strict';

// Interface pieces that only the browser extension needs. Pieces shared with the desktop app are in ui-kit.js.
(() => {
  const extension = globalThis.browser ?? chrome;
  const { el,icon,button,iconButton,setHint,notice,attachPopup,copyButton,openDialog } = ClaspUIKit;

  // Icon outlines come from Lucide (ISC licence, see mapper-vendor/LICENSE-lucide.txt).
  const shapes = {
    upload:'<path d="M12 15V3m-5 5 5-5 5 5M4 21h16"/>',
    format:'<path d="M21 6H3M15 12H3M17 18H3"/>',
    push:'<path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2M12 21v-9m-4 4 4-4 4 4"/>',
    pull:'<path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2M12 12v9m4-4-4 4-4-4"/>'
  };
  function toolIcon(name) {
    if (!shapes[name]) return icon(name);
    const svg = icon('file');
    svg.innerHTML = shapes[name];
    return svg;
  }

  async function ask(action, data = {}) {
    if (!extension.runtime?.id) throw new Error('ClaspUI was updated. Reload this page, then try again.');
    const result = await extension.runtime.sendMessage({ action,...data });
    if (!result?.success) throw Object.assign(new Error(result?.error || 'ClaspUI did not answer. Reload this page, then try again.'),{ code:result?.code });
    return result;
  }

  // Opens a file this page just downloaded, or shows it in its folder. The browser needs its download number first.
  function savedDownload(url) {
    const found = ask('download:find',{ url });
    found.catch(() => {});
    return async inFolder => ask('download:open',{ id:(await found).id,inFolder });
  }

  // A small message in the corner. It waits while the tab is in the background, so it is not missed.
  let toastTimer;
  let toastWait;
  function showToast(message, tone = 'neutral', title, actions = []) {
    toastWait?.abort();
    clearTimeout(toastTimer);
    document.getElementById('claspui-toast')?.remove();
    const toast = el('div',null,'claspui-toast');
    toast.id = 'claspui-toast';
    toast.popover = 'manual';
    const remove = () => toast.remove();
    const content = el('div');
    notice(content,message,{ tone,title });
    toast.append(content);
    if (tone !== 'busy') toast.append(iconButton('close','Dismiss',remove));
    if (actions.length) {
      const row = el('div',null,'claspui-toast-actions');
      row.append(...actions.map(({ label,icon:name,run }) => button(label,trusted(event => { remove();run(event); }),{ icon:name })));
      toast.append(row);
    }
    // Everything outside an open dialog is blocked, so the message goes inside it.
    (document.querySelector('dialog:modal') ?? document.body).append(toast);
    toast.showPopover();
    if (tone === 'busy') return;
    const start = () => { clearTimeout(toastTimer);if (!document.hidden) toastTimer = setTimeout(remove,actions.length ? 12000 : tone === 'error' ? 8000 : 3500); };
    toastWait = new AbortController();
    document.addEventListener('visibilitychange',start,{ signal:toastWait.signal });
    toast.addEventListener('pointerenter',() => clearTimeout(toastTimer));
    toast.addEventListener('pointerleave',start);
    start();
  }

  function downloadToast(name, open) {
    const run = inFolder => () => void open(inFolder).catch(error => showToast(error.message,'error','The file could not be opened'));
    showToast(name,'success','Your download is ready',[
      { label:name.endsWith('.zip') ? 'Open ZIP file' : 'Open file',icon:'external',run:run(false) },{ label:'Show in folder',icon:'folder',run:run(true) }]);
  }

  // These backend messages carry IDs or addresses, which belong under Error details.
  const plainMessages = {
    GOOGLE_EXTENSION_ID:'Load the ClaspUI Chromium test build, then connect again.',
    GOOGLE_OAUTH_REDIRECT:'Google could not finish signing you in. Try again.'
  };
  function showError(node, error, action) {
    const offline = !navigator.onLine || /^(Failed to fetch|NetworkError)/.test(error.message);
    const plain = plainMessages[error.code];
    notice(node,offline ? 'Check your internet connection, then try again.' : plain || error.message || 'Try again.',{ tone:'error',action,
      title:offline ? 'You are offline' : ClaspStatus.describe(error.code),code:plain ? error.code + ': ' + error.message : error.code });
  }

  // Pages that host ClaspUI can send their own clicks, so account and capture actions accept only real ones.
  const trusted = handler => event => { if (event.isTrusted) handler(event); };

  function connection(provider, name, refresh) {
    const control = el('button',null,'kit-icon-button connection');
    control.type = 'button';
    control.append(icon(provider),el('span',null,'connection-dot'));
    const panel = el('div',null,'connection-panel');
    attachPopup(control,panel);
    const header = el('div',null,'kit-dialog-header');
    const text = el('p');
    const status = el('div');
    const content = el('div',null,'connection-content');
    if (refresh) header.append(el('h3',name),iconButton('refresh','Check ' + name + ' again',() => void item.refresh()));
    else header.append(el('h3',name));
    panel.append(header,text,content,status);
    const root = el('div');
    root.append(control,panel);
    const item = { name,root,panel,text,status,content,state:'checking',refresh,
      open() { if (!panel.matches(':popover-open')) panel.showPopover(); },
      set(state, description, message = '') {
        this.state = state;
        control.dataset.state = state;
        setHint(control,name + ': ' + description);
        text.textContent = message;
        text.hidden = !message;
        this.onChange?.();
      } };
    item.set('checking','checking the connection');
    return item;
  }

  function googleConnection({ reconnect = false } = {}) {
    const item = connection('google','Google',async () => {
      if (pending) return;
      item.set('checking','checking the connection');
      notice(item.status,'');
      try { show((await ask('gas:connection')).google); }
      catch (error) { fail('error','could not check the connection',error); }
    });
    let pending;
    const signIn = button('Sign in to Google',trusted(() => void item.connect().catch(() => {})),{ className:'kit-button-primary' });
    const again = button('Reconnect Google',trusted(() => void item.connect(true).catch(() => {})),{ icon:'refresh' });
    again.dataset.hint = 'Use this to switch account or renew access to your projects.';
    const settings = button('Apps Script API settings',() => window.open('https://script.google.com/home/usersettings','_blank','noopener'),{ icon:'external' });
    settings.dataset.hint = 'Turn on the Google Apps Script API here if Google denies access to a project.';
    item.content.append(signIn,again,settings);
    function show({ status }) {
      const connected = status === 'connected';
      signIn.hidden = connected;
      again.hidden = !connected || !reconnect;
      item.set(connected ? 'connected' : 'disconnected',connected ? 'connected' : 'not connected',connected ? 'Connected.' : 'Sign in to use your Apps Script projects.');
    }
    function fail(state, description, error) {
      signIn.hidden = false;
      again.hidden = true;
      item.set(state,description);
      showError(item.status,error);
    }
    item.connect = (renew = false) => pending ??= (async () => {
      item.content.hidden = true;
      item.set('checking','waiting for Google sign-in');
      notice(item.status,'Finish signing in to Google in your browser',{ tone:'busy' });
      try {
        const { google } = await (renew ? ask('mapper:connect',{ reconnect:true }) : ask('gas:connect'));
        notice(item.status,'');
        show(google);
      } catch (error) {
        fail('disconnected','not connected',error);
        throw error;
      } finally {
        item.content.hidden = false;
        pending = undefined;
      }
    })();
    return item;
  }

  // GitHub accounts are managed on the ClaspUI home page, never inside another website.
  function githubConnection({ action = 'github:openSettings',canCheck = true } = {}) {
    const item = connection('github','GitHub',canCheck && (async () => {
      item.set('checking','checking the connection');
      notice(item.status,'');
      try {
        const { connected,login,status } = await ask('github:connection');
        item.set(connected ? 'connected' : 'disconnected',connected ? 'connected as ' + login : 'not connected',
          connected ? 'Connected as ' + login + '.' : status === 'reauthorize' ? 'GitHub needs you to connect again.' : 'Connect GitHub to use your repositories.');
      } catch (error) {
        item.set('error','could not check the connection');
        showError(item.status,error);
      }
    }));
    item.manage = async () => {
      try { await ask(action); }
      catch (error) { showError(item.status,error);item.open(); }
    };
    item.content.append(button('Manage GitHub',trusted(() => void item.manage()),{ icon:'settings' }));
    if (!canCheck) item.set('unknown','manage the connection','Private repositories need a GitHub connection.');
    return item;
  }

  function projectName() {
    const parts = document.title.split(' - ');
    return parts.length > 2 ? parts.slice(0,-2).join(' - ').trim() : 'Apps Script project';
  }

  function hostDialog({ title,iconName,name,copy,tools = [],className = '',opener }) {
    const dialog = el('dialog',null,('claspui-dialog ' + className).trim());
    dialog.setAttribute('aria-label',title);
    const heading = el('h3');
    heading.append(toolIcon(iconName),el('span',title));
    const details = el('p',null,'claspui-dialog-name');
    const label = el('span',name);
    details.append(label,copyButton(copy.label,copy.value));
    const text = el('div');
    text.append(heading,details);
    const close = iconButton('close','Close',() => dialog.close());
    const actions = el('div',null,'claspui-dialog-tools');
    actions.append(...tools,close);
    const header = el('header',null,'kit-dialog-header');
    header.append(text,actions);
    dialog.append(header);
    // Typing here must not trigger the shortcuts of the page underneath.
    for (const type of ['keydown','keypress','keyup']) dialog.addEventListener(type,event => event.stopPropagation());
    dialog.addEventListener('cancel',event => { if (close.disabled) event.preventDefault(); });
    dialog.addEventListener('click',event => { if (event.target === dialog && !close.disabled) dialog.close(); });
    dialog.addEventListener('close',() => {
      opener?.focus({ preventScroll:true });
      setTimeout(() => dialog.remove(),300);
    },{ once:true });
    document.body.append(dialog);
    openDialog(dialog,opener);
    return { dialog,label,close };
  }

  globalThis.ClaspExtensionUI = { ask,savedDownload,showToast,downloadToast,showError,trusted,toolIcon,connection,googleConnection,githubConnection,projectName,hostDialog };
})();
