import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { sql, closeDb, one } from '@aihot/backend/db';
import { config } from '@aihot/backend/config';
import { installModules } from '@aihot/backend/modules';
import { saveStudioQuestion } from '@aihot/backend/admin/studio-questions';
import { buildApp } from '@aihot/api/app';
import { apiPath } from '../module.ts';
import { decide, importBatch } from '../backend/radar.ts';
import { desk, pulse } from '../backend/desk.ts';
import { catalog, readRun } from '../backend/runs.ts';
import { parseBatch } from '../backend/parse.ts';
import horizon from '../server.ts';

const actor = 'test:horizon';
const item = {
  id: 'rss:signs:123',
  title: 'Outdoor LED walls for stadiums',
  source_type: 'rss',
  url: 'https://www.example.org/LED/?utm_campaign=sports',
  published_at: '2026-12-23T18:00:00Z',
  fetched_at: '2026-12-24T00:00:00Z',
  content: '<p>Site &amp; screen</p><script>alert(1)</script>',
  comments: [{ text: 'draft discussion', author: 'private' }],
  metadata: { irrelevant: 'do not ingest' },
};
const analyzed = {
  ...item,
  id: 'reddit:123',
  source_type: 'reddit',
  url: 'http://example.org/LED#copy',
  processing: {
    analysis: { score: 8.4, summary: 'In-venue displays', reason: 'Venue renovation', tags: ['arena'] },
    artifacts: {
      zh: {
        language: 'zh',
        title: '体育场馆',
        blocks: [{ title: '背景', content: '建设阶段' }],
        sources: [{ title: 'Venue', url: 'https://stadium.example.org/' }],
      },
    },
  },
};
const upload = (...items: unknown[]) => ({ kind: 'upload', items });
after(async () => {
  installModules([]);
  await closeDb();
});

test('Horizon projections discard raw copy, private fields and feed placeholders and reject unsafe links', () => {
  const batch = parseBatch([item, analyzed, { ...item, metadata: { url_is_fallback: true } }]);
  assert.equal(batch.skipped, 1);
  assert.equal(batch.rows.length, 1);
  const signal = batch.rows[0][1];
  assert.deepEqual(signal.channels, ['reddit', 'rss']);
  assert.equal(signal.excerpt, 'Site & screen');
  assert.equal(signal.comments, 1);
  assert.equal(signal.readings[0].blocks[0].excerpt, '建设阶段');
  assert.doesNotMatch(JSON.stringify(signal), /private|script|do not ingest|draft discussion/);
  for (const url of [
    'file:///d:/secret',
    'javascript:alert(1)',
    'https://x:y@example.com',
    'http://127.0.0.1',
    'http://localhost/',
    'http://[::1]',
  ]) {
    assert.throws(() => parseBatch([{ ...item, url }]));
  }
  assert.throws(() => parseBatch([{ ...item, comments: [null] }]));
  assert.throws(() => parseBatch([{ ...item, url: 'https://example.org/led?sessionid=DEMO' }]));
  assert.throws(() => parseBatch([{ ...item, fetched_at: 'not a date' }]));
  assert.throws(() =>
    parseBatch([{ ...item, processing: { analysis: { ...analyzed.processing.analysis, score: 25 } } }]),
  );
});

test('a configured store exposes only public metadata and validates the selected completed result', async () => {
  const root = await mkdtemp(join(tmpdir(), 'horizon-run-'));
  const run = 'run-20261224T160710Z-31e7d5f1';
  const folder = join(root, run);
  await mkdir(folder);
  await writeFile(
    join(folder, 'meta.json'),
    JSON.stringify({
      run_id: run,
      created_at: item.fetched_at,
      raw_count: 1,
      fetch_status: 'partial_failure',
      config_path: 'private',
    }),
  );
  await writeFile(join(folder, 'raw_items.json'), JSON.stringify([item]));
  const { runs } = await catalog(root);
  assert.equal(runs?.[0].status, 'partial_failure');
  assert.doesNotMatch(JSON.stringify(runs), /private|config_path/);
  const read = await readRun(run, 'raw', root);
  assert.match(read.label, /部分成功/);
  await assert.rejects(readRun('../secret', 'raw', root));
  await assert.rejects(readRun(run, 'scored', root));
  await writeFile(join(folder, 'raw_items.json'), '[]');
  await assert.rejects(readRun(run, 'raw', root), /数量/);
  await mkdir(join(root, 'horizon-20261224'));
  await writeFile(
    join(root, 'horizon-20261224', 'meta.json'),
    JSON.stringify({ run_id: 'horizon-20261224', created_at: item.fetched_at }),
  );
  await mkdir(join(root, 'run-part'));
  await writeFile(join(root, 'run-part', 'meta.json'), '{');
  assert.deepEqual((await catalog(root)).runs?.map((r) => r.status).sort(), [
    'invalid',
    'partial_failure',
    'running',
  ]);
  assert.match((await catalog(join(root, 'missing'))).error!, /读取运行目录/);
});

