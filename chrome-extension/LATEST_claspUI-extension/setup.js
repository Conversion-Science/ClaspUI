const extension = globalThis.browser ?? chrome;

const connect = document.getElementById('connect');
const progress = document.getElementById('progress');
const status = document.getElementById('status');

connect.disabled = true;
status.textContent = 'Checking your Google connection...';
extension.runtime.sendMessage({ action: 'gas:status' }).then(result => {
  if (result?.success) {
    status.textContent = 'Connected to Google. Open an Apps Script project to use ClaspUI.';
    connect.hidden = true;
  } else {
    status.textContent = 'Google sign-in is needed for project operations.';
  }
}).catch(() => {
  status.textContent = 'Could not check the current connection. Try signing in.';
}).finally(() => { connect.disabled = false; });

connect.addEventListener('click', async () => {
  connect.disabled = true;
  progress.hidden = false;
  status.textContent = 'Complete Google sign-in in the browser window.';
  try {
    const result = await extension.runtime.sendMessage({ action: 'gas:connect' });
    if (!result?.success) throw new Error(result?.error || 'The extension did not respond.');
    status.textContent = 'Connected to Google. Open an Apps Script project to use ClaspUI.';
    connect.hidden = true;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    connect.disabled = false;
    progress.hidden = true;
  }
});

const githubForm = document.getElementById('github-form');
const githubInput = document.getElementById('github-token');
const githubStatus = document.getElementById('github-status');
const disconnect = document.getElementById('github-disconnect');

async function checkGitHub() {
  try {
    const result = await extension.runtime.sendMessage({ action: 'github:connection' });
    if (!result?.success) throw new Error(result?.error || 'Could not check the GitHub connection.');
    disconnect.hidden = !result.connected;
    githubStatus.textContent = result.connected ? 'Connected as ' + result.login : 'GitHub is disconnected.';
  } catch (error) {
    disconnect.hidden = false;
    githubStatus.textContent = error.message;
  }
}

githubForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = event.submitter;
  submit.disabled = true;
  disconnect.disabled = true;
  githubStatus.textContent = 'Checking the GitHub token...';
  try {
    const result = await extension.runtime.sendMessage({ action: 'github:connect', candidate: githubInput.value });
    if (!result?.success) throw new Error(result?.error || 'Could not connect to GitHub.');
    githubInput.value = '';
    disconnect.hidden = false;
    githubStatus.textContent = 'Connected as ' + result.login;
  } catch (error) {
    githubStatus.textContent = error.message;
  } finally {
    submit.disabled = false;
    disconnect.disabled = false;
  }
});

disconnect.addEventListener('click', async () => {
  try {
    const result = await extension.runtime.sendMessage({ action: 'github:disconnect' });
    if (!result?.success) throw new Error(result?.error || 'Could not disconnect GitHub.');
    await checkGitHub();
  } catch (error) {
    githubStatus.textContent = error.message;
  }
});

checkGitHub();
