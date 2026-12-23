import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import Fastify from 'fastify';
import { tag } from './setup.ts';
import { CHIPSHOW_CRM_WIN_BASELINE, type GeoOutcomesPanel, type PublishedGeoOutcomeView } from '@aihot/contracts/studio-seo-geo';
import { config } from '@aihot/backend/config';
import { closeDb, sql } from '@aihot/backend/db';
import {
  CorruptedGeoOutcomesError, deletePublishedGeoOutcome, GEO_CITATIONS_SETTINGS_KEY, GEO_OUTCOMES_SETTINGS_KEY,
  getSeoGeoCommandBoard, listPublishedGeoOutcomes, recordAiCitationCheck, upsertPublishedGeoOutcome,
} from '@aihot/backend/studio/studio-seo-geo';
import { GEO_INQUIRIES_SETTINGS_KEY, recordQualifiedInquiryConfirmation } from '@aihot/backend/studio/studio-geo-outcomes';
import { registerAdminStudioSeoGeo } from '../apps/api/src/routes/admin-studio-seo-geo.ts';

after(closeDb);

const salesCheck = {windowStart:'2026-11-01', windowEnd:'2026-11-30',
  channelEventType:'sales_confirmed_crm_qualified', covered:true} as const;
const actor = 'test:geo-outcomes:' + tag();

async function seedDraft(id: string, opts: { version?: number; status?: 'draft' | 'in_review' | 'approved'; bodyEn?: string; titleEn?: string; metaEn?: string } = {}) {
  const doc = {
    title_en: opts.titleEn ?? 'Outdoor LED Billboard Sizing Guide for C-Slim Panels',
    title_zh: '户外 LED 广告牌尺寸指南（C-Slim）',
    body_en: opts.bodyEn ?? [
      'A standard 6 m x 3 m (18 sqm) commercial LED billboard built with C-Slim cabinets fits the <=30 sqm SMB sweet spot while keeping cabinet net weight separated from steel structure load.',
      'Request a cabinet layout CAD drawing and structural steel-load submittal pack before fabrication. US/EU local warehouse stock check is available for C-Slim series.',
      'Reference basis: SPEC_CATALOG_BOUND and EXTERNAL_AUTHORITY_REF (EN 12966).',
    ].join('\n\n'),
    meta_description_en: opts.metaEn ?? 'Sizing guide for 6 m x 3 m commercial LED billboards with C-Slim cabinet net weight, steel load, CAD layout hook, and US/EU local stock notes.',
    keyword_hypothesis: 'led billboard size guide',
    source: { url: 'https://www.chipshow.com/guides/billboard-sizing/', published_at: '2026-11-20' },
    evidence: [{ claim: 'SMB sizing', quote: '6 m x 3 m (18 sqm)' }],
    figures: [],
  };
  await sql`INSERT INTO sources(id, name, kind, enabled) VALUES(${id}, 'Test source', 'external', false)`;
  await sql`INSERT INTO articles(id, source_id, identity_key, url, title, discovered_at, timeline_at)
    VALUES(${id}, ${id}, ${id}, 'https://example.org/billboard', 'Billboard', now(), now())`;
  await sql`INSERT INTO studio_tasks(id, request, state, created_by)
    VALUES(${id}, ${sql.json({ editorial_plan: { existing_url: 'https://www.chipshow.com/billboard-guide/' } })}, 'received', ${actor})`;
  await sql`INSERT INTO studio_drafts(id, task_id, article_id, document, status, version, updated_by)
    VALUES(${id}, ${id}, ${id}, ${sql.json(doc)}, ${opts.status ?? 'approved'}, ${opts.version ?? 1}, ${actor})`;
}

async function cleanupFixture(ids: string[]) {
  for (const id of ids) {
    await sql`DELETE FROM studio_drafts WHERE id = ${id}`;
    await sql`DELETE FROM studio_tasks WHERE id = ${id}`;
    await sql`DELETE FROM articles WHERE id = ${id}`;
    await sql`DELETE FROM sources WHERE id = ${id}`;
  }
  await sql`DELETE FROM settings WHERE key IN (${GEO_OUTCOMES_SETTINGS_KEY}, ${GEO_CITATIONS_SETTINGS_KEY}, ${GEO_INQUIRIES_SETTINGS_KEY})`;
  await sql`DELETE FROM audit_log WHERE actor = ${actor} OR actor LIKE 'dev:%'`;
}

