import assert from 'node:assert/strict';
import test from 'node:test';
import core from '../src/mapper-ai.js';
import snapshots from '../src/mapper-sources.js';

const { providers, createService } = core;
const key = 'test-key-only-never-a-real-provider-key';
const owner = { owner:'document-1' };
const fakeSource = [
  'const beyondExcerpt = "another private value";',
  'function run() {',
  '  const apiKey = "synthetic-assignment-value";',
  '  const label = "' + key + '";',
  '  const extra = "ghp_TestValueOnly1234567890";',
  '  return label.length + extra.length;',
  '}',
  'const details = "this stays in the selected excerpt";',
  'const onlyOutside = "not shared";',
  'const tail = "outside the selected snippet";'
].join('\n');

const fixtures = {
  openai:{ path:'/v1/responses',response:{output:[{content:[{type:'output_text',text:'Verified explanation'}]}],usage:{input_tokens:19,output_tokens:6}} },
  claude:{ path:'/v1/messages',response:{content:[{type:'text',text:'Verified explanation'}],usage:{input_tokens:19,output_tokens:6}} },
  gemini:{ path:':generateContent',response:{candidates:[{content:{parts:[{text:'hidden thinking',thought:true},{text:'Verified explanation'}]}}],
    usageMetadata:{promptTokenCount:19,candidatesTokenCount:6}} },
  openrouter:{ path:'/api/v1/chat/completions',response:{choices:[{message:{content:'Verified explanation'}}],
    usage:{prompt_tokens:19,completion_tokens:6}} }
};
function harness(provider = 'openai', mode) {
  const requests = [];
  let state;
  let liveId = 'captured-ref';
  const files = [{path:'private.js',source:fakeSource},{path:'.env',source:'SECRET=unused\nPUBLIC=true'},
    {path:'tiny.js',source:'const only = 1;\n\n'}];
  const service = createService({
    readState: () => state,
    writeState: value => { state = structuredClone(value); },
    getSnapshot(id) {
      if (id !== liveId) throw new Error('Snapshot is no longer current.');
      return { id:liveId, snapshot:{ kind:'github',title:'private repository',ref:'feature/main',files } };
    },
    isSensitive:snapshots.sensitiveFile,
    browser:true,
    async fetcher(url,options) {
      requests.push({url,...options,body:options.body && JSON.parse(options.body)});
      if (mode && options.method === 'POST') return new Response('opaque provider log content', {status:mode});
      return Response.json(options.method === 'POST' ? fixtures[provider].response : {});
    }
  });
  const invoke = (action,input,context=owner) => service.handle(action,input,context);
  return { requests, invoke, connect: (overrides={}) => invoke('connect',{
    provider,model:providers[provider].model,key,paid:true,...overrides
  }), preview: (task='explain',path='private.js') => invoke('preview',{
    snapshotId:liveId,selection:{path,line:path==='private.js'?4:1},task
  }), replace: () => { liveId = 'different-ref'; }, editSource: source => { files[0].source = source; } };
}

for (const [provider,fixture] of Object.entries(fixtures)) test(provider + ' sends only the reviewed excerpt', async () => {
  const { requests,connect,preview,invoke } = harness(provider);
  assert.deepEqual(await invoke('status'),{connection:null});
  assert.equal(requests.length,0);
  assert.deepEqual((await connect()).connection,{provider,model:providers[provider].model});
  assert.equal(requests[0].method,'GET');
  assert.equal(requests[0].body,undefined);
  const { consent } = await preview('review');
  assert.equal(consent.provider,provider);
  assert.match(consent.source,/selected excerpt/);
  assert.ok(consent.redacted >= 3);
  assert.equal(requests.length,1);
  await assert.rejects(invoke('send',{id:consent.id},{owner:'wrong-doc'}),/preview has expired or changed/);
  assert.equal(requests.length,1);
  const { result } = await invoke('send',{id:consent.id});
  assert.equal(result.text,'Verified explanation');
  assert.equal(result.inputTokens,19);
  assert.equal(result.outputTokens,6);
  const post = requests[1];
  assert.equal(new URL(post.url).origin,providers[provider].origin);
  assert.ok(post.url.endsWith(fixture.path));
  assert.equal(post.redirect,'error');
  assert.equal(post.credentials,'omit');
  assert.ok(Object.values(post.headers).some(value => value.includes(key)));
  assert.ok(!post.url.includes(key));
  const payload = JSON.stringify(post.body);
  const excerpt = provider === 'openai' ? post.body.input : provider === 'gemini' ? post.body.contents[0].parts[0].text :
    post.body.messages.find(message => message.role === 'user').content;
  assert.equal(excerpt,'Numbered source excerpt:\n'+consent.source);
  for (const secret of [key,'synthetic-assignment-value','ghp_TestValueOnly1234567890','outside the selected snippet','private repository','feature/main','private.js']) {
    assert.ok(!payload.includes(secret),secret);
  }
  if (provider === 'openai') assert.equal(post.body.store,false);
  if (provider === 'openrouter') assert.equal(post.body.provider.data_collection,'deny');
  await assert.rejects(invoke('send',{id:consent.id}),/preview has expired or changed/);
  assert.equal(requests.length,2);
});

