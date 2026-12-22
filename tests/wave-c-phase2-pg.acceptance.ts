import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import postgres from 'postgres';
import './setup.ts';
import { artifactHash, sha256 } from '../packages/backend/src/geo-gate/index.ts';
import { createDerivedAtom } from '../packages/backend/src/kb-ingest/derived-atoms.ts';
import { bindArtifactMedia, registerMediaLineageAsset } from '../packages/backend/src/kb-ingest/media-lineage.ts';
import { wave12InterlockPreset } from '../packages/backend/src/kb-ingest/policy.ts';
import { syncTopicBridge322 } from '../packages/backend/src/kb-ingest/topic-bridge.ts';
import { releaseReviewedArtifact } from '../packages/backend/src/interlock/release.ts';
import { fixture, statement, url } from './wave-c-fixture.ts';

const schema = 'wavec_p2_' + randomUUID().replaceAll('-', '');
const sql = postgres(process.env.DATABASE_URL!, { connection: { search_path: schema }, onnotice: () => {} });

before(async () => {
  await sql`CREATE SCHEMA ${sql(schema)}`;
  const dir = new URL('../database/migrations/', import.meta.url);
  const files = (await readdir(dir)).filter(n => /^(010[789]|011[0-8])_/.test(n)).sort();
  assert.equal(files.length, 12, 'Expected 12 Wave-C migrations 0107..0118');
  for (const name of files) {
    await sql.unsafe(await readFile(new URL(name, dir), 'utf8'));
  }
});

after(async () => {
  try { await sql`DROP SCHEMA ${sql(schema)} CASCADE`; }
  finally { await sql.end(); }
});

