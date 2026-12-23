'use strict';

// Shared interface pieces for the desktop app and the browser extension. Keep both copies identical.
(() => {
  // Icon outlines come from Lucide (ISC licence, see mapper-vendor/LICENSE-lucide.txt).
  const icons = {
    chevron:'<path d="m9 18 6-6-6-6"/>',
    down:'<path d="m6 9 6 6 6-6"/>',
    close:'<path d="M18 6 6 18M6 6l12 12"/>',
    check:'<path d="M20 6 9 17l-5-5"/>',
    copy:'<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
    refresh:'<path d="M21 12a9 9 0 0 0-15-6.7L3 8M3 3v5h5M3 12a9 9 0 0 0 15 6.7l3-2.7M21 21v-5h-5"/>',
    download:'<path d="M12 3v12m-5-5 5 5 5-5M4 21h16"/>',
    save:'<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v5h8V3M7 21v-7h10v7"/>',
    undo:'<path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo:'<path d="m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
    sidebarClose:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18M16 15l-3-3 3-3"/>',
    sidebarOpen:'<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18M14 9l3 3-3 3"/>',
    logout:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    folder:'<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
    file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6"/>',
    info:'<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon:'<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
    help:'<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>',
    sparkle:'<path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3z"/>',
    search:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    zoomIn:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
    zoomOut:'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M8 11h6"/>',
    fit:'<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect width="10" height="8" x="7" y="8" rx="1"/>',
    expandAll:'<path d="m7 15 5 5 5-5M7 9l5-5 5 5"/>',
    collapseAll:'<path d="m7 20 5-5 5 5M7 4l5 5 5-5"/>',
    fullscreen:'<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
    exitFullscreen:'<path d="M3 8h5V3M21 8h-5V3M3 16h5v5M21 16h-5v5"/>',
    list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    map:'<rect width="6" height="6" x="2" y="9" rx="1"/><rect width="6" height="6" x="16" y="2" rx="1"/><rect width="6" height="6" x="16" y="16" rx="1"/><path d="M8 12h4M16 5h-2a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h2"/>',
    back:'<path d="m12 19-7-7 7-7M19 12H5"/>',
    forward:'<path d="m12 5 7 7-7 7M5 12h14"/>',
    focus:'<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
    play:'<path d="m6 3 14 9-14 9z"/>',
    branch:'<path d="M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9"/>',
    external:'<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    link:'<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    settings:'<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    trash:'<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    warning:'<path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
    camera:'<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    edit:'<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    unplug:'<path d="m19 5 3-3M2 22l3-3M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4zM7.5 13.5 10 11M10.5 16.5 13 14M12 6l6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0z"/>'
  };
  const solid = {
    github:'<path d="M12 .5a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2 0 1.9 1.2 1.9 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.3-3.1-.2-.4-.6-1.6 0-3.2 0 0 1-.3 3.4 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.2 2.8 0 3.2.9.8 1.3 1.9 1.3 3.2 0 4.6-2.8 5.6-5.5 5.9.5.4.9 1 .9 2.2v3.3c0 .3.1.7.8.6A12 12 0 0 0 12 .5z"/>',
    google:'<path d="M12.2 10.3v3.9h5.6c-.3 1.4-1.8 4.2-5.6 4.2a6.4 6.4 0 0 1 0-12.8c1.9 0 3.2.8 4 1.5l2.7-2.6A9.8 9.8 0 0 0 12.2 2a10 10 0 1 0 0 20c5.8 0 9.6-4 9.6-9.8 0-.7-.1-1.3-.2-1.9z"/>'
  };
  const svgNamespace = 'http://www.w3.org/2000/svg';
  let sequence = 0;

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function icon(name) {
    const svg = document.createElementNS(svgNamespace,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('class','kit-icon' + (solid[name] ? ' kit-icon-solid' : ''));
    svg.innerHTML = icons[name] || solid[name];
    return svg;
  }

  function button(text, handler, { icon:iconName, className = '' } = {}) {
    const control = el('button',null,('kit-button ' + className).trim());
    control.type = 'button';
    if (iconName) control.append(icon(iconName));
    control.append(el('span',text));
    if (handler) control.addEventListener('click',handler);
    return control;
  }

  function iconButton(name, label, handler, className = '') {
    const control = el('button',null,('kit-icon-button ' + className).trim());
    control.type = 'button';
    control.append(icon(name));
    setHint(control,label);
    if (handler) control.addEventListener('click',handler);
    return control;
  }

  function setHint(control, label) {
    control.dataset.hint = label;
    control.setAttribute('aria-label',label);
  }

  let tip;
  let tipOwner;
  function hideHint() {
    tipOwner = undefined;
    if (tip?.matches(':popover-open')) tip.hidePopover();
  }
  function showHint(owner) {
    if (!tip?.isConnected) {
      tip = el('div',null,'kit-hint');
      tip.popover = 'manual';
      tip.setAttribute('aria-hidden','true');
      document.body.append(tip);
    }
    hideHint();
    tipOwner = owner;
    tip.textContent = owner.dataset.hint;
    tip.showPopover();
    const anchor = owner.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    const above = anchor.bottom + size.height + 10 > innerHeight;
    tip.style.left = Math.max(6,Math.min(innerWidth - size.width - 6,anchor.left + (anchor.width - size.width) / 2)) + 'px';
    tip.style.top = (above ? anchor.top - size.height - 7 : anchor.bottom + 7) + 'px';
  }
  // Holds text that is useful but not needed on screen. It shows on hover, focus and click.
  function infoIcon(text) {
    const control = iconButton('info',text,() => showHint(control),'kit-info-icon');
    return control;
  }
  function watchHints() {
    const ownerOf = event => event.target.closest?.('[data-hint]');
    document.addEventListener('pointerover',event => {
      const owner = event.pointerType !== 'touch' && ownerOf(event);
      if (owner && owner !== tipOwner) showHint(owner);
      else if (!owner) hideHint();
    });
    document.addEventListener('focusin',event => {
      const owner = ownerOf(event);
      if (owner?.matches(':focus-visible')) showHint(owner);
      else hideHint();
    });
    document.addEventListener('focusout',hideHint);
    document.addEventListener('pointerdown',hideHint);
    document.addEventListener('scroll',hideHint,true);
    document.addEventListener('keydown',event => { if (event.key === 'Escape') hideHint(); },true);
  }

  let live;
  function announce(message) {
    if (!live?.isConnected) {
      live = el('div',null,'kit-visually-hidden');
      live.setAttribute('role','status');
      document.body.append(live);
    }
    live.textContent = '';
    setTimeout(() => { live.textContent = message; },30);
  }

  function dots() {
    const node = el('span',null,'kit-dots');
    node.setAttribute('aria-hidden','true');
    node.append(el('i'),el('i'),el('i'));
    return node;
  }

  function spinner() {
    const node = el('span',null,'kit-spinner');
    node.setAttribute('aria-hidden','true');
    return node;
  }

  // The camera shows its lens opening and closing, and dots show that an AI is writing. Other work uses the spinner.
  function progressText(message, iconName) {
    const node = el('span',null,'kit-progress');
    const text = el('span',message.replace(/[….]+$/,''));
    if (iconName === 'dots') node.append(text,dots());
    else node.append(iconName ? icon(iconName) : spinner(),text);
    return node;
  }

  const resting = new WeakMap();
  function setBusy(control, message, iconName) {
    if (message) {
      if (!resting.has(control)) resting.set(control,[...control.childNodes]);
      control.setAttribute('aria-busy','true');
      control.replaceChildren(progressText(message,iconName));
    } else if (resting.has(control)) {
      control.replaceChildren(...resting.get(control));
      control.removeAttribute('aria-busy');
      resting.delete(control);
    }
  }

  function notice(node, message, { tone = 'neutral', title, code, action } = {}) {
    node.classList.add('kit-notice');
    node.dataset.tone = tone;
    node.setAttribute('role',tone === 'error' ? 'alert' : 'status');
    node.replaceChildren();
    if (!message) return;
    if (tone === 'busy') { node.append(progressText(message)); return; }
    if (tone === 'error') node.append(icon('warning'));
    if (tone === 'success') node.append(icon('check'));
    const text = el('div',null,'kit-notice-text');
    if (title) text.append(el('strong',title));
    text.append(el('span',message));
    if (code) {
      const details = el('details');
      details.append(el('summary','Error details'),el('code',code));
      text.append(details);
    }
    node.append(text);
    if (action) node.append(button(action.label,action.run,{ icon:action.icon }));
  }

  // Opens a small panel under its button. The browser handles the click, Escape and clicks outside.
  function attachPopup(control, panel, align = 'end') {
    panel.classList.add('kit-popup');
    panel.popover = 'auto';
    control.popoverTargetElement = panel;
    panel.addEventListener('beforetoggle',event => {
      if (event.newState !== 'open') return;
      const anchor = control.getBoundingClientRect();
      panel.style.top = anchor.bottom + 6 + 'px';
      if (align === 'end') panel.style.right = innerWidth - anchor.right + 'px';
      else panel.style.left = anchor.left + 'px';
    });
  }

  function manualCopy(owner, value) {
    const panel = el('div',null,'kit-popup kit-manual-copy');
    panel.popover = 'auto';
    const input = el('textarea',null,'kit-input');
    input.readOnly = true;
    input.value = value;
    input.rows = Math.min(5,value.split('\n').length);
    input.setAttribute('aria-label','Text to copy');
    panel.append(el('p','Copying is blocked here. Press Ctrl+C or Cmd+C to copy the selected text.'),input);
    owner.after(panel);
    panel.addEventListener('toggle',event => {
      if (event.newState !== 'closed') return;
      panel.remove();
      if (owner.isConnected) owner.focus({ preventScroll:true });
    });
    panel.showPopover();
    place(panel,owner.getBoundingClientRect(),320);
    input.focus();
    input.select();
  }

  async function copyFrom(owner, value) {
    const text = value();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      announce('Copying is blocked. Select the text to copy it.');
      manualCopy(owner,text);
      return;
    }
    announce('Copied.');
    if (!owner.isConnected) return;
    const label = owner.dataset.hint;
    owner.classList.add('kit-copied');
    if (label && tipOwner === owner) { owner.dataset.hint = 'Copied'; showHint(owner); owner.dataset.hint = label; }
    setTimeout(() => owner.classList.remove('kit-copied'),1400);
  }

  function copyButton(label, value) {
    const control = iconButton('copy',label,() => void copyFrom(control,value),'kit-copy');
    control.append(icon('check'));
    return control;
  }

  function place(panel, anchor, minimum = 0) {
    const width = Math.min(Math.max(anchor.width,minimum),innerWidth - 16);
    const below = innerHeight - anchor.bottom - 12;
    const above = anchor.top - 12;
    const upward = below < 220 && above > below;
    panel.style.width = width + 'px';
    panel.style.maxHeight = Math.min(340,upward ? above : below) + 'px';
    panel.style.left = Math.max(8,Math.min(anchor.left,innerWidth - width - 8)) + 'px';
    panel.style.top = upward ? 'auto' : anchor.bottom + 4 + 'px';
    panel.style.bottom = upward ? innerHeight - anchor.top + 4 + 'px' : 'auto';
  }

  // One control for searching, choosing, refreshing and typing a value by hand.
  function combobox({ label, placeholder = 'Search or choose', empty = 'Nothing to choose from yet.', onSelect, onRefresh, onMore, onManual, manualLabel = 'Use' }) {
    const id = 'kit-combobox-' + ++sequence;
    const root = el('div',null,'kit-field');
    const name = el('label',label,'kit-label');
    name.htmlFor = id;
    const box = el('div',null,'kit-combobox');
    const input = el('input');
    input.id = id;
    input.type = 'text';
    input.placeholder = placeholder;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('role','combobox');
    input.setAttribute('aria-autocomplete','list');
    input.setAttribute('aria-expanded','false');
    input.setAttribute('aria-controls',id + '-list');
    const waiting = dots();
    waiting.hidden = true;
    const refresh = onRefresh ? iconButton('refresh','Refresh ' + label.toLowerCase() + ' list',() => { onRefresh(); input.focus(); }) : null;
    const arrow = iconButton('down','Show ' + label.toLowerCase() + ' list',() => { if (open()) close(); else { input.focus(); show(true); } });
    arrow.tabIndex = -1;
    const list = el('div',null,'kit-popup kit-options');
    list.id = id + '-list';
    list.popover = 'manual';
    list.setAttribute('role','listbox');
    list.setAttribute('aria-label',label);
    const message = el('p',null,'kit-field-message');
    message.setAttribute('role','status');
    box.append(input,waiting,...(refresh ? [refresh] : []),arrow,list);
    root.append(name,box,message);

    let items = [];
    let selected = null;
    let more = false;
    let busy = false;
    let problem = '';
    let active = -1;
    let typed = false;
    let choices = [];
    const open = () => list.matches(':popover-open');
    const titleOf = item => item.label || item.value;

    function sync() {
      input.value = selected ? titleOf(selected) : '';
      typed = false;
    }
    function close() {
      if (open()) list.hidePopover();
      input.setAttribute('aria-expanded','false');
      input.removeAttribute('aria-activedescendant');
      active = -1;
    }
    function choose(item) {
      selected = item;
      sync();
      close();
      onSelect?.(item);
    }
    function mark(index, scroll = true) {
      active = index;
      [...list.querySelectorAll('[role=option]')].forEach((row,position) => {
        row.classList.toggle('kit-active',position === index);
        if (position === index) {
          input.setAttribute('aria-activedescendant',row.id);
          if (scroll) row.scrollIntoView({ block:'nearest' });
        }
      });
      if (index < 0) input.removeAttribute('aria-activedescendant');
    }
    const askForMore = () => { if (more && !busy && !problem && open()) onMore?.(); };
    function draw() {
      const query = typed ? input.value.trim().toLowerCase() : '';
      const found = items.filter(item => !query || [item.value,item.label,item.hint].some(text => text?.toLowerCase().includes(query)));
      choices = found.slice(0,300).map(item => ({ item,run:() => choose(item) }));
      const raw = input.value.trim();
      if (onManual && typed && raw && !items.some(item => item.value === raw)) {
        choices.push({ manual:raw,run:() => { const item = onManual(raw); if (item) choose(item); } });
      }
      const rows = choices.map((choice,index) => {
        const row = el('div',null,'kit-option');
        row.id = id + '-option-' + index;
        row.setAttribute('role','option');
        const current = Boolean(choice.item && choice.item.value === selected?.value);
        row.setAttribute('aria-selected',String(current));
        const text = el('span',choice.manual ? manualLabel + ' “' + choice.manual + '”' : titleOf(choice.item),'kit-option-text');
        if (choice.manual) row.append(icon('edit'));
        if (choice.item?.hint) text.append(el('small',choice.item.hint));
        row.append(text);
        if (current) row.append(icon('check'));
        row.addEventListener('pointerdown',event => event.preventDefault());
        row.addEventListener('click',choice.run);
        row.addEventListener('pointermove',() => { if (active !== index) mark(index,false); });
        return row;
      });
      const footer = el('div',null,'kit-options-note');
      if (busy) footer.append(progressText('Loading ' + label.toLowerCase() + ' list'));
      else if (problem) {
        footer.append(el('span',problem));
        if (onRefresh) footer.append(button('Retry',onRefresh,{ icon:'refresh' }));
      } else if (!found.length) footer.append(el('span',items.length ? 'No matches.' : empty));
      list.replaceChildren(...rows,...(footer.childNodes.length ? [footer] : []));
      const preferred = query ? 0 : choices.findIndex(choice => choice.item && choice.item.value === selected?.value);
      mark(!rows.length || (busy && !found.length) ? -1 : Math.max(0,preferred));
      if (query && more && found.length < 8) queueMicrotask(askForMore);
    }
    function show(everything) {
      if (input.disabled) return;
      if (everything) typed = false;
      if (!open()) {
        list.showPopover();
        input.setAttribute('aria-expanded','true');
      }
      place(list,box.getBoundingClientRect());
      draw();
    }
    input.addEventListener('focus',() => input.select());
    input.addEventListener('click',() => { if (!open()) show(true); });
    input.addEventListener('input',() => { typed = true; show(false); });
    input.addEventListener('blur',event => {
      if (list.contains(event.relatedTarget)) return;
      close();
      sync();
    });
    input.addEventListener('keydown',event => {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!open()) show(true);
        else if (choices.length) mark((active + (event.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (open() && active >= 0) choices[active].run();
      } else if (event.key === 'Escape' && open()) {
        event.preventDefault();
        event.stopPropagation();
        close();
        sync();
      }
    });
    list.addEventListener('scroll',() => {
      if (list.scrollTop + list.clientHeight > list.scrollHeight - 60) askForMore();
    });
    addEventListener('resize',() => { if (open()) place(list,box.getBoundingClientRect()); });
    document.addEventListener('scroll',event => { if (open() && !list.contains(event.target)) place(list,box.getBoundingClientRect()); },true);

    return {
      root,input,
      get value() { return selected?.value || ''; },
      get selected() { return selected; },
      get items() { return items; },
      setItems(next, { hasMore = false } = {}) {
        items = next;
        more = hasMore;
        problem = '';
        if (selected) selected = items.find(item => item.value === selected.value) || selected;
        if (!typed) sync();
        if (open()) draw();
      },
      setValue(item) { selected = item; sync(); if (open()) draw(); },
      setBusy(value) {
        busy = value;
        waiting.hidden = !value;
        box.setAttribute('aria-busy',String(value));
        if (refresh) refresh.disabled = value || input.disabled;
        if (open()) draw();
      },
      setError(text) {
        problem = text || '';
        message.textContent = problem;
        message.dataset.tone = problem ? 'error' : 'neutral';
        input.setAttribute('aria-invalid',String(Boolean(problem)));
        if (open()) draw();
      },
      setMessage(text) {
        message.textContent = text || '';
        message.dataset.tone = 'neutral';
      },
      setDisabled(value) {
        input.disabled = arrow.disabled = value;
        if (refresh) refresh.disabled = value || busy;
        if (value) close();
      }
    };
  }

  // Opens a modal dialog that grows from the control that asked for it.
  function openDialog(dialog, opener) {
    if (dialog.open) return;
    dialog.classList.add('kit-dialog');
    const from = opener?.getBoundingClientRect?.();
    const known = from?.width;
    dialog.style.setProperty('--kit-from-x',(known ? from.left + from.width / 2 - innerWidth / 2 : 0) * 0.35 + 'px');
    dialog.style.setProperty('--kit-from-y',(known ? from.top + from.height / 2 - innerHeight / 2 : 24) * 0.35 + 'px');
    dialog.showModal();
  }

  function infoDialog(title, content) {
    const dialog = el('dialog',null,'kit-dialog kit-info');
    const heading = el('h3',title);
    heading.id = 'kit-info-' + ++sequence;
    dialog.setAttribute('aria-labelledby',heading.id);
    const header = el('header',null,'kit-dialog-header');
    const close = iconButton('close','Close',() => dialog.close());
    header.append(heading,close);
    dialog.append(header,...content);
    dialog.addEventListener('click',event => { if (event.target === dialog) dialog.close(); });
    return dialog;
  }

  // Renders provider text as inert elements. Links, images and HTML always stay plain text.
  function markdown(source) {
    const root = el('div',null,'kit-markdown');
    const inline = (parent, text) => {
      let last = 0;
      for (const match of text.matchAll(/`([^`]+)`|\*\*(.+?)\*\*|__(.+?)__|(?<![\w*])\*([^*\s][^*]*?)\*(?![\w*])/g)) {
        parent.append(text.slice(last,match.index));
        if (match[1] !== undefined) parent.append(el('code',match[1]));
        else {
          const strong = match[2] ?? match[3];
          const part = el(strong !== undefined ? 'strong' : 'em');
          inline(part,strong ?? match[4]);
          parent.append(part);
        }
        last = match.index + match[0].length;
      }
      parent.append(text.slice(last));
    };
    const lines = source.replace(/\r\n?/g,'\n').split('\n');
    let lists = [];
    let paragraph;
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const fence = line.match(/^\s*(`{3,}|~{3,})/);
      if (fence) {
        const code = [];
        while (++index < lines.length && !lines[index].trim().startsWith(fence[1])) code.push(lines[index]);
        const pre = el('pre');
        pre.append(el('code',code.join('\n')));
        root.append(pre);
        lists = [];
        paragraph = undefined;
        continue;
      }
      if (!line.trim() || /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) { paragraph = undefined; continue; }
      const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*$/);
      const label = line.match(/^\s*(?:\*\*|__)([^*_]+)(?:\*\*|__):?\s*$/);
      const item = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
      if (heading || label) {
        const node = el(heading ? 'h' + Math.min(6,heading[1].length + 3) : 'h5');
        inline(node,heading ? heading[2] : label[1]);
        root.append(node);
        lists = [];
        paragraph = undefined;
      } else if (item) {
        const depth = item[1].replace(/\t/g,'    ').length;
        const tag = /\d/.test(item[2]) ? 'ol' : 'ul';
        while (lists.length && lists.at(-1).depth > depth) lists.pop();
        let current = lists.at(-1);
        if (!current || current.depth < depth || current.node.localName !== tag) {
          if (current && current.depth === depth) lists.pop();
          const node = el(tag);
          if (tag === 'ol') node.start = parseInt(item[2],10);
          (lists.at(-1)?.node.lastElementChild || root).append(node);
          current = { node,depth };
          lists.push(current);
        }
        const row = el('li');
        inline(row,item[3]);
        current.node.append(row);
        paragraph = undefined;
      } else if (/^\s+/.test(line) && lists.length) {
        const row = lists.at(-1).node.lastElementChild;
        row.append(' ');
        inline(row,line.trim());
      } else {
        lists = [];
        if (paragraph) paragraph.append('\n');
        else { paragraph = el('p'); root.append(paragraph); }
        inline(paragraph,line);
      }
    }
    return root;
  }

  function plainText(root) {
    const lines = [];
    const list = (node, depth) => [...node.children].forEach((item,index) => {
      const own = [...item.childNodes].filter(child => !['OL','UL'].includes(child.nodeName)).map(child => child.textContent).join('').trim();
      lines.push('  '.repeat(depth) + (node.localName === 'ol' ? (node.start || 1) + index + '. ' : '- ') + own);
      for (const child of item.children) if (['ol','ul'].includes(child.localName)) list(child,depth + 1);
    });
    for (const node of root.children) {
      if (lines.length) lines.push('');
      if (['ol','ul'].includes(node.localName)) list(node,0);
      else lines.push(node.textContent);
    }
    return lines.join('\n');
  }

  const api = { el,icon,button,iconButton,infoIcon,setHint,announce,dots,spinner,progressText,setBusy,notice,attachPopup,copyFrom,copyButton,combobox,openDialog,infoDialog,markdown,plainText };
  globalThis.ClaspUIKit = api;
  watchHints();
})();
