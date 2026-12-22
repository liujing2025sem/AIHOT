import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildD6BridgeMetadata,
  D6_SERIES_BOM_GUARD,
  d6DownstreamAuthorityRecordSchema,
  d6UpstreamSupplierRecordSchema,
  EVIDENCE_IDENTITIES,
  evidenceIdentitySchema,
  extractUniversalCoreEnvelope,
  normalizeEvidenceIdentity,
  UNIVERSAL_CORE_ENVELOPE_FIELDS,
} from '@aihot/contracts/d6-bridge';
import {
  buildRoutingProofMatrix16,
  classifyNewsWindowBucket,
  D6_SCORING_CALIBRATION,
  routeEditorialValue,
  scoreEditorialValue,
} from '@aihot/contracts/editorial-value-score';

test('Ruling 1: 6-step first-match ladder covers all 10,201 [0..100]x[0..100] pairs and 16 cells with zero overlap or gap', () => {
  const matrix = buildRoutingProofMatrix16();
  assert.equal(matrix.length, 16);

  // Explicit boundary checks from Commander SCHEMA-SPEC-v1.0
  assert.deepEqual(routeEditorialValue(100, 100, { hardReject: true }), {
    routing_tier: 'D_DROP_NOISE',
    routing_fallback_reason: 'T08_HARD_REJECT',
    matched_step: 1,
    matched_rule: 'STEP_1_HARD_REJECT_T08',
  });
  assert.deepEqual(routeEditorialValue(75, 70), {
    routing_tier: 'S_DUAL_PRIORITY',
    routing_fallback_reason: null,
    matched_step: 2,
    matched_rule: 'STEP_2_S_DUAL_PRIORITY',
  });
  // Step 3: Fresh vs expired/undated for D6-U (30d) and D6-D (14d)
  assert.equal(routeEditorialValue(72, 60, { subLedger: 'D6-U', publishedAt: '2026-11-01', ageDays: 30 }).routing_tier, 'A_TASTE_NEWS');
  assert.deepEqual(routeEditorialValue(72, 60, { subLedger: 'D6-U', publishedAt: '2026-10-01', ageDays: 31 }), {
    routing_tier: 'C_WATCH_REFERENCE',
    routing_fallback_reason: 'EXPIRED_OR_UNDATED_TASTE',
    matched_step: 3,
    matched_rule: 'STEP_3B_EXPIRED_OR_UNDATED_TASTE',
  });
  assert.equal(routeEditorialValue(80, 40, { subLedger: 'D6-D', publishedAt: '2026-11-10', ageDays: 14 }).routing_tier, 'A_TASTE_NEWS');
  assert.equal(
    routeEditorialValue(80, 40, { subLedger: 'D6-D', publishedAt: '2026-11-09', ageDays: 15 }).routing_fallback_reason,
    'EXPIRED_OR_UNDATED_TASTE',
  );
  assert.equal(
    routeEditorialValue(80, 40, { subLedger: 'D6-U', publishedAt: null, ageDays: 5 }).routing_fallback_reason,
    'EXPIRED_OR_UNDATED_TASTE',
  );

  // Step 4A (standard B) & Step 4B (NEAR_S_BAND closing T=72,C=72 and T=72,C=80)
  assert.deepEqual(routeEditorialValue(60, 80), {
    routing_tier: 'B_COMMERCIAL_EVERGREEN',
    routing_fallback_reason: null,
    matched_step: 4,
    matched_rule: 'STEP_4A_STANDARD_B_EVERGREEN',
  });
  for (const [t, c] of [[72, 72], [72, 80], [74, 73]] as const) {
    assert.deepEqual(routeEditorialValue(t, c), {
      routing_tier: 'B_COMMERCIAL_EVERGREEN',
      routing_fallback_reason: 'NEAR_S_BAND',
      matched_step: 4,
      matched_rule: 'STEP_4B_NEAR_S_BAND_FALLBACK',
    });
  }

  // Step 5A & Step 5B (LOW_TASTE_MID_COMMERCIAL closing T=45,C=72)
  assert.deepEqual(routeEditorialValue(65, 72), {
    routing_tier: 'C_WATCH_REFERENCE',
    routing_fallback_reason: null,
    matched_step: 5,
    matched_rule: 'STEP_5A_STANDARD_C_WATCH',
  });
  assert.deepEqual(routeEditorialValue(45, 72), {
    routing_tier: 'C_WATCH_REFERENCE',
    routing_fallback_reason: 'LOW_TASTE_MID_COMMERCIAL',
    matched_step: 5,
    matched_rule: 'STEP_5B_LOW_TASTE_MID_COMMERCIAL_FALLBACK',
  });
  assert.deepEqual(routeEditorialValue(49, 49), {
    routing_tier: 'D_DROP_NOISE',
    routing_fallback_reason: null,
    matched_step: 6,
    matched_rule: 'STEP_6_D_DROP_NOISE_DEFAULT',
  });
  // Non-integer boundary (69, 70) must remain watertight in Step 5A (never fall through to D_DROP_NOISE)
  assert.deepEqual(routeEditorialValue(69.5, 40), {
    routing_tier: 'C_WATCH_REFERENCE',
    routing_fallback_reason: null,
    matched_step: 5,
    matched_rule: 'STEP_5A_STANDARD_C_WATCH',
  });
  assert.deepEqual(routeEditorialValue(40, 69.9), {
    routing_tier: 'C_WATCH_REFERENCE',
    routing_fallback_reason: null,
    matched_step: 5,
    matched_rule: 'STEP_5A_STANDARD_C_WATCH',
  });

  // Exhaustive sweep over every integer (T, C) in [0..100] x [0..100]
  let checked = 0;
  for (let t = 0; t <= 100; t++) {
    for (let c = 0; c <= 100; c++) {
      const fresh = routeEditorialValue(t, c, { subLedger: 'D6-U', publishedAt: '2026-11-20', ageDays: 3 });
      assert.ok(fresh.matched_step >= 2 && fresh.matched_step <= 6);
      if (t >= 75 && c >= 70) assert.equal(fresh.routing_tier, 'S_DUAL_PRIORITY');
      else if (t >= 70 && c < 70) assert.equal(fresh.routing_tier, 'A_TASTE_NEWS');
      else if ((t < 70 && c >= 75) || (t >= 70 && t < 75 && c >= 70)) assert.equal(fresh.routing_tier, 'B_COMMERCIAL_EVERGREEN');
      else if ((t >= 50 && t <= 69) || (c >= 50 && c <= 69) || (t < 50 && c >= 70 && c < 75)) assert.equal(fresh.routing_tier, 'C_WATCH_REFERENCE');
      else assert.equal(fresh.routing_tier, 'D_DROP_NOISE');
      checked++;
    }
  }
  assert.equal(checked, 10_201);
});

