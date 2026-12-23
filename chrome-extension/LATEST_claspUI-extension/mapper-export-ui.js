'use strict';

(() => {
  const labels={md:'Markdown',svg:'SVG diagram',pdf:'PDF report',png:'PNG diagram',html:'Offline interactive HTML'};
  const el=(tag,text)=>{const item=document.createElement(tag);if(text!==undefined)item.textContent=text;return item;};

  function mount(host, trigger, options) {
    const dialog=el('dialog');dialog.className='cm-ai cm-export';dialog.setAttribute('aria-label','Export Code Mapper');
    const heading=el('h3','Export Code Mapper');
    const scope=el('select');scope.add(new Option('Full mapped scope','full'));scope.add(new Option('Current selection','selection'));
    const scopeLabel=el('label');scopeLabel.className='cm-ai-field';scopeLabel.append(el('span','Scope'),scope);
    const identity=el('p');const label=el('p');const status=el('p');status.setAttribute('role','status');status.tabIndex=-1;
    const fieldset=el('fieldset');fieldset.append(el('legend','Formats'));
    const choices=Object.entries(labels).map(([value,title])=>{
      const input=el('input');input.type='checkbox';input.value=value;input.checked=value==='md';
      const wrapper=el('label');wrapper.className='cm-ai-field';wrapper.append(input,el('span',title));fieldset.append(wrapper);
      return input;
    });
    const submit=el('button','Export');submit.type='button';
    const close=el('button','Cancel');close.type='button';
    const actions=el('div');actions.className='cm-ai-actions';actions.append(submit,close);
    dialog.append(heading,identity,scopeLabel,label,fieldset,el('p','Exports contain map metadata and relationships. Larger diagrams group nodes by file or folder. Multiple formats are bundled as a ZIP.'),status,actions);
    host.append(dialog);
    let context,busy=false;

    function update() {
      label.textContent=scope.value==='selection' ? 'Selection: '+[context?.selectionName,context?.selectionLocation].filter(Boolean).join(' · ') +
        '. Includes directly related nodes and relationships.' : 'Scope: '+(context?.snapshot.scope || 'Full captured map') + ', regardless of the current view or filter.';
      submit.disabled=busy || !choices.some(item=>item.checked) || (scope.value==='selection' && !context?.selected);
      for (const item of [close,fieldset,scope]) item.disabled=busy;
    }
    trigger.addEventListener('click',()=>{
      if (dialog.open) return;
      context=options.getContext();
      if (!context) return;
      scope.options[1].disabled=!context.selected;
      scope.value='full';
      identity.textContent=[context.snapshot.title,context.snapshot.detail || context.snapshot.ref,context.snapshot.sha,context.snapshot.capturedAt].filter(Boolean).join(' · ');
      status.textContent='';
      update();
      dialog.showModal();
      scope.focus();
    });
    scope.addEventListener('change',update);
    for (const item of choices) item.addEventListener('change',update);
    close.addEventListener('click',()=>dialog.close());
    dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
    dialog.addEventListener('close',()=>{context=undefined;if(!trigger.disabled)trigger.focus();});
    submit.addEventListener('click',async()=>{
      if (busy || !context) return;
      busy=true;update();status.textContent='Preparing export…';status.focus();
      try {
        const data=ClaspMapperExport.prepare(context,scope.value);
        const output=await ClaspMapperExport.generate(data,choices.filter(item=>item.checked).map(item=>item.value));
        const result=await options.save(output);
        status.textContent=result===false ? 'Export canceled.' : (result==='download' ? 'Download started: ' : 'Export saved: ')+output.name;
      } catch(error) {
        status.textContent=error.message || 'The export could not be created.';
      } finally {busy=false;update();(submit.disabled ? status : submit).focus();}
    });
    return { invalidate() { if (dialog.open && !busy) dialog.close(); } };
  }

  function download({ name,type,bytes }) {
    const url=URL.createObjectURL(new Blob([bytes],{type}));
    const link=el('a');link.href=url;link.download=name;
    document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    return 'download';
  }

  globalThis.ClaspMapperExportUI={mount,download};
})();

