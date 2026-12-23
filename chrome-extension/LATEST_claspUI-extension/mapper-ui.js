'use strict';

(() => {

  const executionLabels = new Set(['calls','requests','route handler']);

  function buildFlow(start, outgoing, { depth = 3, limit = 12, collapsed = new Set(), labels = executionLabels } = {}) {
    const allLayers = [[start]];
    const distance = new Map([[start,0]]);
    const branchCount = new Map();
    const parents = new Map();

    function callsFrom(id) {
      const calls = (outgoing.get(id) || []).filter(edge => !labels || labels.has(edge.label));
      branchCount.set(id,new Set(calls.filter(edge => edge.to !== id).map(edge => edge.to)).size);
      return collapsed.has(id) ? [] : calls;
    }

    for (let level = 1; level <= depth + 1; level++) {
      const next = [];
      for (const id of allLayers[level-1]) {
        for (const edge of callsFrom(id)) {
          if (!distance.has(edge.to)) {
            distance.set(edge.to,level);
            parents.set(edge.to,new Set());
            next.push(edge.to);
          }
          if (distance.get(edge.to) === level) parents.get(edge.to).add(id);
        }
      }
      if (!next.length) break;
      allLayers.push(next);
    }

    const visible = new Map([[start,0]]);
    const layers = [[start]];
    let omitted = 0;
    for (let level = 1; level <= depth && level < allLayers.length; level++) {
      const next = allLayers[level].filter(id => [...parents.get(id)].some(parent => visible.has(parent))).slice(0,limit);
      omitted += allLayers[level].length - next.length;
      if (next.length) layers.push(next);
      for (const id of next) visible.set(id,level);
    }

    const links = [];
    for (const [id,level] of visible) {
      for (const edge of callsFrom(id)) {
        if (edge.to !== id && visible.has(edge.to)) links.push({ ...edge,fromLane:level,toLane:visible.get(edge.to) });
      }
    }
    const hasDeeper = (allLayers[depth+1] || []).some(id => [...parents.get(id)].some(parent => visible.has(parent)));
    return { layers, links, branchCount, omitted, hasDeeper };
  }

  function moveFocus(state, target, offset = 0) {
    if (!state.focusTrail.length) {
      if (!target) return;
      state.focusTrail.push(target);
      state.focusPosition = 0;
    } else if (offset) {
      state.focusPosition = Math.max(0, Math.min(state.focusTrail.length - 1,state.focusPosition + offset));
    } else if (target && target !== state.focusTrail[state.focusPosition]) {
      state.focusTrail = [...state.focusTrail.slice(0,state.focusPosition + 1),target].slice(-20);
      state.focusPosition = state.focusTrail.length - 1;
    }
    return state.focusTrail[state.focusPosition];
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { buildFlow,moveFocus };
    return;
  }
  const scriptUrl = document.currentScript.src;
  const { el,icon,button,iconButton,setHint,copyButton,combobox,openDialog,infoDialog,progressText,announce } = globalThis.ClaspUIKit;
  const families = {
    Outline: [['tree','Source Tree']],
    'Mind Map': [['grouped','Grouped by File'],['focused','Focused Symbol'],['flow','Entry-point Flow']]
  };
  const projectId = 'project:';
  const nodeWidth = 248;
  const laneGap = 76;
  const rowGap = 12;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let sequence = 0;

  function bucket(items, key) {
    const result = new Map();
    for (const item of items) {
      const id = key(item);
      if (!result.has(id)) result.set(id,[]);
      result.get(id).push(item);
    }
    return result;
  }

  // Positions a tree with each parent centred on its open branch.
  function layoutTree(items, heights, direction = 1) {
    const children = bucket(items.filter(item => item.parent),item => item.parent);
    const sizes = new Map();
    for (const item of [...items].reverse()) {
      const branch = (children.get(item.key) || []).reduce((sum,child) => sum + sizes.get(child.key) + rowGap,-rowGap);
      sizes.set(item.key,Math.max(heights.get(item.key),branch));
    }
    const positions = new Map();
    const stack = items.filter(item => !item.parent).map(item => ({ item,top:-sizes.get(item.key) / 2 }));
    while (stack.length) {
      const { item,top } = stack.pop();
      const size = sizes.get(item.key);
      positions.set(item.key,{ x:direction * item.level * (nodeWidth + laneGap),y:top + (size - heights.get(item.key)) / 2 });
      const branch = children.get(item.key) || [];
      const total = branch.reduce((sum,child) => sum + sizes.get(child.key) + rowGap,-rowGap);
      let next = top + (size - total) / 2;
      for (const child of branch) {
        stack.push({ item:child,top:next });
        next += sizes.get(child.key) + rowGap;
      }
    }
    return positions;
  }

  // Waits for the next frame, because changing the layout inside the observer makes browsers report a loop error.
  function onResize(node, work) {
    let frame;
    new ResizeObserver(() => { cancelAnimationFrame(frame);frame = requestAnimationFrame(work); }).observe(node);
  }

  // Kinds have their own color in the outline, the map, the details and the exported diagrams.
  function kindTag(kind) {
    const tag = el('span',kind,'cm-kind');
    tag.dataset.kind = kind;
    return tag;
  }
  // A file shows why it has no symbols, or only some of them.
  const fileTag = record => record.omitted === 'binary' && /\.(?:png|jpe?g|gif|webp|avif|bmp|ico)$/i.test(record.path) ? 'image' : record.omitted || (record.coverage === 'partial' ? 'partial analysis' : 'file');

  // Draws a mind map that can be panned, zoomed and animated between two states.
  function createCanvas({ createItem, updateItem }) {
    const viewport = el('div',null,'cm-viewport');
    const chart = el('div',null,'cm-chart');
    chart.setAttribute('role','tree');
    chart.setAttribute('aria-label','Mind map');
    const lines = document.createElementNS('http://www.w3.org/2000/svg','svg');
    lines.setAttribute('aria-hidden','true');
    chart.append(lines);
    viewport.append(chart);
    const nodes = new Map();
    const leaving = new Map();
    let links = [];
    let scale = 1;
    let pan = { x:0,y:0 };
    let frame;
    let panFrame;

    const applyPan = () => { chart.style.transform = `translate(${pan.x}px,${pan.y}px) scale(${scale})`; };
    const bounds = () => {
      const all = [...nodes.values()];
      return { left:Math.min(...all.map(node => node.target.x)),right:Math.max(...all.map(node => node.target.x + nodeWidth)) + 26,
        top:Math.min(...all.map(node => node.target.y)),bottom:Math.max(...all.map(node => node.target.y + node.height)) };
    };
    function place(node) {
      node.element.style.transform = `translate(${node.x}px,${node.y}px)`;
      node.element.style.opacity = node.opacity;
    }
    function drawLines() {
      while (lines.childElementCount > links.length) lines.lastElementChild.remove();
      links.forEach((link,index) => {
        const path = lines.children[index] || lines.appendChild(document.createElementNS(lines.namespaceURI,'path'));
        const a = nodes.get(link.from), b = nodes.get(link.to);
        const forward = b.x >= a.x + nodeWidth;
        const backward = a.x >= b.x + nodeWidth;
        const x1 = a.x + (forward ? nodeWidth : 0);
        const x2 = b.x + (backward ? nodeWidth : 0);
        const y1 = a.y + a.height / 2, y2 = b.y + b.height / 2;
        const bend = forward || backward ? (x1 + x2) / 2 : Math.min(x1,x2) - 34;
        const tip = backward ? 6 : -6;
        path.setAttribute('d',`M${x1} ${y1}C${bend} ${y1} ${bend} ${y2} ${x2} ${y2}` +
          (link.arrow ? `M${x2 + tip} ${y2 - 4}L${x2} ${y2}L${x2 + tip} ${y2 + 4}` : ''));
        path.setAttribute('class',link.className);
        path.style.opacity = Math.min(a.opacity,b.opacity);
      });
    }
    function finish() {
      for (const node of nodes.values()) { Object.assign(node,node.target,{ opacity:1 });place(node); }
      for (const node of leaving.values()) node.element.remove();
      leaving.clear();
      drawLines();
    }
    function run(duration) {
      cancelAnimationFrame(frame);
      const moving = [...nodes.values(),...leaving.values()];
      if (!duration) { finish();return; }
      for (const node of moving) node.start = { x:node.x,y:node.y,opacity:node.opacity };
      const began = performance.now();
      const step = now => {
        const time = Math.min(1,Math.max(0,now - began) / duration);
        if (time === 1) { finish();return; }
        const eased = 1 - (1 - time) ** 3;
        for (const node of moving) {
          const gone = leaving.has(node.key);
          node.x = node.start.x + (node.target.x - node.start.x) * eased;
          node.y = node.start.y + (node.target.y - node.start.y) * eased;
          node.opacity = node.start.opacity + ((gone ? 0 : 1) - node.start.opacity) * eased;
          place(node);
        }
        drawLines();
        frame = requestAnimationFrame(step);
      };
      for (const node of moving) place(node);
      drawLines();
      frame = requestAnimationFrame(step);
    }

    function update(model, anchor) {
      const before = new Map([...nodes].map(([key,node]) => [key,{ x:node.x,y:node.y }]));
      const wanted = new Set(model.items.map(item => item.key));
      for (const [key,node] of nodes) {
        if (wanted.has(key)) continue;
        nodes.delete(key);
        node.element.inert = true;
        node.element.removeAttribute('data-cm-key');
        leaving.set(key,node);
      }
      for (const item of model.items) {
        let node = nodes.get(item.key);
        if (!node) {
          leaving.get(item.key)?.element.remove();
          leaving.delete(item.key);
          node = { key:item.key,element:createItem(item),opacity:0,fresh:true };
          nodes.set(item.key,node);
        }
        node.parent = item.parent;
        updateItem(node.element,item);
        chart.append(node.element);
      }
      const heights = new Map([...nodes].map(([key,node]) => [key,node.height = node.element.offsetHeight]));
      const targets = new Map();
      for (const direction of [-1,1]) {
        const side = model.items.filter(item => (item.direction || 1) === direction || !item.parent);
        for (const [key,position] of layoutTree(side,heights,direction)) targets.set(key,position);
      }
      let shift = { x:0,y:0 };
      if (before.has(anchor) && targets.has(anchor)) {
        const from = before.get(anchor), to = targets.get(anchor);
        shift = { x:to.x - from.x,y:to.y - from.y };
        pan = { x:pan.x - shift.x * scale,y:pan.y - shift.y * scale };
        applyPan();
      }
      for (const [key,node] of nodes) {
        node.target = targets.get(key);
        const origin = before.get(key) || before.get(node.parent);
        if (node.fresh || !before.has(key)) Object.assign(node,origin ? { x:origin.x + shift.x,y:origin.y + shift.y } : node.target);
        else { node.x += shift.x;node.y += shift.y; }
        node.fresh = false;
      }
      for (const node of leaving.values()) {
        node.x += shift.x;
        node.y += shift.y;
        let parent = node.parent;
        while (parent && !targets.has(parent)) parent = leaving.get(parent)?.parent;
        node.target = targets.get(parent) || { x:node.x,y:node.y };
      }
      links = model.links.filter(link => nodes.has(link.from) && nodes.has(link.to));
      const still = !before.size || reducedMotion.matches || document.hidden || nodes.size + leaving.size > 260;
      run(still ? 0 : 280);
      if (model.items.length) chart.setAttribute('aria-label',model.label);
    }

    function setLinks(next) {
      links = next.filter(link => nodes.has(link.from) && nodes.has(link.to));
      drawLines();
    }
    function moveTo(next, nextScale = scale) {
      cancelAnimationFrame(panFrame);
      const from = { ...pan },fromScale = scale;
      if (reducedMotion.matches || document.hidden) { pan = next;scale = nextScale;applyPan();return; }
      const began = performance.now();
      const step = now => {
        const time = Math.min(1,Math.max(0,now - began) / 240);
        const eased = 1 - (1 - time) ** 3;
        pan = { x:from.x + (next.x - from.x) * eased,y:from.y + (next.y - from.y) * eased };
        scale = fromScale + (nextScale - fromScale) * eased;
        applyPan();
        if (time < 1) panFrame = requestAnimationFrame(step);
      };
      panFrame = requestAnimationFrame(step);
    }
    function zoomBy(factor, point, animated = true) {
      const next = Math.max(0.15,Math.min(2,scale * factor));
      const at = point || { x:viewport.clientWidth / 2,y:viewport.clientHeight / 2 };
      const target = { x:at.x - (at.x - pan.x) * next / scale,y:at.y - (at.y - pan.y) * next / scale };
      if (animated) moveTo(target,next);
      else { cancelAnimationFrame(panFrame);pan = target;scale = next;applyPan(); }
    }
    function fit(minimum = 0.15, animated = true) {
      if (!nodes.size || !viewport.clientWidth) return;
      const area = bounds();
      const width = area.right - area.left, height = area.bottom - area.top;
      const next = Math.max(minimum,Math.min(1,(viewport.clientWidth - 48) / width,(viewport.clientHeight - 48) / height));
      const wide = width * next > viewport.clientWidth - 48;
      const target = { x:wide ? 24 - area.left * next : (viewport.clientWidth - width * next) / 2 - area.left * next,
        y:(viewport.clientHeight - height * next) / 2 - area.top * next };
      if (animated) moveTo(target,next);
      else { cancelAnimationFrame(panFrame);pan = target;scale = next;applyPan(); }
    }
    function reveal(key, centred = false, animated = true) {
      const node = nodes.get(key);
      if (!node || !viewport.clientWidth) return;
      const left = pan.x + node.target.x * scale, top = pan.y + node.target.y * scale;
      const width = nodeWidth * scale, height = node.height * scale;
      const next = { ...pan };
      if (centred) {
        next.x += viewport.clientWidth / 2 - left - width / 2;
        next.y += viewport.clientHeight / 2 - top - height / 2;
      } else {
        if (left < 24) next.x += 24 - left;
        else if (left + width > viewport.clientWidth - 40) next.x -= left + width - viewport.clientWidth + 40;
        if (top < 24) next.y += 24 - top;
        else if (top + height > viewport.clientHeight - 60) next.y -= top + height - viewport.clientHeight + 60;
      }
      if (next.x === pan.x && next.y === pan.y) return;
      if (animated) moveTo(next);
      else { cancelAnimationFrame(panFrame);pan = next;applyPan(); }
    }

    let drag;
    let dragged = false;
    viewport.addEventListener('pointerdown',event => {
      dragged = false;
      if (event.button !== 0 || event.target.closest('button')) return;
      cancelAnimationFrame(panFrame);
      drag = { id:event.pointerId,x:event.clientX - pan.x,y:event.clientY - pan.y,startX:event.clientX,startY:event.clientY };
    });
    viewport.addEventListener('pointermove',event => {
      if (drag?.id !== event.pointerId) return;
      if (!dragged && Math.hypot(event.clientX - drag.startX,event.clientY - drag.startY) < 5) return;
      if (!dragged) {
        dragged = true;
        viewport.setPointerCapture(event.pointerId);
        viewport.classList.add('cm-panning');
      }
      pan = { x:event.clientX - drag.x,y:event.clientY - drag.y };
      applyPan();
    });
    const release = () => { drag = undefined;viewport.classList.remove('cm-panning'); };
    viewport.addEventListener('pointerup',release);
    viewport.addEventListener('pointercancel',release);
    viewport.addEventListener('click',event => {
      if (!dragged) return;
      dragged = false;
      event.stopPropagation();
      event.preventDefault();
    },true);
    viewport.addEventListener('wheel',event => {
      const box = viewport.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        zoomBy(Math.exp(-event.deltaY / 240),{ x:event.clientX - box.left,y:event.clientY - box.top },false);
        return;
      }
      if (!nodes.size) return;
      const area = bounds();
      const limit = (value,low,high) => Math.max(Math.min(value,Math.max(low,high)),Math.min(low,high));
      const deltaX = event.shiftKey ? event.deltaY : event.deltaX, deltaY = event.shiftKey ? 0 : event.deltaY;
      const x = deltaX ? limit(pan.x - deltaX,24 - area.left * scale,viewport.clientWidth - 24 - area.right * scale) : pan.x;
      const y = deltaY ? limit(pan.y - deltaY,24 - area.top * scale,viewport.clientHeight - 24 - area.bottom * scale) : pan.y;
      if (Math.abs(x - pan.x) + Math.abs(y - pan.y) < 1) return;
      event.preventDefault();
      cancelAnimationFrame(panFrame);
      pan = { x,y };
      applyPan();
    },{ passive:false });

    return { viewport,update,setLinks,zoomBy,fit,reveal,
      position:key => nodes.get(key)?.target,
      clear() {
        cancelAnimationFrame(frame);
        cancelAnimationFrame(panFrame);
        for (const node of [...nodes.values(),...leaving.values()]) node.element.remove();
        nodes.clear();
        leaving.clear();
        links = [];
        lines.replaceChildren();
        scale = 1;
      } };
  }

  function mapHelp() {
    const keys = el('p');
    for (const [name,meaning] of [['↑ ↓','move'],['→','open'],['←','close'],['Enter','show details'],['Esc','close details']]) {
      keys.append(el('kbd',name),' ' + meaning + '   ');
    }
    return [el('h4','Outline and Mind Map'),
      el('p','Outline lists folders, files and symbols. Mind Map draws the same code as connected boxes. Switching keeps your selection.'),
      el('h4','Open and close branches'),
      el('p','Use the round arrow on an item to open or close its branch. The number shows how many items are inside. Select the name to see details.'),
      el('h4','Mind Map layouts'),
      el('p','Grouped by File shows the symbols in each file and how they connect.'),
      el('p','Focused Symbol puts one symbol in the middle, with callers on the left and calls on the right. If main calls loadData and loadData calls fetchPage, focus on loadData to see main on the left and fetchPage on the right.'),
      el('p','Entry-point Flow starts at an entry point and opens its calls one step at a time. A function that several others call is drawn once. The position does not show the order in which calls run.'),
      el('h4','Move around'),
      el('p','Drag the background to pan. Use the corner buttons, or Ctrl and the mouse wheel, to zoom.'),
      el('h4','Keyboard'),keys];
  }

  function mount(root, options = {}) {
    const instance = ++sequence;
    const state = { family:'Outline',layouts:{ Outline:'tree','Mind Map':'grouped' },query:'',selected:null,detail:false,
      entry:null,home:null,onlyFile:null,focusTrail:[],focusPosition:0,open:new Set(),beforeSearch:null,flowOpen:new Set(),focusOpen:new Set(),
      shown:new Map(),budget:400,match:-1 };
    let analysis, byId, byFile, inputByPath, incoming, outgoing, unknown, entries, parentOf, childrenOf, worker, generation = 0;
    let matches = [];
    let matched = new Set();
    let drawn = '';
    let current = { items:[],links:[] };
    let snapshotKey;
    let exportSnapshot;
    let displayTitle = '';
    let activePreview;
    let helpDialog;
    let activeKey = '';
    let analysisProblem = '';

    const toolbar = el('div',null,'cm-toolbar');
    const group = el('fieldset',null,'kit-segments');
    group.append(el('legend','View','cm-hidden'));
    const radios = new Map();
    for (const mode of Object.keys(families)) {
      const label = el('label');
      const radio = el('input');
      radio.type = 'radio';
      radio.name = 'cm-family-' + instance;
      radio.value = mode;
      radio.checked = mode === state.family;
      radio.addEventListener('change',() => { state.family = mode;changeView(); });
      radios.set(mode,radio);
      const text = el('span');
      text.append(icon(mode === 'Outline' ? 'list' : 'map'),mode);
      label.append(radio,text);
      group.append(label);
    }
    const layout = el('select',null,'kit-select cm-layout');
    layout.setAttribute('aria-label','Layout');
    layout.addEventListener('change',() => { state.layouts[state.family] = layout.value;changeView(); });
    const filter = el('label',null,'cm-filter kit-search');
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Search symbols and files';
    search.setAttribute('aria-label','Search symbols and files. Press Enter for the next match.');
    const matchCount = el('output',null,'cm-match-count');
    filter.append(icon('search'),search,matchCount);
    search.addEventListener('input',() => { setQuery(search.value);render();reportView(); });
    search.addEventListener('keydown',event => {
      if (event.key === 'Enter') { event.preventDefault();nextMatch(event.shiftKey ? -1 : 1); }
      if (event.key === 'Escape' && search.value) { event.preventDefault();event.stopPropagation();search.value = '';setQuery('');render();reportView(); }
    });
    const copySummary = copyButton('Copy map summary',summaryText);
    const full = iconButton('fullscreen','Full screen',toggleFullscreen);
    const help = iconButton('help','How maps work',event => {
      if (!helpDialog) { helpDialog = infoDialog('How maps work',mapHelp());root.append(helpDialog); }
      openDialog(helpDialog,event.currentTarget);
    });
    const tools = el('div',null,'cm-tools');
    const outlineTools = el('div',null,'cm-outline-tools');
    outlineTools.append(iconButton('expandAll','Open all branches',() => setAll(true)),iconButton('collapseAll','Close all branches',() => setAll(false)));
    tools.append(outlineTools,copySummary,...(options.actions || []),full,help);
    toolbar.append(group,layout,filter,tools);
    toolbar.hidden = true;

    const status = el('p',null,'cm-status');
    status.setAttribute('role','status');
    const context = el('div',null,'cm-context');
    const body = el('div',null,'cm-body');
    const view = el('div',null,'cm-content');
    const outlineView = el('div',null,'cm-outline');
    outlineView.setAttribute('role','tree');
    outlineView.setAttribute('aria-label','Source tree');
    const more = button('Show more',() => { state.budget += 400;render(); });
    more.classList.add('cm-more');
    const empty = el('p',null,'cm-empty');
    const canvas = createCanvas({ createItem,updateItem });
    const mapView = el('div',null,'cm-map');
    const cluster = el('div',null,'cm-cluster');
    const openAll = iconButton('expandAll','Open all branches',() => setAll(true));
    const closeAll = iconButton('collapseAll','Close all branches',() => setAll(false));
    cluster.append(openAll,closeAll,iconButton('zoomIn','Zoom in',() => canvas.zoomBy(1.25)),
      iconButton('zoomOut','Zoom out',() => canvas.zoomBy(0.8)),iconButton('fit','Fit map to view',() => canvas.fit()));
    cluster.setAttribute('role','group');
    cluster.setAttribute('aria-label','Map controls');
    mapView.append(canvas.viewport,cluster);
    const outlinePanel = el('div',null,'cm-outline-panel');
    outlinePanel.append(outlineView,more);
    view.append(empty,outlinePanel,mapView);
    const rail = el('aside',null,'cm-rail');
    rail.setAttribute('aria-label','Symbol details');
    const dialog = el('dialog',null,'kit-dialog cm-detail-dialog');
    dialog.setAttribute('aria-labelledby','cm-detail-' + instance);
    dialog.addEventListener('click',event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close',() => {
      if (!narrow() || !analysis || !state.detail) return;
      state.detail = false;
      focusItem();
      reportView();
    });
    body.append(view,rail,createSplitter());
    root.classList.add('cm-workspace');
    root.append(toolbar,status,context,body,dialog);

    const narrow = () => root.clientWidth < 690;
    let previouslyNarrow = narrow();
    onResize(root,() => {
      if (!root.clientWidth || previouslyNarrow === narrow()) return;
      previouslyNarrow = narrow();
      if (analysis) renderDetail();
    });

    // The details panel narrows the canvas while it slides in, so keep the selected box in sight.
    onResize(canvas.viewport,() => { if (analysis && state.detail) canvas.reveal(selectedKey(),false,false); });

    // Resizes the details panel by dragging, or with the arrow keys. Outline and Mind Map each remember their width.
    const panelKey = () => 'claspui-map-panel-' + state.family;
    function showPanelWidth(width) {
      if (width) body.style.setProperty('--cm-rail-width',Math.round(width) + 'px');
      else body.style.removeProperty('--cm-rail-width');
    }
    function restorePanelWidth() {
      try { showPanelWidth(Number(localStorage.getItem(panelKey()))); } catch {}
    }
    function createSplitter() {
      const splitter = el('div',null,'cm-splitter');
      splitter.tabIndex = 0;
      splitter.setAttribute('role','separator');
      splitter.setAttribute('aria-orientation','vertical');
      splitter.setAttribute('aria-label','Resize details');
      splitter.title = 'Drag to resize, double-click to reset';
      const resize = width => {
        const largest = Math.max(240,body.clientWidth - 280);
        const next = Math.max(240,Math.min(largest,width));
        showPanelWidth(next);
        splitter.setAttribute('aria-valuemin','240');
        splitter.setAttribute('aria-valuemax',String(Math.round(largest)));
        splitter.setAttribute('aria-valuenow',String(Math.round(next)));
      };
      const remember = () => { try { localStorage.setItem(panelKey(),parseInt(body.style.getPropertyValue('--cm-rail-width'),10) || ''); } catch {} };
      splitter.addEventListener('pointerdown',event => {
        if (event.button !== 0) return;
        event.preventDefault();
        splitter.setPointerCapture(event.pointerId);
        body.classList.add('cm-resizing');
      });
      splitter.addEventListener('pointermove',event => {
        if (splitter.hasPointerCapture(event.pointerId)) resize(body.getBoundingClientRect().right - event.clientX + 6);
      });
      splitter.addEventListener('lostpointercapture',() => { body.classList.remove('cm-resizing');remember(); });
      splitter.addEventListener('dblclick',() => { showPanelWidth();remember(); });
      splitter.addEventListener('keydown',event => {
        const step = { ArrowLeft:24,ArrowRight:-24 }[event.key];
        if (!step) return;
        event.preventDefault();
        resize(rail.offsetWidth + step);
        remember();
      });
      return splitter;
    }

    const currentLayout = () => state.layouts[state.family];
    const nodeName = id => byId.get(id)?.name || id;
    const sourceLine = node => node.file ? node.file + (node.line ? ':' + node.line : '') : '';
    const openSet = () => currentLayout() === 'flow' ? state.flowOpen : currentLayout() === 'focused' ? state.focusOpen : state.open;
    const plural = (count,word) => count + ' ' + word + (count === 1 ? '' : 's');

    function reportView() {
      options.onView?.({ family:state.family,layouts:{ ...state.layouts },query:state.query,selected:state.selected,entry:state.entry,
        focus:state.focusTrail[state.focusPosition],detail:state.detail });
    }

    function updateFullscreen() {
      const active = document.fullscreenElement === root || root.classList.contains('cm-canvas-expanded');
      setHint(full,active ? 'Exit full screen' : 'Full screen');
      full.replaceChildren(icon(active ? 'exitFullscreen' : 'fullscreen'));
    }
    async function toggleFullscreen() {
      if (document.fullscreenElement === root) await document.exitFullscreen();
      else if (root.classList.contains('cm-canvas-expanded')) root.classList.remove('cm-canvas-expanded');
      else {
        try {
          if (!document.fullscreenEnabled || !root.requestFullscreen) throw new Error('Full screen unavailable');
          await root.requestFullscreen();
        } catch { root.classList.add('cm-canvas-expanded'); }
      }
      updateFullscreen();
    }
    document.addEventListener('fullscreenchange',updateFullscreen);
    root.addEventListener('keydown',event => {
      if (event.key !== 'Escape' || event.defaultPrevented || dialog.open) return;
      if (state.detail && !narrow()) { event.preventDefault();closeDetail(); }
      else if (root.classList.contains('cm-canvas-expanded')) { event.preventDefault();void toggleFullscreen(); }
    });

    function summaryText() {
      const record = byId.get(state.selected);
      return ['Code map: ' + (displayTitle || 'Untitled project'),
        exportSnapshot.scope ? 'Scope: ' + exportSnapshot.scope : 'Scope: Entire snapshot','Coverage: ' + coverageText(),
        record && 'Selected: ' + [record.name,record.kind,sourceLine(record)].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
    }
    function coverageText() {
      const count = analysis.files.filter(file => file.coverage !== 'inventory').length;
      const partial = analysis.files.some(file => file.coverage === 'partial');
      return count + ' of ' + analysis.files.length + ' files analyzed · ' + analysis.symbols.length + ' symbols · ' +
        analysis.unresolvedCount + ' unresolved' + (partial || analysis.limited ? ' · Partial coverage' : '');
    }

    // Folders and files share one tree, so Source Tree and Grouped by File keep the same branches open.
    function buildContainment() {
      byId.set(projectId,{ id:projectId,name:displayTitle || 'Project',kind:'project',path:'' });
      childrenOf = new Map([['',[]]]);
      parentOf = new Map();
      const add = (parent,id) => {
        if (!childrenOf.has(parent)) childrenOf.set(parent,[]);
        childrenOf.get(parent).push(id);
        parentOf.set(id,parent);
      };
      for (const file of analysis.files) {
        let parent = '';
        for (const part of file.path.split('/').slice(0,-1)) {
          const path = (parent ? parent.slice(4) : '') + part + '/';
          const id = 'dir:' + path;
          if (!byId.has(id)) { byId.set(id,{ id,name:part,kind:'folder',path });add(parent,id); }
          parent = id;
        }
        add(parent,file.id);
        for (const id of file.symbols) add(byId.has(byId.get(id).parent) ? byId.get(id).parent : file.id,id);
      }
      for (const [id,items] of childrenOf) if (!id || id.startsWith('dir:')) {
        items.sort((a,b) => Number(b.startsWith('dir:')) - Number(a.startsWith('dir:')));
      }
    }
    function pathTo(id) {
      const path = [];
      for (let parent = parentOf.get(id); parent; parent = parentOf.get(parent)) path.unshift(parent);
      return path;
    }

    // The project itself works like a folder that holds every file.
    const isFolder = record => record?.kind === 'folder' || record?.kind === 'project';
    const filesIn = folder => analysis.files.filter(file => file.path.startsWith(folder.path));
    function relationsOf(id) {
      const record = byId.get(id);
      if (record?.kind !== 'file' && !isFolder(record)) return { in:incoming.get(id) || [],out:outgoing.get(id) || [] };
      const files = record.kind === 'file' ? [record] : filesIn(record);
      const inside = new Set(files.flatMap(file => [file.id,...file.symbols]));
      return { in:[...inside].flatMap(item => incoming.get(item) || []).filter(edge => !inside.has(edge.from)),
        out:[...inside].flatMap(item => outgoing.get(item) || []).filter(edge => !inside.has(edge.to)) };
    }
    const uniqueEdges = (edges,id) => [...new Map(edges.filter(edge => edge.to !== id).map(edge => [edge.to,edge])).values()];
    const callsOf = id => uniqueEdges((outgoing.get(id) || []).filter(edge => executionLabels.has(edge.label)),id);
    const callersOf = id => new Set((incoming.get(id) || []).filter(edge => executionLabels.has(edge.label) && edge.from !== id).map(edge => edge.from));
    const referencesOf = id => uniqueEdges(relationsOf(id).out.map(edge => ({ ...edge,from:id })),id);
    const referencedBy = id => uniqueEdges(relationsOf(id).in.map(edge => ({ ...edge,from:id,to:edge.from })),id);
    const containedIn = id => {
      const ids = id === projectId ? analysis.files.filter(file => state.onlyFile ? file.id === state.onlyFile : !state.query || keptBySearch(file.id)).map(file => file.id) :
        (childrenOf.get(id) || []).filter(child => !state.query || keptBySearch(child) || matched.has(id));
      return ids.map(to => ({ from:id,to,label:'contains',confidence:'extracted' }));
    };

    let kept = new Set();
    const keptBySearch = id => kept.has(id);
    function setQuery(text) {
      const query = text.trim().toLowerCase();
      if (query && !state.query) state.beforeSearch = new Set(state.open);
      if (!query && state.beforeSearch) { state.open = state.beforeSearch;state.beforeSearch = null; }
      state.query = query;
      state.match = -1;
      state.budget = 400;
      const rank = record => {
        const name = record.name.toLowerCase();
        const symbol = record.kind !== 'file' && record.kind !== 'folder';
        if (name.includes(query)) return (symbol ? 0 : 3) + (name === query ? 0 : name.startsWith(query) ? 1 : 2);
        return [record.path,record.kind].some(value => value?.toLowerCase().includes(query)) ? 6 : 9;
      };
      matches = query ? [...analysis.symbols,...analysis.files,...analysis.externals].map(record => [rank(record),record.id])
        .filter(([score]) => score < 9).sort((a,b) => a[0] - b[0]).map(([,id]) => id) : [];
      matched = new Set(matches);
      kept = new Set();
      if (query) {
        state.open = new Set(state.beforeSearch);
        for (const id of matches) {
          kept.add(id);
          for (const parent of pathTo(id)) { kept.add(parent);state.open.add(parent); }
        }
      }
      updateMatchCount();
    }
    function updateMatchCount() {
      matchCount.textContent = !state.query ? '' : !matches.length ? 'No matches' :
        (state.match < 0 ? '' : state.match + 1 + ' of ') + matches.length;
    }
    function nextMatch(step) {
      if (!matches.length) return;
      if (state.family === 'Mind Map' && currentLayout() === 'flow') {
        const reachable = flowPaths();
        const next = [...matches.keys()].map(offset => (state.match + step * (offset + 1) + matches.length * 2) % matches.length)
          .find(index => reachable.has(matches[index]));
        if (next === undefined) { matchCount.textContent = 'Not in this flow';return; }
        state.match = next;
      } else state.match = (state.match + step + matches.length) % matches.length;
      const id = matches[state.match];
      state.selected = id;
      if (state.family === 'Mind Map' && currentLayout() === 'focused') moveFocus(state,id);
      openPath(id);
      updateMatchCount();
      render();
      scrollToSelected(true);
      reportView();
    }

    function flowPaths() {
      const paths = new Map([[state.entry,null]]);
      for (const id of paths.keys()) for (const edge of callsOf(id)) if (!paths.has(edge.to)) paths.set(edge.to,id);
      return paths;
    }
    function openPath(id) {
      if (state.family === 'Outline' || currentLayout() === 'grouped') {
        for (const parent of pathTo(id)) state.open.add(parent);
        if (state.onlyFile && byId.get(id)?.file !== byId.get(state.onlyFile)?.file) state.onlyFile = null;
      } else if (currentLayout() === 'flow') {
        const paths = flowPaths();
        for (let parent = paths.get(id); parent; parent = paths.get(parent)) state.flowOpen.add(parent);
      }
    }

    // Turns the open branches into boxes and lines. Long lists stay short until someone asks for more.
    function branchModel(start, edgesOf, isOpen, { side = '',direction = 1,labels = null } = {}) {
      const cache = new Map();
      const limited = id => {
        if (cache.has(id)) return cache.get(id);
        const all = edgesOf(id);
        const limit = state.shown.get(side + id) || 24;
        const edges = all.length > limit + 1 ? [...all.slice(0,limit),{ from:id,to:'more:' + id,label:all[0].label }] : all;
        const entry = { edges,count:all.length };
        cache.set(id,entry);
        return entry;
      };
      const flow = buildFlow(start,{ get:id => id.startsWith('more:') ? [] : limited(id).edges },
        { depth:Infinity,limit:Infinity,collapsed:{ has:id => !isOpen(id) },labels });
      const key = id => id === start ? id : side + id;
      const parents = new Map();
      for (const link of flow.links) if (link.toLane === link.fromLane + 1 && !parents.has(link.to)) parents.set(link.to,link);
      const items = flow.layers.flatMap((ids,level) => ids.map(id => {
        const hidden = id.startsWith('more:') ? edgesOf(id.slice(5)).length - limited(id.slice(5)).edges.length + 1 : 0;
        return { key:key(id),id,level,side,direction,parent:level ? key(parents.get(id).from) : undefined,more:hidden,
          count:hidden ? 0 : limited(id).count,open:isOpen(id) };
      }));
      const links = flow.links.filter(link => !link.to.startsWith('more:')).map(link => ({ from:key(link.from),to:key(link.to),edge:link,
        main:parents.get(link.to) === link }));
      return { items,links };
    }

    function groupedModel() {
      const { items,links } = branchModel(projectId,containedIn,id => id === projectId || state.open.has(id));
      for (const link of links) link.contains = true;
      const visible = new Set(items.map(item => item.id));
      const shown = id => {
        let target = id;
        while (target && !visible.has(target)) target = parentOf.get(target);
        return target;
      };
      const seen = new Set();
      for (const edge of analysis.edges) {
        const from = shown(edge.from), to = shown(edge.to);
        if (!from || !to || from === to || parentOf.get(to) === from || parentOf.get(from) === to || seen.has(from + '\0' + to)) continue;
        seen.add(from + '\0' + to);
        links.push({ from,to,edge:{ ...edge,from,to },main:false,arrow:true });
        if (seen.size >= 120) break;
      }
      return { items,links,limited:seen.size >= 120,label:'Files and symbols' };
    }
    function focusedModel() {
      const center = moveFocus(state,state.focusTrail.length ? undefined : state.selected && !isFolder(byId.get(state.selected)) ? state.selected :
        entries[0]?.id || analysis.symbols[0]?.id || analysis.files[0]?.id);
      if (!center) return { items:[],links:[],label:'' };
      const right = branchModel(center,referencesOf,id => id === center || state.focusOpen.has('out:' + id),{ side:'out:' });
      const left = branchModel(center,referencedBy,id => id === center || state.focusOpen.has('in:' + id),{ side:'in:',direction:-1 });
      const links = [...right.links.map(link => ({ ...link,arrow:true })),
        ...left.links.map(link => ({ ...link,from:link.to,to:link.from,edge:{ ...link.edge,from:link.edge.to,to:link.edge.from },arrow:true }))];
      right.items[0].count = 0;
      return { items:[...right.items,...left.items.slice(1)],links,center,label:'Callers and calls of ' + nodeName(center) };
    }
    function flowModel() {
      if (!state.entry) return { items:[],links:[],label:'' };
      const { items,links } = branchModel(state.entry,callsOf,id => state.flowOpen.has(id));
      return { items,links:links.map(link => ({ ...link,arrow:true })),label:'Calls from ' + nodeName(state.entry) };
    }

    function outlineRows() {
      const rows = [];
      const walk = (ids,level) => {
        for (const id of ids) {
          if (state.query && !keptBySearch(id) && !matched.has(parentOf.get(id))) continue;
          const children = childrenOf.get(id) || [];
          const open = state.open.has(id);
          rows.push({ key:id,id,level,count:children.length,open });
          if (children.length && open) walk(children,level + 1);
        }
      };
      walk(childrenOf.get(''),0);
      return rows;
    }

    function itemText(item) {
      const record = byId.get(item.id);
      if (item.id === projectId) return [record.name,plural(analysis.files.length,'file')];
      if (record.kind === 'folder') return [record.name,''];
      if (record.kind === 'file') {
        const outline = state.family === 'Outline';
        const folder = record.path.split('/').slice(0,-1).join('/');
        return [record.name,outline ? '' : folder,fileTag(record)];
      }
      const others = state.family === 'Mind Map' && currentLayout() === 'flow' && item.level ? callersOf(item.id).size - 1 : 0;
      const place = state.family === 'Outline' || currentLayout() === 'grouped' ? record.line && 'line ' + record.line : sourceLine(record);
      return [record.name,[place,others > 0 && 'also called by ' + others].filter(Boolean).join(' · '),record.kind];
    }
    function branchHint(item) {
      const word = currentLayout() === 'flow' ? 'call' : currentLayout() === 'focused' ? (item.side === 'in:' ? 'caller' : 'call') : 'item';
      return (item.open ? 'Close ' : 'Open ') + plural(item.count,word);
    }
    function createItem(item) {
      const node = el('div',null,'cm-item');
      node.dataset.cmKey = item.key;
      node.dataset.cmNode = item.id;
      if (item.more) {
        node.classList.add('cm-item-more');
        node.append(el('span',null,'cm-item-name'));
      } else {
        const kind = byId.get(item.id)?.kind;
        const text = el('span',null,'cm-item-text');
        text.append(el('span',null,'cm-item-name'),el('small'));
        const toggle = el('button',null,'cm-toggle');
        toggle.type = 'button';
        toggle.tabIndex = -1;
        toggle.setAttribute('aria-hidden','true');
        toggle.append(el('span',null,'cm-toggle-count'),icon('chevron'));
        const symbol = kind === 'folder' ? 'folder' : kind === 'file' ? 'file' : '';
        node.append(...(state.family === 'Outline' ? [toggle] : []),...(symbol ? [icon(symbol)] : []),text,...(state.family === 'Outline' ? [] : [toggle]));
      }
      node.setAttribute('role','treeitem');
      return node;
    }
    // Long names may only wrap between words, such as getUser|Property or save_|settings.
    function setName(target, name) {
      if (target.textContent === name) return;
      target.replaceChildren(...name.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[_.\-/])/).flatMap((part,index) => index ? [el('wbr'),part] : [part]));
    }
    function updateItem(node, item) {
      node.item = item;
      node.setAttribute('aria-level',item.level + 1);
      node.classList.toggle('cm-item-root',!item.level && state.family === 'Mind Map');
      node.classList.toggle('cm-item-left',item.direction === -1);
      if (item.more) { node.querySelector('.cm-item-name').textContent = 'Show ' + item.more + ' more';return; }
      const [name,meta,kind] = itemText(item);
      setName(node.querySelector('.cm-item-name'),name);
      node.querySelector('small').replaceChildren(...(kind ? [kindTag(kind)] : []),...(meta ? [el('span',meta)] : []));
      const toggle = node.querySelector('.cm-toggle');
      const fixed = !item.count || item.id === projectId;
      toggle.classList.toggle('cm-toggle-empty',fixed);
      if (fixed) node.removeAttribute('aria-expanded');
      else {
        node.setAttribute('aria-expanded',String(item.open));
        toggle.dataset.hint = branchHint(item);
        toggle.firstElementChild.textContent = item.open ? '' : item.count;
      }
      markItem(node);
    }
    function markItem(node) {
      const { item } = node;
      node.setAttribute('aria-selected',String(item.id === state.selected));
      node.classList.toggle('cm-item-match',Boolean(state.query && matched.has(item.id)));
      node.classList.toggle('cm-item-dim',Boolean(state.query && state.family === 'Mind Map' && matches.length && !matched.has(item.id) && item.id !== projectId));
      node.tabIndex = item.key === activeKey ? 0 : -1;
    }

    const treeRoot = () => state.family === 'Outline' ? outlineView : canvas.viewport;
    const itemNodes = () => [...treeRoot().querySelectorAll('[data-cm-key]')];
    const nodeFor = key => treeRoot().querySelector('[data-cm-key="' + CSS.escape(key || '') + '"]');
    const selectedKey = () => current.items.find(item => item.id === state.selected)?.key;

    function markAll() {
      if (!current.items.some(item => item.key === activeKey)) activeKey = selectedKey() || current.items[0]?.key || '';
      for (const node of itemNodes()) if (node.item) markItem(node);
      if (state.family === 'Mind Map') canvas.setLinks(styleLinks(current.links));
    }
    function styleLinks(links) {
      return links.map(link => {
        const active = link.edge.from === state.selected || link.edge.to === state.selected;
        return { ...link,className:[link.contains && 'cm-line-contains',!link.main && !link.contains && 'cm-line-extra',
          link.edge.confidence === 'inferred' && 'cm-inferred',active && !link.contains && 'cm-line-active'].filter(Boolean).join(' ') };
      });
    }

    function renderOutline() {
      const rows = outlineRows();
      const visible = rows.slice(0,state.budget);
      const existing = new Map(itemNodes().map(node => [node.dataset.cmKey,node]));
      const animated = existing.size && !reducedMotion.matches && !document.hidden && visible.length <= 400;
      const before = animated ? new Map([...existing].map(([key,node]) => [key,node.offsetTop])) : null;
      const nodes = visible.map(item => {
        const node = existing.get(item.key) || createItem(item);
        node.style.setProperty('--cm-level',item.level);
        updateItem(node,item);
        return node;
      });
      // Rows that stay are never taken out of the page, because that would reset the scroll position and the focus.
      const kept = new Set(nodes);
      for (const node of [...outlineView.children]) if (!kept.has(node)) node.remove();
      let next = outlineView.firstElementChild;
      for (const node of nodes) {
        if (node === next) next = next.nextElementSibling;
        else outlineView.insertBefore(node,next);
      }
      if (animated) {
        const timing = { duration:220,easing:'cubic-bezier(.2,.8,.2,1)' };
        const tops = nodes.map(node => node.offsetTop);
        nodes.forEach((node,index) => {
          const top = before.get(node.dataset.cmKey);
          if (top === undefined) node.animate([{ opacity:0,transform:'translateY(-10px)' },{ opacity:1,transform:'none' }],timing);
          else if (top !== tops[index]) node.animate([{ transform:`translateY(${top - tops[index]}px)` },{ transform:'none' }],timing);
        });
      }
      more.hidden = rows.length <= visible.length;
      more.querySelector('span').textContent = 'Show more (' + visible.length + ' of ' + rows.length + ')';
      current = { items:visible,links:[] };
    }

    function renderContext() {
      const name = currentLayout();
      const map = state.family === 'Mind Map';
      const parts = [];
      if (map && name === 'flow' && state.entry) {
        const picker = combobox({ label:'Starting point',onSelect:item => changeEntry(item.value) });
        const ids = [...new Set([...entries.map(entry => entry.id),...(state.selected && callsOf(state.selected).length ? [state.selected] : []),state.entry])];
        picker.setItems(ids.map(id => ({ value:id,label:nodeName(id),hint:sourceLine(byId.get(id)) })));
        picker.setValue({ value:state.entry,label:nodeName(state.entry) });
        parts.push(picker.root);
        if (state.entry !== state.home) parts.push(button('Back to ' + nodeName(state.home),() => changeEntry(state.home),{ icon:'back' }));
      }
      if (map && name === 'grouped' && state.onlyFile) {
        parts.push(el('span','Showing only ' + nodeName(state.onlyFile)),button('Show all files',() => { state.onlyFile = null;render();canvas.fit(0.5); },{ icon:'back' }));
      }
      if (map && name === 'focused') {
        const back = iconButton('back','Previous symbol',() => changeFocus(undefined,-1));
        const forward = iconButton('forward','Next symbol',() => changeFocus(undefined,1));
        back.disabled = state.focusPosition === 0;
        forward.disabled = state.focusPosition >= state.focusTrail.length - 1;
        parts.push(back,forward,el('span','Callers','cm-side'),el('strong',nodeName(current.center)),el('span','Calls','cm-side'));
      }
      context.replaceChildren(...parts);
      context.hidden = !parts.length;
    }

    function render(anchor) {
      if (!analysis) return;
      const map = state.family === 'Mind Map';
      if (layout.dataset.family !== state.family) {
        layout.replaceChildren(...families[state.family].map(([value,label]) => new Option(label,value)));
        layout.dataset.family = state.family;
        restorePanelWidth();
        layout.hidden = layout.options.length < 2;
      }
      layout.value = currentLayout();
      for (const [name,radio] of radios) radio.checked = name === state.family;
      outlinePanel.hidden = outlineTools.hidden = map;
      mapView.hidden = !map;
      const signature = [state.family,currentLayout(),map && currentLayout() === 'flow' ? state.entry : '',map && currentLayout() === 'focused' ? state.focusTrail[state.focusPosition] : ''].join('\0');
      const changed = signature !== drawn;
      if (map) {
        current = currentLayout() === 'grouped' ? groupedModel() : currentLayout() === 'focused' ? focusedModel() : flowModel();
        if (changed) canvas.clear();
        canvas.update({ ...current,links:styleLinks(current.links) },anchor);
        if (changed) canvas.fit(0.55,false);
      } else renderOutline();
      showStatus();
      drawn = [state.family,currentLayout(),map && currentLayout() === 'flow' ? state.entry : '',map && currentLayout() === 'focused' ? state.focusTrail[state.focusPosition] : ''].join('\0');
      const searchedEmpty = state.query && !matches.length;
      empty.hidden = Boolean(current.items.length) && !searchedEmpty;
      empty.textContent = searchedEmpty ? 'Nothing matches “' + search.value.trim() + '”.' : 'There is nothing to show in this snapshot.';
      openAll.disabled = closeAll.disabled = !current.items.some(item => item.count && item.id !== projectId);
      renderContext();
      markAll();
      renderDetail();
    }
    function showStatus() {
      const count = current.links.filter(link => !link.contains).length;
      const text = (analysisProblem || coverageText()) + (state.family === 'Mind Map' ? ' · ' + (current.limited ? 'First ' : '') + plural(count,'connection') + ' in this view' : '');
      if (status.textContent !== text) status.textContent = text;
    }

    function changeView() {
      if (state.selected) openPath(state.selected);
      render();
      scrollToSelected();
      if (body.getBoundingClientRect().bottom > innerHeight) root.scrollIntoView({ block:'start',behavior:reducedMotion.matches ? 'auto' : 'smooth' });
      reportView();
    }
    function scrollToSelected(centred = false) {
      const key = selectedKey();
      if (!key) return;
      activeKey = key;
      markAll();
      if (state.family === 'Mind Map') canvas.reveal(key,centred);
      else nodeFor(key)?.scrollIntoView({ block:'nearest',behavior:reducedMotion.matches ? 'auto' : 'smooth' });
    }
    function focusItem(key = selectedKey() || activeKey) {
      const node = nodeFor(key);
      if (!node) { search.focus({ preventScroll:true });return; }
      activeKey = key;
      markAll();
      node.focus({ preventScroll:true });
      if (state.family === 'Mind Map') canvas.reveal(key);
      else node.scrollIntoView({ block:'nearest' });
    }

    function toggleBranch(item) {
      const set = openSet();
      const id = currentLayout() === 'focused' && state.family === 'Mind Map' ? item.side + item.id : item.id;
      if (set.has(id)) set.delete(id);
      else set.add(id);
      activeKey = item.key;
      render(item.key);
      nodeFor(item.key)?.focus({ preventScroll:true });
      const branch = current.items.filter(other => other.parent === item.key);
      if (branch.length) canvas.reveal(branch[Math.floor(branch.length / 2)].key);
    }
    function setAll(open) {
      const map = state.family === 'Mind Map';
      if (map && currentLayout() === 'flow') {
        state.flowOpen = new Set(open ? [...flowPaths().keys()].slice(0,200) : []);
      } else if (map && currentLayout() === 'focused') {
        if (open) for (const item of current.items) { if (item.count && item.level) state.focusOpen.add(item.side + item.id); }
        else state.focusOpen.clear();
      } else {
        state.open = new Set(open ? [...childrenOf.keys()].filter(Boolean) : []);
      }
      render(map ? current.items[0]?.key : undefined);
      if (map) canvas.fit(open ? 0.3 : 0.55);
      announce(open ? 'All branches opened.' : 'All branches closed.');
    }

    function select(id) {
      state.selected = id;
      state.detail = true;
      render();
      if (state.family === 'Mind Map' && !narrow()) canvas.reveal(selectedKey());
      reportView();
    }
    function activate(item) {
      if (item.more) {
        const parent = item.id.slice(5);
        state.shown.set(item.side + parent,(state.shown.get(item.side + parent) || 24) + 48);
        const next = item.key;
        render(item.parent);
        focusItem(nodeFor(next) ? next : item.parent);
        return;
      }
      activeKey = item.key;
      if (byId.get(item.id)?.kind === 'folder') {
        const shown = state.detail && state.selected === item.id;
        if (shown || !item.open) toggleBranch(item);
        if (shown) return;
      }
      select(item.id);
    }
    function activateAndFocus(item) {
      activate(item);
      nodeFor(item.key)?.focus({ preventScroll:true });
    }
    function onTreeClick(event) {
      const node = event.target.closest('[data-cm-key]');
      if (!node) return;
      if (event.target.closest('.cm-toggle:not(.cm-toggle-empty)')) toggleBranch(node.item);
      else activateAndFocus(node.item);
    }
    function neighbour(item, step) {
      if (state.family === 'Outline') return current.items[current.items.indexOf(current.items.find(other => other.key === item.key)) + step]?.key;
      const at = canvas.position(item.key);
      return current.items.map(other => [other.key,canvas.position(other.key)]).filter(([,position]) => position.x === at.x && (position.y - at.y) * step > 0)
        .sort((a,b) => (a[1].y - b[1].y) * step)[0]?.[0];
    }
    function onTreeKey(event) {
      const node = event.target.closest('[data-cm-key]');
      if (!node || event.ctrlKey || event.metaKey || event.altKey) return;
      const { item } = node;
      const forward = item.direction === -1 ? 'ArrowLeft' : 'ArrowRight';
      const backward = item.direction === -1 ? 'ArrowRight' : 'ArrowLeft';
      const branch = item.count && item.id !== projectId;
      let target;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') target = neighbour(item,event.key === 'ArrowDown' ? 1 : -1);
      else if (event.key === 'Home') target = current.items[0].key;
      else if (event.key === 'End') target = current.items.at(-1).key;
      else if (event.key === forward) {
        if (branch && !item.open) { event.preventDefault();toggleBranch(item);return; }
        target = state.family === 'Outline' ? branch && neighbour(item,1) : current.items.find(other => other.parent === item.key)?.key;
      } else if (event.key === backward) {
        if (!item.level && currentLayout() === 'focused') target = current.items.find(other => other.direction === -1)?.key;
        else if (branch && item.open) { event.preventDefault();toggleBranch(item);return; }
        else target = state.family === 'Outline' ? current.items.slice(0,current.items.findIndex(other => other.key === item.key)).findLast(other => other.level < item.level)?.key : item.parent;
      } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault();activateAndFocus(item);return; }
      else return;
      event.preventDefault();
      if (target) focusItem(target);
    }
    for (const tree of [outlineView,canvas.viewport]) {
      tree.addEventListener('click',onTreeClick);
      tree.addEventListener('keydown',onTreeKey);
    }

    function changeFocus(target, offset = 0) {
      const anchor = moveFocus(state,target,offset);
      if (!anchor) return;
      state.selected = anchor;
      state.focusOpen.clear();
      render();
      reportView();
      focusItem(anchor);
    }
    function changeEntry(id) {
      state.entry = id;
      state.flowOpen.add(id);
      render();
      reportView();
    }
    function closeDetail() {
      if (dialog.open) { dialog.close();return; }
      state.detail = false;
      renderDetail();
      focusItem();
      reportView();
    }

    function openLink(url) {
      if (!url) return;
      if (options.openUrl) options.openUrl(url);
      else window.open(url,'_blank','noopener');
    }

    function relationSection(title, items, incomingItems) {
      const details = el('details');
      details.open = Boolean(items.length && items.length <= 8);
      details.append(el('summary',title + ' (' + items.length + ')'));
      const list = el('ul',null,'cm-relations');
      for (const item of items.slice(0,50)) {
        const id = incomingItems ? item.from : item.to;
        const row = el('li');
        const control = el('button',null,'cm-relation');
        control.type = 'button';
        control.append(el('span',nodeName(id)),el('small',[item.label,item.confidence,item.file + ':' + item.line].join(' · ')));
        control.addEventListener('click',() => {
          state.selected = id;
          openPath(id);
          render();
          scrollToSelected();
          (narrow() ? dialog : rail).querySelector('[data-cm-close]').focus({ preventScroll:true });
          reportView();
        });
        row.append(control);
        list.append(row);
      }
      if (items.length > 50) list.append(el('li','Showing the first 50 connections.'));
      details.append(list);
      return details;
    }

    function imagePreview(path, name) {
      const frame = el('figure',null,'cm-image-preview');
      const status = el('figcaption','Loading image…');
      status.setAttribute('role','status');
      frame.append(status);
      if (activePreview?.path !== path) {
        activePreview = { path, request:Promise.resolve().then(() => options.previewImage(path,snapshotKey)) };
      }
      activePreview.request.then(({ type,base64 }) => {
        if (!frame.isConnected) return;
        const image = el('img');
        image.alt = name;
        image.decoding = 'async';
        image.addEventListener('load', () => { status.hidden = true; }, { once:true });
        image.addEventListener('error', () => { status.textContent = 'This image could not be displayed.'; image.remove(); }, { once:true });
        image.src = 'data:' + type + ';base64,' + base64;
        frame.prepend(image);
      }).catch(error => {
        if (frame.isConnected) status.textContent = error.message || 'This image could not be loaded.';
      });
      return frame;
    }

    function detailContent(record) {
      const article = el('article',null,'cm-detail');
      const header = el('header',null,'kit-dialog-header');
      const title = el('h3');
      setName(title,record.name);
      title.id = 'cm-detail-' + instance;
      const close = iconButton('close','Close details',closeDetail);
      close.dataset.cmClose = '';
      header.append(title,close);
      article.append(header);
      const original = inputByPath.get(record.file);
      let sourceUrl;
      if (original?.url) {
        const url = new URL(original.url);
        if (url.origin === 'https://github.com') {
          if (record.line) url.hash = 'L' + record.line;
          sourceUrl = url.href;
        }
      }
      const folder = isFolder(record);
      const place = el('div',null,'cm-place');
      const location = folder ? record.path : sourceLine(record);
      const path = el('span',null,'cm-path');
      path.append(kindTag(record.kind === 'file' ? fileTag(record) : record.kind),' ' + location);
      place.append(path);
      if (location) place.append(copyButton('Copy location',() => location));
      if (sourceUrl) place.append(iconButton('external','Jump to source',() => openLink(sourceUrl)),copyButton('Copy source link',() => sourceUrl));
      article.append(place);
      const actions = el('div',null,'cm-actions');
      const map = state.family === 'Mind Map';
      if (map && currentLayout() === 'focused' && record.id !== state.focusTrail[state.focusPosition]) {
        actions.append(button('Focus here',() => changeFocus(record.id),{ icon:'focus' }));
      }
      if (map && currentLayout() === 'flow' && record.id !== state.entry && callsOf(record.id).length) {
        actions.append(button('Isolate branch',() => { changeEntry(record.id);focusItem(record.id); },{ icon:'branch' }));
      }
      const fileId = byFile.get(record.file)?.id;
      if (map && currentLayout() === 'grouped' && fileId && state.onlyFile !== fileId) {
        actions.append(button('Isolate branch',() => { state.onlyFile = fileId;state.open.add(fileId);render();canvas.fit(0.5); },{ icon:'branch' }));
      }
      const hasSource = file => typeof file?.source === 'string' && !file.omitted;
      if (folder ? filesIn(record).some(file => hasSource(inputByPath.get(file.path))) : hasSource(original)) {
        if (options.onAi) {
          const subject = folder ? record.kind : 'excerpt';
          const target = { path:folder ? record.path : record.file,line:record.line || 1,kind:folder ? 'folder' : record.kind,snapshotId:snapshotKey,subject,name:record.name };
          for (const [task,label,name] of [['explain','Explain ' + subject,'sparkle'],['review','Review ' + subject,'search']]) {
            const control = button(label,event => options.onAi(target,task,event.currentTarget),{ icon:name });
            control.dataset.cmAi = task;
            actions.append(control);
          }
        } else if (options.openAiTab) actions.append(button('Open in new tab for AI',options.openAiTab,{ icon:'sparkle' }));
      }
      if (actions.childElementCount) article.append(actions);
      if (record.note) article.append(el('p',record.note));
      if (record.parameters) article.append(el('p','Parameters: ' + record.parameters));
      if (record.returns) article.append(el('p','Declared return: ' + record.returns));
      if (record.kind === 'file' && original?.preview && options.previewImage) article.append(imagePreview(record.file,record.name));
      if (record.kind === 'file') {
        article.append(el('p','Coverage: ' + record.coverage + (record.omitted ? ' · ' + record.omitted : '') + ' · ' + plural(record.symbols.length,'symbol')));
      }
      if (folder) {
        const files = filesIn(record);
        article.append(el('p',plural(files.length,'file') + ' · ' + plural(files.reduce((sum,file) => sum + file.symbols.length,0),'symbol')));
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
      if (record.id !== projectId) {
        const relations = relationsOf(record.id);
        article.append(relationSection('Called by or referenced by',relations.in,true),relationSection('Calls or references',relations.out,false));
      }
      const unresolved = record.kind === 'file' ? [record.id,...record.symbols].flatMap(id => unknown.get(id) || []) : unknown.get(record.id) || [];
      if (unresolved.length) {
        const details = el('details');
        const list = el('ul');
        for (const item of unresolved.slice(0,50)) list.append(el('li',item.target + ' · ' + item.file + ':' + item.line));
        if (unresolved.length > 50) list.append(el('li','Showing the first 50 unresolved connections.'));
        details.append(el('summary','Unresolved (' + unresolved.length + ')'),list);
        article.append(details);
      }
      return article;
    }
    function renderDetail() {
      const record = byId.get(state.selected);
      const visible = Boolean(state.detail && record);
      if (!visible || activePreview?.path !== record.file) activePreview = undefined;
      const beside = visible && !narrow();
      body.classList.toggle('cm-has-rail',beside);
      rail.inert = !beside;
      const signature = [state.selected,state.family,currentLayout(),state.entry,state.focusTrail[state.focusPosition],state.onlyFile].join('\0');
      const target = beside ? rail : dialog;
      if (visible && (target.dataset.record !== signature || !target.childElementCount)) {
        target.replaceChildren(detailContent(record));
        target.dataset.record = signature;
        target.scrollTop = 0;
      }
      if (beside && dialog.open) dialog.close();
      if (visible && !beside && !dialog.open) openDialog(dialog,nodeFor(selectedKey()));
      if (!visible && dialog.open) dialog.close();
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
      buildContainment();
      entries = [...analysis.symbols,...analysis.externals].filter(record => record.entry);
      const start = entries.find(entry => callsOf(entry.id).length) || entries[0] || analysis.symbols.find(item => ['function','method'].includes(item.kind)) || analysis.symbols[0] || analysis.files[0];
      Object.assign(state,{ selected:null,entry:start?.id,home:start?.id,onlyFile:null,focusTrail:[],focusPosition:0,detail:false,beforeSearch:null,query:'',
        open:new Set(),flowOpen:new Set([start?.id]),focusOpen:new Set(),shown:new Map() });
      const folders = [...childrenOf.keys()].filter(id => id.startsWith('dir:'));
      for (const id of folders) if (analysis.files.length < 60 || !parentOf.get(id)) state.open.add(id);
      if (preference) {
        if (Object.hasOwn(families,preference.family)) state.family = preference.family;
        for (const [family,modes] of Object.entries(families)) {
          if (modes.some(([value]) => value === preference.layouts?.[family])) state.layouts[family] = preference.layouts[family];
        }
        if (byId.has(preference.selected)) state.selected = preference.selected;
        if (byId.has(preference.entry)) { state.entry = preference.entry;state.flowOpen.add(state.entry); }
        if (byId.has(preference.focus)) moveFocus(state,preference.focus);
        state.detail = preference.detail === true;
      }
      search.value = typeof preference?.query === 'string' ? preference.query.slice(0,200) : '';
      setQuery(search.value);
      if (state.selected) openPath(state.selected);
      toolbar.hidden = false;
      drawn = '';
      rail.dataset.record = dialog.dataset.record = '';
      render();
      scrollToSelected();
      options.onExportReady?.(true);
    }

    function setSnapshot(snapshot, cached = {}) {
      const request = ++generation;
      snapshotKey = cached.snapshotKey;
      displayTitle = cached.title || '';
      analysisProblem = '';
      activePreview = undefined;
      worker?.terminate();
      root.hidden = false;
      analysis = undefined;
      exportSnapshot = undefined;
      options.onExportReady?.(false);
      if (dialog.open) dialog.close();
      body.classList.remove('cm-has-rail');
      outlineView.replaceChildren();
      canvas.clear();
      context.replaceChildren();
      outlinePanel.hidden = mapView.hidden = empty.hidden = context.hidden = toolbar.hidden = true;
      status.replaceChildren(progressText('Analyzing source on this device'));
      if (cached.analysis) { install(cached.analysis,snapshot,cached.view);return; }
      try { worker = new Worker(new URL('./mapper-worker.mjs',scriptUrl),{ type:'module' }); } catch { worker = null; }
      const active = worker;
      const failed = message => {
        if (request !== generation) return;
        active?.terminate();
        analysisProblem = message + ' Showing the list of files only.';
        install({
          files:snapshot.files.map(file => ({ ...file,source:undefined,id:'file:' + file.path,kind:'file',file:file.path,
            name:file.path.split('/').pop(),symbols:[],coverage:'inventory' })),
          symbols:[],edges:[],externals:[],unresolved:[],unresolvedCount:0
        },snapshot,cached.view);
      };
      if (!active) { failed('Local analysis could not start.');return; }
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
      const candidate = [...(narrow() ? dialog : rail).querySelectorAll('[data-cm-ai]')].find(control => control.dataset.cmAi === task && control.getClientRects().length);
      if (candidate) candidate.focus({ preventScroll:true });
      else if (analysis) focusItem();
    }

    function getExportContext() {
      const record = byId?.get(state.selected);
      return analysis && exportSnapshot ? { snapshot:exportSnapshot,analysis,selected:isFolder(record) ? null : state.selected,
        selectionName:record?.name,selectionLocation:record ? sourceLine(record) : '' } : null;
    }

    return { setSnapshot,focusAfterAi,getExportContext };
  }

  globalThis.ClaspMapperUI = { mount,mapHelp };
})();
