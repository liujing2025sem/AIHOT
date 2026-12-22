import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { classifySourceUrlFromCatalog } from '@aihot/backend/studio/studio-geo-evidence';
import Fastify from 'fastify';
import { config } from '@aihot/backend/config';
import { CHIPSHOW_SITES, siteRouting, isChipshowReleaseHost, inferChipshowSiteFromUrl, normalizedGeoUrl, commercialKbQuery, COMMERCIAL_KB_PAGE_SIZE, type CommercialKbResult } from '@aihot/contracts/studio-seo-geo';
import { createCommercialKbReader } from '@aihot/backend/studio/commercial-kb';
import { registerAdminStudioSeoGeo } from '../apps/api/src/routes/admin-studio-seo-geo.ts';
import { writeCommercialKbFixture } from '../apps/web/tests/web-server.ts';
import { CHIPSHOW_DEFAULT_GEO_PERSONAS, evaluatePersonaSsrIntent, geoPersonaSchema, recordPersonaPreflightCommand, classifyChipshowLane, chipshowPageOwnership, evaluateSeoGeoReadiness, formatMicros, parseMicros,
  summarizeGlobalStudioReceipts, type GlobalReceiptAttemptInput, type GlobalReceiptLinks, type SeoGeoDraftAuditInput } from '@aihot/contracts/studio-seo-geo';

test('release and GEO site keys agree for canonical hosts and owned subdomains', () => {
  const expected = [
    ['GLOBAL', 'global', 'chipshow.com', 'www.chipshow.com'],
    ['US', 'us', 'chipshowledusa.com', 'www.chipshowledusa.com'],
    ['EU', 'eu', 'chipshow.eu', 'chipshow.eu'],
  ] as const;
  for (const [release, geo, domain, canonical] of expected) {
    assert.equal(CHIPSHOW_SITES[release].geoKey, geo);
    assert.equal(siteRouting[release].canonicalHost, canonical);
    assert.ok(isChipshowReleaseHost(release, canonical));
    assert.ok(isChipshowReleaseHost(release, domain));
    assert.equal(isChipshowReleaseHost(release, 'guides.' + domain), false);
    for (const host of [canonical, domain, 'guides.' + domain, domain.toUpperCase() + '.']) {
      assert.equal(inferChipshowSiteFromUrl('https://' + host), geo);
    }
    assert.equal(inferChipshowSiteFromUrl('https://' + domain + '.example'), null);
  }
  assert.equal(inferChipshowSiteFromUrl('https://chipshow.eu/guides/chipshowledusa.com'), 'eu');
  for (const raw of ['', 'https://', 'chipshow.com', 'https://example.com/?site=chipshow.eu']) {
    assert.equal(inferChipshowSiteFromUrl(raw), null);
  }
});

test('canonical GEO URLs discard tracking and fragments and preserve sorted content selectors', () => {
  const base = 'https://chipshow.eu/';
  for (const key of ['UtM_source','gclid','gbraid','wbraid','fbclid','msclkid','mc_cid','mc_eid','yclid','_hsenc','_hsmi','igshid','si']) {
    assert.equal(normalizedGeoUrl(base + 'guides/?b=2&' + key + '=x&a=1#part'), base + 'guides?a=1&b=2');
  }
  assert.equal(normalizedGeoUrl(base + '?utm_campaign=x'), base);
  assert.notEqual(normalizedGeoUrl(base + '?page=2'), normalizedGeoUrl(base));
});

test('unknown evidence needs a readable catalog', () => {
  const url = 'https://unknown.example/notice';
  assert.equal(classifySourceUrlFromCatalog(url, []).verificationStatus, 'unverified');
  const failure = new Error('Cannot read source-catalog.json');
  assert.throws(() => classifySourceUrlFromCatalog(url, [], () => { throw failure; }), error => error === failure);
});

