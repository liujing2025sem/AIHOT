import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import Fastify from 'fastify';
import { unzipSync, strFromU8, zipSync, strToU8 } from 'fflate';
import { CHIPSHOW_SITES } from '@aihot/contracts/chipshow-sites';
import {
  citationRadarResponse, channelRegistryResponse, auditRemediationResponse, rewritePreviewResponse,
} from '@aihot/contracts/geo-v5';
import postgres from 'postgres';
import { sql, closeDb } from '@aihot/backend/db';
import { config } from '@aihot/backend/config';
import { studioDeliveryCapabilities } from '@aihot/backend/studio/studio-delivery';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { assertCollectEnabled } from '@aihot/backend/sources/valve';
import { configWrite, runWrite, type Audit } from '@aihot/contracts/geo-v4';
import {
  GeoProblem,
  withSiteTx,
  readSiteState,
  saveRun,
  saveAudit,
  updateConfig,
  setBaseline,
} from '@aihot/backend/studio/geo-v4-store';
import { createAudit, overview, readRun } from '@aihot/backend/studio/geo-v4-service';
import { extractPageFacts } from '@aihot/backend/studio/geo-site-audit-18';
import { captureAuditPage } from '@aihot/backend/studio/live-url-sentinel';
import { registerGeoV4 } from '../apps/api/src/routes/admin-studio-seo-geo.ts';

const app = Fastify(),
  base = '/api/admin/studio/seo-geo/v4/global',
  headers = { 'x-csrf-token': 'dev' };
const actor = '集成验收',
  asOf = '2026-12-10T08:00:00Z';
const previousAdmin = config.devAdmin,
  previousCollect = process.env.COLLECT_ENABLED;
before(async () => {
  config.devAdmin = { displayName: actor };
  process.env.COLLECT_ENABLED = 'false';
  registerGeoV4(app);
  await app.ready();
});
after(async () => {
  config.devAdmin = previousAdmin;
  if (previousCollect === undefined) delete process.env.COLLECT_ENABLED;
  else process.env.COLLECT_ENABLED = previousCollect;
  await app.close();
  await closeDb();
});
beforeEach(async () => {
  await sql`DELETE FROM settings WHERE key LIKE 'studio.geo.v4.%'`;
});
const configInput = () =>
  configWrite.parse({
    requestId: randomUUID(),
    expectedRevision: 0,
    plan: { version: 1, cadenceDays: 14, concepts: [], engines: [], targets: [] },
    brand: { aliases: ['Chipshow'], narratives: [], competitors: [] },
  });
const setup = () => updateConfig(sql, 'global', configInput(), actor, asOf);
function sample(i: number) {
  return runWrite.parse({
    requestId: randomUUID(),
    planVersion: 1,
    windowStart: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
    windowEnd: new Date(Date.UTC(2026, 0, i + 2)).toISOString(),
    answers: [],
  });
}
function audit(): Audit {
  return {
    schemaVersion: 1,
    id: randomUUID(),
    site: 'global',
    createdAt: asOf,
    observedAt: asOf,
    targetUrl: 'https://www.chipshow.com/',
    pageKind: 'INDEX',
    origin: 'PASTED_HTML',
    facts: extractPageFacts('<title>Chipshow</title><main><h1>Chipshow</h1><p>Industrial displays</p></main>'),
    evidence: {},
    capture: null,
  };
}
const state = () => sql.begin('read only', (tx) => readSiteState(tx, 'global'));
const reportPlan = () => {
  const config = configInput();
  config.plan.engines = ['google_aio','chatgpt','gemini'];
  config.plan.cadenceDays = 7;
  config.plan.concepts = Array.from({ length: 100 }, (_, i) => ({
    conceptId: 'q' + i, topic: 'Buyer topic ' + (i % 10), prompt: (i < 60 ? 'Which panel fits' : 'Does Chipshow fit') + ' venue ' + i + '?',
    track: i < 60 ? 'NC' : 'BC', rankEligible: i < 60, factIds: [],
  }));
  return config;
};
const reportInput = (file: Buffer, format: string) => ({
  identity: { workspaceId: 255, workspace: 'Chipshow Global LED Display', brand: 'Chipshow', domain: 'chipshow.com',
    market: 'global', samplingMarket: 'US' },
  requestId: randomUUID(), sourceBatchId: 'fixture-255', planVersion: 1, status: 'READY',
  windowStart: '2026-01-01T00:00:00Z', windowEnd: '2026-01-08T00:00:00Z',
  sampling: { market: 'US', language: 'en', round: 1, versions: { google_aio: 'A', chatgpt: 'B', gemini: 'C' } },
  scores: { FI: 0, LO: 72, OV: null, WS: null, SI: null, total: null },
  audit: [{ ruleId: 'D7', title: 'Vendor finding', result: 'Review' }],
  file: file.toString('base64'), format,
});
const geoPost = (path: string, payload: object, root = base) => app.inject({ method: 'POST', url: root + path, headers, payload });

test('workspace 255 reconciles all 300 slots, previews without writing and replays without changing the baseline', async () => {
  await updateConfig(sql, 'global', reportPlan(), actor, asOf);
  const template = await app.inject(base + '/reports/template?format=json');
  assert.equal(template.statusCode, 200);
  const rows = template.json();
  assert.equal(rows.length, 300);
  for (const row of rows) Object.assign(row, {
    status: 'OK', observedAt: '2026-01-03T01:00:00Z', text: row.engineId === 'chatgpt' ? 'Chipshow panel.' : 'Other panels.',
    recommendation: row.track === 'BC' ? (row.engineId === 'chatgpt' ? 'YES' : 'NO') : '',
  });
  Object.assign(rows[299], { status: 'FAILED', observedAt: '', text: '', recommendation: '' });
  rows[1].links = ['https://example.org/specs'];
  rows[1].engineId = 'ChatGPT';
  const input = reportInput(Buffer.from(JSON.stringify(rows)), 'json');
  const preview = await geoPost('/reports/preview', input);
  assert.equal(preview.statusCode, 200, preview.body);
  const details = preview.json();
  assert.deepEqual([details.planned,details.observed,details.failed,details.missing,details.nc,details.bc], [300,299,1,0,180,119]);
  assert.deepEqual(details.links, rows[1].links);
  assert.equal(details.linkedCitations, 0);
  assert.equal(details.blocked, null);
  assert.equal((await state()).runs.length, 0);
  assert.equal((await geoPost('/reports/commit', input, base.replace('global','us'))).statusCode, 422);
  assert.equal((await geoPost('/reports/commit', { ...input, status: 'SCORING' })).statusCode, 422);
  const old = await state();
  assert.equal(old.index.revision, 0);
  const result = await geoPost('/reports/commit', input);
  assert.equal(result.statusCode, 200, result.body);
  assert.equal(result.json().replayed, false);
  assert.equal((await geoPost('/reports/commit', input)).json().replayed, true);
  assert.equal((await geoPost('/reports/commit', { ...input, scores: { ...input.scores, FI: 1 } })).statusCode, 409);
  const { runs, index, audits } = await state();
  assert.equal(runs.length, 1);
  assert.equal(audits.length, 0);
  assert.equal(index.baseline, null);
  assert.equal(runs[0].report?.scores?.FI, 0);
  assert.equal(runs[0].report?.audit?.[0].ruleId, 'D7');
  assert.equal(runs[0].input.answers[1].citations.length, 0);
  assert.deepEqual(runs[0].input.answers[1].links, ['https://example.org/specs']);
  const board = await overview(sql, 'global', asOf);
  const chat = board.breakdown.find(r => r.group === '引擎' && r.label === 'chatgpt')!;
  assert.deepEqual([chat.mentions, chat.nc, chat.recommended, chat.evaluated], [60,60,40,40]);
  assert.equal(board.schedule.dueAt, '2026-01-15T00:00:00.000Z');
  assert.equal(board.flow.scores.FI.numerator, 60);
  assert.equal(board.flow.scores.FI.denominator, 180);
  for (const format of ['csv','xlsx']) {
    const exported = await app.inject(base + '/export?runId=' + input.requestId + '&format=' + format + '&datasets=answers&engineId=chatgpt');
    assert.equal(exported.statusCode, 200);
    const text = format === 'csv' ? exported.body : strFromU8(unzipSync(exported.rawPayload)['xl/worksheets/sheet1.xml']);
    assert.match(text, /fixture-255/);
    assert.match(text, /unverifiedLinks/);
    assert.match(text, /example\.org\/specs/);
    assert.equal(text.match(/Chipshow panel\./g)?.length, 100);
    assert.doesNotMatch(text, /Other panels/);
  }
  assert.equal((await app.inject(base + '/export?engineId=chatgpt&datasets=scores')).statusCode, 422);
  assert.equal((await app.inject(base + '/copilot?runId=' + input.requestId + '&intent=why')).json().cards[0].evidence, '60 / 180');
  assert.equal((await app.inject(base.replace('global','eu') + '/copilot?runId=' + input.requestId)).statusCode, 404);
  assert.equal((await state()).index.revision, 1);
});

