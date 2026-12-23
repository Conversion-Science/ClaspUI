'use strict';

(() => {
  const { el,icon,button,iconButton,infoIcon,setBusy,notice,openDialog } = globalThis.ClaspUIKit;
  const labels = { md:'Markdown',svg:'SVG diagrams',pdf:'PDF report',png:'PNG diagrams',html:'Offline interactive page' };

  function mount(host, trigger, options) {
    const dialog = el('dialog',null,'kit-dialog cm-ai cm-export');
    dialog.setAttribute('aria-label','Export map');
    const close = iconButton('close','Close',() => dialog.close());
    const header = el('header',null,'kit-dialog-header');
    const heading = el('div',null,'cm-ai-heading');
    heading.append(el('h3','Export map'),infoIcon('Exports contain file names, symbols and relationships, but no source code. SVG, PNG and PDF show two diagrams: the logical flow from function to function, and the data flow through shared values. Two or more files download as one ZIP.'));
    header.append(heading,close);
    const identity = el('p',null,'cm-ai-context');
    const scope = el('select',null,'kit-select');
    scope.append(new Option('Full mapped scope','full'),new Option('Current selection','selection'));
    const scopeLabel = el('label',null,'cm-ai-field');
    scopeLabel.append(el('span','What to export'),scope);
    const scopeText = el('p',null,'cm-ai-context');
    const formats = el('fieldset');
    formats.append(el('legend','Formats'));
    const choices = Object.entries(labels).map(([value,title]) => {
      const input = el('input');
      input.type = 'checkbox';
      input.value = value;
      input.checked = value === 'md';
      const label = el('label',null,'kit-check');
      label.append(input,el('span',title));
      formats.append(label);
      return input;
    });
    const status = el('div');
    const submit = button('Export',exportMap,{ icon:'download',className:'kit-button-primary' });
    const folder = button('Show in folder',() => void openSaved(true),{ icon:'folder' });
    const actions = el('div',null,'cm-ai-actions');
    actions.append(submit,folder);
    dialog.append(header,identity,scopeLabel,scopeText,formats,status,actions);
    host.append(dialog);
    let context;
    let busy = false;
    let saved = '';

    function update() {
      scopeText.textContent = scope.value === 'selection' ? [context?.selectionName,context?.selectionLocation].filter(Boolean).join(' · ') + ' and everything directly connected to it.' :
        context?.snapshot.scope || '';
      scopeText.hidden = !scopeText.textContent;
      if (!busy) submit.replaceChildren(icon(saved ? 'external' : 'download'),el('span',!saved ? 'Export' : saved.endsWith('.zip') ? 'Open ZIP file' : 'Open file'));
      folder.hidden = !saved;
      submit.disabled = busy || (!choices.some(item => item.checked) || (scope.value === 'selection' && !context?.selected));
      for (const item of [formats,scope]) item.disabled = busy;
    }
    function changed() {
      saved = '';
      notice(status,'');
      update();
    }
    async function openSaved(inFolder) {
      try {
        await options.open(inFolder);
      } catch (error) {
        if (error.code !== 'DOWNLOAD_PENDING') changed();
        notice(status,error.message || 'Export the map again.',{ tone:'error',title:'The file could not be opened' });
      }
    }
    async function exportMap() {
      if (busy || !context) return;
      if (saved) { void openSaved(false);return; }
      busy = true;
      update();
      setBusy(submit,'Preparing export');
      notice(status,'You can close this. A message shows when the file is ready.');
      let failure;
      try {
        const data = ClaspMapperExport.prepare(context,scope.value);
        const output = await ClaspMapperExport.generate(data,choices.filter(item => item.checked).map(item => item.value));
        const result = await options.save(output);
        if (result === false) notice(status,'Export canceled.');
        else {
          saved = output.name;
          notice(status,(result === 'download' ? 'Download started: ' : 'Saved ') + output.name,{ tone:'success' });
        }
      } catch (error) {
        failure = error;
        notice(status,error.message || 'Try again, or choose another format.',{ tone:'error',title:'The export could not be created' });
      } finally {
        busy = false;
        setBusy(submit);
        update();
        submit.focus();
      }
      if (!dialog.open && (saved || failure)) options.onBackground(saved,failure);
    }

    trigger.addEventListener('click',() => {
      if (dialog.open) return;
      if (busy) { openDialog(dialog,trigger);return; }
      context = options.getContext();
      if (!context) return;
      scope.options[1].disabled = !context.selected;
      scope.value = 'full';
      identity.textContent = context.displayTitle || context.snapshot.title;
      changed();
      openDialog(dialog,trigger);
      scope.focus();
    });
    scope.addEventListener('change',changed);
    for (const item of choices) item.addEventListener('change',changed);
    dialog.addEventListener('click',event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close',() => { context = undefined;if (!trigger.disabled) trigger.focus(); });
    return { invalidate() { if (dialog.open && !busy) dialog.close(); } };
  }

  function download({ name,type,bytes }) {
    const url = URL.createObjectURL(new Blob([bytes],{ type }));
    const link = el('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),60000);
    return url;
  }

  globalThis.ClaspMapperExportUI = { mount,download };
})();