test('commercial knowledge uses the guarded GET, searches all installed rows and projects only the selected evidence or card', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'commercial-search-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeCommercialKbFixture(root);
  const app = Fastify();
  t.after(() => app.close());
  const reader = createCommercialKbReader(root);
  let reads = 0;
  registerAdminStudioSeoGeo(app, query => { reads++; return reader(query); });
  const url = '/api/admin/studio/seo-geo/commercial-kb';
  const admin = config.devAdmin;
  t.after(() => { config.devAdmin = admin; });
  config.devAdmin = null;
  assert.equal((await app.inject(url)).statusCode, 401);
  assert.equal(reads, 0);
  config.devAdmin = { displayName: 'Synthetic operator' };
  for (const query of ['?root=other', '?scope=bogus', '?page=0', '?q=' + 'x'.repeat(201)]) {
    assert.equal((await app.inject(url + query)).statusCode, 400);
  }
  assert.equal((await app.inject({ method: 'POST', url })).statusCode, 404);
  async function get(query: Record<string, string> = {}) {
    const res = await app.inject(url + '?' + new URLSearchParams(query));
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.doesNotMatch(res.body, /unprojected-fixture-secret|private_column_|file:\/\/|user:password|javascript:/);
    const result = res.json<CommercialKbResult>();
    assert.ok(result.state === 'ready');
    return result;
  }
  const all = await get();
  assert.equal(all.release, 'R16');
  assert.equal(all.asOf, '2026-11-18');
  assert.deepEqual(all.counts.competitor, { total: 2, verified: 1, archiveOnly: 1, unavailable: 0 });
  assert.deepEqual(all.counts.source, { total: 2, verified: 1, archiveOnly: 0, unavailable: 1 });
  assert.equal(all.counts.fact.total, 15);
  assert.equal(all.counts.fact.verified, 1);
  assert.equal(all.rows.length, COMMERCIAL_KB_PAGE_SIZE);
  assert.deepEqual(all.rows, (await get()).rows);
  assert.equal(new Set([...all.rows, ...(await get({page: '2'})).rows].map(r => r.id)).size, all.total);
  const exact = await get({ q: 'ｃｆｇ-１２' });
  assert.deepEqual(exact.rows.map(r => r.id), ['R-200', 'A-1']);
  assert.deepEqual((await get({q: '样机甲  BRACKET  cfg-12'})).rows, exact.rows);
  assert.deepEqual((await get({q: 'r-200'})).rows.map(r => r.id), ['R-200', 'B-0']);
  assert.equal((await get({q: 'Fixture absent'})).total, 0);
  assert.equal((await get({q: 'unprojected-fixture-secret'})).total, 0);
  const first = exact.rows[0];
  assert.ok(first.kind === 'fact');
  assert.deepEqual([first.cfgId, first.status, first.permission, first.scope, first.locator],
    ['CFG-12', 'candidate', '仅供项目核对', 'Indoor frame only', 'Table 2, row 4']);
  assert.equal(first.commercialCopy, 'Check the mounting drawing.');
  assert.deepEqual(first.links.map(l => l.url), ['https://evidence.example.test/internal/table#row4']);
  assert.deepEqual(exact.rows[1].links.map(l => l.url), ['https://evidence.example.test/internal/table#row4', 'https://evidence.example.test/second.pdf']);
  assert.deepEqual((await get({scope:'competitor', q:'rival 检修'})).rows.map(r => [r.id, r.status]),
    [['C-1', 'verified'], ['C-2', 'archive_only']]);
  assert.deepEqual((await get({scope:'source', q:'institute S-2'})).rows.map(r => [r.status, r.links]), [['unavailable', []]]);
  assert.deepEqual((await get({scope:'source', q:'S-1'})).rows[0].links.map(l => l.url),
    ['https://institute.example.test/handbook', 'https://institute.example.test/handbook#details']);
  assert.equal((await get({scope:'fact', q:'Rival Fixture'})).total, 0);
  const choices = await get({scope:'reply'});
  assert.equal(choices.cards.length, 3);
  assert.equal(choices.card, null);
  assert.doesNotMatch(JSON.stringify(choices), /Please share|evidence\.example|mounting dimensions/);
  const reply = (await get({scope:'reply', cardId:'INQ-1'})).card!;
  assert.deepEqual(reply.references.map(r => r.evidence?.kind), ['fact', 'competitor']);
  assert.equal(reply.body, 'Please share the mounting dimensions.');
  assert.equal(reply.attachments.length, 1);
  assert.ok(reply.nextStep);
  const internal = (await get({scope:'reply', cardId:'INQ-3'})).card!;
  assert.equal(internal.body, '');
  assert.match(internal.copyIssue, /竞对/);
  const replacement = (await get({scope:'replacement', q:'Service', cardId:'PAGE-1'})).card!;
  assert.deepEqual([replacement.sourceUrl, replacement.location, replacement.originalText, replacement.reason],
    ['https://owned.example.test/guide', 'Installation / paragraph 3', 'Every layout needs the same clearance.', '原句遗漏安装条件']);
  assert.deepEqual(replacement.references.map(r => [r.id, r.evidence?.id]), [['CFG-12','R-200'], ['S-1','S-1'], ['missing-id',undefined]]);
  assert.equal((await get({scope:'replacement', cardId:'INQ-1'})).card, null);
});