test('tiny files, credential files, and unpaid Gemini fail before sharing', async () => {
  const ai = harness('gemini');
  await assert.rejects(ai.connect({paid:false}),/active Cloud Billing/);
  assert.equal(ai.requests.length,0);
  await ai.connect();
  await assert.rejects(ai.preview('explain','tiny.js'),/entire file/);
  await assert.rejects(ai.preview('explain','.env'),/No shareable source/);
  assert.equal(ai.requests.length,1);
});

test('cancellation, key changes, and replaced snapshots invalidate previews', async () => {
  const ai = harness();
  await ai.connect();
  let { consent } = await ai.preview();
  await ai.invoke('cancel',{id:consent.id});
  await assert.rejects(ai.invoke('send',{id:consent.id}),/preview has expired or changed/);
  ({ consent } = await ai.preview());
  await ai.connect({key:'another-synthetic-provider-key'});
  await assert.rejects(ai.invoke('send',{id:consent.id}),/preview has expired or changed/);
  ({ consent } = await ai.preview());
  ai.replace();
  await assert.rejects(ai.invoke('send',{id:consent.id}),/no longer current/);
  assert.equal(ai.requests.filter(request => request.method === 'POST').length,0);
});

test('provider errors expose status only and do not retry the paid request', async () => {
  const ai = harness('openai',429);
  await ai.connect();
  const { consent } = await ai.preview();
  await assert.rejects(ai.invoke('send',{id:consent.id}),/rate limit or quota/);
  await assert.rejects(ai.invoke('send',{id:consent.id}),/preview has expired or changed/);
  assert.equal(ai.requests.filter(request => request.method === 'POST').length,1);
});


test('multiline assignments and continuation fragments are redacted', async () => {
  const ai = harness();
  await ai.connect();
  ai.editSource([
    'const password = ' + String.fromCharCode(96) + 'start',
    'SYNTHETIC_MULTILINE_VALUE',
    'end' + String.fromCharCode(96) + ';',
    'const settings = { Authorization:',
    '  "SYNTHETIC_AUTH_VALUE" };',
    'function main() { return 123; }',
    'const leaveOutside = 42;'
  ].join('\n'));
  const { consent } = await ai.preview();
  assert.ok(consent.redacted >= 5);
  assert.ok(!consent.source.includes('SYNTHETIC_'));
  assert.ok(snapshots.sensitiveFile('fixtures/service-account.json'));
  assert.ok(snapshots.sensitiveFile('.aws/config'));
});

test('reviewed excerpt bytes must match at confirmation even for the same snapshot ID', async () => {
  const ai = harness();
  await ai.connect();
  const { consent } = await ai.preview();
  ai.editSource(fakeSource.replace('return label.length','return 123 + label.length'));
  await assert.rejects(ai.invoke('send',{id:consent.id}),/excerpt changed/);
  await assert.rejects(ai.invoke('send',{id:consent.id}),/preview has expired or changed/);
  assert.equal(ai.requests.filter(request => request.method === 'POST').length,0);
});
