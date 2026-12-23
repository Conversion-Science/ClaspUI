'use strict';

(() => {
  const api = window.claspui;
  const { el,icon,button,iconButton,setBusy,notice,combobox,infoIcon,openDialog,infoDialog,progressText,attachPopup } = ClaspUIKit;
  const byId = id => document.getElementById(id);
  const view = byId('mapperView');
  const status = byId('mapperStatus');
  const hint = byId('mapperHint');
  const gate = byId('mapperGate');
  const capture = byId('mapperCapture');
  const mapperNav = document.querySelector('.nav-item[data-view=mapper]');
  let capturing = false;
  const ideFolder = byId('mapperUseIdeFolder');
  const ideFolderInfo = infoIcon('Open a project in Code Editor to map its folder here.');
  ideFolder.closest('label').after(ideFolderInfo);
  const connections = claspConnections;
  const provenance = byId('mapperSnapshot');
  const sourceFields = byId('mapperSource');
  const source = () => sourceFields.querySelector('input:checked').value;

  let snapshot;
  let busy = false;

  const ai = ClaspMapperAIUI.mount(document.body,{ request:(action,input) => api.mapperAi(action,input),openUrl:url => api.openExternal(url),
    restoreFocus:task => workspace.focusAfterAi(task) });
  const exportButton = iconButton('download','Export map');
  exportButton.id = 'mapperExport';
  exportButton.disabled = true;
  const workspace = ClaspMapperUI.mount(byId('mapperWorkspace'),{ actions:[exportButton],openUrl:url => api.openExternal(url),onAi:ai.open,
    async previewImage(path, id) {
      const result = await api.mapperPreviewImage(path,id);
      if (!result.success) throw new Error(result.error);
      return result;
    },
    onExportReady(ready) {
      exportButton.disabled = !ready;
      if (ready) provenance.scrollIntoView({ block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      else exportDialog.invalidate();
    } });
  const exportDialog = ClaspMapperExportUI.mount(view,exportButton,{ getContext() {
    const context = workspace.getExportContext();
    return context && { ...context,displayTitle:displayName(snapshot) };
  },async save(output) {
    const result = await api.mapperExport({ name:output.name,bytes:output.bytes });
    if (!result.success) throw new Error(result.error);
    return !result.canceled;
  },async open(inFolder) {
    const result = await api.mapperOpenExport(inFolder);
    if (!result.success) throw new Error(result.error);
  },onBackground(name,error) {
    if (error) { showToast({ title:'The export could not be created',message:error.message,type:'error' });return; }
    const open = inFolder => () => void request(api.mapperOpenExport(inFolder)).catch(problem => showToast({ title:'The file could not be opened',message:problem.message,type:'error' }));
    showToast({ title:'Your export is ready',message:name,type:'success',actions:[{ label:name.endsWith('.zip') ? 'Open ZIP file' : 'Open file',icon:'external',run:open(false) },
      { label:'Show in folder',icon:'folder',run:open(true) }] });
  } });
  byId('manageAiProviders').addEventListener('click',event => ai.open(null,null,event.currentTarget));

  const problems = {
    GITHUB_AUTH:{ title:'GitHub needs you to sign in again',signIn:'github' },
    GITHUB_DISCONNECTED:{ title:'GitHub is not connected',signIn:'github' },
    GITHUB_ACCESS:{ title:'GitHub could not open this source' },
    GITHUB_RATE_LIMIT:{ title:'GitHub asked us to slow down' },
    GITHUB_REF_MOVED:{ title:'This branch or tag changed',message:'The folder list is up to date again. Check your folder, then capture.' }
  };

  function showProblem(error) {
    const problem = problems[error.code] || { title:'That did not work' };
    const offline = !navigator.onLine;
    notice(status,offline ? 'Check your internet connection, then try again.' : problem.message || error.message || 'Try again.',{ tone:'error',
      title:offline ? 'You are offline' : problem.title,code:error.code,
      action:problem.signIn ? { label:'Manage connection',run:() => connections[problem.signIn].open() } : null });
  }

  async function request(work) {
    const result = await work;
    if (!result?.success && !result?.canceled) throw Object.assign(new Error(result?.error || 'ClaspUI did not get an answer.'),{ code:result?.code });
    return result;
  }

  // Each picker ignores answers that arrive after a newer request or a changed parent.
  function loader(picker, ask) {
    let version = 0;
    return { cancel() { version++;picker.setBusy(false); },
      async load(...input) {
        const active = ++version;
        picker.setError('');
        picker.setBusy(true);
        update();
        try {
          const apply = await ask(...input);
          if (active === version) apply();
        } catch (error) {
          if (active === version) {
            picker.setError(navigator.onLine ? error.message : 'You are offline. Reconnect, then refresh.');
            if (['GITHUB_AUTH','GITHUB_DISCONNECTED'].includes(error.code)) void connections.github.refresh();
          }
        } finally {
          if (active === version) { picker.setBusy(false);update(); }
        }
      } };
  }
  const pick = input => request(api.mapperPicker({ method:connections.github.method,...input }));

  const repoPicker = combobox({ label:'Repository',placeholder:'Search or type owner/repository',empty:'No repositories found for this account.',
    onSelect:selectRepo,onRefresh:() => loadRepos(),onMore:() => loadRepos(true),
    onManual(text) {
      const name = text.replace(/^https?:\/\/github\.com\//i,'').split('/').slice(0,2).join('/').replace(/\.git$/,'');
      if (/^[\w-]+\/[\w.-]+$/.test(name)) return { value:name };
      repoPicker.setMessage('Type it as owner/repository.');
      return null;
    } });
  const refPicker = combobox({ label:'Branch, tag or pull request',placeholder:'Search, or type a commit SHA',empty:'No branches found.',
    onSelect:() => selectRef(),onRefresh:() => refLoader.load(false,true),onMore:() => refLoader.load(true),onManual:text => ({ value:text }) });
  const folderPicker = combobox({ label:'Folder',placeholder:'Entire repository',empty:'No folders here.',
    onSelect:item => folderLoader.load(item.value),onRefresh:() => folderLoader.load(folderPicker.value),
    onManual:text => ({ value:text.replace(/^\/+|\/+$/g,'') }) });
  const projectPicker = combobox({ label:'Apps Script project',placeholder:'Search projects, or paste a Script ID or editor URL',empty:'No Apps Script projects found.',
    onSelect:() => { projectPicker.setMessage('ClaspUI maps the last saved version. Save your changes in Apps Script first.');update(); },
    onRefresh:() => loadProjectChoices(true),
    onManual(text) {
      const id = text.match(/(?:\/d\/|\/projects\/)([\w-]{20,})/)?.[1] || text.match(/^[\w-]{20,}$/)?.[0];
      if (!id) { projectPicker.setMessage('Paste a full Script ID or an Apps Script editor URL.');return null; }
      return { value:id,label:state.projects.find(project => project.id === id)?.name || 'Project ' + shortId(id) };
    } });
  byId('mapperGithubFields').append(repoPicker.root,refPicker.root,folderPicker.root);
  byId('mapperAppsFields').append(projectPicker.root);
  const shortId = id => id.slice(0,6) + '…' + id.slice(-6);
  const wholeRepository = { value:'',label:'Entire repository' };

  let repoPage = null;
  const repoLoader = loader(repoPicker,async more => {
    const result = await pick({ kind:'repos',page:more ? repoPage : 1 });
    return () => {
      repoPage = result.nextPage;
      const rows = result.repos.map(repo => ({ value:repo.fullName,hint:repo.private ? 'Private' : 'Public',defaultBranch:repo.defaultBranch }));
      repoPicker.setItems(uniqueItems([...(more ? repoPicker.items : []),...rows]),{ hasMore:Boolean(repoPage) });
    };
  });
  const loadRepos = more => repoLoader.load(more);
  const uniqueItems = items => [...new Map(items.map(item => [item.value,item])).values()];

  let refPages = {};
  const refLoader = loader(refPicker,async (more, keep) => {
    const repo = repoPicker.value;
    const categories = more ? Object.keys(refPages).filter(category => refPages[category]) : ['branches','tags','pulls'];
    const names = { branches:'Branch',tags:'Tag',pulls:'Pull request' };
    const results = await Promise.all(categories.map(category => pick({ kind:'refs',repo,category,page:more ? refPages[category] : 1 })));
    return () => {
      const rows = results.flatMap((result,index) => result.refs.map(ref => ({ value:ref.value,label:ref.label,
        hint:names[categories[index]] + (ref.value === 'refs/heads/' + result.defaultBranch ? ' · default' : '') })));
      refPages = { ...(more ? refPages : {}),...Object.fromEntries(categories.map((category,index) => [category,results[index].nextPage])) };
      refPicker.setItems(uniqueItems([...(more ? refPicker.items : []),...rows]),{ hasMore:Object.values(refPages).some(Boolean) });
      if (more || (keep && refPicker.selected)) return;
      const branch = results[0].defaultBranch;
      refPicker.setValue({ value:'refs/heads/' + branch,label:branch,hint:'Branch · default' });
      selectRef();
    };
  });

  let folderSha;
  const folderLoader = loader(folderPicker,async scope => {
    folderSha = undefined;
    const result = await pick({ kind:'folders',repo:repoPicker.value,ref:refPicker.value,scope });
    return () => {
      folderSha = result.sha;
      const parents = scope ? scope.split('/').map((_part,index,parts) => parts.slice(0,index + 1).join('/')) : [];
      folderPicker.setItems([wholeRepository,...parents.map(value => ({ value,hint:value === scope ? '' : 'Folder above' })),
        ...result.folders.map(folder => ({ value:folder.path,hint:scope ? 'Inside ' + scope : '' }))]);
      folderPicker.setMessage(scope && result.folders.length ? 'Open the list again to pick a folder inside ' + scope + '.' : '');
    };
  });

  function selectRepo() {
    refLoader.cancel();
    folderLoader.cancel();
    refPages = {};
    folderSha = undefined;
    refPicker.setValue(null);
    refPicker.setItems([]);
    folderPicker.setValue(null);
    folderPicker.setItems([]);
    folderPicker.setMessage('');
    folderPicker.setError('');
    void refLoader.load(false);
  }
  function selectRef() {
    folderLoader.cancel();
    folderPicker.setItems([]);
    folderPicker.setValue(wholeRepository);
    void folderLoader.load('');
  }

  const projectLoader = loader(projectPicker,async refresh => {
    if (refresh || !state.projects.length) {
      const result = await request(api.listProjects());
      state.projects = result.projects;
      renderProjects();
    }
    return () => projectPicker.setItems(state.projects.map(project => ({ value:project.id,label:project.name || 'Untitled project',hint:'ID ' + shortId(project.id) })));
  });
  const loadProjectChoices = refresh => projectLoader.load(refresh);

  function loadChoices() {
    if (!view.classList.contains('active')) return;
    if (source() === 'github' && connections.github.state === 'connected' && !repoPicker.items.length) void loadRepos();
    if (source() === 'apps' && connections.google.state === 'connected' && !projectPicker.items.length) void loadProjectChoices();
  }

  function update() {
    const kind = source();
    const item = kind === 'local' ? null : connections[kind === 'apps' ? 'google' : 'github'];
    const connected = !item || item.state === 'connected';
    for (const fields of view.querySelectorAll('[data-mapper-source]')) fields.hidden = fields.dataset.mapperSource !== kind || !connected;
    gate.hidden = connected;
    if (!connected && gate.dataset.shown !== kind + item.state) {
      gate.dataset.shown = kind + item.state;
      if (item.state === 'checking') {
        gate.replaceChildren(progressText('Checking your ' + item.name + ' connection'),...Array.from({ length:kind === 'github' ? 3 : 1 },() => el('div',null,'kit-skeleton')));
      } else {
        gate.replaceChildren(icon(kind === 'apps' ? 'google' : 'github'),el('p','Connect ' + item.name + ' to choose ' + (kind === 'apps' ? 'a project.' : 'a repository.')),
          button('Connect ' + item.name,() => item.open(),{ className:'kit-button-primary' }));
      }
    }
    if (connected) gate.dataset.shown = '';
    refPicker.setDisabled(!repoPicker.value);
    folderPicker.setDisabled(!refPicker.value);
    ideFolder.closest('label').classList.toggle('mapper-check-off',ideFolder.disabled);
    const useIde = ideFolder.checked && !ideFolder.disabled;
    const missing = !connected ? '' : kind === 'apps' ? !projectPicker.value && 'Choose a project first.' :
      kind === 'github' ? !repoPicker.value ? 'Choose a repository first.' : !refPicker.value ? 'Choose a branch, tag or commit.' : !folderPicker.selected && 'Choose a folder.' :
      '';
    mapperNav.toggleAttribute('data-capturing',capturing);
    const loading = kind === 'github' && connected && Boolean(refPicker.value) && folderPicker.root.querySelector('[aria-busy=true]');
    capture.disabled = busy || (!connected || Boolean(missing) || Boolean(loading));
    ideFolderInfo.hidden = !ideFolder.disabled;
    if (!busy) capture.replaceChildren(icon(kind === 'local' && !useIde ? 'folder' : 'camera'),el('span',kind === 'local' && !useIde ? 'Choose folder to map' : 'Capture snapshot'));
    hint.textContent = capturing ? 'You can use other pages while this runs.' : busy ? '' : missing || (loading ? 'Checking the selected folder.' : 
      useIde && ideUnsavedFiles().length ? 'Unsaved changes in Code Editor are not included. Save them first.' : '');
  }

  function displayName(item) {
    if (item?.kind !== 'apps') return item?.title || '';
    return state.projects.find(project => project.id === item.projectId || item.title === 'Apps Script ' + project.id)?.name || 'Apps Script project';
  }

  function renderProvenance() {
    const text = el('div');
    text.append(el('h3',displayName(snapshot)),el('p',[snapshot.scope || (snapshot.kind === 'github' ? 'Entire repository' : ''),
      snapshot.capturedAt && 'Captured ' + new Date(snapshot.capturedAt).toLocaleString([],{ dateStyle:'medium',timeStyle:'short' })].filter(Boolean).join(' · ')));
    const save = iconButton('save','Save snapshot');
    const menu = el('div',null,'mapper-save-menu');
    attachPopup(save,menu);
    menu.append(el('p','The saved file contains your source code.'),button('Save snapshot with source',() => {
      menu.hidePopover();
      void action(() => api.mapperSaved('save',ClaspMapperExport.filename({ ...snapshot,title:displayName(snapshot) }) + '_snapshot.json'),{ message:'Saving snapshot',control:save,iconOnly:true });
    },{ icon:'save' }));
    const holder = el('div');
    holder.append(save,menu);
    provenance.replaceChildren(text,holder);
    provenance.hidden = false;
  }

  async function render(next) {
    const full = await request(api.mapperAnalysisSnapshot());
    snapshot = next;
    ai.dismiss();
    renderProvenance();
    workspace.setSnapshot(full.snapshot,{ snapshotKey:full.snapshotId,title:displayName(snapshot) });
  }

  // Selecting the sidebar item also asks about unsaved changes in Code Editor.
  function captureToast(toast, label) {
    if (!view.classList.contains('active')) showToast({ ...toast,actions:[{ label,icon:'map',run:() => mapperNav.click() }] });
  }

  async function action(work, { message,control,iconOnly } = {}) {
    if (busy) return;
    busy = true;
    sourceFields.disabled = true;
    update();
    if (control && !iconOnly) setBusy(control,message,'camera');
    notice(status,control && !iconOnly ? '' : message,{ tone:'busy' });
    try {
      const response = await request(work());
      if (response.canceled) { notice(status,'');return; }
      if (response.snapshot) await render(response.snapshot);
      notice(status,response.message || '',{ tone:'success' });
      if (capturing) captureToast({ title:'Your code map is ready',message:displayName(snapshot),type:'success' },'Open map');
    } catch (error) {
      if (error.code === 'GITHUB_REF_MOVED') void folderLoader.load(folderPicker.value);
      showProblem(error);
      if (capturing) captureToast({ title:'The capture did not finish',message:navigator.onLine ? error.message : 'You are offline.',type:'error' },'See why');
    } finally {
      if (control) setBusy(control);
      sourceFields.disabled = false;
      busy = capturing = false;
      update();
    }
  }

  capture.addEventListener('click',() => void action(() => { capturing = true;update();return api.mapperCapture({ kind:source(),method:connections.github.method,
    folder:ideFolder.checked && !ideFolder.disabled ? byId('ideProjectName').textContent : undefined,
    repo:repoPicker.value,ref:refPicker.value,scope:folderPicker.value,expectedSha:source() === 'github' ? folderSha : undefined,
    projectId:projectPicker.value }); },{ message:'Capturing snapshot',control:capture }));

  let helpDialog;
  byId('mapperHeaderActions').append(
    button('Open saved',() => void action(() => api.mapperSaved('open'),{ message:'Opening saved snapshot' }),{ icon:'folder' }),
    button('AI settings',event => ai.open(null,null,event.currentTarget),{ icon:'sparkle' }),
    button('Help',event => {
      if (!helpDialog) {
        helpDialog = infoDialog('How to use Code Mapper',[
          el('h4','1. Connect'),el('p','The Google and GitHub icons at the top right show what is connected on every page. Select one to sign in, check it again or manage it. Local folders need no connection.'),
          el('h4','2. Choose a source and capture'),el('p','Pick a folder, an Apps Script project or a GitHub repository. Capturing takes a read-only copy, and ClaspUI analyzes it on this computer.'),
          el('h4','3. Explore'),...ClaspMapperUI.mapHelp(),
          el('h4','Ask AI'),el('p','AI is optional and uses your own key. Press "View" to read the exact text that will be sent. Nothing is sent until you press Send.'),
          el('h4','Export'),el('p','Export saves the map as Markdown, SVG, PDF, PNG or an offline page. Save snapshot keeps a copy you can open again, and that file includes source code.')]);
        document.body.append(helpDialog);
      }
      openDialog(helpDialog,event.currentTarget);
    },{ icon:'help' }));

  sourceFields.addEventListener('change',() => {
    notice(status,'');
    update();
    loadChoices();
  });
  // A different GitHub account has different repositories, so the old choices are cleared.
  let githubAccount;
  document.addEventListener('connectionchange',({ detail }) => {
    const { method,user } = connections.github;
    const account = user && method + ':' + user.login;
    if (detail === 'github' && account && account !== githubAccount) {
      githubAccount = account;
      for (const pickerLoader of [repoLoader,refLoader,folderLoader]) pickerLoader.cancel();
      for (const picker of [repoPicker,refPicker,folderPicker]) { picker.setValue(null);picker.setItems([]); }
    }
    update();
    loadChoices();
  });
  ideFolder.addEventListener('change',update);
  new MutationObserver(update).observe(ideFolder,{ attributes:true,attributeFilter:['disabled'] });
  let wasActive = false;
  new MutationObserver(() => {
    const active = view.classList.contains('active');
    if (active && !wasActive) {
      update();
      loadChoices();
      for (const item of Object.values(connections)) void item.refresh();
    }
    wasActive = active;
  }).observe(view,{ attributes:true,attributeFilter:['class'] });
  update();
})();
