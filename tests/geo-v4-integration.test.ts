import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import Fastify from 'fastify';
import { unzipSync, strFromU8 } from 'fflate';
import { CHIPSHOW_SITES } from '@aihot/contracts/chipshow-sites';
import {
  citationRadarResponse, channelRegistryResponse, auditRemediationResponse, rewritePreviewResponse,
} from '@aihot/contracts/geo-v5';
import postgres from 'postgres';
import { sql, closeDb } from '@aihot/backend/db';
import { config } from '@aihot/backend/config';
import { studioDeliveryCapabilities } from '@aihot/backend/studio/studio-delivery';
import { assertCollectEnabled } from '@aihot/backend/sources/valve';
import { configWrite, runWrite, type Audit } from '@aihot/contracts/geo-v4';
import {
  GeoProblem,
  withSiteTx,
  readSiteState,
  saveRun,
  saveAudit,
  updateConfig,
  deleteRun,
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

test('DB21 overview reports the three execution valves across deployment inputs', async () => {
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

  test(site + ' · one source of approved facts, paragraph diff, export parity and public-copy rejection', async () => {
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
    const { markdown, html, docxBase64 } = result.exports;
    assert.equal(markdown, candidate);
    const doc = strFromU8(unzipSync(Buffer.from(docxBase64, 'base64'))['word/document.xml']);
    for (const text of [markdown, html, doc]) {
      assert.match(text, /Guide/);
      assert.match(text, /TestPanel width 480 mm/);
      assert.doesNotMatch(text, /AIHOT|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/iu);
    }
    for (const bad of ['AIHOT', '日本語']) {
      const invalid = await post(path, { ...body, candidate: bad });
      assert.equal(invalid.statusCode, 422, invalid.body);
      assert.match(invalid.body, /PUBLIC_BRAND_LEAK|CJK/);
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
    const { audit_log: oldLog, ...protectedRows } = await protectedFingerprints();
    const row = { channel: 'linkedin', url, source: 'linkedin', backlink: targetUrl, publishedAt: '2026-01-01' };
    const payload = { draftId: randomUUID(), draftVersion: 1, canonicalUrl: targetUrl, entries: [row] };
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
    for (const label of ['https://www.chipshow.com/', '+24h', '+48h', '+72h']) assert.ok(result.markdownBrief.includes(label));
    assert.doesNotMatch(result.markdownBrief, /aihot/i);
    await post('/channels', { ...payload, draftVersion: 2 });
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
    assert.notEqual(newLog, oldLog);
    assert.deepEqual(after, protectedRows);
    const current = await overview(sql, site, asOf);
    assert.deepEqual(current.flow.scores.SI, prior.flow.scores.SI);
    assert.deepEqual(current.pages, prior.pages);
  });
}
