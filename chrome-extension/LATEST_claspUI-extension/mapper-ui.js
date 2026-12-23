'use strict';

(() => {
  const scriptUrl = document.currentScript.src;
  const families = {
    Outline: [['tree','Source Tree'],['index','File Index']],
    'Mind Map': [['grouped','Grouped by File'],['focused','Focused Symbol'],['flow','Entry-point Flow']]
  };
  let sequence = 0;

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function button(text, handler) {
    const control = el('button',text);
    control.type = 'button';
    control.addEventListener('click',handler);
    return control;
  }
  function bucket(items, key) {
    const result = new Map();
    for (const item of items) {
      const id = key(item);
      if (!result.has(id)) result.set(id,[]);
      result.get(id).push(item);
    }
    return result;
  }

  function mount(root, options = {}) {
    const instance = ++sequence;
    const state = { family:'Outline', layouts:{Outline:'tree','Mind Map':'grouped'}, budget:120, query:'', selected:null,
      entry:null, expanded:new Map(), detail:false, origin:null, originId:null };
    let analysis, byId, byFile, inputByPath, incoming, outgoing, unknown, entries, worker, generation = 0;
    let redrawGraph;
    let snapshotKey;
    let exportSnapshot;
    const toolbar = el('div',null,'cm-toolbar');
    const group = el('fieldset',null,'cm-modes');
    const legend = el('legend','View','cm-hidden');
    group.append(legend);
    const radios = new Map();
    for (const mode of Object.keys(families)) {
      const label = el('label');
      const radio = el('input');
      radio.type = 'radio';
      radio.name = 'cm-family-' + instance;
      radio.value = mode;
      radio.checked = mode === state.family;
      radio.addEventListener('change',() => {
        state.family = mode;
        state.budget = 120;
        render();
        reportView();
      });
      radios.set(mode,radio);
      label.append(radio,el('span',mode));
      group.append(label);
    }
    const layoutLabel = el('label',null,'cm-layout');
    const layoutName = el('span');
    const layout = el('select');
    layoutLabel.append(layoutName,layout);
    layout.addEventListener('change',() => {
      state.layouts[state.family] = layout.value;
      render();
      reportView();
    });
    const filterLabel = el('label',null,'cm-filter');
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Filter files and symbols';
    filterLabel.append(el('span','Filter','cm-hidden'), search);
    search.addEventListener('input',() => {
      state.query = search.value.trim().toLowerCase();
      state.budget = 120;
      render();
      reportView();
    });
    toolbar.append(group,layoutLabel,filterLabel);
    const status = el('p',null,'cm-status');
    status.setAttribute('role','status');
    const body = el('div',null,'cm-body');
    const view = el('div',null,'cm-content');
    const rail = el('aside',null,'cm-inspector cm-rail');
    rail.setAttribute('aria-label','Symbol details');
    const dialog = el('dialog',null,'cm-detail-dialog');
    dialog.setAttribute('aria-labelledby','cm-detail-' + instance);
    dialog.addEventListener('keydown',event => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      dialog.close();
    });
    dialog.addEventListener('close',() => {
      if (narrow() && analysis) {
        state.detail = false;
        returnFocus();
        reportView();
      }
    });
    body.append(view,rail);
    root.classList.add('cm-workspace');
    root.append(toolbar,status,body,dialog);
    toolbar.hidden = true;

    const narrow = () => root.clientWidth < 690;
    let previouslyNarrow = narrow();
    new ResizeObserver(() => {
      const now = narrow();
      if (previouslyNarrow !== now && root.clientWidth) {
        previouslyNarrow = now;
        if (analysis) render();
      }
      redrawGraph?.();
    }).observe(root);

    const nodeName = id => byId.get(id)?.name || id;
    const sourceLine = node => node.file ? node.file + (node.line ? ':' + node.line : '') : '';
    const visibleByQuery = node => !state.query ||
      [node.name,node.path,node.file,node.kind].some(value => value?.toLowerCase().includes(state.query));
    const fileScope = () => {
      if (!state.query) return analysis.files;
      return analysis.files.filter(file => visibleByQuery(file) || file.symbols.some(id => visibleByQuery(byId.get(id))));
    };
    const currentLayout = () => state.layouts[state.family];

    function returnFocus() {
      const controls = [...view.querySelectorAll('[data-cm-node]')];
      const original = controls.find(control => control.dataset.cmNode === state.originId && control.getClientRects().length);
      const equivalent = controls.find(control => control.dataset.cmNode === state.selected && control.getClientRects().length);
      const target = state.origin?.isConnected ? state.origin : original || equivalent || layout;
      target.focus({preventScroll:true});
    }

    function reportView() {
      options.onView?.({ family:state.family, layouts:{...state.layouts}, query:state.query,
        selected:state.selected, entry:state.entry, detail:state.detail });
    }

    function select(id, origin) {
      state.selected = id;
      if (origin && view.contains(origin)) { state.origin = origin; state.originId = origin.dataset.cmNode; }
      state.detail = true;
      render();
      reportView();
      if (!narrow()) {
        const equivalent = [...view.querySelectorAll('[data-cm-node]')].find(control => control.dataset.cmNode === id && control.getClientRects().length);
        (equivalent || rail.querySelector('[data-cm-close]'))?.focus({preventScroll:true});
      }
    }

    function nodeControl(id) {
      const record = byId.get(id);
      const control = button(record.name, event => select(id,event.currentTarget));
      control.className = 'cm-node';
      control.dataset.cmNode = id;
      control.setAttribute('aria-pressed',String(state.selected === id));
      const context = record.kind === 'file' ? record.omitted || (record.coverage === 'partial' ? 'Partial analysis' : '') :
        [record.kind,sourceLine(record)].filter(Boolean).join(' · ');
      if (context) control.append(el('small',context));
      return control;
    }

    function symbolList(file, scope) {
      const list = el('ul',null,'cm-symbol-list');
      const records = file.symbols.map(id => byId.get(id));
      const children = bucket(records, symbol => symbol.parent || '');
      const append = (container, parent) => {
        for (const record of children.get(parent) || []) {
          if (!scope.has(record.id) && !children.has(record.id)) continue;
          const item = el('li');
          item.append(nodeControl(record.id));
          if (children.has(record.id)) {
            const nested = el('ul',null,'cm-symbol-list');
            append(nested,record.id);
            if (nested.children.length) item.append(nested);
          }
          container.append(item);
        }
      };
      append(list,'');
      return list;
    }

    function fileOutline(file, tree) {
      const scope = new Set(file.symbols.filter(id => visibleByQuery(byId.get(id)) || visibleByQuery(file)));
      if (!tree) {
        const row = el('article',null,'cm-index-row');
        const path = el('p',file.path,'cm-path');
        row.append(path,nodeControl(file.id));
        if (scope.size) row.append(symbolList(file,scope));
        return row;
      }
      const record = el('details');
      const key = file.id;
      record.open = Boolean(state.query || state.expanded.get(key));
      const summary = el('summary',file.name);
      if (file.omitted) summary.append(el('small',file.omitted));
      record.append(summary);
      const contents = el('div',null,'cm-tree-body');
      record.append(contents);
      function fill() {
        if (!record.open || contents.childElementCount) return;
        contents.append(nodeControl(file.id));
        if (scope.size) contents.append(symbolList(file,scope));
      }
      fill();
      let previous = record.open;
      record.addEventListener('toggle',() => {
        if (record.isConnected && record.open !== previous && !state.query) state.expanded.set(key,record.open);
        previous = record.open;
        fill();
      });
      return record;
    }

    function outline() {
      const files = fileScope();
      const selected = files.slice(0,state.budget);
      const container = el('section',null,currentLayout() === 'tree' ? 'cm-tree' : 'cm-index');
      if (!files.length) container.append(el('p','No files match this filter.'));
      else if (currentLayout() === 'index') {
        for (const file of selected) container.append(fileOutline(file,false));
      } else {
        const folders = new Map([['',container]]);
        for (const file of selected) {
          const path = file.path.split('/').slice(0,-1);
          let key = '';
          for (const part of path) {
            const parent = key;
            key += part + '/';
            if (!folders.has(key)) {
              const details = el('details');
              const folder = key;
              details.open = Boolean(state.query || (state.expanded.get(folder) ?? (selected.length < 35 && !parent)));
              details.append(el('summary',part + '/'));
              const contents = el('div',null,'cm-tree-body');
              details.append(contents);
              let previous = details.open;
              details.addEventListener('toggle',() => {
                if (details.isConnected && details.open !== previous && !state.query) state.expanded.set(folder,details.open);
                previous = details.open;
              });
              folders.get(parent).append(details);
              folders.set(key,contents);
            }
          }
          folders.get(key).append(fileOutline(file,true));
        }
      }
      if (selected.length < files.length) container.append(button('Show more files (' + selected.length + ' of ' + files.length + ')', () => {
        state.budget += 120;
        render();
        (view.querySelector('.cm-outline-more button') || layout).focus({preventScroll:true});
      }));
      if (container.lastElementChild?.tagName === 'BUTTON') {
        const last = container.lastElementChild;
        const actions = el('div',null,'cm-outline-more');
        actions.append(last);
        container.append(actions);
      }
      return container;
    }

    function relationsOf(id) {
      if (byId.get(id)?.kind !== 'file') return { in:incoming.get(id) || [], out:outgoing.get(id) || [] };
      const symbols = byId.get(id).symbols;
      return {
        in:[...(incoming.get(id) || []), ...symbols.flatMap(symbol => incoming.get(symbol) || [])],
        out:[...(outgoing.get(id) || []), ...symbols.flatMap(symbol => outgoing.get(symbol) || [])]
      };
    }

    function grouped() {
      const files = fileScope();
      const selected = byId.get(state.selected);
      const focusFile = selected?.file;
      const ordered = files.filter(file => file.path !== focusFile);
      if (files.some(file => file.path === focusFile)) ordered.unshift(byFile.get(focusFile));
      const active = ordered.slice(0,6);
      const lanes = active.map(file => {
        const selectedNodes = file.symbols.filter(id => visibleByQuery(byId.get(id)) || visibleByQuery(file));
        const top = selectedNodes.filter(id => id !== state.selected);
        const ids = selectedNodes.includes(state.selected) ? [state.selected,...top] : top;
        return { label:file.path, ids:[file.id,...ids.slice(0,7)] };
      });
      const ids = new Set(lanes.flatMap(lane => lane.ids));
      const externalIds = [...new Set(analysis.edges.filter(edge => ids.has(edge.from) &&
        !byId.get(edge.to)?.file).map(edge => edge.to))].slice(0,10);
      if (externalIds.length) lanes.push({ label:'External dependencies', ids:externalIds });
      return { lanes, note:ordered.length > active.length ?
        'Showing ' + active.length + ' of ' + ordered.length + ' files. Filter or select a file in Outline to change scope.' :
        'Files group symbols and their source-backed connections.' };
    }
    function focused() {
      const id = state.selected || analysis.symbols[0]?.id || analysis.files[0]?.id;
      if (!id) return { lanes:[], note:'No symbols or files in this snapshot.' };
      const rel = relationsOf(id);
      const unique = items => [...new Set(items)].filter(target => target !== id && visibleByQuery(byId.get(target))).slice(0,14);
      return { lanes:[{ label:'Called by or referenced by',ids:unique(rel.in.map(edge => edge.from)) },
        { label:'Selected',ids:[id] },{ label:'Calls or references',ids:unique(rel.out.map(edge => edge.to)) }],
        links:[...rel.in.map(edge => ({...edge,to:id,fromLane:0,toLane:1})),
          ...rel.out.map(edge => ({...edge,from:id,fromLane:1,toLane:2}))],
        note:'Focus follows the selected file or symbol.' };
    }
    function flow() {
      const start = state.entry || entries[0]?.id || state.selected || analysis.symbols[0]?.id || analysis.files[0]?.id;
      if (!start) return { lanes:[], note:'No entry point is available.' };
      const seen = new Set([start]);
      const links = [];
      let layer = [start];
      const lanes = [{ label:entries.some(item => item.id === start) ? 'Entry point' : 'Selected starting point',ids:layer }];
      for (let depth = 1; depth <= 3; depth++) {
        const targets = new Set();
        const nextLinks = [];
        for (const id of layer) {
          for (const edge of relationsOf(id).out) {
            if (!seen.has(edge.to) && visibleByQuery(byId.get(edge.to))) {
              targets.add(edge.to);
              nextLinks.push({...edge,from:id,fromLane:depth-1,toLane:depth});
            }
          }
        }
        layer = [...targets].slice(0,12);
        if (!layer.length) break;
        const included = new Set(layer);
        links.push(...nextLinks.filter(edge => included.has(edge.to)));
        for (const id of layer) seen.add(id);
        lanes.push({ label:'Step ' + depth,ids:layer });
      }
      return { lanes, note:'Shows up to three steps from the starting point. Some dynamic calls may be unresolved.', start, links };
    }

    function graph() {
      const name = currentLayout();
      const model = name === 'grouped' ? grouped() : name === 'focused' ? focused() : flow();
      const wrapper = el('section',null,'cm-graph-wrap');
      if (name === 'flow' && byId.size) {
        const label = el('label',null,'cm-entry');
        label.append(el('span','Starting point'));
        const picker = el('select');
        const options = new Map(entries.map(entry => [entry.id,entry.name + ' · ' + (entry.file || '')]));
        if (state.selected && !options.has(state.selected)) options.set(state.selected,nodeName(state.selected) + ' · selected');
        if (!options.has(model.start)) options.set(model.start,nodeName(model.start));
        for (const [id,title] of options) picker.add(new Option(title,id));
        picker.value = model.start;
        picker.addEventListener('change',() => { state.entry = picker.value; render(); reportView(); view.querySelector('.cm-entry select')?.focus(); });
        label.append(picker);
        wrapper.append(label);
      }
      wrapper.append(el('p',model.note,'cm-graph-note'));
      if (!model.lanes.length) return wrapper;
      const chart = el('div',null,'cm-graph');
      const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('aria-hidden','true');
      svg.setAttribute('focusable','false');
      chart.append(svg);
      const displayed = new Map();
      const occurrences = new Map();
      for (const [laneIndex,lane] of model.lanes.entries()) {
        const column = el('section',null,'cm-lane');
        column.append(el('h3',lane.label));
        if (!lane.ids.length) column.append(el('p','No connections in scope.'));
        for (const id of lane.ids) {
          const control = nodeControl(id);
          if (!displayed.has(id)) displayed.set(id,control);
          occurrences.set(laneIndex + ':' + id,control);
          column.append(control);
        }
        chart.append(column);
      }
      const keys = new Set();
      const activeEdges = [];
      const project = id => {
        if (displayed.has(id)) return id;
        const file = byFile.get(byId.get(id)?.file);
        return file && displayed.has(file.id) ? file.id : undefined;
      };
      for (const edge of model.links || analysis.edges) {
        const from = name === 'grouped' ? project(edge.from) : edge.from;
        const to = name === 'grouped' ? project(edge.to) : edge.to;
        const fromControl = edge.fromLane === undefined ? displayed.get(from) : occurrences.get(edge.fromLane + ':' + from);
        const toControl = edge.toLane === undefined ? displayed.get(to) : occurrences.get(edge.toLane + ':' + to);
        if (!fromControl || !toControl || from === to) continue;
        const key = [from,to,edge.label,edge.fromLane,edge.toLane].join('\u0000');
        if (keys.has(key)) continue;
        keys.add(key);
        activeEdges.push({ ...edge, from, to, fromControl, toControl });
        if (activeEdges.length >= 70) break;
      }
      redrawGraph = () => {
        if (!chart.isConnected) return;
        const bounds = chart.getBoundingClientRect();
        svg.setAttribute('viewBox','0 0 ' + Math.max(bounds.width,1) + ' ' + Math.max(bounds.height,1));
        const paths = [];
        for (const edge of activeEdges) {
          const a = edge.fromControl.getBoundingClientRect(), b = edge.toControl.getBoundingClientRect();
          const horizontal = b.left >= a.right || a.left >= b.right;
          let x1, x2, y1, y2;
          if (horizontal) {
            x1 = (b.left >= a.right ? a.right : a.left) - bounds.left;
            x2 = (b.left >= a.right ? b.left : b.right) - bounds.left;
            y1 = a.top + a.height / 2 - bounds.top;
            y2 = b.top + b.height / 2 - bounds.top;
          } else {
            const down = b.top >= a.bottom;
            x1 = a.left + a.width / 2 - bounds.left;
            x2 = b.left + b.width / 2 - bounds.left;
            y1 = (down ? a.bottom : a.top) - bounds.top;
            y2 = (down ? b.top : b.bottom) - bounds.top;
          }
          const line = document.createElementNS(svg.namespaceURI,'path');
          const middle = horizontal ? (x1 + x2) / 2 : (y1 + y2) / 2;
          const curve = horizontal ? ' C ' + middle + ' ' + y1 + ' ' + middle + ' ' + y2 :
            ' C ' + x1 + ' ' + middle + ' ' + x2 + ' ' + middle;
          const endX = x2 - (horizontal ? Math.sign(x2 - x1) * 6 : 0);
          const endY = y2 - (horizontal ? 0 : Math.sign(y2 - y1) * 6);
          const offsetX = horizontal ? 0 : 3;
          const offsetY = horizontal ? 3 : 0;
          line.setAttribute('d','M ' + x1 + ' ' + y1 + curve + ' ' + x2 + ' ' + y2 +
            ' M ' + (endX-offsetX) + ' ' + (endY-offsetY) + ' L ' + x2 + ' ' + y2 +
            ' L ' + (endX+offsetX) + ' ' + (endY+offsetY));
          if (edge.confidence === 'inferred') line.classList.add('cm-inferred');
          paths.push(line);
        }
        svg.replaceChildren(...paths);
      };
      wrapper.append(chart);
      const textEdges = el('details',null,'cm-edge-list');
      textEdges.append(el('summary','Connections in this view (' + activeEdges.length + ')'));
      const list = el('ul');
      for (const edge of activeEdges) list.append(el('li',nodeName(edge.from) + ' → ' + nodeName(edge.to) +
        ' · ' + edge.label + ' · ' + edge.confidence + ' · ' + edge.file + ':' + edge.line));
      textEdges.append(list);
      wrapper.append(textEdges);
      return wrapper;
    }

    function openLink(url) {
      if (!url) return;
      if (options.openUrl) options.openUrl(url);
      else window.open(url,'_blank','noopener');
    }

    function section(title, items, direction) {
      const details = el('details');
      details.open = Boolean(items.length && items.length <= 8);
      details.append(el('summary',title + ' (' + items.length + ')'));
      const list = el('ul');
      for (const item of items.slice(0,50)) {
        const id = direction === 'incoming' ? item.from : item.to;
        const row = el('li');
        row.append(nodeControl(id),el('small',item.label + ' · ' + item.confidence + ' · ' + item.file + ':' + item.line));
        list.append(row);
      }
      if (items.length > 50) list.append(el('li','Showing the first 50 connections.'));
      details.append(list);
      return details;
    }

    function detailContent(record) {
      const article = el('article',null,'cm-detail');
      const header = el('header',null,'cm-detail-header');
      const title = el('h3',record.name);
      title.id = 'cm-detail-' + instance;
      const close = button(narrow() ? 'Back to map' : 'Close', () => {
        state.detail = false;
        if (dialog.open) dialog.close();
        else { render(); returnFocus(); reportView(); }
      });
      close.dataset.cmClose = '';
      header.append(title,close);
      article.append(header,el('p',[record.kind,sourceLine(record)].filter(Boolean).join(' · '),'cm-path'));
      if (record.note) article.append(el('p',record.note));
      if (record.parameters) article.append(el('p','Parameters: ' + record.parameters));
      if (record.returns) article.append(el('p','Declared return: ' + record.returns));
      const original = inputByPath.get(record.file);
      if (typeof original?.source === 'string' && !original.omitted) {
        if (options.onAi) {
          const actions = el('div',null,'cm-ai-actions');
          const target = { path:record.file,line:record.line || 1,snapshotId:snapshotKey };
          const explain = button('Explain excerpt with AI',event => options.onAi(target,'explain',event.currentTarget));
          const review = button('Review excerpt for issues',event => options.onAi(target,'review',event.currentTarget));
          explain.dataset.cmAi = 'explain';
          review.dataset.cmAi = 'review';
          actions.append(explain,review);
          article.append(actions);
        } else if (options.openAiTab) article.append(button('Open in new tab for AI',options.openAiTab));
      }
      if (original?.url) {
        const url = new URL(original.url);
        if (url.origin === 'https://github.com') {
          if (record.line) url.hash = 'L' + record.line;
          article.append(button('Jump to source',() => openLink(url.href)));
        }
      }
      if (record.kind === 'file') {
        article.append(el('p','Coverage: ' + record.coverage + (record.omitted ? ' · ' + record.omitted : '') +
          ' · ' + record.symbols.length + ' symbols'));
      }
      if (typeof original?.source === 'string') {
        const source = el('details');
        const line = record.line || 1;
        const lines = original.source.split(/\r?\n/);
        const start = Math.max(0,line - 3), end = Math.min(lines.length,line + 6);
        source.append(el('summary','Source around line ' + line),el('pre',lines.slice(start,end)
          .map((text,index) => String(start + index + 1).padStart(4) + '  ' + text).join('\n')));
        article.append(source);
      }
      const rel = relationsOf(record.id);
      article.append(section('Called by or referenced by',rel.in,'incoming'),section('Calls or references',rel.out,'outgoing'));
      const unknownItems = record.kind === 'file' ?
        [record.id,...record.symbols].flatMap(id => unknown.get(id) || []) : unknown.get(record.id) || [];
      if (unknownItems.length) {
        const details = el('details');
        details.append(el('summary','Unresolved (' + unknownItems.length + ')'));
        const list = el('ul');
        for (const item of unknownItems.slice(0,50)) list.append(el('li',item.target + ' · ' + item.file + ':' + item.line));
        if (unknownItems.length > 50) list.append(el('li','Showing the first 50 unresolved connections.'));
        details.append(list);
        article.append(details);
      }
      return article;
    }

    function render() {
      if (!analysis) return;
      const mode = families[state.family];
      if (layout.dataset.family !== state.family) {
        layout.replaceChildren(...mode.map(([value,label]) => new Option(label,value)));
        layout.dataset.family = state.family;
      }
      layoutName.textContent = state.family + ' layout';
      layout.value = currentLayout();
      for (const [name,radio] of radios) radio.checked = name === state.family;
      redrawGraph = undefined;
      view.replaceChildren(state.family === 'Outline' ? outline() : graph());
      redrawGraph?.();
      const record = byId.get(state.selected);
      rail.hidden = narrow() || !state.detail || !record;
      body.classList.toggle('cm-has-rail',!rail.hidden);
      if (rail.hidden) rail.replaceChildren();
      else rail.replaceChildren(detailContent(record));
      if (narrow() && state.detail && record) {
        dialog.replaceChildren(detailContent(record));
        if (!dialog.open) dialog.showModal();
        dialog.querySelector('[data-cm-close]').focus({preventScroll:true});
      } else if (dialog.open) dialog.close();
    }

    function install(result, snapshot, preference) {
      analysis = result;
      exportSnapshot = snapshot;
      inputByPath = new Map(snapshot.files.map(file => [file.path,file]));
      byFile = new Map(analysis.files.map(file => [file.path,file]));
      byId = new Map([...analysis.files,...analysis.symbols,...analysis.externals].map(item => [item.id,item]));
      outgoing = bucket(analysis.edges,edge => edge.from);
      incoming = bucket(analysis.edges,edge => edge.to);
      unknown = bucket(analysis.unresolved,item => item.from);
      entries = [...analysis.symbols,...analysis.externals].filter(record => record.entry);
      state.selected = entries[0]?.id || analysis.symbols[0]?.id || analysis.files[0]?.id;
      state.entry = entries[0]?.id;
      state.origin = null;
      state.originId = null;
      state.detail = false;
      search.value = state.query = '';
      state.budget = 120;
      if (preference) {
        if (Object.hasOwn(families,preference.family)) state.family = preference.family;
        for (const [family,modes] of Object.entries(families)) {
          if (modes.some(([value]) => value === preference.layouts?.[family])) state.layouts[family] = preference.layouts[family];
        }
        if (typeof preference.query === 'string') search.value = state.query = preference.query.slice(0,200);
        if (byId.has(preference.selected)) state.selected = preference.selected;
        if (byId.has(preference.entry)) state.entry = preference.entry;
        state.detail = preference.detail === true;
      }
      state.expanded.clear();
      if (byId.get(state.selected)?.file) {
        const file = byId.get(state.selected).file;
        const parts = file.split('/');
        let key = '';
        for (const part of parts.slice(0,-1)) { key += part + '/'; state.expanded.set(key,true); }
        state.expanded.set('file:' + file,true);
      }
      toolbar.hidden = false;
      const count = analysis.files.filter(file => file.coverage !== 'inventory').length;
      const partial = analysis.files.filter(file => file.coverage === 'partial').length;
      status.textContent = count + ' of ' + analysis.files.length + ' files analyzed · ' + analysis.symbols.length +
        ' symbols · ' + analysis.unresolvedCount + ' unresolved' +
        (partial || analysis.limited ? ' · Partial coverage' : '');
      render();
      options.onExportReady?.(true);
    }

    function setSnapshot(snapshot, cached = {}) {
      const request = ++generation;
      snapshotKey = cached.snapshotKey;
      worker?.terminate();
      root.hidden = false;
      analysis = undefined;
      exportSnapshot = undefined;
      options.onExportReady?.(false);
      if (dialog.open) dialog.close();
      rail.hidden = true;
      body.classList.remove('cm-has-rail');
      rail.replaceChildren();
      view.replaceChildren();
      redrawGraph = undefined;
      status.textContent = 'Analyzing captured source locally…';
      toolbar.hidden = true;
      if (cached.analysis) { install(cached.analysis,snapshot,cached.view); return; }
      try { worker = new Worker(new URL('./mapper-worker.mjs',scriptUrl), { type:'module' }); } catch { worker = null; }
      const active = worker;
      const failed = message => {
        if (request !== generation) return;
        active?.terminate();
        install({
            files:snapshot.files.map(file => ({...file,source:undefined,id:'file:' + file.path,kind:'file',file:file.path,
              name:file.path.split('/').pop(),symbols:[],coverage:'inventory'})),
            symbols:[], edges:[], externals:[], unresolved:[], unresolvedCount:0
        },snapshot,cached.view);
        status.textContent = message + ' Showing the source inventory.';
      };
      if (!active) { failed('Local analysis could not start.'); return; }
      active.addEventListener('message',event => {
        if (request !== generation) return;
        if (event.data.success) {
          active.terminate();
          install(event.data.analysis,snapshot,cached.view);
          options.onAnalysis?.(event.data.analysis);
        } else failed(event.data.error);
      });
      active.addEventListener('error',() => failed('Local analysis could not start.'));
      active.postMessage(snapshot);
    }

    function focusAfterAi(task) {
      const panel = narrow() ? dialog : rail;
      const candidate = [...panel.querySelectorAll('[data-cm-ai]')].find(control => control.dataset.cmAi === task && control.getClientRects().length);
      if (candidate) candidate.focus({preventScroll:true});
      else if (analysis) returnFocus();
    }

    function getExportContext() {
      return analysis && exportSnapshot ? { snapshot:exportSnapshot,analysis,selected:state.selected,
        selectionName:byId.get(state.selected)?.name,selectionLocation:byId.get(state.selected) ? sourceLine(byId.get(state.selected)) : '' } : null;
    }

    return { setSnapshot,focusAfterAi,getExportContext };
  }

  globalThis.ClaspMapperUI = { mount };
})();

