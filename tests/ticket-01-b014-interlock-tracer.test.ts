import './setup.ts';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFile, writeFile } from 'node:fs/promises';
import Fastify from 'fastify';
import sharp from 'sharp';
import { load } from 'cheerio';
import { unzipSync, strFromU8 } from 'fflate';
import { config } from '@aihot/backend/config';
import { closeDb, sql } from '@aihot/backend/db';
import { artifactHash } from '@aihot/backend/geo-gate/index';
import { readBoundClaims } from '@aihot/backend/geo-gate/bindings';
import { sha256, stableJson } from '@aihot/backend/lib/ids';
import { registerMediaLineageAsset, bindArtifactMedia } from '@aihot/backend/kb-ingest/media-lineage';
import { derivativePreviewPath } from '@aihot/backend/kb-ingest/media-preview';
import { syncTopicBridge322 } from '@aihot/backend/kb-ingest/topic-bridge';
import { wave12InterlockPreset } from '@aihot/backend/kb-ingest/policy';
import { promoteKbRecord } from '@aihot/backend/kb-ingest/index';
import { dryRunInterlockPreflight } from '@aihot/backend/interlock/release';
import { downgradeUnverifiedPhysicalClaims } from '@aihot/backend/interlock/physical-claims';
import { projectSiteCopy } from '@aihot/backend/interlock/site-copy';
import { exportStudioTask } from '@aihot/backend/studio/studio';
import { studioReleaseDocument } from '@aihot/backend/studio/studio-interlock-document';
import { interlockPreflightDryRunResult, localDraftPackResult, type StudioInterlockReview, type GeoOutcomesPanel } from '@aihot/contracts/studio-seo-geo';
import { registerAdminStudio } from '../apps/api/src/routes/admin-studio.ts';
import { registerAdminStudioSeoGeo } from '../apps/api/src/routes/admin-studio-seo-geo.ts';

after(closeDb);
const root = '/api/admin/studio/', geo = root+'seo-geo/';
const query = 'can led wall power supply and receiving card be replaced from the front on steel frame';
// chipshow_aihot_longform_kb_20261130.sqlite, immutable query of v_aihot_longform_packets.
// The source row is ACTIVE. READY_FOR_REVIEW below belongs to the isolated PG mirror.
const frozenSnapshotSha256 = '333177a88c80464e9a4cca54b5f6c4fed5fef726cd853744b247f725ab8f5caf';
const url = 'https://www.chipshow.com/guides/front-service-clearance/';
const title = 'How to Check Front Service Access on a Steel Frame';
const source = 'Mark the cabinet opening and frame members on the same drawing.';
const lead = 'Check the service path for the power supply and receiving card against the cabinet drawing and the installed steel frame. Mark the opening, support rails and cable routes on the same drawing. Request a CAD layout for the installation under review so the project team can compare available access with the cabinet service instructions.';
const faq = {q:'Which drawing should the installer bring?', a:source};
const unsignedService = ['Maintenance is possible without shutting power off.', 'Service modules without turning power off.',
  'Replace PSU without disconnecting mains.'];
const proposed = ['The power supply has a 70 mm stroke.', 'A 7-pin connector supports hot-swap.',
  'The receiving card supports live maintenance.', 'This steel frame guarantees full front extraction.',
  'The cabinet needs 92 mm clearance.', ...unsignedService];
const sections = [lead, '## How should the installer check the opening?',
  '| Project input | What to mark |\n| --- | --- |\n| Frame drawing | Rails beside the service opening |',
  'For an 18 sqm example, request a CAD layout with the power supply and receiving card marked.', source, '[Service drawing]('+url+')'];
const cleanBody = [...sections, '## Frequently Asked Questions', '**1. '+faq.q+'**\n\n'+faq.a].join('\n\n');
const privateFaq = {q:'What connector does the schematic show?', a:proposed[1]};
const body = [...sections, proposed[3], ...unsignedService, '## Frequently Asked Questions', '**1. '+faq.q+'**\n\n'+faq.a,
  '**2. '+privateFaq.q+'**\n\n'+privateFaq.a].join('\n\n');