test('empty outcome registry stays honest (unmeasured / null) and exposes static CRM baseline', async () => {
  try {
    const empty = await listPublishedGeoOutcomes(sql);
    assert.deepEqual(empty.outcomes, []);
    assert.deepEqual(empty.summary, {
      googleOrganicClicksTotal:null, googleOrganicClicksByPage:{}, citationSampleCount:0,
      citationChecksByStatus:{cited:0, mentioned:0, absent:0},
      registeredCount: 0,
      versionDriftCount: 0,
      citationDistribution: { cited: 0, mentioned: 0, absent: 0, unmeasured: 0 },
      totalCitationChecks: 0,
      measuredInquiryPages: 0,
      unmeasuredInquiryPages: 0,
      qualifiedInquiriesTotal: null,
    });
    assert.ok(empty.crmBaseline);
    assert.equal(empty.crmBaseline.evidenceIdentity, 'FIRST_PARTY_MEASURED');
    assert.equal(empty.crmBaseline.asOf, '2026-11-24');
    assert.equal(empty.crmBaseline.wonDealsTotal, 1367);
    assert.equal(empty.crmBaseline.smbSweetSpotSharePct, 78.79);
    assert.equal(empty.crmBaseline.cadAndSizingShareOfSupportedWonPct, 80.19);
    assert.equal(empty.crmBaseline.localStockSharePct, 37.81);
    assert.deepEqual(empty.crmBaseline, CHIPSHOW_CRM_WIN_BASELINE);

    // Corrupted settings payload fails closed (409) naming the corrupted key and preserves raw stored JSON untouched.
    const corruptedPayload = { bad: true };
    await sql`INSERT INTO settings(key, value, updated_by) VALUES(${GEO_OUTCOMES_SETTINGS_KEY}, ${sql.json(corruptedPayload)}, ${actor})`;
    await assert.rejects(
      listPublishedGeoOutcomes(sql),
      (err: unknown) => err instanceof CorruptedGeoOutcomesError && err.statusCode === 409 && err.settingKey === GEO_OUTCOMES_SETTINGS_KEY && err.message.includes(GEO_OUTCOMES_SETTINGS_KEY),
    );
    const [preserved] = await sql<{ value: unknown }[]>`SELECT value FROM settings WHERE key = ${GEO_OUTCOMES_SETTINGS_KEY}`;
    assert.deepEqual(preserved?.value, corruptedPayload);
  } finally {
    await cleanupFixture([]);
  }
});

test('corrupted outcomes or citations arrays preserve valid historical records untouched and refuse overwrite', async t => {
  const id = 'geo-corrupt-' + tag();
  const app = Fastify();
  t.after(() => app.close());
  registerAdminStudioSeoGeo(app);
  const prevAdmin = config.devAdmin;
  t.after(() => { config.devAdmin = prevAdmin; });
  config.devAdmin = { displayName: 'Geo Corrupt QA' };

  try {
    await seedDraft(id, { version: 2, status: 'approved' });
    const created = await upsertPublishedGeoOutcome(sql, {
      draftId: id,
      draftVersion: 1,
      publishedUrl: 'https://www.chipshow.com/billboard-corrupt-guard/',
      site: 'global',
      publishedAt: '2026-11-24',
      cadHookEnabled: true,
      linkedSeries: ['C-Slim'],
    }, actor);

    // Inject mixed array (valid historical outcome + corrupted entry) into studio.geo_published_outcomes.
    const [beforeRow] = await sql<{ value: unknown[] }[]>`SELECT value FROM settings WHERE key = ${GEO_OUTCOMES_SETTINGS_KEY}`;
    const mixedOutcomes = [...beforeRow!.value, { id: 'broken-entry', draftId: id, publishedUrl: 'not-a-valid-url' }];
    await sql`UPDATE settings SET value = ${sql.json(mixedOutcomes as never)} WHERE key = ${GEO_OUTCOMES_SETTINGS_KEY}`;

    await assert.rejects(
      upsertPublishedGeoOutcome(sql, {
        draftId: id,
        draftVersion: 2,
        publishedUrl: 'https://www.chipshow.com/new-page-must-not-wipe-history/',
        site: 'global',
        publishedAt: '2026-11-25',
        cadHookEnabled: true,
        linkedSeries: ['C-Slim'],
      }, actor),
      (err: unknown) => err instanceof CorruptedGeoOutcomesError && err.statusCode === 409 && err.message.includes(GEO_OUTCOMES_SETTINGS_KEY),
    );
    await assert.rejects(
      deletePublishedGeoOutcome(sql, created.id, actor),
      (err: unknown) => err instanceof CorruptedGeoOutcomesError && err.statusCode === 409,
    );
    const httpRead = await app.inject('/api/admin/studio/seo-geo/outcomes');
    assert.equal(httpRead.statusCode, 409);
    assert.match(httpRead.json<{ detail: string }>().detail, new RegExp(GEO_OUTCOMES_SETTINGS_KEY.replace('.', '\\.')));

    const httpWrite = await app.inject({
      method: 'POST',
      url: '/api/admin/studio/seo-geo/outcomes',
      headers: { 'x-csrf-token': 'dev' },
      payload: {
        draftId: id,
        draftVersion: 2,
        publishedUrl: 'https://www.chipshow.com/should-not-overwrite/',
        site: 'global',
        publishedAt: '2026-11-25',
      },
    });
    assert.equal(httpWrite.statusCode, 409);

    // Verify original valid + corrupted raw payload is preserved byte-for-byte untouched!
    const [afterOutcomes] = await sql<{ value: unknown }[]>`SELECT value FROM settings WHERE key = ${GEO_OUTCOMES_SETTINGS_KEY}`;
    assert.deepEqual(afterOutcomes?.value, mixedOutcomes);

    // Restore valid outcomes, then corrupt studio.geo_citation_checks with mixed array.
    await sql`UPDATE settings SET value = ${sql.json(beforeRow!.value as never)} WHERE key = ${GEO_OUTCOMES_SETTINGS_KEY}`;
    await recordAiCitationCheck(sql, created.id, {
      platform: 'chatgpt',
      query: '6x3m billboard cabinet weight',
      status: 'cited', citedUrl: created.publishedUrl,
      checkedAt: '2026-11-24',
    }, actor);
    const [beforeCiteRow] = await sql<{ value: unknown[] }[]>`SELECT value FROM settings WHERE key = ${GEO_CITATIONS_SETTINGS_KEY}`;
    const mixedCitations = [...beforeCiteRow!.value, { id: 'bad-cite', outcomeId: created.id, platform: 'invalid_engine' }];
    await sql`UPDATE settings SET value = ${sql.json(mixedCitations as never)} WHERE key = ${GEO_CITATIONS_SETTINGS_KEY}`;

    await assert.rejects(
      recordAiCitationCheck(sql, created.id, {
        platform: 'perplexity',
        query: 'outdoor led billboard sizing',
        status: 'mentioned',
        checkedAt: '2026-11-25',
      }, actor),
      (err: unknown) => err instanceof CorruptedGeoOutcomesError && err.statusCode === 409 && err.settingKey === GEO_CITATIONS_SETTINGS_KEY && err.message.includes(GEO_CITATIONS_SETTINGS_KEY),
    );
    const [afterCiteRow] = await sql<{ value: unknown }[]>`SELECT value FROM settings WHERE key = ${GEO_CITATIONS_SETTINGS_KEY}`;
    assert.deepEqual(afterCiteRow?.value, mixedCitations, 'corrupted citations setting must remain untouched');
  } finally {
    await cleanupFixture([id]);
  }
});

