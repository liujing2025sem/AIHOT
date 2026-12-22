import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { tag } from './setup.ts';
import { CHIPSHOW_DEFAULT_GEO_PERSONAS } from '@aihot/contracts/studio-seo-geo';
import { recordStudioPersonaPreflight, saveStudioGeoPersonas } from '@aihot/backend/studio/studio-seo-geo';
import { bindStudioTaskMaterials, changeProjectCard, createStudioTask } from '@aihot/backend/studio/studio';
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
    await sql`UPDATE studio_tasks SET request=request||'{"writing":{"site":"unishineled.com"}}'::jsonb WHERE id=${linked}`;
    const outside = await getSeoGeoCommandBoard({view:'preflight',draftId:id});
    assert.ok('draftAudits' in outside);
    assert.deepEqual([...outside.draftAudits], []);
    assert.deepEqual([...outside.draftOptions], []);
    assert.equal(outside.selectedDraftPersonaInput, null);
    await assert.rejects(recordStudioPersonaPreflight({draftId:id, personaId:'us-sign-integrator', rating:2,
      rationale:'Independent site', buyerReactionText:'Check details.'},actor), {statusCode:400});
    await sql`UPDATE studio_tasks SET request=request-'writing' WHERE id=${linked}`;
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

test('preflight board blocks negated false-positives and wires server-evaluated project material check & pure-English bid kit', async () => {
  const base = 'bid-pf-' + tag();
  const negId = base + '-neg';
  const bidId = base + '-bid';
  const cardId = base + '-card';
  try {
    await sql`INSERT INTO sources(id,name,kind,enabled) VALUES(${base},'Preflight Test Source','external',false)`;
    await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at)
      VALUES(${base},${base},${base},'https://www.chipshow.com/guides/test','Test source',now(),now())`;

    // Case 1: Exact negated draft with ftp:// URL and empty evidence MUST score 0/4 on server preflight
    await sql`INSERT INTO studio_tasks(id,request,state,created_by) VALUES(${negId},'{}','received',${actor})`;
    const negDoc = {
      title_en: 'Procurement exclusion note',
      title_zh: '否定测试稿',
      body_en: 'We cannot supply any 6 m x 3 m display. Do not request CAD layout. C-Slim is not in local stock. No EN 12966 compliance has been assessed.',
      meta_description_en: 'Exclusion notice.',
      keyword_hypothesis: 'exclusion',
      source: { url: 'ftp://example.org/random', published_at: null },
      evidence: [],
      figures: [],
    };
    await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,status,updated_by)
      VALUES(${negId},${negId},${base},${sql.json(negDoc)},'draft',${actor})`;

    const negBoard = await getSeoGeoCommandBoard({ view: 'preflight', draftId: negId });
    assert.ok('conversionReadiness' in negBoard && negBoard.conversionReadiness);
    assert.equal(negBoard.conversionReadiness.evaluatedByServer, true);
    assert.equal(negBoard.conversionReadiness.passedCount, 0);
    assert.equal(negBoard.conversionReadiness.scorePct, 0);
    assert.equal(negBoard.d6ComplianceSummary?.valid5Tier, false);
    assert.equal(negBoard.d6ComplianceSummary?.evidenceStatus, 'unassessed');
    assert.equal(negBoard.d6ComplianceSummary?.validHttpSourceUrl, false);
    assert.equal(negBoard.projectMaterialCheck?.tier, 'no_project_context');
    assert.ok(negBoard.preBidChecklistEn && negBoard.rfiClarificationBlockEn);
    assert.doesNotMatch(negBoard.preBidChecklistEn + '\n' + negBoard.rfiClarificationBlockEn, /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]|\b(?:aihot|unishine|hemao)\b/i);

    // Case 2: Task + recommendation carrying catalog_refs (including BENCHMARK_ONLY + OAAA) & project_context/project_materials
    const recDoc = {
      trigger: 'M',
      catalog_refs: [
        {
          source_key: 'oaaa-lum',
          evidence_identity: 'EXTERNAL_AUTHORITY_REF',
          publisher: 'OAAA',
          source_url: 'https://oaaa.org/digital-brightness',
          attribution_required: true,
          attribution_note: 'OAAA outdoor digital luminance scope reference only.',
        },
        {
          source_key: 'rival-bench',
          evidence_identity: 'BENCHMARK_ONLY',
          publisher: 'HiddenCompetitorBrand',
          source_url: 'https://hidden-competitor.example.org/spec',
          reuse_mode: 'benchmark_internal_only',
          attribution_note: 'HiddenCompetitorBrand internal benchmark.',
        },
      ],
    };
    await sql`INSERT INTO studio_recommendations(id,input_key,document,updated_by)
      VALUES(${cardId},${cardId},${sql.json(recDoc)},${actor})`;

    const bidRequest = {
      editorial_plan: {
        card_id: cardId,
        existing_url: 'https://www.chipshow.com/guides/us-billboard/',
      },
      project_context: {
        projectRef: 'US-METRO-DOOH-2026 标段 AIHOT',
        jurisdiction: 'US_CA',
        scenario: 'outdoor_dooh',
        mountingType: 'fixed_installation',
        proposedSeries: ['C-Slim'],
        proposedModel: 'C-Slim-P6',
        requestedStandards: ['UL 48', 'FCC Part 15', 'EN 12966'],
        supplyVoltageSpec: '120/208V 60Hz',
        serviceAccessSide: 'front',
        addendumUpdatedAt: '2026-11-22T12:00:00Z',
        addendumAffectedCategories: ['power_structural_interface'],
        submissionDeadline: '2026-12-18 16:00 PST',
      },
      project_materials: [
        {
          id: 'mat-ul-ru',
          category: 'ul_safety_certification',
          title: 'PSU UL RU Component E999999',
          evidenceIdentity: 'UPSTREAM_SUPPLIER_REF',
          coveredModels: ['C-Slim-P6'],
          standardCode: 'UL 62368-1',
          ulListingKind: 'component_recognition_ru',
          ulJurisdictionScope: 'US_CA',
          verifiedAt: '2026-11-23T08:00:00Z',
        },
        {
          id: 'mat-pwr-stale',
          category: 'power_structural_interface',
          title: 'C-Slim-P6 US 120/208V 60Hz Power & Load Separation',
          evidenceIdentity: 'SPEC_CATALOG_BOUND',
          verificationStatus: 'verified_primary',
          coveredModels: ['C-Slim-P6'],
          includesPeakAndTypicalPower: true,
          voltageGridScope: 'US_60HZ',
          separatesCabinetWeightFromPeStamp: true,
          verifiedAt: '2026-11-15T08:00:00Z',
        },
      ],
    };
    await sql`INSERT INTO studio_tasks(id,request,state,created_by) VALUES(${bidId},${sql.json(bidRequest)},'received',${actor})`;
    const bidDoc = {
      title_en: 'US Commercial Outdoor LED Sizing Guide (6x3m C-Slim)',
      title_zh: '北美商用户外 LED 选型指南',
      body_en: 'Plan a 6 m x 3 m (18 sqm) C-Slim display. Request a CAD layout drawing with cabinet net weight separated from steel load. US warehouse local stock check is available for C-Slim.',
      meta_description_en: '6 m x 3 m C-Slim outdoor LED display sizing, CAD layout, and US warehouse stock checklist.',
      keyword_hypothesis: '6x3m outdoor led sizing',
      source: { url: 'https://www.chipshow.com/guides/us-billboard/', published_at: '2026-11-20' },
      evidence: [{ claim: 'SMB billboard sizing', quote: '6 m x 3 m (18 sqm) C-Slim display' }],
      figures: [],
    };
    await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,status,updated_by)
      VALUES(${bidId},${bidId},${base},${sql.json(bidDoc)},'approved',${actor})`;

    const bidBoard = await getSeoGeoCommandBoard({ view: 'preflight', draftId: bidId });
    assert.ok('conversionReadiness' in bidBoard && bidBoard.conversionReadiness);
    assert.equal(bidBoard.conversionReadiness.passedCount, 4);
    assert.equal(bidBoard.d6ComplianceSummary?.valid5Tier, true);
    assert.equal(bidBoard.d6ComplianceSummary?.benchmarkOnlyRefCount, 1);

    const check = bidBoard.projectMaterialCheck!;
    assert.equal(check.tier, 'requirements_with_materials');
    assert.deepEqual(bidBoard.conversionReadiness.projectMaterialCheck, check);
    assert.equal(check.items.find(i => i.id === 'en_12966_roadway_vms')?.applicability, 'not_applicable');
    assert.equal(check.items.find(i => i.id === 'en_12966_roadway_vms')?.evidence, null);
    assert.equal(check.items.find(i => i.id === 'ul_safety_certification')?.evidence, 'conflicting');
    assert.equal(check.items.find(i => i.id === 'power_structural_interface')?.evidence, 'needs_review');
    assert.equal(check.items.find(i => i.id === 'power_structural_interface')?.addendumFlagged, true);
    assert.ok(check.addendumAlertZh);
    assert.equal(check.topGaps.length, 3);

    const combinedEn = `${bidBoard.preBidChecklistEn}\n${bidBoard.rfiClarificationBlockEn}`;
    assert.doesNotMatch(combinedEn, /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]|\b(?:aihot|unishine|hemao)\b/i);
    assert.doesNotMatch(combinedEn, /HiddenCompetitorBrand|hidden-competitor\.example\.org/);
    assert.match(combinedEn, /OAAA/);
    assert.match(bidBoard.preBidChecklistEn!, /Branch Power & Voltage/);
    assert.match(bidBoard.rfiClarificationBlockEn!, /EN 12966 Scope Clarification/);

    // Case 3: T3 camelCase CatalogRef hydration (procurement_example -> requirements_without_materials + attribution)
    const t3Id = base + '-t3';
    const t3CardId = base + '-t3-card';
    await sql`INSERT INTO studio_recommendations(id,input_key,document,updated_by)
      VALUES(${t3CardId},${t3CardId},${sql.json({
        trigger: 'M',
        catalog_refs: [{
          kind: 'procurement_example',
          key: 'oregon-metro-occ-led',
          title: 'Oregon Convention Center Outdoor Digital Signage RFP',
          sourceUrl: 'https://www.oregonmetro.gov/procurement/occ-signage',
          evidenceIdentity: 'EXTERNAL_AUTHORITY_REF',
          region: 'NA',
          jurisdiction: 'US (Oregon)',
          buyer: 'Oregon Metro',
          procedureOrLot: 'RFP-4402-OCC',
          procurementStage: '竞争采购',
          noticeVersionRelation: '补遗',
          customerColumn: '项目机会',
          deadline: '2026-12-20 14:00',
          timezone: 'America/Los_Angeles',
          lastVerifiedAt: '2026-11-24',
          licenseAttribution: {
            required: true,
            reuseMode: 'public_notice_attribution',
            note: 'Oregon Metro public procurement notice metadata (link and original summary only).',
            sourceUrl: 'https://www.oregonmetro.gov/procurement/occ-signage',
          },
        }],
      })},${actor})`;
    await sql`INSERT INTO studio_tasks(id,request,state,created_by)
      VALUES(${t3Id},${sql.json({ editorial_plan: { card_id: t3CardId, existing_url: '' } })},'received',${actor})`;
    await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,status,updated_by)
      VALUES(${t3Id},${t3Id},${base},${sql.json({
        title_en: 'Oregon Convention Center Outdoor LED Signage Checklist',
        title_zh: '俄勒冈会展中心户外标牌核对',
        body_en: 'Review branch power and UL 48 full-display requirements for outdoor digital signage.',
        meta_description_en: 'Pre-bid site interface checklist for US outdoor LED signage.',
        keyword_hypothesis: 'outdoor led signage checklist',
        source: { url: 'https://www.oregonmetro.gov/procurement/occ-signage', published_at: '2026-11-24' },
        evidence: [{ claim: 'Procurement notice', quote: 'Outdoor Digital Signage RFP' }],
        figures: [],
      })},'draft',${actor})`;

    try {
      const t3Board = await getSeoGeoCommandBoard({ view: 'preflight', draftId: t3Id });
      assert.ok('projectMaterialCheck' in t3Board && t3Board.projectMaterialCheck);
      assert.equal(t3Board.projectMaterialCheck.tier, 'requirements_without_materials');
      assert.equal(t3Board.projectMaterialCheck.jurisdiction, 'US');
      assert.equal(t3Board.projectMaterialCheck.scenario, 'outdoor_dooh');
      assert.equal(t3Board.projectMaterialCheck.items.find(i => i.id === 'en_12966_roadway_vms')?.applicability, 'not_applicable');
      assert.equal(t3Board.projectMaterialCheck.items.find(i => i.id === 'ul_safety_certification')?.applicability, 'applicable');
      assert.match(t3Board.preBidChecklistEn!, /RFP-4402-OCC/);
      assert.match(t3Board.preBidChecklistEn!, /America\/Los_Angeles/);
      assert.match(t3Board.preBidChecklistEn!, /Oregon Metro/);
      assert.doesNotMatch(t3Board.preBidChecklistEn! + '\n' + t3Board.rfiClarificationBlockEn!, /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]|\b(?:aihot|unishine|hemao)\b/i);
    } finally {
      await sql`DELETE FROM studio_drafts WHERE id=${t3Id}`;
      await sql`DELETE FROM studio_tasks WHERE id=${t3Id}`;
      await sql`DELETE FROM studio_recommendations WHERE id=${t3CardId}`;
    }
  } finally {
    await sql`DELETE FROM studio_drafts WHERE id IN (${negId}, ${bidId})`;
    await sql`DELETE FROM studio_tasks WHERE id IN (${negId}, ${bidId})`;
    await sql`DELETE FROM studio_recommendations WHERE id=${cardId}`;
    await sql`DELETE FROM articles WHERE id=${base}`;
    await sql`DELETE FROM sources WHERE id=${base}`;
    await sql`DELETE FROM audit_log WHERE actor=${actor}`;
  }
});

