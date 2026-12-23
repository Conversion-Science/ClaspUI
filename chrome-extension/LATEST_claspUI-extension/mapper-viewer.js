'use strict';

(() => {
  const extension = globalThis.browser ?? chrome;
  const { el,icon,button,iconButton,notice,attachPopup,infoDialog,openDialog } = ClaspUIKit;
  const { ask,showError,showToast,downloadToast,savedDownload } = ClaspExtensionUI;
  const byId = name => document.getElementById(name);
  const id = location.hash.slice(1);
  const params = new URLSearchParams(location.search);
  const status = byId('status');
  const provenance = byId('snapshot');
  const empty = byId('empty');
  const surface = byId('workspace');
  const embedded = params.get('embedded') === '1';
  document.body.dataset.embedded = String(embedded);
  const host = params.get('host');
  function notifyHost(state, code) {
    if (embedded && ['https://github.com','https://script.google.com'].includes(host)) {
      window.parent.postMessage({ type:'claspui-mapper-view', id, state, code }, host);
    }
  }

  let current;
  let restored = false;
  let importedAiId;
  // Keeps the finished analysis and the person's place for the next time. The open map works without it.
  const saveMessage = request => {
    if (id && !restored) extension.runtime.sendMessage({ id,...request }).catch(() => {});
  };
  const invokeAi = (action,input) => extension.runtime.sendMessage({ ...input, action:'mapper:ai:' + action });
  async function adoptSnapshot() {
    if (importedAiId) return importedAiId;
    const snapshot = current;
    const result = await invokeAi('import',{ text:JSON.stringify(snapshot) });
    if (snapshot !== current || !restored) throw new Error('The snapshot changed. Select the code again.');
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
    hasAccess:origin => extension.permissions.contains({ origins:[origin + '/*'] }),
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
  // AI and export stay out of the map that is shown inside another website.
  function openTab() {
    const url = new URL(location.href);
    url.searchParams.delete('embedded');
    window.open(url.href,'_blank','noopener');
  }
  const exportButton = iconButton('download',embedded ? 'Open in a new tab to export' : 'Export map',embedded ? openTab : undefined);
  exportButton.disabled = true;
  const workspace = ClaspMapperUI.mount(surface,{
    actions:[exportButton],
    async previewImage(path) {
      if (!id || restored) throw new Error('Image previews are available for live captures.');
      return ask('mapper:previewImage',{ id,path });
    },
    onExportReady:ready => {
      exportButton.disabled = !ready;
      if (ready) notifyHost('ready');
      else exportDialog?.invalidate();
    },
    ...(ai ? { onAi:ai.open } : { openAiTab:openTab }),
    onAnalysis: analysis => saveMessage({ action:'mapper:cacheAnalysis',analysis }),
    onView: view => saveMessage({ action:'mapper:saveView',view })
  });

  let openExport;
  const exportDialog = embedded ? undefined : ClaspMapperExportUI.mount(document.querySelector('main'),exportButton,{
    getContext() {
      const context = workspace.getExportContext();
      return context && { ...context,displayTitle:displayName(current) };
    },save(output) {
      openExport = savedDownload(ClaspMapperExportUI.download(output));
      return 'download';
    },open:inFolder => openExport(inFolder),onBackground(name,error) {
      if (error) showToast(error.message || 'Try again, or choose another format.','error','The export could not be created');
      else downloadToast(name,openExport);
    }
  });

  function displayName(snapshot) {
    if (snapshot.kind !== 'apps') return snapshot.title || 'Saved snapshot';
    if (!restored) return params.get('name') || 'Apps Script project';
    return snapshot.title.includes(snapshot.projectId) ? 'Apps Script project' : snapshot.title;
  }

  function renderProvenance() {
    const text = el('div');
    const branch = current.detail || current.ref?.replace(/^refs\/(heads|tags)\//,'');
    text.append(el('h2',displayName(current)),el('p',[current.kind === 'github' && branch,current.scope || (current.kind === 'github' ? 'Entire repository' : ''),
      current.capturedAt && 'Captured ' + new Date(current.capturedAt).toLocaleString([],{ dateStyle:'medium',timeStyle:'short' })].filter(Boolean).join(' · ')));
    const save = iconButton('save','Save snapshot');
    const menu = el('div',null,'mapper-save-menu');
    attachPopup(save,menu);
    menu.append(el('p','The saved file contains your source code.'),button('Save snapshot with source',() => {
      menu.hidePopover();
      const saved = { ...current,title:displayName(current) };
      const name = ClaspMapperExport.filename(saved) + '_snapshot.json';
      const openSnapshot = savedDownload(ClaspMapperExportUI.download({ name,type:'application/json',bytes:JSON.stringify(saved) }));
      notice(status,'Download started: ' + name,{ tone:'success',action:{ label:'Show in folder',icon:'folder',
        run:() => openSnapshot(true).catch(error => showProblem(error,'The file could not be shown')) } });
    },{ icon:'save' }));
    const holder = el('div');
    holder.append(save,menu);
    provenance.replaceChildren(text,holder);
    provenance.hidden = false;
  }

  function render(snapshot, cache) {
    current = snapshot;
    empty.hidden = true;
    notice(status,'');
    document.title = displayName(snapshot) + ' · ClaspUI Code Mapper';
    ai?.dismiss?.();
    if (!embedded) renderProvenance();
    workspace.setSnapshot(snapshot,{ ...cache,snapshotKey:restored ? undefined : id,title:displayName(snapshot) });
  }

  const showProblem = (error, title) => {
    if (error instanceof TypeError || !error.code) notice(status,error instanceof TypeError ? 'Capture it again, or open a saved snapshot.' : error.message,{ tone:'error',title,code:error.code || 'MAP_VIEW' });
    else showError(status,error);
  };

  if (!embedded) {
    const picker = byId('open');
    const openSaved = () => picker.click();
    picker.addEventListener('change',async () => {
      const file = picker.files[0];
      picker.value = '';
      if (!file) return;
      try {
        if (file.size > 20 * 1024 * 1024) throw new Error('Choose a snapshot smaller than 20 MB.');
        const incoming = ClaspMapperSources.parseSnapshot(await file.text());
        restored = true;
        importedAiId = undefined;
        render(incoming);
      } catch (error) { showProblem(error instanceof SyntaxError ? new Error('Choose a snapshot file saved from Code Mapper.') : error,'This file could not be opened'); }
    });
    let helpDialog;
    byId('page-actions').append(button('Open saved',openSaved,{ icon:'folder' }),
      button('AI settings',event => ai.open(null,null,event.currentTarget),{ icon:'sparkle' }),
      button('Help',event => {
        if (!helpDialog) {
          helpDialog = infoDialog('How to use Code Mapper',[
            el('h4','1. Capture'),el('p','Open a project in the Apps Script editor or a repository on GitHub, then select Map. Capturing takes a read-only copy, and ClaspUI analyzes it in your browser.'),
            el('h4','2. Explore'),...ClaspMapperUI.mapHelp(),
            el('h4','Ask AI'),el('p','AI is optional and uses your own key. Press "View" to read the exact text that will be sent. Nothing is sent until you press Send.'),
            el('h4','Export'),el('p','Export saves the map as Markdown, SVG, PDF, PNG or an offline page. Save snapshot keeps a copy you can open again, and that file includes source code.')]);
          document.body.append(helpDialog);
        }
        openDialog(helpDialog,event.currentTarget);
      },{ icon:'help' }));
    empty.append(icon('map'),el('p','Select Map in the Apps Script editor or on a GitHub repository, or open a snapshot you saved.'),button('Open saved snapshot',openSaved,{ icon:'folder',className:'kit-button-primary' }));
    empty.hidden = Boolean(id);
  }

  if (id) {
    notice(status,'Opening the snapshot',{ tone:'busy' });
    ask('mapper:read',{ id,withSource:true }).then(result => {
      if (!restored) render(result.snapshot,result);
    }).catch(error => {
      if (restored) return;
      showProblem(error,'The map could not be shown');
      empty.hidden = embedded;
      notifyHost('error',error.code || 'MAP_VIEW');
    });
  }
})();