test('a raw-link export from the original reader can replay alongside new evidence without rewriting history', async () => {
  const plan = reportPlan();
  plan.plan.concepts.length = 1;
  plan.plan.engines = ['gemini'];
  await updateConfig(sql, 'global', plan, actor, asOf);
  const [row] = (await app.inject(base + '/reports/template?format=json')).json();
  const text = 'Compare ingress protection.', observedAt = '2026-01-03T01:00:00Z';
  const bytes = Buffer.from(JSON.stringify([{ ...row, text, observedAt, status: 'OK', links: ['https://example.org/details'] }]));
  const payload = reportInput(bytes, 'json');
  const { requestId, planVersion, windowStart, windowEnd, sourceBatchId } = payload;
  const sampling = { ...payload.sampling, versions: { gemini: 'C' } };
  const original = runWrite.parse({ requestId, planVersion, windowStart, windowEnd, sampling,
    answers: [{ conceptId: 'q0', engineId: 'gemini', text, observedAt }] });
  // Original reports retained the file digest but only persisted verified citations per answer.
  await saveRun(sql, 'global', original, actor, asOf, {
    workspaceId: 255, sourceSha256: createHash('sha256').update(bytes).digest('hex'), sourceBatchId, failures: [],
  });
  const v1 = { ...payload, sampling, scores: undefined, audit: undefined };
  assert.equal((await geoPost('/reports/preview', v1)).json().replayed, true);
  assert.equal((await geoPost('/reports/commit', v1)).json().replayed, true);
  const modified = Buffer.from(bytes.toString().replace('/details', '/other')).toString('base64');
  assert.equal((await geoPost('/reports/commit', { ...v1, file: modified })).statusCode, 409);
  const v2 = { ...v1, requestId: randomUUID(), supersedesRunId: requestId };
  const result = await geoPost('/reports/commit', v2);
  assert.equal(result.statusCode, 200, result.body);
  const { runs, index } = await state();
  assert.deepEqual(runs.map(r => r.schemaVersion), [2, 1]);
  assert.deepEqual(runs[1].input, original);
  assert.deepEqual(runs[0].input.answers[0].links, ['https://example.org/details']);
  assert.equal((await geoPost('/reports/commit', v1)).json().replayed, true);
  assert.equal((await state()).index.revision, index.revision);
  await sql`UPDATE settings SET value=jsonb_set(value, '{schemaVersion}', '3')
    WHERE key = ${'studio.geo.v4.run.global.' + v2.requestId}`;
  assert.equal((await app.inject(base + '/overview')).json().newer, true);
});

test('spreadsheet previews accept the plan template, reject formulas and macros, and do not manufacture answers', async () => {
  await updateConfig(sql, 'global', reportPlan(), actor, asOf);
  for (const format of ['csv','xlsx']) {
    const file = (await app.inject(base + '/reports/template?format=' + format)).rawPayload;
    const input = reportInput(file, format);
    const empty = await geoPost('/reports/preview', input);
    assert.equal(empty.statusCode, 200, empty.body);
    assert.equal(empty.json().missing, 300);
    assert.match(empty.json().blocked, /原答/);
    const fill = (text: string) => format === 'csv'
      ? text.replace('MISSING,,,', 'OK,2026-01-02T12:00:00Z,"Chipshow, panel",')
      : text.replace('MISSING', 'OK').replace(/(<t xml:space="preserve">OK<\/t>.*?<t xml:space="preserve">)(<\/t>.*?<t xml:space="preserve">)/,
        '$12026-01-02T12:00:00Z$2Chipshow, panel');
    const sheet = 'xl/worksheets/sheet1.xml';
    const change = (value: string) => {
      if (format === 'csv') return Buffer.from(fill(file.toString())).toString('base64');
      const parts = unzipSync(file);
      parts[sheet] = strToU8(fill(strFromU8(parts[sheet])).replace('</sheetData>', value + '</sheetData>'));
      return Buffer.from(zipSync(parts)).toString('base64');
    };
    const one = await geoPost('/reports/preview', { ...input, file: change('') });
    assert.equal(one.statusCode, 200, one.body);
    assert.equal(one.json().sample[0].text, 'Chipshow, panel');
    assert.equal(one.json().missing, 299);
    if (format === 'xlsx') {
      assert.equal((await geoPost('/reports/preview', { ...input, file: change('<f>1+1</f>') })).statusCode, 422);
      const macro = zipSync({ ...unzipSync(file), 'xl/vbaProject.bin': new Uint8Array(4) });
      assert.equal((await geoPost('/reports/preview', reportInput(Buffer.from(macro), format))).statusCode, 422);
    }
  }
  assert.equal((await state()).runs.length, 0);
});

