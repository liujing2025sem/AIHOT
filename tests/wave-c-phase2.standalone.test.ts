import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateRelease, sha256, type TopicBridgeBinding } from '../packages/backend/src/geo-gate/index.ts';
import type { BoundMediaAsset } from '../packages/backend/src/geo-gate/media.ts';
import { assertCommunitySignalIsolated } from '../packages/backend/src/kb-ingest/topic-bridge.ts';
import { wave12InterlockPreset } from '../packages/backend/src/kb-ingest/policy.ts';
import { attest, fixture } from './wave-c-fixture.ts';

function cleanMedia(overrides: Partial<BoundMediaAsset> = {}): BoundMediaAsset {
  return {
    asset_id: 'CS-SRC-0846',
    source_origin: 'HOME_SQLITE_VAULT',
    source_sha256: sha256('raw-source-bytes'),
    derivative_sha256: sha256('exif-stripped-jpg-bytes'),
    webp_sha256: sha256('exif-stripped-webp-bytes'),
    ocr_pixel_cjk_clean: true,
    exif_stripped: true,
    quarantine_state: 'APPROVED',
    region_scope: 'GLOBAL',
    vms_roadway_only: false,
    publishable: true,
    public_jpg_url: 'https://www.chipshowledusa.com/media/figures/chipshow-bga-solder-void-xray-inspection.jpg',
    public_webp_url: 'https://www.chipshowledusa.com/media/figures/chipshow-bga-solder-void-xray-inspection.webp',
    jsonld_sha256: sha256('jsonld-image-object'),
    ...overrides,
  };
}

function cleanBridge(overrides: Partial<TopicBridgeBinding> = {}): TopicBridgeBinding {
  return {
    question_id: 'CS-KBQ-321',
    slug: '22-led-video-wall-architectural-cad-submittal-checklist',
    owner_site: 'US',
    source_sqlite_sha256: '333177a88c80464e000000000000000000000000000000000000000000000001',
    bridge_mode: 'READ_ONLY_MIRROR',
    topic_status: 'READY_FOR_REVIEW',
    is_vms_topic: false,
    community_signal_scope: 'TOPIC_ONLY',
    ...overrides,
  };
}