test('a new manifest replaces cached knowledge and missing or invalid snapshots never serve previous results', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'commercial-release-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const reader = createCommercialKbReader(root);
  const read = () => reader(commercialKbQuery.parse({ q: 'R-200' }));
  assert.deepEqual(await read(), {state:'missing'});
  const manifest = await writeCommercialKbFixture(root);
  const original = await read();
  assert.ok(original.state === 'ready' && original.rows[0].excerpt.includes('indoor'));
  const updated = await writeCommercialKbFixture(root, 'def456', 'A changed snapshot under the same release.');
  const next = await read();
  assert.ok(next.state === 'ready' && next.rows[0].excerpt.startsWith('A changed'));
  await unlink(path.join(root, updated.cardFile));
  assert.deepEqual(await read(), {state:'invalid'});
  const manifestPath = path.join(root, 'manifest.json');
  for (const change of [{ recordCount: 1 }, { externalCount: 0 }, { schemaVersion: 2 },
    { cardFile: '../elsewhere.json' }, { batchFiles: ['snapshots/abc123/../elsewhere.jsonl'] }]) {
    await writeFile(manifestPath, JSON.stringify({ ...manifest, ...change }));
    assert.deepEqual(await read(), {state:'invalid'});
  }
  // A directory link in an otherwise valid manifest may not lead outside this package.
  const other = await mkdtemp(path.join(tmpdir(), 'commercial-other-'));
  t.after(() => rm(other, { recursive: true, force: true }));
  await writeFile(path.join(other, 'cards.json'), '[]');
  await symlink(other, path.join(root, 'snapshots', 'linked'), 'junction');
  await writeFile(manifestPath, JSON.stringify({ ...manifest, cardFile: 'snapshots/linked/cards.json' }));
  assert.deepEqual(await read(), {state:'invalid'});
  const file = path.join(root, manifest.batchFiles[0]);
  const [line] = (await readFile(file, 'utf8')).split('\n');
  await writeFile(manifestPath, JSON.stringify({ ...manifest, recordCount: 51 }));
  await writeFile(file, Array.from({length: 51}, (_, i) => JSON.stringify({ ...JSON.parse(line), record_id: String(i) })).join('\n'));
  assert.deepEqual(await read(), {state:'invalid'});
  await writeFile(manifestPath, '{');
  assert.deepEqual(await read(), {state:'invalid'});
  await unlink(manifestPath);
  assert.deepEqual(await read(), {state:'missing'});
});

