import { tag } from './setup.ts';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, beforeEach, test } from 'node:test';
import Fastify from 'fastify';
import { closeDb, sql } from '@aihot/backend/db';
import { config } from '@aihot/backend/config';
import { stopBoss } from '@aihot/backend/jobs/queue';
import { sha256 } from '@aihot/backend/lib/ids';
import { exportStudioTask } from '@aihot/backend/studio/studio';
import type { PromoteCatalogResponse, SourceCatalogResponse } from '@aihot/contracts/source-catalog';
import { CHIPSHOW_CRM_WIN_BASELINE } from '@aihot/contracts/studio-geo-revenue';
import type { ScopedSeoGeoBoard } from '@aihot/contracts/studio-seo-geo';
import { registerAdminAuth } from '../apps/api/src/routes/admin-auth.ts';
import { registerAdmin } from '../apps/api/src/routes/admin.ts';
import { registerAdminStudio } from '../apps/api/src/routes/admin-studio.ts';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { writeCommercialKbFixture } from '../apps/web/tests/web-server.ts';
import { createCommercialKbReader } from '@aihot/backend/studio/commercial-kb';
import { registerAdminStudioSeoGeo } from '../apps/api/src/routes/admin-studio-seo-geo.ts';

const suffix = tag();
const actor = `test:e2e-oregon:${suffix}`;
const app = Fastify({ logger: false });
registerAdminAuth(app);
registerAdmin(app);
registerAdminStudio(app);
const kbRoot=await mkdtemp(path.join(tmpdir(),'oregon-test-kb-'));
await writeCommercialKbFixture(kbRoot);
registerAdminStudioSeoGeo(app,createCommercialKbReader(kbRoot));
await app.ready();

after(async () => {
  await app.close();
  await rm(kbRoot,{recursive:true,force:true});
  await stopBoss();
  await closeDb();
});

async function adminHeaders() {
  const token = `session-oregon-${tag()}`;
  const csrf = `csrf-oregon-${tag()}`;
  const [user] = await sql<{ id: number }[]>`INSERT INTO admin_users (display_name) VALUES ('Oregon E2E') RETURNING id`;
  const claims = { appId: 'test-oregon-app', unionId: `test-oregon-user-${suffix}`, email: null };
  process.env.FEISHU_LOGIN_APP_ID = claims.appId;
  process.env.FEISHU_LOGIN_APP_SECRET = 'test-oregon-secret';
  config.adminUnionIds = [claims.unionId];
  const binding = createHmac('sha256', process.env.SESSION_SECRET!)
    .update(JSON.stringify(['admin-session-v1', 'feishu', claims]))
    .digest('hex');
  await sql`
    INSERT INTO admin_sessions (id_hash, user_id, csrf_token, expires_at, auth_method, auth_binding, auth_claims)
    VALUES (${sha256(token)}, ${user!.id}, ${csrf}, now() + interval '1 hour', 'feishu', ${binding}, ${sql.json(claims)})
  `;
  return {
    cookie: `aihot_admin=${token}`,
    'x-csrf-token': csrf,
  };
}

