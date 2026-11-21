import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { tag } from './setup.ts';
import { closeDb, sql } from '@aihot/backend/db';
import { audit } from '@aihot/backend/audit';
import { questionSchema } from '@aihot/backend/admin/studio-questions';
import { piiCode } from '@aihot/backend/studio/studio-demand-csv';
import { createSignalRecommendationCard, getSeoGeoCommandBoard, promoteSearchSignalToQuestion, seedChipshowSeoGeoBaseline } from '@aihot/backend/studio/studio-seo-geo';

after(closeDb);
const actor = 'test:seo-geo:'+tag();

test('empty board, opt-in baseline, repeat import and concurrent question/card actions use the planning tables', async () => {
  const empty = await getSeoGeoCommandBoard();
  assert.equal(empty.gscPanel.latestPeriod,null);
  assert.equal(empty.semrushPanel.latestPeriod,null);
  assert.equal(empty.recommendations.adoptionRate,null);
  assert.equal(empty.connectors.filter(c => c.state === 'pending_auth').length,3);
  assert.equal(empty.receiptLedger.allStudio.status,'none');
  try {
    const counts = await seedChipshowSeoGeoBaseline(actor);
    assert.deepEqual(counts,{inquiry:6,gsc:6,semrush:8,questions:6,recommendations:2,reused:0});
    await sql`UPDATE settings SET value='11' WHERE key='studio.recommendations.weekly_limit' AND updated_by=${actor}`;
    assert.deepEqual(await seedChipshowSeoGeoBaseline(actor),{inquiry:0,gsc:0,semrush:0,questions:0,recommendations:0,reused:28});
    const board = await getSeoGeoCommandBoard();
    assert.equal(board.demand.recordCount,6);
    assert.equal(board.demand.roleCount,4);
    assert.deepEqual([board.questions.activeQuestions,board.questions.boundExistingUrlCount,board.questions.geoGapCount],[6,3,3]);
    assert.deepEqual([board.recommendations.weeklyLimit,board.recommendations.lookbackDays,board.recommendations.pendingCount,board.recommendations.updateOpportunityCount],[11,30,2,1]);
    assert.equal(board.gscPanel.strikingDistanceCount,6);
    assert.ok(board.gscPanel.lowCtrHighImpressionCount >= 1);
    assert.equal(board.gscPanel.rows[0].ctr,12/1400);
    assert.equal(board.gscPanel.totalRows,6);
    assert.equal(board.semrushPanel.totalRows,8);
    assert.ok(board.gscPanel.rows.every(r => !('volume' in r)) && board.semrushPanel.rows.every(r => !('impressions' in r)));
    assert.equal(board.gscPanel.batches[0].kind,'gsc');
    assert.equal(board.semrushPanel.batches[0].kind,'semrush');
    assert.ok(board.semrushPanel.lanes.every(l => l.totalQuestionCount && l.competitorGapCount));
    const inquiries = await sql`SELECT record FROM studio_demand_signals`;
    const questions = await sql`SELECT document FROM studio_questions WHERE created_by=${actor}`;
    const cards = await sql`SELECT document FROM studio_recommendations WHERE updated_by=${actor}`;
    for (const {record} of inquiries) for (const value of Object.values(record)) assert.equal(piiCode(String(value)), null);
    for (const {document} of questions) assert.ok(questionSchema.safeParse(document).success);
    for (const {document} of cards) assert.ok(document.needs_material);
    for (const row of [...inquiries,...questions,...cards,...board.gscPanel.rows,...board.semrushPanel.rows]) {
      const text = JSON.stringify(row);
      assert.match(text,/\[基线样本 2026-10\/11\]/);
      assert.doesNotMatch(text,/unishine|hemao|禾茂|@/i);
    }
    const signal = board.gscPanel.rows.find(r => !r.matchedQuestionId)!;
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
    assert.deepEqual(logs.map(r => r.action),['studio.seo_geo.seed_baseline','studio.seo_geo.seed_baseline','studio.seo_geo.promote_signal','studio.seo_geo.create_card']);
    await sql`UPDATE studio_recommendations SET status='adopted', completed=true WHERE id=${newCards[0].recommendation_id}`;
    await sql`UPDATE studio_recommendations SET status='rejected' WHERE document->>'action'='new_tutorial' AND updated_by=${actor}`;
    await sql`INSERT INTO studio_recommendations(id,input_key,status,document,updated_by)
      VALUES(${'manual-'+actor},${'manual-'+actor},'adopted','{"trigger":"M","action":"update_page"}',${actor})`;
    await sql`UPDATE studio_search_signals SET record=jsonb_set(record,'{period}','"2025-01"')
      WHERE batch_id=${board.gscPanel.batches[0].id} AND id<>${signal.id}`;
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
  const rows: [string, string|null, string|null, 'actual'|'estimated'|null][] = [
    ['studio_generate','studio-task:'+linked,'0.100000','actual'],['studio_prepare','studio-task:'+zero,'0.200000','estimated'],
    ['studio_prepare','studio-fragment:'+blocked+':1','0.010000',null],['studio_plan','studio-pitch:missing:1',null,null],
    ['studio_generate',null,'0.000001','actual'],['story_digest',null,'0.240001','actual'],
    ['story_digest',null,'0.420002','actual'],['story_digest',null,null,'actual'],['story_digest',null,null,'actual'],
  ];
  try {
    await sql`INSERT INTO sources(id,name,kind,enabled) VALUES(${id},'Test publication','external',false)`;
    await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at) VALUES(${id},${id},${id},'https://example.org/source','LED control',now(),now())`;
    await sql`INSERT INTO studio_tasks(id,request,state,created_by) VALUES
      (${linked},'{}','received',${actor}),(${zero},'{}','waiting',${actor}),(${blocked},'{}','blocked',${actor})`;
    const doc = {title_en:'Cabinet guide',title_zh:'箱体指南',body_en:'Inspect the cabinet under load.',keyword_hypothesis:'cabinet',
      meta_description_en:'Check cabinet installation conditions.',source:{url:'https://example.org/source',published_at:null},evidence:[]};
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
    assert.equal(allStudio.attemptCount,5);
    assert.equal(allStudio.status,'unverified');
    assert.equal(draftLinkedStudio.byCurrency.USD.total,'0.100000');
    assert.equal(orphanStudio.byCategory.zero_draft_task.byCurrency.USD.estimated,'0.200000');
    assert.equal(orphanStudio.byCategory.blocked_task.byCurrency.USD.unspecified,'0.010000');
    assert.equal(orphanStudio.byCategory.unlinked_pitch.unverifiedAttempts,1);
    assert.equal(orphanStudio.byCategory.unlinked_other.byCurrency.USD.actual,'0.000001');
    assert.equal(nonStudioPipeline.byPurpose.story_digest.attemptCount,4);
    assert.equal(nonStudioPipeline.byPurpose.story_digest.unverifiedAttempts,2);
    assert.equal(nonStudioPipeline.byPurpose.story_digest.byCurrency.USD.total,'0.660003');
  } finally {
    await sql`DELETE FROM receipts WHERE starts_with(logical_key,${id+'-'})`;
    await sql`DELETE FROM studio_drafts WHERE id=${id}`;
    await sql`DELETE FROM studio_tasks WHERE created_by=${actor}`;
    await sql`DELETE FROM articles WHERE id=${id}`;
    await sql`DELETE FROM sources WHERE id=${id}`;
    await sql`DELETE FROM audit_log WHERE actor=${actor}`;
  }
});