test('T8 Wave-12 v2.2 dual-hash media lineage, F7 OCR CJK, VMS lock, and US/EU hard regulatory interlock', () => {
  const passDoc = fixture();
  passDoc.mediaAssets = [cleanMedia()];
  passDoc.topicBridge = cleanBridge();
  attest(passDoc);
  const passVerdict = evaluateRelease(passDoc, wave12InterlockPreset);
  assert.equal(passVerdict.status, 'PASS', JSON.stringify(passVerdict));

  const mediaCases: [string, Partial<BoundMediaAsset>][] = [
    ['MEDIA_DUAL_HASH', { source_sha256: 'not-a-hash' }],
    ['MEDIA_DUAL_HASH', { derivative_sha256: 'short' }],
    ['MEDIA_DUAL_HASH', { webp_sha256: 'A'.repeat(64) }],
    ['MEDIA_DUAL_HASH', { jsonld_sha256: 'short' }],
    ['MEDIA_QUARANTINED', { publishable: false }],
    ['MEDIA_F7_OCR_CJK', { ocr_pixel_cjk_clean: false }],
    ['MEDIA_EXIF_NOT_STRIPPED', { exif_stripped: false }],
    ['MEDIA_QUARANTINED', { asset_id: 'CS-MEDIA-W2-IMG-0006' }],
    ['MEDIA_QUARANTINED', { asset_id: 'CS-MEDIA-W2-IMG-0008' }],
    ['MEDIA_QUARANTINED', { asset_id: 'CS-MEDIA-W2-VID-0179' }],
    ['MEDIA_QUARANTINED', { quarantine_state: 'QUARANTINED' }],
    ['MEDIA_REGION', { region_scope: 'EU' }],
    ['MEDIA_VMS_MISUSE', { asset_id: 'CS-MEDIA-W2-IMG-0055', vms_roadway_only: true }],
    ['MEDIA_SITE_URL', { public_jpg_url: 'https://chipshow.eu/media/figures/wrong-site.jpg' }],
  ];
  for (const [expectedRule, patch] of mediaCases) {
    const d = fixture();
    d.mediaAssets = [cleanMedia(patch)];
    d.topicBridge = cleanBridge();
    attest(d);
    const v = evaluateRelease(d, wave12InterlockPreset);
    assert.equal(v.status, 'FAIL', expectedRule);
    assert.ok(v.failures.includes(expectedRule), `${expectedRule} not in ${v.failures.join(',')}`);
  }

  // Missing media when wave12InterlockPreset requires media lineage
  const noMedia = fixture();
  attest(noMedia);
  assert.ok(evaluateRelease(noMedia, wave12InterlockPreset).failures.includes('MEDIA_LINEAGE_MISSING'));

  // Roadway VMS photo IS allowed when isVmsTopic=true (e.g., CS-GEO-004)
  const vmsDoc = fixture();
  vmsDoc.isVmsTopic = true;
  vmsDoc.mediaAssets = [cleanMedia({ asset_id: 'CS-MEDIA-W2-IMG-0055', vms_roadway_only: true })];
  vmsDoc.topicBridge = cleanBridge({ question_id: 'CS-GEO-004', is_vms_topic: true });
  attest(vmsDoc);
  assert.equal(evaluateRelease(vmsDoc, wave12InterlockPreset).status, 'PASS');

  // EN 12966 rejected on non-VMS global/EU commercial articles
  const nonVmsEn12966 = fixture();
  nonVmsEn12966.site = 'EU';
  nonVmsEn12966.url = 'https://chipshow.eu/test-fixture/guide/';
  nonVmsEn12966.claims[0].site = 'EU';
  nonVmsEn12966.claims[0].records[0].region_scope = 'EU';
  nonVmsEn12966.markdown += '\n\nReference EN 12966 optical grading for indoor lobby.';
  attest(nonVmsEn12966);
  assert.ok(evaluateRelease(nonVmsEn12966).failures.includes('VMS_STANDARD_MISUSE'));

  // US site rejects 110V, ErP, UKCA, 50Hz, Netherlands EU warehouse, quarantined patent US10009589B2
  for (const [rule, snippet] of [
    ['OBSOLETE_VOLTAGE', 'Runs on 110V AC mains.'],
    ['REGION_TEXT', 'Complies with ErP and 50 Hz mains.'],
    ['REGION_TEXT', 'Shipped from Netherlands EU local warehouse.'],
    ['QUARANTINED_PATENT', 'Covered by patent US10009589B2.'],
  ] as const) {
    const d = fixture();
    d.markdown += '\n\n' + snippet;
    attest(d);
    assert.ok(evaluateRelease(d).failures.includes(rule), rule);
  }

  // Topic bridge read-only & community signal anti-laundering
  const badBridge = fixture();
  badBridge.mediaAssets = [cleanMedia()];
  badBridge.topicBridge = cleanBridge({ bridge_mode: 'WRITABLE', community_signal_scope: 'FIRST_PARTY_MEASURED', owner_site: 'EU' });
  attest(badBridge);
  const bv = evaluateRelease(badBridge, wave12InterlockPreset);
  assert.ok(bv.failures.includes('TOPIC_BRIDGE_READONLY'));
  assert.ok(bv.failures.includes('TOPIC_BRIDGE_SIGNAL_SCOPE'));
  assert.ok(bv.failures.includes('TOPIC_BRIDGE_SITE'));

  assert.doesNotThrow(() => assertCommunitySignalIsolated({
    sub_domain: 'D4', evidence_identity: 'BENCHMARK_ONLY', record_status: 'HOLD', usage_scope: 'TOPIC_ONLY',
  }));
  assert.throws(() => assertCommunitySignalIsolated({
    sub_domain: 'D4', evidence_identity: 'FIRST_PARTY_MEASURED', record_status: 'HOLD', usage_scope: 'TOPIC_ONLY',
  }), /Community signal contract violation/);
});