test('Ruling 2: locked 5-tier evidence_identity enum, legacy mapping, and strict provenance constraints', () => {
  assert.deepEqual(EVIDENCE_IDENTITIES, [
    'FIRST_PARTY_MEASURED',
    'SPEC_CATALOG_BOUND',
    'UPSTREAM_SUPPLIER_REF',
    'EXTERNAL_AUTHORITY_REF',
    'BENCHMARK_ONLY',
  ]);
  for (const id of EVIDENCE_IDENTITIES) assert.equal(evidenceIdentitySchema.parse(id), id);
  for (const legacy of ['UPSTREAM_COMPONENT', 'COMPETITOR_PEER_REF', 'REGULATORY_STANDARD_REF', 'INDUSTRY_MEDIA_REF']) {
    assert.equal(evidenceIdentitySchema.safeParse(legacy).success, false);
  }
  assert.equal(normalizeEvidenceIdentity('UPSTREAM_COMPONENT'), 'UPSTREAM_SUPPLIER_REF');
  assert.equal(normalizeEvidenceIdentity('COMPETITOR_PEER_REF'), 'BENCHMARK_ONLY');
  assert.equal(normalizeEvidenceIdentity('REGULATORY_STANDARD_REF'), 'EXTERNAL_AUTHORITY_REF');
  assert.equal(normalizeEvidenceIdentity('INDUSTRY_MEDIA_REF'), 'EXTERNAL_AUTHORITY_REF');
  assert.throws(() => normalizeEvidenceIdentity('INVENTED_TIER'), RangeError);

  const meta = buildD6BridgeMetadata({
    evidenceIdentity: 'UPSTREAM_COMPONENT',
    linkedD5GeoIds: ['CS-GEO-041', 'CS-GEO-041'],
    linkedChipshowSeries: ['C-Slim', 'C-Smart'],
    linkedD1CfgIds: ['CFG-473ae8f2d53f-T01'],
  });
  assert.equal(meta.evidence_identity, 'UPSTREAM_SUPPLIER_REF');
  assert.equal(meta.series_link_scope, D6_SERIES_BOM_GUARD);
  assert.deepEqual(meta.linked_d5_geo_ids, ['CS-GEO-041']);
});