test('upsert, version drift alert, citation snapshots, concurrent writes, and validation guardrails', async () => {
  const id = 'geo-draft-' + tag();
  try {
    await seedDraft(id, { version: 1, status: 'approved' });

    // Rejects non-Chipshow domains, missing draft, PII, and cross-brand terms.
    const baseInput = {
      draftId: id,
      draftVersion: 1,
      publishedUrl: 'https://www.chipshow.com/billboard-size-guide/',
      site: 'global' as const,
      publishedAt: '2026-11-24',
      whatsappShortcode: 'CS-WA-BB6098',
      cadHookEnabled: true,
      targetGeoTopicId: 'CS-GEO-041',
      linkedSeries: ['C-Slim'],
    };
    await assert.rejects(upsertPublishedGeoOutcome(sql, { ...baseInput, publishedUrl: 'https://example.org/guide' }, actor));
    await assert.rejects(upsertPublishedGeoOutcome(sql, { ...baseInput, publishedUrl: 'https://unishineled.com/guide' }, actor));
    await assert.rejects(upsertPublishedGeoOutcome(sql, { ...baseInput, draftId: 'missing-draft' }, actor), { statusCode: 400 });
    for (const badShortcode of ['buyer@acme.com', '+1 415 555 0123', 'Unishine-01', 'Hemao', 'AIHOT', '禾茂']) {
      await assert.rejects(upsertPublishedGeoOutcome(sql, { ...baseInput, whatsappShortcode: badShortcode }, actor), { statusCode: 400 });
    }

    await sql`UPDATE studio_tasks SET request=request||'{"writing":{"site":"unishineled.com"}}'::jsonb WHERE id=${id}`;
    await assert.rejects(upsertPublishedGeoOutcome(sql, baseInput, actor), { statusCode: 400 });
    await sql`UPDATE studio_tasks SET request=request-'writing' WHERE id=${id}`;

    // Register published URL for v1 approved draft.
    const created = await upsertPublishedGeoOutcome(sql, baseInput, actor);
    assert.equal(created.draftId, id);
    assert.equal(created.draftVersion, 1);
    assert.equal(created.latestApprovedDraftVersion, 1);
    assert.equal(created.needsRepublishSync, false);
    assert.equal(created.qualifiedInquiriesCount, null);
    assert.deepEqual(created.platformStatus, {
      chatgpt: 'unmeasured', perplexity: 'unmeasured', google_aio: 'unmeasured', gemini: 'unmeasured',
    });

    // Re-registering same (draftId, url without trailing slash) updates in place without duplicating.
    const updated = await upsertPublishedGeoOutcome(sql, {
      ...baseInput,
      publishedUrl: 'https://www.chipshow.com/billboard-size-guide',
      linkedSeries: ['C-Slim', 'C-Smart'],
    }, actor);
    assert.equal(updated.id, created.id);
    assert.deepEqual(updated.linkedSeries, ['C-Slim', 'C-Smart']);

    // Draft bumps to v2 in_review: not approved yet, so no drift alert.
    await sql`UPDATE studio_drafts SET version = 2, status = 'in_review' WHERE id = ${id}`;
    let panel = await listPublishedGeoOutcomes(sql);
    assert.equal(panel.outcomes.length, 1);
    assert.equal(panel.outcomes[0]!.needsRepublishSync, false);
    assert.equal(panel.outcomes[0]!.latestApprovedDraftVersion, null);

    // Draft v2 is approved: automatic version drift alert turns ON.
    await sql`UPDATE studio_drafts SET status = 'approved' WHERE id = ${id}`;
    panel = await listPublishedGeoOutcomes(sql);
    assert.equal(panel.outcomes[0]!.latestApprovedDraftVersion, 2);
    assert.equal(panel.outcomes[0]!.needsRepublishSync, true);
    assert.equal(panel.summary.versionDriftCount, 1);

    // Citation check validation: rejects PII, brand leaks, javascript URL, and unknown outcomeId.
    assert.equal(await recordAiCitationCheck(sql, 'missing-outcome', {
      platform: 'chatgpt', query: '6x3m outdoor billboard weight', status: 'cited', checkedAt: '2026-11-24',
    }, actor), null);
    await assert.rejects(recordAiCitationCheck(sql, created.id, {
      platform: 'chatgpt', query: 'contact buyer@example.com for quote', status: 'absent', checkedAt: '2026-11-24',
    }, actor), { statusCode: 400 });
    await assert.rejects(recordAiCitationCheck(sql, created.id, {
      platform: 'chatgpt', query: 'outdoor led billboard', status: 'cited', citedUrl: 'javascript:alert(1)', checkedAt: '2026-11-24',
    }, actor), { statusCode: 400 });

    // Record concurrent citation checks across platforms (verifies advisory lock prevents lost updates).
    await Promise.all([
      recordAiCitationCheck(sql, created.id, {
        platform: 'chatgpt', query: '6x3m outdoor led billboard cabinet weight', status: 'absent',
        competitorCited: 'daktronics.com', checkedAt: '2026-11-20',
      }, actor),
      recordAiCitationCheck(sql, created.id, {
        platform: 'perplexity', query: 'commercial outdoor led billboard sizing guide', status: 'mentioned',
        checkedAt: '2026-11-24', notes: 'Mentioned Chipshow sizing table on 2026-11-24',
      }, actor),
    ]);
    await recordQualifiedInquiryConfirmation(sql, created.id, {...salesCheck, confirmationId:'sales-a', count:2}, actor);
    const cited = await recordAiCitationCheck(sql, created.id, {
      platform: 'chatgpt', query: '6x3m outdoor led billboard cabinet weight', status: 'cited',
      citedUrl: 'https://www.chipshow.com/billboard-size-guide/', checkedAt: '2026-11-24T12:00:00Z',
    }, actor);
    assert.ok(cited);
    assert.equal(cited.citations.length, 3);
    assert.equal(cited.qualifiedInquiriesCount, 2);
    assert.deepEqual(cited.platformStatus, {
      chatgpt: 'cited', perplexity: 'mentioned', google_aio: 'unmeasured', gemini: 'unmeasured',
    });

    panel = await listPublishedGeoOutcomes(sql);
    assert.equal(panel.summary.totalCitationChecks, 3);
    assert.equal(panel.summary.measuredInquiryPages, 1);
    assert.equal(panel.summary.unmeasuredInquiryPages, 0);
    assert.equal(panel.summary.qualifiedInquiriesTotal, 2);
    assert.deepEqual(panel.summary.citationDistribution, { cited: 1, mentioned: 1, absent: 0, unmeasured: 2 });

    // Syncing registered draftVersion to v2 clears drift alert and preserves inquiry count.
    const synced = await upsertPublishedGeoOutcome(sql, { ...baseInput, id: created.id, draftVersion: 2 }, actor);
    assert.equal(synced.needsRepublishSync, false);
    assert.equal(synced.qualifiedInquiriesCount, 2);

    // Check settings storage keys and audit entries.
    const settingKeys = await sql<{ key: string }[]>`
      SELECT key FROM settings WHERE key IN (${GEO_OUTCOMES_SETTINGS_KEY}, ${GEO_CITATIONS_SETTINGS_KEY}) ORDER BY key`;
    assert.deepEqual(settingKeys.map(r => r.key), [GEO_CITATIONS_SETTINGS_KEY, GEO_OUTCOMES_SETTINGS_KEY]);
    const actions = await sql<{ action: string }[]>`SELECT action FROM audit_log WHERE actor = ${actor} ORDER BY id`;
    assert.ok(actions.some(r => r.action === 'studio.seo_geo.upsert_outcome'));
    assert.ok(actions.some(r => r.action === 'studio.seo_geo.record_citation'));

    // Delete cleans up outcome and its citation checks.
    assert.deepEqual(await deletePublishedGeoOutcome(sql, created.id, actor), { deleted: true, id: created.id });
    assert.equal(await deletePublishedGeoOutcome(sql, created.id, actor), null);
    assert.equal((await listPublishedGeoOutcomes(sql)).outcomes.length, 0);
  } finally {
    await cleanupFixture([id]);
  }
});