test('one answer has the same brand status across the board and radar, with a separate gap per page', async () => {
  const config = configInput();
  config.brand.aliases.push('Chip Show');
  config.brand.competitors.push({ name: 'Rival', aliases: [], domains: ['rival.test'] });
  const questions = ['name', 'link', 'label', 'host'];
  config.plan.concepts = questions.map(conceptId => ({
    conceptId, topic: conceptId, prompt: 'How to compare panels by ' + conceptId + '?',
    track: 'NC', rankEligible: false, factIds: [],
  }));
  config.plan.engines = ['gemini'];
  const [a, b] = ['https://www.chipshow.com/guide-a/', 'https://www.chipshow.com/guide-b/'] as const;
  config.plan.targets = [a, b].map(url => ({ conceptId: 'label', url }));
  await updateConfig(sql, 'global', config, actor, asOf);
  const input = sample(0);
  const body = ['Chip Show is listed.', 'See ' + a, '[Chipshow](' + a + ')', 'Source: chipshow.com/specs'];
  input.answers = questions.map((conceptId, i) => ({
    conceptId, engineId: 'gemini', text: body[i]!, observedAt: input.windowStart, rank: 'NONE', claims: [],
    citations: [{ url: conceptId === 'label' ? a + '?utm_source=answer#specs' :
      conceptId === 'link' ? 'https://www.rival.test/spec' : 'https://rival.test/spec', factId: 'spec', quote: 'Test evidence' }],
  }));
  const saved = await saveRun(sql, 'global', input, actor, asOf);
  const board = await overview(sql, 'global', asOf);
  assert.equal(board.breakdown.find(row => row.group === '引擎')!.mentions, 2);
  assert.deepEqual(board.opportunities.filter(row => row.conceptId === 'label').map(row => row.target), [b]);
  assert.deepEqual(board.breakdown.filter(row => row.group === '引用来源').map(r => [r.label, r.observed]),
    [['rival.test', 3], ['chipshow.com', 1]]);
  const radar = citationRadarResponse.parse((await app.inject(base + '/runs/' + saved.id + '/citation-radar')).json());
  assert.deepEqual(radar.gapPrompts.map(row => row.conceptId).sort(), ['host', 'link']);
  assert.equal(radar.brandCoverage?.mentions, 2);
  assert.deepEqual(radar.brandCoverage?.linkOnly, []);
  assert.deepEqual(radar.unverifiedSiteLinks, []);
  assert.equal(radar.ncAnswers, 4);
});

test('citation radar keeps unverified answers.links separate from structured citations, mentions, rival stats and brief', async () => {
  const config = configInput();
  config.brand.competitors.push({ name: 'Rival', aliases: [], domains: ['rival.test'] });
  config.plan.engines = ['gemini'];
  config.plan.concepts = [
    { conceptId: 'cited-both', topic: 'fit', prompt: 'How to size panels for a standard frame?', track: 'NC', rankEligible: false, factIds: [] },
    { conceptId: 'links-only', topic: 'power', prompt: 'How to plan outdoor breaker loads?', track: 'NC', rankEligible: false, factIds: [] },
    { conceptId: 'rival-link', topic: 'heat', prompt: 'How to manage cabinet cooling?', track: 'NC', rankEligible: false, factIds: [] },
  ];
  await updateConfig(sql, 'global', config, actor, asOf);
  const input = sample(0);
  const ourPage = 'https://www.chipshow.com/guide-a/';
  input.answers = [
    {
      conceptId: 'cited-both', engineId: 'gemini', observedAt: input.windowStart, rank: 'NONE', claims: [],
      text: 'Compare cabinet framing tolerances.',
      citations: [{ url: ourPage, factId: 'PM-F01', quote: '640 x 480 mm' }],
      links: [ourPage, ourPage + '?utm_source=dup'],
    },
    {
      conceptId: 'links-only', engineId: 'gemini', observedAt: input.windowStart, rank: 'NONE', claims: [],
      text: 'Check dedicated breaker sizing.',
      citations: [],
      links: [ourPage, ourPage + '?utm_source=ai', 'https://chipshow.eu/engineering/'],
    },
    {
      conceptId: 'rival-link', engineId: 'gemini', observedAt: input.windowStart, rank: 'NONE', claims: [],
      text: 'Check thermal headroom in sealed frames.',
      citations: [{ url: 'https://rival.test/thermal', factId: 'R-1', quote: 'Rival thermal note' }],
      links: [ourPage],
    },
  ];
  const saved = await saveRun(sql, 'global', input, actor, asOf);
  const radar = citationRadarResponse.parse((await app.inject(base + '/runs/' + saved.id + '/citation-radar')).json());
  assert.equal(radar.ncAnswers, 3);
  assert.equal(radar.totalCitations, 2);
  assert.deepEqual(radar.firstPartyBySite, { global: 1, us: 0, eu: 0 });
  assert.deepEqual(radar.competitorCitations, [{ name: 'Rival', count: 1, urls: ['https://rival.test/thermal'] }]);
  assert.deepEqual(radar.brandCoverage, {
    mentions: 0,
    linkOnly: [{ conceptId: 'cited-both', engineId: 'gemini', prompt: 'How to size panels for a standard frame?' }],
  });
  assert.deepEqual(radar.unverifiedSiteLinks, [
    { conceptId: 'links-only', engineId: 'gemini', prompt: 'How to plan outdoor breaker loads?', urls: [ourPage] },
    { conceptId: 'rival-link', engineId: 'gemini', prompt: 'How to manage cabinet cooling?', urls: [ourPage] },
  ]);
  assert.deepEqual(radar.gapPrompts, [{
    conceptId: 'rival-link', engineId: 'gemini', prompt: 'How to manage cabinet cooling?', competitors: ['Rival'],
  }]);
  assert.ok(!radar.markdownBrief.includes('How to plan outdoor breaker loads?'));
  assert.ok(radar.markdownBrief.includes('How to size panels for a standard frame?'));
});

test('report errors are atomic, retain preview on overflow and do not echo sensitive cells', async () => {
  await updateConfig(sql, 'global', reportPlan(), actor, asOf);
  const rows = (await app.inject(base + '/reports/template?format=json')).json();
  const first = { ...rows[0], observedAt: '2026-01-02T12:00:00Z', status: 'OK', text: 'Visible answer' };
  for (const bad of [[first, first], [{ ...first, other: 0 }], [{ ...first, prompt: 'Different?' }],
    [{ ...first, observedAt: '2026-02-01T00:00:00Z' }], [{ ...first, domain: 'chipshow.eu' }],
    [{ ...first, text: 'person@example.org' }], [{ ...first, links: ['https://example.org/?token=secret'] }]]) {
    const response = await geoPost('/reports/commit', reportInput(Buffer.from(JSON.stringify(bad)), 'json'));
    assert.equal(response.statusCode, 422, response.body);
    assert.doesNotMatch(response.body, /person@example|secret/);
  }
  const large = reportInput(Buffer.from(JSON.stringify(rows.map((r: object) => ({ ...r, status: 'OK', observedAt: first.observedAt,
    text: 'a'.repeat(900) })))), 'json');
  const preview = await geoPost('/reports/preview', large);
  assert.equal(preview.statusCode, 200);
  assert.match(preview.json().blocked, /256 KiB/);
  assert.equal((await geoPost('/reports/commit', large)).statusCode, 413);
  assert.equal((await state()).runs.length, 0);
});

test('manual narrative locks resist reimport, require one audited unlock and preserve the site boundary', async () => {
  const config = configInput();
  config.brand.narratives = [{ entityId: 'panel', expression: 'Reviewed wording', locked: false }];
  const saved = await updateConfig(sql, 'global', config, actor, asOf);
  assert.equal(saved.brand.narratives[0].locked, true);
  const body = {
    ...reportInput(Buffer.from('[]'), 'json').identity,
  };
  const imported = { requestId: randomUUID(), expectedRevision: 1, sourceBatchId: 'batch-one', identity: body,
    narratives: [{ entityId: 'panel', expression: 'Override', locked: false },
      { entityId: 'other', expression: 'Proposed wording', locked: true }] };
  const sync = '/brand-knowledge/sync';
  assert.equal((await geoPost(sync, imported, base.replace('global','us'))).statusCode, 422);
  for (let i = 0; i < 2; i++) {
    const request = { ...imported, requestId: randomUUID(), expectedRevision: i+1, sourceBatchId: 'batch-' + i };
    const result = await geoPost(sync, request);
    assert.equal(result.statusCode, 200, result.body);
    assert.equal((await geoPost(sync, request)).json().replayed, true);
  }
  const current = (await state()).config;
  assert.deepEqual(current.brand.narratives, [saved.brand.narratives[0], { ...imported.narratives[1], locked: false }]);
  const unlock = { ...config, requestId: randomUUID(), expectedRevision: 3, brand: structuredClone(current.brand) };
  unlock.brand.narratives[0].locked = false;
  await assert.rejects(updateConfig(sql, 'global', unlock, actor, asOf), /解锁/);
  await assert.rejects(updateConfig(sql, 'global', { ...unlock, brand: { ...unlock.brand, narratives: [] } }, actor, asOf), /单独解锁/);
  const released = { ...unlock, unlocks: [{ entityId:'panel',reason:'New product brief approved' }] };
  assert.equal((await updateConfig(sql,'global',released,actor,asOf)).brand.narratives[0].locked,false);
  await updateConfig(sql,'global',released,actor,asOf);
  const [entry] = await sql`SELECT count(*)::int AS n FROM audit_log WHERE action='studio.geo.unlock' AND request_id=${released.requestId}`;
  assert.equal(entry.n, 1);
});

