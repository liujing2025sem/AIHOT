import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import postgres from 'postgres';
import './setup.ts';
import { importCommercialKb, promoteKbRecord } from '../packages/backend/src/kb-ingest/index.ts';
import { resolveState } from '../packages/backend/src/kb-ingest/snapshot.ts';
import { opusPreset } from '../packages/backend/src/kb-ingest/policy.ts';
import { readBoundClaims } from '../packages/backend/src/geo-gate/bindings.ts';
import { releaseReviewedArtifact } from '../packages/backend/src/interlock/release.ts';
import { artifactHash } from '../packages/backend/src/geo-gate/index.ts';
import { readStudioWorkItem } from '../packages/backend/src/interlock/studio.ts';
import { fixture,statement,url } from './wave-c-fixture.ts';

const schema = 'wavec_' + randomUUID().replaceAll('-','');
const sql = postgres(process.env.DATABASE_URL!, {connection:{search_path:schema},onnotice:()=>{}});
before(async () => {
  await sql`CREATE SCHEMA ${sql(schema)}`;
  const dir = new URL('../database/migrations/',import.meta.url);
  for (const name of (await readdir(dir)).filter(n => /^(010[789]|011[0-4])_/.test(n)).sort()) {
    await sql.unsafe(await readFile(new URL(name,dir),'utf8'));
  }
});
after(async () => {
  try { await sql`DROP SCHEMA ${sql(schema)} CASCADE`; }
  finally { await sql.end(); }
});
const root = fileURLToPath(new URL('../.data/commercial-kb', import.meta.url));

