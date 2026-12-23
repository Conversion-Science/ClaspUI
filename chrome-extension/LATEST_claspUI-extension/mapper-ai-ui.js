'use strict';

(() => {
  const { providers } = globalThis.ClaspMapperAI;
  const { el,button,iconButton,infoIcon,copyButton,setHint,setBusy,notice,combobox,attachPopup,openDialog,infoDialog,announce,markdown,plainText } = globalThis.ClaspUIKit;
  const primary = 'kit-button-primary';

  function field(text, control) {
    const wrapper = el('label',null,'cm-ai-field');
    wrapper.append(el('span',text),control);
    return wrapper;
  }
  function check(text) {
    const input = el('input');
    input.type = 'checkbox';
    const wrapper = el('label',null,'kit-check');
    wrapper.append(input,el('span',text));
    return { input,wrapper };
  }
  function secret(maxLength) {
    const input = el('input',null,'kit-input');
    input.type = 'password';
    input.autocomplete = 'off';
    input.maxLength = maxLength;
    return input;
  }
  function row(...items) {
    const node = el('div',null,'cm-ai-actions');
    node.append(...items);
    return node;
  }

  function mount(host, options) {
    const dialog = el('dialog',null,'kit-dialog cm-ai');
    dialog.setAttribute('aria-label','Code Mapper AI');
    const title = el('h3');
    const close = iconButton('close','Close',() => dialog.close());
    const header = el('header',null,'kit-dialog-header');
    header.append(title,close);
    const status = el('div');
    status.tabIndex = -1;

    const selector = el('select',null,'kit-select');
    for (const [id,provider] of Object.entries(providers)) selector.add(new Option(provider.name,id));
    const key = secret(500);
    const keyField = field('API key',key);
    const { input:paid,wrapper:paidLabel } = check('My Gemini API key belongs to a project with active Cloud Billing.');
    const { input:remember,wrapper:rememberLabel } = check('Save this key for this provider');
    const modelPicker = combobox({ label:'Model',placeholder:'Search models',empty:'No compatible models for this key.',manualLabel:'Use model ID',
      onSelect:() => update(),onRefresh:() => loadCatalog({ userGesture:true }),onMore:() => loadCatalog({ more:true }),
      onManual:text => ({ value:text }) });
    modelPicker.input.addEventListener('focus',() => { if (!modelPicker.items.length) loadCatalog({ userGesture:true }); });
    const terms = el('a','Provider terms');
    const policy = el('a','Data handling');
    for (const link of [terms,policy]) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      if (options.openUrl) link.addEventListener('click',event => { event.preventDefault();options.openUrl(link.href); });
    }
    const links = row(terms,policy);
    const setup = el('div',null,'cm-ai-setup');
    setup.append(field('Provider',selector),keyField,paidLabel);
    const connected = el('div',null,'cm-ai-connected');
    const connectedName = el('strong');
    const connectedModel = el('span',null,'cm-ai-context');
    connected.append(el('span',null,'cm-ai-dot'),connectedName,connectedModel);
    const config = el('section',null,'cm-ai-provider');
    config.setAttribute('aria-label','Provider connection');
    const optionsButton = iconButton('settings','AI options');
    const optionsMenu = el('div',null,'cm-ai-menu');
    attachPopup(optionsButton,optionsMenu,'start');
    connected.append(optionsButton,optionsMenu);

    const profileSection = el('section',null,'cm-ai-profiles');
    const profileList = el('ul');
    const profileInfo = infoIcon('');
    const profileProblem = el('p',null,'cm-ai-context');
    const passphrase = secret(256);
    const repeatPassphrase = secret(256);
    passphrase.placeholder = 'At least 12 characters';
    const passphraseLabel = field('Passphrase for saved keys',passphrase);
    const repeatLabel = field('Repeat the passphrase',repeatPassphrase);

    const task = el('section',null,'cm-ai-task');
    const chosen = el('p',null,'cm-ai-context');
    const question = el('textarea',null,'kit-input');
    question.rows = 3;
    question.maxLength = 600;
    question.placeholder = 'For example, where does this function get its inputs?';
    const { input:withContext,wrapper:contextLabel } = check('Include related snippets from the captured project');
    const consent = el('section',null,'cm-ai-consent');
    consent.setAttribute('aria-label','Source sharing preview');
    const details = el('p');
    const contextFiles = el('ul');
    const sharing = el('p',null,'cm-ai-context');
    const exact = el('pre');
    exact.tabIndex = 0;
    const sendNotice = el('p');
    const sendText = el('span');
    const viewRequest = el('button','View','cm-ai-view');
    viewRequest.type = 'button';
    viewRequest.setAttribute('aria-label','View what will be sent');
    viewRequest.addEventListener('click',() => openDialog(requestDialog,viewRequest));
    sendNotice.append(sendText,' ',viewRequest);
    const requestDialog = infoDialog('What will be sent',[details,contextFiles,exact,sharing]);
    requestDialog.classList.add('cm-ai','cm-ai-request');

    const answers = el('section',null,'cm-ai-answer');
    answers.setAttribute('aria-label','AI result');
    const answerTitle = el('h4');
    answerTitle.tabIndex = -1;
    const answerLocation = el('p',null,'cm-ai-context');
    const answerText = el('div',null,'cm-ai-answer-text');
    const answerSource = el('ul');
    const usage = el('p',null,'cm-ai-context');
    const sourceDetails = el('details');
    sourceDetails.append(el('summary','Source details'),answerSource,usage);
    const rawToggle = button('Raw Markdown',() => { rawAnswer = !rawAnswer;renderAnswer(); });
    const copyAnswer = copyButton('Copy answer',() => rawAnswer ? answer : plainText(markdown(answer)));
    const answerHeader = el('header',null,'kit-dialog-header');
    answerHeader.append(answerTitle,row(rawToggle,copyAnswer));
    answers.append(answerHeader,answerLocation,answerText,sourceDetails);

    let connection, revision, selection, pendingConsent, requester, activeTask, vault, cursor, keyTimer, previewTimer;
    let previewRequest = 0;
    let editor = '';
    let creatingVault = false;
    let answer = '';
    let rawAnswer = false;
    let operation = 0;
    let catalogRequest = 0;
    let busy = false;

    async function run(control, message, work, apply, onFailure) {
      if (busy) return;
      const active = ++operation;
      busy = true;
      notice(status,control ? '' : message,{ tone:'busy' });
      if (control) setBusy(control,message,control === confirm ? 'dots' : undefined);
      update();
      try {
        const result = await work(() => dialog.open && active === operation);
        if (!dialog.open || active !== operation) {
          if (result?.consent?.id) void sendRequest('cancel',{ id:result.consent.id }).catch(() => {});
          return;
        }
        notice(status,'');
        apply(result);
      } catch (error) {
        if (dialog.open && active === operation) {
          notice(status,error.message || 'Try again.',{ tone:'error',title:'That did not work' });
          onFailure?.();
        }
      } finally {
        if (control) setBusy(control);
        if (active === operation) { busy = false;update(); }
      }
    }

    async function sendRequest(action, data) {
      const result = await options.request(action,data || {});
      if (!result?.success) throw new Error(result?.error || 'Code Mapper AI could not respond.');
      return result;
    }

    function clearConsent() {
      const id = pendingConsent?.id;
      pendingConsent = null;
      previewRequest++;
      clearTimeout(previewTimer);
      details.textContent = 'Preparing the preview…';
      exact.textContent = sharing.textContent = '';
      exact.hidden = true;
      contextFiles.replaceChildren();
      if (id) void sendRequest('cancel',{ id }).catch(() => {});
    }
    function clearAnswer() {
      answers.hidden = true;
      answer = '';
      answerText.replaceChildren();
    }

    function useSession(result) {
      connection = result.connection;
      revision = result.revision || null;
      editor = connection || vault?.entries?.length ? '' : 'new';
      key.value = '';
      remember.checked = false;
      resetCatalog();
      selector.value = connection?.provider || selector.value;
      renderProfiles();
      syncProvider();
      schedulePreview();
    }
    function focusConnection() {
      queueMicrotask(() => (!selection ? addKey : connection ? question : selector).focus());
    }

    function resetCatalog() {
      catalogRequest++;
      clearTimeout(keyTimer);
      cursor = undefined;
      modelPicker.setValue(null);
      modelPicker.setItems([]);
      modelPicker.setBusy(false);
      modelPicker.setError('');
    }

    async function loadCatalog({ more = false,userGesture = false } = {}) {
      const usingStoredKey = editor === 'model';
      const draft = key.value.trim();
      if (busy || !editor || (!usingStoredKey && draft.length < 8)) return;
      clearTimeout(keyTimer);
      const active = ++catalogRequest;
      const input = { provider:selector.value,expectedRevision:revision,...(usingStoredKey ? {} : { key:draft }),...(more ? { cursor } : {}) };
      modelPicker.setError('');
      modelPicker.setBusy(true);
      try {
        if (userGesture && options.authorize) await options.authorize(providers[input.provider].origin);
        if (active !== catalogRequest) return;
        const result = await sendRequest('models',input);
        if (active !== catalogRequest) return;
        cursor = result.nextCursor;
        const rows = result.models.map(item => ({ value:item.id,label:item.label || item.id,hint:item.label && item.label !== item.id ? item.id : '' }));
        const items = [...new Map([...(more ? modelPicker.items : []),...rows].map(item => [item.value,item])).values()];
        modelPicker.setItems(items,{ hasMore:Boolean(cursor) });
        if (usingStoredKey && !modelPicker.value) modelPicker.setValue(items.find(item => item.value === connection.model) || { value:connection.model });
        modelPicker.setMessage(items.length ? items.length + (cursor ? '+' : '') + ' models available.' : 'This key has no compatible models. You can type a model ID.');
      } catch (error) {
        if (active === catalogRequest) modelPicker.setError(error.message || 'The model list could not be loaded.');
      } finally {
        if (active === catalogRequest) { modelPicker.setBusy(false);update(); }
      }
    }

    const connectButton = button('Connect',() => {
      const input = { provider:selector.value,model:modelPicker.value,key:key.value,paid:paid.checked };
      const usingStoredKey = editor === 'model';
      if (busy || !input.model || (!usingStoredKey && !input.key.trim())) return;
      clearConsent();
      void run(connectButton,usingStoredKey ? 'Changing model' : 'Connecting',async isCurrent => {
        if (options.authorize) await options.authorize(providers[input.provider].origin);
        if (!isCurrent()) return undefined;
        return usingStoredKey ? sendRequest('selectModel',{ model:input.model,expectedRevision:revision }) :
          sendRequest('connect',{ ...input,remember:remember.checked,expectedRevision:revision });
      },result => {
        useSession(result);
        notice(status,'Connected. No source code was sent.',{ tone:'success' });
        void refreshProfiles();
        focusConnection();
      });
    },{ className:primary });
    function disconnect() {
      clearConsent();
      key.value = '';
      void run(null,'Disconnecting',() => sendRequest('disconnect',{ expectedRevision:revision }),result => {
        useSession(result);
        clearAnswer();
        notice(status,'Disconnected.');
        focusConnection();
      });
    }
    function changeModel() {
      clearConsent();
      editor = 'model';
      resetCatalog();
      update();
      void loadCatalog({ userGesture:true });
      modelPicker.input.focus();
    }
    function addProvider() {
      clearConsent();
      editor = 'new';
      resetCatalog();
      update();
      selector.focus();
    }
    const addKey = button('API key',addProvider,{ icon:'plus' });
    addKey.setAttribute('aria-label','Add API key');
    const cancelEdit = button('Cancel',() => {
      useSession({ connection,revision });
      focusConnection();
    });
    config.append(connected,setup,modelPicker.root,rememberLabel,row(connectButton,cancelEdit),links);
    optionsMenu.append(button('Change model',changeModel),button('Use another provider or key',addProvider),button('Disconnect',disconnect,{ icon:'unplug' }));
    optionsMenu.addEventListener('click',() => optionsMenu.hidePopover());

    async function refreshProfiles() {
      const active = operation;
      try {
        const result = await sendRequest('profiles');
        if (!dialog.open || operation !== active) return;
        vault = result.profiles;
        if (!connection && vault.entries?.length && !key.value) editor = '';
        renderProfiles();
        update();
      } catch {
        if (!dialog.open || operation !== active) return;
        profileProblem.textContent = 'Saved keys could not be read. You can still connect for this session.';
        profileProblem.hidden = false;
      }
    }
    function updateProfiles(result, message) {
      vault = result.profiles || vault;
      if ((result.revision || null) !== revision || (!connection && !vault.entries?.length)) useSession(result);
      renderProfiles();
      notice(status,message,{ tone:'success' });
    }

    const unlock = button('Unlock',() => {
      if (!vault?.exists && !creatingVault) { creatingVault = true;update();passphrase.focus();return; }
      const value = passphrase.value;
      if (!vault?.exists && value !== repeatPassphrase.value) {
        notice(status,'Type the same passphrase in both boxes.',{ tone:'error',title:'The passphrases do not match' });
        repeatPassphrase.focus();
        return;
      }
      passphrase.value = repeatPassphrase.value = '';
      void run(unlock,'Unlocking',() => sendRequest('unlockProfiles',{ passphrase:value }),result =>
        updateProfiles(result,'Saved keys are unlocked for this browser session.'));
    });
    const lock = button('Lock saved keys',() => {
      clearConsent();
      void run(lock,'Locking',() => sendRequest('lockProfiles',{ expectedRevision:revision }),result => updateProfiles(result,'Saved keys are locked.'));
    });
    function rememberConnection() {
      void run(null,'Saving key',() => sendRequest('rememberProfile',{ expectedRevision:revision }),result => updateProfiles(result,'The key was saved.'));
    }
    const profileHeading = el('div',null,'cm-ai-heading');
    profileHeading.append(el('h4','API keys'),profileInfo);
    profileSection.append(profileHeading,profileProblem,profileList,addKey,passphraseLabel,repeatLabel,row(unlock,lock));

    function renderProfiles() {
      profileList.replaceChildren();
      const saved = vault?.entries || [];
      const isSaved = connection && saved.some(entry => entry.provider === connection.provider);
      const entries = connection && !isSaved ? [connection,...saved] : saved;
      for (const { provider,model } of entries) {
        if (!Object.hasOwn(providers,provider)) continue;
        const { name,origin } = providers[provider];
        const inUse = provider === connection?.provider;
        const use = button('Use',() => {
          clearConsent();
          void run(use,'Connecting',async isCurrent => {
            if (options.authorize) await options.authorize(origin);
            if (!isCurrent()) return undefined;
            return sendRequest('useProfile',{ provider,expectedRevision:revision });
          },result => {
            useSession(result);
            notice(status,name + ' is connected.',{ tone:'success' });
            focusConnection();
          });
        });
        use.setAttribute('aria-label','Use saved ' + name + ' key');
        const remove = iconButton('trash','Remove saved ' + name + ' key',() => {
          clearConsent();
          void run(null,'Removing the saved ' + name + ' key',() => sendRequest('removeProfile',{ provider,expectedRevision:revision }),result =>
            updateProfiles(result,'The saved ' + name + ' key was removed.'));
        });
        const item = el('li');
        const text = el('span');
        text.append(el('strong',name));
        if (inUse) {
          const dot = el('span',null,'cm-ai-dot');
          dot.role = 'img';
          setHint(dot,'In use');
          text.append(dot);
        }
        text.append(el('small',(inUse ? connection.model : model) + (inUse && !isSaved ? ' · this session only' : '')));
        item.append(text);
        if (inUse) {
          item.append(iconButton('unplug','Disconnect',disconnect));
          if (!isSaved && vault?.available && !vault.locked) item.append(iconButton('save','Save ' + name + ' key',rememberConnection));
          item.append(iconButton('settings','Change model',changeModel));
        } else item.append(use);
        if (!inUse || isSaved) item.append(remove);
        profileList.append(item);
      }
      setHint(profileInfo,'ClaspUI forgets a key when it closes, unless you save it. ' + (options.authorize ?
        'Saved keys are encrypted on this device and lock when the browser closes.' : 'Saved keys are protected by this device’s credential store.'));
      profileProblem.textContent = vault && !vault.available ? 'This device cannot store keys safely. You can still connect for this session.' : '';
      profileProblem.hidden = !profileProblem.textContent;
    }

    // Keeps the exact request ready, so what the person can view is what is sent. Nothing leaves the device here.
    function schedulePreview(delay = 0) {
      clearConsent();
      update();
      if (selection && connection && !editor) previewTimer = setTimeout(() => void preparePreview(),delay);
    }
    async function preparePreview() {
      const active = previewRequest;
      const input = { selection,task:activeTask,question:question.value,includeContext:withContext.checked,expectedRevision:revision };
      const isCurrent = () => dialog.open && active === previewRequest;
      try {
        const snapshotId = selection.snapshotId || (options.snapshotId ? await options.snapshotId() : undefined);
        if (!isCurrent()) return;
        const result = await sendRequest('preview',{ ...input,snapshotId });
        if (!isCurrent()) { void sendRequest('cancel',{ id:result.consent.id }).catch(() => {});return; }
        pendingConsent = result.consent;
        showRequest(pendingConsent);
      } catch (error) {
        if (!isCurrent()) return;
        details.textContent = 'There is nothing to send yet.';
        notice(status,error.message || 'Try again.',{ tone:'error',title:'This request could not be prepared',
          action:{ label:'Try again',icon:'refresh',run:() => { notice(status,'');schedulePreview(); } } });
      }
      update();
    }
    function showRequest(request) {
      const { provider,model,project,inputText,context,redacted,truncated,maxOutputTokens } = request;
      const related = context?.related || [];
      const total = (own,name) => own + related.reduce((sum,item) => sum + item[name],0);
      const filtered = total(redacted,'redacted'), shortened = total(truncated,'truncated');
      details.textContent = [providers[provider].name,model,project,excerptPlace(request)].filter(Boolean).join(' · ');
      contextFiles.replaceChildren(...relatedRows(request));
      contextFiles.hidden = !related.length;
      sharing.textContent = 'Your provider may charge for this request. The response is limited to ' + maxOutputTokens + ' output tokens.' +
        (provider === 'openrouter' ? ' OpenRouter forwards this request to an eligible model provider. Its routing setting does not guarantee zero retention.' : '') +
        (activeTask === 'review' ? ' Issue review can use more tokens than an explanation.' : '') +
        (filtered ? ' Filtered lines: ' + filtered + '.' : '') + (shortened ? ' Truncated lines: ' + shortened + '.' : '') +
        ' Automatic filtering can miss sensitive content. Check the complete preview.';
      exact.textContent = inputText;
      exact.hidden = false;
    }
    const excerptPlace = item => (item.path || 'Whole project') + (item.folder ? '' : ':' + item.start + '–' + item.end);
    const relatedRows = item => (item.context?.related || []).map((excerpt,index) =>
      el('li',(item.folder ? 'Excerpt ' : 'Related excerpt ') + (index + 1) + ' · ' + excerptPlace(excerpt)));

    const confirm = button('Send',() => {
      if (busy || !pendingConsent) return;
      const approved = pendingConsent;
      pendingConsent = null;
      clearAnswer();
      announce('Waiting for ' + providers[approved.provider].name);
      cancel.dataset.hint = 'Closing this window does not undo a sent request.';
      void run(confirm,'Waiting for ' + providers[approved.provider].name,
        () => sendRequest('send',{ id:approved.id }),({ result }) => {
          answer = result.text;
          rawAnswer = false;
          answerTitle.textContent = result.task === 'review' ? 'Issue review' : 'Explanation';
          answerLocation.textContent = excerptPlace(approved);
          answerSource.replaceChildren(...(approved.project ? [el('li',approved.project)] : []),...relatedRows(approved));
          usage.textContent = [providers[result.provider].name,result.model,result.inputTokens !== undefined && 'Input tokens ' + result.inputTokens,
            result.outputTokens !== undefined && 'Output tokens ' + result.outputTokens].filter(Boolean).join(' · ');
          renderAnswer();
          answers.hidden = false;
          notice(status,(result.incomplete ? 'The answer was cut off at the output limit. ' : '') + 'Check any findings against the source.');
          answerTitle.focus();
          schedulePreview();
        },() => { schedulePreview();queueMicrotask(() => question.focus()); });
    },{ className:primary });
    const cancel = button('Cancel',() => dialog.close());
    consent.append(sendNotice,row(confirm,cancel));
    task.append(chosen,field('Question about this selection (optional)',question),contextLabel);

    function renderAnswer() {
      answerText.replaceChildren(rawAnswer ? el('pre',answer) : markdown(answer));
      rawToggle.setAttribute('aria-pressed',String(rawAnswer));
      setHint(copyAnswer,rawAnswer ? 'Copy Markdown' : 'Copy answer');
    }

    function syncProvider() {
      const info = providers[selector.value];
      terms.href = info.terms;
      policy.href = info.data;
      policy.hidden = info.terms === info.data;
      update();
    }

    function update() {
      const isNew = editor === 'new';
      const canSave = vault?.available && !vault.locked;
      const browserVault = Boolean(options.authorize && vault?.available);
      for (const control of [selector,key,paid,remember,question,withContext,cancelEdit]) control.disabled = busy;
      connected.hidden = !selection || !connection || Boolean(editor);
      connectedName.textContent = connection ? providers[connection.provider].name : '';
      connectedModel.textContent = connection?.model || '';
      setup.hidden = links.hidden = !isNew;
      paidLabel.hidden = selector.value !== 'gemini';
      modelPicker.root.hidden = connectButton.hidden = !editor;
      modelPicker.setDisabled(busy || (isNew && key.value.trim().length < 8));
      rememberLabel.hidden = !isNew || !canSave;
      cancelEdit.hidden = !editor || !(connection || vault?.entries?.length);
      config.hidden = !editor && connected.hidden;
      if (!connectButton.hasAttribute('aria-busy')) connectButton.querySelector('span').textContent = editor === 'model' ? 'Use this model' : 'Connect';
      connectButton.disabled = !connectButton.hasAttribute('aria-busy') && (busy || !modelPicker.value ||
        (isNew && (key.value.trim().length < 8 || (selector.value === 'gemini' && !paid.checked))));
      optionsButton.disabled = busy;
      profileSection.hidden = Boolean(selection && connection) || (!vault && !connection);
      addKey.hidden = Boolean(editor);
      unlock.hidden = !browserVault || !vault.locked;
      passphraseLabel.hidden = unlock.hidden || !(vault.exists || creatingVault);
      repeatLabel.hidden = passphraseLabel.hidden || vault.exists;
      if (!unlock.hasAttribute('aria-busy')) unlock.querySelector('span').textContent = vault?.exists ? 'Unlock saved keys' : creatingVault ? 'Set passphrase' : 'Save keys on this device';
      lock.hidden = !browserVault || vault.locked;
      for (const control of profileSection.querySelectorAll('input,button')) control.disabled = busy && !control.hasAttribute('aria-busy');
      task.hidden = consent.hidden = !selection || !connection || Boolean(editor);
      confirm.disabled = busy || !pendingConsent;
      if (connection) {
        const { name } = providers[connection.provider];
        if (!confirm.hasAttribute('aria-busy')) {
          confirm.textContent = 'Send to ' + name;
          delete cancel.dataset.hint;
        }
        sendText.textContent = 'By sending, you confirm that you may share this code with ' + name + '.' +
          (connection.provider === 'openrouter' ? ' OpenRouter forwards it to another model provider.' : '');
      }
    }
    selector.addEventListener('change',() => {
      clearConsent();
      key.value = '';
      paid.checked = remember.checked = false;
      resetCatalog();
      syncProvider();
      key.focus();
    });
    paid.addEventListener('change',update);
    key.addEventListener('input',() => {
      resetCatalog();
      update();
      keyTimer = setTimeout(autoLoad,700);
    });
    key.addEventListener('change',autoLoad);
    key.addEventListener('keydown',event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      void loadCatalog({ userGesture:true });
    });
    async function autoLoad() {
      clearTimeout(keyTimer);
      const draft = key.value;
      const provider = selector.value;
      if (draft.trim().length < 8 || modelPicker.items.length || modelPicker.root.querySelector('[aria-busy=true]')) return;
      const allowed = !options.authorize || await options.hasAccess?.(providers[provider].origin).catch(() => false);
      if (!dialog.open || provider !== selector.value || draft !== key.value) return;
      if (allowed) void loadCatalog();
      else modelPicker.setMessage('Select the refresh icon to load models. Your browser asks for permission once.');
    }
    function requestEdited() {
      clearConsent();
      clearAnswer();
      notice(status,'');
      schedulePreview(400);
    }
    question.addEventListener('input',requestEdited);
    withContext.addEventListener('change',requestEdited);
    dialog.addEventListener('close',() => {
      if (dialog.open) return;
      requestDialog.close();
      operation++;
      catalogRequest++;
      clearTimeout(keyTimer);
      busy = false;
      key.value = passphrase.value = repeatPassphrase.value = '';
      clearConsent();
      clearAnswer();
      if (requester?.isConnected && requester.getClientRects().length) requester.focus({ preventScroll:true });
      else options.restoreFocus?.(activeTask);
    });
    dialog.append(header,status,profileSection,config,task,consent,answers);
    host.append(dialog,requestDialog);
    selector.value = 'openai';
    syncProvider();

    function open(record, taskName, opener) {
      if (dialog.open) return;
      operation++;
      busy = false;
      clearConsent();
      clearAnswer();
      requester = opener || document.activeElement;
      selection = record ? { path:record.path,line:record.line,kind:record.kind,snapshotId:record.snapshotId } : null;
      activeTask = taskName;
      title.textContent = !record ? 'AI settings' : (taskName === 'review' ? 'Review ' : 'Explain ') + record.subject;
      connection = revision = null;
      vault = undefined;
      creatingVault = false;
      profileList.replaceChildren();
      editor = '';
      resetCatalog();
      question.value = '';
      withContext.checked = record?.kind !== 'folder';
      contextLabel.hidden = record?.kind === 'folder';
      paid.checked = false;
      key.value = '';
      chosen.textContent = record ? (record.path || record.name) + (['file','folder'].includes(record.kind) ? '' : ':' + record.line) : '';
      openDialog(dialog,opener);
      close.focus();
      void run(null,'Checking your AI connection',() => sendRequest('status'),result => {
        useSession(result);
      }).then(() => {
        if (dialog.open && (!selection || !connection)) void refreshProfiles();
      });
    }
    return { open,dismiss:() => { if (dialog.open) dialog.close(); } };
  }

  globalThis.ClaspMapperAIUI = { mount };
})();
