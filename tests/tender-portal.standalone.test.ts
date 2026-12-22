import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import Fastify from 'fastify';
import { MockAgent, getGlobalDispatcher, setGlobalDispatcher } from 'undici';
import { config } from '@aihot/backend/config';
import { registerAdminStudioSeoGeo } from '../apps/api/src/routes/admin-studio-seo-geo.ts';

const path = '/api/admin/studio/seo-geo/tender-probe';
const sample = (file:string) => readFile(new URL('./fixtures/tender-portals/'+file,import.meta.url),'utf8');
const oregonUrl = 'https://bidlocker.us/a/oregonmetro/details/6685_4683___Led_Wall_Infrastructure___Oregon_Convention_Center';

test('tender route normalizes five real portal notices offline and guards a single online read', async t => {
  const app = Fastify();
  registerAdminStudioSeoGeo(app);
  const undici = new MockAgent();
  undici.disableNetConnect();
  const previous = {dispatcher:getGlobalDispatcher(),admin:config.devAdmin,proxy:config.egressProxyUrl,
    private:config.allowPrivateNetworkFetch,collect:process.env.COLLECT_ENABLED};
  t.after(async () => {
    setGlobalDispatcher(previous.dispatcher);
    config.devAdmin = previous.admin;
    config.egressProxyUrl = previous.proxy;
    config.allowPrivateNetworkFetch = previous.private;
    if (previous.collect === undefined) delete process.env.COLLECT_ENABLED;
    else process.env.COLLECT_ENABLED = previous.collect;
    await app.close();
    await undici.close();
  });
  setGlobalDispatcher(undici);
  config.devAdmin = {displayName:'Tender route test'};
  config.egressProxyUrl = null;
  config.allowPrivateNetworkFetch = true;

  const post = (payload:object) => app.inject({method:'POST',url:path,payload,headers:{'x-csrf-token':'dev'}});
  const online = {mode:'online',portal:'Oregon Metro',url:oregonUrl,confirmed:true};
  const oregon = await sample('oregon-metro-4683.html');
  const faTenderJson = await sample('find-a-tender-040716-2025.ocds.json');
  const faTenderXml = await sample('find-a-tender-040716-2025.archive.xml');
  const shell = await sample('sam-b8b927e49b424f9eaa40119f3f0ca523.shell.html');
  const rdf = await sample('ted-143640-2026.cellar.rdf.xml');

  const upstream = undici.get(new URL(oregonUrl).origin);
  const route = new URL(oregonUrl).pathname;
  upstream.intercept({path:route}).reply(200,oregon);
  for (const setting of ['false',undefined] as const) {
    if (setting === undefined) delete process.env.COLLECT_ENABLED;
    else process.env.COLLECT_ENABLED = setting;
    const result = await post(online);
    assert.equal(result.statusCode,409);
    assert.equal(result.json().status,409);
    assert.equal(undici.pendingInterceptors().length,1);
  }

  const cases = [
    {text:oregon, scope:/electrical power distribution/, deadline:'Dec 8, 2026 2:00PM', timezone:'Pacific Standard Time'},
    {text:await sample('canadabuys-bcs25-tl-01.html'), scope:/LED display boards at BC Place/, deadline:'2024/10/07 19:00 EDT', timezone:'EDT'},
    {text:faTenderJson, lot:'2', scope:/5m x 3m LED screen/, deadline:'2025-07-28T12:00:00+01:00', timezone:'+01:00'},
    {text:faTenderXml, lot:'2', scope:/5m x 3m LED screen/, deadline:'2025-07-28T12:00:00+01:00', timezone:'+01:00'},
    {text:await sample('sam-b8b927e49b424f9eaa40119f3f0ca523.csv'), scope:/commercial-grade indoor direct-view LED video wall/, deadline:'2026-12-18T10:00:00-05:00', timezone:'-05:00'},
    {text:await sample('ted-143640-2026.search.json'), scope:/LED Display services - EU Presidency 2026/},
  ];
  for (const {text,lot,scope,deadline,timezone} of cases) {
    const response = await post({mode:'offline',text,lot});
    assert.equal(response.statusCode,200,response.body);
    const {clauses} = response.json();
    assert.match(clauses.scope,scope);
    assert.equal(clauses.deadline,deadline);
    assert.equal(clauses.timezone,timezone);
    assert.equal(clauses.lot,lot);
  }

  for (const text of [faTenderJson,faTenderXml,'Lot: east\nLot: west']) {
    const result = await post({mode:'offline',text});
    assert.equal(result.statusCode,422);
    assert.equal(result.json().status,422);
    assert.match(result.json().detail,/单一标段/);
  }
  for (const [text,detail] of [[shell,/显示程序.*粘贴公告正文/],[rdf,/单条查询结果/],['<main></main>',/粘贴公告正文/]] as const) {
    const result = await post({mode:'offline',text});
    assert.equal(result.statusCode,422);
    assert.equal(result.json().status,422);
    assert.match(result.json().detail,detail);
  }
  const canadaCopy = await post({mode:'offline',text:'Description\nNOI - Centre Hung LED Display Boards Replacement\nClosing date and time 2024/10/07 19:00 EDT'});
  assert.equal(canadaCopy.statusCode,200,canadaCopy.body);
  assert.deepEqual(canadaCopy.json().clauses,{
    scope:'NOI - Centre Hung LED Display Boards Replacement',deadline:'2024/10/07 19:00 EDT',timezone:'EDT',
  });
  const ftsCopy = await post({mode:'offline',lot:'1',
    text:'Lot 1. Christmas Lights Switch On\nDescription\nStage\nLot 2. Big Day Out\nDescription\nMobile screen\nTender submission deadline\n28 July 2025, 12:00pm'});
  assert.equal(ftsCopy.statusCode,200,ftsCopy.body);
  assert.deepEqual(ftsCopy.json().clauses,{scope:'Stage',deadline:'28 July 2025, 12:00pm',lot:'1'});
  const manual = await post({mode:'offline',text:'采购范围：LED video wall\nElectrical requirements: 240 V'});
  assert.equal(manual.statusCode,200);
  assert.deepEqual(manual.json().clauses,{scope:'LED video wall',electrical:'240 V'});

  process.env.COLLECT_ENABLED = 'true';
  const wrongOrigin = await post({...online,url:'https://bidlocker.us/a/other/details/1'});
  assert.equal(wrongOrigin.statusCode,400);
  const accepted = await post(online);
  assert.equal(accepted.statusCode,200,accepted.body);
  const offline = await post({mode:'offline',text:oregon});
  assert.deepEqual(accepted.json().clauses,offline.json().clauses);
  upstream.intercept({path:route}).reply(403,' ');
  const denied = await post(online);
  assert.equal(denied.statusCode,403);
  assert.equal(denied.json().status,403);
  assert.match(denied.json().detail,/HTTP 403.*粘贴公告原文/);
  undici.assertNoPendingInterceptors();
});
