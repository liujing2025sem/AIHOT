import './setup.ts';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import Fastify from 'fastify';
import { config } from '@aihot/backend/config';
import { closeDb, sql } from '@aihot/backend/db';
import { GEO_CITATIONS_SETTINGS_KEY, GEO_OUTCOMES_SETTINGS_KEY, GEO_INQUIRIES_SETTINGS_KEY, GEO_PAGE_CLICKS_SETTINGS_KEY, listPublishedGeoOutcomes, readGeoOutcomeProjection } from '@aihot/backend/studio/studio-geo-outcomes';
import { formatQualifiedInquiries, type GeoOutcomesPanel, type PublishedGeoOutcomeView } from '@aihot/contracts/studio-seo-geo';
import { registerAdminStudioSeoGeo } from '../apps/api/src/routes/admin-studio-seo-geo.ts';
import { registration, window, observation, citation, confirmation } from '../scripts/export-ticket09-outcomes-preview.ts';

after(closeDb);

test('PG17 reconciles page windows, citation evidence and sales coverage under concurrent replay', async t => {
  const [pg] = await sql<{version:number}[]>`SELECT current_setting('server_version_num')::int / 10000 AS version`;
  assert.equal(pg.version,17);
  const fetchSpy = t.mock.method(globalThis,'fetch',() => { throw new Error('External fetch attempted'); });
  const app = Fastify();
  t.after(() => app.close());
  const previousAdmin = config.devAdmin;
  t.after(() => {config.devAdmin = previousAdmin;});
  config.devAdmin = {displayName:'Ticket 09'};
  registerAdminStudioSeoGeo(app);
  const base = '/api/admin/studio/seo-geo/outcomes';
  const post = (path:string, payload:Record<string,unknown>, key?:string) => app.inject({
    method:'POST', url:base+path, headers:{'x-csrf-token':'dev', ...(key ? {'idempotency-key':key} : {})}, payload,
  });
  const get = async (query:Record<string,string>) => {
    const res = await app.inject(base + '?' + new URLSearchParams(query));
    assert.equal(res.statusCode,200,res.body);
    return res.json<GeoOutcomesPanel>();
  };
  const ok = async (path:string, payload:Record<string,unknown>, key?:string) => {
    const res = await post(path,payload,key);
    assert.equal(res.statusCode,200,res.body);
    return res;
  };
  const id = registration.draftId;
  await sql`INSERT INTO sources(id,name,kind,enabled) VALUES(${id},'Fixture','external',false)`;
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at)
    VALUES(${id},${id},${id},${registration.publishedUrl},'Clearance',now(),now())`;
  await sql`INSERT INTO studio_tasks(id,request,state,created_by) VALUES(${id},'{}','received','fixture')`;
  await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,status,version,updated_by)
    VALUES(${id},${id},${id},'{"title_en":"Front service clearance","title_zh":"前维护空间核查"}','draft',1,'fixture')`;
  const production = {origin:'production_measured'} as const;
  const fixture = {origin:registration.origin, ...window};
  const baseline = await get(production);
  const created = (await ok('',registration)).json<PublishedGeoOutcomeView>();
  assert.equal(created.publicationState,'draft_unreleased');
  assert.equal(created.origin,registration.origin);
  const sample = {queryId:'CS-GEO-041',engine:'chatgpt',brandMention:true,citationUrl:created.publishedUrl,claims:[],sampledAt:'2025-01-01T12:00:00Z'};
  const batch = {origin:registration.origin,batchId:'scheduled-run',outcomeId:created.id,samples:[sample]};
  const sendBatch = () => app.inject({method:'POST',url:'/api/admin/studio/seo-geo/citation-batches',
    headers:{'x-csrf-token':'dev'},payload:batch});
  const batchResults=await Promise.all([sendBatch(),sendBatch()]);
  for(const r of batchResults) assert.equal(r.statusCode,200,r.body);
  const [stored]=await sql`SELECT value FROM settings WHERE key=${GEO_CITATIONS_SETTINGS_KEY}`;
  assert.equal(stored.value.filter((c:{query:string})=>c.query===sample.queryId).length,1);
  // Isolate the following manual-window scenarios from this independent historical sample.
  await sql`DELETE FROM settings WHERE key=${GEO_CITATIONS_SETTINGS_KEY}`;
  const citePath = '/' + created.id + '/citation';
  const crmPath = '/' + created.id + '/inquiry-confirmation';
  await ok('/gsc-clicks',{...observation,id:'query-seven',granularity:'query_sample',clicks:7});
  const queryOnly = await get(fixture);
  assert.equal(queryOnly.outcomes[0].googleOrganicClicks,null);
  assert.equal(queryOnly.summary.googleOrganicClicksTotal,null);
  await ok('/gsc-clicks',observation);
  await ok('/gsc-clicks',{...observation,canonicalUrl:registration.publishedUrl.slice(0,-1)});
  for (const tracking of ['?utm_source=news', '?fbclid=abc']) {
    const tracked = registration.publishedUrl + tracking;
    const saved = await ok('', {...registration, id:undefined, publishedUrl:tracked});
    assert.equal(saved.json().id, created.id);
    await ok('/gsc-clicks', {...observation, canonicalUrl:tracked});
    assert.equal((await get(fixture)).summary.googleOrganicClicksTotal, 12);
  }
  const alternate = registration.publishedUrl.replace('www.', '') + '#anchor';
  assert.equal((await ok('', { ...registration, id: undefined, publishedUrl: alternate })).json().id, created.id);
  await ok('/gsc-clicks', { ...observation, canonicalUrl: alternate });
  assert.equal((await get({ ...fixture, canonicalUrl: alternate })).summary.googleOrganicClicksTotal, 12);
  assert.equal((await get(fixture)).summary.googleOrganicClicksTotal, 12);
  // Page grouping must never grant a URL-prefix property a different host.
  assert.equal((await post('/gsc-clicks', { ...observation, canonicalUrl: alternate,
    property: 'https://www.chipshow.com/' })).statusCode, 400);
  const otherResource = { ...observation, canonicalUrl: alternate, property: 'https://chipshow.com/',
    observedAt: '2026-12-02', clicks: 2 };
  assert.equal((await post('/gsc-clicks', otherResource)).statusCode, 409);
  assert.equal((await get(fixture)).summary.googleOrganicClicksTotal, 12);
  // Earlier releases could persist separate resources under different host spellings.
  await sql`UPDATE settings SET value=value || ${sql.json([{ ...otherResource, id:'other-resource' }])}::jsonb
    WHERE key=${GEO_PAGE_CLICKS_SETTINGS_KEY}`;
  const conflict = await get(fixture);
  assert.equal(conflict.summary.googleOrganicClicksTotal, null);
  assert.equal(conflict.outcomes[0].clickConflict, true);
  await sql`UPDATE settings SET value=value - (jsonb_array_length(value) - 1) WHERE key=${GEO_PAGE_CLICKS_SETTINGS_KEY}`;
  const modelUrl = registration.publishedUrl + '?model=c-max-a';
  const model = (await ok('', {...registration, id:undefined, publishedUrl:modelUrl})).json<PublishedGeoOutcomeView>();
  assert.notEqual(model.id, created.id);
  await ok('/gsc-clicks', {...observation, id:'model-clicks', canonicalUrl:modelUrl, clicks:5});
  assert.equal((await get(fixture)).summary.googleOrganicClicksTotal, 17);
  assert.equal((await get({...fixture, canonicalUrl:modelUrl})).summary.googleOrganicClicksTotal, 5);
  const mixedProperty = { ...observation, id:'page-other-property', canonicalUrl:modelUrl, property:'https://www.chipshow.com/' };
  await sql`UPDATE settings SET value=value || ${sql.json([mixedProperty])}::jsonb WHERE key=${GEO_PAGE_CLICKS_SETTINGS_KEY}`;
  const partial = await get(fixture);
  assert.equal(partial.summary.googleOrganicClicksTotal, null, 'a conflict leaves no misleading partial sum');
  assert.equal(partial.outcomes.find(o => o.id === created.id)?.googleOrganicClicks, 12);
  await sql`UPDATE settings SET value=value - (jsonb_array_length(value) - 1) WHERE key=${GEO_PAGE_CLICKS_SETTINGS_KEY}`;
  await sql`UPDATE settings SET value=(SELECT jsonb_agg(CASE WHEN c->>'id'='model-clicks'
    THEN jsonb_set(c,'{property}','"https://www.chipshow.com/"') ELSE c END) FROM jsonb_array_elements(value) c)
    WHERE key=${GEO_PAGE_CLICKS_SETTINGS_KEY}`;
  assert.equal((await get(fixture)).summary.googleOrganicClicksTotal, null, 'different scopes remain individually visible');
  assert.equal((await get({...fixture, canonicalUrl:modelUrl})).summary.googleOrganicClicksTotal, 5);
  const scope = {...fixture, site:registration.site, canonicalUrl:modelUrl};
  const board = await app.inject('/api/admin/studio/seo-geo?' + new URLSearchParams({view:'outcomes', ...scope}));
  assert.equal(board.statusCode,200,board.body);
  assert.deepEqual(board.json().outcomesPanel,await get(scope));
  const invalid = await app.inject('/api/admin/studio/seo-geo?view=outcomes&windowStart=2026-11-01');
  assert.equal(invalid.statusCode,400);
  assert.equal((await app.inject({method:'DELETE',url:base+'/'+model.id,headers:{'x-csrf-token':'dev'}})).statusCode,200);
  await Promise.all([ok(citePath,citation,'cite-once'),ok(citePath,citation,'cite-once')]);
  await ok(citePath,citation);
  const before = await get(fixture);
  const first = before.outcomes[0];
  assert.deepEqual(before.summary.citationChecksByStatus,{cited:1,mentioned:0,absent:0});
  assert.equal(before.summary.citationSampleCount,1);
  assert.deepEqual(before.summary.citationDistribution,{cited:1,mentioned:0,absent:0,unmeasured:3});
  assert.deepEqual([first.googleOrganicClicks,first.citations.length,formatQualifiedInquiries(first.qualifiedInquiriesCount)], [12,1,'未测']);
  assert.equal(before.summary.qualifiedInquiriesTotal,null);
  assert.equal(before.summary.googleOrganicClicksTotal,12);
  assert.equal(first.versionAttribution,'single_version');
  assert.deepEqual(first.clickObservation,observation);
  assert.equal(first.inquiryCoverage,'unmeasured');
  for (const field of ['platform','query','checkedAt','citedUrl','sampleCount','origin'] as const) assert.equal(first.citations[0][field],citation[field]);
  assert.deepEqual(await get(production),baseline);

  await sql`UPDATE studio_drafts SET version=2 WHERE id=${id}`;
  await ok('',{...registration,id:'history-v2',draftVersion:2,publishedAt:'2026-11-15',publishedUrl:registration.publishedUrl.slice(0,-1)});
  await ok('/history-v2/citation',{...citation,id:'citation-clearance-copy'},'cite-once');
  const mixed = await get(fixture);
  assert.deepEqual(mixed.summary.citationDistribution,{cited:1,mentioned:0,absent:0,unmeasured:3});
  assert.equal(mixed.summary.totalCitationChecks,1);
  assert.equal(mixed.summary.citationSampleCount,1);
  assert.equal(mixed.summary.citationChecksByStatus?.cited,1);
  assert.equal(mixed.outcomes.length,2);
  assert.ok(mixed.outcomes.every(o => o.versionAttribution === 'mixed_versions' && o.googleOrganicClicks === 12));
  assert.deepEqual(Object.values(mixed.summary.googleOrganicClicksByPage ?? {}),[12]);
  assert.equal(mixed.summary.googleOrganicClicksTotal,12);
  for (const channelEventType of ['cta_click','form_start','whatsapp_click','pdf_download','video_view']) {
    const res = await post(crmPath,{...confirmation,channelEventType});
    assert.equal(res.statusCode,400);
    assert.equal(res.json().code,'NOT_QUALIFIED_INQUIRY');
  }
  for (const citedUrl of [null,'https://www.chipshow.com/other-guide/','https://chipshow.eu/x','https://other.example/x','https://buyer@chipshow.com/x']) {
    assert.equal((await post(citePath,{...citation,citedUrl})).statusCode,400);
  }
  assert.equal((await post(citePath,{...citation,origin:'production_measured'})).statusCode,400);
  assert.equal((await post(citePath,{...citation,qualifiedInquiriesCount:9})).statusCode,400);
  assert.equal((await post('',{...registration,qualifiedInquiriesCount:9})).statusCode,400);
  for (const sourceSystem of ['crm_baseline','ga4','semrush']) assert.equal((await post('/gsc-clicks',{...observation,sourceSystem})).statusCode,400);
  for (const override of [{site:'fourth'},{site:'eu'},{property:'sc-domain:chipshow.eu'},{windowEnd:'2026-10-31'},
    {sourceBatch:'buyer@example.com'},{timezone:'invalid zone'}]) assert.equal((await post('/gsc-clicks',{...observation,...override})).statusCode,400);
  for (const override of [{confirmationId:'buyer@example.com'},{confirmationId:'+1 415 555 0123'},{email:'buyer@example.com'},
    {inquiryCoverage:'unmeasured',count:0},{origin:'production_measured'}]) assert.equal((await post(crmPath,{...confirmation,...override})).statusCode,400);
  assert.equal((await post('',{...registration,site:'fourth'})).statusCode,400);
  assert.equal((await post('',{...registration,publishedUrl:'https://chipshow.eu/guides/'})).statusCode,400);
  await Promise.all([ok(crmPath,confirmation,'crm-once'),ok(crmPath,confirmation,'crm-once')]);
  await ok('/history-v2/inquiry-confirmation',confirmation,'crm-once');
  const after = await get(fixture);
  assert.equal(after.summary.qualifiedInquiriesTotal,1);
  assert.equal(after.summary.measuredInquiryPages,1);
  assert.equal(after.summary.googleOrganicClicksTotal,12);
  assert.equal(after.summary.citationChecksByStatus?.cited,1);
  assert.ok(after.outcomes.every(o => o.qualifiedInquiriesCount === 1 && o.confirmationIds.length === 1));
  assert.deepEqual(await get(fixture),after);

  const newerAlias = {...observation, canonicalUrl:registration.publishedUrl+'?utm_source=archive', id:'archived-alias',
    observedAt:'2026-12-03', clicks:13};
  await sql`UPDATE settings SET value=value || ${sql.json([newerAlias])}::jsonb WHERE key=${GEO_PAGE_CLICKS_SETTINGS_KEY}`;
  assert.equal((await get(fixture)).summary.googleOrganicClicksTotal,13);
  await ok('/gsc-clicks', observation);
  assert.equal((await get(fixture)).summary.googleOrganicClicksTotal,13);

  const december = {windowStart:'2026-12-01',windowEnd:'2026-12-02'};
  const uncovered = await get({...fixture,...december});
  assert.equal(uncovered.summary.googleOrganicClicksTotal,null);
  assert.equal(uncovered.summary.totalCitationChecks,0);
  assert.equal(uncovered.summary.qualifiedInquiriesTotal,null);
  await ok(crmPath,{...december,channelEventType:confirmation.channelEventType,covered:true,count:0},'covered-december');
  const covered = await get({...fixture,...december});
  assert.equal(formatQualifiedInquiries(covered.summary.qualifiedInquiriesTotal),'0 条（已覆盖核查）');
  await ok('/gsc-clicks',{...observation,...december,id:'december-page',clicks:5});
  const decemberCheck = {...citation,id:'december-sample',checkedAt:'2026-12-01T16:00:00Z',sampleCount:3,status:'mentioned',citedUrl:null};
  await ok('/history-v2/citation',decemberCheck,'dec-check');
  await ok('/history-v2/citation',decemberCheck,'dec-check');
  await ok('/history-v2/citation',{...decemberCheck,id:'dec-absent',status:'absent',platform:'gemini'});
  const nextWindow = await get({...fixture,...december});
  assert.deepEqual(nextWindow.summary.citationChecksByStatus,{cited:0,mentioned:1,absent:1});
  assert.equal(nextWindow.summary.citationSampleCount,6);
  assert.equal(nextWindow.summary.citationDistribution.mentioned,1);
  assert.equal(nextWindow.summary.citationDistribution.absent,1);
  assert.equal(nextWindow.outcomes.flatMap(row => row.citations).find(c => c.id === 'december-sample')?.sampleCount,3);
  assert.equal(nextWindow.summary.googleOrganicClicksTotal,5);
  assert.equal(nextWindow.outcomes.find(o => o.id === 'history-v2')?.versionAttribution,'single_version');
  assert.equal((await get(fixture)).summary.qualifiedInquiriesTotal,1);
  assert.deepEqual(await get(production),baseline);

  await sql`UPDATE studio_drafts SET status='approved' WHERE id=${id}`;
  const prod = {...registration,...production,id:'prod-receipt-check',draftVersion:2,publishReceiptId:'receipt-clearance'};
  assert.equal((await ok('',prod)).json<PublishedGeoOutcomeView>().publicationState,'unverified_registration');
  const prodCitePath = '/' + prod.id + '/citation';
  const prodCitation = {...citation, origin:undefined, id:'prod-citation'};
  assert.equal((await post(prodCitePath, {...prodCitation, qualifiedInquiriesCount:9})).statusCode, 400);
  assert.deepEqual(await listPublishedGeoOutcomes(sql), await listPublishedGeoOutcomes(sql, production));
  // Historical registration tallies carry no dated CRM confirmation.
  await sql`UPDATE settings SET value = (SELECT jsonb_agg(CASE WHEN row->>'id'=${prod.id}
    THEN row || '{"qualifiedInquiriesCount":9}'::jsonb ELSE row END) FROM jsonb_array_elements(value) AS row)
    WHERE key=${GEO_OUTCOMES_SETTINGS_KEY}`;
  const savedCitation = await ok(prodCitePath, prodCitation);
  assert.equal(savedCitation.json().qualifiedInquiriesCount, null);
  const [coverage] = await sql`SELECT count(*)::int AS n FROM settings, jsonb_array_elements(value) AS row
    WHERE key=${GEO_INQUIRIES_SETTINGS_KEY} AND row->>'outcomeId'=${prod.id}`;
  assert.equal(coverage.n, 0);
  assert.deepEqual(await listPublishedGeoOutcomes(sql), await listPublishedGeoOutcomes(sql, production));
  const receipt = {id:prod.publishReceiptId,draft_id:id,version:2,status:'published',visibility:'public',url:prod.publishedUrl};
  await sql`INSERT INTO audit_log(actor,action,subject,after) VALUES('fixture','studio.publishing.receipt',
    ${'studio-publication:'+receipt.id},${sql.json(receipt)})`;
  const verified = await get(production);
  assert.equal(verified.outcomes[0].publicationState,'published_verified');
  assert.equal(verified.summary.qualifiedInquiriesTotal,null);
  assert.equal(verified.summary.googleOrganicClicksTotal,null);
  const revised = { ...prod, publishedAt:'2026-12-01', draftVersion:3, publishReceiptId:'r3-clearance' };
  await sql`UPDATE studio_drafts SET version=3 WHERE id=${id}`;
  await ok('',revised);
  const revisionReceipt = { ...receipt, id:revised.publishReceiptId, version:3 };
  await sql`INSERT INTO audit_log(actor,action,subject,after) VALUES('fixture','studio.publishing.receipt',
    ${'studio-publication:'+revisionReceipt.id},${sql.json(revisionReceipt)})`;
  const { history } = await readGeoOutcomeProjection(sql, prod.site);
  assert.equal(history.length,1);
  assert.equal(history[0].publishedAt, prod.publishedAt);
  assert.equal(history[0].verified,true);
  assert.equal(history[0].citations.length,1);
  await sql`INSERT INTO audit_log(actor,action,subject,after) VALUES('fixture','studio.publishing.receipt',
    ${'studio-publication:'+receipt.id},${sql.json({ ...receipt, status:'withdrawn' })})`;
  assert.equal((await readGeoOutcomeProjection(sql,prod.site)).history[0].publishedAt,revised.publishedAt);
  const removed = await app.inject({method:'DELETE',url:base+'/'+prod.id,headers:{'x-csrf-token':'dev'}});
  assert.equal(removed.statusCode,200);
  assert.deepEqual(await get(production),baseline);
  assert.equal(fetchSpy.mock.callCount(),0);
});

