'use strict';

(() => {
  const extension = globalThis.browser ?? chrome;
  const id = location.hash.slice(1);
  const params = new URLSearchParams(location.search);
  const theme = params.get('theme');
  const summary = document.getElementById('summary');
  const status = document.getElementById('status');
  const save = document.getElementById('save');
  const surface = document.getElementById('workspace');
  if (['github-light','github-dark','apps'].includes(theme)) {
    surface.dataset.hostTheme = theme;
    document.body.dataset.hostTheme = theme;
  }
  const embedded = params.get('embedded') === '1';
  document.body.dataset.embedded = String(embedded);

  let current;
  let restored = false;
  let importedAiId;
  const saveMessage = request => {
    if (!id || restored) return;
    extension.runtime.sendMessage({ id, ...request }).then(result => {
      if (restored) return;
      if (result?.cacheSkipped) status.textContent = 'This analysis is too large to cache. Other views can reanalyze the captured source locally.';
      else if (!result?.success) status.textContent = 'Unable to save session analysis or view settings.';
    }).catch(() => { if (!restored) status.textContent = 'Unable to save session analysis or view settings.'; });
  };
  const invokeAi = (action,input) => extension.runtime.sendMessage({ ...input, action:'mapper:ai:' + action });
  async function adoptSnapshot() {
    if (importedAiId) return importedAiId;
    const snapshot = current;
    const result = await invokeAi('import',{ text:JSON.stringify(snapshot) });
    if (snapshot !== current || !restored) throw new Error('The snapshot changed. Preview the current selection again.');
    if (!result?.success) throw new Error(result?.error || 'Could not open the saved snapshot for AI.');
    importedAiId = result.snapshotId;
    return importedAiId;
  }
  const ai = !embedded && ClaspMapperAIUI.mount(document.querySelector('main'),{
    async request(action,input) {
      const response = await invokeAi(action,input);
      if (restored && action === 'preview' && response?.code === 'SNAPSHOT_EXPIRED' && input.snapshotId === importedAiId) {
        importedAiId = undefined;
        return invokeAi(action,{ ...input,snapshotId:await adoptSnapshot() });
      }
      return response;
    },
    restoreFocus:task => workspace.focusAfterAi(task),
    async authorize(origin) {
      if (!await extension.permissions.request({ origins:[origin + '/*'] })) {
        throw new Error('Browser access for this provider was not granted.');
      }
    },
    async snapshotId() {
      if (!restored) return id;
      return adoptSnapshot();
    }
  });
  const aiSettings = document.getElementById('ai-settings');
  if (ai) aiSettings.addEventListener('click',event => ai.open(null,null,event.currentTarget));
  const exportButton = document.getElementById('export');
  const workspace = ClaspMapperUI.mount(surface,{
    onExportReady:ready => { exportButton.disabled = !ready;if (!ready) exportDialog?.invalidate(); },
    ...(ai ? { onAi:ai.open } : { openAiTab:() => {
      const url = new URL(location.href);
      url.searchParams.delete('embedded');
      window.open(url.href,'_blank','noopener');
    } }),
    onAnalysis: analysis => saveMessage({ action:'mapper:cacheAnalysis',analysis }),
    onView: view => saveMessage({ action:'mapper:saveView',view })
  });

  const exportDialog = !embedded && ClaspMapperExportUI.mount(document.querySelector('main'),exportButton,{
    getContext:workspace.getExportContext,save:ClaspMapperExportUI.download
  });

  async function read() {
    const result = await extension.runtime.sendMessage({ action:'mapper:read',id,withSource:true });
    if (!result?.success) throw new Error(result?.error || 'The snapshot is unavailable.');
    return result;
  }

  function render(snapshot, cache) {
    current = snapshot;
    summary.textContent = [snapshot.title, snapshot.detail || snapshot.ref, snapshot.sha?.slice(0,12),
      snapshot.scope || (snapshot.kind === 'github' ? 'Entire snapshot' : ''), snapshot.capturedAt].filter(Boolean).join(' · ');
    save.disabled = false;
    status.textContent = '';
    ai?.dismiss?.();
    workspace.setSnapshot(snapshot,{ ...cache,snapshotKey:restored ? undefined : id });
  }

  save.addEventListener('click', () => {
    const objectURL = URL.createObjectURL(new Blob([JSON.stringify(current)],{ type:'application/json' }));
    const link = document.createElement('a');
    link.href = objectURL;
    link.download = 'code-mapper-snapshot.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(objectURL),60000);
  });

  document.getElementById('open').addEventListener('change',async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('Snapshot is too large.');
      const incoming = ClaspMapperSources.parseSnapshot(await file.text());
      restored = true;
      importedAiId = undefined;
      render(incoming);
    } catch (error) {
      status.textContent = error.message;
    }
  });

  if (id) read().then(result => {
    if (!restored) render(result.snapshot,result);
  }).catch(error => { if (!restored) status.textContent = error.message; });
})();

