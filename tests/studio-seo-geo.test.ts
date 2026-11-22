import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { tag } from './setup.ts';
import { CHIPSHOW_DEFAULT_GEO_PERSONAS } from '@aihot/contracts/studio-seo-geo';
import { recordStudioPersonaPreflight, saveStudioGeoPersonas } from '@aihot/backend/studio/studio-seo-geo';
import { closeDb, sql } from '@aihot/backend/db';
import { audit } from '@aihot/backend/audit';
import { questionSchema } from '@aihot/backend/admin/studio-questions';
import { piiCode } from '@aihot/backend/studio/studio-demand-csv';
import { importSearchSignals } from '@aihot/backend/admin/studio-search-signals';
import { createSignalRecommendationCard, getSeoGeoCommandBoard, promoteSearchSignalToQuestion, seedChipshowSeoGeoBaseline, withdrawChipshowSeoGeoBaseline } from '@aihot/backend/studio/studio-seo-geo';

after(closeDb);
const actor = 'test:seo-geo:'+tag();

test('persona configuration persists, audits and resets within the board snapshot', async () => {
  const defaults = [...CHIPSHOW_DEFAULT_GEO_PERSONAS], initial = await getSeoGeoCommandBoard();
  assert.deepEqual(initial.geoPersonas, defaults);
  assert.equal(initial.geoPersonasCustomized,false);
  try {
    await sql`INSERT INTO settings(key,value,updated_by) VALUES('studio.geo_personas','[]',${actor})`;
    assert.deepEqual(await getSeoGeoCommandBoard(),initial);
    const personas = defaults.map((p,i) => i === 0 ? {...p,nameZh:'区域安装商'} : p);
    assert.deepEqual(await saveStudioGeoPersonas({personas},actor), {personas,customized:true});
    const board = await getSeoGeoCommandBoard();
    assert.deepEqual(board.geoPersonas, personas);
    assert.equal(board.geoPersonasCustomized,true);
    for (const nameZh of ['me@example.org','https://example.org','+1 415 555 0123','Unishine','Hemao','AIHOT','禾茂']) {
      await assert.rejects(saveStudioGeoPersonas({personas:[{...personas[0], nameZh}]},actor),{statusCode:400});
    }
    await assert.rejects(saveStudioGeoPersonas({personas:[defaults[0],defaults[0]]},actor),{statusCode:400});
    assert.deepEqual((await sql`SELECT value FROM settings WHERE key='studio.geo_personas'`)[0].value,personas);
    assert.deepEqual(await saveStudioGeoPersonas({reset:true},actor),{personas:defaults,customized:false});
    assert.deepEqual(await getSeoGeoCommandBoard(),initial);
    assert.deepEqual((await sql`SELECT action FROM audit_log WHERE actor=${actor} ORDER BY id`).map(r=>r.action),
      ['studio.seo_geo.save_personas','studio.seo_geo.reset_personas']);
  } finally {
    await sql`DELETE FROM settings WHERE key='studio.geo_personas'`;
    await sql`DELETE FROM audit_log WHERE actor=${actor}`;
  }
});

const gscCsv = 'query,page,impressions,clicks,position,period\n'
  + 'service clearance,https://www.chipshow.com/service/,1400,12,4.2,2026-10\n'
  + 'cabinet installation,https://www.chipshow.com/install/,650,9,11.6,2025-01';

