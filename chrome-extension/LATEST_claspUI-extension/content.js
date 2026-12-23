/**
 * ClaspUI toolbar and tools for the Apps Script editor.
 * Watch client-side navigation and detach page and message handlers when leaving an editor.
 */

(() => {
  'use strict';

  const extension = globalThis.browser ?? chrome;
  const { el,icon,button,iconButton,infoIcon,setBusy,notice,combobox,attachPopup } = ClaspUIKit;
  const { ask,savedDownload,showToast,downloadToast,showError,trusted,toolIcon,googleConnection,githubConnection,projectName,hostDialog } = ClaspExtensionUI;

  let activeScriptId = null;
  let disposeEditor;

  function checkLocation() {
    const scriptId = ClaspMapperSources.appsScriptId(location.href) ?? null;
    if (scriptId === activeScriptId) return;
    disposeEditor?.();
    activeScriptId = scriptId;
    disposeEditor = scriptId ? init(scriptId) : undefined;
  }

  const poll = setInterval(() => {
    if (!extension.runtime?.id) {
      clearInterval(poll);
      disposeEditor?.();
      return;
    }
    checkLocation();
  }, 500);
  checkLocation();

  function init(scriptId) {
    const listeners = new AbortController();
    let openTool;

    // Uses Google's own toolbar classes so the buttons look like part of the editor.
    function toolbarButton(id, iconName, label, hint, onClick) {
      const wrapper = el('div',null,'RO63ad claspui-gas-wrapper');
      const control = el('button',null,'claspui-gas-btn');
      control.id = id;
      control.type = 'button';
      control.dataset.hint = hint;
      control.setAttribute('aria-haspopup','dialog');
      control.append(toolIcon(iconName),el('span',label));
      control.addEventListener('click',event => { event.preventDefault();event.stopPropagation();onClick(event); });
      wrapper.append(control);
      return wrapper;
    }

    function injectButtons() {
      if (document.getElementById('claspui-ext-root')) return;
      const editorTools = document.querySelector('.INSTk');
      if (!editorTools?.parentElement) return;
      const separator = () => el('div',null,'claspui-gas-separator');
      const toolbar = el('div',null,'yggLIc claspui-toolbar-section');
      toolbar.id = 'claspui-ext-root';
      toolbar.append(
        toolbarButton('claspui-btn-download','download','Download','Download this project',openDownload),
        toolbarButton('claspui-btn-upload','upload','Upload','Replace this project with files from your computer',openUpload),
        separator(),
        toolbarButton('claspui-btn-format','format','Format','Format the files in this project',openFormat),
        separator(),
        toolbarButton('claspui-btn-push','push','Push','Push this project to GitHub',event => openGithub('push',event)),
        toolbarButton('claspui-btn-pull','pull','Pull','Pull files from GitHub into this project',event => openGithub('pull',event)),
        separator(),
        toolbarButton('claspui-mapper-trigger','map','Map','Map the code in this project',event => ClaspMapperLauncher.open(event)));
      editorTools.before(toolbar);
    }

    const observer = new MutationObserver(injectButtons);
    observer.observe(document.body,{ childList:true,subtree:true });

    // Every tool shares one dialog: options on top, then the result and one action button.
    function tool({ title, iconName, action, busyClose = false, github = false, opener }) {
      openTool?.dialog.close();
      const google = googleConnection({ reconnect:true });
      const account = github ? githubConnection() : null;
      const { dialog,label,close } = hostDialog({ title,iconName,name:projectName(),copy:{ label:'Copy Script ID',value:() => scriptId },
        tools:[google.root,...(account ? [account.root] : [])],opener });
      const options = el('fieldset',null,'claspui-tool-options');
      const status = el('div');
      const run = button('',trusted(() => handler()),{ className:'kit-button-primary' });
      const footer = el('div',null,'claspui-tool-actions');
      footer.append(run);
      dialog.append(options,status,footer);
      let handler;
      let busy = false;

      const view = { dialog,options,status,footer,run,google,account,ready:() => true,
        show(text, name, next) {
          run.replaceChildren(toolIcon(name),el('span',text));
          handler = next;
          run.disabled = !next;
        },
        // Back to the first state whenever an option changes.
        reset() {
          if (busy) return;
          notice(status,'');
          view.show(action.label,action.icon || iconName,view.start);
          run.disabled = !view.ready();
        },
        async perform(work) {
          if (busy) return;
          busy = options.disabled = true;
          close.disabled = busyClose;
          notice(status,'');
          let finished;
          try {
            await connectGoogle();
            finished = await work(message => setBusy(run,message));
          } catch (error) {
            if (error.code === 'AUTH_REQUIRED') void google.refresh();
            if (view.background && !dialog.open) showToast(error.message,'error','The download did not finish');
            const github = /^GITHUB_(AUTH|SSO|DISCONNECTED|APP_NOT_INSTALLED)$/.test(error.code);
            showError(status,error,github ? { label:'Manage GitHub',icon:'settings',run:trusted(() => void account.manage()) } : undefined);
          }
          setBusy(run);
          busy = options.disabled = close.disabled = false;
          run.disabled = !view.ready();
          finished?.();
        },
        done(message, tone = 'success') { notice(status,message,{ tone }); },
        refreshEditor() {
          options.hidden = true;
          view.show('Refresh editor','refresh',() => location.reload());
          run.focus();
        } };

      async function connectGoogle() {
        setBusy(run,'Checking Google');
        await google.refresh();
        if (google.state === 'connected') return;
        setBusy(run,'Finish signing in to Google in your browser');
        await google.connect();
        if (!dialog.open) throw new Error('This dialog was closed.');
      }

      dialog.addEventListener('close',() => { if (openTool === view) openTool = undefined; });
      openTool = view;
      void google.refresh();
      return Object.assign(view,{ setName(name) { if (name) label.textContent = name; } });
    }

    function check(text, checked, info) {
      const input = el('input');
      input.type = 'checkbox';
      input.checked = checked;
      const label = el('label',null,'kit-check');
      label.append(input,el('span',text));
      const row = el('div',null,'claspui-check-row');
      row.append(label,...(info ? [infoIcon(info)] : []));
      return { input,row };
    }

    const count = (number, name) => number + ' ' + name + (number === 1 ? '' : 's');

    function warning(text) {
      const box = el('div',null,'claspui-warning');
      const message = el('span',text);
      box.append(icon('warning'),message);
      return { box,message };
    }

    function openDownload(event) {
      const view = tool({ title:'Download project',iconName:'download',action:{ label:'Download' },opener:event.currentTarget });
      const merged = check('One Markdown file with all the code',true);
      const separate = check('Separate code files',false);
      let openDownloaded;
      async function openFile(inFolder) {
        try { await openDownloaded(inFolder); }
        catch (error) {
          if (error.code !== 'DOWNLOAD_PENDING') reset();
          showError(view.status,error);
        }
      }
      const folder = button('Show in folder',trusted(() => void openFile(true)),{ icon:'folder' });
      view.footer.prepend(folder);
      function reset() {
        folder.hidden = true;
        view.reset();
      }
      view.options.append(merged.row,separate.row);
      view.options.addEventListener('change',reset);
      view.ready = () => merged.input.checked || separate.input.checked;
      view.start = () => view.perform(async step => {
        view.background = true;
        step('Reading project files');
        notice(view.status,'You can close this. A message shows when the file is ready.');
        const project = await ask('gas:download');
        view.setName(project.projectName);
        const files = [];
        if (merged.input.checked) files.push({ name:project.mergedFileName,content:project.mergedMarkdown });
        if (separate.input.checked) files.push(...project.files.map(file => ({ name:file.fullName,content:file.source })));
        const single = files.length === 1;
        const name = single ? files[0].name : sanitizeFolderName(project.projectName) + '.zip';
        openDownloaded = savedDownload(downloadBlob(single ? new Blob([files[0].content],{ type:'application/octet-stream' }) : createZipBlob(files),name));
        return () => {
          if (!view.dialog.open) { downloadToast(name,openDownloaded);return; }
          view.done('Download started: ' + name + (single ? '' : ' with ' + count(files.length,'file')));
          view.show(single ? 'Open file' : 'Open ZIP file','external',() => void openFile(false));
          folder.hidden = false;
        };
      });
      reset();
      view.run.focus();
    }

    const uploadTypes = { gs:'SERVER_JS',js:'SERVER_JS',html:'HTML',json:'JSON' };

    function openUpload(event) {
      const view = tool({ title:'Upload to project',iconName:'upload',action:{ label:'Replace project files' },busyClose:true,opener:event.currentTarget });
      const picker = el('input');
      picker.type = 'file';
      picker.multiple = true;
      picker.accept = '.gs,.js,.html,.json';
      picker.hidden = true;
      const zone = el('button',null,'claspui-upload-zone');
      zone.type = 'button';
      zone.append(toolIcon('upload'),el('strong','Choose files or drop them here'),el('span','.gs, .js, .html and .json'));
      const list = el('ul',null,'claspui-upload-files');
      const manifest = check('Keep the current appsscript.json',true,'It holds the project settings and permissions. Clear this only if you are uploading your own appsscript.json.');
      const replace = warning('This replaces every file in the project.');
      view.options.append(zone,picker,list,manifest.row,replace.box);
      let files = [];

      function draw() {
        list.replaceChildren(...files.map(file => {
          const row = el('li');
          const remove = iconButton('close','Remove ' + file.fileName,() => { files = files.filter(item => item !== file);draw();zone.focus(); });
          row.append(icon('file'),el('span',file.fileName),el('small',formatBytes(file.size)),remove);
          return row;
        }));
        replace.box.hidden = !files.length;
        view.reset();
      }
      async function add(selected) {
        const skipped = [];
        for (const file of selected) {
          const type = uploadTypes[file.name.split('.').pop().toLowerCase()];
          const name = file.name.replace(/\.[^.]+$/,'');
          if (!type) { skipped.push(file.name + ' is not a supported type');continue; }
          try {
            const source = await file.text();
            if (files.some(item => item.name === name)) skipped.push(file.name + ' has the same name as another file');
            else files.push({ fileName:file.name,name,type,source,size:file.size });
          } catch { skipped.push(file.name + ' could not be read'); }
        }
        if (!view.dialog.open) return;
        draw();
        if (skipped.length) notice(view.status,skipped.join('. ') + '.',{ tone:'error',title:'Some files were not added' });
      }
      zone.addEventListener('click',() => picker.click());
      picker.addEventListener('change',() => { void add([...picker.files]);picker.value = ''; });
      for (const type of ['dragenter','dragover']) zone.addEventListener(type,event => { event.preventDefault();zone.classList.add('claspui-upload-over'); });
      for (const type of ['dragleave','drop']) zone.addEventListener(type,() => zone.classList.remove('claspui-upload-over'));
      zone.addEventListener('drop',event => { event.preventDefault();if (!view.options.disabled) void add([...event.dataTransfer.files]); });
      manifest.input.addEventListener('change',view.reset);
      view.ready = () => files.length > 0;
      view.start = () => view.perform(async step => {
        step('Uploading ' + count(files.length,'file'));
        const result = await ask('gas:upload',{ files:files.map(({ name,type,source }) => ({ name,type,source })),preserveManifest:manifest.input.checked });
        return () => {
          view.done('Uploaded ' + count(result.filesUploaded,'file') + '. Refresh the editor to see them.');
          view.refreshEditor();
        };
      });
      draw();
      zone.focus();
    }

    function setting(text, choices) {
      const select = el('select',null,'kit-select');
      for (const [value,name] of choices) select.add(new Option(name,value));
      const label = el('label',null,'claspui-setting');
      label.append(el('span',text),select);
      return { select,label };
    }

    function openFormat(event) {
      const view = tool({ title:'Format code',iconName:'format',action:{ label:'Format and save to project' },busyClose:true,opener:event.currentTarget });
      const types = { code:check('Script files (.gs)',true),html:check('HTML files, with their CSS and JavaScript',true),json:check('Project settings (appsscript.json)',true) };
      const tabWidth = setting('Indent',[['2','2 spaces'],['4','4 spaces']]);
      const printWidth = setting('Line length',[['80','80 characters'],['100','100 characters'],['120','120 characters']]);
      const semi = setting('Semicolons',[['true','Add'],['false','Leave out']]);
      const singleQuote = setting('Quotes',[['false','Double'],['true','Single']]);
      const styles = iconButton('settings','Formatting style');
      const menu = el('div',null,'claspui-format-menu');
      attachPopup(styles,menu);
      menu.append(tabWidth.label,printWidth.label,semi.label,singleQuote.label);
      const heading = el('div',null,'claspui-tool-heading');
      const holder = el('div');
      holder.append(styles,menu);
      heading.append(el('span','Files to format'),holder);
      view.options.append(heading,...Object.values(types).map(type => type.row),el('p','Save your edits in Apps Script first. Unsaved edits are not included.','claspui-tool-limit'));
      view.options.addEventListener('change',view.reset);
      view.ready = () => Object.values(types).some(type => type.input.checked);
      view.start = () => view.perform(async step => {
        const style = { tabWidth:Number(tabWidth.select.value),printWidth:Number(printWidth.select.value),
          semi:semi.select.value === 'true',singleQuote:singleQuote.select.value === 'true' };
        step('Reading project files');
        const project = await ask('gas:download');
        view.setName(project.projectName);
        const failed = [];
        const formatted = [];
        let changed = 0;
        for (const file of project.files) {
          const type = file.ext === '.html' ? types.html : file.ext === '.json' ? types.json : types.code;
          let source = file.source;
          if (type.input.checked) {
            step('Formatting ' + file.fullName);
            try { source = await formatWithPrettier(file.source,file.ext,style); }
            catch { failed.push(file.fullName); }
          }
          if (source !== file.source) changed++;
          formatted.push({ name:file.name,type:file.type,source });
        }
        const skipped = failed.length ? ' These files have syntax errors and were left as they were: ' + failed.join(', ') + '.' : '';
        if (!changed) return () => view.done(skipped ? skipped.trim() : 'Everything is already formatted.',skipped ? 'error' : 'success');
        step('Saving to the project');
        await ask('gas:upload',{ files:formatted,preserveManifest:false });
        return () => {
          view.done('Formatted ' + count(changed,'file') + '. Refresh the editor to see the changes.' + skipped);
          view.refreshEditor();
        };
      });
      view.reset();
      view.run.focus();
    }

    function openGithub(mode, event) {
      const push = mode === 'push';
      const view = tool({ title:push ? 'Push to GitHub' : 'Pull from GitHub',iconName:mode,action:{ label:push ? 'Push' : 'Pull' },busyClose:true,github:true,opener:event.currentTarget });
      const { account,options,footer } = view;
      const gate = el('div',null,'claspui-gate');
      const gateText = el('p');
      gate.append(icon('github'),gateText,button('Connect GitHub',trusted(() => void account.manage()),{ className:'kit-button-primary' }));
      const repoPicker = combobox({ label:'Repository',placeholder:'Search or type owner/repository',empty:'No repositories found for this account.',
        onSelect:selectRepo,onRefresh:loadRepos,onManual(text) {
          const match = text.replace(/^https?:\/\/github\.com\//i,'').match(/^([\w-]+)\/([\w.-]+?)(?:\.git)?(?:\/.*)?$/);
          if (!match) { repoPicker.setMessage('Type it as owner/repository.');return null; }
          return { value:match[1] + '/' + match[2],owner:match[1],name:match[2] };
        } });
      const branchPicker = combobox({ label:'Branch',placeholder:'Choose a branch',empty:'No branches found.',onSelect:() => view.reset(),onRefresh:loadBranches });
      const commit = el('input',null,'kit-input');
      commit.type = 'text';
      commit.placeholder = 'ClaspUI sync';
      const commitField = el('label',null,'claspui-field');
      commitField.append(el('span','Commit message','kit-label'),commit);
      const fields = el('div',null,'claspui-tool-fields');
      fields.append(repoPicker.root,branchPicker.root,...(push ? [commitField] : []));
      const confirm = warning('');
      const back = button('Back',() => { view.reset();repoPicker.input.focus(); },{ icon:'back' });
      footer.prepend(back);
      options.append(gate,fields);
      options.after(confirm.box);
      const requests = new Map();

      // Answers that arrive after a newer request for the same list are ignored.
      async function load(picker, work) {
        const active = (requests.get(picker) || 0) + 1;
        requests.set(picker,active);
        picker.setError('');
        picker.setBusy(true);
        try {
          const apply = await work();
          if (active !== requests.get(picker)) return;
          apply();
        } catch (error) {
          if (active !== requests.get(picker)) return;
          picker.setError(navigator.onLine ? error.message : 'You are offline. Reconnect, then refresh.');
          if (['GITHUB_AUTH','GITHUB_DISCONNECTED'].includes(error.code)) void account.refresh();
        }
        picker.setBusy(false);
        view.reset();
      }
      function loadRepos() {
        void load(repoPicker,async () => {
          const { repos } = await ask('github:listRepos');
          return () => repoPicker.setItems(repos.map(repo => ({ ...repo,value:repo.fullName,hint:repo.private ? 'Private' : 'Public' })));
        });
      }
      function loadBranches() {
        const repo = repoPicker.selected;
        if (!repo) return;
        void load(branchPicker,async () => {
          const { branches } = await ask('github:listBranches',{ owner:repo.owner,repo:repo.name });
          return () => {
            branchPicker.setItems(branches.map(({ name }) => ({ value:name,hint:name === repo.defaultBranch ? 'Default' : '' })));
            if (!branchPicker.selected) branchPicker.setValue(branchPicker.items.find(item => item.value === repo.defaultBranch) || null);
          };
        });
      }
      function selectRepo() {
        repoPicker.setMessage('');
        branchPicker.setValue(null);
        branchPicker.setItems([]);
        loadBranches();
        view.reset();
      }

      const showOptions = view.reset;
      view.reset = () => {
        if (options.disabled) return;
        showOptions();
        branchPicker.setDisabled(!repoPicker.selected);
        options.hidden = false;
        confirm.box.hidden = back.hidden = true;
      };
      view.ready = () => Boolean(account.state === 'connected' && repoPicker.selected && branchPicker.selected);
      view.start = () => {
        const target = repoPicker.value + ' (' + branchPicker.value + ')';
        confirm.message.textContent = push ? 'This sends the saved project code to ' + target + '. ' + (repoPicker.selected.private === false ? 'The repository is public, so anyone can read it.' : 'Everyone with access to the repository can read it.') :
          'This replaces the saved files in this Apps Script project with the files from ' + target + '.';
        options.hidden = true;
        confirm.box.hidden = back.hidden = false;
        view.show(push ? 'Push to ' + repoPicker.value : 'Replace project files',mode,send);
      };
      const send = () => {
        back.hidden = true;
        return view.perform(async step => {
          const target = { owner:repoPicker.selected.owner,repo:repoPicker.selected.name,branch:branchPicker.value };
          step(push ? 'Pushing to GitHub' : 'Pulling into Apps Script');
          const result = await ask('github:' + mode,push ? { ...target,commitMessage:commit.value.trim() || undefined } : target);
          return () => {
            confirm.box.hidden = true;
            view.done(push ? 'Pushed ' + count(result.filesPushed || 0,'file') + ' to ' + repoPicker.value + '.' :
              'Pulled ' + count(result.filesUpdated || 0,'file') + '. Refresh the editor to see them.');
            if (push) { options.hidden = false;view.show('Pushed','check'); }
            else view.refreshEditor();
          };
        }).then(() => { if (view.status.dataset.tone === 'error') { options.hidden = false;confirm.box.hidden = true;view.show('Try again','refresh',view.start); } });
      };
      commit.addEventListener('input',view.reset);

      let wasConnected = false;
      account.onChange = () => {
        const connected = account.state === 'connected';
        fields.hidden = !connected;
        gate.hidden = connected;
        gateText.textContent = account.state === 'checking' ? 'Checking your GitHub connection.' : 'Connect GitHub to choose a repository.';
        gate.querySelector('button').hidden = account.state === 'checking';
        if (connected && !wasConnected) loadRepos();
        wasConnected = connected;
        view.reset();
      };
      // GitHub is connected in another window, so check again when the person comes back.
      const recheck = () => { if (account.state !== 'connected' && !options.disabled) void account.refresh(); };
      addEventListener('focus',recheck);
      view.dialog.addEventListener('close',() => removeEventListener('focus',recheck));
      void account.refresh();
    }

    async function formatCurrentFile() {
      if (openTool) return;
      const label = document.querySelector('.cC1eCc.BxKj0b')?.textContent?.trim() || '';
      const type = label.endsWith('.html') ? '.html' : label.endsWith('.json') || label === 'appsscript' ? '.json' : '.gs';
      showToast('Formatting this file','busy');
      try {
        const editor = await extension.runtime.sendMessage({ action:'monaco:read' });
        if (editor?.error) throw new Error('Open a file in the editor, then try again.');
        if (!editor?.source?.trim()) { showToast('This file is empty.');return; }
        const formatted = await formatWithPrettier(editor.source,type,{ tabWidth:2,printWidth:80 });
        if (formatted === editor.source) { showToast('This file is already formatted.','success');return; }
        const result = await extension.runtime.sendMessage({ action:'monaco:write',text:formatted,uri:editor.uri,version:editor.version });
        if (result?.error) throw new Error(result.error);
        showToast('File formatted. Save it in Apps Script to keep the changes.','success');
      } catch (error) {
        showToast(error.message,'error','This file could not be formatted');
      }
    }

    document.addEventListener('keydown',event => {
      if (!event.shiftKey || !event.altKey || event.code !== 'KeyF') return;
      event.preventDefault();
      event.stopPropagation();
      void formatCurrentFile();
    },{ capture:true,signal:listeners.signal });

    function onContextMenu(message) {
      if (message.action === 'contextMenu:formatFile') void formatCurrentFile();
    }
    extension.runtime.onMessage.addListener(onContextMenu);

    injectButtons();

    // Supports scripts and JSON, and HTML with embedded CSS and JavaScript. The plugins come from the manifest.
    async function formatWithPrettier(source, ext, options) {
      let parser;
      if (ext === '.gs' || ext === '.js') parser = 'babel';
      else if (ext === '.html') parser = 'html';
      else if (ext === '.json') parser = 'json';
      else if (ext === '.css') parser = 'css';
      else return source;
      const plugins = [];
      if (typeof prettierPlugins !== 'undefined') {
        if (prettierPlugins.babel) plugins.push(prettierPlugins.babel);
        if (prettierPlugins.html) plugins.push(prettierPlugins.html);
        if (prettierPlugins.postcss) plugins.push(prettierPlugins.postcss);
        if (prettierPlugins.estree) plugins.push(prettierPlugins.estree);
      }

      if (typeof prettier === 'undefined' || !prettier.format) {
        throw new Error('Prettier not loaded. Check extension configuration.');
      }

      const formatted = await prettier.format(source, {
        parser,
        plugins,
        tabWidth: options.tabWidth || 2,
        printWidth: options.printWidth || 80,
        semi: options.semi !== false,
        singleQuote: options.singleQuote || false,
        trailingComma: 'es5',
        bracketSpacing: true,
        htmlWhitespaceSensitivity: 'css',
        embeddedLanguageFormatting: 'auto'
      });

      return formatted;
    }

    function sanitizeFolderName(n) { return n.replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').trim() || 'Unnamed_Project'; }
    function formatBytes(b) { if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; return (b / 1048576).toFixed(1) + ' MB'; }

    function createZipBlob(files) {
      const localFileHeaders = []; const centralDirectory = []; let offset = 0;
      for (const file of files) {
        const utf8Name = new TextEncoder().encode(file.name);
        const utf8Content = new TextEncoder().encode(file.content);
        const crc = crc32(utf8Content);
        const lh = new Uint8Array(30 + utf8Name.length); const lv = new DataView(lh.buffer);
        lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
        lv.setUint16(8, 0, true); lv.setUint16(10, 0, true); lv.setUint16(12, 0, true);
        lv.setUint32(14, crc, true); lv.setUint32(18, utf8Content.length, true);
        lv.setUint32(22, utf8Content.length, true); lv.setUint16(26, utf8Name.length, true); lv.setUint16(28, 0, true);
        lh.set(utf8Name, 30); localFileHeaders.push(lh, utf8Content);
        const ce = new Uint8Array(46 + utf8Name.length); const cv = new DataView(ce.buffer);
        cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, 0, true); cv.setUint16(14, 0, true);
        cv.setUint32(16, crc, true); cv.setUint32(20, utf8Content.length, true);
        cv.setUint32(24, utf8Content.length, true); cv.setUint16(28, utf8Name.length, true);
        cv.setUint16(30, 0, true); cv.setUint16(32, 0, true); cv.setUint16(34, 0, true);
        cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
        ce.set(utf8Name, 46); centralDirectory.push(ce);
        offset += 30 + utf8Name.length + utf8Content.length;
      }
      let cs = 0; centralDirectory.forEach(e => cs += e.length);
      const er = new Uint8Array(22); const ev = new DataView(er.buffer);
      ev.setUint32(0, 0x06054b50, true); ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
      ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
      ev.setUint32(12, cs, true); ev.setUint32(16, offset, true); ev.setUint16(20, 0, true);
      return new Blob([...localFileHeaders, ...centralDirectory, er], { type: 'application/zip' });
    }

    function crc32(data) {
      let crc = 0xFFFFFFFF; const table = [];
      for (let i = 0; i < 256; i++) { let c = i; for (let j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); table[i] = c; }
      for (let i = 0; i < data.length; i++) crc = table[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8);
      return (crc ^ 0xFFFFFFFF) >>> 0;
    }

    function downloadBlob(blob, filename) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = filename;
      document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
      return url;
    }

    return () => {
      observer.disconnect();
      listeners.abort();
      openTool?.dialog.close();
      document.getElementById('claspui-ext-root')?.remove();
      document.getElementById('claspui-toast')?.remove();
      if (extension.runtime?.id) extension.runtime.onMessage.removeListener(onContextMenu);
    };
  }
})();
