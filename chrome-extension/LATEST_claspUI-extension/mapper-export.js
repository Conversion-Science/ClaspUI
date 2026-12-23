'use strict';

(() => {
  const scriptUrl = globalThis.document?.currentScript?.src;
  const types = { md:'text/markdown;charset=utf-8', svg:'image/svg+xml;charset=utf-8', pdf:'application/pdf',
    png:'image/png', html:'text/html;charset=utf-8', zip:'application/zip' };
  const encoder = new TextEncoder();
  const knownSecrets = /AIza[\w-]{30,}|A(?:KIA|SIA)[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{14,}|github_pat_[A-Za-z0-9_]{14,}|sk-[A-Za-z0-9_-]{14,}|eyJ[\w-]+\.[\w-]+\.[\w-]+|xox[baprs]-[\w-]{12,}/gi;
  const safe = (value, limit = 1000) => typeof value === 'string' ?
    value.replace(knownSecrets,'[redacted]').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,limit) : '';
  const esc = value => String(value).replace(/[<>&"']/g,char => ({ '<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;', "'":'&#39;' })[char]);
  const md = value => esc(value).replace(/[\\\u0060*_[\]{}()#!|+~-]/g,'\\$&');
  const token = value => safe(value).normalize('NFKC').replace(/[^a-z0-9_.-]+/gi,'-').replace(/^[.-]+|[.-]+$/g,'').slice(0,75);
  const pinnedSha = value => /^[a-f0-9]{40}$/i.test(value || '') ? value : '';
  const line = value => Number.isSafeInteger(value) && value > 0 ? value : undefined;

  function githubUrl(snapshot,view,path) {
    const repo = snapshot.contentRepo || (snapshot.owner && snapshot.repo ? snapshot.owner + '/' + snapshot.repo : '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || knownTokensIn(repo) || knownTokensIn(path)) return undefined;
    const parts = path.split('/');
    if (repo.split('/').some(part => part === '..' || part === '.') ||
        parts.some(part => !part || part === '..' || part === '.' || part.includes('\\') || /[\u0000-\u001f\u007f]/.test(part))) return undefined;
    return 'https://github.com/' + repo + '/' + view + '/' + parts.map(part=>encodeURIComponent(part).replace(/[()]/g,char=>char==='('?'%28':'%29')).join('/');
  }

  const pinnedUrl = (snapshot,path) => pinnedSha(snapshot.sha) ? githubUrl(snapshot,'blob',snapshot.sha + '/' + path) : undefined;
  // Opens what was mapped: the branch and folder on GitHub, or the project in the Apps Script editor.
  function sourceUrl({ kind,ref,sha,scope,projectId },snapshot) {
    if (kind === 'apps') return /^[\w-]{10,}$/.test(projectId) ? 'https://script.google.com/d/' + projectId + '/edit' : undefined;
    return kind === 'github' && (ref || sha) ? githubUrl(snapshot,'tree',[ref || sha,scope].filter(Boolean).join('/')) : undefined;
  }

  function knownTokensIn(text) { return text !== text.replace(knownSecrets,'[redacted]'); }

  function exportedName(item) {
    if (item.kind === 'external API' || item.kind === 'external asset') {
      try {
        const url = new URL(item.name);
        if (url.protocol === 'https:' || url.protocol === 'http:') return safe(url.origin);
      } catch {}
      return item.kind === 'external asset' ? 'External asset' : 'External API';
    }
    return safe(item.name) || '(unnamed)';
  }

  function prepare(context, scope) {
    const { snapshot, analysis, selected } = context;
    const all = [...analysis.files,...analysis.symbols,...analysis.externals];
    const originals = new Map(all.map(item => [item.id,item]));
    const paths = new Map(analysis.files.map(item => [item.path,item]));
    const seed = scope === 'selection' ? originals.get(selected) : null;
    if (scope === 'selection' && !seed) throw new Error('Select a file, symbol, or dependency before exporting.');
    const primary = new Set(seed ? [seed.id, ...(seed.symbols || [])] : originals.keys());
    if (seed) {
      const children=new Map();
      for (const item of analysis.symbols) {
        if (!children.has(item.parent)) children.set(item.parent,[]);
        children.get(item.parent).push(item.id);
      }
      for (const id of primary) for (const child of children.get(id) || []) primary.add(child);
    }
    const edges = analysis.edges.filter(edge => !seed || primary.has(edge.from) || primary.has(edge.to));
    const ids = new Set([...primary,...edges.flatMap(edge => [edge.from,edge.to])]);
    if (seed) {
      for (const id of [...ids]) {
        let item = originals.get(id);
        if (item?.file && paths.has(item.file)) ids.add(paths.get(item.file).id);
        while (item?.parent && !ids.has(item.parent) && originals.has(item.parent)) {
          ids.add(item.parent);item = originals.get(item.parent);
        }
      }
    }
    const publicId = new Map([...ids].map((id,index) => [id,'node-' + index]));
    const projected = item => {
      const clean = { id:publicId.get(item.id),name:exportedName(item),kind:safe(item.kind),
        file:safe(item.file),line:line(item.line),parent:publicId.get(item.parent),entry:item.entry === true };
      if (item.kind === 'file') Object.assign(clean,{
        path:safe(item.path),coverage:safe(item.coverage),omitted:safe(item.omitted),
        symbols:(item.symbols || []).filter(id => ids.has(id)).map(id => publicId.get(id)),
        url:snapshot.kind === 'github' ? pinnedUrl(snapshot,item.path) : undefined
      });
      return clean;
    };
    const nodes = list => list.filter(item => ids.has(item.id)).map(projected);
    const unresolved = analysis.unresolved.filter(item => !seed || primary.has(item.from)).map(item => ({
      from:publicId.get(item.from),file:safe(item.file),line:line(item.line),target:/^[A-Za-z_$][\w$]*(?:(?:\.|::|->)[A-Za-z_$][\w$]*)*$/.test(item.target || '') ? safe(item.target) : 'Dynamic or unresolved target'
    }));
    const model = { files:nodes(analysis.files),symbols:nodes(analysis.symbols),externals:nodes(analysis.externals),
      edges:edges.filter(edge => originals.has(edge.from) && originals.has(edge.to)).map(edge => ({
        from:publicId.get(edge.from),to:publicId.get(edge.to),file:safe(edge.file),
        line:line(edge.line),label:safe(edge.label),confidence:safe(edge.confidence)
      })),unresolved,unresolvedCount:seed ? unresolved.length : analysis.unresolvedCount,limited:Boolean(analysis.limited) };
    const info = { kind:safe(snapshot.kind),title:safe(context.displayTitle || snapshot.title) || 'Code Mapper',
      ref:safe(snapshot.ref),detail:safe(snapshot.detail),sha:pinnedSha(snapshot.sha),scope:safe(snapshot.scope),projectId:safe(snapshot.projectId),
      capturedAt:safe(snapshot.capturedAt),repo:safe(snapshot.repo),selection:seed ? projected(seed).name : '',
      selectionId:seed ? publicId.get(seed.id) : publicId.get(selected) };
    info.url = sourceUrl(info,snapshot);
    return { info,model };
  }

  // Name and date, plus branch and short commit for GitHub. The full IDs stay inside the exported file.
  function filename({ kind,title,repo,ref,sha,capturedAt,selection }) {
    const short = (value, limit) => token(value).slice(0,limit).replace(/[.-]+$/,'');
    return [short(kind === 'github' && repo || title,40) || 'code-map',
      ...(kind === 'github' ? [short(ref?.replace(/^refs\/(heads|tags)\//,''),24),pinnedSha(sha).slice(0,7)] : []),
      short(selection,24),/^\d{4}-\d{2}-\d{2}/.exec(capturedAt)?.[0]].filter(Boolean).join('_');
  }

  const nodesOf = model => [...model.files,...model.symbols,...model.externals];
  const byId = model => new Map(nodesOf(model).map(item => [item.id,item]));
  const position = item => [item.file,item.line].filter(Boolean).join(':');
  const summary = (info, model) => [
    info.ref,info.detail,info.sha,info.projectId && 'Script ID: '+info.projectId,info.scope && 'Scope: '+info.scope,info.capturedAt,info.selection && 'Selection: '+info.selection,
    model.files.length+' files / '+model.symbols.length+' symbols / '+model.edges.length+' relationships',
    model.limited && 'Partial analysis'
  ].filter(Boolean);
  const bold = text => '**'+md(text)+'**';

  function markdown({info,model}) {
    const lookup = byId(model);
    const sections = ['# '+md(info.title), '', ...summary(info,model).map(part => '- '+md(part)), '', '## Files and symbols', ''];
    for (const file of model.files) {
      sections.push('- '+(file.url ? '['+md(file.path)+']('+file.url+')' : bold(file.path))+' — '+md(file.omitted || file.coverage || 'inventory'));
      for (const id of file.symbols) {
        const symbol = lookup.get(id);
        if (symbol) sections.push('  - '+md(symbol.name)+' ('+md(symbol.kind)+')'+(file.url && symbol.line ?
          ' [line '+symbol.line+']('+file.url+'#L'+symbol.line+')' : symbol.line ? ' — line '+symbol.line : ''));
      }
    }
    sections.push('', '## Relationships', '');
    for (const edge of model.edges) {
      sections.push('- '+md(lookup.get(edge.from)?.name || '')+' → '+md(lookup.get(edge.to)?.name || '')+
        ' — '+md([edge.label,edge.confidence,position(edge)].filter(Boolean).join(' · ')));
    }
    sections.push('', '## External dependencies', '', ...model.externals.map(item=>'- '+md(item.name)+' — '+md(item.kind)),
      '', '## Unresolved', '', ...model.unresolved.map(item=>'- '+md(item.target)+' — '+md(position(item))));
    return sections.join('\n')+'\n';
  }

  const flows = { 'logical-flow':'Logical flow', 'data-flow':'Data flow' };
  const kindColors = { function:'#7c3aed',method:'#c026d3',variable:'#0f766e',declaration:'#0f766e',class:'#b45309' };
  const colorOf = kind => kindColors[kind] || '#57606a';
  const box = { width:220,height:38,gap:8,lane:52 };
  const clipped = (value,max) => value.length > max ? value.slice(0,max-1)+'…' : value;
  const clippedStart = (value,max) => value.length > max ? '…'+value.slice(1-max) : value;
  const uniqueBy = (items,key) => [...new Map(items.map(item => [key(item),item])).values()];
  const curve = (x1,y1,x2,y2) => 'M'+x1+' '+y1+'C'+(x1+x2)/2+' '+y1+' '+(x1+x2)/2+' '+y2+' '+(x2-3)+' '+y2;

  // Every function is drawn in full once, below its first caller. Other calls to it point to a dashed box.
  function logicalFlow(model) {
    const lookup = byId(model);
    const outgoing = new Map(), called = new Set();
    const calls = uniqueBy(model.edges.filter(edge => ['calls','route handler'].includes(edge.label) && edge.from !== edge.to &&
      ['function','method','class'].includes(lookup.get(edge.to)?.kind)),edge => edge.from+'\u0000'+edge.to);
    for (const { from,to } of calls) {
      if (!outgoing.has(from)) outgoing.set(from,[]);
      outgoing.get(from).push(to);
      called.add(to);
    }
    const callers = [...outgoing.keys()];
    const drawn = new Set();
    const groups = [];
    const reference = id => ({ id,reference:true,children:[],rows:1,levels:1 });
    // Long or deep branches move to a block of their own, so that a block stays readable.
    function settle(node, detached, level = 0) {
      if (level === 5 && node.children.length) {
        detached.push(settle(node,detached));
        return reference(node.id);
      }
      node.children = node.children.map(child => settle(child,detached,level+1));
      const measure = () => {
        node.rows = Math.max(1,node.children.reduce((sum,child) => sum+child.rows,0));
        node.levels = 1+Math.max(0,...node.children.map(child => child.levels));
      };
      const detach = child => {
        detached.push(child);
        node.children[node.children.indexOf(child)] = reference(child.id);
        measure();
      };
      measure();
      while (node.rows > 45) {
        const largest = node.children.reduce((a,b) => b.rows > a.rows ? b : a);
        if (largest.rows < 5) break;
        detach(largest);
      }
      return node;
    }
    for (const start of [...callers.filter(id => lookup.get(id)?.entry),...callers.filter(id => !called.has(id)),...callers]) {
      if (drawn.has(start)) continue;
      drawn.add(start);
      const root = { id:start,children:[] };
      for (const queue = [root]; queue.length;) {
        const node = queue.shift();
        for (const id of outgoing.get(node.id) || []) {
          if (drawn.has(id)) { node.children.push(reference(id));continue; }
          drawn.add(id);
          const child = { id,children:[] };
          node.children.push(child);
          queue.push(child);
        }
      }
      const detached = [];
      const group = [settle(root,detached),...detached];
      groups.push({ group,entry:lookup.get(start)?.entry === true,rows:group.reduce((sum,node) => sum+node.rows,0) });
    }
    groups.sort((a,b) => b.entry-a.entry || b.rows-a.rows);
    const layout = root => {
      const block = { boxes:[],lines:[],width:root.levels*(box.width+box.lane)-box.lane,height:root.rows*(box.height+box.gap)-box.gap };
      let next = 0;
      const place = (node,level) => {
        const x = level*(box.width+box.lane);
        const ys = node.children.map(child => place(child,level+1));
        const y = ys.length ? (ys[0]+ys.at(-1))/2 : next;
        if (!ys.length) next += box.height+box.gap;
        block.boxes.push({ x,y,item:lookup.get(node.id),reference:node.reference });
        for (const childY of ys) block.lines.push(curve(x+box.width,y+box.height/2,x+box.width+box.lane,childY+box.height/2));
        return y;
      };
      place(root,0);
      return block;
    };
    return { blocks:groups.flatMap(({ group }) => group.map(layout)),empty:'No calls between functions were found here.',
      facts:[drawn.size+' functions and starting points',calls.length+' calls'],
      legend:'Read from left to right: each box calls the boxes to its right. A dashed box is drawn in full elsewhere.' };
  }

  // One block for each shared value: who writes it on the left, who reads it on the right.
  function dataFlow(model) {
    const lookup = byId(model);
    const uses = new Map();
    let local = 0;
    for (const item of nodesOf(model)) {
      if (['variable','declaration'].includes(item.kind) && lookup.get(item.parent)) local++;
      else if (['variable','declaration','external API','Google service'].includes(item.kind)) uses.set(item.id,{ item,writers:[],readers:[] });
    }
    for (const edge of model.edges) {
      const use = uses.get(edge.to);
      if (use) (edge.label === 'writes' ? use.writers : use.readers).push(lookup.get(edge.from));
    }
    const shared = [...uses.values()].map(use => ({ item:use.item,writers:uniqueBy(use.writers,item => item.id),readers:uniqueBy(use.readers,item => item.id) }))
      .filter(use => use.writers.length+use.readers.length)
      .sort((a,b) => b.writers.length+b.readers.length-a.writers.length-a.readers.length);
    const step = box.height+box.gap;
    const layout = ({ item,writers,readers }) => {
      const perColumn = Math.max(14,Math.ceil(Math.sqrt(Math.max(writers.length,readers.length)*6)));
      const side = items => ({ items,columns:Math.ceil(items.length/perColumn),rows:Math.min(items.length,perColumn) });
      const left = side(writers), right = side(readers);
      const height = Math.max(1,left.rows,right.rows)*step-box.gap;
      const block = { boxes:[],lines:[],frames:[],height,width:0 };
      const middle = height/2;
      const widthOf = group => group.columns*(box.width+box.gap)-box.gap;
      const add = (group,x,connect) => {
        const top = middle-(group.rows*step-box.gap)/2;
        group.items.forEach((member,index) => {
          const y = top+(index%perColumn)*step;
          block.boxes.push({ x:x+Math.floor(index/perColumn)*(box.width+box.gap),y,item:member });
          if (group.columns === 1) block.lines.push(connect(y+box.height/2));
        });
        if (group.columns > 1) {
          block.frames.push({ x:x-6,y:top-6,width:widthOf(group)+12,height:group.rows*step-box.gap+12 });
          block.lines.push(connect(middle));
        }
      };
      const centre = left.items.length ? widthOf(left)+box.lane : 0;
      const end = left.columns > 1 ? 6 : 0, start = right.columns > 1 ? 6 : 0;
      if (left.items.length) add(left,0,y => curve(centre-box.lane+end,y,centre,middle));
      block.boxes.push({ x:centre,y:middle-box.height/2,item });
      if (right.items.length) add(right,centre+box.width+box.lane,y => curve(centre+box.width,middle,centre+box.width+box.lane-start,y));
      block.width = centre+box.width+(right.items.length ? box.lane+widthOf(right) : 0);
      return block;
    };
    return { blocks:shared.map(layout),empty:'No shared data was found here.',
      facts:[shared.length+' shared values and services',local && local+' variables used inside a single function are not drawn'].filter(Boolean),
      legend:'Read from left to right: functions that write a value, the value, functions that read it. Services and web addresses show who uses them.' };
  }

  // Fills columns from top to bottom and picks the number of columns that gives a wide page.
  function arrange(blocks) {
    let best;
    for (let count = 1; count <= Math.min(24,Math.max(1,blocks.length)); count++) {
      const columns = Array.from({ length:count },() => ({ width:0,height:0,blocks:[] }));
      for (const block of blocks) {
        const column = columns.reduce((a,b) => b.height < a.height ? b : a);
        column.blocks.push({ block,y:column.height });
        column.height += block.height+34;
        column.width = Math.max(column.width,block.width);
      }
      const width = columns.reduce((sum,column) => sum+column.width+56,-56);
      const height = Math.max(...columns.map(column => column.height))-34;
      const score = Math.abs(Math.log(width/Math.max(1,height)/1.5));
      if (!best || score < best.score) best = { columns,width,height,score };
    }
    return best;
  }

  function diagram({ info,model }, flow = 'logical-flow') {
    const { blocks,facts,legend,empty } = flow === 'data-flow' ? dataFlow(model) : logicalFlow(model);
    const kept = [];
    let count = 0;
    for (const block of blocks) {
      if (count+block.boxes.length > 3000) continue;
      count += block.boxes.length;
      kept.push(block);
    }
    const page = arrange(kept);
    const width = Math.ceil(Math.max(980,page.width+60)), top = 150, height = Math.ceil(top+Math.max(60,page.height)+34);
    const ref = [info.ref,info.sha.slice(0,12),info.projectId,info.capturedAt.slice(0,10)].filter(Boolean).join(' · ');
    const scopeText = info.selection ? 'Selection: '+info.selection : info.scope ? 'Scope: '+info.scope : 'Full captured map';
    const text = (x,y,size,value,more = '') => '<text x="'+x+'" y="'+y+'" font-size="'+size+'"'+more+'>'+esc(value)+'</text>';
    const kinds = uniqueBy(kept.flatMap(block => block.boxes.map(({ item }) => item.kind)),kind => colorOf(kind)+(kindColors[kind] ? '' : kind));
    let keyX = 30;
    const key = kinds.slice(0,8).map(kind => {
      const chip = '<rect x="'+keyX+'" y="119" width="11" height="11" rx="3" fill="'+colorOf(kind)+'"/>'+text(keyX+17,129,12,kind);
      keyX += 34+kind.length*7;
      return chip;
    }).join('');
    const drawBlock = ({ boxes,lines,frames = [] },x,y) => '<g transform="translate('+x+' '+y+')">'+
      frames.map(frame => '<rect x="'+frame.x+'" y="'+frame.y+'" width="'+frame.width+'" height="'+frame.height+'" rx="10" fill="none" stroke="#c5ced8"/>').join('')+
      lines.map(d => '<path d="'+d+'" fill="none" stroke="#8494a5" stroke-width="1.3" marker-end="url(#arrow)"/>').join('')+
      boxes.map(({ x:left,y:up,item,reference }) => {
        const color = colorOf(item.kind);
        return '<g><title>'+esc([item.name,item.kind,position(item)].filter(Boolean).join(' · '))+'</title><rect x="'+left+'" y="'+up+'" width="'+box.width+'" height="'+box.height+'" rx="7" fill="'+color+'" fill-opacity="'+(reference ? '0' : '.09')+'" stroke="'+color+'"'+(reference ? ' stroke-dasharray="4 3"' : '')+'/>'+
          text(left+10,up+16,12.5,clipped(item.name,30),' font-weight="600"')+text(left+10,up+30,10,clippedStart(position(item) || item.kind,38),' fill="#59636e"')+'</g>';
      }).join('')+'</g>';
    let x = 30;
    const drawing = page.columns.map(column => {
      const part = column.blocks.map(({ block,y }) => drawBlock(block,x,top+y)).join('');
      x += column.width+56;
      return part;
    }).join('');
    const left = blocks.length-kept.length;
    return '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'"><title>'+esc(info.title+' · '+flows[flow])+'</title>'+
      '<defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#8494a5"/></marker></defs>'+
      '<rect width="100%" height="100%" fill="#fff"/><g font-family="Arial, sans-serif" fill="#1f2328">'+
      text(30,42,24,clipped(info.title,48)+' · '+flows[flow],' font-weight="700"')+
      text(30,66,12.5,clipped([ref,scopeText].filter(Boolean).join(' · '),130))+
      text(30,86,12.5,[...facts,left && left+' smaller groups are left out, see the offline page',model.limited && 'partial analysis'].filter(Boolean).join(' · '))+
      text(30,106,12.5,legend,' fill="#59636e"')+key+
      (kept.length ? drawing : text(30,top+30,15,empty))+'</g></svg>';
  }

  async function raster(svg, format = 'image/png') {
    const url = URL.createObjectURL(new Blob([svg],{type:types.svg}));
    try {
      const image = new Image();
      await new Promise((resolve,reject) => {
        image.onload=resolve;image.onerror=()=>reject(new Error('Could not render the export diagram.'));image.src=url;
      });
      const canvas = document.createElement('canvas');
      const { naturalWidth,naturalHeight } = image;
      // Browsers cannot draw images above a certain size, so very large maps use a smaller scale.
      const scale = Math.min(2,16000/Math.max(naturalWidth,naturalHeight),Math.sqrt(9e7/(naturalWidth*naturalHeight)));
      canvas.width=Math.floor(naturalWidth*scale); canvas.height=Math.floor(naturalHeight*scale);
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,format,0.87));
      if (!blob) throw new Error('Could not encode the export diagram.');
      return { bytes:new Uint8Array(await blob.arrayBuffer()), width:naturalWidth,height:naturalHeight };
    } finally { URL.revokeObjectURL(url); }
  }

  function textRows({info,model}) {
    const lookup=byId(model);
    return [info.title,...summary(info,model),'','FILES AND SYMBOLS',
      ...model.files.flatMap(file=>[file.path+' ['+(file.omitted || file.coverage || 'inventory')+']',...file.symbols.flatMap(id=>{
        const item=lookup.get(id);return item ? ['  '+item.name+' ('+item.kind+')'+(item.line?' line '+item.line:'')] : [];
      })]),'','EXTERNAL DEPENDENCIES',...model.externals.map(item=>item.name+' ('+item.kind+')'),
      '','RELATIONSHIPS',...model.edges.map(edge=>[lookup.get(edge.from)?.name+' -> '+lookup.get(edge.to)?.name,
        edge.label,edge.confidence,position(edge)].filter(Boolean).join(' | ')),
      '','UNRESOLVED',...model.unresolved.map(item=>item.target+' | '+position(item))];
  }

  async function pdf(data, diagrams) {
    const PDF = globalThis.jspdf?.jsPDF;
    if (!PDF) throw new Error('The PDF exporter could not start.');
    let doc;
    // Each flow gets a page of its own size, so that zooming in shows readable names.
    for (const svg of diagrams) {
      const preview = await raster(svg,'image/jpeg');
      const scale = Math.min(0.75,14000/Math.max(preview.width,preview.height));
      const size = [preview.width*scale,preview.height*scale];
      const orientation = size[0] > size[1] ? 'landscape' : 'portrait';
      if (doc) doc.addPage(size,orientation);
      else doc = new PDF({unit:'pt',format:size,orientation,compress:true,putOnlyUsedFonts:true});
      doc.addImage(preview.bytes,'JPEG',0,0,...size);
    }
    doc.setProperties({title:data.info.title});
    const rows=textRows(data).flatMap(row=>Array.from(row.matchAll(/[\s\S]{1,87}/gu),match=>match[0]).concat(row===''?['']:[]));
    for (let index=0;index<rows.length;index+=55) {
      doc.addPage('a4','portrait');
      const page=rows.slice(index,index+55);
      if (page.every(row=>/^[\u0020-\u007e]*$/.test(row))) {
        doc.setFont('courier');doc.setFontSize(9);doc.text(page,28,34,{lineHeightFactor:1.45});
      } else {
        const canvas=document.createElement('canvas');
        canvas.width=1200;canvas.height=1680;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,1200,1680);
        ctx.fillStyle='#172b3d';ctx.font='18px monospace';
        page.forEach((row,i)=>ctx.fillText(row,55,68+26*i,1090));
        doc.addImage(canvas.toDataURL('image/jpeg',0.83),'JPEG',0,0,doc.internal.pageSize.getWidth(),doc.internal.pageSize.getHeight());
      }
    }
    return new Uint8Array(doc.output('arraybuffer'));
  }

  async function html(data) {
    const read = async name => {
      const response = await fetch(new URL(name,scriptUrl));
      if (!response.ok) throw new Error('Offline viewer assets are unavailable.');
      return response.text();
    };
    const [kitCss,mapCss,kitSource,mapSource] = await Promise.all(['ui-kit.css','mapper-ui.css','ui-kit.js','mapper-ui.js'].map(read));
    const css = kitCss + mapCss;
    const source = kitSource + ';' + mapSource;
    const quoted = JSON.stringify(data).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
    const { info,model } = data;
    const captured = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(info.capturedAt);
    const details = [
      [info.kind === 'github' ? 'Branch or tag' : 'Version',info.ref],['Pull request',info.detail],['Commit',info.sha],['Script ID',info.projectId],['Folder',info.scope],
      ['Selection',info.selection],['Captured',captured ? captured[1]+' '+captured[2]+' UTC' : info.capturedAt],
      ['Files',model.files.length],['Symbols',model.symbols.length],['Relationships',model.edges.length],['Analysis',model.limited ? 'Partial' : 'Complete']
    ].filter(([,value]) => value !== '' && value !== undefined).map(([label,value]) => '<div><dt>'+label+'</dt><dd>'+esc(String(value))+'</dd></div>').join('');
    const title = esc(info.title);
    const heading = info.url ? '<a href="'+esc(info.url)+'" target="_blank" rel="noopener noreferrer">'+title+'</a>' : title;
    const pageCss = ':root{color-scheme:light;--bg-secondary:#fff;--bg-tertiary:#f6f8fa;--border-default:#d1d9e0;--text-primary:#1f2328;--text-secondary:#59636e;--accent-primary:#0969da;--kit-danger:#b42318;--success:#1a7f37}' +
      ':root[data-theme=dark]{color-scheme:dark;--bg-secondary:#0f1419;--bg-tertiary:#1c232c;--border-default:#3d444d;--text-primary:#f0f3f6;--text-secondary:#9aa4af;--accent-primary:#4493f8;--kit-danger:#ff8b83;--success:#3fb950}' +
      'body{display:flex;box-sizing:border-box;height:100dvh;font:15px system-ui,sans-serif;margin:0;padding:16px 24px;background:var(--bg-secondary);color:var(--text-primary)}main{flex:1;min-width:0;display:flex;flex-direction:column}#map{flex:1 1 0}' +
      '::-webkit-scrollbar{inline-size:6px;block-size:6px}::-webkit-scrollbar-thumb{border-radius:3px;background:color-mix(in srgb,var(--text-secondary) 45%,transparent)}.page-top{display:flex;align-items:center;justify-content:space-between;gap:16px}h1{margin:0;font-size:1.8em;overflow-wrap:anywhere}h1 a{color:inherit;text-decoration:none}h1 a:hover{text-decoration:underline}h1 .kit-icon{margin-inline-start:.35em;inline-size:.6em;block-size:.6em;color:var(--text-secondary)}' +
      '.page-details{margin-block:8px}.page-details summary{inline-size:fit-content;color:var(--text-secondary);cursor:pointer}.page-details dl{display:grid;gap:7px;margin:12px 0 0}.page-details dl div{display:grid;grid-template-columns:130px minmax(0,1fr);gap:12px}.page-details dt{color:var(--text-secondary)}.page-details dd{margin:0;overflow-wrap:anywhere}';
    const pageScript = 'const {icon,iconButton,setHint}=ClaspUIKit;const heading=document.querySelector("h1 a");if(heading)heading.append(icon("external"));' +
      'const themeButton=iconButton("moon","",()=>{const theme=document.documentElement.dataset.theme==="dark"?"light":"dark";setTheme(theme);try{localStorage.setItem("claspui-map-theme",theme)}catch{}});' +
      'function setTheme(theme){document.documentElement.dataset.theme=theme;themeButton.replaceChildren(icon(theme==="dark"?"sun":"moon"));setHint(themeButton,theme==="dark"?"Light mode":"Dark mode")}' +
      'let savedTheme;try{savedTheme=localStorage.getItem("claspui-map-theme")}catch{}setTheme(savedTheme==="dark"?"dark":"light");document.querySelector(".page-top").append(themeButton);';
    const bootstrap = pageScript + 'const share=JSON.parse(document.getElementById("map-data").textContent);' +
      'const pane=ClaspMapperUI.mount(document.getElementById("map"));' +
      'pane.setSnapshot({files:share.model.files},{analysis:share.model,title:share.info.title,view:{selected:share.info.selectionId}});';
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
      '<title>'+title+'</title><style>'+css.replace(/<\/style/gi,'<\\/style')+'</style><style>'+pageCss+'</style></head><body><main><header class="page-top"><h1>'+heading+
      '</h1></header><details class="page-details"><summary>Details</summary><dl>'+details+'</dl></details><section id="map" aria-label="Exported code map"></section></main>'+
      '<script type="application/json" id="map-data">'+quoted+'</script><script>'+source.replace(/<\/script/gi,'<\\/script')+'</script><script>'+bootstrap+'</script></body></html>';
  }

  async function generate(data, formats) {
    const requested=[...new Set(formats)];
    if (!requested.length || requested.some(format=>!['md','svg','pdf','png','html'].includes(format))) throw new Error('Choose at least one export format.');
    const base=filename(data.info);
    const diagrams=requested.some(format=>['svg','pdf','png'].includes(format)) ? Object.keys(flows).map(flow=>[flow,diagram(data,flow)]) : [];
    const entries={};
    for (const format of requested) {
      if (format === 'svg' || format === 'png') {
        for (const [flow,svg] of diagrams) entries[base+'_'+flow+'.'+format] = format === 'png' ? (await raster(svg)).bytes : encoder.encode(svg);
      } else entries[base+'.'+format] = format === 'pdf' ? await pdf(data,diagrams.map(([,svg])=>svg)) : encoder.encode(format === 'md' ? markdown(data) : await html(data));
    }
    const names=Object.keys(entries);
    if (names.length === 1) return { name:names[0],bytes:entries[names[0]],type:types[requested[0]] };
    if (!globalThis.fflate?.zipSync) throw new Error('The ZIP exporter could not start.');
    return { name:base+'.zip',bytes:globalThis.fflate.zipSync(entries,{level:3}),type:types.zip };
  }

  const api = { prepare, filename, markdown, diagram, generate };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.ClaspMapperExport = api;
})();