test('the empty-database rehearsal preserves the documented snapshot and withdraws atomically', async () => {
  const empty = await getSeoGeoCommandBoard();
  assert.equal(empty.baselineSeedPresent,false);
  assert.equal(empty.gscPanel.latestPeriod,null);
  assert.equal(empty.semrushPanel.latestPeriod,null);
  assert.equal(empty.recommendations.adoptionRate,null);
  assert.equal(empty.connectors.filter(c => c.state === 'pending_auth').length,1);
  assert.equal(empty.receiptLedger.allStudio.status,'none');
  const env = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    await assert.rejects(seedChipshowSeoGeoBaseline(actor),{statusCode:409,message:'生产环境禁止载入空库演练样本。'});
  } finally {
    if (env === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = env;
  }
  const expected = {inquiry:6,gsc:0,semrush:6,questions:6,recommendations:2,reused:0};
  try {
    assert.deepEqual(await seedChipshowSeoGeoBaseline(actor),expected);
    await assert.rejects(seedChipshowSeoGeoBaseline(actor),{statusCode:409});
    const board = await getSeoGeoCommandBoard();
    assert.equal(board.baselineSeedPresent,true);
    assert.equal(board.demand.recordCount,6);
    assert.equal(board.demand.roleCount,4);
    assert.deepEqual([board.questions.activeQuestions,board.questions.boundExistingUrlCount,board.questions.geoGapCount],[6,3,3]);
    assert.deepEqual([board.recommendations.weeklyLimit,board.recommendations.lookbackDays,board.recommendations.pendingCount,board.recommendations.updateOpportunityCount],[8,30,2,1]);
    assert.deepEqual(board.gscPanel,empty.gscPanel);
    assert.equal(board.semrushPanel.totalRows,6);
    assert.equal(board.semrushPanel.batches.length,1);
    assert.equal(board.semrushPanel.latestPeriod,'2026-10-17 US [Semrush 调研快照 2026-10-17]');
    assert.ok(board.semrushPanel.lanes.every(l => l.totalQuestionCount > 0));
    assert.deepEqual(Object.fromEntries(board.semrushPanel.rows.map(r => {
      assert.equal(r.period,board.semrushPanel.latestPeriod);
      assert.equal(r.page,(r.ownership === 'own' ? 'https://www.chipshow.com/' : 'https://example.org/') + r.query.replaceAll(' ','-') + '/');
      return [r.query,[r.position,r.volume,r.ownership,r.lane,r.competitorGap]];
    })),{
      'digital billboard annual operating costs breakdown':[31,720,'own','blue_ocean',true],
      'led billboard cost':[5,null,'own','defend_lead',false],
      'variable message sign':[4,320,'own','defend_lead',false],
      'novastar vx1000 manual':[1,null,'competitor','direct_tutorial',true],
      'led screen water damage':[9,880,'competitor','blue_ocean',true],
      'cob led display':[17,260,'competitor','component_selection',false],
    });
    const inquiries = await sql`SELECT record FROM studio_demand_signals`;
    const costRow = board.semrushPanel.rows.find(r => r.query === 'digital billboard annual operating costs breakdown')!;
    assert.deepEqual(await createSignalRecommendationCard({signal_id:costRow.id},actor),{
      recommendation_id:costRow.matchedRecommendationId,question_id:costRow.matchedQuestionId,action:'update_page',created:false,
    });
    const questions = await sql`SELECT document FROM studio_questions WHERE created_by=${actor}`;
    const cards = await sql`SELECT id,document FROM studio_recommendations WHERE updated_by=${actor}`;
    assert.deepEqual(new Set(inquiries.map(r => r.record.region)),new Set(['中非拉美','欧洲','亚太','北美']));
    for (const {record} of inquiries) for (const value of Object.values(record)) assert.equal(piiCode(String(value)), null);
    for (const {document} of questions) assert.ok(questionSchema.safeParse(document).success);
    for (const {document} of cards) assert.ok(document.needs_material);
    for (const row of [...inquiries,...questions,...cards,...board.semrushPanel.rows]) {
      const text = JSON.stringify(row);
      assert.match(text,/\[(Semrush 调研快照 2026-10-17|基线样本 2026-10\/11)\]/);
      assert.doesNotMatch(text,/unishine|hemao|禾茂|@/i);
    }
    await sql`UPDATE studio_recommendations SET status='adopted' WHERE id=${cards[0].id}`;
    await assert.rejects(withdrawChipshowSeoGeoBaseline(actor),{statusCode:409});
    await sql`UPDATE studio_recommendations SET status='later' WHERE id=${cards[0].id}`;
    assert.deepEqual(await getSeoGeoCommandBoard(), board);
    const withdrawn = {batches:2,questions:6,recommendations:2,settings:2};
    assert.deepEqual(await withdrawChipshowSeoGeoBaseline(actor),withdrawn);
    assert.deepEqual(await getSeoGeoCommandBoard(),empty);
    const [log] = await sql`SELECT after FROM audit_log WHERE actor=${actor} AND action='studio.seo_geo.withdraw_baseline'`;
    assert.deepEqual(log.after,withdrawn);

    await sql`INSERT INTO settings(key,value,updated_by) VALUES('studio.recommendations.weekly_limit','12',${actor})`;
    assert.deepEqual(await seedChipshowSeoGeoBaseline(actor),expected);
    await sql`UPDATE settings SET value='14',updated_by=${actor} WHERE key='studio.recommendations.lookback_days'`;
    await importSearchSignals({kind:'gsc',csv:gscCsv},actor);
    assert.deepEqual(await withdrawChipshowSeoGeoBaseline(actor),{...withdrawn,settings:0});
    const retained = await getSeoGeoCommandBoard();
    assert.equal(retained.baselineSeedPresent,false);
    assert.equal(retained.gscPanel.totalRows,2);
    assert.deepEqual([retained.recommendations.weeklyLimit,retained.recommendations.lookbackDays],[12,14]);
    await assert.rejects(seedChipshowSeoGeoBaseline(actor),{statusCode:409});
  } finally {
    await sql`DELETE FROM studio_recommendations WHERE updated_by=${actor}`;
    await sql`DELETE FROM studio_questions WHERE created_by=${actor}`;
    await sql`DELETE FROM studio_import_batches WHERE created_by=${actor}`;
    await sql`DELETE FROM settings WHERE updated_by IN (${actor},'seo-geo-baseline')`;
    await sql`DELETE FROM audit_log WHERE actor=${actor}`;
  }
});