test('Ruling 3 & 12-field Universal Core Envelope: optional basis passthrough, PENDING_PHASE4_CALIBRATION, ext_payload & quote <= 240', () => {
  assert.equal(UNIVERSAL_CORE_ENVELOPE_FIELDS.length, 12);
  assert.equal(D6_SCORING_CALIBRATION.calibration_status, 'PENDING_PHASE4_CALIBRATION');

  // Never fabricate taste_basis when omitted
  const scoredWithoutTasteBasis = scoreEditorialValue({
    taste: 78,
    buyerPain: 'core',
    competitorGap: 'missing_boundary',
    grounding: 'internal_only',
    citability: 'multiple_blocks',
    subLedger: 'D6-U',
    publishedAt: '2026-11-15',
    ageDays: 9,
    recentPriority: false,
    existingPageGap: false,
  });
  assert.equal('taste_basis' in scoredWithoutTasteBasis, false);
  assert.equal(scoredWithoutTasteBasis.commercialScore, 73);
  assert.equal(scoredWithoutTasteBasis.routingTier, 'S_DUAL_PRIORITY');
  assert.equal(scoredWithoutTasteBasis.recordStatus, 'NEEDS_FIRST_PARTY_EVIDENCE');
  assert.equal(scoredWithoutTasteBasis.calibrationStatus, 'PENDING_PHASE4_CALIBRATION');

  // Passthrough taste_basis verbatim when provided
  const tasteBasis = { content_type: 'product_launch' as const, axes: { sig: 8, nov: 8, cred: 9, reson: 8, act: 9 } };
  const scoredWithBasis = scoreEditorialValue({
    taste: 84,
    buyerPain: 'core',
    competitorGap: 'documented_vacancy',
    grounding: 'public_verified',
    citability: 'multiple_blocks',
    subLedger: 'D6-U',
    publishedAt: null,
    ageDays: null,
    recentPriority: true,
    existingPageGap: false,
    tasteBasis,
  });
  assert.deepEqual(scoredWithBasis.taste_basis, tasteBasis);
  assert.equal(scoredWithBasis.commercial_basis.freshness_urgency, 0);
  assert.equal(classifyNewsWindowBucket('D6-U', null, 5), null);

  // Upstream record with extensible category & ext_payload
  const upstream = d6UpstreamSupplierRecordSchema.parse({
    record_id: 'UP-EXT-001',
    sub_domain: 'D6',
    entity_type: 'upstream_spec',
    record_status: 'NEEDS_FIRST_PARTY_EVIDENCE',
    evidence_identity: 'UPSTREAM_SUPPLIER_REF',
    verification_status: 'verified_primary',
    source_url: 'https://www.meanwell.com/news.aspx?c=1',
    published_at: '2026-11-12',
    linked_d1_cfg_ids: ['CFG-473ae8f2d53f-T01'],
    linked_d1_kb_ids: [],
    linked_d5_geo_ids: ['CS-GEO-041'],
    schema_version: 'd6.u.v2',
    vendor: 'MEAN WELL',
    category: 'power_supply',
    model_or_version: 'UHP-500-4.2',
    lifecycle_stage: 'mass_production',
    delta_summary_zh: '明纬 UHP-500 窄型无风扇电源规格参考。',
    delta_specs_with_conditions: ['Efficiency up to 94% at 230VAC full load (component level only)'],
    caveats_or_limits: '单电源转换效率不直接推导为齐普整屏节电比例。',
    source_tier: 'T1',
    news_window_bucket: 'within_30d_brief_eligible',
    impacted_chipshow_lanes: ['blue_ocean'],
    taste_score: 74,
    commercial_score: 73,
    routing_tier: 'B_COMMERCIAL_EVERGREEN',
    routing_fallback_reason: 'NEAR_S_BAND',
    linked_chipshow_series: ['C-Slim'],
    series_link_scope: 'application_domain_reference_only_not_bom_claim',
    ext_payload: { power_factor: 0.95, fanless_conduction: true },
  });
  assert.equal(upstream.ext_payload.power_factor, 0.95);
  const envelope = extractUniversalCoreEnvelope(upstream);
  for (const field of UNIVERSAL_CORE_ENVELOPE_FIELDS) assert.ok(field in envelope);

  // Downstream EXTERNAL_AUTHORITY_REF record with <= 240 char quote check
  const downstreamBase = {
    record_id: 'DN-001',
    sub_domain: 'D6' as const,
    entity_type: 'downstream_reg' as const,
    record_status: 'ACTIVE' as const,
    evidence_identity: 'EXTERNAL_AUTHORITY_REF' as const,
    verification_status: 'verified_primary' as const,
    source_url: 'https://www.eia.gov/electricity/monthly/epm_table_grapher.php?t=epmt_5_6_a',
    published_at: '2026-10-23',
    linked_d1_cfg_ids: [],
    linked_d1_kb_ids: ['POLICY-AC02-30PCT-20261116'],
    linked_d5_geo_ids: ['CS-GEO-024'],
    schema_version: 'd6.d.v2',
    sub_track: 'regulation_tariff' as const,
    region: 'US' as const,
    buyer_roles: ['终端业主/DOOH媒体主'],
    entity_or_authority: 'U.S. EIA',
    event_fact_zh: 'EIA 表 5.6.A 列出 California 2026-08 商业电价 30.02 美分/kWh。',
    evidence_quote_en: 'California 29.75 30.92 30.02 29.24',
    procurement_implication_zh: '预算前须核对当地电力公司时段与需量电费账单。',
    linked_competitor_gap_ids: ['GAP-001'],
    source_tier: 'T1' as const,
    news_window_bucket: '15_to_184d_evergreen',
    impacted_chipshow_lanes: ['blue_ocean'],
    taste_score: 79,
    commercial_score: 80,
    routing_tier: 'S_DUAL_PRIORITY' as const,
    routing_fallback_reason: null,
  };
  assert.ok(d6DownstreamAuthorityRecordSchema.safeParse(downstreamBase).success);
  for (const [schema, record] of [[d6UpstreamSupplierRecordSchema, upstream], [d6DownstreamAuthorityRecordSchema, downstreamBase]] as const) {
    const undated = { ...record, published_at: null };
    const result = schema.safeParse(undated);
    assert.equal(result.success, false);
    assert.deepEqual(result.error.issues[0].path, ['news_window_bucket']);
    assert.equal(schema.safeParse({ ...undated, news_window_bucket: null }).success, true);
  }
  assert.equal(
    d6DownstreamAuthorityRecordSchema.safeParse({ ...downstreamBase, evidence_quote_en: 'x'.repeat(241) }).success,
    false,
  );
});