test('scoped board views (preflight & outcomes) and HTTP routes enforce auth, CSRF, and zero-leak kits', async t => {
  const id = 'geo-http-' + tag();
  const app = Fastify();
  t.after(() => app.close());
  registerAdminStudioSeoGeo(app);
  const prevAdmin = config.devAdmin;
  t.after(() => { config.devAdmin = prevAdmin; });

  try {
    await seedDraft(id, { version: 1, status: 'approved' });

    // Auth boundary: 401 when signed out.
    config.devAdmin = null;
    assert.equal((await app.inject('/api/admin/studio/seo-geo?view=outcomes')).statusCode, 401);
    assert.equal((await app.inject({ method: 'POST', url: '/api/admin/studio/seo-geo/outcomes', payload: {} })).statusCode, 401);

    // Signed in as dev operator; CSRF required on writes.
    config.devAdmin = { displayName: 'Geo QA Operator' };
    assert.equal((await app.inject({ method: 'POST', url: '/api/admin/studio/seo-geo/outcomes', payload: {} })).statusCode, 403);

    const headers = { 'x-csrf-token': 'dev' };

    // POST /outcomes validates & registers.
    const badRes = await app.inject({
      method: 'POST',
      url: '/api/admin/studio/seo-geo/outcomes',
      headers,
      payload: { draftId: id, draftVersion: 1, publishedUrl: 'https://competitor.example.org/p', site: 'global', publishedAt: '2026-11-24' },
    });
    assert.equal(badRes.statusCode, 400);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/admin/studio/seo-geo/outcomes',
      headers,
      payload: {
        draftId: id,
        draftVersion: 1,
        publishedUrl: 'https://www.chipshow.eu/outdoor-billboard-guide/',
        site: 'eu',
        publishedAt: '2026-11-24',
        whatsappShortcode: 'CS-EU-6098',
        cadHookEnabled: true,
        targetGeoTopicId: 'CS-GEO-041',
        linkedSeries: ['C-Slim'],
      },
    });
    assert.equal(createRes.statusCode, 200);
    const created = createRes.json<PublishedGeoOutcomeView>();
    assert.equal(created.site, 'eu');

    // POST /outcomes/:id/citation records check and returns 404 for unknown id.
    assert.equal((await app.inject({
      method: 'POST',
      url: '/api/admin/studio/seo-geo/outcomes/does-not-exist/citation',
      headers,
      payload: { platform: 'gemini', query: 'chipshow billboard sizing', status: 'cited', checkedAt: '2026-11-24' },
    })).statusCode, 404);

    const citeRes = await app.inject({
      method: 'POST',
      url: `/api/admin/studio/seo-geo/outcomes/${encodeURIComponent(created.id)}/citation`,
      headers,
      payload: {
        platform: 'google_aio',
        query: '6x3m commercial led billboard sizing',
        status: 'cited',
        citedUrl: 'https://www.chipshow.eu/outdoor-billboard-guide/',
        checkedAt: '2026-11-24',
      },
    });
    assert.equal(citeRes.statusCode, 200);
    assert.equal(citeRes.json<PublishedGeoOutcomeView>().platformStatus.google_aio, 'cited');

    const crm = await app.inject({
      method: 'POST', url: `/api/admin/studio/seo-geo/outcomes/${created.id}/inquiry-confirmation`, headers,
      payload: {...salesCheck, confirmationId:'sales-http', count:3},
    });
    assert.equal(crm.statusCode, 200, crm.body);

    // GET /outcomes direct endpoint & GET ?view=outcomes scoped view.
    const directRes = await app.inject('/api/admin/studio/seo-geo/outcomes');
    assert.equal(directRes.statusCode, 200);
    assert.equal(directRes.json<GeoOutcomesPanel>().outcomes.length, 1);

    const outcomesView = await getSeoGeoCommandBoard({ view: 'outcomes' });
    assert.ok('view' in outcomesView && outcomesView.view === 'outcomes');
    assert.ok(!('gscPanel' in outcomesView) && !('receiptLedger' in outcomesView) && !('draftAudits' in outcomesView));
    assert.equal(outcomesView.outcomesPanel?.summary.registeredCount, 1);
    assert.equal(outcomesView.outcomesPanel?.summary.qualifiedInquiriesTotal, 3);
    assert.equal(outcomesView.outcomesSummary?.registeredCount, 1);
    assert.equal(outcomesView.draftOptions.length, 1);

    // GET ?view=preflight&draftId=<id> attaches scoped conversionReadiness, llmsTxtEntry, cadConversionCalloutEn, d6ComplianceSummary.
    const preflightRes = await app.inject(`/api/admin/studio/seo-geo?view=preflight&draftId=${encodeURIComponent(id)}`);
    assert.equal(preflightRes.statusCode, 200);
    const preflight = preflightRes.json<{view:string; conversionReadiness:{passedCount:number;scorePct:number}; d6ComplianceSummary:{schemaSpec:string;valid5Tier:boolean};
      llmsTxtEntry:string; cadConversionCalloutEn:string}>();
    assert.equal(preflight.view, 'preflight');
    assert.equal(preflight.conversionReadiness.passedCount, 4);
    assert.equal(preflight.conversionReadiness.scorePct, 100);
    assert.equal(preflight.d6ComplianceSummary.schemaSpec, 'SCHEMA-SPEC-v1.0');
    assert.equal(preflight.d6ComplianceSummary.valid5Tier, true);
    assert.ok(preflight.llmsTxtEntry.includes('https://www.chipshow.eu/outdoor-billboard-guide/'));
    assert.ok(preflight.llmsTxtEntry.includes('CS-GEO-041'));
    assert.ok(preflight.cadConversionCalloutEn.includes('CS-EU-6098'));
    assert.ok(preflight.cadConversionCalloutEn.includes('C-Slim'));
    assert.doesNotMatch(preflight.llmsTxtEntry + '\n' + preflight.cadConversionCalloutEn, /[\u3400-\u9fff]|aihot|unishine|hemao|禾茂/i);
    assert.ok(!('receiptLedger' in preflight) && !('gscPanel' in preflight) && !('outcomesPanel' in preflight));

    // DELETE /outcomes/:id removes probe cleanly.
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/studio/seo-geo/outcomes/${encodeURIComponent(created.id)}`,
      headers,
    });
    assert.equal(delRes.statusCode, 200);
    assert.deepEqual(delRes.json(), { deleted: true, id: created.id });
  } finally {
    await cleanupFixture([id]);
  }
});

test('upsert validates draftVersion and site-host alignment, and citation checks deduplicate concurrently by stable ID and tuple', async t => {
  const idA = 'geo-dedupe-a-' + tag();
  const idB = 'geo-dedupe-b-' + tag();
  const app = Fastify();
  t.after(() => app.close());
  registerAdminStudioSeoGeo(app);
  const prevAdmin = config.devAdmin;
  t.after(() => { config.devAdmin = prevAdmin; });
  config.devAdmin = { displayName: 'Geo Dedupe QA' };

  try {
    await seedDraft(idA, { version: 2, status: 'approved' });
    await seedDraft(idB, { version: 1, status: 'approved' });

    // Reject future draftVersion (> draft.version) and mismatched site vs host.
    await assert.rejects(upsertPublishedGeoOutcome(sql, {
      draftId: idA,
      draftVersion: 3,
      publishedUrl: 'https://www.chipshow.com/future-version/',
      site: 'global',
      publishedAt: '2026-11-24',
    }, actor), { statusCode: 400 });
    await assert.rejects(upsertPublishedGeoOutcome(sql, {
      draftId: idA,
      draftVersion: 1,
      publishedUrl: 'https://www.chipshow.eu/wrong-site-code/',
      site: 'us',
      publishedAt: '2026-11-24',
    }, actor), { statusCode: 400 });

    // Historical draftVersion (1 <= 2) with matching site succeeds.
    const outcomeA = await upsertPublishedGeoOutcome(sql, {
      draftId: idA,
      draftVersion: 1,
      publishedUrl: 'https://www.chipshow.com/billboard-dedupe-a/',
      site: 'global',
      publishedAt: '2026-11-24',
    }, actor);
    const outcomeB = await upsertPublishedGeoOutcome(sql, {
      draftId: idB,
      draftVersion: 1,
      publishedUrl: 'https://www.chipshowledusa.com/billboard-dedupe-b/',
      site: 'us',
      publishedAt: '2026-11-24',
    }, actor);

    // 1. Concurrent identical citation submissions without explicit ID must deduplicate to a single snapshot.
    const [r1, r2] = await Promise.all([
      recordAiCitationCheck(sql, outcomeA.id, {
        platform: 'chatgpt',
        query: '  6x3m outdoor LED billboard cabinet weight  ',
        status: 'cited',
        citedUrl: 'https://www.chipshow.com/billboard-dedupe-a/',
        checkedAt: '2026-11-24',
        notes: 'first attempt',
      }, actor),
      recordAiCitationCheck(sql, outcomeA.id, {
        platform: 'chatgpt',
        query: '6x3m   outdoor led billboard cabinet weight',
        status: 'cited',
        citedUrl: 'https://www.chipshow.com/billboard-dedupe-a/',
        checkedAt: '2026-11-24',
        notes: 'retry attempt',
      }, actor),
    ]);
    assert.ok(r1 && r2);
    let panel = await listPublishedGeoOutcomes(sql);
    let viewA = panel.outcomes.find(o => o.id === outcomeA.id)!;
    assert.equal(viewA.citations.length, 1, 'concurrent duplicate tuple submissions must store exactly one snapshot');

    // 2. Explicit stable ID updates in place even when status/notes change, and cannot hijack another outcome.
    const firstExplicit = await recordAiCitationCheck(sql, outcomeA.id, {
      id: 'obs-perplexity-20261124',
      platform: 'perplexity',
      query: 'commercial outdoor billboard sizing',
      status: 'mentioned',
      checkedAt: '2026-11-24',
      notes: 'initial observation',
    }, actor);
    const updatedExplicit = await recordAiCitationCheck(sql, outcomeA.id, {
      id: 'obs-perplexity-20261124',
      platform: 'perplexity',
      query: 'commercial outdoor billboard sizing',
      status: 'cited',
      citedUrl: 'https://www.chipshow.com/billboard-dedupe-a/',
      checkedAt: '2026-11-24',
      notes: 'updated observation',
    }, actor);
    assert.equal(firstExplicit!.citations.length, 2);
    assert.equal(updatedExplicit!.citations.length, 2, 'matching explicit id must update in place without duplicating');
    const storedObs = updatedExplicit!.citations.find(c => c.id === 'obs-perplexity-20261124');
    assert.equal(storedObs?.status, 'cited');
    assert.equal(storedObs?.notes, 'updated observation');

    await assert.rejects(recordAiCitationCheck(sql, outcomeB.id, {
      id: 'obs-perplexity-20261124',
      platform: 'perplexity',
      query: 'cross outcome collision',
      status: 'absent',
      checkedAt: '2026-11-24',
    }, actor), { code: 'conflict' });

    // 3. HTTP retries carrying the same Idempotency-Key header deduplicate concurrently.
    const headers = { 'x-csrf-token': 'dev', 'idempotency-key': 'adm-cite-retry-0001' };
    const httpPayload = {
      platform: 'gemini',
      query: 'outdoor led billboard wind load',
      status: 'mentioned',
      checkedAt: '2026-11-24',
    };
    const [http1, http2] = await Promise.all([
      app.inject({ method: 'POST', url: `/api/admin/studio/seo-geo/outcomes/${encodeURIComponent(outcomeA.id)}/citation`, headers, payload: httpPayload }),
      app.inject({ method: 'POST', url: `/api/admin/studio/seo-geo/outcomes/${encodeURIComponent(outcomeA.id)}/citation`, headers, payload: httpPayload }),
    ]);
    assert.equal(http1.statusCode, 200);
    assert.equal(http2.statusCode, 200);
    panel = await listPublishedGeoOutcomes(sql);
    viewA = panel.outcomes.find(o => o.id === outcomeA.id)!;
    assert.equal(viewA.citations.length, 3, 'concurrent HTTP retries with same Idempotency-Key must store only one snapshot');

    // 4. Replaying an older Idempotency-Key must NOT regress a newer qualifiedInquiriesCount or add duplicate audit rows.
    const replayKey = `adm-replay-inq-${tag()}`;
    await recordAiCitationCheck(sql, outcomeA.id, {
      platform: 'chatgpt',
      query: 'oregon convention center led wall power sheet',
      status: 'mentioned',
      checkedAt: '2026-11-24',
    }, actor, { idempotencyKey: replayKey });
    await recordAiCitationCheck(sql, outcomeA.id, {
      platform: 'perplexity',
      query: 'oregon convention center led wall power sheet',
      status: 'cited', citedUrl: outcomeA.publishedUrl,
      checkedAt: '2026-11-24',
    }, actor, { idempotencyKey: `adm-newer-inq-${tag()}` });
    await recordQualifiedInquiryConfirmation(sql, outcomeA.id, {...salesCheck, confirmationId:'sales-auditBeforeReplay', count:4}, actor);
    const [{ n: auditBeforeReplay }] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log WHERE actor = ${actor} AND action = 'studio.seo_geo.record_citation'`;
    const replayed = await recordAiCitationCheck(sql, outcomeA.id, {
      platform: 'chatgpt',
      query: 'oregon convention center led wall power sheet',
      status: 'mentioned',
      checkedAt: '2026-11-24',
    }, actor, { idempotencyKey: replayKey });
    const [{ n: auditAfterReplay }] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log WHERE actor = ${actor} AND action = 'studio.seo_geo.record_citation'`;
    assert.equal(replayed?.qualifiedInquiriesCount, 4, 'replaying older Idempotency-Key must not regress newer inquiry count');
    assert.equal(auditAfterReplay, auditBeforeReplay, 'replaying already-processed Idempotency-Key must not append duplicate audit log');

    // 5. Replaying a second Idempotency-Key that previously matched via tuple-dedupe must also short-circuit via seenKeys.
    const secondTupleKey = `adm-tuple-second-${tag()}`;
    await recordAiCitationCheck(sql, outcomeA.id, {
      platform: 'chatgpt',
      query: 'oregon convention center led wall power sheet',
      status: 'mentioned',
      checkedAt: '2026-11-24',
    }, actor, { idempotencyKey: secondTupleKey });
    await recordAiCitationCheck(sql, outcomeA.id, {
      platform: 'google_aio',
      query: 'oregon convention center led wall power sheet',
      status: 'cited', citedUrl: outcomeA.publishedUrl,
      checkedAt: '2026-11-24',
    }, actor, { idempotencyKey: `adm-newer-inq2-${tag()}` });
    await recordQualifiedInquiryConfirmation(sql, outcomeA.id, {...salesCheck, confirmationId:'sales-auditBeforeSecondReplay', count:3}, actor);
    const [{ n: auditBeforeSecondReplay }] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log WHERE actor = ${actor} AND action = 'studio.seo_geo.record_citation'`;
    const replayedSecond = await recordAiCitationCheck(sql, outcomeA.id, {
      platform: 'chatgpt',
      query: 'oregon convention center led wall power sheet',
      status: 'mentioned',
      checkedAt: '2026-11-24',
    }, actor, { idempotencyKey: secondTupleKey });
    const [{ n: auditAfterSecondReplay }] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log WHERE actor = ${actor} AND action = 'studio.seo_geo.record_citation'`;
    assert.equal(replayedSecond?.qualifiedInquiriesCount, 7, 'replaying tuple-deduped second Idempotency-Key must not regress newer inquiry count');
    assert.equal(auditAfterSecondReplay, auditBeforeSecondReplay, 'replaying tuple-deduped second Idempotency-Key must not append duplicate audit log');

    // 6. Explicit observation id paired with an already-seen Idempotency-Key must also short-circuit without inquiry regression.
    const expKey1 = `adm-exp-1-${tag()}`;
    const expKey2 = `adm-exp-2-${tag()}`;
    await recordAiCitationCheck(sql, outcomeA.id, {
      id: 'obs-explicit-replay',
      platform: 'perplexity',
      query: 'oregon led wall electrical specs',
      status: 'mentioned',
      checkedAt: '2026-11-24',
    }, actor, { idempotencyKey: expKey1 });
    await recordAiCitationCheck(sql, outcomeA.id, {
      id: 'obs-explicit-replay',
      platform: 'perplexity',
      query: 'oregon led wall electrical specs',
      status: 'cited', citedUrl: outcomeA.publishedUrl,
      checkedAt: '2026-11-24',
    }, actor, { idempotencyKey: expKey2 });
    await recordQualifiedInquiryConfirmation(sql, outcomeA.id, {...salesCheck, confirmationId:'sales-auditBeforeExpReplay', count:3}, actor);
    const [{ n: auditBeforeExpReplay }] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log WHERE actor = ${actor} AND action = 'studio.seo_geo.record_citation'`;
    const replayedExp = await recordAiCitationCheck(sql, outcomeA.id, {
      id: 'obs-explicit-replay',
      platform: 'perplexity',
      query: 'oregon led wall electrical specs',
      status: 'mentioned',
      checkedAt: '2026-11-24',
    }, actor, { idempotencyKey: expKey1 });
    const [{ n: auditAfterExpReplay }] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log WHERE actor = ${actor} AND action = 'studio.seo_geo.record_citation'`;
    assert.equal(replayedExp?.qualifiedInquiriesCount, 10, 'replaying explicit-id request with same Idempotency-Key must not regress inquiry count');
    assert.equal(auditAfterExpReplay, auditBeforeExpReplay, 'replaying explicit-id request with same Idempotency-Key must not append duplicate audit log');
  } finally {
    await cleanupFixture([idA, idB]);
  }
});
