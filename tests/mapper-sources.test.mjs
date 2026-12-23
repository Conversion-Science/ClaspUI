import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import snapshots from '../src/mapper-sources.js';
import desktop from '../src/mapper-desktop.js';

const sha = 'a'.repeat(40), tree = 'b'.repeat(40), folder = 'c'.repeat(40);

test('PR captures apply the chosen folder to the pinned fork head', async () => {
  const requests = [];
  const request = async endpoint => {
    requests.push(endpoint);
    if (endpoint === '/repos/base/project/pulls/4') return { number:4,
      head:{ repo:{full_name:'fork/project'},ref:'feature',sha,label:'fork:feature' },base:{label:'base:main'} };
    if (endpoint === '/repos/fork/project/commits/'+sha) return { commit:{tree:{sha:tree}} };
    if (endpoint === '/repos/fork/project/git/trees/'+tree) return {tree:[{type:'tree',path:'src',sha:folder}]};
    if (endpoint === '/repos/fork/project/git/trees/'+folder+'?recursive=1') return {tree:[{type:'blob',path:'main.js',size:12,sha:'blob'}]};
    if (endpoint === '/repos/fork/project/git/blobs/blob') return {size:12,encoding:'base64',content:Buffer.from('const x = 1;').toString('base64')};
    throw Error(endpoint);
  };
  const target=await snapshots.resolveGithub(request,{owner:'base',repo:'project',route:'pull',parts:['4'],scope:'/src//'});
  assert.equal(target.scope,'src');
  const captured=await snapshots.captureGithub(request,target,false);
  assert.equal(captured.files[0].url,'https://github.com/fork/project/blob/'+sha+'/src/main.js');
  assert.ok(!requests.includes('/repos/fork/project/git/trees/'+tree+'?recursive=1'));
});

test('restored snapshots never build a pinned link from ambiguous repositories', () => {
  const base={kind:'github',title:'Fixture',sha,files:[{path:'src/main.js'}]};
  for(const contentRepo of ['owner/.','owner/..','owner/name/extra']){
    assert.equal(snapshots.parseSnapshot(JSON.stringify({...base,contentRepo})).files[0].url,undefined);
  }
  assert.equal(snapshots.parseSnapshot(JSON.stringify({...base,contentRepo:'owner/repo'})).files[0].url,
    'https://github.com/owner/repo/blob/'+sha+'/src/main.js');
});

test('working captures exclude credential files, oversized files and binary source', async t => {
  const folder=await mkdtemp(path.join(os.tmpdir(),'claspui-read-test-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  await writeFile(path.join(folder,'a.js'),'const k = 42;');
  await writeFile(path.join(folder,'b.js'),Buffer.alloc(256*1024+1,97));
  await writeFile(path.join(folder,'c.bin'),Buffer.from([97,0,98]));
  await writeFile(path.join(folder,'.env'),'SYNTHETIC_TEST_VALUE');
  const files=new Map((await desktop.localFiles(folder)).map(file=>[file.path,file]));
  assert.equal(files.get('a.js').source,'const k = 42;');
  assert.equal(files.get('b.js').omitted,'size limit');
  assert.equal(files.get('c.bin').omitted,'binary');
  assert.equal(files.get('.env').omitted,'credential file');
});

