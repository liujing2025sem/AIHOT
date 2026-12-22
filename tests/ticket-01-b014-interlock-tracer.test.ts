import './setup.ts';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFile, writeFile } from 'node:fs/promises';
import Fastify from 'fastify';
import { b014Fixture, lead, proposed, query, source, title, unsignedService, url } from './ticket-01-fixture.ts';
import { renderLocalSiteDraftPack } from '@aihot/backend/studio/site-draft-pack';
import { load } from 'cheerio';
import { unzipSync, strFromU8 } from 'fflate';
import { config } from '@aihot/backend/config';
import { closeDb, sql } from '@aihot/backend/db';
import { artifactHash } from '@aihot/backend/geo-gate/index';
import type { VisionContext } from '@aihot/contracts/geo-v5';
import { geoEvidence } from '@aihot/backend/studio/geo-evidence';
import { readBoundClaims } from '@aihot/backend/geo-gate/bindings';
import { sha256, stableJson } from '@aihot/backend/lib/ids';
import { registerMediaLineageAsset, bindArtifactMedia } from '@aihot/backend/kb-ingest/media-lineage';
import { derivativePreviewPath } from '@aihot/backend/kb-ingest/media-preview';
import { syncTopicBridge322 } from '@aihot/backend/kb-ingest/topic-bridge';
import { wave12InterlockPreset } from '@aihot/backend/kb-ingest/policy';
import { promoteKbRecord } from '@aihot/backend/kb-ingest/index';
import { dryRunInterlockPreflight } from '@aihot/backend/interlock/release';
import { downgradeUnverifiedPhysicalClaims } from '@aihot/backend/interlock/physical-claims';
import { projectSiteCopy, signedDocumentHash } from '@aihot/backend/interlock/site-copy';
import { exportStudioTask } from '@aihot/backend/studio/studio';
import { currentRights, writeRights } from '@aihot/backend/studio/studio-figure-auth';
import { studioReleaseDocument } from '@aihot/backend/studio/studio-interlock-document';
import { interlockPreflightDryRunResult, localDraftPackResult, type GeoOutcomesPanel } from '@aihot/contracts/studio-seo-geo';
import { registerAdminStudio } from '../apps/api/src/routes/admin-studio.ts';
import { registerAdminStudioSeoGeo } from '../apps/api/src/routes/admin-studio-seo-geo.ts';