test('2,000 distinct pages reconcile in under 500 ms with in-memory settings', async t => {
  const pages = Array.from({length:2000}, (_,i) => ({id:'p'+i, url:registration.publishedUrl+i}));
  const settings = [
    {key:GEO_OUTCOMES_SETTINGS_KEY, value:pages.map(({id,url}) => ({...registration,id,publishedUrl:url}))},
    {key:GEO_PAGE_CLICKS_SETTINGS_KEY, value:pages.map(({id,url}) => ({...observation,id,canonicalUrl:url}))},
    {key:GEO_CITATIONS_SETTINGS_KEY, value:pages.map(({id,url}) => ({...citation,id,outcomeId:id,citedUrl:url}))},
    {key:GEO_INQUIRIES_SETTINGS_KEY, value:pages.map(({id}) => ({...confirmation,confirmationId:id,outcomeId:id,origin:registration.origin,keys:[]}))},
  ];
  // Warm the storage validators on a separate small snapshot before timing the full panel.
  let rows = settings.map(row => ({key:row.key, value:row.value.slice(0,100)}));
  const db = new Proxy(sql, {apply(_target,_this,[query]) {
    if (!query.raw) return query; // Parameter list for WHERE id IN.
    if (query[0].includes('FROM settings')) return rows;
    assert.match(query[0],/FROM studio_drafts/);
    return [];
  }});
  await listPublishedGeoOutcomes(db,{origin:registration.origin});
  rows = settings;
  const start = performance.now();
  const panel = await listPublishedGeoOutcomes(db,{origin:registration.origin});
  const elapsed = performance.now() - start;
  t.diagnostic('2,000 pages in '+elapsed.toFixed(2)+' ms');
  assert.equal(panel.outcomes.length,2000);
  assert.equal(panel.summary.googleOrganicClicksTotal,24000);
  assert.equal(panel.summary.citationSampleCount,2000);
  assert.equal(panel.summary.qualifiedInquiriesTotal,2000);
  assert.ok(elapsed < 500, '2,000 pages took '+elapsed.toFixed(2)+' ms');
});