test('strategic lanes prioritize tutorials, then operating conditions, then lead defense and component selection', () => {
  for (const text of ['NTCIP variable message sign','交通诱导屏','DOOH']) assert.equal(classifyChipshowLane(text),'defend_lead');
  assert.equal(classifyChipshowLane('digital billboard annual operating costs breakdown'),'blue_ocean');
  assert.equal(classifyChipshowLane('led billboard cost'),'defend_lead');
  assert.equal(classifyChipshowLane('HDPlayer for VMS'),'direct_tutorial');
  for (const text of ['NovaStar VX1000','实机教程']) assert.equal(classifyChipshowLane(text),'direct_tutorial');
  for (const text of ['电费','night dimming','40HQ','water damage','IP67','wide voltage']) assert.equal(classifyChipshowLane(text),'blue_ocean');
  for (const text of ['COB vs MiP','driver IC','general question']) assert.equal(classifyChipshowLane(text),'component_selection');
  for (const domain of ['www.chipshow.com','us.chipshowledusa.com','chipshow.eu']) assert.equal(chipshowPageOwnership('https://'+domain),'own');
  for (const domain of ['unishineled.com','linsnled.com','chipshow.com.example.org','fakechipshow.eu']) assert.equal(chipshowPageOwnership('http://'+domain),'competitor');
  for (const url of ['', 'invalid', 'ftp://chipshow.com','https://private@chipshow.com']) assert.equal(chipshowPageOwnership(url),'unknown');
});