test('monitoring changes only the local plan status and exact replay cannot create additional periods', async () => {
  await updateConfig(sql, 'global', reportPlan(), actor, asOf);
  const action = (status: string, expectedRevision: number, requestId = randomUUID()) =>
    app.inject({ url: base + '/monitoring', method:'PUT', headers, payload:{ status, expectedRevision, requestId } });
  const first = await saveRun(sql,'global',sample(0),actor,asOf);
  const pauseId = randomUUID();
  assert.equal((await action('paused',1,pauseId)).statusCode,200);
  assert.equal((await action('paused',1,pauseId)).json().replayed,true);
  assert.equal((await action('active',1)).statusCode,409);
  await assert.rejects(saveRun(sql,'global',sample(2),actor,asOf), /未运行/);
  assert.equal((await action('active',2)).statusCode,200);
  const second = await saveRun(sql,'global',sample(2),actor,asOf);
  await saveRun(sql,'global',sample(4),actor,asOf);
  const compared = await readRun(sql,'global',second.id,asOf,first.id);
  assert.equal(compared.diff?.comparable,false);
  assert.ok(compared.diff?.reason.includes('模型版本'));
  await assert.rejects(readRun(sql,'global',second.id,asOf,'unknown'), /没有对应比较期/);
  assert.equal((await action('completed',3)).statusCode,200);
  assert.equal((await action('active',4)).statusCode,409);
  assert.equal((await state()).runs.length,3);
});