test('the admin boundary protects batches, refreshes, decisions and existing material without starting jobs', async (t) => {
  const prior = config.devAdmin;
  config.devAdmin = null;
  installModules([horizon]);
  const app = await buildApp();
  t.after(async () => {
    config.devAdmin = prior;
    await app.close();
  });
  const home = () => app.inject({ method: 'GET', url: apiPath });
  assert.equal((await home()).statusCode, 401);
  config.devAdmin = { displayName: 'Local operator' };
  assert.equal(
    (await app.inject({ method: 'POST', url: apiPath + '/imports', payload: upload(item) })).statusCode,
    403,
  );
  const post = (part: string, payload: object) =>
    app.inject({
      method: 'POST',
      url: apiPath + '/' + part,
      headers: { 'x-csrf-token': 'dev' },
      payload,
    });
  assert.equal((await post('imports', { kind: 'run', name: '..', stage: 'raw' })).statusCode, 400);
  assert.equal((await post('imports', upload(item, { ...item, url: 'invalid' }))).statusCode, 400);
  assert.equal((await pulse()).total, 0);
  const receipts = await Promise.all([importBatch(upload(item), actor), importBatch(upload(item), actor)]);
  assert.equal(receipts.filter((r) => r.repeated).length, 1);
  const first = (await desk({})).rows[0];
  assert.equal(first.analysis, null);
  assert.equal(first.version, 1);
  const select = { id: first.id, version: 1 };
  await decide({ operation: 'saved', items: [select] }, actor);
  assert.equal((await post('decisions', { operation: 'dismissed', items: [select] })).statusCode, 409);
  assert.equal((await post('imports', upload(analyzed))).json().refreshed, 1);
  await importBatch(
    upload({ ...item, fetched_at: '2026-12-24T10:00:00Z', metadata: { merged_sources: ['hackernews'] } }),
    actor,
  );
  const { id } = await saveStudioQuestion(
    {
      document: {
        question: 'Which delivery fits a stadium?',
        dimension: '场景',
        roles: ['未知'],
        scenario: 'Stadium',
        keywords_en: ['outdoor LED wall'],
      },
    },
    actor,
  );
  const saved = await desk({ tab: 'saved', q: 'arena', date: '2026-12-24', channel: 'reddit', order: 'score' });
  assert.equal(saved.pulse.total, 1);
  assert.equal(saved.pulse.analyzed, 1);
  assert.equal(saved.related[0].id, id);
  assert.equal(saved.rows[0].analysis?.score, 8.4);
  assert.equal(saved.rows[0].state, 'saved');
  assert.deepEqual(saved.rows[0].channels, ['hackernews', 'reddit', 'rss']);
  assert.equal(saved.pulse.days.at(-1)?.count, 1);
  assert.equal(saved.pulse.days.at(-1)?.leads[0].id, first.id);
  assert.equal(saved.pulse.days[0].leads.length, 0);
  assert.equal((await desk({ tab: 'all', date: '2026-12-23' })).resultCount, 0);
  assert.equal((await desk({ tab: 'all', q: '%' })).resultCount, 0);
  assert.equal(one(await sql`SELECT count(*) AS n FROM articles`).n, 0);
  const pending = { id: first.id, version: saved.rows[0].version };
  const payload = { operation: 'material', items: [pending] };
  const added = await post('decisions', payload);
  assert.equal(added.statusCode, 200, added.body);
  const articleId = added.json().articles[0];
  const linked = (await desk({ tab: 'material' })).rows[0];
  assert.equal(linked.articleId, articleId);
  const article = one(
    await sql`SELECT a.body_text, a.backfill, s.participation_mode FROM articles a JOIN sources s ON a.source_id=s.id WHERE a.id=${articleId}`,
  );
  const batchMaterials = await app.inject({
    method: 'GET',
    url: '/api/admin/studio?tab=materials&quality=&picks=' + articleId,
  });
  assert.equal(batchMaterials.statusCode, 200);
  assert.deepEqual(
    batchMaterials.json().rows.map((a: { id: string }) => a.id),
    [articleId],
  );
  const emptyPicks = await app.inject({
    method: 'GET',
    url: '/api/admin/studio?tab=materials&quality=&picks=unknown-id',
  });
  assert.equal(emptyPicks.json().rows.length, 0);
  assert.equal(article.body_text, null);
  assert.equal(article.backfill, true);
  assert.equal(article.participation_mode, 'isolated');
  await decide({ operation: 'material', items: [{ id: linked.id, version: linked.version }] }, actor);
  assert.equal(one(await sql`SELECT count(*) AS n FROM articles`).n, 1);
  assert.equal(one(await sql`SELECT count(*) AS n FROM publications`).n, 0);
  assert.equal(one(await sql`SELECT count(*) AS n FROM receipts`).n, 0);
  const pulseRead = await app.inject({ method: 'GET', url: '/api/admin/studio?tab=drafts&workbench=1' });
  assert.equal(pulseRead.statusCode, 200, pulseRead.body.slice(0, 180));
  assert.equal(pulseRead.json().widgets.horizon.linked, 1);
  assert.equal((await home()).headers['cache-control'], 'no-store');
});