after(closeDb);
const root = '/api/admin/studio/', geo = root+'seo-geo/';
// chipshow_aihot_longform_kb_20261130.sqlite, immutable query of v_aihot_longform_packets.
// The source row is ACTIVE. READY_FOR_REVIEW below belongs to the isolated PG mirror.
const frozenSnapshotSha256 = '333177a88c80464e9a4cca54b5f6c4fed5fef726cd853744b247f725ab8f5caf';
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
  const {draft: fixtureDraft, review, figure, original, jpg, webp} = await b014Fixture();
  const draft = {...fixtureDraft, source:packet.articles[0].binding};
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

  const boardRead = await app.inject(geo.slice(0, -1) + '?view=preflight&draftId=' + encodeURIComponent(input.draftId));
  assert.equal(boardRead.statusCode, 200, boardRead.body);
  const sources = boardRead.json().draftSources;
  assert.equal(sources.site, review.site);
  assert.ok(Number.isFinite(Date.parse(sources.topicSyncedAt)));
  assert.ok(sources.claims.length > 0);
  assert.ok(sources.claims.every((row: { claimId: string }) => review.claimIds.includes(row.claimId)));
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
  assert.equal($('figcaption').first().text(), draft.figures[0].caption_en);
  assert.match($('figcaption').last().text(), /Steel-frame front-service clearance cutaway/);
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

  // Bind a schematic and independently verify that a later revocation stops the original download.
  const controlled = { ...figure, deterministic: true, provenanceId: 'fixture-source', rightsId: 'fixture-web' };
  const approvedReview = { ...review, figures: [controlled] };
  await sql`UPDATE studio_drafts SET status='approved', document=jsonb_set(document,'{interlock}',${sql.json(approvedReview)}::jsonb)
    WHERE id=${row.id}`;
  await sql`UPDATE artifact_media_bindings SET jsonld_sha256=${sha256(stableJson(controlled))}
    WHERE artifact_id=${doc.artifactId} AND asset_id=${figure.assetId}`;
  const selectedDoc = studioReleaseDocument(row.id, draft, approvedReview);
  const candidate = projectSiteCopy(selectedDoc, approvedReview, [{media:{...controlled, adoptedVersion:2, ocrCjkHits:0},
    jpg, alt:draft.figures[0].alt_en, caption:draft.figures[0].caption_en}], await readBoundClaims(sql,review.claimIds), wave12InterlockPreset);
  await sql`UPDATE interlock_artifacts SET content_hash=${artifactHash(candidate.candidate)} WHERE id=${doc.artifactId}`;
  for (const [factId, field, value] of [['opening','opening','10 x 5 m'], ['panel','cabinet','960 x 960 mm']]) {
    await sql`INSERT INTO kb_records(record_id,cfg_id,record_type,display_title,item_label,source_value,commercial_copy,record_status,
      use_permission,scope_text,source_family,requested_family,source_locator,source_doc_ref,source_snapshot_ref,source_url,
      content_hash,normalized_state,region_scope,publishable) VALUES(${factId},'','ANSWER','Fixture',${field},${value},'',
      'ORIGINAL_DOCUMENT_READ','EDUCATIONAL','Inspection','drawing','drawing','sheet 1','fixture','fixture',${url},
      ${sha256(value)},'CANDIDATE','GLOBAL',false)`;
    await promoteKbRecord(sql, {recordId:factId,contentHash:sha256(value),target:'GLOBAL',actor:'fixture',reason:'Fixture dimensions'}, wave12InterlockPreset);
    await sql`INSERT INTO claim_bindings VALUES('B014-inspection',${factId})`;
  }
  const vision = geo + 'v4/global/vision/';
  const selection = { ...input, assetId:figure.assetId, artifactId:doc.artifactId, template:'cabinet_fit',
    purpose:'storyboard', factIds:['opening','panel'] };
  assert.equal((await post(vision+'preview', selection)).statusCode,422);
  const grant = { ...input, assetId:figure.assetId, artifactId:doc.artifactId, provenanceId:controlled.provenanceId,
    rightsId:controlled.rightsId, sourceSha256:figure.sourceSha256, evidenceSha256:sha256('license fixture'),
    evidenceRef:'fixture-grant', owner:'Fixture', confirmed:true, licenseScope:'GLOBAL_WEB',
    purposes:['web','storyboard'], portrait:'not_applicable', expiresAt:null };
  await writeRights(sql, 'global', { ...grant, confirmed:true, purposes:['web'], licenseScope:'GLOBAL_WEB', portrait:'not_applicable',
    evidenceSha256:sha256('previous license'), expiresAt:'2026-01-02T00:00:00Z' },'fixture','2026-01-01T00:00:00Z');
  const beforeGrant = await sql.begin('read only', tx => currentRights(tx, 'global', { ...grant, draftVersion:3 }));
  assert.equal(beforeGrant,null);
  const imageState = async () => {
    const query = new URLSearchParams({ draftId:row.id, draftVersion:'2' });
    const response = await app.inject(geo + 'v4/global/vision?' + query);
    assert.equal(response.statusCode, 200, response.body);
    return response.json<VisionContext>().assets[0].failures;
  };
  await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{figures,0,alt_en}','"changed after selection"')
    WHERE id=${row.id}`;
  assert.ok((await imageState()).includes('FIGURE_ADOPTION'));
  assert.equal((await post(vision+'rights', grant)).statusCode, 409);
  await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{figures}',${sql.json(draft.figures)}::jsonb) WHERE id=${row.id}`;
  const registeredRights = await post(vision+'rights', grant);
  assert.equal(registeredRights.statusCode,200,registeredRights.body);
  assert.equal((await post(vision+'rights', grant)).statusCode,409);
  const mediaCheck = () => post(geo+'v4/global/content/check', {
    source:'Drawing', candidate:'Drawing', mode:'BRAND_RESTRUCTURE', bindings:[],
    assets:[{kind:'ILLUSTRATION',placement:'PRODUCT',label:'Drawing',
      provenanceId:controlled.provenanceId,rightsId:controlled.rightsId}],
  });
  assert.equal((await mediaCheck()).json().checks[0].state,'PASS');
  // The public content checks must share the adopted image, rights and sidecar with the download gate.
  await sql`UPDATE artifact_media_bindings SET jsonld_sha256=${sha256('other evidence')}
    WHERE artifact_id=${doc.artifactId} AND asset_id=${figure.assetId}`;
  assert.equal((await mediaCheck()).json().checks[0].state, 'GRAY', 'sidecar replaced');
  const photo = { ...controlled, evidenceLevel: 'photograph' };
  await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{interlock,figures,0}',${sql.json(photo)}::jsonb)
    WHERE id=${row.id}`;
  await sql`UPDATE artifact_media_bindings SET jsonld_sha256=${sha256(stableJson(photo))}
    WHERE artifact_id=${doc.artifactId} AND asset_id=${figure.assetId}`;
  assert.equal((await mediaCheck()).json().checks[0].state, 'GRAY', 'photo has no portrait clearance');
  await sql`UPDATE studio_drafts SET document=jsonb_set(jsonb_set(document,'{interlock,figures,0}',${sql.json(controlled)}::jsonb),
    '{figures,0,alt_en}','"An unselected replacement"') WHERE id=${row.id}`;
  await sql`UPDATE artifact_media_bindings SET jsonld_sha256=${sha256(stableJson(controlled))}
    WHERE artifact_id=${doc.artifactId} AND asset_id=${figure.assetId}`;
  assert.equal((await mediaCheck()).json().checks[0].state, 'GRAY', 'slot changed after adoption');
  await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{figures}',${sql.json(draft.figures)}::jsonb) WHERE id=${row.id}`;
  assert.equal((await mediaCheck()).json().checks[0].state,'PASS');
  for (const figures of [null, { bad:1 }, [controlled, controlled], [{ ...controlled, unexpected:true }]]) {
    await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{interlock,figures}',${JSON.stringify(figures)}::jsonb)
      WHERE id=${row.id}`;
    const check = await mediaCheck();
    assert.equal(check.statusCode, 200, check.body);
    assert.equal(check.json().checks[0].state, 'GRAY');
    assert.equal((await app.inject(geo + 'v4/global/overview')).statusCode, 200);
  }
  await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{interlock}',${sql.json(approvedReview)}::jsonb)
    WHERE id=${row.id}`;
  const [rightsRow] = await sql`SELECT subject FROM audit_log WHERE action='studio.figure.rights' ORDER BY id DESC LIMIT 1`;
  const [broken] = await sql`INSERT INTO audit_log(actor,action,subject,after)
    VALUES('fixture','studio.figure.rights',${rightsRow.subject},'{"revokedAt":"invalid"}') RETURNING id`;
  const brokenCheck = await mediaCheck();
  assert.equal(brokenCheck.statusCode, 200, brokenCheck.body);
  assert.equal(brokenCheck.json().checks[0].state, 'GRAY', 'a damaged revocation cannot revive an earlier grant');
  await sql`DELETE FROM audit_log WHERE id=${broken.id}`;
  assert.deepEqual(await imageState(), []);
  await sql`UPDATE media_lineage_assets SET vms_roadway_only=true WHERE asset_id=${figure.assetId}`;
  assert.ok((await imageState()).includes('MEDIA_VMS_MISUSE'));
  assert.equal((await mediaCheck()).json().checks[0].state, 'GRAY');
  await sql`UPDATE topic_bridge_322 SET is_vms_topic=true WHERE work_item_id=${review.workItemId}`;
  assert.deepEqual(await imageState(), []);
  assert.equal((await mediaCheck()).json().checks[0].state, 'PASS');
  await sql`UPDATE topic_bridge_322 SET is_vms_topic=false WHERE work_item_id=${review.workItemId}`;
  await sql`UPDATE media_lineage_assets SET vms_roadway_only=false WHERE asset_id=${figure.assetId}`;
  const licensedAt = new Date();
  const frame = await post(vision+'preview', selection);
  assert.equal(frame.statusCode,200,frame.body.slice(0,300));
  assert.match(frame.json().caption,/50 cabinets.*66 cabinets/);
  const download = { selection, signature:frame.json().signature };
  const bundle = await post(vision+'download', download);
  assert.equal(bundle.statusCode,200,bundle.body.slice(0,200));
  assert.ok(unzipSync(bundle.rawPayload)['caption.vtt']);
  assert.equal((await post(vision+'download', { ...download, signature:'0'.repeat(64) })).statusCode,409);
  assert.equal((await post(vision+'revoke', {...input,artifactId:doc.artifactId,assetId:figure.assetId,rightsId:controlled.rightsId,reason:'Revoked fixture'})).statusCode,200);
  assert.equal((await post(vision+'download', download)).statusCode,422);
  assert.equal((await post(vision+'rights', grant)).statusCode,409);
  await blocked('MEDIA_AUTH_REVOKED');
  // The database may record a revocation later than its effective time.
  await sql`UPDATE audit_log SET created_at=now()+interval '15 minutes'
    WHERE subject=${rightsRow.subject} AND after->>'revokedAt' IS NOT NULL`;
  assert.equal((await mediaCheck()).json().checks[0].state,'GRAY');
  const evidence = await sql.begin('read only', tx => geoEvidence(tx, 'global'));
  assert.equal(evidence.mediaAt(new Date('2025-01-01T00:00:00Z')).assets.size, 0, 'no credit before adoption');
  assert.equal(evidence.mediaAt(licensedAt).assets.get(figure.webpPath)?.authorized, true, 'licensed during the earlier window');
  assert.equal(evidence.mediaAt(new Date()).assets.has(figure.webpPath), false, 'revoked for current work');
  assert.equal((await mediaCheck()).json().checks[0].state,'GRAY');
  assert.equal(fetchSpy.mock.callCount(),0);

  // Frozen B014 signing fixture. This exercises Studio's binding and revocation before authoring UI exists.
  const expectedDigest = 'ce20b53bc998dbf10b2cc5b0228880bf7d2eb48821fa810eb1fd6ce19f4a55fd';
  const signedFigures = draft.figures.map(f => ({alt:f.alt_en, caption:f.caption_en}));
  assert.equal(signedDocumentHash(doc, review, signedFigures), expectedDigest);
  await sql`UPDATE kb_records SET use_permission='SIGNED_PHYSICAL_SCOPE',source_value=${proposed[3]},source_snapshot_ref=${expectedDigest}
    WHERE record_id='B014-fact'`;
  const signed = await readBoundClaims(sql, ['B014-extraction']);
  const digest = signed[0].records[0].signed_document_sha256;
  assert.equal(digest, expectedDigest);
  assert.match(digest, /^[0-9a-f]{64}$/);
  const checkDocument = (titleEn:string) => downgradeUnverifiedPhysicalClaims([proposed[3]],signed,'GLOBAL',wave12InterlockPreset,
    {requiredDocumentSha256:signedDocumentHash({...doc, titleEn}, review, signedFigures)});
  assert.deepEqual(checkDocument(doc.titleEn), []);
  assert.equal(checkDocument(doc.titleEn + '!')[0].status, 'PENDING');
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
    'Replace the axial front-service module while the wall stays on.',
    'Can be serviced with power on in rear-restricted steel frames.',
    'Allows energized module swap.',
    'Perform maintenance under power.',
    'Powered servicing is supported.',
    'Can be serviced powered on.',
    'Power-on module replacement is supported.',
    'Replace the power supply under power.',
    'Swap modules while power is on.',
    'Service the module under live power.',
    'Mains power stays on during module replacement.',
    'Module replacement does not require a shutdown.',
    'Modules can be swapped without a shutdown.',
    'No power-off is needed to replace the receiving card.',
    'Keep the display running during front maintenance.',
    'Zero downtime module swap.',
    'You do not need to power off the cabinet before servicing.',
    'The cabinet remains switched on during module replacement.',
    'A shutdown is optional during module replacement.',
    'Modules can be replaced without interrupting mains power.',
    'De-energizing is not required before swapping a receiving card.',
    'Front maintenance avoids any power outage.',
    'The wall stays active while swapping a power supply.',
    'Skip powering down when replacing a module.',
    'The cabinet draws mains power throughout module replacement.',
    'Mains voltage remains present at the module terminals throughout module replacement.',
    'Module replacement can proceed while electricity continues to flow to the cabinet.',
    'Power continues to flow through the cabinet during module replacement.',
    'The power supply can be replaced while the cabinet is drawing current.',
    'Module service requires no break in the electrical supply.',
    'The breaker stays closed during front maintenance.',
    'The circuit remains closed while swapping a receiving card.',
    'Do not service the controller while energized, although module replacement under mains power is permitted.',
    'Technicians may disconnect mains power before servicing the cabinet at their discretion.',
    'Playback continues throughout module replacement.',
    'Disconnect mains power before servicing the cabinet only if the red indicator flashes.',
    'Disconnect the data cable before servicing the powered cabinet.',
    'Disconnect mains power before servicing the controller and keep the adjacent cabinet energized throughout module replacement.',
    'Do not service the cabinet until it is energized.',
    'Only service the power supply after turning off the screen.',
    'The display remains operational throughout component replacement.',
    'The module terminals remain at 48 V throughout replacement.',
    'The cabinet stays warm and glowing while technicians swap parts.',
    'The display remains operational during front cabinet work.',
    'De-energize the screen before servicing the power supply.',
    'The display remains operational throughout component replacements.',
    'Modules are replaceable while the cabinet remains live.',
    'The display remains operational throughout a module exchange.',
    'Disconnect mains power before servicing the cabinet. This step is optional.',
    'Is mains isolation optional?',
    'Mains isolation is entirely discretionary.',
    'Is mains isolation discretionary?',
    'Unplugging the cabinet is optional.',
    'Does the cabinet need to be unplugged?',
    'Does the cabinet need to be disconnected from the mains?',
    'Can the cabinet stay connected to the mains?',
    'Does the breaker need to be opened?',
    'Leaving the cabinet plugged in is fine.',
  ];
  assert.equal(downgradeUnverifiedPhysicalClaims(extraEnergized, [], 'GLOBAL', wave12InterlockPreset).length, extraEnergized.length);
  assert.deepEqual(downgradeUnverifiedPhysicalClaims([
    'Disconnect mains power before servicing the power supply.',
    'Shut down and isolate mains power before module replacement.',
    'De-energize the cabinet before servicing.',
    'Only replace the module after isolating the electrical supply.',
    'Do not service the cabinet while energized.',
    'Do not service the cabinet while mains power is present.',
    'Never replace modules with mains power on.',
    'The cabinet must not be serviced while powered.',
    'Do not rely on an isolated drawing without checking the cabinet revision.',
    'Check the current cabinet drawing before replacing a module.',
    'Use a hex key with a collar on the cabinet latch.',
    'Confirm the cabinet power supply rating.',
  ], [], 'GLOBAL', wave12InterlockPreset), []);
});