test('B014 · isolated GSC signal to adopted GLOBAL draft, local RFQ and independent outcomes', async t => {
  assert.match((await sql`SHOW server_version`)[0].server_version, /^17\./);
  const app = Fastify();
  registerAdminStudio(app);
  registerAdminStudioSeoGeo(app);
  t.after(() => app.close());
  const oldAdmin = config.devAdmin;
  config.devAdmin = {displayName:'B014 fixture reviewer'};
  t.after(() => { config.devAdmin = oldAdmin; });
  const previousMode = process.env.STUDIO_DELIVERY_MODE;
  process.env.STUDIO_DELIVERY_MODE = 'manual';
  t.after(() => { if (previousMode === undefined) delete process.env.STUDIO_DELIVERY_MODE; else process.env.STUDIO_DELIVERY_MODE = previousMode; });
  const fetchSpy = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected external fetch in local tracer'); });
  const post = (path:string, payload:object, headers:Record<string,string> = {}) =>
    app.inject({method:'POST', url:path, headers:{'x-csrf-token':'dev', ...headers}, payload});
  const csv = 'query,page,impressions,clicks,position,period\n'+[query,url,120,3,8,'2026-10 fixture'].join(',');
  assert.equal((await post(root+'search-signals/import', {kind:'gsc', csv})).statusCode, 200);
  const [signal] = await sql<{id:string; kind:string; period:string}[]>`SELECT s.id,b.kind,s.record->>'period' AS period
    FROM studio_search_signals s JOIN studio_import_batches b ON b.id=s.batch_id WHERE s.record->>'query'=${query}`;
  assert.equal(signal.kind, 'gsc');
  assert.equal(signal.period, '2026-10 fixture');
  const promoted = await post(geo+'promote-signal', {signal_id:signal.id});
  assert.equal(promoted.statusCode, 200, promoted.body);
  const card = await post(geo+'create-upgrade-card', {signal_id:signal.id});
  const {recommendation_id, question_id} = card.json<{recommendation_id:string; question_id:string}>();
  assert.equal(question_id, promoted.json().question_id);
  const capacity = await post(root+'recommendations/capacity', {weekly_limit:5,lookback_days:14});
  assert.equal(capacity.statusCode, 200, capacity.body);
  const decision = await post(root+'recommendations/'+recommendation_id+'/decision', {action:'adopt'});
  assert.equal(decision.statusCode, 200, decision.body);
  const {task_id} = decision.json<{task_id:string}>();
  await sql`INSERT INTO sources(id,name,kind,enabled,first_party) VALUES('b014-source','Isolated service drawing','external',false,true)`;
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
    VALUES('b014-article','b014-source','b014',${url},'Cabinet access drawing',now(),now(),'ok',${source})`;
  const bind = await post(root+'tasks/'+task_id+'/materials', {article_ids:['b014-article']});
  assert.equal(bind.statusCode, 200, bind.body);
  const packet = (await exportStudioTask(task_id))!.request;
  assert.equal(packet.editorial_plan?.question_id, question_id);
  const original = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="310" height="180" viewBox="0 0 310 180"><rect width="310" height="180" fill="white"/><g fill="none" stroke="#265866" stroke-width="4"><rect x="24" y="18" width="262" height="144"/><rect x="45" y="36" width="84" height="100"/><rect x="153" y="58" width="94" height="64"/><path d="M170 90h92m-12-10 12 10-12 10"/></g></svg>');
  const [jpg, webp] = await Promise.all([sharp(original).jpeg().toBuffer(), sharp(original).webp().toBuffer()]);
  const figure = {slot:0, assetId:'B014-schematic', sourceSha256:sha256(original), derivedJpgSha256:sha256(jpg),
    webpPath:'https://www.chipshow.com/media/figures/b014-service.webp', webpSha256:sha256(webp),
    evidenceLevel:'schematic', licenseScope:'GLOBAL_WEB'} as const;
  const review: StudioInterlockReview = {workItemId:'B014-work', artifactId:'B014-artifact', draftVersion:2, questionId:'CS-GEO-041',
    site:'GLOBAL', canonicalUrl:url, claimIds:['B014-inspection','B014-extraction'], proposedClaims:proposed, faqs:[faq,privateFaq], figures:[figure],
    kbHealth:'PASS', readability:{bodyHash:sha256(cleanBody), exitCode:0, candidates:0, bareLists:0},
    llms:{GLOBAL:'Global service guide', US:'US service guide', EU:'EU service guide'},
    structuredEvidenceRefs:[{id:'B014-fact', claim:source, quote:source, sourceUrl:url, identity:'SPEC_CATALOG_BOUND',
      verificationStatus:'verified_primary', reuseMode:'link_and_summary'}]};
  const draft = {source:packet.articles[0].binding, title_en:title, title_zh:'钢架前维护检查', body_en:body,
    meta_description_en:'Compare the cabinet service opening with the steel frame drawing and bring the component layout to a project clearance review.',
    review_zh:'结合项目图纸核对检修开口和钢架位置。', evidence:[{claim:source,quote:source}], questions_zh:[],
    figures:[{template:'layer-stack', params:{}, alt_en:'Cabinet outline and service opening shown on the frame drawing', caption_en:proposed[2]}],
    keyword_hypothesis:query, interlock:review};
  const received = await post(root+'tasks/'+task_id+'/receive', {task_id, run_id:'b014-tracer-fixture',
    producer:{agent_id:'isolated-fixture',model:null,input_files:['sanitized-gsc-fixture.csv']},
    decisions:[{article_id:'b014-article',decision:'KEEP',reason_zh:'有工程图纸支持检修通道核对。'}], drafts:[draft]});
  assert.equal(received.json().state, 'received', received.body);
  const [row] = await sql<{id:string}[]>`SELECT id FROM studio_drafts WHERE task_id=${task_id}`;
  const input = {draftId:row.id, draftVersion:2};
  const forgedPayload = await post(geo+'interlock-preflight', {...input, claims:[], site:'GLOBAL', verdict:'PASS'});
  assert.equal(forgedPayload.statusCode, 400);
  const doc = studioReleaseDocument(row.id, draft, review);
  const projection = projectSiteCopy(doc, review, [{media:{...figure, adoptedVersion:2, ocrCjkHits:0}, jpg,
    alt:draft.figures[0].alt_en, caption:draft.figures[0].caption_en}],
    [{claim_id:'B014-extraction',site:'GLOBAL',text:proposed[3],text_sha256:sha256(proposed[3]),records:[]}], wave12InterlockPreset);
  const contentHash = artifactHash(projection.candidate);
  await sql`INSERT INTO interlock_work_items(id,lane,site,region) VALUES(${review.workItemId},1,'GLOBAL','GLOBAL')`;
  await sql`INSERT INTO interlock_artifacts VALUES(${doc.artifactId},${review.workItemId},${contentHash})`;
  const mirror = {source_sqlite_sha256:frozenSnapshotSha256,topics:[{question_id:'CS-GEO-041',slug:'front-service-steel-frame',
    owner_site:'GLOBAL',topic_status:'READY_FOR_REVIEW',is_vms_topic:false,work_item_id:review.workItemId}]} as const;
  await syncTopicBridge322(sql, mirror);
  await registerMediaLineageAsset(sql, {asset_id:figure.assetId,source_origin:'LOCAL_E_FACTORY',source_sha256:figure.sourceSha256,
    derivative_sha256:figure.derivedJpgSha256,webp_sha256:figure.webpSha256,ocr_pixel_cjk_clean:true,exif_stripped:true,
    quarantine_state:'APPROVED',region_scope:'GLOBAL',vms_roadway_only:false,publishable:true}, jpg);
  const binding = {artifact_id:doc.artifactId,asset_id:figure.assetId,article_is_vms:false,
    public_jpg_url:'https://www.chipshow.com/media/figures/b014-service.jpg',public_webp_url:figure.webpPath,jsonld_sha256:sha256(stableJson(figure))};
  await bindArtifactMedia(sql, binding);
  const selected = await post(root+'drafts/'+row.id+'/figure-selection', {version:1,figureIndex:0,artifactId:doc.artifactId,assetId:figure.assetId,
    sourceSha256:figure.sourceSha256,derivativeSha256:figure.derivedJpgSha256});
  assert.equal(selected.json().version, 2, selected.body);
  const ledger = await app.inject(root+'drafts/'+row.id+'/ledger');
  assert.equal(ledger.statusCode, 200, ledger.body);
  assert.ok(ledger.body.includes(figure.derivedJpgSha256));
  await sql`INSERT INTO kb_records(record_id,cfg_id,record_type,display_title,item_label,source_value,commercial_copy,record_status,
    use_permission,scope_text,source_family,requested_family,source_locator,source_doc_ref,source_snapshot_ref,source_url,
    content_hash,normalized_state,region_scope,publishable) VALUES('B014-fact','','ANSWER','Fixture drawing','Opening',${source},'',
    'ORIGINAL_DOCUMENT_READ','EDUCATIONAL','Inspection','drawing','drawing','sheet 1','fixture drawing','fixture snapshot',
    ${url},${sha256(source)},'CANDIDATE','GLOBAL',false)`;
  await promoteKbRecord(sql, {recordId:'B014-fact', contentHash:sha256(source), target:'GLOBAL',
    actor:'fixture reviewer', reason:'Educational inspection scope'}, wave12InterlockPreset);
  await sql`INSERT INTO claims VALUES('B014-inspection',${source},${sha256(source)},'GLOBAL')`;
  await sql`INSERT INTO claims VALUES('B014-extraction',${proposed[3]},${sha256(proposed[3])},'GLOBAL')`;
  await sql`INSERT INTO claim_bindings VALUES('B014-inspection','B014-fact'),('B014-extraction','B014-fact')`;

  async function blocked(code:string, request = input) {
    for (const path of ['interlock-preflight','local-draft-pack']) {
      const res = await post(geo+path, request);
      assert.equal(res.statusCode, 422, res.body);
      const result = localDraftPackResult.parse(res.json());
      assert.ok(!result.ok);
      assert.equal(result.verdict.status, 'FAIL');
      assert.ok(result.verdict.failures.includes(code), JSON.stringify(result.verdict));
      assert.equal(result.errorCode, result.verdict.failures[0]);
      if (code === 'CLAIM_REGION') assert.equal(result.errorCode, code);
      assert.equal(result.pack, null);
      assert.equal(result.releaseWritten, false);
      assert.equal(result.externalWrites, 0);
    }
    assert.equal((await sql`SELECT count(*)::int AS n FROM interlock_releases`)[0].n, 0);
  }
  await sql`UPDATE kb_records SET region_scope='EU' WHERE record_id='B014-fact'`;
  await blocked('CLAIM_REGION');
  await sql`UPDATE kb_records SET region_scope='GLOBAL' WHERE record_id='B014-fact'`;
  await blocked('DRAFT_VERSION', {...input,draftVersion:1});
  await sql`UPDATE studio_drafts SET version=3 WHERE id=${row.id}`;
  await blocked('DRAFT_VERSION');
  await blocked('DRAFT_VERSION', {...input,draftVersion:3});
  await sql`UPDATE studio_drafts SET version=2 WHERE id=${row.id}`;
  await sql`UPDATE topic_bridge_322 SET work_item_id=NULL WHERE question_id='CS-GEO-041'`;
  await blocked('TOPIC_BRIDGE_MISSING');
  const forged = await dryRunInterlockPreflight(sql, review.workItemId, {...doc, topicBridge:{...mirror.topics[0],
    source_sqlite_sha256:mirror.source_sqlite_sha256, bridge_mode:'READ_ONLY_MIRROR', community_signal_scope:'TOPIC_ONLY'}});
  assert.ok(forged.verdict.failures.includes('TOPIC_BRIDGE_MISSING'));
  await sql`UPDATE topic_bridge_322 SET work_item_id=${review.workItemId} WHERE question_id='CS-GEO-041'`;
  await sql`DELETE FROM artifact_media_bindings WHERE artifact_id=${doc.artifactId}`;
  await blocked('MEDIA_LINEAGE_MISSING');
  await bindArtifactMedia(sql, {...binding, jsonld_sha256:sha256('different licensing sidecar')});
  await blocked('FIGURE_LINEAGE');
  await bindArtifactMedia(sql, binding);
  const jpgPath = derivativePreviewPath(figure.derivedJpgSha256);
  await writeFile(jpgPath, webp);
  await blocked('FIGURE_JPG_HASH');
  await writeFile(jpgPath, jpg);
  await sql`UPDATE interlock_artifacts SET content_hash=${sha256('earlier draft')} WHERE id=${doc.artifactId}`;
  await blocked('ARTIFACT_VERSION');
  await sql`UPDATE interlock_artifacts SET content_hash=${contentHash} WHERE id=${doc.artifactId}`;

  const checked = await post(geo+'interlock-preflight', input);
  assert.equal(checked.statusCode, 200, checked.body);
  const preflight = interlockPreflightDryRunResult.parse(checked.json());
  assert.equal(preflight.verdict.status, 'PASS');
  assert.deepEqual(preflight.verdict.failures, []);
  assert.deepEqual(preflight.topicBridge, {questionId:'CS-GEO-041', ownerSite:'GLOBAL', sourceSnapshotSha256:frozenSnapshotSha256, reviewStatus:'READY_FOR_REVIEW'});
  const registered = await dryRunInterlockPreflight(sql, review.workItemId, projection.candidate);
  assert.deepEqual(registered.verdict, preflight.verdict);
  assert.deepEqual(new Set(preflight.downgradedClaims.map(c => c.originalText)), new Set(proposed));
  assert.ok(preflight.downgradedClaims.every(c => c.evidenceLevel==='schematic' && c.status==='PENDING' && c.reason));
  assert.deepEqual(preflight.adoptedMedia, [{...figure, adoptedVersion:2,ocrCjkHits:0}]);
  const response = await post(geo+'local-draft-pack', input);
  assert.equal(response.statusCode, 200, response.body);
  const built = localDraftPackResult.parse(response.json());
  assert.ok(built.ok);
  const {pack} = built;
  assert.deepEqual(built.downgradedClaims, preflight.downgradedClaims);
  const {inventory, ...identity} = pack.receipt;
  assert.deepEqual(identity, {siteKey:'GLOBAL',templateSlot:'wp_acf_article',projectJurisdiction:'GLOBAL',sourceQuestionId:'CS-GEO-041',ownerSite:'GLOBAL',...input,artifactId:doc.artifactId,
    contentHash,verdict:'PASS',releaseWritten:false,externalWrites:0,deliveryMode:'manual'});
  assert.equal(pack.workItemId, review.workItemId);
  assert.deepEqual(Object.values(pack.fourChannelManifest).map(c => c.status), ['READY_LOCAL_DRAFT',...Array(3).fill('PLANNED_TICKET_05')]);
  const $ = load(pack.html);
  assert.equal($('meta[name=robots]').attr('content'), 'noindex, nofollow');
  assert.equal($('link[rel=canonical]').attr('href'), url);
  assert.equal($('h1').text(), title);
  assert.equal($('#direct-answer').text(), lead);
  assert.ok(lead.split(/\s+/).length >= 45 && lead.split(/\s+/).length <= 60);
  assert.equal($('figure').attr('data-source-sha256'), sha256(original));
  assert.equal(sha256(Buffer.from($('figure img').attr('src')!.split(',')[1],'base64')), sha256(jpg));
  assert.equal($('figcaption').text(), 'Cabinet service schematic.');
  for (const claim of unsignedService) assert.ok(!pack.html.includes(claim), claim);
  assert.doesNotMatch(pack.html, /70\s*mm|7-pin|hot.swap|live maintenance|guarantee|92 mm/i);
  assert.doesNotMatch($('h1,h2,button,a,#direct-answer').text(), /for reference only|subject to actual|disclaimer|仅供参考|免责声明|具体以实际为准/i);
  assert.equal($('footer.eng-spec-note').length, 1);
  assert.equal($('script:not([type="application/ld+json"]),iframe,model-viewer').length, 0);
  const graph = JSON.parse($('script[type="application/ld+json"]').text())['@graph'];
  assert.equal(graph[0]['@type'], 'TechArticle');
  assert.equal(graph[1]['@type'], 'FAQPage');
  assert.deepEqual(graph[1].mainEntity, $('#faq h3').toArray().map(h => ({'@type':'Question',name:$(h).text(),
    acceptedAnswer:{'@type':'Answer',text:$(h).next('p').text()}})));
  assert.ok($('a[href="#project-rfq"]').length);
  const base = 'http://localhost'+geo+'local-draft-pack/';
  const queryString = new URLSearchParams({draftId:row.id,draftVersion:'2'});
  const preview = await app.inject(new URL('index.html?'+queryString,base).pathname+'?'+queryString);
  assert.equal(preview.body, pack.html);
  const inquiry = new URL($('#project-rfq a').attr('href')!, base);
  const replay = await app.inject(inquiry.pathname+inquiry.search);
  assert.equal(replay.body, pack.rfqDraftHtml);
  const form = $('#project-rfq form').has('input[name=drawing][value=available]'), values = new URLSearchParams();
  form.find('input[type=hidden]').each((_, element) => { values.set($(element).attr('name')!, $(element).val()!.toString()); });
  assert.deepEqual(Object.fromEntries(values), {site:'GLOBAL',siteKey:'GLOBAL',projectJurisdiction:'GLOBAL',questionId:'CS-GEO-041',draftId:row.id,draftVersion:'2',artifactId:doc.artifactId,drawing:'available'});
  const button = form.find('button[value=receiving-card]');
  const submit = new URL(button.attr('formaction')!,base);
  values.set('component','receiving-card');
  const receipt = await app.inject(submit.pathname+'?'+values);
  assert.equal(load(receipt.body)(submit.hash).text(), 'Receiving card · Frame drawing available');
  const archive = await app.inject(geo+'local-draft-pack/draft.zip?'+queryString);
  const files = unzipSync(archive.rawPayload);
  assert.deepEqual(JSON.parse(strFromU8(files['receipt.json'])),pack.receipt);
  for (const [file, bytes] of Object.entries(files).filter(([name]) => name !== 'receipt.json')) {
    assert.deepEqual(inventory[file],{bytes:bytes.length,sha256:sha256(Buffer.from(bytes))});
  }
  assert.equal(sha256(Buffer.from(files['figures/'+sha256(jpg)+'.jpg'])), sha256(jpg));
  assert.deepEqual(JSON.parse(strFromU8(files['media-lineage.json'])), pack.adoptedMedia);
  assert.equal(strFromU8(files['project-rfq.html']), pack.rfqDraftHtml);
  const output = process.argv.find(arg => arg.startsWith('--preview-zip='));
  if (output) await writeFile(output.slice('--preview-zip='.length), archive.rawPayload, {flag:'wx'});
  assert.deepEqual((await post(geo+'local-draft-pack', input)).json(), built);

  const outcomes = (await app.inject(geo+'outcomes')).json<GeoOutcomesPanel>();
  assert.deepEqual(outcomes.outcomes, []);
  assert.equal(outcomes.summary.qualifiedInquiriesTotal, null);
  assert.equal((await sql`SELECT state FROM interlock_work_items WHERE id=${review.workItemId}`)[0].state, 'OPEN');
  assert.equal((await sql`SELECT count(*)::int AS n FROM interlock_releases`)[0].n, 0);
  // Independent historical fixture exercises the existing outcomes readback and replay key.
  await sql`INSERT INTO studio_tasks(id,request,state,created_by) VALUES('b014-history-task','{}','received','fixture')`;
  await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,status,reviewed_at,updated_by)
    SELECT 'history-b014','b014-history-task',article_id,document-'interlock','approved',now(),'fixture' FROM studio_drafts WHERE id=${row.id}`;
  const historicalUrl = 'https://www.chipshow.com/guides/historical-review/';
  const historical = await post(geo+'outcomes', {draftId:'history-b014',draftVersion:1,site:'global',publishedUrl:historicalUrl,publishedAt:'2026-10-01'});
  assert.equal(historical.statusCode, 200, historical.body);
  const check = {platform:'chatgpt',query:'historical cabinet guide',status:'cited',citedUrl:historicalUrl,checkedAt:'2026-11-01'};
  for (let i=0; i<2; i++) {
    const reply = await post(geo+'outcomes/'+historical.json().id+'/citation', check, {'idempotency-key':'b014-history-replay'});
    assert.equal(reply.statusCode, 200, reply.body);
  }
  const measured = (await app.inject(geo+'outcomes')).json<GeoOutcomesPanel>();
  assert.deepEqual(measured.outcomes.map(o => o.draftId), ['history-b014']);
  assert.equal(measured.summary.totalCitationChecks, 1);
  assert.equal(measured.summary.qualifiedInquiriesTotal, null);
  assert.equal(fetchSpy.mock.callCount(), 0);
  assert.deepEqual(await readFile(jpgPath), jpg);

  await sql`UPDATE kb_records SET use_permission='SIGNED_PHYSICAL_SCOPE',source_value=${proposed[3]}
    WHERE record_id='B014-fact'`;
  const signed = await readBoundClaims(sql, ['B014-extraction']);
  assert.deepEqual(downgradeUnverifiedPhysicalClaims([proposed[3]],signed,'GLOBAL',wave12InterlockPreset), []);
  await sql`UPDATE kb_promotions SET target_site='US' WHERE record_id='B014-fact'`;
  const otherSite = await readBoundClaims(sql,['B014-extraction']);
  assert.equal(downgradeUnverifiedPhysicalClaims([proposed[3]],otherSite,'GLOBAL',wave12InterlockPreset)[0].status,'PENDING');
});