test('imported GSC queries support concurrent question and card actions', async () => {
  try {
    await importSearchSignals({kind:'gsc',csv:gscCsv},actor);
    const board = await getSeoGeoCommandBoard();
    assert.equal(board.gscPanel.strikingDistanceCount,2);
    assert.equal(board.gscPanel.lowCtrHighImpressionCount,2);
    const signal = board.gscPanel.rows[0];
    assert.equal(signal.ctr,12/1400);
    const input = {signal_id:signal.id};
    const promoted = await Promise.all([promoteSearchSignalToQuestion(input,actor),promoteSearchSignalToQuestion(input,actor)]);
    assert.equal(promoted.filter(p => p.created).length,1);
    assert.equal(promoted[0].question_id,promoted[1].question_id);
    const newCards = await Promise.all([createSignalRecommendationCard(input,actor),createSignalRecommendationCard(input,actor)]);
    assert.equal(newCards.filter(c => c.created).length,1);
    assert.equal(newCards[0].recommendation_id,newCards[1].recommendation_id);
    assert.equal(newCards[0].action,'update_page');
    const [q] = await sql`SELECT document FROM studio_questions WHERE id=${promoted[0].question_id}`;
    assert.equal(questionSchema.parse(q.document).existing_url,signal.page);
    const refreshed = (await getSeoGeoCommandBoard()).gscPanel.rows.find(r => r.id === signal.id)!;
    assert.equal(refreshed.matchedRecommendationId,newCards[0].recommendation_id);
    assert.equal(refreshed.matchedQuestionId,promoted[0].question_id);
    await assert.rejects(createSignalRecommendationCard({signal_id:'withdrawn'},actor),/批次已撤回/);
    await assert.rejects(promoteSearchSignalToQuestion({...input,other:true},actor),/other/);
    const logs = await sql`SELECT action FROM audit_log WHERE actor=${actor} ORDER BY id`;
    assert.deepEqual(logs.map(r => r.action),['studio.search.import','studio.seo_geo.promote_signal','studio.seo_geo.create_card']);
    await sql`UPDATE studio_recommendations SET status='adopted', completed=true WHERE id=${newCards[0].recommendation_id}`;
    await sql`INSERT INTO studio_recommendations(id,input_key,status,document,updated_by)
      VALUES(${'manual-'+actor},${'manual-'+actor},'adopted','{"trigger":"M","action":"update_page"}',${actor}),
        (${'rejected-'+actor},${'rejected-'+actor},'rejected','{"trigger":"C","action":"new_tutorial"}',${actor})`;
    const decided = await getSeoGeoCommandBoard();
    assert.equal(decided.recommendations.adoptionRate,0.5);
    assert.equal(decided.recommendations.manualTotalCount,1);
    assert.equal(decided.recommendations.updatesCompletedCount,1);
    assert.equal(decided.gscPanel.latestPeriod,signal.period);
  } finally {
    await sql`DELETE FROM studio_recommendations WHERE updated_by=${actor}`;
    await sql`DELETE FROM studio_questions WHERE created_by=${actor}`;
    await sql`DELETE FROM studio_import_batches WHERE created_by=${actor}`;
    await sql`DELETE FROM settings WHERE updated_by=${actor}`;
    await sql`DELETE FROM audit_log WHERE actor=${actor}`;
  }
});