const lead = 'Choose a cabinet rated for the measured load under the installation conditions. Check the mounting surface, the access route and the clearance needed for the receiving card. The drawing specifies 50 mm between the enclosure and the wall to allow service from the side without removing the cabinet.';
const draft: SeoGeoDraftAuditInput = {
  draftId:'d',taskId:'t',version:3,status:'approved',updatedAt:'2026-10-22T08:00:00Z',
  titleEn:'How to specify service clearance for an LED cabinet',titleZh:'检修空间',
  bodyEn:'# Installation\n\n![Cabinet](https://example.org/image)\n\n---\n\n<table><tr><td>spec</td></tr></table>\n\n'+lead.replace('cabinet','[cabinet](https://example.org/guide)')
    +'\n\n## How much clearance is needed?\n\n| Dimension | Clearance |\n|---|---|\n| Rear | 50 mm |\n| Side | 80 mm |',
  metaDescriptionEn:'Check cabinet service clearance against the installation drawing before choosing a wall mount or routing power and data cables.',
  sourceUrl:'https://example.org/guide',sourcePublishedAt:'2026-10-17',existingUrl:'https://www.chipshow.com/guide/',
  keywordHypothesis:'service clearance', evidence:[{claim:'Clearance',quote:'50 mm'},{claim:'Access',quote:'from the side'}],
  figures:[{alt_en:'Side view showing the clearance between the cabinet and the mounting wall',caption_en:'Installation drawing'}],
};
test('answer-first audit produces five transparent scores and exportable source-bound schema', () => {
  const result = evaluateSeoGeoReadiness(draft);
  assert.equal(result.leadWordCount,lead.match(/[a-z]+/gi)!.length);
  assert.deepEqual([result.answerFirst,result.citabilityBlocks,result.onPageHygiene,result.guardrails,result.schemaReadiness],[25,25,20,20,10]);
  assert.equal(result.total,100);
  assert.deepEqual(result.actionItems,[]);
  assert.equal(result.jsonLd['@type'],'TechArticle');
  assert.equal(result.jsonLd.url,draft.existingUrl);
  assert.ok(!('datePublished' in result.jsonLd) && !('dateModified' in result.jsonLd));
  assert.equal(evaluateSeoGeoReadiness({...draft, publishedAt:'2026-11-05'}).jsonLd.datePublished,'2026-11-05');
  assert.equal(evaluateSeoGeoReadiness({...draft, evidence:[], existingUrl:''}).schemaReadiness,8);
  assert.equal(result.jsonLd.citation,draft.sourceUrl);
  assert.doesNotMatch(JSON.stringify(result.jsonLd),/AggregateRating|FAQPage|Review/);
  const news = evaluateSeoGeoReadiness({...draft,isNewsBrief:true,sourcePublishedAt:null,existingUrl:'https://example.org/external'});
  assert.equal(news.jsonLd['@type'],'NewsArticle');
  assert.ok(!('dateModified' in news.jsonLd));
  assert.ok(!('datePublished' in news.jsonLd) && !('url' in news.jsonLd));
  const invalid = evaluateSeoGeoReadiness({...draft,sourceUrl:'ftp://example.com',updatedAt:'yesterday',publishedAt:'2025-02-30',existingUrl:'http://chipshow.com'});
  for (const field of ['url','citation','dateModified','datePublished']) assert.ok(!(field in invalid.jsonLd));
});
test('English hygiene ignores CJK in URLs and blocks schema disclosure for polluted prose', () => {
  for (const [text, flag] of [['Unishine','brandLeak'],['Hemao','brandLeak'],['AIHOT','brandLeak'],['禾茂','brandLeak'],['图纸','cjkLeak']] as const) {
    const result = evaluateSeoGeoReadiness({...draft,bodyEn:lead+' '+text});
    assert.ok(result[flag]);
    assert.ok(result.guardrails < 20);
    assert.equal(result.schemaReadiness,0);
    assert.equal(result.schemaCopyable,false);
    assert.deepEqual(result.jsonLd,{});
  }
  const clean = evaluateSeoGeoReadiness({...draft,bodyEn:lead+' https://example.com/中文路径'});
  assert.ok(clean.schemaCopyable && !clean.cjkLeak);
});
test('audit explains weak prose, missing evidence, and partial marks for structured content', () => {
  const poor = evaluateSeoGeoReadiness({...draft,bodyEn:"In today's fast-paced world everything seems to be changing faster than anyone can reasonably expect.",figures:[],evidence:[]});
  assert.equal(poor.answerFirst,0);
  assert.equal(poor.citabilityBlocks,0);
  assert.ok(poor.actionItems.some(s => s.includes('套话')) && poor.actionItems.some(s => s.includes('引证')));
  for (const [body, structured] of [['1. Inspect\n2. Record',7],['- Power\n- Signals\n- Mount',7],
    ['1. Inspect\n2. Record\n\n- Power\n- Signals\n- Mount',10]] as const) {
    assert.equal(evaluateSeoGeoReadiness({...draft,bodyEn:body,evidence:draft.evidence.slice(1),figures:[]}).citabilityBlocks,structured+6);
  }
});
const links: GlobalReceiptLinks = {draftIds:new Set(['draft']),tasks:new Map([['multi',{state:'received',draftCount:2}],
  ['empty',{state:'waiting',draftCount:0}],['block',{state:'blocked',draftCount:0}]]),
  recommendations:new Map([['made',{taskId:'multi',draftCount:2}],['pitch',{taskId:null,draftCount:0}]])};
