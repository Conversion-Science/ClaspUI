'use strict';

(() => {
  const api = window.claspui;
  const byId = id => document.getElementById(id);
  const view = byId('mapperView');
  const source = byId('mapperSource');
  const notice = byId('mapperStatus');
  const ai = ClaspMapperAIUI.mount(view,{ request: (action,input) => api.mapperAi(action,input), openUrl:url => api.openExternal(url), restoreFocus:task => workspace.focusAfterAi(task) });
  const exportButton = byId('mapperExport');
  const workspace = ClaspMapperUI.mount(byId('mapperWorkspace'),{ openUrl:url => api.openExternal(url), onAi:ai.open,
    onExportReady:ready => { exportButton.disabled = !ready;if (!ready) exportDialog.invalidate(); } });
  const exportDialog = ClaspMapperExportUI.mount(view,exportButton,{ getContext:workspace.getExportContext, async save(output) {
    const result=await api.mapperExport({name:output.name,bytes:output.bytes});
    if (!result.success) throw new Error(result.error);
    return !result.canceled;
  } });
  byId('mapperAiSettings').addEventListener('click',event => ai.open(null,null,event.currentTarget));
  const heading = byId('mapperSnapshot');
  const controls = [...view.querySelectorAll('button')];
  let snapshot;

  function updateSource() {
    for (const fields of view.querySelectorAll('[data-mapper-source]')) {
      fields.hidden = fields.dataset.mapperSource !== source.value;
    }
  }

  async function render(next) {
    snapshot = next;
    heading.textContent = [next.title, next.detail || next.ref, next.sha?.slice(0, 12),
      next.scope || (next.kind === 'github' ? 'Entire snapshot' : ''), next.capturedAt].filter(Boolean).join(' · ');
    const full = await api.mapperAnalysisSnapshot();
    if (!full.success) throw new Error(full.error);
    ai.dismiss();
    workspace.setSnapshot(full.snapshot,{ snapshotKey:full.snapshotId });
  }

  async function action(work) {
    controls.forEach(control => { control.disabled = true; });
    source.disabled = true;
    notice.textContent = 'Working…';
    try {
      const response = await work();
      if (!response.success) throw new Error(response.error);
      if (response.snapshot) await render(response.snapshot);
      notice.textContent = response.message || '';
    } catch (error) {
      notice.textContent = error.message;
    } finally {
      controls.forEach(control => { control.disabled = false; });
      byId('mapperSave').disabled = !snapshot;
      exportButton.disabled = !workspace.getExportContext();
      source.disabled = false;
    }
  }

  source.addEventListener('change', updateSource);
  byId('mapperGoogleSetup').addEventListener('click', () => {
    if (state.isLoggedIn) { notice.textContent = 'Google is already connected.'; return; }
    showInitScreen();
  });
  byId('mapperGoogleSignIn').addEventListener('click', () => action(async () => {
    notice.textContent = 'Complete Google sign-in in your browser.';
    const result = await api.login();
    if (result.success && !state.isLoggedIn) {
      await checkSystemStatus(true);
      if (state.isLoggedIn) switchView('mapper');
    }
    return { ...result, message: result.success ? 'Google connected as ' + result.email : '' };
  }));
  byId('mapperGithubStatus').addEventListener('click', () => action(() => api.mapperGithub({ method: byId('mapperGithubMethod').value })));
  byId('mapperGithubSignIn').addEventListener('click', () => action(async () => {
    notice.textContent = 'Complete GitHub sign-in in your browser. GitHub CLI copies the one-time code.';
    const result = await api.mapperGithub({ interactive: true, method: 'cli' });
    if (result.success) byId('mapperGithubMethod').value = 'cli';
    return result;
  }));
  byId('mapperCapture').addEventListener('click', () => action(() => api.mapperCapture({
    kind: source.value,
    method: byId('mapperGithubMethod').value,
    folder: byId('mapperUseIdeFolder').checked ? byId('ideProjectName').textContent : undefined,
    repo: byId('mapperRepo').value.trim(),
    ref: byId('mapperRef').value.trim(),
    scope: byId('mapperFolder').value.trim(),
    projectId: byId('mapperProjectId').value.trim()
  })));
  byId('mapperSave').addEventListener('click', () => action(() => api.mapperSaved('save')));
  byId('mapperOpen').addEventListener('click', () => action(() => api.mapperSaved('open')));
  updateSource();
})();