test('T9-T11 Wave-C Phase-2 PG acceptance: Derived Atomization 0115, Dual-Hash Media Lineage 0116-0117, 322 Topic Bridge 0118', async t => {
  // T10: Opus 5.5 Derived Atomization (0115) keeps SOURCE_PROSE parent publishable=false
  await t.test('T10 derived atomization binds atomic SPEC_PARAM to SOURCE_PROSE parent without publishing prose', async () => {
    const proseFact = {
      record_id: 'prose-parent-01', cfg_id: 'CFG-01', record_type: 'SOURCE_PROSE',
      display_title: 'Raw factory paragraph', item_label: 'Cabinet', source_value: 'Full prose paragraph...',
      commercial_copy: '', record_status: 'ORIGINAL_DOCUMENT_READ', use_permission: 'INTERNAL_DRAFT',
      scope_text: 'US', source_family: 'spec', requested_family: 'spec', source_locator: 'doc#1',
      source_doc_ref: 'doc', source_snapshot_ref: 'snap', source_url: '',
      content_hash: sha256('prose-parent-01'), normalized_state: 'CANDIDATE', region_scope: 'US', publishable: false,
    };
    await sql`INSERT INTO kb_records ${sql(proseFact)}`;

    const atom = await createDerivedAtom(sql, {
      atomId: 'atom-01',
      parentRecordId: 'prose-parent-01',
      atomType: 'SPEC_PARAM',
      snippetText: 'Front service opening Clear 220x150 mm, total depth 98 mm under ADA 101.6 mm limit.',
      regionScope: 'US',
      canonicalUrl: 'https://www.chipshowledusa.com/products/c-slim-spec/',
      reviewer: 'S5-Interlock-QA',
      publishable: true,
    });
    assert.equal(atom.parent_record_id, 'prose-parent-01');
    assert.equal(atom.publishable, true);
    const [parent] = await sql`SELECT publishable FROM kb_records WHERE record_id = 'prose-parent-01'`;
    assert.equal(parent.publishable, false);

    // Reject non-Chipshow canonical URL and www.chipshow.eu
    await assert.rejects(createDerivedAtom(sql, {
      atomId: 'atom-bad-url', parentRecordId: 'prose-parent-01', atomType: 'ANSWER',
      snippetText: 'Bad URL test', regionScope: 'EU', canonicalUrl: 'https://www.chipshow.eu/guide/', reviewer: 'qa',
    }), /non-www/);
  });

  // T9 & T11: DB-level CHECK constraints on media_lineage_assets (0116), topic_bridge_322 (0118), and REPEATABLE READ release
  await t.test('T9 & T11 DB checks block dirty F7 / quarantined IMG-0006 and enforce VMS & 322-topic bridge inside release', async () => {
    // DB CHECK must reject ocr_pixel_cjk_clean=false + publishable=true
    await assert.rejects(registerMediaLineageAsset(sql, {
      asset_id: 'CS-SRC-DIRTY-CJK',
      source_origin: 'HOME_SQLITE_VAULT',
      source_sha256: sha256('src-dirty'),
      derivative_sha256: sha256('jpg-dirty'),
      webp_sha256: sha256('webp-dirty'),
      ocr_pixel_cjk_clean: false,
      exif_stripped: true,
      quarantine_state: 'APPROVED',
      region_scope: 'GLOBAL',
      vms_roadway_only: false,
      publishable: true,
    }));

    // DB CHECK must reject quarantined IMG-0006 even if flags forged true
    await assert.rejects(sql`
      INSERT INTO media_lineage_assets
        (asset_id, source_origin, source_sha256, derivative_sha256, webp_sha256,
         ocr_pixel_cjk_clean, exif_stripped, quarantine_state, region_scope, vms_roadway_only, publishable)
      VALUES
        ('CS-MEDIA-W2-IMG-0006', 'COMPANY_NAS_BAY0', ${sha256('a')}, ${sha256('b')}, ${sha256('c')},
         true, true, 'APPROVED', 'GLOBAL', false, true)`);

    // Register a clean F7 asset AND a roadway-only VMS asset
    await registerMediaLineageAsset(sql, {
      asset_id: 'CS-SRC-0846',
      source_origin: 'HOME_SQLITE_VAULT',
      source_sha256: sha256('src-0846'),
      derivative_sha256: sha256('jpg-0846'),
      webp_sha256: sha256('webp-0846'),
      ocr_pixel_cjk_clean: true,
      exif_stripped: true,
      quarantine_state: 'APPROVED',
      region_scope: 'GLOBAL',
      vms_roadway_only: false,
      publishable: true,
    });
    await registerMediaLineageAsset(sql, {
      asset_id: 'CS-MEDIA-W2-IMG-0059',
      source_origin: 'COMPANY_NAS_BAY0',
      source_sha256: sha256('src-0059'),
      derivative_sha256: sha256('jpg-0059'),
      webp_sha256: sha256('webp-0059'),
      ocr_pixel_cjk_clean: true,
      exif_stripped: true,
      quarantine_state: 'APPROVED',
      region_scope: 'GLOBAL',
      vms_roadway_only: true,
      publishable: true,
    });

    // Seed verified KB record + claim + work item + artifact
    const kbRow = {
      record_id: 'p2-spec-01', cfg_id: '', record_type: 'SPEC_PARAM', display_title: 'P2 Spec',
      item_label: 'CAD', source_value: 'Verified spec', commercial_copy: '',
      record_status: 'ORIGINAL_NUMBER_MATCHED', use_permission: 'INTERNAL_EVIDENCE_REVIEW',
      scope_text: 'US', source_family: 'spec', requested_family: 'spec', source_locator: 's1',
      source_doc_ref: 'd1', source_snapshot_ref: 'sn1', source_url: url,
      content_hash: sha256('p2-spec-01'), normalized_state: 'VERIFIED', region_scope: 'US', publishable: true,
    };
    await sql`INSERT INTO kb_records ${sql(kbRow)}`;
    await sql`INSERT INTO kb_promotions (record_id, actor, from_state, to_state, reason, neutral_physical_spec, target_site)
      VALUES ('p2-spec-01', 'S5-QA', 'CANDIDATE', 'VERIFIED', 'Wave-C Phase-2 test', false, 'US')`;
    await sql`INSERT INTO claims VALUES ('test-claim', ${statement}, ${createHash('sha256').update(statement).digest('hex')}, 'US')`;
    await sql`INSERT INTO claim_bindings VALUES ('test-claim', 'p2-spec-01')`;

    const doc = fixture();
    const contentHash = artifactHash(doc);
    await sql`INSERT INTO interlock_work_items (id, lane, site, region, state) VALUES ('wi-p2', 2, 'US', 'US', 'APPROVED')`;
    await sql`INSERT INTO interlock_artifacts VALUES (${doc.artifactId}, 'wi-p2', ${contentHash})`;
    const owner = { id: 'owner-p2', site: doc.site, artifactId: doc.artifactId, contentHash };

    // Sync 322-topic read-only bridge (idempotent + hash-locked)
    const sqliteSha = '333177a88c80464e000000000000000000000000000000000000000000000002';
    const bridgeSnap = {
      source_sqlite_sha256: sqliteSha,
      topics: [{
        question_id: 'CS-KBQ-321',
        slug: '22-led-video-wall-architectural-cad-submittal-checklist',
        owner_site: 'US' as const,
        topic_status: 'READY_FOR_REVIEW' as const,
        is_vms_topic: false,
        work_item_id: 'wi-p2',
      }],
    };
    assert.equal((await syncTopicBridge322(sql, bridgeSnap)).synced, 1);
    assert.equal((await syncTopicBridge322(sql, bridgeSnap)).synced, 1); // idempotent replay
    await assert.rejects(syncTopicBridge322(sql, { ...bridgeSnap, source_sqlite_sha256: sha256('tampered') }), /conflict/);

    // Binding roadway VMS photo to non-VMS commercial article MUST fail release
    await bindArtifactMedia(sql, {
      artifact_id: doc.artifactId,
      asset_id: 'CS-MEDIA-W2-IMG-0059',
      article_is_vms: false,
      public_jpg_url: 'https://www.chipshowledusa.com/media/figures/vms-bad.jpg',
      public_webp_url: 'https://www.chipshowledusa.com/media/figures/vms-bad.webp',
      jsonld_sha256: sha256('vms-bad-jsonld'),
    });
    await assert.rejects(releaseReviewedArtifact(sql, 'wi-p2', doc, [], owner, wave12InterlockPreset), /PASS/);

    // Replace binding with clean F7 non-VMS factory photo -> release MUST PASS
    await sql`DELETE FROM artifact_media_bindings WHERE artifact_id = ${doc.artifactId}`;
    await bindArtifactMedia(sql, {
      artifact_id: doc.artifactId,
      asset_id: 'CS-SRC-0846',
      article_is_vms: false,
      public_jpg_url: 'https://www.chipshowledusa.com/media/figures/chipshow-bga-solder-void-xray-inspection.jpg',
      public_webp_url: 'https://www.chipshowledusa.com/media/figures/chipshow-bga-solder-void-xray-inspection.webp',
      jsonld_sha256: sha256('clean-jsonld'),
    });
    const released = await releaseReviewedArtifact(sql, 'wi-p2', doc, [], owner, wave12InterlockPreset);
    assert.equal(released.state, 'RELEASED');
    assert.equal(released.verdict?.status, 'PASS');
  });
});
