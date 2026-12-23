import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze } from '../src/mapper-analysis.mjs';

function run(kind, files) {
  return analyze({ kind, files: Object.entries(files).map(([path, source]) => ({ path, source })) });
}

test('Apps Script connects project globals and records source-backed API targets', async () => {
  const model = await run('apps', {
    'Main.js': 'function doGet() { return load(); }',
    'Data.js': 'function load() { return UrlFetchApp.fetch("https://example.com/export?key=local"); }'
  });
  const entry = model.symbols.find(symbol => symbol.name === 'doGet');
  const load = model.symbols.find(symbol => symbol.name === 'load');
  assert.equal(entry.entry, true);
  assert.ok(model.edges.some(edge => edge.from === entry.id && edge.to === load.id));
  assert.ok(model.externals.some(target => target.name === 'https://example.com/export'));
});

test('relative imports, parameter shadowing, dynamic calls, and initializer reads', async () => {
  const model = await run('github', {
    'src/main.ts': [
      "import { run } from './helper.js';",
      'const base = 12;',
      'const alias = base;',
      'function request(run) { run(); }',
      'function main() { run(); const key = "run"; registry[key](); }'
    ].join('\n'),
    'src/helper.ts': 'export function run() {}'
  });
  const symbol = name => model.symbols.find(item => item.name === name);
  assert.ok(model.edges.some(edge => edge.from === symbol('main').id && edge.to === symbol('run').id));
  assert.ok(!model.edges.some(edge => edge.from === symbol('request').id && edge.to === symbol('run').id));
  assert.ok(model.unresolved.some(item => item.from === symbol('request').id && item.target === 'run'));
  assert.ok(model.unresolved.some(item => item.target === 'registry[key]'));
  assert.ok(model.edges.some(edge => edge.to === symbol('base').id && edge.label === 'reads' && edge.line === 3));
});

test('route registrations retain separate locations and handlers', async () => {
  const model = await run('github', {
    'a.js': 'function a() {} app.get("/same", a);',
    'b.js': 'function b() {} router.get("/same", b);'
  });
  const routes = model.externals.filter(node => node.kind === 'route');
  assert.equal(routes.length, 2);
  for (const route of routes) {
    const handler = model.symbols.find(symbol => symbol.file === route.file);
    assert.ok(model.edges.some(edge => edge.from === route.id && edge.to === handler.id));
  }
});

test('C includes, Dart calls and SQL declarations resolve from syntax', async () => {
  const model = await run('local', {
    'main.c': '#include "helper.h"\nint main() { return read_count(); }',
    'helper.h': 'int read_count() { return 0; }',
    'main.dart': 'void main() { helper(); } void helper() {}',
    'data.sql': 'CREATE TABLE ledger (id INT); CREATE VIEW recent AS SELECT id FROM ledger;'
  });
  assert.ok(model.edges.some(edge => edge.file === 'main.c' && edge.to === 'file:helper.h' && edge.label === 'import'));
  assert.ok(model.edges.some(edge => edge.file === 'main.dart' && edge.label === 'calls'));
  const table = model.symbols.find(symbol => symbol.name === 'ledger');
  assert.ok(model.edges.some(edge => edge.to === table.id && edge.label === 'reads'));
});


test('member calls remain distinct from named imports and free functions', async () => {
  const model = await run('github', {
    'lib.js': 'export function helper() {}',
    'main.js': "import { helper } from './lib.js'; import * as lib from './lib.js';\nfunction main() { helper.invalid(); lib.inner.helper(); lib.helper(); } app.get('/external', external);",
    'main.cpp': 'int run() { return 0; } struct Worker { int run(); }; int main(Worker* w) { return w->run(); }'
  });
  const edges = model.edges.filter(item => item.file === 'main.js' && item.label === 'calls');
  assert.equal(edges.length,1);
  assert.ok(model.unresolved.some(item => item.target === 'helper.invalid'));
  assert.ok(model.unresolved.some(item => item.target === 'lib.inner.helper'));
  assert.ok(model.unresolved.some(item => item.target === 'w->run'));
  assert.ok(model.edges.some(item => item.label === 'registration site'));
  assert.ok(!model.edges.some(item => item.label === 'route handler'));
});

test('module calls use exported targets, shadowed receivers stay unresolved, and HTML script tags are case-insensitive', async () => {
  const model=await run('local',{
    'private.js':'function hidden(){ return 0; } export function visible(){ return hidden(); }',
    'index.js':"import * as lib from './private.js'; lib.hidden(); lib.visible(); function shadow(fetch,app){ fetch('https://shadow.test'); app.get('/private',shadow); }",
    'index.html':'<SCRIPT SRC="https://cdn.example.test/app.js"></SCRIPT><script TYPE=application/json>function sneaky(){}</script>'
  });
  assert.ok(model.unresolved.some(item=>item.target==='lib.hidden'));
  assert.ok(model.edges.some(item=>item.file==='index.js'&&item.label==='calls'&&model.symbols.find(symbol=>symbol.id===item.to)?.name==='visible'));
  assert.ok(!model.externals.some(item=>item.name.includes('shadow.test') || item.name.includes('/private')));
  assert.ok(model.externals.some(item=>item.name.includes('cdn.example.test')));
  assert.ok(!model.symbols.some(item=>item.name==='sneaky'));
});