test('read-only board reconciles real attempts, drafts, WordPress push receipts and social derivatives', async () => {
  const id = 'seo-'+tag(), linked = id+'-linked', zero = id+'-zero', blocked = id+'-blocked';
  const cardId = id+'-card';
  const rows: [string, string|null, string|null, 'actual'|'estimated'|null][] = [
    ['studio_generate','studio-task:'+linked,'0.100000','actual'],['studio_prepare','studio-task:'+zero,'0.200000','estimated'],
    ['studio_prepare','studio-fragment:'+blocked+':1','0.010000',null],['studio_plan','studio-pitch:missing:1',null,null],
    ['studio_plan','studio-pitch:'+cardId+':1','0.030000','actual'],
    ['studio_generate',null,'0.000001','actual'],['story_digest',null,'0.240001','actual'],
    ['story_digest',null,'0.420002','actual'],['story_digest',null,null,'actual'],['story_digest',null,null,'actual'],
  ];
  try {
    await sql`INSERT INTO sources(id,name,kind,enabled) VALUES(${id},'Test publication','external',false)`;
    await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at) VALUES(${id},${id},${id},'https://example.org/source','LED control',now(),now())`;
    await sql`INSERT INTO studio_tasks(id,request,state,created_by) VALUES
      (${linked},${sql.json({editorial_plan:{card_id:cardId}})},'received',${actor}),(${zero},'{}','waiting',${actor}),(${blocked},'{}','blocked',${actor})`;
    await sql`INSERT INTO studio_recommendations(id,input_key,task_id,document,updated_by)
      VALUES(${cardId},${cardId},${zero},'{"trigger":"C"}',${actor})`;
    const doc = {title_en:'Cabinet guide',title_zh:'箱体指南',body_en:'Inspect the cabinet under load.',keyword_hypothesis:'cabinet',
      meta_description_en:'Check cabinet installation conditions.',source:{url:'https://example.org/source',published_at:null},evidence:[],figures:null};
    await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,status,updated_by) VALUES(${id},${linked},${id},${sql.json(doc)},'approved',${actor})`;
    for (let i=0; i<2; i++) await audit(actor,'studio.draft.wordpress','studio-draft:'+id,null,null,{state:'pushed'});
    await sql`INSERT INTO studio_social_drafts(id,draft_id,parent_version,document,status,created_by,updated_by)
      VALUES(${id},${id},1,'{"platform":"linkedin","language":"en"}','approved',${actor},${actor})`;
    for (const [i,[purpose,subject,cost,basis]] of rows.entries()) {
      const [receipt] = await sql`INSERT INTO receipts(logical_key,service,purpose,subject,status)
        VALUES(${id+'-'+i},'fixture',${purpose},${subject},'received') RETURNING id`;
      await sql`INSERT INTO receipt_attempts(receipt_id,attempt,service,status,cost,currency,cost_basis)
        VALUES(${receipt.id},1,'fixture','received',${cost},'USD',${basis})`;
    }
    const board = await getSeoGeoCommandBoard(), {allStudio,draftLinkedStudio,orphanStudio,nonStudioPipeline} = board.receiptLedger;
    assert.deepEqual(board.drafts,{totalCount:1,draftCount:0,inReviewCount:0,approvedCount:1,wordpressShadowDeliveredCount:1});
    assert.deepEqual(board.social,{totalCount:1,linkedinCount:1,facebookCount:0,approvedCount:1,enCount:1,zhCount:0});
    assert.equal(board.draftAudits[0].jsonLd['@type'],'TechArticle');
    assert.equal(board.draftAudits[0].draftId,id);
    const option = {draftId:id,version:1,status:'approved',titleEn:doc.title_en,titleZh:doc.title_zh};
    assert.deepEqual([...board.draftOptions],[option]);
    assert.deepEqual(board.selectedDraftPersonaInput,{...option,bodyEn:doc.body_en});
    const verdict = {draftId:id, personaId:'us-sign-integrator', rating:2, rationale:'Missing evidence.', buyerReactionText:'We need supporting drawings.'};
    await assert.rejects(recordStudioPersonaPreflight({...verdict, draftId:'missing'}, actor), {statusCode:400});
    for (const term of ['me@example.org','UnishineLED','Hemao','AIHOT','禾茂'])
      await assert.rejects(recordStudioPersonaPreflight({...verdict, buyerReactionText:'Please contact '+term}, actor), {statusCode:400});
    await recordStudioPersonaPreflight(verdict, actor);
    await recordStudioPersonaPreflight({...verdict, rating:3}, actor);
    const preflight = await getSeoGeoCommandBoard({view:'preflight', draftId:id});
    assert.ok('personaJudgments' in preflight);
    assert.equal(preflight.personaJudgments.length, 1);
    const {recordedAt, ...judgment} = preflight.personaJudgments[0];
    assert.ok(Date.parse(recordedAt));
    assert.deepEqual(judgment, {draftId:id, personaId:verdict.personaId, rating:3, rationale:verdict.rationale, buyerReactionPreview:verdict.buyerReactionText});
    assert.ok(!('receiptLedger' in preflight) && !('gscPanel' in preflight));
    const discover = await getSeoGeoCommandBoard({view:'discover'});
    assert.ok(!('draftAudits' in discover) && !('selectedDraftPersonaInput' in discover) && !('receiptLedger' in discover));
    await sql`UPDATE receipt_attempts SET started_at=now()-interval '15 days'
      WHERE receipt_id IN (SELECT id FROM receipts WHERE logical_key IN (${id+'-0'},${id+'-6'}))`;
    await sql`UPDATE receipt_attempts SET started_at=now()-interval '45 days'
      WHERE receipt_id IN (SELECT id FROM receipts WHERE logical_key IN (${id+'-1'},${id+'-7'}))`;
    for (const [window, studio, pipeline] of [['7d',4,2],['30d',5,3],['all',6,4]] as const) {
      const ops = await getSeoGeoCommandBoard({view:'ops', window});
      assert.ok('receiptLedger' in ops && !('draftAudits' in ops));
      assert.deepEqual([ops.receiptLedger.allStudio.attemptCount, ops.receiptLedger.nonStudioPipeline.attemptCount], [studio,pipeline]);
    }
    assert.equal(allStudio.attemptCount,6);
    assert.equal(allStudio.status,'unverified');
    assert.equal(draftLinkedStudio.attemptCount,2);
    assert.equal(draftLinkedStudio.byCurrency.USD.total,'0.130000');
    assert.equal(orphanStudio.byCategory.zero_draft_task.byCurrency.USD.estimated,'0.200000');
    assert.equal(orphanStudio.byCategory.blocked_task.byCurrency.USD.unspecified,'0.010000');
    assert.equal(orphanStudio.byCategory.unlinked_pitch.unverifiedAttempts,1);
    assert.equal(orphanStudio.byCategory.unlinked_pitch.attemptCount,1);
    assert.equal(orphanStudio.byCategory.unlinked_other.byCurrency.USD.actual,'0.000001');
    assert.equal(nonStudioPipeline.byPurpose.story_digest.attemptCount,4);
    assert.equal(nonStudioPipeline.byPurpose.story_digest.unverifiedAttempts,2);
    assert.equal(nonStudioPipeline.byPurpose.story_digest.byCurrency.USD.total,'0.660003');
  } finally {
    await sql`DELETE FROM receipts WHERE starts_with(logical_key,${id+'-'})`;
    await sql`DELETE FROM studio_drafts WHERE id=${id}`;
    await sql`DELETE FROM studio_recommendations WHERE id=${cardId}`;
    await sql`DELETE FROM studio_tasks WHERE created_by=${actor}`;
    await sql`DELETE FROM articles WHERE id=${id}`;
    await sql`DELETE FROM sources WHERE id=${id}`;
    await sql`DELETE FROM audit_log WHERE actor=${actor}`;
  }
});
