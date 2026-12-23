'use strict';

(() => {
  const { providers } = globalThis.ClaspMapperAI;

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined && text !== null) element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  function button(text, action) {
    const control = node('button',text);
    control.type = 'button';
    control.addEventListener('click',action);
    return control;
  }
  function label(text, control) {
    const wrapper = node('label',null,'cm-ai-field');
    wrapper.append(node('span',text),control);
    return wrapper;
  }

  function mount(host, options) {
    const dialog = node('dialog',null,'cm-ai');
    dialog.setAttribute('aria-label','Code Mapper AI');
    const title = node('h3','Code Mapper AI');
    const header = node('header',null,'cm-ai-header');
    const close = button('Close',() => dialog.close());
    header.append(title,close);
    const status = node('p',null,'cm-ai-status');
    status.setAttribute('role','status');
    status.tabIndex = -1;
    const subscription = node('p','Use your own key. ClaspUI keeps it for this session.');
    const selector = node('select');
    for (const [id,provider] of Object.entries(providers)) selector.add(new Option(provider.name,id));
    const model = node('input');
    model.type = 'text';
    model.maxLength = 120;
    model.autocomplete = 'off';
    model.spellcheck = false;
    const key = node('input');
    key.type = 'password';
    key.autocomplete = 'off';
    key.maxLength = 500;
    const paid = node('input');
    paid.type = 'checkbox';
    const paidLabel = label('My Gemini API key belongs to a project with active Cloud Billing.',paid);
    const terms = node('a','Provider terms');
    const policy = node('a','Data handling');
    for (const link of [terms,policy]) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      if (options.openUrl) link.addEventListener('click',event => { event.preventDefault();options.openUrl(link.href); });
    }
    const links = node('p',null,'cm-ai-actions');
    links.append(terms,policy);
    const config = node('fieldset');
    config.append(node('legend','Provider connection'),label('Provider',selector),label('Model ID',model),
      label('API key',key),paidLabel,links,subscription);
    const chosen = node('p',null,'cm-ai-context');
    const task = node('div',null,'cm-ai-task');
    const consent = node('section',null,'cm-ai-consent');
    consent.setAttribute('aria-label','Source sharing preview');
    const details = node('p');
    const sharing = node('p');
    const exact = node('pre');
    const acknowledgement = node('input');
    acknowledgement.type = 'checkbox';
    const allowLabel = label('I’m authorized to share this excerpt with the selected provider.',acknowledgement);
    const answers = node('section',null,'cm-ai-answer');
    answers.setAttribute('aria-label','AI result');
    const answerTitle = node('h4');
    const answerText = node('p');
    const usage = node('p');
    const answerSource = node('p',null,'cm-ai-context');
    answers.append(answerTitle,answerSource,usage,answerText);

    let connection, selection, pendingConsent, requester, activeTask;
    let operation = 0;
    let busy = false;

    async function run(work, apply, waiting, onFailure) {
      if (busy) return;
      const active = ++operation;
      busy = true;
      status.textContent = waiting;
      update();
      try {
        const result = await work(() => dialog.open && active === operation);
        if (!dialog.open || active !== operation) {
          if (result?.consent?.id) void sendRequest('cancel',{ id:result.consent.id }).catch(() => {});
          return;
        }
        apply(result);
      } catch (error) {
        if (dialog.open && active === operation) {
          status.textContent = error.message || 'The AI action could not finish.';
          onFailure?.();
        }
      } finally {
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
      acknowledgement.checked = false;
      exact.textContent = '';
      details.textContent = '';
      sharing.textContent = '';
      if (id) void sendRequest('cancel',{ id }).catch(() => {});
      consent.hidden = true;
    }

    const connectButton = button('Connect',() => {
      const input = { provider:selector.value, model:model.value, key:key.value, paid:paid.checked };
      if (!input.key.trim() || !input.model.trim()) { status.textContent = 'Enter a model ID and API key.';return; }
      if (input.provider === 'gemini' && !input.paid) {
        status.textContent = 'Confirm that your Gemini project has active Cloud Billing.';
        return;
      }
      clearConsent();
      key.value = '';
      void run(async () => {
        if (options.authorize) await options.authorize(providers[input.provider].origin);
        return sendRequest('connect',input);
      },result => {
        connection = result.connection;
        status.textContent = providers[connection.provider].name + ' key verified for this session.' +
          (connection.provider === 'openrouter' ? ' Model availability is checked when you send.' : '');
      },'Checking provider connection. No source is sent.');
    });
    const disconnect = button('Disconnect',() => {
      clearConsent();
      key.value = '';
      void run(() => sendRequest('disconnect'),result => {
        connection = result.connection;
        answers.hidden = true;
        answerText.textContent = '';
        status.textContent = 'AI provider disconnected.';
      },'Disconnecting provider…');
    });
    const actions = node('div',null,'cm-ai-actions');
    actions.append(connectButton,disconnect);
    config.append(actions);

    const previewButton = button('Preview excerpt',() => {
      clearConsent();
      answers.hidden = true;
      answerText.textContent = '';
      const target = selection;
      const taskName = activeTask;
      void run(async isCurrent => {
        const snapshotId = target.snapshotId || (options.snapshotId ? await options.snapshotId() : undefined);
        if (!isCurrent()) return undefined;
        return sendRequest('preview',{ snapshotId,selection:target,task:taskName });
      },result => {
        pendingConsent = result.consent;
        const { provider,model:targetModel,project,path,start,end,source,redacted,truncated,maxOutputTokens } = pendingConsent;
        details.textContent = [providers[provider].name,targetModel,project,path + ':' + start + '–' + end].filter(Boolean).join(' · ');
        sharing.textContent = 'The only project source sent is the numbered excerpt below. Your provider may charge for this request. ' +
          'The response is limited to ' + maxOutputTokens + ' output tokens.' +
          (provider === 'openrouter' ? ' OpenRouter forwards the excerpt to an eligible model provider. Its routing setting does not guarantee zero retention.' : '') +
          (activeTask === 'review' ? ' Issue review can use more tokens than an explanation.' : '') +
          (redacted ? ' Filtered lines: ' + redacted + '.' : '') + (truncated ? ' Truncated lines: ' + truncated + '.' : '');
        sharing.textContent += ' Automatic filtering can miss sensitive content. Check the complete preview.';
        exact.textContent = source;
        consent.hidden = false;
        status.textContent = 'Review the excerpt before approving this request.';
        acknowledgement.focus();
      },'Preparing a local preview…');
    });
    task.append(chosen,previewButton);
    const confirm = button('Confirm and send excerpt',() => {
      if (!pendingConsent || !acknowledgement.checked) return;
      const approved = pendingConsent;
      pendingConsent = null;
      exact.textContent = '';
      consent.hidden = true;
      status.focus();
      void run(() => sendRequest('send',{ id:approved.id }),({ result }) => {
        answerTitle.textContent = result.task === 'review' ? 'Issue review' : 'Explanation';
        answerText.textContent = result.text;
        answerSource.textContent = [approved.project,approved.path + ':' + approved.start + '–' + approved.end].filter(Boolean).join(' · ');
        const counts = [result.inputTokens,result.outputTokens].map((value,index) => value === undefined ? '' :
          (index ? 'Output tokens ' : 'Input tokens ') + value).filter(Boolean);
        usage.textContent = [providers[result.provider].name,result.model,...counts].join(' · ');
        answers.hidden = false;
        status.textContent = (result.incomplete ? 'The provider response reached its output limit. ' : 'AI response received. ') +
          'Verify any findings against the source.';
        answerTitle.tabIndex = -1;
        answerTitle.focus();
      },'Waiting for the provider. Closing this dialog does not undo a sent request.',() => {
        status.textContent += ' Preview the excerpt again before retrying.';
        queueMicrotask(() => previewButton.focus());
      });
    });
    const dismissPreview = button('Cancel preview',() => {
      clearConsent();
      status.textContent = 'Preview canceled.';
      previewButton.focus();
    });
    const followUp = node('div',null,'cm-ai-actions');
    followUp.append(confirm,dismissPreview);
    consent.append(details,sharing,exact,allowLabel,followUp);

    function syncProvider(resetModel) {
      const info = providers[selector.value];
      if (resetModel) model.value = info.model;
      paidLabel.hidden = selector.value !== 'gemini';
      terms.href = info.terms;
      policy.href = info.data;
      policy.hidden = info.terms === info.data;
      update();
    }

    function update() {
      for (const control of [selector,model,key,paid,connectButton,acknowledgement]) control.disabled = busy;
      disconnect.disabled = busy || !connection;
      previewButton.disabled = busy || !selection || !connection ||
        connection.provider !== selector.value || connection.model !== model.value.trim();
      confirm.disabled = busy || !pendingConsent || !acknowledgement.checked;
      dismissPreview.disabled = busy;
    }
    selector.addEventListener('change',() => { clearConsent();key.value = '';paid.checked = false;syncProvider(true); });
    model.addEventListener('input',() => { clearConsent();update(); });
    key.addEventListener('input',() => { clearConsent();update(); });
    acknowledgement.addEventListener('change',update);
    dialog.addEventListener('keydown',event => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        dialog.close();
      }
    });
    dialog.addEventListener('close',() => {
      if (dialog.open) return;
      operation++;
      busy = false;
      key.value = '';
      clearConsent();
      answers.hidden = true;
      answerText.textContent = '';
      if (requester?.isConnected && requester.getClientRects().length) requester.focus({ preventScroll:true });
      else options.restoreFocus?.(activeTask);
    });
    config.className = 'cm-ai-provider';
    dialog.append(header,status,config,task,consent,answers);
    host.append(dialog);
    selector.value = 'openai';
    syncProvider(true);

    function open(record, taskName, opener) {
      if (dialog.open) return;
      operation++;
      busy = false;
      clearConsent();
      requester = opener || document.activeElement;
      selection = record ? { path:record.path,line:record.line,snapshotId:record.snapshotId } : null;
      activeTask = taskName;
      task.hidden = !selection;
      consent.hidden = true;
      answers.hidden = true;
      key.value = '';
      chosen.textContent = record ? (taskName === 'review' ? 'Review ' : 'Explain ') + record.path + ':' + record.line : '';
      dialog.showModal();
      close.focus();
      void run(() => sendRequest('status'),result => {
        connection = result.connection;
        if (connection) {
          selector.value = connection.provider;
          model.value = connection.model;
          syncProvider(false);
        }
        status.textContent = connection ? providers[connection.provider].name + ' is connected.' :
          'Connect a provider to use optional AI. The local map is ready to use.';
      },'Checking the AI session…');
    }
    return { open,dismiss:() => { if (dialog.open) dialog.close(); } };
  }

  globalThis.ClaspMapperAIUI = { mount };
})();