test('DB01 ten independent concurrent runs retain all ten records and index entries', async () => {
  await setup();
  const rows = await Promise.all(Array.from({ length: 10 }, (_, i) => saveRun(sql, 'global', sample(i), actor, asOf)));
  assert.deepEqual(new Set((await state()).runs.map((r) => r.id)), new Set(rows.map((r) => r.id)));
});
test('DB02 concurrent identical request IDs replay one result', async () => {
  await setup();
  const req = sample(0),
    rows = await Promise.all(Array.from({ length: 10 }, () => saveRun(sql, 'global', req, actor, asOf)));
  assert.equal(rows.filter((r) => !r.replayed).length, 1);
  assert.equal((await state()).runs.length, 1);
});
test('DB03 an idempotency conflict never overwrites a snapshot', async () => {
  await setup();
  const req = sample(0);
  await saveRun(sql, 'global', req, actor, asOf);
  await assert.rejects(saveRun(sql, 'global', { ...sample(4), requestId: req.requestId }, actor, asOf), {
    statusCode: 409,
  });
  assert.deepEqual((await state()).runs[0]!.input, req);
});
test('DB04 concurrent brand revisions have one winner', async () => {
  const results = await Promise.allSettled([
    updateConfig(sql, 'global', configInput(), actor, asOf),
    updateConfig(sql, 'global', configInput(), actor, asOf),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(results.some((r) => r.status === 'rejected' && r.reason.statusCode === 409));
});
test('a local daily snapshot is scoped once and replays without consulting a replaced file', async t => {
  await setup();
  const previous = config.supervisionRoot;
  config.supervisionRoot = join(config.dataDir, 'monitoring-fixture');
  t.after(() => { config.supervisionRoot = previous; });
  const input = { ...sample(0), reachabilityDay: '2026-01-01' };
  const folder = join(config.supervisionRoot, 'daily', input.reachabilityDay);
  await mkdir(folder, { recursive: true });
  const path = join(folder, 'live_sentinel_snapshot.json');
  const post = () => geoPost('/runs', input);
  assert.equal((await post()).statusCode, 404);
  assert.equal((await geoPost('/runs', { ...input, reachabilityDay: '../outside' })).statusCode, 422);
  await writeFile(path, '{invalid JSON');
  assert.equal((await post()).statusCode, 422);
  const page = { url: 'https://www.chipshow.com/outdoor/', state: 'live', status: 200, observedAt: input.windowStart };
  const results = [page, { ...page, state: 'planned' }, { ...page, url: 'https://chipshow.eu/outdoor/' },
    { ...page, observedAt: '2026-01-03T00:00:00Z' }];
  await writeFile(path, JSON.stringify({ origin: 'isolated_fixture', results }));
  assert.equal((await post()).statusCode, 422);
  assert.equal((await state()).runs.length, 0);
  await writeFile(path, '\uFEFF' + JSON.stringify({ origin: 'production_measured', results }));
  const saved = await post();
  assert.equal(saved.statusCode, 201, saved.body);
  await writeFile(path, JSON.stringify({ origin: 'production_measured', results: [] }));
  assert.equal((await post()).json().replayed, true);
  await unlink(path);
  assert.equal((await post()).json().replayed, true);
  const changed = await geoPost('/runs', { ...input, reachabilityDay: '2026-01-02' });
  assert.equal(changed.statusCode, 409);
  const { runs, index } = await state();
  assert.equal(index.revision, 1);
  assert.deepEqual(runs[0].sentinel, [page]);
});

test('DB05 a failure after a settings write rolls back the entire transaction', async () => {
  await assert.rejects(
    withSiteTx(sql, 'global', async (tx) => {
      await tx`INSERT INTO settings(key,value) VALUES('studio.geo.v4.index.global','{}')`;
      throw Error('rollback');
    }),
    /rollback/,
  );
  assert.equal((await state()).index.revision, 0);
});
test('DB06 baseline is protected from explicit deletion and capacity eviction', async () => {
  await setup();
  const first = await saveRun(sql, 'global', sample(0), actor, asOf);
  await setBaseline(sql, 'global', first.id, 1, actor);
  const res = await app.inject({ method: 'DELETE', url: base + '/runs/' + first.id, headers });
  assert.equal(res.statusCode, 409);
  for (let i = 1; i <= 24; i++) await saveRun(sql, 'global', sample(i), actor, asOf);
  const s = await state();
  assert.equal(s.runs.length, 24);
  assert.ok(s.runs.some((r) => r.id === first.id));
});
test('DB07 a full set of referenced page facts cannot be evicted', async () => {
  await setup();
  const ids = [];
  for (let i = 0; i < 20; i++) {
    const a = audit();
    await saveAudit(sql, 'global', a, 'a'.repeat(64), actor);
    ids.push(a.id);
  }
  await saveRun(sql, 'global', { ...sample(0), auditIds: ids }, actor, asOf);
  await assert.rejects(saveAudit(sql, 'global', audit(), 'b'.repeat(64), actor), { statusCode: 409 });
  assert.equal((await state()).audits.length, 20);
});
test('DB08 region is bound to route, access to another region run returns 404', async () => {
  await setup();
  const r = await saveRun(sql, 'global', sample(0), actor, asOf);
  assert.equal((await app.inject(base.replace('/global', '/us') + '/runs/' + r.id)).statusCode, 404);
  assert.equal(
    (await app.inject({ method: 'PUT', url: base + '/config', headers, payload: { ...configInput(), site: 'eu' } }))
      .statusCode,
    422,
  );
});
test('DB09 concurrent index and snapshot reads stay consistent during eviction', async () => {
  await setup();
  for (let i = 0; i < 24; i++) await saveRun(sql, 'global', sample(i), actor, asOf);
  await Promise.all([
    saveRun(sql, 'global', sample(24), actor, asOf),
    ...Array.from({ length: 8 }, async () => {
      const s = await state();
      assert.deepEqual(
        s.index.runs.map((m) => m.id),
        s.runs.map((r) => r.id),
      );
    }),
  ]);
});
test('DB10 normal endpoints leave the schema intact and locks live only in withSiteTx', async () => {
  const schema = () =>
    sql`SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public' ORDER BY 1,2`;
  const before = await schema();
  await setup();
  await saveRun(sql, 'global', sample(0), actor, asOf);
  assert.deepEqual(await schema(), before);
  const source = readFileSync(new URL('../packages/backend/src/studio/geo-v4-store.ts', import.meta.url), 'utf8');
  const siteTx = source.slice(
    source.indexOf('export async function withSiteTx'),
    source.indexOf('export async function readSiteState'),
  );
  assert.equal(source.match(/pg_advisory_xact_lock/g)?.length, 1);
  assert.match(
    siteTx,
    /db\.begin\(async\s*\(?tx\)?\s*=>\s*\{\s*await tx\x60SELECT pg_advisory_xact_lock\([^]*?hashtext/,
  );
  assert.doesNotMatch(source, /\b(?:CREATE|ALTER|DROP)\s+(?:TABLE|INDEX)/i);
});
test('DB11 plus overview budget: one read-only transaction and three data statements even with ten runs', async () => {
  await setup();
  for (let i = 0; i < 10; i++) await saveRun(sql, 'global', sample(i), actor, asOf);
  const statements: string[] = [];
  const reader = postgres(process.env.DATABASE_URL!, {
    types: sql.options.types,
    debug: (_c, q) => statements.push(q),
    onnotice: () => {},
  });
  try {
    await overview(reader, 'global', asOf);
    const reads = statements.filter((s) => /^\s*(?:select|with)\s/i.test(s) && !s.includes('pg_catalog.'));
    assert.equal(reads.length, 3, reads.join('\n'));
    assert.match(statements.join('\n'), /begin.*read only/i);
    assert.ok(reads.some((s) => /root.key = ANY/.test(s)));
    assert.doesNotMatch(statements.join('\n'), /\b(?:INSERT|UPDATE|DELETE|pg_advisory_xact_lock)\b/i);
  } finally {
    await reader.end();
  }
});
test('DB12 existing outcome evidence remains the sole publication source', async () => {
  const before =
    await sql`SELECT key,value FROM settings WHERE key LIKE 'studio.geo_%' AND key NOT LIKE 'studio.geo.v4.%'`;
  await overview(sql, 'global', asOf);
  assert.deepEqual(
    await sql`SELECT key,value FROM settings WHERE key LIKE 'studio.geo_%' AND key NOT LIKE 'studio.geo.v4.%'`,
    before,
  );
});
test('DB13 a failed transaction releases the lock and a later writer succeeds', async () => {
  await assert.rejects(
    withSiteTx(sql, 'global', async () => {
      throw new GeoProblem(409, '停止');
    }),
    { statusCode: 409 },
  );
  assert.equal((await setup()).revision, 1);
});
test('DB14 corrupt records fail explicitly, newer versions remain readable as unsupported', async () => {
  await sql`INSERT INTO settings(key,value) VALUES('studio.geo.v4.index.global','{"schemaVersion":1}')`;
  assert.equal((await app.inject(base + '/overview')).statusCode, 409);
  await sql`UPDATE settings SET value='{"schemaVersion":2}' WHERE key='studio.geo.v4.index.global'`;
  const r = await app.inject(base + '/overview');
  assert.equal(r.statusCode, 200);
  assert.equal(r.json().newer, true);
  assert.equal(r.json().flow.total, null);
  assert.equal(
    (await app.inject({ method: 'PUT', url: base + '/config', headers, payload: configInput() })).statusCode,
    409,
  );
});
test('DB15 manual expressions cannot grant product approval or verified evidence', async () => {
  const c = configInput();
  const res = await app.inject({
    method: 'PUT',
    url: base + '/config',
    headers,
    payload: {
      ...c,
      brand: { ...c.brand, narratives: [{ entityId: 'P', expression: 'Text', locked: true, approved: true }] },
    },
  });
  assert.equal(res.statusCode, 422);
  assert.equal((await state()).config.revision, 0);
});
test('DB16 disabled live route returns 403 before parsing and before any network adapter', async () => {
  const { MockAgent, getGlobalDispatcher, setGlobalDispatcher } = await import('undici');
  const { default: dns } = await import('node:dns'),
    { mock } = await import('node:test');
  const lookup = mock.method(dns.promises, 'lookup'),
    native = mock.method(dns, 'lookup');
  const previous = getGlobalDispatcher(),
    agent = new MockAgent();
  agent.disableNetConnect();
  setGlobalDispatcher(agent);
  const dispatch = mock.method(agent, 'dispatch'),
    http = mock.method(globalThis, 'fetch');
  try {
    const res = await app.inject({
      method: 'POST',
      url: base + '/audits/live',
      headers,
      payload: { targetUrl: 'https://www.chipshow.com/' },
    });
    assert.equal(res.statusCode, 403);
    assert.deepEqual(
      [lookup, native, dispatch, http].map((m) => m.mock.callCount()),
      [0, 0, 0, 0],
    );
  } finally {
    lookup.mock.restore();
    native.mock.restore();
    dispatch.mock.restore();
    http.mock.restore();
    setGlobalDispatcher(previous);
    await agent.close();
  }
});
test('DB17 pasted evidence stays local and stores PageFacts, never the original HTML or a score', async () => {
  const data = {
    requestId: randomUUID(),
    targetUrl: 'https://www.chipshow.com/',
    pageKind: 'INDEX',
    source: { kind: 'PASTED_HTML', html: '<script>UNWANTED_SCRIPT</script><main><p>Panel</p></main>' },
  };
  const response = await app.inject({ method: 'POST', url: base + '/audits', headers, payload: data });
  assert.equal(response.statusCode, 201, response.body);
  const raw = await state();
  assert.equal(raw.audits[0]!.facts.mainText, 'Panel');
  assert.doesNotMatch(JSON.stringify(raw), /UNWANTED_SCRIPT|"score"|"lamps"/);
});
test('DB18 publication registration stays on its existing route with no duplicate v4 writer', async () => {
  assert.equal(
    (await app.inject({ method: 'POST', url: base + '/publications', headers, payload: {} })).statusCode,
    404,
  );
  assert.equal(
    (await app.inject({ method: 'POST', url: base + '/content/generate', headers, payload: { kind: 'LLMS_TXT' } }))
      .statusCode,
    200,
  );
  assert.equal((await state()).index.revision, 0);
});
test('DB19 enabled single-page capture checks redirects and never visits site support files', async () => {
  const old = process.env.COLLECT_ENABLED;
  process.env.COLLECT_ENABLED = 'true';
  const calls: string[] = [];
  try {
    const p = await createAudit(
      sql,
      'global',
      { requestId: randomUUID(), pageKind: 'INDEX', targetUrl: 'https://www.chipshow.com/', explicitUserAction: true },
      actor,
      asOf,
      (site, url) =>
        captureAuditPage(site, url, async (raw, opts) => {
          calls.push(raw);
          assert.equal(opts!.maxRedirects, 1);
          assert.throws(() => opts!.validateRedirect!(new URL('https://www.chipshow.com/de/')));
          return {
            status: 200,
            url: raw,
            headers: new Headers({ 'content-type': 'text/html' }),
            body: Buffer.from('<p>Panel</p>'),
            truncated: false,
            text: () => '<p>Panel</p>',
          };
        }),
    );
    assert.ok(p.id);
    assert.deepEqual(calls, ['https://www.chipshow.com/']);
  } finally {
    process.env.COLLECT_ENABLED = old;
  }
});
test('DB20 oversized imports return 413 and rejected sensitive fields do not echo', async () => {
  const p = {
    requestId: randomUUID(),
    targetUrl: 'https://www.chipshow.com/',
    pageKind: 'INDEX',
    source: { kind: 'PASTED_HTML', html: 'x'.repeat(2097153) },
  };
  assert.equal((await app.inject({ method: 'POST', url: base + '/audits', headers, payload: p })).statusCode, 413);
  const bad = await app.inject({
    method: 'POST',
    url: base + '/runs',
    headers,
    payload: { contact: 'private@example.org' },
  });
  assert.equal(bad.statusCode, 422);
  assert.doesNotMatch(bad.body, /private@example|stack|SELECT/i);
});

test('DB21 overview reports the three execution valves across deployment inputs', async t => {
  const keys = ['STUDIO_DELIVERY_MODE', 'WP_DRAFT_PUSH_ENABLED', 'COLLECT_ENABLED'] as const;
  const saved = keys.map((key) => process.env[key]);
  try {
    for (const mode of ['', 'manual', 'wordpress', ' wordpress ']) {
      for (const push of ['', 'false', 'true', 'manual', 'wordpress']) {
        for (const collect of ['', 'false', 'true', 'manual', 'wordpress']) {
          [process.env.STUDIO_DELIVERY_MODE, process.env.WP_DRAFT_PUSH_ENABLED, process.env.COLLECT_ENABLED] = [mode, push, collect];
          const result = await app.inject(base + '/overview');
          assert.equal(result.statusCode, 200);
          const { valves } = result.json();
          assert.deepEqual(valves, { studioDeliveryMode: mode.trim() || 'manual', wpDraftPushEnabled: push === 'true', collectEnabled: collect === 'true' });
          const delivery = studioDeliveryCapabilities();
          assert.equal(delivery.mode, valves.studioDeliveryMode);
          assert.equal(delivery.draftPushAllowed, valves.studioDeliveryMode === 'wordpress' && valves.wpDraftPushEnabled);
          if (valves.collectEnabled) assert.doesNotThrow(assertCollectEnabled);
          else assert.throws(assertCollectEnabled, { statusCode: 409 });
        }
      }
    }
    const override = t.mock.property(ACTIVE_PACK.slot5Delivery, 'deliveryMode', 'static_predeploy');
    process.env.STUDIO_DELIVERY_MODE = 'wordpress';
    process.env.WP_DRAFT_PUSH_ENABLED = 'true';
    const result = await app.inject(base + '/overview');
    assert.equal(result.statusCode, 200);
    assert.equal(result.json().valves.studioDeliveryMode, 'manual');
    assert.equal(result.json().valves.wpDraftPushEnabled, false);
    override.mock.restore();
    for (const invalid of ['false', 'true']) {
      process.env.STUDIO_DELIVERY_MODE = invalid;
      assert.throws(studioDeliveryCapabilities, /manual or wordpress/);
      assert.equal((await app.inject(base + '/overview')).statusCode, 500);
    }
  } finally {
    keys.forEach((key, i) => {
      if (saved[i] === undefined) delete process.env[key];
      else process.env[key] = saved[i];
    });
  }
});

async function seedFact() {
  const id = randomUUID();
  await sql`INSERT INTO kb_records(record_id,cfg_id,record_type,display_title,item_label,source_value,commercial_copy,
    record_status,use_permission,scope_text,source_family,requested_family,source_locator,source_doc_ref,source_snapshot_ref,
    source_url,content_hash,normalized_state,region_scope,publishable)
    VALUES(${id},'TestPanel','SPEC_PARAM','Test panel','Fixture width','480 mm','','VERIFIED','EDUCATIONAL','Test scope',
    'drawing','drawing','sheet 1','fixture','fixture','https://www.chipshow.com/panel',repeat('a',64),'VERIFIED','GLOBAL',true)`;
  return id;
}

test('DB22 a publishable verified record without a promotion has approved=false', async () => {
  const previous = (await overview(sql, 'global', asOf)).facts;
  const id = await seedFact();
  assert.equal((await sql`SELECT 1 FROM kb_promotions WHERE record_id=${id}`).length, 0);
  const current = (await overview(sql, 'global', asOf)).facts;
  assert.equal(current.available, previous.available + 1);
  assert.equal(current.approved, previous.approved);
  const reply = await app.inject({ method: 'POST', url: base + '/content/generate', headers, payload: { kind: 'FAQ', factIds: [id] } });
  assert.equal(reply.statusCode, 200);
  assert.deepEqual(reply.json(), { content: '', pending: [id], sources: [] });
});

test('DB23 generation rejects client approvals and takes fact values only from the server projection', async () => {
  const id = await seedFact();
  await sql`INSERT INTO kb_promotions(record_id,actor,from_state,to_state,reason,target_site)
    VALUES(${id},'Fixture reviewer','CANDIDATE','VERIFIED','Reviewed fixture drawing','GLOBAL')`;
  const payload = { kind: 'FAQ', factIds: [id] };
  const request = (body: Record<string, unknown>) => app.inject({ method: 'POST', url: base + '/content/generate', headers, payload: body });
  for (const extra of [{ approved: true }, { publicAllowed: true }, { target_site: 'GLOBAL' }, { facts: [{ id, value: 'client value' }] }, { other: null }]) {
    assert.equal((await request({ ...payload, ...extra })).statusCode, 422);
  }
  const reply = await request(payload);
  assert.equal(reply.statusCode, 200);
  assert.match(reply.json().content, /480 mm/);
  assert.deepEqual(reply.json().sources, ['https://www.chipshow.com/panel']);
  await sql`UPDATE kb_records SET publishable=false WHERE record_id=${id}`;
  assert.deepEqual((await request(payload)).json(), { content:'', pending:[id], sources:[] });
});

test('PM lookup accounts for every label and holds contradictory cabinet ratios from content export', async () => {
  const path = '/brand-knowledge/facts';
  await sql`INSERT INTO kb_records(record_id,cfg_id,record_type,display_title,item_label,source_value,commercial_copy,
    record_status,use_permission,scope_text,source_family,requested_family,source_locator,source_doc_ref,source_snapshot_ref,
    source_url,content_hash,normalized_state,region_scope,publishable)
    VALUES('PM-F01.GLOBAL','Example','SPEC_PARAM','Panel','Size','640x480 mm 16:9 cabinet','','VERIFIED','EDUCATIONAL','Fixture',
    'drawing','drawing','sheet 1','fixture','fixture','https://www.chipshow.com/panel',repeat('a',64),'VERIFIED','GLOBAL',true)`;
  await sql`INSERT INTO kb_promotions(record_id,actor,from_state,to_state,reason,target_site)
    VALUES('PM-F01.GLOBAL','Fixture','CANDIDATE','VERIFIED','GEO test','GLOBAL')`;
  const rows = (await app.inject(base + path)).json();
  assert.equal(rows.length,20);
  assert.equal(rows[0].state,'conflict');
  assert.equal((await app.inject(base.replace('global','eu') + path)).json()[0].state,'unbound');
  const generated = await geoPost('/content/generate',{kind:'FAQ',factIds:['PM-F01.GLOBAL']});
  assert.equal(generated.json().content,'');
  assert.deepEqual(generated.json().pending,['PM-F01.GLOBAL']);
});

test('DB24 advancing the overview clock never changes the historical response or either comparison cutoff', async () => {
  await setup();
  const old = sample(0), next = sample(3);
  await saveRun(sql, 'global', old, actor, asOf);
  const { id } = await saveRun(sql, 'global', next, actor, asOf);
  const first = await readRun(sql, 'global', id, old.windowStart, 'prev');
  const later = await readRun(sql, 'global', id, asOf, 'prev');
  assert.equal(first.asOf, next.windowEnd);
  assert.deepEqual(first.diff?.asOf, { before: old.windowEnd, after: next.windowEnd });
  assert.deepEqual(first, later);
  const http = await app.inject(base + '/runs/' + id);
  assert.equal(http.statusCode, 200);
  assert.deepEqual(http.json(), later);
  assert.equal((await overview(sql, 'global', asOf)).asOf, asOf);
});

async function protectedFingerprints() {
  return sql.begin('isolation level repeatable read read only', async (tx) => {
    const tables = await tx<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename`;
    const fingerprints: Record<string, string> = {};
    for (const { tablename } of tables) {
      const filter = tablename === 'settings' ? tx`WHERE key NOT LIKE 'studio.geo.v4.%'` : tx``;
      const [row] = await tx<{ hash: string }[]>`SELECT encode(sha256(convert_to(
        coalesce(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text COLLATE "C"),'[]')::text,'UTF8')),'hex') AS hash
        FROM ${tx(tablename)} r ${filter}`;
      fingerprints[tablename] = row!.hash;
    }
    return fingerprints;
  });
}

test('DB25 all six v4 interfaces preserve every protected table and all non-v4 settings by SHA-256', async () => {
  const id = await seedFact();
  await sql`INSERT INTO settings(key,value) VALUES ('studio.geo_published_outcomes','[]'),('closure.fixture','{"present":true}')
    ON CONFLICT (key) DO NOTHING`;
  const before = await protectedFingerprints();
  for (const table of ['kb_records','kb_promotions','media_lineage_assets','artifact_media_bindings','settings']) assert.ok(before[table]);
  const config = await app.inject({ method: 'PUT', url: base + '/config', headers, payload: configInput() });
  assert.equal(config.statusCode, 200, config.body);
  const audit = await app.inject({ method: 'POST', url: base + '/audits', headers, payload: {
    requestId: randomUUID(), targetUrl: 'https://www.chipshow.com/', pageKind: 'INDEX', source: { kind: 'PASTED_HTML', html: '<main>Panel</main>' },
  } });
  assert.equal(audit.statusCode, 201, audit.body);
  const run = await app.inject({ method: 'POST', url: base + '/runs', headers, payload: { ...sample(0), auditIds: [audit.json().id] } });
  assert.equal(run.statusCode, 201, run.body);
  const check = await app.inject({ method: 'POST', url: base + '/content/check', headers, payload: {
    mode: 'FAITHFUL_TRANSLATION', source: 'Panel', candidate: 'Panel', bindings: [], assets: [],
  } });
  assert.equal(check.statusCode, 200, check.body);
  const generated = await app.inject({ method: 'POST', url: base + '/content/generate', headers, payload: { kind: 'SCHEMA', factIds: [id] } });
  assert.equal(generated.statusCode, 200, generated.body);
  assert.deepEqual(generated.json().pending, [id]);
  const summary = await app.inject(base + '/overview');
  assert.equal(summary.statusCode, 200, summary.body);
  assert.deepEqual(summary.json().runs.map((r: { id: string }) => r.id), [run.json().id]);
  assert.deepEqual(await protectedFingerprints(), before);
});

for (const { geoKey: site, canonicalHost } of Object.values(CHIPSHOW_SITES)) {
  const root = base.replace('/global', '/' + site);
  const targetUrl = 'https://' + canonicalHost + '/guide/';
  const post = (path: string, payload: object) => app.inject({ method: 'POST', url: root + path, headers, payload });
  const other = site === 'us' ? 'eu' : 'us';

  test(site + ' · saved audit, hash-locked decisions and offline GSC preflight', async () => {
    const saved = { ...audit(), site, targetUrl };
    await saveAudit(sql, site, saved, 'a'.repeat(64), actor);
    const path = '/audits/' + saved.id + '/remediation';
    assert.equal((await app.inject(root.replace('/' + site, '/' + other) + path)).statusCode, 404);
    const read = async () => auditRemediationResponse.parse((await app.inject(root + path)).json());
    const { contentHash, packets } = await read();
    assert.ok(packets.some(p => p.ruleId === 'D3' && p.decision === null));
    for (const decision of ['adopt', 'ignore']) {
      const res = await post(path, { ruleId: 'D3', contentHash, decision });
      assert.equal(res.statusCode, 200, res.body);
      assert.equal((await read()).packets.find(p => p.ruleId === 'D3')?.decision, decision);
    }
    assert.equal((await post(path, { ruleId: 'D3', contentHash: '0'.repeat(64), decision: 'adopt' })).statusCode, 409);
    assert.equal((await post('/preflight/gsc', { targetUrl: 'https://other.test/', html: 'test' })).statusCode, 422);
    assert.equal((await post('/preflight/gsc', { targetUrl, html: 'C-Slim' })).json().status, 'PASS');
    assert.equal((await post('/preflight/gsc', { targetUrl, html: 'C-Beetle' })).json().status, 'FAIL');
  });

  test(site + ' · one source of approved facts, paragraph review without unapproved downloads', async () => {
    const id = await seedFact();
    await sql`INSERT INTO kb_promotions(record_id,actor,from_state,to_state,reason,target_site)
      VALUES(${id},'Fixture reviewer','CANDIDATE','VERIFIED','Reviewed fixture drawing',${site.toUpperCase()})`;
    const path = '/workshop/rewrite-preview';
    const source = '# Panel\n\nTestPanel width 480 mm';
    const candidate = '# Guide\n\nTestPanel width 480 mm';
    const body = { source, candidate, mode: 'BRAND_RESTRUCTURE', canonicalUrl: targetUrl,
      impressions: 12, clicks: 3, query: 'display sizes', factIds: [id] };
    const reply = await post(path, body);
    assert.equal(reply.statusCode, 200, reply.body);
    const result = rewritePreviewResponse.parse(reply.json());
    assert.equal(result.paragraphs[0].changed, true);
    assert.equal(result.paragraphs[1].sourceLine, 3);
    assert.deepEqual(result.paragraphs[1].boundFactIds, [id]);
    assert.deepEqual(result.eeat.boundFactIds, [id]);
    assert.equal(result.plan?.ctr, 0.25);
    assert.equal(result.candidate, candidate);
    assert.equal(result.original, null);
    assert.ok(!('exports' in reply.json()));
    const linked = await post(path, { ...body, candidate: candidate + '\n\n[Source](https://example.org/notes(1)/原文)' });
    assert.equal(linked.statusCode, 200, linked.body);
    for (const bad of ['AIHOT', '日本語', 'He**mao**', '[Source](https://example.org/原文)未审']) {
      const invalid = await post(path, { ...body, candidate: bad });
      assert.equal(invalid.statusCode, 422, invalid.body);
      assert.match(invalid.body, /PUBLIC_BRAND_LEAK|CJK/);
    }
    for (const hero of ['Check He**mao**', 'Display &#x5c4f;']) {
      const invalid = await post(path, { ...body,hero });
      assert.equal(invalid.statusCode,422,invalid.body);
      assert.match(invalid.body,/PUBLIC_BRAND_LEAK|CJK/);
    }
    const translation = await post(path, { mode: 'FAITHFUL_TRANSLATION', source, candidate: 'TestPanel width 700 mm',
      canonicalUrl: targetUrl, hreflang: [{ lang: 'en', url: targetUrl }] });
    const changed = rewritePreviewResponse.parse(translation.json());
    assert.equal(changed.plan?.mode, 'FAITHFUL_LOCALE_REFRESH');
    assert.ok(changed.policy.issues.length);
  });

  test(site + ' · NC source shares, replay, parent version and withdrawal stay separate from SI', async () => {
    const cfg = configInput();
    cfg.plan.engines = ['engine', 'missing'];
    cfg.plan.concepts.push({ conceptId: 'size', track: 'NC', topic: 'size', prompt: 'Which size?', rankEligible: true, factIds: [] });
    cfg.brand.competitors.push({ name: 'Rival', aliases: [], domains: ['rival.test'] });
    await updateConfig(sql, site, cfg, actor, asOf);
    const empty = await saveRun(sql, site, sample(0), actor, asOf);
    const radar = async (id: string) => citationRadarResponse.parse((await app.inject(root + '/runs/' + id + '/citation-radar')).json());
    assert.ok((await radar(empty.id)).awaitingAnswers);
    assert.ok(Object.values((await radar(empty.id)).sourceBreakdown).every(n => n === null));
    const url = 'https://www.linkedin.com/posts/guide';
    const urls = [targetUrl, 'https://rival.test/page', url, url + '/', 'https://linkedin.com/posts/other'];
    const input = sample(2);
    input.answers.push({ engineId: 'engine', conceptId: 'size', text: 'Answer excerpt.', rank: 'NONE',
      claims: [], citations: urls.map(url => ({ url, factId: 'fixture', quote: 'Guide' })), observedAt: input.windowEnd });
    const run = await saveRun(sql, site, input, actor, asOf);
    const prior = await overview(sql, site, asOf);
    const taskId = randomUUID(), draftId = randomUUID(), article = randomUUID();
    await sql`INSERT INTO sources(id,name,kind,enabled) VALUES (${taskId},'Guide','web_list',false)`;
    await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status)
      VALUES (${article},${taskId},${article},${targetUrl},'Guide',now(),now(),'ok')`;
    await sql`INSERT INTO studio_tasks(id,request,created_by)
      VALUES (${taskId},${sql.json({ writing: { site: canonicalHost, target_url: targetUrl } })},${actor})`;
    await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,status,version,updated_by)
      VALUES (${draftId},${taskId},${article},${sql.json({})},'draft',1,${actor})`;
    const row = { channel: 'linkedin', url, source: 'linkedin', backlink: targetUrl, publishedAt: '2026-01-01' };
    const payload = { draftId, draftVersion: 1, canonicalUrl: targetUrl, entries: [row] };
    assert.equal((await post('/channels', payload)).statusCode, 409);
    await sql`UPDATE studio_drafts SET status='approved' WHERE id=${draftId}`;
    const { audit_log: oldLog, ...protectedRows } = await protectedFingerprints();
    assert.equal((await post('/channels', { ...payload, entries: [{ ...row, publishedAt: '2999-01-01' }] })).statusCode, 422);
    const saved = await post('/channels', payload);
    assert.equal(saved.statusCode, 200, saved.body);
    const [first] = channelRegistryResponse.parse(saved.json()).entries;
    assert.equal(first.citations, null);
    const replayed = await post('/channels', { ...payload, entries: [{ ...row, url: url + '/' }] });
    assert.deepEqual(replayed.json().entries, [first]);
    const result = await radar(run.id);
    assert.equal(result.totalCitations, 4);
    assert.equal(result.firstPartyBySite[site], 1);
    assert.deepEqual(Object.values(result.sourceBreakdown), [0.25, 0.25, 0.25, 0.25]);
    assert.equal(result.engineBreakdown[1].missingSlots, 1);
    assert.equal(result.domains[0].citations[0].answerExcerpt, 'Answer excerpt.');
    assert.equal(result.engineBreakdown[0].domains.flatMap(d => d.evidence).length, 4);
    assert.equal(result.seedingTargets[0].citationCount, 1);
    assert.equal(result.engineBreakdown[0].domains.find(d => d.domain === 'linkedin.com')?.share, 0.5);
    const changed = { ...cfg, requestId: randomUUID(), expectedRevision: 1, plan: { ...cfg.plan, version: 2 },
      brand: { ...cfg.brand, competitors: [] } };
    await updateConfig(sql, site, changed, actor, asOf);
    assert.equal((await radar(run.id)).sourceBreakdown.competitor, 0.25);
    for (const label of ['https://www.chipshow.com/', '+24h', '+48h', '+72h']) assert.ok(result.markdownBrief.includes(label));
    assert.doesNotMatch(result.markdownBrief, /aihot/i);
    const { audit_log: firstLog, ...afterRegistration } = await protectedFingerprints();
    assert.notEqual(firstLog, oldLog);
    assert.deepEqual(afterRegistration, protectedRows);
    await sql`UPDATE studio_drafts SET version=2 WHERE id=${draftId}`;
    const { audit_log: priorLog, ...afterRevision } = await protectedFingerprints();
    assert.equal((await post('/channels', payload)).statusCode, 409);
    assert.equal((await post('/channels', { ...payload, draftVersion: 2 })).statusCode, 200);
    const list = async () => channelRegistryResponse.parse((await app.inject(root + '/channels')).json()).entries;
    assert.deepEqual((await list()).map(r => r.status), ['STALE_PARENT_REVISION', 'ACTIVE']);
    const path = '/channels/' + first.entryId + '/withdraw';
    assert.equal((await post(path, {})).statusCode, 200);
    assert.equal((await post(path, {})).statusCode, 200);
    assert.equal((await list())[0].status, 'WITHDRAWN');
    const [log] = await sql`SELECT count(*)::int AS n FROM audit_log WHERE action='studio.geo.v5.channel'
      AND subject=${"studio.geo.v4.channels." + site}`;
    assert.equal(log.n, 3);
    const { audit_log: newLog, ...after } = await protectedFingerprints();
    assert.notEqual(newLog, priorLog);
    assert.deepEqual(after, afterRevision);
    const current = await overview(sql, site, asOf);
    assert.deepEqual(current.flow.scores.SI, prior.flow.scores.SI);
    assert.deepEqual(current.pages, prior.pages);
  });
}
