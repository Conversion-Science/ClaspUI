import assert from 'node:assert/strict';
import test from 'node:test';
import exported from '../src/mapper-export.js';
import zip from '../src/mapper-vendor/fflate.umd.js';

const sha='a'.repeat(40);
const snapshot={kind:'github',repo:'northstar',owner:'example',ref:'feature/export',sha,title:'Fixture <map>',
  capturedAt:'2026-12-23T05:00:00Z',scope:'src',files:[{path:'src/main.ts',source:'PRIVATE_SOURCE_X'}]};
const analysis={
  files:[{id:'a',kind:'file',file:'src/main.ts',path:'src/main.ts',name:'main.ts',coverage:'parsed',symbols:['b','c'],
    source:'PRIVATE_SOURCE_X',url:'https://untrusted.invalid/'},{id:'d',kind:'file',file:'src/helper.ts',path:'src/helper.ts',name:'helper.ts',symbols:['e']}],
  symbols:[{id:'b',name:'main',kind:'function',file:'src/main.ts',line:2,entry:true,note:'PRIVATE_SOURCE_X'},
    {id:'c',name:'unrelated',kind:'function',file:'src/main.ts',line:9},{id:'e',name:'helper',kind:'function',file:'src/helper.ts',line:4}],
  externals:[{id:'f',name:'Library',kind:'dependency'}],
  edges:[{from:'b',to:'e',file:'src/main.ts',line:3,label:'calls',confidence:'inferred'},
    {from:'c',to:'f',file:'src/main.ts',line:10,label:'calls',confidence:'explicit'}],
  unresolved:[{from:'b',file:'src/main.ts',line:5,target:'missing'}],unresolvedCount:1
};
const context={snapshot,analysis,selected:'b'};

test('projection excludes source, arbitrary links, and unrelated selection data', () => {
  const data=exported.prepare(context,'selection');
  assert.deepEqual(data.model.symbols.map(item=>item.name),['main','helper']);
  assert.equal(data.model.edges.length,1);
  assert.equal(data.model.files[0].url,'https://github.com/example/northstar/blob/'+sha+'/src/main.ts');
  const serialized=JSON.stringify(data);
  for(const text of ['PRIVATE_SOURCE_X','untrusted.invalid','unrelated','Library'])assert.ok(!serialized.includes(text),text);
  const md=exported.markdown(data);
  assert.match(md,/src\/main\.ts#L2/);
  assert.match(md,/missing/);
  assert.match(exported.filename(data.info),/^northstar--feature-export--aaaaaaaaaaaa--2026-12-23--selection--main$/);
});

test('full-scope Markdown and static SVG carry both relationship sets and escape names', () => {
  const data=exported.prepare(context,'full');
  assert.equal(data.model.edges.length,2);
  const svg=exported.diagram(data);
  assert.match(svg,/Fixture &lt;map&gt;/);
  assert.match(svg,/stroke-dasharray/);
  assert.doesNotMatch(svg,/PRIVATE_SOURCE_X/);
});

test('single format is direct and multiple formats are a ZIP', async () => {
  globalThis.fflate=zip;
  const data=exported.prepare(context,'full');
  const single=await exported.generate(data,['md']);
  assert.match(single.name,/\.md$/);
  const bundle=await exported.generate(data,['md','svg']);
  assert.match(bundle.name,/\.zip$/);
  const records=zip.unzipSync(bundle.bytes);
  assert.deepEqual(Object.keys(records).sort(),[bundle.name.replace('.zip','.md'),bundle.name.replace('.zip','.svg')]);
});

test('Apps Script filename includes date, script ID, project, and selected file', () => {
  const data=exported.prepare({...context,snapshot:{kind:'apps',title:'Spend Tally',projectId:'script_test_12',capturedAt:'2026-12-23'},selected:'a'},'selection');
  assert.match(exported.filename(data.info),/^2026-12-23--script_test_12--Spend-Tally--selection--main\.ts$/);
  assert.ok(!data.model.files[0].url);
});

test('selected containers include descendants and hide dynamic source expressions', () => {
  const files=[{...analysis.files[0],symbols:['b','c','e']},{...analysis.files[1],path:'src/rate).ts',file:'src/rate).ts',symbols:[]}];
  const altered={...analysis,files,symbols:[{...analysis.symbols[0],kind:'class'},
    {...analysis.symbols[1],kind:'method',parent:'b'},{...analysis.symbols[2],parent:'c',file:'src/main.ts'}],
  edges:[{from:'c',to:'d',label:'imports',confidence:'explicit'}],
  unresolved:[{from:'b',target:'registry["literal-from-source"]',line:2}],unresolvedCount:1};
  const picked=exported.prepare({...context,analysis:altered},'selection');
  assert.equal(picked.model.symbols.length,3);
  assert.doesNotMatch(JSON.stringify(picked),/literal-from-source/);
  assert.match(exported.markdown(picked),/rate%29\.ts/);
});

test('large flat graphs preserve links between files and keep provenance in long filenames', () => {
  const files=Array.from({length:20},(_,i)=>({id:'f'+i,kind:'file',path:'Script'+i+'.gs',file:'Script'+i+'.gs',name:'Script'+i+'.gs',symbols:['a'+i,'b'+i]}));
  const symbols=files.flatMap((file,i)=>['a','b'].map(kind=>({id:kind+i,kind:'function',name:kind+i,file:file.path})));
  const svg=exported.diagram(exported.prepare({snapshot,analysis:{files,symbols,externals:[],edges:[
    {from:'a0',to:'a7',label:'calls',confidence:'explicit'},
    {from:'b7',to:'b0',label:'calls',confidence:'inferred'}
  ],unresolved:[],unresolvedCount:0}},'full'));
  assert.match(svg,/Folder overview/);
  assert.match(svg,/Script7\.gs/);
  assert.equal((svg.match(/marker-end=/g)||[]).length,2);
  const name=exported.filename({kind:'github',repo:'_'+ 'x'.repeat(100),ref:'y'.repeat(100),sha,
    selection:'z'.repeat(100),capturedAt:'2026-12-23'});
  assert.match(name,/--aaaaaaaaaaaa--2026-12-23--selection--/);
  assert.ok(name.length<175);
});

test('export diagrams keep snapshot provenance and private API paths stay out of artifacts', () => {
  const privateModel={...analysis,externals:[...analysis.externals,{id:'api',kind:'external API',name:'https://api.example.test/opaque-tenant-value'}]};
  const data=exported.prepare({snapshot:{...snapshot,detail:'PR #7 example:feature → example:main'},analysis:privateModel},'full');
  assert.doesNotMatch(JSON.stringify(data),/opaque-tenant-value/);
  assert.match(exported.markdown(data),/PR \\#7/);
  assert.match(exported.markdown(data),/https:\/\/api.example.test/);
  assert.match(exported.diagram(data),/feature\/export · aaaaaaaaaaaa · 2026-12-23 · Scope: src/);
  const apps=exported.prepare({snapshot:{kind:'apps',title:'Fixture',projectId:'example-script',capturedAt:'2026-12-23'},analysis},'full');
  assert.match(exported.markdown(apps),/Script ID: example\\-script/);
  assert.match(exported.diagram(apps),/example-script · 2026-12-23/);
});