test('only an exact site-compatible signed physical statement can survive the downgrade', () => {
  const text = proposed[0];
  const record = {record_id:'physical',record_type:'SPEC_PARAM',publishable:true,normalized_state:'VERIFIED',
    region_scope:'GLOBAL',neutral_physical_spec:true,source_url:url,signed_physical_text:text} as const;
  const claim = {claim_id:'stroke',site:'GLOBAL',text,text_sha256:sha256(text),records:[record]} as const;
  assert.deepEqual(downgradeUnverifiedPhysicalClaims([text,proposed[1]], [{...claim,records:[record]}],
    'GLOBAL', wave12InterlockPreset).map(c => c.originalText), [proposed[1]]);
  assert.equal(downgradeUnverifiedPhysicalClaims([text], [{...claim,records:[{...record,region_scope:'EU'}]}], 'GLOBAL', wave12InterlockPreset).length, 1);
  assert.equal(downgradeUnverifiedPhysicalClaims([text], [{...claim,records:[{...record,signed_physical_text:null}]}], 'GLOBAL', wave12InterlockPreset).length, 1);
  const extraEnergized = [
    'Can be serviced with power on in rear-restricted steel frames.',
    'Allows energized module swap.',
    'Perform maintenance under power.',
  ];
  assert.equal(downgradeUnverifiedPhysicalClaims(extraEnergized, [], 'GLOBAL', wave12InterlockPreset).length, extraEnergized.length);
  assert.deepEqual(downgradeUnverifiedPhysicalClaims([
    'Disconnect mains power before servicing the power supply.',
    'Use a hex key with a collar on the cabinet latch.',
  ], [], 'GLOBAL', wave12InterlockPreset), []);
});