async function countQueueJobs(): Promise<number> {
  const [exists] = await sql<{ exists: boolean }[]>`
    SELECT to_regclass('pgboss.job') IS NOT NULL AS exists
  `;
  if (!exists?.exists) return 0;
  const [row] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM pgboss.job`;
  return row?.n ?? 0;
}

const CJK_RE = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
const INTERNAL_CODENAME_RE = /\b(?:aihot|unishine|unishineled|hemao)\b/i;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}\b/;

beforeEach(async () => {
  await sql`TRUNCATE studio_drafts, studio_recommendations, studio_tasks, studio_questions, articles, sources CASCADE`;
  await sql`DELETE FROM settings WHERE key IN ('studio.recommendations.weekly_limit', 'studio.recommendations.lookback_days', 'studio.recommendations.last_refresh')`;
});

test('E2E Oregon Convention Center #4683 business loop: catalog -> promote -> adopt -> export -> preflight -> EN Bid Kit', async () => {
  const headers = await adminHeaders();
  const jobsBefore = await countQueueJobs();

  const prevCollect = process.env.COLLECT_ENABLED;
  const prevModels = process.env.MODEL_CALLS_ENABLED;
  const prevWp = process.env.WP_DRAFT_PUSH_ENABLED;
  const prevDelivery = process.env.STUDIO_DELIVERY_MODE;
  const originalFetch = globalThis.fetch;

  process.env.COLLECT_ENABLED = 'false';
  process.env.MODEL_CALLS_ENABLED = 'false';
  process.env.WP_DRAFT_PUSH_ENABLED = 'false';
  process.env.STUDIO_DELIVERY_MODE = 'manual';
  globalThis.fetch = (() => {
    throw new Error('Unexpected outbound HTTP request during offline Oregon #4683 E2E loop');
  }) as typeof fetch;

  try {
    // 1. Read-only catalog query filtered to NA + 项目机会 with COLLECT_ENABLED=false
    const catalogRes = await app.inject({
      method: 'GET',
      url: '/api/admin/sources/catalog?region=NA&customerColumn=' + encodeURIComponent('项目机会'),
      headers,
    });
    assert.equal(catalogRes.statusCode, 200);
    const catalog = catalogRes.json<SourceCatalogResponse>();
    assert.equal(catalog.readOnly, true);
    assert.equal(catalog.outboundNetworkCalls, 0);

    const oregon = catalog.procurementExamples.find((item) => item.key === 'NA-EX-METRO4683');
    assert.ok(oregon, 'Oregon Convention Center #4683 must be present under region=NA&customerColumn=项目机会');
    assert.equal(oregon.procurementStage, '竞争采购');
    assert.equal(oregon.noticeVersionRelation, '补遗');
    assert.equal(oregon.customerColumn, '项目机会');
    assert.equal(oregon.deadline, '2026-12-08 14:00 PST');
    assert.match(oregon.deadline, /\bPST\b/);
    assert.equal(oregon.timezone, 'America/Los_Angeles (PST, UTC-08:00)');
    assert.equal(oregon.evidenceIdentity, 'EXTERNAL_AUTHORITY_REF');

    // 2. Promote Oregon #4683 -> question_id=null, origin='catalog', 0 studio_questions, 0 queued jobs
    const promoteRes = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/catalog/promote',
      headers,
      payload: {
        kind: 'procurement_example',
        key: 'NA-EX-METRO4683',
        note: '整理 Oregon Convention Center #4683 LED 墙配电、结构承重与 UL 48 进场清单',
      },
    });
    assert.equal(promoteRes.statusCode, 200);
    const promoted = promoteRes.json<PromoteCatalogResponse>();
    assert.equal(promoted.created, true);
    assert.equal(promoted.question_id, null);
    assert.equal(promoted.origin, 'catalog');
    assert.equal(promoted.catalog_refs.length, 1);
    assert.equal(promoted.catalog_refs[0]?.key, 'NA-EX-METRO4683');
    assert.equal(promoted.catalog_refs[0]?.evidenceIdentity, 'EXTERNAL_AUTHORITY_REF');
    assert.equal(promoted.catalog_refs[0]?.deadline, '2026-12-08 14:00 PST');

    const [qAfterPromote] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM studio_questions`;
    assert.equal(qAfterPromote?.n, 0, 'Catalog promote must not insert into studio_questions');
    assert.equal(await countQueueJobs(), jobsBefore, 'Catalog promote must not enqueue crawl or studioPrep jobs');

    // 3. Configure weekly capacity & adopt promoted recommendation -> studio_tasks.request.editorial_plan.catalog_refs survives reload & handoff export
    const capRes = await app.inject({
      method: 'POST',
      url: '/api/admin/studio/recommendations/capacity',
      headers,
      payload: { weekly_limit: 10, lookback_days: 180 },
    });
    assert.equal(capRes.statusCode, 200);

    const adoptRes = await app.inject({
      method: 'POST',
      url: `/api/admin/studio/recommendations/${encodeURIComponent(promoted.id)}/decision`,
      headers,
      payload: { action: 'adopt' },
    });
    assert.equal(adoptRes.statusCode, 200);
    const adopted = adoptRes.json<{ task_id: string }>();
    assert.ok(adopted.task_id, 'Adopting promoted Oregon #4683 card must produce a studio task');

    const [taskRow] = await sql<{ id: string; request: Record<string, any> }[]>`
      SELECT id, request FROM studio_tasks WHERE id = ${adopted.task_id}
    `;
    assert.ok(taskRow);
    assert.equal(taskRow.request.editorial_plan.question_id, null);
    assert.equal(taskRow.request.editorial_plan.origin, 'catalog');
    assert.equal(taskRow.request.editorial_plan.catalog_refs.length, 1);
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].key, 'NA-EX-METRO4683');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].deadline, '2026-12-08 14:00 PST');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].timezone, 'America/Los_Angeles (PST, UTC-08:00)');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].evidenceIdentity, 'EXTERNAL_AUTHORITY_REF');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].addendumVersion, 'Addendum 2');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].addendumPublishedAt, '2026-11-23');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].lastVerifiedAt, '2026-11-24');

    const exported = await exportStudioTask(adopted.task_id);
    assert.ok(exported);
    assert.equal(exported.request.editorial_plan?.origin, 'catalog');
    assert.equal(exported.request.editorial_plan?.catalog_refs?.[0]?.key, 'NA-EX-METRO4683');
    const handoffDoc = exported.files['WRITING_START_HERE.md'] ?? '';
    assert.match(handoffDoc, /NA-EX-METRO4683/);
    assert.match(handoffDoc, /EXTERNAL_AUTHORITY_REF/);
    assert.match(handoffDoc, /Invitation to Bid/);
    assert.match(handoffDoc, /Addendum 2 \/ 2026-11-23/);
    assert.match(handoffDoc, /2026-12-08 14:00 PST/);
    assert.match(handoffDoc, /屏体本身供货范围本轮未确认/);

    // Verify HTTP export endpoint mirrors the same catalog_refs provenance
    const exportHttpRes = await app.inject({
      method: 'GET',
      url: `/api/admin/studio/tasks/${encodeURIComponent(adopted.task_id)}/export`,
      headers,
    });
    assert.equal(exportHttpRes.statusCode, 200);
    const exportPayload = exportHttpRes.json<{ request: { editorial_plan?: { catalog_refs?: Array<{ key: string }> } }; files: Record<string, string> }>();
    assert.equal(exportPayload.request.editorial_plan?.catalog_refs?.[0]?.key, 'NA-EX-METRO4683');
    assert.match(exportPayload.files['WRITING_START_HERE.md'] ?? '', /NA-EX-METRO4683/);

    const [qAfterAdopt] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM studio_questions`;
    assert.equal(qAfterAdopt?.n, 0, 'Adopting Oregon #4683 must keep studio_questions at 0 rows');
    assert.equal(await countQueueJobs(), jobsBefore, 'Adopting Oregon #4683 must keep queued jobs at 0');

    // 4. Bind grounded material via real HTTP endpoint and receive draft through real editorial gate
    const articleId = `oregon-article-${suffix}`;
    const bodyText = 'Oregon Metro ITB #4683 LED Wall Infrastructure - Oregon Convention Center covers electrical power, low-voltage data, structural reinforcement, and architectural integration for two large indoor LED video walls.';
    await sql`
      INSERT INTO sources (id, name, kind, enabled)
      VALUES (${`oregon-src-${suffix}`}, 'Oregon Metro Procurement Ref', 'external', false)
    `;
    await sql`
      INSERT INTO articles (id, source_id, identity_key, url, title, discovered_at, timeline_at, published_at, body_status, body_text)
      VALUES (
        ${articleId},
        ${`oregon-src-${suffix}`},
        ${articleId},
        ${oregon.sourceUrl},
        ${oregon.title},
        now(),
        now(),
        '2026-11-17T14:19:00-08:00',
        'ok',
        ${bodyText}
      )
    `;

    const bindRes = await app.inject({
      method: 'POST',
      url: `/api/admin/studio/tasks/${encodeURIComponent(adopted.task_id)}/materials`,
      headers,
      payload: { article_ids: [articleId] },
    });
    assert.equal(bindRes.statusCode, 200, bindRes.body);
    const boundExport = await exportStudioTask(adopted.task_id);
    assert.ok(boundExport);
    assert.equal(boundExport.request.editorial_plan?.catalog_refs?.[0]?.key, 'NA-EX-METRO4683', 'catalog_refs must survive bindStudioTaskMaterials');
    const binding = boundExport.request.articles[0]!.binding;

    const receiveRes = await app.inject({
      method: 'POST',
      url: `/api/admin/studio/tasks/${encodeURIComponent(adopted.task_id)}/receive`,
      headers,
      payload: {
        task_id: adopted.task_id,
        run_id: `oregon-e2e-${suffix}`,
        producer: { agent_id: 'e2e-oregon-test', model: null, input_files: ['request.json', 'WRITING_START_HERE.md'] },
        decisions: [{ article_id: articleId, decision: 'KEEP', reason_zh: '真实北美在招基础设施项目，需输出进场接口清单。' }],
        drafts: [{
          source: binding,
          title_zh: '俄勒冈会展中心室内 LED 墙基础设施进场核对指南',
          review_zh: '基于 Oregon Metro 公开招标摘要，整理 6m x 3m (18 sqm) 室内会展 LED 墙供电与结构核对接口，屏体本身供货范围以官方补遗附件为准。',
          title_en: 'Oregon Convention Center Indoor LED Wall Infrastructure Submittal & Site Interface Guide (C-Slim)',
          body_en: [
            `Source notice: [Oregon Metro ITB #4683](${oregon.sourceUrl}).`,
            'For a 6 m x 3 m (18 sqm) indoor convention-center LED wall configuration using C-Slim cabinets, confirm branch power, low-voltage signal routing, and structural load boundaries early.',
            'Request a cabinet layout CAD drawing separating cabinet net weight from supporting steel structure engineering and local PE/SE stamping.',
            'US warehouse local stock check is available for C-Slim cabinets subject to live inventory confirmation.',
          ].join('\n\n'),
          evidence: [{
            claim: 'Oregon Metro ITB #4683 covers LED wall infrastructure power, low-voltage data, and structural reinforcement at Oregon Convention Center.',
            quote: 'Oregon Metro ITB #4683 LED Wall Infrastructure - Oregon Convention Center covers electrical power, low-voltage data, structural reinforcement',
          }],
          questions_zh: ['请通过 Bid Locker 核对 Addendum 2（2026-11-23）附件确认屏体本身是否在本次供货范围内。'],
          keyword_hypothesis: 'convention center led wall infrastructure submittal checklist',
          meta_description_en: 'Indoor convention center LED wall power, CAD structural load boundary, and US UL 48 pre-bid checklist.',
        }],
      },
    });
    assert.equal(receiveRes.statusCode, 200, receiveRes.body);
    assert.equal(receiveRes.json<{ state: string; drafts: number }>().state, 'received');
    assert.equal(receiveRes.json<{ drafts: number }>().drafts, 1);

    const [createdDraft] = await sql<{ id: string }[]>`
      SELECT id FROM studio_drafts WHERE task_id = ${adopted.task_id}
    `;
    assert.ok(createdDraft?.id, 'receiveStudioTask must create a persisted draft');
    const draftId = createdDraft.id;

    const preflightRes = await app.inject({
      method: 'GET',
      url: `/api/admin/studio/seo-geo?view=preflight&draftId=${encodeURIComponent(draftId)}`,
      headers,
    });
    assert.equal(preflightRes.statusCode, 200);
    const board = preflightRes.json<Extract<ScopedSeoGeoBoard, { view: 'preflight' }>>();

    // 4a. Server-evaluated conversion readiness + all 3 independent CRM denominators (1077/1367, 85/106, 1640/4338)
    assert.ok(board.conversionReadiness, 'Preflight must return conversionReadiness');
    assert.equal(board.conversionReadiness.evaluatedByServer, true);
    assert.equal(board.conversionReadiness.passedCount, 4);
    assert.equal(board.d6ComplianceSummary?.valid5Tier, true);
    assert.ok(board.d6ComplianceSummary?.detectedIdentities.includes('EXTERNAL_AUTHORITY_REF'));

    const checkById = new Map(board.conversionReadiness.checks.map((c) => [c.id, c]));
    assert.match(checkById.get('smb_sweet_spot_math')?.crmProofZh ?? '', /1,077 \/ 1,367/);
    assert.match(checkById.get('cad_layout_hook')?.crmProofZh ?? '', /85 \/ 106/);
    assert.match(checkById.get('local_warehouse_spot_stock')?.crmProofZh ?? '', /1,640 \/ 4,338/);
    assert.deepEqual(
      CHIPSHOW_CRM_WIN_BASELINE.denominators.map((d) => `${d.numerator}/${d.denominator}`),
      ['1077/1367', '85/106', '1640/4338'],
    );

    // 4b. Project Material Check: applicability BEFORE evidence, EN 12966 not_applicable, missing power/structural/UL, Top 3 gaps, NO fake total %
    const check = board.projectMaterialCheck;
    assert.ok(check, 'Preflight must return projectMaterialCheck hydrated from Oregon #4683 catalog_refs');
    assert.equal(check.tier, 'requirements_without_materials');
    assert.equal(check.jurisdiction, 'US');
    assert.equal(check.scenario, 'commercial_indoor');
    assert.equal('scorePct' in (check as Record<string, unknown>), false, 'Project material check must never emit a fake total percentage');
    assert.equal('readinessPct' in (check as Record<string, unknown>), false, 'Project material check must never emit a fake readiness percentage');
    assert.doesNotMatch(check.tierNoteZh + ' ' + check.tierNoteEn, /\d+\s*%/);

    const en12966 = check.items.find((i) => i.id === 'en_12966_roadway_vms');
    assert.ok(en12966);
    assert.equal(en12966.applicability, 'not_applicable');
    assert.equal(en12966.evidence, null, 'Not-applicable item must not fabricate an evidence grade');
    assert.equal(en12966.actionBucket, 'not_applicable');

    const ulSafety = check.items.find((i) => i.id === 'ul_safety_certification');
    assert.ok(ulSafety);
    assert.equal(ulSafety.applicability, 'applicable');
    assert.equal(ulSafety.evidence, 'missing');
    assert.equal(ulSafety.actionBucket, 'resolve_before_submittal');

    const powerStruct = check.items.find((i) => i.id === 'power_structural_interface');
    assert.ok(powerStruct);
    assert.equal(powerStruct.applicability, 'applicable');
    assert.equal(powerStruct.evidence, 'missing');
    assert.equal(powerStruct.actionBucket, 'resolve_before_submittal');

    assert.equal(check.topGaps.length, 3);
    assert.ok(check.topGaps.some((g) => g.id === 'ul_safety_certification'));
    assert.ok(check.topGaps.some((g) => g.id === 'power_structural_interface'));
    for (const gap of check.topGaps) {
      assert.ok(gap.missingDoc.trim().length > 0, 'gap.missingDoc must be non-empty');
      assert.ok(gap.blockedStep.trim().length > 0, 'gap.blockedStep must be non-empty');
      assert.ok(gap.askWhom.trim().length > 0, 'gap.askWhom must be non-empty');
      assert.ok(gap.deadline.trim().length > 0, 'gap.deadline must be non-empty');
      assert.match(gap.deadline, /2026-12-08 14:00 PST/);
    }

    // 4c. Pure English buyer-ready outputs: 0 CJK, 0 internal codenames, 0 PII, Oregon Metro attribution & Addendum 2 (2026-11-23) preserved
    const checklist = board.preBidChecklistEn ?? '';
    const rfi = board.rfiClarificationBlockEn ?? '';
    assert.ok(checklist.includes('# Pre-Bid Submittal & Site Interface Checklist (EN)'));
    assert.ok(rfi.includes('# Pre-Bid RFI Clarification Block (EN)'));

    const combinedEn = `${checklist}\n${rfi}`;
    assert.doesNotMatch(combinedEn, CJK_RE, 'Buyer-facing EN Bid Kit & RFI must contain 0 CJK characters');
    assert.doesNotMatch(combinedEn, INTERNAL_CODENAME_RE, 'Buyer-facing EN Bid Kit & RFI must contain 0 internal codenames');
    assert.doesNotMatch(combinedEn, EMAIL_RE, 'Buyer-facing EN Bid Kit & RFI must contain 0 email PII');
    assert.doesNotMatch(combinedEn, PHONE_RE, 'Buyer-facing EN Bid Kit & RFI must contain 0 phone PII');

    assert.match(checklist, /ITB #4683/);
    assert.match(checklist, /Addendum 2 \(2026-11-23\)/);
    assert.match(checklist, /2026-12-08 14:00 PST/);
    assert.match(checklist, /America\/Los_Angeles/);
    assert.match(checklist, /Oregon Metro/);
    assert.match(checklist, /Oregon Metro public procurement reference metadata/);
    assert.match(checklist, /https:\/\/bidlocker\.us\/a\/oregonmetro\/details\/6685_4683___Led_Wall_Infrastructure___Oregon_Convention_Center/);
    assert.match(rfi, /ITB #4683/);
    assert.match(rfi, /Addendum 2 \(2026-11-23\)/);
    assert.match(rfi, /Oregon Metro/);
    assert.match(rfi, /UL 48 \/ UL 62368-1/);
    assert.match(rfi, /Branch Power/);

    // 4d. Binding mismatched articleRevision must fail; valid partial project_context + project_materials preserves Oregon #4683 deadline/addendum and upgrades tier
    const badRevRes = await app.inject({
      method: 'POST',
      url: `/api/admin/studio/tasks/${encodeURIComponent(adopted.task_id)}/materials`,
      headers,
      payload: {
        project_materials: [{
          id: 'mat-bad-rev',
          category: 'ul_safety_certification',
          title: 'Stale revision cert',
          evidenceIdentity: 'FIRST_PARTY_MEASURED',
          verificationStatus: 'verified_primary',
          articleId,
          articleRevision: 999,
        }],
      },
    });
    assert.equal(badRevRes.statusCode, 400);

    const bindContextStep1 = await app.inject({
      method: 'POST',
      url: `/api/admin/studio/tasks/${encodeURIComponent(adopted.task_id)}/materials`,
      headers,
      payload: {
        project_context: { requestedStandards: ['UL 48', 'FCC Part 15'] },
      },
    });
    assert.equal(bindContextStep1.statusCode, 200, bindContextStep1.body);

    const bindProjectRes = await app.inject({
      method: 'POST',
      url: `/api/admin/studio/tasks/${encodeURIComponent(adopted.task_id)}/materials`,
      headers,
      payload: {
        project_context: { proposedModel: 'C-Slim-P2.6' },
        project_materials: [
          {
            id: 'mat-oregon-ul-ru',
            category: 'ul_safety_certification',
            title: 'C-Slim PSU UL RU E999999',
            evidenceIdentity: 'UPSTREAM_SUPPLIER_REF',
            verificationStatus: 'verified_primary',
            coveredModels: ['C-Slim-P2.6'],
            ulListingKind: 'component_recognition_ru',
            ulJurisdictionScope: 'US',
            verifiedAt: '2026-11-24T08:00:00Z',
            articleId,
          },
        ],
      },
    });
    assert.equal(bindProjectRes.statusCode, 200, bindProjectRes.body);
    const [taskAfterSeqBind] = await sql<{ request: Record<string, any> }[]>`SELECT request FROM studio_tasks WHERE id = ${adopted.task_id}`;
    assert.deepEqual(taskAfterSeqBind?.request?.project_context?.requestedStandards, ['UL 48', 'FCC Part 15'], 'sequential partial project_context bind must preserve prior requestedStandards');
    assert.equal(taskAfterSeqBind?.request?.project_context?.proposedModel, 'C-Slim-P2.6');
    const bindCard=(id:string)=>app.inject({method:'POST',url:'/api/admin/studio/seo-geo/commercial-kb/bind',headers,
      payload:{taskId:adopted.task_id,kind:'replacement',id}});
    assert.equal((await bindCard('not-a-real-card')).statusCode,404);
    assert.equal((await bindCard('PAGE-1')).statusCode,200);
    const withMaterialsRes = await app.inject({
      method: 'GET',
      url: `/api/admin/studio/seo-geo?view=preflight&draftId=${encodeURIComponent(draftId)}`,
      headers,
    });
    assert.equal(withMaterialsRes.statusCode, 200);
    const withMaterials = withMaterialsRes.json<Extract<ScopedSeoGeoBoard, { view: 'preflight' }>>();
    assert.equal(withMaterials.projectMaterialCheck?.replacementCardId,'PAGE-1');
    assert.equal(withMaterials.projectMaterialCheck?.tier, 'requirements_with_materials');
    assert.match(withMaterials.preBidChecklistEn ?? '', /2026-12-08 14:00 PST/, 'partial project_context override must retain Oregon deadline');
    assert.match(withMaterials.preBidChecklistEn ?? '', /Addendum 2 \(2026-11-23\)/, 'partial project_context override must retain Oregon addendum');
    assert.equal(
      withMaterials.projectMaterialCheck?.items.find((i) => i.id === 'ul_safety_certification')?.evidence,
      'conflicting',
      'RU-only component bound via normal HTTP endpoint must be flagged conflicting against US full-display UL requirement',
    );

    assert.equal(withMaterials.projectMaterialCheck?.knowledgeCards?.[0]?.id,'PAGE-1');
    const unbind = await app.inject({method:'POST',url:'/api/admin/studio/seo-geo/commercial-kb/bind',headers,payload:{taskId:adopted.task_id,kind:'replacement',id:'PAGE-1',remove:true}});
    assert.equal(unbind.statusCode,200);
    assert.deepEqual(unbind.json().knowledgeCards,[]);
    const probe = await app.inject({method:'POST',url:'/api/admin/studio/seo-geo/tender-probe',headers,
      payload:{mode:'offline',text:'UL requirements: full display listing'}});
    assert.equal(probe.statusCode,200);
    const tenderNoticeVersions=[{issuedAt:'2026-11-24',clauses:{ul:'component',deadline:'December 8 at 14:00',timezone:'PST'}},
      {issuedAt:'2026-11-25',clauses:{...probe.json().clauses,deadline:'December 10 at 12:00'}}];
    const saved=await app.inject({method:'POST',url:`/api/admin/studio/tasks/${encodeURIComponent(adopted.task_id)}/materials`,headers,
      payload:{project_context:{tenderNoticeVersions}}});
    assert.equal(saved.statusCode,200);
    const refreshed=await app.inject({url:`/api/admin/studio/seo-geo?view=preflight&draftId=${encodeURIComponent(draftId)}`,headers});
    assert.equal(refreshed.statusCode,200);
    const latest=refreshed.json<Extract<ScopedSeoGeoBoard,{view:'preflight'}>>();
    assert.deepEqual(latest.projectMaterialCheck?.tenderNoticeVersions,tenderNoticeVersions);
    assert.match(latest.projectMaterialCheck?.addendumAlertZh??'',/2026-11-25.*full display listing/);
    assert.match(latest.preBidChecklistEn??'',/Notice revised 2026-11-25/);
    assert.match(latest.preBidChecklistEn??'',/December 10 at 12:00 PST/);
    assert.equal(latest.projectMaterialCheck?.items.find(i=>i.id==='ul_safety_certification')?.evidence,'conflicting');
    // Final safety check: still 0 studio_questions & 0 queued jobs across the entire E2E flow
    const [qFinal] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM studio_questions`;
    assert.equal(qFinal?.n, 0);
    assert.equal(await countQueueJobs(), jobsBefore);
  } finally {
    globalThis.fetch = originalFetch;
    if (prevCollect === undefined) delete process.env.COLLECT_ENABLED;
    else process.env.COLLECT_ENABLED = prevCollect;
    if (prevModels === undefined) delete process.env.MODEL_CALLS_ENABLED;
    else process.env.MODEL_CALLS_ENABLED = prevModels;
    if (prevWp === undefined) delete process.env.WP_DRAFT_PUSH_ENABLED;
    else process.env.WP_DRAFT_PUSH_ENABLED = prevWp;
    if (prevDelivery === undefined) delete process.env.STUDIO_DELIVERY_MODE;
    else process.env.STUDIO_DELIVERY_MODE = prevDelivery;
  }
});