test('projectSiteCopy screens engineeringBasis and related link labels for unsigned physical claims', async () => {
  const {draft, review, figure, jpg} = await b014Fixture();
  const baseDoc = studioReleaseDocument('B014-footer-guard', draft, review);
  const badReview = {
    ...review,
    engineeringBasis: proposed[2],
    relatedLinks: [{label: proposed[2], url: 'https://www.chipshow.com/guides/safe-service/'}],
  };
  const copy = projectSiteCopy(baseDoc, badReview, [{
    media: {...figure, adoptedVersion:2, ocrCjkHits:0}, jpg,
    alt: draft.figures[0].alt_en, caption: draft.figures[0].caption_en,
  }], [], wave12InterlockPreset);
  assert.ok(copy.failures.includes('ENGINEERING_BASIS'));
  assert.ok(copy.failures.includes('RELATED_LINK_CLAIM'));
  assert.ok(copy.downgradedClaims.some(c => c.originalText === proposed[2]));
  const rendered = renderLocalSiteDraftPack({draftId:'B014-footer-guard', draftVersion:2}, badReview, baseDoc, sha256('guard'), copy);
  const dom = load(rendered.files['index.html'].toString());
  assert.equal(dom('footer').text().includes(proposed[2]), false);
  assert.equal(dom('nav a').text().includes(proposed[2]), false);
});

