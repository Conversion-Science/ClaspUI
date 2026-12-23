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

  function pinnedUrl(snapshot,path) {
    const repo = snapshot.contentRepo || (snapshot.owner && snapshot.repo ? snapshot.owner + '/' + snapshot.repo : '');
    if (!pinnedSha(snapshot.sha) || !/^[\w.-]+\/[\w.-]+$/.test(repo) || knownTokensIn(repo) || knownTokensIn(path)) return undefined;
    const parts = path.split('/');
    if (repo.split('/').some(part => part === '..' || part === '.') ||
        parts.some(part => !part || part === '..' || part === '.' || part.includes('\\') || /[\u0000-\u001f\u007f]/.test(part))) return undefined;
    return 'https://github.com/' + repo + '/blob/' + snapshot.sha + '/' + parts.map(part=>encodeURIComponent(part).replace(/[()]/g,char=>char==='('?'%28':'%29')).join('/');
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
    const info = { kind:safe(snapshot.kind),title:safe(snapshot.title) || 'Code Mapper',
      ref:safe(snapshot.ref),detail:safe(snapshot.detail),sha:pinnedSha(snapshot.sha),scope:safe(snapshot.scope),projectId:safe(snapshot.projectId),
      capturedAt:safe(snapshot.capturedAt),repo:safe(snapshot.repo),selection:seed ? projected(seed).name : '',
      selectionId:seed ? publicId.get(seed.id) : publicId.get(selected) };
    return { info,model };
  }

  function filename(info) {
    const date = /^\d{4}-\d{2}-\d{2}/.exec(info.capturedAt)?.[0] || 'undated';
    const parts = info.kind === 'github' ? [token(info.repo || info.title).slice(0,44),token(info.ref).slice(0,44),info.sha?.slice(0,12),date] :
      info.kind === 'apps' ? [date,token(info.projectId).slice(0,56),token(info.title).slice(0,52)] : [token(info.title).slice(0,70),date];
    if (info.selection) parts.push('selection',token(info.selection).slice(0,36));
    return parts.filter(Boolean).join('--') || 'code-mapper';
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

  function diagram({info,model}) {
    const items = nodesOf(model);
    const aggregate = items.length > 42;
    let nodes = items;
    let edges = model.edges;
    if (aggregate) {
      const groups = new Map(), assignment = new Map();
      for (const item of items) {
        const parts = (item.file || '').split('/');
        const label = item.file ? (parts.length > 1 ? parts[0]+'/' : parts[0]) : 'External dependencies';
        if (!groups.has(label)) groups.set(label,{id:'group-'+groups.size,name:label,kind:'group',count:0});
        groups.get(label).count++;
        assignment.set(item.id,groups.get(label).id);
      }
      nodes = [...groups.values()];
      if (nodes.length > 39) {
        const other = {id:'group-other',name:'Other folders',kind:'group',count:0};
        const rest = new Set(nodes.slice(38).map(item=>item.id));
        for (const item of nodes.slice(38)) other.count += item.count;
        for (const [id,group] of assignment) if (rest.has(group)) assignment.set(id,other.id);
        nodes = [...nodes.slice(0,38),other];
      }
      const links = new Map();
      for (const edge of edges) {
        const from = assignment.get(edge.from),to = assignment.get(edge.to);
        if (from === to) continue;
        const key = from+':'+to;
        if (!links.has(key)) links.set(key,{from,to,count:0,confidence:'explicit'});
        const link = links.get(key);
        link.count++;
        if (edge.confidence === 'inferred') link.confidence = 'inferred';
      }
      edges = [...links.values()];
    }
    const columns = Math.min(3,Math.max(1,nodes.length)), w=Math.max(630,columns*305+60), h=Math.max(240,204+Math.ceil(nodes.length/columns)*92);
    const uniqueEdges=new Map();
    for (const edge of edges) {
      const key=edge.from+'\u0000'+edge.to;
      if (!uniqueEdges.has(key) || edge.confidence === 'inferred') uniqueEdges.set(key,edge);
    }
    const positions = new Map(nodes.map((node,index) => [node.id,{x:30+(index%columns)*305,y:151+Math.floor(index/columns)*92}]));
    const clipped = (value,max=34) => value.length > max ? value.slice(0,max-1)+'…' : value;
    const title = esc(clipped(info.title,72));
    const ref = [info.ref,info.sha.slice(0,12),info.projectId,info.capturedAt.slice(0,10)].filter(Boolean).join(' · ');
    const scopeText = info.selection ? 'Selection: '+info.selection : info.scope ? 'Scope: '+info.scope : 'Full captured map';
    const links = [...uniqueEdges.values()].map(edge => {
      const a = positions.get(edge.from),b = positions.get(edge.to);
      if (!a || !b) return '';
      let path;
      const sx=a.x+138,ex=b.x+138;
      if (a.y === b.y) {
        const corridor = a.y - 14;
        path = 'M '+sx+' '+a.y+' V '+corridor+' H '+ex+' V '+(b.y-2);
      } else {
        const down = b.y > a.y;
        const sy = down ? a.y+48 : a.y;
        const ey = down ? b.y-2 : b.y+50;
        const start = sy + (down ? 12 : -12), end = ey + (down ? -12 : 12);
        const channel = Math.max(a.x,b.x)+289;
        path = 'M '+sx+' '+sy+' V '+start+' H '+channel+' V '+end+' H '+ex+' V '+ey;
      }
      return '<path d="'+path+'" fill="none" stroke="#69849a" stroke-width="1.4"'+
        (edge.confidence === 'inferred'?' stroke-dasharray="4 3"':'')+' marker-end="url(#arrow)"/>';
    }).join('');
    const cards = nodes.map(node => {
      const {x,y}=positions.get(node.id);
      return '<g><title>'+esc(node.name)+'</title><rect x="'+x+'" y="'+y+'" width="276" height="48" rx="7" fill="#edf4fa" stroke="#7c98ad"/>'+
        '<text x="'+(x+11)+'" y="'+(y+18)+'" font-size="14" font-weight="600">'+esc(clipped(node.name))+'</text>'+
        '<text x="'+(x+11)+'" y="'+(y+36)+'" font-size="11">'+esc(clipped(node.count ? node.count+' mapped entries' : [node.kind,position(node)].filter(Boolean).join(' · '),46))+'</text></g>';
    }).join('');
    return '<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'"><title>'+title+'</title>'+
      '<defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#69849a"/></marker></defs>'+
      '<rect width="100%" height="100%" fill="#fff"/><g font-family="Arial, sans-serif" fill="#183247">'+
      '<text x="30" y="45" font-size="24" font-weight="700">'+title+'</text><text x="30" y="73" font-size="13">'+
      esc(model.files.length+' files · '+model.symbols.length+' symbols · '+model.edges.length+' relationships')+'</text>'+
      '<text x="30" y="93" font-size="12">'+esc(clipped([ref,scopeText].filter(Boolean).join(' · '),90))+'</text>'+
      '<text x="30" y="118" font-size="12">'+esc(aggregate ? 'Folder overview. Full detail is available in Markdown or interactive HTML.' :
        nodes.length ? 'Dashed arrows indicate inferred connections.' : 'No mapped nodes in this scope.')+'</text>'+links+cards+'</g></svg>';
  }

  async function raster(svg, format = 'image/png') {
    const url = URL.createObjectURL(new Blob([svg],{type:types.svg}));
    try {
      const image = new Image();
      await new Promise((resolve,reject) => {
        image.onload=resolve;image.onerror=()=>reject(new Error('Could not render the export diagram.'));image.src=url;
      });
      const canvas = document.createElement('canvas');
      canvas.width=image.naturalWidth*2; canvas.height=image.naturalHeight*2;
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,format,0.87));
      if (!blob) throw new Error('Could not encode the export diagram.');
      return { bytes:new Uint8Array(await blob.arrayBuffer()), width:canvas.width,height:canvas.height };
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

  async function pdf(data, svg) {
    const PDF = globalThis.jspdf?.jsPDF;
    if (!PDF) throw new Error('The PDF exporter could not start.');
    const preview = await raster(svg,'image/jpeg');
    const doc = new PDF({unit:'pt',format:'a4',compress:true,putOnlyUsedFonts:true});
    const width=doc.internal.pageSize.getWidth(),height=doc.internal.pageSize.getHeight();
    const scale=Math.min((width-56)/preview.width,(height-56)/preview.height);
    doc.setProperties({title:'ClaspUI Code Mapper'});
    doc.addImage(preview.bytes,'JPEG',28,28,preview.width*scale,preview.height*scale);
    const rows=textRows(data).flatMap(row=>Array.from(row.matchAll(/[\s\S]{1,87}/gu),match=>match[0]).concat(row===''?['']:[]));
    for (let index=0;index<rows.length;index+=55) {
      doc.addPage();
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
        doc.addImage(canvas.toDataURL('image/jpeg',0.83),'JPEG',0,0,width,height);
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
    const [css,source] = await Promise.all([read('mapper-ui.css'),read('mapper-ui.js')]);
    const quoted = JSON.stringify(data).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
    const bootstrap = 'const share=JSON.parse(document.getElementById("map-data").textContent);' +
      'const pane=ClaspMapperUI.mount(document.getElementById("map"));' +
      'pane.setSnapshot({files:share.model.files},{analysis:share.model,view:{selected:share.info.selectionId}});';
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
      '<title>'+esc(data.info.title)+'</title><style>body{font:15px system-ui,sans-serif;margin:20px;color:#172b3d} main{max-width:1100px;margin:auto}</style><style>'+
      css.replace(/<\/style/gi,'<\\/style')+'</style></head><body><main><h1>'+esc(data.info.title)+'</h1><p>'+
      summary(data.info,data.model).map(esc).join(' · ')+'</p><section id="map" aria-label="Exported code map"></section></main>'+
      '<script type="application/json" id="map-data">'+quoted+'</script><script>'+source.replace(/<\/script/gi,'<\\/script')+'</script><script>'+bootstrap+'</script></body></html>';
  }

  async function generate(data, formats) {
    const requested=[...new Set(formats)];
    if (!requested.length || requested.some(format=>!['md','svg','pdf','png','html'].includes(format))) throw new Error('Choose at least one export format.');
    const base=filename(data.info);
    const svg=requested.some(format=>['svg','pdf','png'].includes(format)) ? diagram(data) : '';
    const entries={};
    for (const format of requested) {
      entries[base+'.'+format] = format === 'pdf' ? await pdf(data,svg) :
        format === 'png' ? (await raster(svg)).bytes :
        encoder.encode(format === 'md' ? markdown(data) : format === 'html' ? await html(data) : svg);
    }
    if (requested.length === 1) {
      const format=requested[0],name=base+'.'+format;
      return { name,bytes:entries[name], type:types[format] };
    }
    if (!globalThis.fflate?.zipSync) throw new Error('The ZIP exporter could not start.');
    return { name:base+'.zip',bytes:globalThis.fflate.zipSync(entries,{level:3}),type:types.zip };
  }

  const api = { prepare, filename, markdown, diagram, generate };
  if (typeof module !== 'undefined') module.exports = api;
  else globalThis.ClaspMapperExport = api;
})();