test('R16 acceptance on an isolated migrated database', async t => {
  const first = await importCommercialKb(sql, root);
  await t.test('T1 facts and external references reconcile separately', async () => {
    assert.deepEqual([first.shards, first.external, first.facts], [89, 1, 4424]);
    assert.deepEqual(first.types, { SPEC_PARAM:3636, SOURCE_ROW:419, SOURCE_PROSE:308, DECISION:30,
      GEO_PROMPT:20, GAP:5, ANSWER:3, ESTIMATE_POLICY:1, MARKETING_CLAIM:1, RELEASE:1 });
    assert.deepEqual(first.permissions, { INTERNAL_DRAFT:4271, INTERNAL_EVIDENCE_REVIEW:95,
      INTERNAL_GOVERNANCE:37, CONTENT_PLANNING:20, LABELED_SCENARIO:1 });
    assert.equal(Object.keys(first.statuses).length, 27);
    assert.deepEqual(first.regions, { US_EU:4, EU:3, US:3, UNSCOPED:4414 });
    const [totals] = await sql`SELECT count(*)::int AS total, count(DISTINCT record_id)::int AS ids,
      count(*) FILTER (WHERE source_url <> '')::int AS urls FROM kb_records`;
    assert.deepEqual({...totals}, {total:4424, ids:4424, urls:0});
  });
  await t.test('T2 import grants no public permission', async () => {
    assert.equal((await sql`SELECT count(*)::int AS n FROM kb_records WHERE publishable`)[0].n, 0);
  });
  await t.test('T3 raw statuses retain their mapped state, missing rows fail closed', async () => {
    const rows = await sql`SELECT DISTINCT record_status, normalized_state FROM kb_records`;
    for (const r of rows) {
      const expected = r.record_status.startsWith('HISTORICAL') ? 'RETIRED'
        : ['ORIGINAL_NUMBER_MATCHED','ORIGINAL_DOCUMENT_READ'].includes(r.record_status) ? 'CANDIDATE' : 'BLOCKED';
      assert.equal(r.normalized_state, expected, r.record_status);
    }
    assert.equal(resolveState('UNREGISTERED', new Map()), 'BLOCKED');
  });
  const bytes = async () => Buffer.from(JSON.stringify(await sql`SELECT * FROM kb_records ORDER BY record_id COLLATE "C"`));
  await t.test('T7 replay preserves every database row and digest', async () => {
    const before = await bytes();
    assert.deepEqual(await importCommercialKb(sql, root), first);
    const after = await bytes();
    assert.ok(before.equals(after));
    t.diagnostic('Ordered SQL rows SHA256 ' + createHash('sha256').update(after).digest('hex'));
    const [sample] = await sql`SELECT record_id,content_hash FROM kb_records ORDER BY record_id LIMIT 1`;
    await sql`UPDATE kb_records SET content_hash = repeat('0',64) WHERE record_id=${sample.record_id}`;
    await assert.rejects(importCommercialKb(sql, root), /hash/i);
    await sql`UPDATE kb_records SET content_hash=${sample.content_hash} WHERE record_id=${sample.record_id}`;
  });
  // All 74 originals are prose. Exercise a separate synthetic row; no R16 fact receives approval.
  const fact = {record_id:'fixture-spec',cfg_id:'',record_type:'SPEC_PARAM',display_title:'Test only',item_label:'',
    source_value:'Synthetic test value',commercial_copy:'',record_status:'SOURCE_DRAFT',use_permission:'INTERNAL_DRAFT',
    scope_text:'',source_family:'',requested_family:'',source_locator:'',source_doc_ref:'',source_snapshot_ref:'',source_url:''};
  const row = {...fact,content_hash:createHash('sha256').update(JSON.stringify(fact)).digest('hex'),region_scope:'UNSCOPED'};
  await sql`INSERT INTO kb_records ${sql(row)}`;
  const review = {recordId:row.record_id,contentHash:row.content_hash,actor:'fixture reviewer',
    reason:'simulated promotion, private disposable schema',target:'US' as const,requiredForPage:'billboard-size-6098' as const};
  await assert.rejects(promoteKbRecord(sql,review),/cohort/);
  await assert.rejects(promoteKbRecord(sql,review,opusPreset),/region/i);
  await promoteKbRecord(sql,{...review,reviewedRegion:'US'},opusPreset);
  await importCommercialKb(sql,root);
  assert.equal((await sql`SELECT count(*)::int AS n FROM kb_promotions WHERE record_id=${row.record_id}`)[0].n, 1);
  assert.equal((await sql`SELECT publishable FROM kb_records WHERE record_id=${row.record_id}`)[0].publishable, true);
  const digest = createHash('sha256').update(statement).digest('hex');
  await sql`INSERT INTO claims VALUES ('test-claim',${statement},${digest},'US')`;
  await sql`INSERT INTO claim_bindings VALUES ('test-claim',${row.record_id})`;
  const [bound] = await readBoundClaims(sql,['test-claim']);
  assert.equal(bound.records[0].publishable,true);
  assert.equal(bound.records[0].region_scope,'US');
  const doc = fixture();
  const contentHash = artifactHash(doc);
  await sql`INSERT INTO interlock_work_items (id,lane,site,region,state) VALUES ('fixture',2,'US','US','APPROVED')`;
  await sql`INSERT INTO interlock_artifacts VALUES (${doc.artifactId},'fixture',${contentHash})`;
  const owner = {id:'fixture-owner',site:doc.site,artifactId:doc.artifactId,contentHash};
  await assert.rejects(releaseReviewedArtifact(sql,'fixture',doc,[],owner),/PASS/);
  assert.equal((await sql`SELECT count(*)::int AS n FROM interlock_releases`)[0].n,0);
  const result = await releaseReviewedArtifact(sql,'fixture',doc,[],owner,
    {...opusPreset,canonicalCitations:new Map([[row.record_id,url]])});
  assert.equal(result.state,'RELEASED');
  assert.equal((await sql`SELECT owner_receipt_id FROM interlock_releases WHERE id=${result.releaseId}`)[0].owner_receipt_id,owner.id);
});

test('Studio adapter keeps approval, task dependency and social parent version distinct', async () => {
  // Use throwaway rows in the migrated test DB, roll them back even on success.
  const id = randomUUID();
  const rollback = new Error('fixture complete');
  await assert.rejects(sql.begin(async tx => {
    await tx`SET LOCAL search_path TO public`;
    await tx`INSERT INTO sources (id,name,kind,enabled) VALUES (${id},'fixture','web_list',false)`;
    await tx`INSERT INTO articles (id,source_id,identity_key,url,title,discovered_at,timeline_at)
      VALUES (${id},${id},${id},'https://example.invalid','fixture',now(),now())`;
    await tx`INSERT INTO studio_tasks (id,request,state,created_by) VALUES (${id},'{}','received','fixture')`;
    await tx`INSERT INTO studio_drafts (id,task_id,article_id,document,status,version,updated_by)
      VALUES (${id},${id},${id},'{}','approved',2,'fixture')`;
    await tx`INSERT INTO studio_social_drafts (id,draft_id,parent_version,document,status,created_by,updated_by)
      VALUES (${id},${id},1,'{}','draft','fixture','fixture')`;
    assert.deepEqual(await readStudioWorkItem(tx,id),{id,version:2,state:'APPROVED',
      dependency:{taskId:id,state:'SATISFIED'},social:[{id,version:1,parentVersion:1,state:'OPEN'}]});
    throw rollback;
  }), error => error === rollback);
});