test('multi-profile readings retain their rule and cited source, without combining incompatible scores', () => {
  const variant = (profile: string, score: number | null) => ({
    ...analyzed,
    processing: {
      classification: { profile },
      analysis: { ...analyzed.processing.analysis, score },
      artifacts: {
        zh: {
          language: 'zh',
          title: '测试',
          blocks: [{ title: '测量', content: '有引用', source_refs: ['s11', 'missing'] }],
          sources: Array.from({ length: 12 }, (_, i) => ({
            id: 's' + i,
            title: 'source',
            url: 'https://example.org/s/' + i,
          })),
        },
      },
    },
  });
  const a = variant('industry', 9),
    b = variant('social', 1);
  const result = parseBatch([a, b]).rows;
  assert.deepEqual(result, parseBatch([b, a]).rows);
  assert.deepEqual(
    result[0][1].readings.map((r) => r.score),
    [9, 1],
  );
  const view = result[0][1].readings[0];
  assert.deepEqual(view.blocks[0].refs, ['s11', 'missing']);
  assert.equal(view.references.find((ref) => ref.id === 's11')?.url, 'https://example.org/s/11');
  assert.equal(parseBatch([a, variant('industry', null)]).rows[0][1].readings[0].score, 9);
  assert.equal(
    parseBatch([a, { ...item, title: 'New claim', fetched_at: '2026-12-26T10:00:00Z' }]).rows[0][1].readings
      .length,
    0,
  );
});

test('a publishing source matching a newly proposed material rolls the whole action back', async () => {
  const url = 'https://outdoor.example.org/new/';
  await sql`INSERT INTO sources (id, name, kind, config, tier, participation_mode, interval_minutes, enabled, health, tags)
    VALUES ('horizon-public-test', 'Publisher', 'rss', ${sql.json({ publisherUrlPrefixes: [url] })}, 'T1', 'editorial', 1440, true, 'ok', '{}')`;
  await importBatch(
    upload({ ...item, url: url + 'one' }, { ...item, url: 'https://unrelated.example.org/new/two' }),
    actor,
  );
  const { rows } = await desk({ tab: 'inbox' });
  const items = rows.map(({ id, version }) => ({ id, version }));
  await assert.rejects(decide({ operation: 'material', items }, actor), /公开信源/);
  assert.equal(one(await sql`SELECT count(*) AS n FROM articles WHERE url LIKE '%/new/%'`).n, 0);
  assert.equal(one(await sql`SELECT count(*) AS n FROM publications`).n, 0);
  assert.equal((await desk({ tab: 'inbox' })).rows.length, rows.length);
});
