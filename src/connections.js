'use strict';

// The Google and GitHub status in the title bar. Every page reads its connection from here.
const claspConnections = (() => {
  const api = window.claspui;
  const { el,icon,button,iconButton,setHint,notice,attachPopup } = ClaspUIKit;

  function connection(provider, name) {
    const control = el('button',null,'kit-icon-button connection');
    control.type = 'button';
    control.append(icon(provider),el('span',null,'connection-dot'));
    const panel = el('div',null,'connection-panel');
    attachPopup(control,panel);
    const header = el('div',null,'kit-dialog-header');
    const text = el('p');
    const status = el('div');
    const content = el('div',null,'connection-content');
    header.append(el('h3',name),iconButton('refresh','Check ' + name + ' again',() => { notice(status,'');void item.refresh({ announce:true }); }));
    panel.append(header,text,content,status);
    const wrapper = el('div');
    wrapper.append(control,panel);
    document.getElementById('connections').append(wrapper);
    const item = { name,panel,text,status,content,state:'checking',busy:false,
      open() { if (!panel.matches(':popover-open')) panel.showPopover(); },
      set(state, description) {
        this.state = state;
        control.dataset.state = state;
        setHint(control,name + ': ' + description);
        document.dispatchEvent(new CustomEvent('connectionchange',{ detail:provider }));
      } };
    item.set('checking','checking the connection');
    return item;
  }

  async function run(item, message, work, cancel) {
    if (item.busy) return;
    item.busy = true;
    item.content.hidden = true;
    item.set('checking',message);
    notice(item.status,message,{ tone:'busy' });
    if (cancel) item.status.append(button('Cancel',() => void cancel().catch(() => {})));
    let problem = '';
    try {
      const result = await work();
      if (!result.success && !result.canceled) throw new Error(result.error);
      notice(item.status,result.canceled ? 'Sign-in canceled.' : '');
      if (result.success) showToast({ title:item.name + ' connected',type:'success' });
    } catch (error) {
      problem = error.message || 'Try again.';
    }
    item.busy = false;
    item.content.hidden = false;
    await item.refresh();
    if (!problem) return;
    notice(item.status,problem,{ tone:'error',title:item.name + ' could not connect' });
    if (!item.panel.matches(':popover-open')) showToast({ title:item.name + ' could not connect',message:problem,type:'error' });
  }

  const google = connection('google','Google');
  const googleSignIn = button('Sign in to Google',() => {
    if (elements.dashboardScreen.classList.contains('hidden')) { google.panel.hidePopover();void handleLogin();return; }
    void run(google,'Finish signing in to Google in your browser',async () => {
      const result = await api.login();
      if (result.success) await checkSystemStatus(true);
      return result;
    },api.cancelLogin);
  },{ className:'kit-button-primary' });
  const googleSetup = button('Open Google setup',async () => { google.panel.hidePopover();if (await ideConfirmLeave()) showInitScreen(); });
  const googleLogout = button('Log out',() => { google.panel.hidePopover();void handleLogout(); },{ icon:'logout' });
  google.content.append(googleSignIn,googleSetup,googleLogout);
  google.show = ({ clasp,login }) => {
    if (google.busy) return;
    google.text.textContent = login.loggedIn ? 'Connected' + (login.email ? ' as ' + login.email : '') + '.' :
      clasp.installed ? 'Sign in to use your Apps Script projects.' : 'Install clasp to use Apps Script projects.';
    googleSignIn.hidden = login.loggedIn || !clasp.installed;
    googleSetup.hidden = clasp.installed;
    googleLogout.hidden = !login.loggedIn;
    google.set(login.loggedIn ? 'connected' : 'disconnected',login.loggedIn ? 'connected' : clasp.installed ? 'not connected' : 'clasp is not installed');
  };
  google.fail = () => {
    google.text.textContent = 'ClaspUI could not check Google. Check your internet connection and try again.';
    googleSignIn.hidden = false;
    googleSetup.hidden = googleLogout.hidden = true;
    google.set('error','could not check the connection');
  };
  google.refresh = async ({ announce } = {}) => {
    if (google.busy) return;
    if (announce) google.set('checking','checking the connection');
    try {
      const status = await api.checkStatus();
      if (status.login.loggedIn && !state.isLoggedIn) await checkSystemStatus(true);
      else google.show(status);
    } catch { google.fail(); }
  };

  const github = Object.assign(connection('github','GitHub'),{ method:'cli',user:null });
  const method = el('select',null,'kit-select');
  method.append(new Option('GitHub CLI account','cli'),new Option('Personal access token','token'));
  const methodLabel = el('label',null,'connection-field');
  methodLabel.append(el('span','Connect with'),method);
  const cliSignIn = button('Sign in with GitHub',() => void run(github,'Finish signing in to GitHub in your browser. The one-time code is already copied',
    api.githubSyncCliLogin,api.githubCancelSyncCliLogin),{ className:'kit-button-primary' });
  const cliLogout = button('Log out',() => {
    github.panel.hidePopover();
    showConfirmModal('Log out of GitHub?','This logs GitHub CLI out on this computer, so other apps that use it are logged out too.',async () => {
      github.set('checking','logging out');
      const result = await api.githubSyncCliLogout().catch(error => ({ error:error.message }));
      await github.refresh();
      showToast(result.success ? { title:'Logged out of GitHub',type:'success' } : { title:'GitHub is still connected',message:result.error,type:'error' });
    },'Log out','Cancel',true);
  },{ icon:'logout' });
  const tokenForm = el('form',null,'connection-field');
  const token = el('input',null,'kit-input');
  Object.assign(token,{ type:'password',autocomplete:'off',placeholder:'Paste your GitHub token',required:true });
  token.setAttribute('aria-label','GitHub personal access token');
  const tokenConnect = button('Connect token',null,{ className:'kit-button-primary' });
  tokenConnect.type = 'submit';
  const tokenHelp = button('Create a token on GitHub',() => api.openExternal('https://github.com/settings/personal-access-tokens/new'),{ icon:'external' });
  tokenHelp.dataset.hint = 'Give it Contents access to the repositories you choose.';
  tokenForm.append(token,tokenConnect,tokenHelp);
  tokenForm.addEventListener('submit',event => {
    event.preventDefault();
    const value = token.value.trim();
    token.value = '';
    if (value) void run(github,'Checking the token',async () => {
      const result = await api.githubValidateToken(value);
      return result.success ? api.setGithubToken(value) : result;
    });
  });
  const tokenRemove = button('Remove token',async () => {
    const saved = await api.setGithubToken(null).catch(error => ({ error:error.message }));
    await github.refresh();
    notice(github.status,saved.success ? 'GitHub token removed.' : saved.error,{ tone:saved.success ? 'neutral' : 'error' });
  },{ icon:'trash' });
  github.content.append(methodLabel,cliSignIn,cliLogout,tokenForm,tokenRemove);

  let githubRequest = 0;
  github.refresh = async ({ announce,selected } = {}) => {
    if (github.busy) return;
    const active = ++githubRequest;
    if (announce) github.set('checking','checking the connection');
    const result = await api.githubSyncConnection(selected).catch(error => ({ success:false,error:error.message }));
    if (active !== githubRequest || github.busy) return;
    addLog('GitHub: ' + (result.user ? 'connected as ' + result.user.login : result.error || 'not connected'),result.success ? 'info' : 'error');
    const { user,locked,hasToken } = result;
    github.method = method.value = result.method || github.method;
    github.user = user || null;
    const usesToken = github.method === 'token';
    github.text.textContent = user ? 'Connected as ' + user.login + (user.expiresAt ? '. The token expires ' + new Date(user.expiresAt).toLocaleDateString() : '') + '.' :
      !result.success ? navigator.onLine ? result.error || 'ClaspUI could not check GitHub. Try again.' : 'You are offline. Reconnect, then check again.' :
      locked ? 'Your saved token is locked by the system credential store. Unlock it or add the token again.' :
      usesToken ? 'Connect a token to use your repositories.' : 'Sign in to use your repositories. This needs GitHub CLI.';
    cliSignIn.hidden = usesToken || Boolean(user);
    cliLogout.hidden = usesToken || !user;
    tokenForm.hidden = !usesToken || Boolean(user);
    tokenRemove.hidden = !usesToken || !hasToken;
    github.set(user ? 'connected' : !result.success || locked ? 'error' : 'disconnected',
      user ? 'connected as ' + user.login : !result.success ? 'could not connect' : locked ? 'saved token is locked' : 'not connected');
  };
  method.addEventListener('change',() => { notice(github.status,'');void github.refresh({ announce:true,selected:method.value }); });

  addEventListener('online',() => { void google.refresh();void github.refresh(); });
  void github.refresh();
  return { google,github };
})();
