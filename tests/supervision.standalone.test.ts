import assert from 'node:assert/strict';
import { test } from 'node:test';
import { probe } from '../packages/backend/src/studio/live-url-sentinel.ts';
import { dailyCards } from '../packages/backend/src/studio/operator-decision-cards.ts';
import { assessSample } from '../packages/backend/src/studio/geo-citation-batch.ts';
import { checkMedia, coldRequests } from '../scripts/supervision/preview-checks.ts';
import { createHash } from 'node:crypto';

const url = 'https://www.chipshowledusa.com/guide/';
const target = {url,state:'live' as const};
const page = '<link rel="canonical" href="'+url+'"><script type="application/ld+json">{"@type":"Article"}</script><body>Screen</body>';
test('public probes distinguish region, text, canonical, schema, robots, transient failures and planned loss', async () => {
  const read = async (html:string, status=200, t=target) => probe(t, async()=>new Response(html,{status,headers:{'content-type':'text/html'}}));
  assert.deepEqual((await read(page)).issues,[]);
  assert.deepEqual((await read('',404)).issues,['HTTP_404']);
  for (const [html,issue] of [[page.replace(url,url+'wrong/'),'CANONICAL'],[page+'屏','CJK'],[page+' CE / EN 55032','REGION'],[page+' 230 V / 50 Hz','REGION'],['<p>Page</p>','SCHEMA'],[page+'<meta name="robots" content="noindex">','ROBOTS']]) {
    assert.ok((await read(html)).issues.includes(issue),issue);
  }
  const eu = {url:'https://chipshow.eu/guide/',state:'live' as const};
  assert.ok((await probe(eu,async()=>new Response(page+' UL 48 FCC'))).issues.includes('REGION'));
  assert.ok(!(await read(page+' Local electronic message center (EMC) rules.')).issues.includes('REGION'));
  assert.ok(!(await probe(eu,async()=>new Response(page+' Datasheet leakage below 1 mA at 240 V AC.'))).issues.includes('REGION'));
  assert.ok((await probe(eu,async()=>new Response(page+' Use a 120 V branch circuit.'))).issues.includes('REGION'));
  assert.deepEqual((await probe(target,async()=>{throw new DOMException('late','TimeoutError')})).issues,['TIMEOUT']);
});
test('one daily urgent card absorbs four incidents while technical noise stays silent',()=>{
  const row = {url,state:'live' as const, issues:['HTTP_404'],status:404};
  const input = {pages:[], probes:[...Array.from({length:5},(_,i)=>({...row,url:url+i})),{...row,state:'planned' as const},{...row,issues:['TIMEOUT']}], geo:[], blockers:[]};
  const result=dailyCards('2026-12-07',input);
  assert.equal(result.cards.length,1);
  assert.equal(result.cards[0].count,5);
  assert.equal(result.log.length,2);
  assert.doesNotMatch(JSON.stringify(result.cards.map(c=>[c.title,c.body,c.action])),/SHA-256|DuckDB|PostgreSQL|JSON|SQL|git|commit|64位十六进制哈希/i);
});
test('sample checks require matching URL and approved cfg-specific truth',()=>{
  const sample={queryId:'CS-GEO-041',engine:'chatgpt' as const,brandMention:true,citationUrl:url,claims:[{cfgId:'A',field:'pitch',value:'4 mm'}],sampledAt:'2026-12-07T23:00:00Z'};
  const truth=[{cfgId:'A',field:'pitch',value:'4 mm'}];
  assert.equal(assessSample(sample,url,truth).record?.status,'cited');
  assert.deepEqual(assessSample({...sample,citationUrl:url+'wrong'},url,truth).issues,['WRONG_URL']);
  assert.deepEqual(assessSample(sample,url,[]).issues,['MISSING_TRUTH']);
  assert.equal(assessSample(sample,url,[{...truth[0],value:'8 mm'}]).record,null);
});
test('B014 accepts intact SVG and rejects one changed byte; T03 rejects any early stage',()=>{
  const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path/></svg>');
  const digest=createHash('sha256').update(svg).digest('hex');
  assert.equal(checkMedia('drawing.svg',svg,digest),'image/svg+xml');
  assert.throws(()=>checkMedia('drawing.svg',Buffer.concat([svg,Buffer.from(' ')]),digest));
  const images=['assets/cmax-4k-exploded-cad.jpg','assets/cmax-640x480-cabinet.png'];
  const paths=['index.html','assets/stage-loader.js',...images];
  coldRequests(paths,'index.html',images);
  for (const extra of ['assets/stage-3d.js','assets/cabinet.glb','assets/intent-engine.js','other.jpg']) assert.throws(()=>coldRequests([...paths,extra],'index.html',images));
});
test('all three decisions share one stable daily team budget and quiet observations stay in the log',()=>{
  const valid={url,windows:{'T+7':{gsc:{status:'RECONCILED',post:{impressions:1000,ctr:0.002}}}}};
  const input={pages:[valid,{...valid,url:url+'waiting',windows:{'T+7':{gsc:{status:'MISSING_SLICE',post:{impressions:null,ctr:null}}}}}],
    probes:[{url,state:'planned' as const,status:404,issues:['HTTP_404']},{url,state:'live' as const,status:200,issues:[],first:{issues:['TIMEOUT']}}],
    geo:[{url,record:null,issues:['SPEC_MISMATCH']}],
    blockers:Array.from({length:4},(_,i)=>({url:url+i,published:true,reason:'UNAUTHORIZED_MEDIA' as const}))};
  const report=dailyCards('2026-12-07',input);
  assert.deepEqual(report.cards.map(c=>[c.priority,c.count]),[[0,4],[1,1],[2,1]]);
  assert.deepEqual(dailyCards(report.day,input),report);
  assert.equal(report.log.length,3);
  for(const c of report.cards) assert.doesNotMatch([c.title,c.body,c.action].join(' '),/SHA-256|DuckDB|PostgreSQL|JSON|SQL|git|commit|64位十六进制哈希/i);
});