function attempt(id:number, subject:string|null, fields:Partial<GlobalReceiptAttemptInput>={}):GlobalReceiptAttemptInput {
  return {receiptId:id,attempt:1,subject,purpose:'studio_generate',service:'fixture',model:null,status:'received',
    cost:'0.100000',currency:'USD',costBasis:'actual',...fields};
}
test('receipt amounts use decimal micro-units, including seventh-digit rounding and large SQL subtotals', () => {
  for (const value of [null,undefined,'','1e2','-1','NaN']) assert.equal(parseMicros(value),null);
  assert.equal(formatMicros(parseMicros(' 99999999999999.9999995 ')!),'100000000000000.000000');
  assert.equal(formatMicros(parseMicros('0.1')!+parseMicros('0.2')!),'0.300000');
});
test('the global ledger partitions every attempt once and exposes the orphan and pipeline denominators', () => {
  const first = attempt(1,'studio-task:multi');
  const result = summarizeGlobalStudioReceipts([first,{...first,cost:'555'},attempt(1,'studio-fragment:multi:2',{attempt:2,cost:'0.2',costBasis:'estimated'}),
    attempt(2,'studio-pitch:made:2',{costBasis:null}), attempt(3,'studio-draft:draft:3'),attempt(4,'studio-revision:draft:1',{purpose:'revision'}),
    attempt(5,'studio-task:empty'),attempt(6,'studio-fragment:block:v1'),attempt(7,'studio-pitch:pitch'),
    attempt(8,'studio-recommendation:unknown'),attempt(9,null,{cost:null}),attempt(10,'studio-draft:missing'),
    attempt(-1,null,{purpose:'editorial_analyze',attemptCount:80000,cost:'2456.000200'}),attempt(-2,null,{purpose:'story_digest',attemptCount:3,cost:null}),
  ],links);
  assert.equal(result.allStudio.attemptCount,11);
  assert.equal(result.draftLinkedStudio.attemptCount,5);
  assert.deepEqual(result.draftLinkedStudio.byCurrency.USD,{actual:'0.300000',estimated:'0.200000',unspecified:'0.100000',total:'0.600000'});
  assert.deepEqual(Object.values(result.orphanStudio.byCategory).map(b=>b.attemptCount),[1,1,2,2]);
  assert.equal(result.orphanStudio.unverifiedAttempts,1);
  assert.equal(result.nonStudioPipeline.attemptCount,80003);
  assert.equal(result.nonStudioPipeline.byPurpose.story_digest.unverifiedAttempts,3);
  assert.equal(result.nonStudioPipeline.byPurpose.editorial_analyze.byCurrency.USD.total,'2456.000200');
  for (const b of [result.allStudio,result.draftLinkedStudio,result.orphanStudio,result.nonStudioPipeline]) {
    for (const a of Object.values(b.byCurrency)) assert.equal(parseMicros(a.actual)!+parseMicros(a.estimated)!+parseMicros(a.unspecified)!,parseMicros(a.total));
  }
  const many = Array.from({length:60}, (_,i)=>attempt(i,'studio-task:'+i));
  const {orphanStudio} = summarizeGlobalStudioReceipts([...many,attempt(60,'studio-task:59')],links);
  assert.equal(orphanStudio.orphanItems.length,50);
  assert.equal(orphanStudio.orphanItems[0].subject,'studio-task:59');
  assert.equal(orphanStudio.byCategory.zero_draft_task.attemptCount,61);
});
test('receipt status preserves the strongest outstanding qualification across currencies', () => {
  const rows: GlobalReceiptAttemptInput[] = [];
  const status = () => summarizeGlobalStudioReceipts(rows,links).allStudio.status;
  assert.equal(status(),'none');
  rows.push(attempt(1,null)); assert.equal(status(),'actual_only');
  rows.push(attempt(2,null,{cost:'0.000000',costBasis:'estimated',currency:'EUR'})); assert.equal(status(),'includes_estimate');
  rows.push(attempt(3,null,{cost:'0.000000',costBasis:null})); assert.equal(status(),'unspecified_basis');
  rows.push(attempt(4,null,{currency:null})); assert.equal(status(),'unverified');
});
test('filtered outcomes load with one board GET', async t => {
  const {createServer} = await import('vite');
  const vite = await createServer({root:path.resolve('apps/web'), configFile:false, appType:'custom',
    server:{middlewareMode:true, hmr:false}, optimizeDeps:{noDiscovery:true}, resolve:{preserveSymlinks:true, tsconfigPaths:true}});
  t.after(() => vite.close());
  const {loader} = await vite.ssrLoadModule('/app/routes/admin/studio-seo-geo.tsx');
  const scope = {view:'outcomes', origin:'isolated_fixture', site:'eu', canonicalUrl:'https://chipshow.eu/guides/cabinet/',
    windowStart:'2026-11-01', windowEnd:'2026-11-30'};
  const calls:URL[] = [];
  t.mock.method(globalThis,'fetch', (url:string) => {
    calls.push(new URL(url));
    return Response.json({view:'outcomes', outcomesPanel:{outcomes:[]}, draftOptions:[]});
  });
  await loader({request:new Request('http://localhost/admin/studio/seo-geo?' + new URLSearchParams(scope))});
  assert.equal(calls.length,1);
  assert.equal(calls[0].pathname,'/api/admin/studio/seo-geo');
  assert.deepEqual(Object.fromEntries(calls[0].searchParams),{...scope,window:'30d'});
  t.mock.method(globalThis,'fetch', () => Response.json({view:'outcomes', draftOptions:[]}));
  await assert.rejects(
    () => loader({request:new Request('http://localhost/admin/studio/seo-geo?' + new URLSearchParams(scope))}),
    (err:unknown) => err instanceof Response && err.status === 502,
  );
});