test('wave-20 pg 17.12 regression: changeProjectCard with zero attachments completes preflight check and preserves superseding notice state', async () => {
  const w20Actor = 'test:wave20-pg:' + tag();
  const srcId = 'src-w20-' + tag();
  const artId = 'art-w20-' + tag();
  const draftId = 'draft-w20-' + tag();
  const card = {
    id: 'reply-w20-1',
    kind: 'reply' as const,
    title: 'Architectural CAD submittal clearance reference',
    evidenceIds: ['dangling-evidence-1'],
  };
  let taskId = '';

  await sql`INSERT INTO sources(id,name,kind,config,enabled)
    VALUES(${srcId},'Wave20 Test Source','rss','{"url":"https://www.chipshow.com/feed.xml"}'::jsonb,false)`;
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,body_status,body_text,content_hash,published_at,discovered_at,timeline_at)
    VALUES(${artId},${srcId},${artId},'https://www.chipshow.com/led-submittal/','LED Architectural Submittal Guide','ok',
      'Commercial indoor LED display architectural submittal requires front service access clearance verification.','hash-w20',now(),now(),now())`;

  try {
    const created = await createStudioTask({
      article_ids: [artId],
      project_context: {
        jurisdiction: 'US',
        scenario: 'commercial_indoor',
        serviceAccessSide: 'front',
      },
    }, w20Actor);
    taskId = created.id;

    await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,status,updated_by)
      VALUES(${draftId},${taskId},${artId},${sql.json({
        title_en: '24-Hour LED Video Wall Architectural CAD Submittal Checklist',
        title_zh: '室内商显建筑 CAD 提资核对清单',
        body_en: 'Verify front service access clearance and UL 48 full-display listing before submittal.',
        meta_description_en: 'Architectural CAD submittal checklist for US indoor LED video walls.',
        keyword_hypothesis: 'led video wall architectural submittal checklist',
        source: { url: 'https://www.chipshow.com/led-submittal/', published_at: '2026-12-01' },
        evidence: [{ claim: 'Service access', quote: 'front service access clearance verification' }],
        figures: [],
      })},'draft',${w20Actor})`;

    // Bind knowledge card with ZERO project_materials in PG transaction
    const bound = await changeProjectCard(taskId, card, false, w20Actor);
    assert.deepEqual(bound?.knowledgeCards, [card]);

    // Preflight REPEATABLE READ READ ONLY snapshot must NOT throw ReferenceError: boundReferences is not defined
    const preflight = await getSeoGeoCommandBoard({ view: 'preflight', draftId });
    assert.ok('projectMaterialCheck' in preflight && preflight.projectMaterialCheck);
    assert.equal(preflight.projectMaterialCheck.tier, 'requirements_without_materials');
    assert.equal(preflight.projectMaterialCheck.counts.ready, 0);
    assert.deepEqual(preflight.projectMaterialCheck.knowledgeCards, [card]);
    assert.equal(preflight.projectMaterialCheck.replyCardId, card.id);
    assert.equal(preflight.projectMaterialCheck.items.find(i => i.id === 'service_access_clearance')?.evidence, 'missing');

    // Bind superseding notice with parenthesized timezone & verify knowledgeCards survive partial project_context update
    await bindStudioTaskMaterials(taskId, {
      project_context: {
        tenderNoticeVersions: [
          { issuedAt: '2026-11-20', relation: 'original', clauses: { deadline: '2026-12-10 15:00', timezone: 'PST', ul: 'UL 48' } },
          { issuedAt: '2026-11-22', relation: 'superseding', clauses: { deadline: '2026-12-15 15:00 (PST)', timezone: 'PST' } },
        ],
      },
    }, w20Actor);

    const afterSupersede = await getSeoGeoCommandBoard({ view: 'preflight', draftId });
    assert.ok('projectMaterialCheck' in afterSupersede && afterSupersede.projectMaterialCheck);
    assert.deepEqual(afterSupersede.projectMaterialCheck.knowledgeCards, [card]);
    assert.match(afterSupersede.preBidChecklistEn ?? '', /2026-12-15 15:00 \(PST\)/);
    assert.doesNotMatch(afterSupersede.preBidChecklistEn ?? '', /\(PST\)\s+PST/);

    const unbound = await changeProjectCard(taskId, { ...card, title: '', evidenceIds: [] }, true, w20Actor);
    assert.deepEqual(unbound?.knowledgeCards, []);

    const actions = (await sql<{ action: string }[]>`SELECT action FROM audit_log WHERE actor=${w20Actor} ORDER BY id`).map(r => r.action);
    assert.deepEqual(actions, ['studio.task.create', 'studio.card.bind', 'studio.task.bind-materials', 'studio.card.unbind']);
  } finally {
    await sql`DELETE FROM studio_drafts WHERE id=${draftId}`;
    if (taskId) await sql`DELETE FROM studio_tasks WHERE id=${taskId}`;
    await sql`DELETE FROM articles WHERE id=${artId}`;
    await sql`DELETE FROM sources WHERE id=${srcId}`;
    await sql`DELETE FROM audit_log WHERE actor=${w20Actor}`;
  }
});
