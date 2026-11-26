import { tag } from './setup.ts';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { after, beforeEach, test } from 'node:test';
import Fastify from 'fastify';
import { closeDb, sql } from '@aihot/backend/db';
import { config } from '@aihot/backend/config';
import { stopBoss } from '@aihot/backend/jobs/queue';
import { sha256 } from '@aihot/backend/lib/ids';
import {
  decideRecommendation,
  recommendationOverview,
  setRecommendationCapacity,
} from '@aihot/backend/admin/studio-recommendations';
import { exportStudioTask } from '@aihot/backend/studio/studio';
import { D6_SERIES_BOM_GUARD, type PromoteCatalogResponse, type SourceCatalogResponse } from '@aihot/contracts/source-catalog';
import { registerAdminAuth } from '../apps/api/src/routes/admin-auth.ts';
import { registerAdmin } from '../apps/api/src/routes/admin.ts';
import { registerAdminStudio } from '../apps/api/src/routes/admin-studio.ts';

const suffix = tag();
const actor = `test:source-catalog:${suffix}`;
const app = Fastify({ logger: false });
registerAdminAuth(app);
registerAdmin(app);
registerAdminStudio(app);
await app.ready();

after(async () => {
  await app.close();
  await stopBoss();
  await closeDb();
});

async function adminHeaders() {
  const token = `session-cat-${tag()}`;
  const csrf = `csrf-cat-${tag()}`;
  const [user] = await sql<{ id: number }[]>`INSERT INTO admin_users (display_name) VALUES ('Catalog test') RETURNING id`;
  const claims = { appId: 'test-cat-app', unionId: `test-cat-user-${suffix}`, email: null };
  process.env.FEISHU_LOGIN_APP_ID = claims.appId;
  process.env.FEISHU_LOGIN_APP_SECRET = 'test-cat-secret';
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

beforeEach(async () => {
  await sql`TRUNCATE studio_recommendations, studio_tasks, studio_questions, articles, sources CASCADE`;
  await sql`DELETE FROM settings WHERE key IN ('studio.recommendations.weekly_limit', 'studio.recommendations.lookback_days', 'studio.recommendations.last_refresh')`;
});

test('GET /api/admin/sources/catalog serves read-only 92-site catalog with filters and zero outbound network calls', async () => {
  const headers = await adminHeaders();
  const prevCollect = process.env.COLLECT_ENABLED;
  const prevModels = process.env.MODEL_CALLS_ENABLED;
  const originalFetch = globalThis.fetch;
  process.env.COLLECT_ENABLED = 'false';
  process.env.MODEL_CALLS_ENABLED = 'false';
  globalThis.fetch = (() => {
    throw new Error('Unexpected outbound network request during GET /api/admin/sources/catalog');
  }) as typeof fetch;

  try {
    const res = await app.inject({ method: 'GET', url: '/api/admin/sources/catalog', headers });
    assert.equal(res.statusCode, 200);
    const data = res.json<SourceCatalogResponse>();
    assert.equal(data.readOnly, true);
    assert.equal(data.outboundNetworkCalls, 0);
    assert.equal(data.websites.length, 92);
    assert.equal(data.businessSources.length, 29);
    assert.equal(data.procurementExamples.length, 6);
    assert.equal(data.summary.euTenderPortals, 7);
    assert.equal(data.summary.naTenderPortals, 9);
    assert.equal(data.summary.commercialIntelSources, 13);

    const filtered = await app.inject({
      method: 'GET',
      url: '/api/admin/sources/catalog?region=NA&stage=' + encodeURIComponent('竞争采购') + '&q=Oregon',
      headers,
    });
    assert.equal(filtered.statusCode, 200);
    const fdata = filtered.json<SourceCatalogResponse>();
    assert.equal(fdata.procurementExamples.length, 1);
    assert.equal(fdata.procurementExamples[0]?.key, 'NA-EX-METRO4683');
    assert.equal(fdata.procurementExamples[0]?.deadline, '2026-12-08 14:00 PST');
    assert.equal(fdata.procurementExamples[0]?.noticeVersionRelation, '补遗');
  } finally {
    globalThis.fetch = originalFetch;
    process.env.COLLECT_ENABLED = prevCollect;
    process.env.MODEL_CALLS_ENABLED = prevModels;
  }
});

test('POST /api/admin/sources/catalog/promote -> question_id=null -> readback -> adopt -> editorial_plan.catalog_refs survives handoff with 0 studio_questions & 0 studioPrep jobs', async () => {
  const headers = await adminHeaders();
  // Seed one synthetic crawl source row to prove promote never mutates sources
  await sql`
    INSERT INTO sources (id, name, kind, tier, participation_mode, enabled)
    VALUES ('crawl-seed-guard', 'Existing crawl source', 'rss', 'T1', 'editorial', false)
  `;
  const jobsBefore = await countQueueJobs();

  const prevCollect = process.env.COLLECT_ENABLED;
  const prevModels = process.env.MODEL_CALLS_ENABLED;
  const originalFetch = globalThis.fetch;
  process.env.COLLECT_ENABLED = 'false';
  process.env.MODEL_CALLS_ENABLED = 'false';
  globalThis.fetch = (() => {
    throw new Error('Unexpected outbound network request during catalog promote/adopt/export');
  }) as typeof fetch;

  try {
    // 1. Negative guards: reject PII, cross-brand leaks, and missing keys
    const badPii = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/catalog/promote',
      headers,
      payload: { kind: 'procurement_example', key: 'NA-EX-METRO4683', note: 'contact alice@example.com' },
    });
    assert.equal(badPii.statusCode, 400);

    const badBrand = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/catalog/promote',
      headers,
      payload: { kind: 'procurement_example', key: 'NA-EX-METRO4683', note: '按 unishine 标准处理' },
    });
    assert.equal(badBrand.statusCode, 400);

    const missing = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/catalog/promote',
      headers,
      payload: { kind: 'site', key: 'nonexistent-key-404' },
    });
    assert.equal(missing.statusCode, 404);

    // 2. Concurrent idempotent promote of active Oregon Convention Center #4683
    const [firstRes, secondRes] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/admin/sources/catalog/promote',
        headers,
        payload: {
          kind: 'procurement_example',
          key: 'NA-EX-METRO4683',
          note: '核对 LED 墙配电与结构承重接口清单',
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/admin/sources/catalog/promote',
        headers,
        payload: {
          kind: 'procurement_example',
          key: 'NA-EX-METRO4683',
          note: '核对 LED 墙配电与结构承重接口清单',
        },
      }),
    ]);
    assert.equal(firstRes.statusCode, 200);
    assert.equal(secondRes.statusCode, 200);
    const first = firstRes.json<PromoteCatalogResponse>();
    const second = secondRes.json<PromoteCatalogResponse>();
    assert.equal(first.id, second.id);
    assert.equal(Number(first.created) + Number(second.created), 1, 'Concurrent promote must create exactly one card');
    assert.equal(first.question_id, null);
    assert.equal(first.origin, 'catalog');
    assert.equal(first.catalog_refs.length, 1);
    assert.equal(first.catalog_refs[0]?.key, 'NA-EX-METRO4683');
    assert.equal(first.catalog_refs[0]?.evidenceIdentity, 'EXTERNAL_AUTHORITY_REF');
    assert.equal(first.catalog_refs[0]?.procurementStage, '竞争采购');
    assert.equal(first.catalog_refs[0]?.noticeVersionRelation, '补遗');
    assert.equal(first.catalog_refs[0]?.customerColumn, '项目机会');
    assert.equal(first.catalog_refs[0]?.deadline, '2026-12-08 14:00 PST');
    assert.equal(first.catalog_refs[0]?.timezone, 'America/Los_Angeles (PST, UTC-08:00)');
    assert.equal(first.catalog_refs[0]?.lastVerifiedAt, '2026-11-24');
    assert.equal(first.catalog_refs[0]?.licenseAttribution.required, true);

    // Also verify competitor & upstream identity preservation on promote
    const compRes = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/catalog/promote',
      headers,
      payload: { kind: 'site', key: 'absen' },
    });
    assert.equal(compRes.statusCode, 200);
    assert.equal(compRes.json<PromoteCatalogResponse>().catalog_refs[0]?.evidenceIdentity, 'BENCHMARK_ONLY');

    const upRes = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/catalog/promote',
      headers,
      payload: { kind: 'site', key: 'novastar' },
    });
    assert.equal(upRes.statusCode, 200);
    const upCard = upRes.json<PromoteCatalogResponse>();
    assert.equal(upCard.catalog_refs[0]?.evidenceIdentity, 'UPSTREAM_SUPPLIER_REF');
    assert.equal(upCard.catalog_refs[0]?.bomGuard, D6_SERIES_BOM_GUARD);

    // 3. Readback via recommendationOverview() preserves origin & catalog_refs after enrichRecommendation
    await setRecommendationCapacity({ weekly_limit: 10, lookback_days: 180 }, actor);
    const overview = await recommendationOverview();
    const card = overview.rows.find((row) => row.id === first.id);
    assert.ok(card, 'Promoted catalog card must appear in recommendationOverview()');
    assert.equal(card.question_id, null);
    assert.equal(card.document.trigger, 'M');
    assert.equal(card.document.origin, 'catalog');
    assert.deepEqual(card.document.evidence, []);
    assert.equal(card.document.catalog_refs?.length, 1);
    assert.equal(card.document.catalog_refs?.[0]?.key, 'NA-EX-METRO4683');
    assert.equal(card.document.catalog_refs?.[0]?.deadline, '2026-12-08 14:00 PST');
    assert.equal(card.document.catalog_refs?.[0]?.addendumVersion, 'Addendum 2');
    assert.equal(card.document.catalog_refs?.[0]?.addendumPublishedAt, '2026-11-23');

    // Non-addendum notice (PAVCO replacement NOI with page modification date 2024-10-08) must NOT extract an addendumPublishedAt.
    const pavcoRes = await app.inject({
      method: 'POST',
      url: '/api/admin/sources/catalog/promote',
      headers,
      payload: { kind: 'procurement_example', key: 'NA-EX-PAVCO' },
    });
    assert.equal(pavcoRes.statusCode, 200);
    const pavcoCard = (await recommendationOverview()).rows.find((row) => row.id === pavcoRes.json<{ id: string }>().id);
    assert.ok(pavcoCard, 'Promoted PAVCO card must be found in recommendationOverview()');
    assert.equal(pavcoCard.document.catalog_refs?.length, 1);
    assert.equal(pavcoCard.document.catalog_refs[0]?.key, 'NA-EX-PAVCO');
    assert.equal(pavcoCard.document.catalog_refs[0]?.addendumVersion ?? null, null);
    assert.equal(pavcoCard.document.catalog_refs[0]?.addendumPublishedAt ?? null, null);

    // Automated metrics denominator remains unpolluted (trigger === 'M' goes to manual_total)
    assert.equal(overview.metrics.total, 0);
    assert.equal(overview.metrics.manual_total, 3);

    // 4. Adopt into studio_tasks -> editorial_plan.catalog_refs survives intact
    const adopted = await decideRecommendation(first.id, { action: 'adopt' }, actor);
    assert.ok(adopted && 'task_id' in adopted && adopted.task_id);

    const [taskRow] = await sql<{ id: string; request: Record<string, any> }[]>`
      SELECT id, request FROM studio_tasks WHERE id = ${adopted.task_id}
    `;
    assert.ok(taskRow);
    assert.equal(taskRow.request.editorial_plan.question_id, null);
    assert.equal(taskRow.request.editorial_plan.origin, 'catalog');
    assert.equal(taskRow.request.editorial_plan.catalog_refs.length, 1);
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].key, 'NA-EX-METRO4683');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].evidenceIdentity, 'EXTERNAL_AUTHORITY_REF');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].procurementStage, '竞争采购');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].noticeVersionRelation, '补遗');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].deadline, '2026-12-08 14:00 PST');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].timezone, 'America/Los_Angeles (PST, UTC-08:00)');
    assert.equal(taskRow.request.editorial_plan.catalog_refs[0].lastVerifiedAt, '2026-11-24');

    // 5. Handoff export preserves editorial_plan.catalog_refs & surfaces provenance in WRITING_START_HERE.md
    const exported = await exportStudioTask(adopted.task_id);
    assert.ok(exported);
    assert.equal(exported.request.editorial_plan?.origin, 'catalog');
    assert.equal(exported.request.editorial_plan?.catalog_refs?.[0]?.key, 'NA-EX-METRO4683');
    assert.match(exported.files['WRITING_START_HERE.md'] ?? '', /NA-EX-METRO4683/);
    assert.match(exported.files['WRITING_START_HERE.md'] ?? '', /EXTERNAL_AUTHORITY_REF/);
    assert.match(exported.files['WRITING_START_HERE.md'] ?? '', /2026-12-08 14:00 PST/);
    assert.match(exported.files['WRITING_START_HERE.md'] ?? '', /FIRST_PARTY_MEASURED/);

    await sql`UPDATE studio_recommendations SET document = jsonb_set(document, '{catalog_refs}', '[]') WHERE id = ${upCard.id}`;
    const cleared = await decideRecommendation(upCard.id, { action: 'adopt' }, actor);
    assert.ok(cleared && 'task_id' in cleared && cleared.task_id);
    assert.deepEqual((await exportStudioTask(cleared.task_id))?.request.editorial_plan?.catalog_refs, []);

    // 6. Zero studio_questions rows, zero queued studioPrep jobs, and zero crawl source mutations
    const [qCount] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM studio_questions`;
    assert.equal(qCount?.n, 0, 'Promoting or adopting catalog candidates must not insert studio_questions');
    const jobsAfter = await countQueueJobs();
    assert.equal(jobsAfter, jobsBefore, 'Promoting or adopting catalog candidates must not enqueue paid studioPrep jobs');
    const [srcCount] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM sources`;
    assert.equal(srcCount?.n, 1, 'Active crawl sources table must remain untouched');

    // 7. Existing /api/admin/sources/:id parametric route still resolves alongside /api/admin/sources/catalog
    const existingDetail = await app.inject({
      method: 'GET',
      url: '/api/admin/sources/crawl-seed-guard',
      headers,
    });
    assert.equal(existingDetail.statusCode, 200);
    assert.equal(existingDetail.json().source?.id ?? existingDetail.json().id, 'crawl-seed-guard');
  } finally {
    globalThis.fetch = originalFetch;
    process.env.COLLECT_ENABLED = prevCollect;
    process.env.MODEL_CALLS_ENABLED = prevModels;
  }
});