test('board UI respects HTTP, clipboard, radius, cost wording and active-filter boundaries', () => {
  const src = ['routes/admin/studio-seo-geo.tsx','features/admin/geo-persona-ssr-card.tsx']
    .map(file => readFileSync(new URL('../apps/web/app/'+file,import.meta.url),'utf8')).join('\n');
  assert.doesNotMatch(src, /@aihot\/backend|packages\/backend|from ['"](?:postgres|pg-boss)|navigator\.clipboard|execCommand|已核对|本稿费用|单篇成本|平均|约|≈|bg-accent text-white/);
  for (const token of src.matchAll(/\brounded(?:-[\w-]+)?\b/g)) assert.match(token[0],/^rounded-(?:mark|control|tile|card|panel|sheet|full|none)$/);
});

test('grounded personas match draft conditions and produce a source-bound offline prompt', () => {
  assert.equal(CHIPSHOW_DEFAULT_GEO_PERSONAS.length, 4);
  for (const persona of CHIPSHOW_DEFAULT_GEO_PERSONAS) {
    assert.deepEqual(geoPersonaSchema.parse(persona), persona);
    assert.doesNotMatch(JSON.stringify(persona), /aihot|unishine|hemao|禾茂/i);
  }
  for (const [persona, body, covered, missing] of [
    [CHIPSHOW_DEFAULT_GEO_PERSONAS[0]!, 'W/M² with night dimming and 500 NITS.', ['power-kwh','night-dimming'], ['ul-fcc-circuit','front-service']],
    [CHIPSHOW_DEFAULT_GEO_PERSONAS[3]!, 'NTCIP   1203 with a 3840 Hz refresh rate.', ['vms-protocol','optical-camera'], ['cabinet-tolerance']],
  ] as const) {
    const result = evaluatePersonaSsrIntent({persona, titleEn:'Engineering submittal', bodyEn:body, buyerReactionText:'  '});
    assert.deepEqual(result.coveredConditions.map(c => c.id), covered);
    assert.deepEqual(result.missingConditions.map(c => c.id), missing);
    assert.equal(result.coverageScore, Math.round(100 * covered.length / (covered.length + missing.length)));
    for (const c of result.coveredConditions) assert.equal(c.excerpt, body);
    for (const part of [body, persona.operatingContextEn, persona.budgetAndTariffEn, ...persona.fanOutPromptsEn, ...persona.complianceStandards])
      assert.ok(result.elicitationPrompt.includes(part));
  }
});

test('engineering mentions require concrete terms at token boundaries', () => {
  for (const [index, bodyEn] of [
    [1, 'Our price, service life, module design and weather resistance are competitive.'],
    [2, 'Our team brings 45 years of background experience in display engineering.'],
    [1, 'xIP65 and RoHS2 are identifiers.'],
  ] as const) {
    const result = evaluatePersonaSsrIntent({persona: CHIPSHOW_DEFAULT_GEO_PERSONAS[index]!, titleEn: '', bodyEn});
    assert.equal(result.coverageScore, 0);
    assert.deepEqual(result.coveredConditions, []);
  }
  const wrapped = 'Review the CE\nmarking first.';
  const eu = evaluatePersonaSsrIntent({persona: CHIPSHOW_DEFAULT_GEO_PERSONAS[1]!, titleEn:'', bodyEn:wrapped});
  assert.equal(eu.coveredConditions[0].excerpt, wrapped);
  const sentence = 'Dimensions vary. ' + 'Product description '.repeat(14) + 'uses a spare module.';
  const {coveredConditions} = evaluatePersonaSsrIntent({persona: CHIPSHOW_DEFAULT_GEO_PERSONAS[1]!, titleEn:'', bodyEn:sentence});
  assert.match(coveredConditions[0].excerpt, /spare module/);
  assert.ok(coveredConditions[0].excerpt.length <= 180 && sentence.includes(coveredConditions[0].excerpt));
});

test('buyer feedback never generates a rating or probability distribution', () => {
  for (const buyerReactionText of ['We would not request a BOM, CAD drawing or formal quote.',
    '证据不齐全，不准备索取正式报价。', 'Please send pricing and lead time for 40 panels this week.', 'The weather in Shenzhen is nice today.']) {
    const result = evaluatePersonaSsrIntent({persona: CHIPSHOW_DEFAULT_GEO_PERSONAS[0]!, titleEn:'', bodyEn:'', buyerReactionText});
    assert.deepEqual(Object.keys(result).sort(), ['coverageScore', 'coveredConditions', 'elicitationPrompt', 'missingConditions']);
  }
});

test('a human verdict requires a whole tier, buyer feedback and rationale', () => {
  const verdict = {draftId:'draft', personaId:'buyer', rating:1, buyerReactionText:'We need more technical details.', rationale:'Missing test report.'};
  for (const rating of [1, 5]) assert.ok(recordPersonaPreflightCommand.safeParse({...verdict, rating}).success);
  for (const change of [{rating:0},{rating:6},{rating:1.5},{buyerReactionText:'  short  '},{rationale:'  abc  '}])
    assert.equal(recordPersonaPreflightCommand.safeParse({...verdict, ...change}).success,false);
});

test('R16 packager validates before activation and reproduces the same snapshot',async t=>{
  const {packageCommercialKb}=await import('../scripts/package-commercial-kb.ts');
  const base=await mkdtemp(path.join(tmpdir(),'kb-package-test-'));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const source=path.join(base,'source'), dest=path.join(base,'dest');
  await writeCommercialKbFixture(source);
  const nested=path.join(source,'nested','output');
  await assert.rejects(packageCommercialKb(source,nested),/outside the source/);
  assert.equal((await import('node:fs')).existsSync(path.dirname(nested)),false);
  const first=await packageCommercialKb(source,dest);
  assert.deepEqual(await packageCommercialKb(source,dest),first);
  const pointer=await readFile(path.join(dest,'manifest.json'),'utf8');
  const invalid=path.join(base,'invalid.json');
  await writeFile(invalid,'[{}]');
  await assert.rejects(packageCommercialKb(source,dest,{cards:invalid}));
  assert.equal(await readFile(path.join(dest,'manifest.json'),'utf8'),pointer);
  const reader=createCommercialKbReader(dest);
  const query=commercialKbQuery.parse({scope:'reply',q:'INQ-3',cardId:'INQ-3'});
  const result=await reader(query);
  assert.ok(result.state==='ready' && result.card?.copyIssue && !result.card.body);
  await unlink(path.join(dest,JSON.parse(pointer).cardFile));
  assert.deepEqual(await reader(query),{state:'invalid'});
});
