'use strict';

(() => {
  const extension = globalThis.browser ?? chrome;
  const byId = id => document.getElementById(id);
  const { el,icon,button,copyButton,notice } = ClaspUIKit;
  const { ask,showError,connection,googleConnection } = ClaspExtensionUI;

  const google = googleConnection();
  const github = connection('github','GitHub',refreshGithub);
  byId('connections').append(google.root,github.root);

  const gate = byId('connect');
  const gateText = el('p');
  const gateButton = button('Connect Google',() => { google.open();void google.connect().catch(() => {}); },{ className:'kit-button-primary' });
  gate.append(icon('google'),gateText,gateButton);
  google.onChange = () => {
    gate.hidden = google.state === 'connected';
    gateButton.hidden = google.state === 'checking';
    gateText.textContent = google.state === 'checking' ? 'Checking your Google connection.' : 'Connect Google to use your Apps Script projects.';
  };

  function homeLink(tag, name, title, text, attributes) {
    const link = Object.assign(el(tag,null,'home-link'),attributes);
    const label = el('span');
    label.append(el('strong',title),el('small',text));
    link.append(icon(name),label);
    byId('links').append(link);
    return link;
  }
  const newTab = { target:'_blank',rel:'noopener' };
  homeLink('a','file','Apps Script','Download, upload, format, sync and map a project',{ href:'https://script.google.com/home',...newTab });
  homeLink('a','map','Code Mapper','Open a saved map',{ href:'mapper.html',...newTab });
  const aiSettings = homeLink('button','sparkle','AI settings','Add or change your API keys',{ type:'button' });

  // GitHub sign-in uses the ClaspUI GitHub App when it is available, or a personal access token.
  const signIn = button('Sign in with GitHub',startDevice,{ className:'kit-button-primary' });
  const install = button('Choose repositories',() => window.open(options.appInstallUrl,'_blank','noopener'),{ icon:'external' });
  install.dataset.hint = 'Choose which repositories ClaspUI can use.';
  const useToken = button('',() => { tokenForm.hidden = !tokenForm.hidden;if (!tokenForm.hidden) token.focus(); },{ icon:'edit' });
  const tokenForm = el('form',null,'connection-field');
  const token = el('input',null,'kit-input');
  Object.assign(token,{ type:'password',autocomplete:'off',placeholder:'Paste your GitHub token',required:true });
  token.setAttribute('aria-label','GitHub personal access token');
  const tokenConnect = button('Connect token',null,{ className:'kit-button-primary' });
  tokenConnect.type = 'submit';
  const tokenHelp = button('Create a token on GitHub',() => window.open('https://github.com/settings/personal-access-tokens/new','_blank','noopener'),{ icon:'external' });
  tokenHelp.dataset.hint = 'Give it Contents access to the repositories you choose.';
  tokenForm.append(token,tokenConnect,tokenHelp);
  const useSaved = button('Use saved token',() => void change('github:useToken','Checking the saved token'),{ icon:'refresh' });
  const disconnect = button('',() => void change('github:disconnect','Disconnecting'),{ icon:'unplug' });
  github.content.append(signIn,install,useToken,tokenForm,useSaved,disconnect);

  let options = {};
  let device;
  const setLabel = (control, text) => { control.lastElementChild.textContent = text; };

  function renderGithub(result) {
    options = { ...options,...result };
    const { status,method,login,expiresAt,deviceAvailable,canUseSavedToken,appInstallUrl } = options;
    const connected = status === 'connected';
    const rejected = status === 'reauthorize';
    const account = method === 'account';
    signIn.hidden = !deviceAvailable || (connected && account);
    signIn.classList.toggle('kit-button-primary',!connected);
    setLabel(signIn,connected ? 'Use a GitHub account instead' : 'Sign in with GitHub');
    install.hidden = !(connected && account && appInstallUrl);
    tokenForm.hidden = connected || (deviceAvailable && !(rejected && !account));
    useToken.hidden = !deviceAvailable && !connected;
    setLabel(useToken,connected && !account ? 'Change token' : 'Use a personal access token');
    useSaved.hidden = !canUseSavedToken;
    disconnect.hidden = !connected && !rejected;
    setLabel(disconnect,account ? 'Disconnect' : 'Remove token');
    github.set(connected ? 'connected' : 'disconnected',connected ? 'connected as ' + login : 'not connected',
      connected ? 'Connected as ' + login + (expiresAt ? '. Access ends ' + new Date(expiresAt).toLocaleString([],{ dateStyle:'medium',timeStyle:'short' }) : '') + '.' :
      rejected ? account ? 'Your sign-in ended. Sign in again.' : 'GitHub no longer accepts the saved token. Replace or remove it.' : 'Connect GitHub to map private repositories and sync projects.');
  }

  async function refreshGithub() {
    if (device || github.content.hidden) return;
    github.set('checking','checking the connection');
    notice(github.status,'');
    try { renderGithub({ canUseSavedToken:false,expiresAt:undefined,...await ask('github:connection') }); }
    catch (error) {
      github.set('error','could not check the connection');
      showError(github.status,error);
    }
  }

  async function change(action, message, data) {
    if (github.content.hidden) return;
    github.content.hidden = true;
    github.set('checking',message.toLowerCase());
    notice(github.status,message,{ tone:'busy' });
    let problem;
    try { await ask(action,data); }
    catch (error) { problem = error; }
    github.content.hidden = false;
    await refreshGithub();
    if (problem) showError(github.status,problem);
  }

  tokenForm.addEventListener('submit',event => {
    event.preventDefault();
    const candidate = token.value;
    token.value = '';
    void change('github:connect','Checking the token',{ candidate });
  });

  // The attempt object tells late answers apart from the sign-in that is on screen.
  function finishDevice() {
    clearTimeout(device?.timer);
    device = undefined;
    github.content.hidden = false;
  }
  async function startDevice() {
    const attempt = device = {};
    github.content.hidden = true;
    notice(github.status,'Preparing GitHub sign-in',{ tone:'busy' });
    try {
      if (!await extension.permissions.request({ origins:['https://github.com/*'] })) {
        throw Object.assign(new Error('Allow access to github.com to sign in with your account.'),{ code:'GITHUB_DEVICE_PERMISSION' });
      }
      const { userCode,verificationUrl,delay } = await ask('github:device:start');
      if (attempt !== device) return;
      github.set('checking','waiting for GitHub sign-in','Enter this code on GitHub to finish signing in.');
      notice(github.status,'Waiting for GitHub',{ tone:'busy' });
      const code = el('div',null,'github-code');
      code.append(el('code',userCode),copyButton('Copy code',() => userCode));
      const panel = el('div',null,'connection-content');
      panel.append(code,button('Continue on GitHub',() => window.open(verificationUrl,'_blank','noopener'),{ icon:'external',className:'kit-button-primary' }),button('Cancel',cancelDevice));
      github.status.prepend(panel);
      github.open();
      poll(attempt,delay);
    } catch (error) {
      if (attempt !== device) return;
      finishDevice();
      await refreshGithub();
      showError(github.status,error);
    }
  }
  function poll(attempt, delay) {
    attempt.timer = setTimeout(async () => {
      if (attempt !== device) return;
      let problem;
      try {
        const result = await ask('github:device:poll');
        if (attempt !== device) return;
        if (result.status === 'pending') { poll(attempt,result.delay);return; }
      } catch (error) { problem = error; }
      if (attempt !== device) return;
      finishDevice();
      await refreshGithub();
      if (problem) showError(github.status,problem);
    },delay);
  }
  function cancelDevice() {
    finishDevice();
    void ask('github:device:cancel').catch(() => {});
    void refreshGithub().then(() => notice(github.status,'Sign-in canceled.'));
  }

  const ai = ClaspMapperAIUI.mount(document.querySelector('main'),{
    request:(action,input) => extension.runtime.sendMessage({ ...input,action:'mapper:ai:' + action }),
    hasAccess:origin => extension.permissions.contains({ origins:[origin + '/*'] }),
    async authorize(origin) {
      if (!await extension.permissions.request({ origins:[origin + '/*'] })) throw new Error('Allow access to this provider in your browser, then try again.');
    }
  });
  aiSettings.addEventListener('click',event => ai.open(null,null,event.currentTarget));

  void google.refresh();
  void refreshGithub().then(() => { if (location.hash === '#github') github.open(); });
})();