test('projectSiteCopy holds unsigned safety instructions across all 7 surfaces and sanitizes held headlines', async () => {
  const {draft, review, figure, jpg} = await b014Fixture();
  const rule = 'Disconnect mains power before servicing the cabinet.';
  for (const snippet of [
    rule,
    `${rule} This step is optional.`,
    `${rule}\n\nNewer hardware follows a different procedure.`,
    `${rule}\n\nNewer hardware follows a different procedure. The packing list is on file.`,
    `## ${rule}`,
    `| Rule | Detail |\n| --- | --- |\n| Power | ${rule} |`,
    `[${rule}](https://www.chipshow.com/guides/front-service-clearance/)`,
  ]) {
    const body = draft.body_en.replace('## Frequently Asked Questions', snippet + '\n\n## Frequently Asked Questions');
    const rev = {...review, readability:{...review.readability!, bodyHash:sha256(body)}};
    const doc = studioReleaseDocument('B014-unsigned-rule', {...draft, body_en:body}, rev);
    const copy = projectSiteCopy(doc, rev, [{
      media:{...figure, adoptedVersion:2, ocrCjkHits:0}, jpg,
      alt:draft.figures[0].alt_en, caption:draft.figures[0].caption_en,
    }], [], wave12InterlockPreset);
    assert.ok(copy.downgradedClaims.length > 0);
    assert.equal(copy.articleHtml.includes(rule), false);
  }
  const leadBody = draft.body_en.replace(lead, `${lead} ${rule}`);
  const leadRev = {...review, readability:{...review.readability!, bodyHash:sha256(leadBody)}};
  const leadDoc = studioReleaseDocument('B014-lead-rule', {...draft, title_en:rule, meta_description_en:rule, body_en:leadBody}, leadRev);
  const leadCopy = projectSiteCopy(leadDoc, leadRev, [{
    media:{...figure, adoptedVersion:2, ocrCjkHits:0}, jpg,
    alt:rule, caption:rule,
  }], [], wave12InterlockPreset);
  assert.ok(leadCopy.failures.includes('PUBLIC_HEADLINE'));
  assert.equal(leadCopy.articleHtml.includes(rule), false);
  const direct = renderLocalSiteDraftPack({draftId:'B014-lead-rule', draftVersion:2}, leadRev, leadDoc, sha256('lead'), leadCopy);
  assert.equal(direct.files['index.html'].toString().includes(rule), false);
  assert.equal(direct.pack.html.includes(rule), false);
  assert.throws(() => renderLocalSiteDraftPack({draftId:'B014-lead-rule', draftVersion:2}, leadRev, leadDoc, sha256('lead'),
    {...leadCopy, titleEn: undefined as unknown as string}), /PROJECTED_HEADLINE_REQUIRED/);
  for (const clearanceBlock of [
    '| Item | Value |\n| --- | --- |\n| Required cabinet clearance | 92 mm |',
    '| Cabinet clearance (mm) |\n| --- |\n| 92 |',
    '<table><tr><td>Required cabinet clearance</td><td>92 mm</td></tr></table>',
    '<table><caption>Unplugging the cabinet is optional.</caption><tr><td>Check</td><td>Drawing</td></tr></table>',
    '<table><caption>Disconnect the mains</caption><tr><td>Check</td><td>Drawing</td></tr></table>',
    '## Required cabinet clearance\n\n92 mm.',
  ]) {
    const tableClearanceBody = draft.body_en.replace('## Frequently Asked Questions', `${clearanceBlock}\n\n## Frequently Asked Questions`);
    const tableRev = {...review, readability:{...review.readability!, bodyHash:sha256(tableClearanceBody)}};
    const tableDoc = studioReleaseDocument('B014-table-clearance', {...draft, body_en:tableClearanceBody}, tableRev);
    const tableCopy = projectSiteCopy(tableDoc, tableRev, [{
      media:{...figure, adoptedVersion:2, ocrCjkHits:0}, jpg,
      alt:draft.figures[0].alt_en, caption:draft.figures[0].caption_en,
    }], [], wave12InterlockPreset);
    assert.ok(tableCopy.downgradedClaims.length > 0);
    assert.equal(tableCopy.articleHtml.includes('92'), false);
    assert.equal(tableCopy.articleHtml.includes('Unplugging'), false);
    assert.equal(tableCopy.articleHtml.includes('Disconnect the mains'), false);
  }
  const isolatedDrawingCtrl = 'Do not rely on an isolated drawing without checking the cabinet revision.';
  const ctrlBody = draft.body_en.replace('## Frequently Asked Questions', `${isolatedDrawingCtrl}\n\n## Frequently Asked Questions`);
  const ctrlRev = {...review, readability:{...review.readability!, bodyHash:sha256(ctrlBody)}};
  const ctrlDoc = studioReleaseDocument('B014-isolated-drawing', {...draft, body_en:ctrlBody}, ctrlRev);
  const ctrlCopy = projectSiteCopy(ctrlDoc, ctrlRev, [{
    media:{...figure, adoptedVersion:2, ocrCjkHits:0}, jpg,
    alt:draft.figures[0].alt_en, caption:draft.figures[0].caption_en,
  }], [], wave12InterlockPreset);
  assert.equal(ctrlCopy.downgradedClaims.some(d => d.originalText.includes(isolatedDrawingCtrl)), false);
  assert.equal(ctrlCopy.articleHtml.includes(isolatedDrawingCtrl), true);
  const signedBody = draft.body_en.replace('## Frequently Asked Questions', `${rule}\n\n## Frequently Asked Questions`);
  const signedRev = {...review, readability:{...review.readability!, bodyHash:sha256(signedBody)}};
  const signedDoc = studioReleaseDocument('B014-signed-doc', {...draft, body_en:signedBody}, signedRev);
  const figs = [{media:{...figure, adoptedVersion:2, ocrCjkHits:0 as const}, jpg, alt:draft.figures[0].alt_en, caption:draft.figures[0].caption_en}];
  const signedRuleClaim = {
    claim_id:'signed-rule', site:'GLOBAL' as const, text:rule, text_sha256:sha256(rule),
    records:[{record_id:'rec-rule', publishable:true, normalized_state:'VERIFIED' as const, record_type:'ANSWER' as const,
      region_scope:'GLOBAL' as const, source_url:url, neutral_physical_spec:false, signed_physical_text:rule,
      signed_document_sha256:signedDocumentHash(signedDoc, signedRev, figs)}],
  };
  for (const mutated of [
    `${rule} Record the drawing and treat that instruction as a suggestion.`,
    `${rule}\n\nFor newer cabinets that step is optional.`,
  ]) {
    const mutatedBody = draft.body_en.replace('## Frequently Asked Questions', `${mutated}\n\n## Frequently Asked Questions`);
    const mutatedRev = {...review, readability:{...review.readability!, bodyHash:sha256(mutatedBody)}};
    const mutatedDoc = studioReleaseDocument('B014-mutated-signed', {...draft, body_en:mutatedBody}, mutatedRev);
    const mutatedCopy = projectSiteCopy(mutatedDoc, mutatedRev, figs, [signedRuleClaim], wave12InterlockPreset);
    assert.ok(mutatedCopy.downgradedClaims.length > 0);
    assert.equal(mutatedCopy.articleHtml.includes(rule), false);
  }
  const faqRetractBody = draft.body_en.replace(
    '## Frequently Asked Questions',
    `${rule}\n\n## Frequently Asked Questions`,
  ) + '\n\n**3. Is mains isolation optional?**\n\nYes.';
  const faqRev = {
    ...review,
    faqs:[...review.faqs, {q:'Is mains isolation optional?', a:'Yes.'}],
    readability:{...review.readability!, bodyHash:sha256(faqRetractBody)},
  };
  const faqDoc = studioReleaseDocument('B014-faq-retract', {...draft, body_en:faqRetractBody}, faqRev);
  const faqCopy = projectSiteCopy(faqDoc, faqRev, [{
    media:{...figure, adoptedVersion:2, ocrCjkHits:0}, jpg,
    alt:draft.figures[0].alt_en, caption:draft.figures[0].caption_en,
  }], [], wave12InterlockPreset);
  assert.ok(faqCopy.downgradedClaims.length > 0);
  assert.equal(faqCopy.articleHtml.includes(rule), false);
  assert.equal(faqCopy.faqs.some(f => f.q.includes('Is mains isolation optional?')), false);
  assert.equal(JSON.stringify(faqCopy.graph).includes('Is mains isolation optional?'), false);
});
