import { compareNoticeHistory, compareTenderNoticeVersions, noticeDeadlineLabel, noticeVersionsSchema, parseNoticeClauses } from '@aihot/contracts/tender-notice';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AiCitationSnapshotSchema,
  buildCadConversionCalloutEn,
  buildLlmsTxtEntry,
  buildPreBidChecklistEn,
  buildRfiClarificationBlockEn,
  CHIPSHOW_CRM_WIN_BASELINE,
  CHIPSHOW_WAREHOUSE_STOCK_SERIES,
  evaluateCommercialConversionReadiness,
  evaluateProjectBidMaterialCheck,
  latestPlatformCitationStatus,
  PROJECT_BID_RULES_VERSION,
  PublishedGeoOutcomeSchema,
  recordAiCitationCheckCommand,
  summarizeGeoOutcomes,
  upsertPublishedGeoOutcomeCommand,
  type PublishedGeoOutcomeView,
} from '@aihot/contracts/studio-geo-revenue';
import * as seoGeoBarrel from '@aihot/contracts/studio-seo-geo';
import * as rootBarrel from '@aihot/contracts';

test('studio-geo-revenue exports are re-exported cleanly via studio-seo-geo and root index', () => {
  assert.equal(seoGeoBarrel.CHIPSHOW_CRM_WIN_BASELINE?.wonDealsTotal, 1367);
  assert.equal(rootBarrel.evaluateCommercialConversionReadiness, evaluateCommercialConversionReadiness);
  assert.equal(seoGeoBarrel.seoGeoBoardOptions.parse({ view: 'outcomes' }).view, 'outcomes');
});

test('CRM win baseline preserves exact verified 2026-11-24 figures with FIRST_PARTY_MEASURED identity', () => {
  assert.ok(CHIPSHOW_CRM_WIN_BASELINE);
  assert.equal(CHIPSHOW_CRM_WIN_BASELINE.evidenceIdentity, 'FIRST_PARTY_MEASURED');
  assert.equal(CHIPSHOW_CRM_WIN_BASELINE.asOf, '2026-11-24');
  assert.equal(CHIPSHOW_CRM_WIN_BASELINE.wonDealsTotal, 1367);
  assert.equal(CHIPSHOW_CRM_WIN_BASELINE.smbSweetSpotSharePct, 78.79);
  assert.equal(CHIPSHOW_CRM_WIN_BASELINE.cadAndSizingShareOfSupportedWonPct, 80.19);
  assert.equal(CHIPSHOW_CRM_WIN_BASELINE.localStockSharePct, 37.81);
  assert.deepEqual(CHIPSHOW_WAREHOUSE_STOCK_SERIES, ['C-Slim', 'C-Smart', 'C-Lite Plus', 'C-Max', 'C-Easy']);
});

test('PublishedGeoOutcomeSchema enforces Chipshow-owned domains and honest null/unmeasured defaults', () => {
  const valid = PublishedGeoOutcomeSchema.parse({
    id: 'out-1',
    draftId: 'draft-6098',
    draftVersion: 2,
    publishedUrl: 'https://www.chipshow.com/billboard-size-guide/',
    site: 'global',
    publishedAt: '2026-11-24',
    targetGeoTopicId: 'CS-GEO-041',
    linkedSeries: ['C-Slim'],
  });
  assert.equal(valid.qualifiedInquiriesCount, null);
  assert.deepEqual(valid.citations, []);
  assert.equal(valid.cadHookEnabled, true);
  const { citations, ...editable } = valid;
  assert.ok(upsertPublishedGeoOutcomeCommand.safeParse(editable).success);
  for (const reserved of [{ citations }, { qualifiedInquiriesCount: 3 }, { versionHistory: [] }, { updatedAt: '2026-11-24T10:00:00Z' }]) {
    assert.equal(upsertPublishedGeoOutcomeCommand.safeParse({ ...editable, ...reserved }).success, false);
  }

  for (const ownUrl of [
    'https://chipshow.com/guide/',
    'https://us.chipshowledusa.com/outdoor-led/',
    'https://www.chipshow.eu/c-slim/',
  ]) {
    assert.ok(upsertPublishedGeoOutcomeCommand.safeParse({
      draftId: 'd1', draftVersion: 1, publishedUrl: ownUrl, site: 'us', publishedAt: '2026-11-24',
    }).success);
  }
  for (const foreignUrl of [
    'https://unishineled.com/guide/',
    'https://chipshow.com.evil.example/page',
    'https://example.org/led-billboard',
    'ftp://chipshow.com/guide',
  ]) {
    assert.equal(upsertPublishedGeoOutcomeCommand.safeParse({
      draftId: 'd1', draftVersion: 1, publishedUrl: foreignUrl, site: 'global', publishedAt: '2026-11-24',
    }).success, false);
  }

  const snap = AiCitationSnapshotSchema.parse({
    platform: 'perplexity',
    query: 'outdoor LED billboard 6x3m cabinet weight vs steel load',
    status: 'cited',
    citedUrl: 'https://www.chipshow.com/billboard-size-guide/',
    checkedAt: '2026-11-24',
  });
  assert.equal(snap.status, 'cited');
  assert.ok(recordAiCitationCheckCommand.safeParse(snap).success);
  assert.equal(recordAiCitationCheckCommand.safeParse({ ...snap, id: 'manufactured' }).success, false);
  assert.ok(AiCitationSnapshotSchema.safeParse({ ...snap, id: 'stored', status: 'unmeasured' }).success);
  assert.equal(
    recordAiCitationCheckCommand.safeParse({
      platform: 'chatgpt',
      query: 'c-slim outdoor led power draw',
      status: 'unmeasured',
      checkedAt: '2026-11-24',
    }).success,
    false,
  );

  // Honest unmeasured aggregation: 0 checks -> all 4 platforms unmeasured; all null inquiries -> null total
  assert.deepEqual(latestPlatformCitationStatus([]), {
    chatgpt: 'unmeasured',
    perplexity: 'unmeasured',
    google_aio: 'unmeasured',
    gemini: 'unmeasured',
  });
  // Mixed UTC/offset timestamps & YYYY-MM-DD compare chronologically by epoch ms, not lexicographically
  const mixedOffsets = latestPlatformCitationStatus([
    { platform: 'chatgpt', query: 'c-slim 6x3m', status: 'absent', checkedAt: '2026-11-24T18:00:00+08:00' }, // 10:00Z
    { platform: 'chatgpt', query: 'c-slim 6x3m', status: 'cited', checkedAt: '2026-11-24T11:00:00Z' },       // 11:00Z (newer!)
    { platform: 'perplexity', query: 'c-slim 6x3m', status: 'mentioned', checkedAt: '2026-11-24' },           // 00:00Z
    { platform: 'perplexity', query: 'c-slim 6x3m', status: 'cited', checkedAt: '2026-11-24T01:00:00Z' },     // 01:00Z (newer!)
  ]);
  assert.equal(mixedOffsets.chatgpt, 'cited');
  assert.equal(mixedOffsets.perplexity, 'cited');
  const view1: PublishedGeoOutcomeView = {
    ...valid,
    latestApprovedDraftVersion: 3,
    needsRepublishSync: true,
    draftTitleEn: 'Billboard Size Guide',
    draftTitleZh: '广告牌尺寸指南',
    platformStatus: latestPlatformCitationStatus([]),
  };
  const summaryUnmeasured = summarizeGeoOutcomes([view1]);
  assert.equal(summaryUnmeasured.versionDriftCount, 1);
  assert.equal(summaryUnmeasured.qualifiedInquiriesTotal, null);
  assert.equal(summaryUnmeasured.citationDistribution.unmeasured, 4);

  const view2: PublishedGeoOutcomeView = {
    ...valid,
    id: 'out-2',
    citations: [snap],
    qualifiedInquiriesCount: 3,
    latestApprovedDraftVersion: 2,
    needsRepublishSync: false,
    draftTitleEn: 'Billboard Size Guide',
    draftTitleZh: '广告牌尺寸指南',
    platformStatus: latestPlatformCitationStatus([snap]),
  };
  const summaryMixed = summarizeGeoOutcomes([view1, view2]);
  assert.equal(summaryMixed.measuredInquiryPages, 1);
  assert.equal(summaryMixed.unmeasuredInquiryPages, 1);
  assert.equal(summaryMixed.qualifiedInquiriesTotal, 3);
  assert.equal(summaryMixed.citationDistribution.cited, 1);
  assert.equal(summaryMixed.citationDistribution.unmeasured, 7);
});

test('evaluateCommercialConversionReadiness scores 4/4 on CRM-backed clean copy and catches missing signals or leaks', () => {
  const strong = evaluateCommercialConversionReadiness({
    titleEn: 'Outdoor LED Billboard Sizing Guide (6x3m & 8x3m SMB Layouts)',
    bodyEn: [
      'Most commercial sign installations fall in the 5-15 sqm and <=30 sqm band, such as 6 m x 3 m (18 sqm) or 8 m x 3 m (24 sqm).',
      'Separate C-Slim cabinet net weight from required steel-structure load before permitting.',
      'Request a project CAD layout drawing and breaker sizing sheet by sharing your target width x height and pixel pitch.',
      'US/EU local warehouse spot-stock checks are available for C-Slim and C-Smart configurations subject to live inventory confirmation.',
      'Brightness guidance references OAAA and EN 12966 under EXTERNAL_AUTHORITY_REF, while cabinet ratings remain SPEC_CATALOG_BOUND.',
    ].join('\n'),
    linkedSeries: ['C-Slim', 'C-Smart'],
    structuredEvidenceRefs: [
      {
        id: 'spec-1',
        identity: 'SPEC_CATALOG_BOUND',
        sourceUrl: 'https://www.chipshow.com/billboard-size-guide/',
        verificationStatus: 'verified_primary',
        claim: 'C-Slim outdoor cabinet specs',
        quote: '6 m x 3 m (18 sqm) C-Slim cabinet net weight',
      },
      {
        id: 'ext-1',
        identity: 'EXTERNAL_AUTHORITY_REF',
        sourceUrl: 'https://oaaa.org/digital-brightness-guidance',
        verificationStatus: 'verified_primary',
        claim: 'OAAA luminance scope',
        quote: 'OAAA outdoor digital luminance guidance',
      },
    ],
    sourceUrl: 'https://www.chipshow.com/billboard-size-guide/',
  });
  assert.equal(strong.passedCount, 4);
  assert.equal(strong.scorePct, 100);
  assert.deepEqual(strong.detectedStockSeries, ['C-Slim', 'C-Smart']);
  assert.equal(strong.d6ComplianceSummary.valid5Tier, true);

  // Jumbo-only screen without stock series or CAD hook fails appropriately
  const jumboNonStock = evaluateCommercialConversionReadiness({
    titleEn: '500 sqm Stadium Scoreboard Concept',
    bodyEn: 'This 500 sqm C-Alloy stadium concept discusses local warehouse stock without matching stock series.',
    linkedSeries: ['C-Alloy'],
    evidenceIdentities: ['SPEC_CATALOG_BOUND'],
  });
  assert.equal(jumboNonStock.checks.find(c => c.id === 'smb_sweet_spot_math')?.passed, false);
  assert.equal(jumboNonStock.checks.find(c => c.id === 'cad_layout_hook')?.passed, false);
  assert.equal(jumboNonStock.checks.find(c => c.id === 'local_warehouse_spot_stock')?.passed, false);
  assert.equal(jumboNonStock.checks.find(c => c.id === 'local_warehouse_spot_stock')?.applicable, false);

  const sourceLink = evaluateCommercialConversionReadiness({
    titleEn:'Display', bodyEn:'[Source](https://example.org/notes(2026)/说明)',
  });
  assert.equal(sourceLink.d6ComplianceSummary.cjkLeak,false);
  // CJK, brand leak, hype, and legacy 4-tier enum are all caught
  for (const dirty of [
    { bodyEn: '6x3m CAD layout 汉字 leak', flag: 'cjkLeak' as const },
    { bodyEn: '6x3m CAD display 제조사', flag: 'cjkLeak' as const },
    { bodyEn: '6x3m CAD layout powered by AIHOT and Unishine', flag: 'brandLeak' as const },
    { bodyEn: '6x3m CAD layout from Hemao best in the world', flag: 'hypeLeak' as const },
  ]) {
    const res = evaluateCommercialConversionReadiness({ titleEn: 'Test', bodyEn: dirty.bodyEn });
    assert.equal(res.d6ComplianceSummary[dirty.flag], true);
    assert.equal(res.checks.find(c => c.id === 'evidence_and_zero_hype')?.passed, false);
  }
  const legacyEnum = evaluateCommercialConversionReadiness({
    titleEn: 'Upstream Spec',
    bodyEn: '6x3m CAD layout note.',
    evidenceIdentities: ['UPSTREAM_COMPONENT'],
  });
  assert.equal(legacyEnum.d6ComplianceSummary.valid5Tier, false);
  assert.deepEqual(legacyEnum.d6ComplianceSummary.legacyIdentitiesFound, ['UPSTREAM_COMPONENT']);
});

test('buildLlmsTxtEntry and buildCadConversionCalloutEn output zero CJK and zero forbidden brands', () => {
  const llms = buildLlmsTxtEntry({
    titleEn: 'Outdoor Billboard 尺寸 Guide by AIHOT Unishine Hemao 禾茂',
    url: 'https://www.chipshow.com/billboard-size-guide/',
    summaryEn: 'Split cabinet net weight vs steel load for 6x3m signs（含测试）.',
    linkedSeries: ['C-Slim'],
    geoTopicId: 'CS-GEO-041',
  });
  assert.doesNotMatch(llms, /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/);
  assert.doesNotMatch(llms, /\b(?:aihot|unishine|unishineled|hemao)\b/i);
  assert.ok(llms.startsWith('- [Outdoor Billboard Guide by](https://www.chipshow.com/billboard-size-guide/):'));
  assert.ok(llms.includes('(Series: C-Slim; Topic: CS-GEO-041)'));

  const calloutStock = buildCadConversionCalloutEn({
    titleEn: 'C-Slim Outdoor Billboard Guide',
    linkedSeries: ['C-Slim'],
    whatsappShortcode: 'CS-WA-6098-40B',
  });
  assert.doesNotMatch(calloutStock, /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/);
  assert.doesNotMatch(calloutStock, /\b(?:aihot|unishine|unishineled|hemao)\b/i);
  assert.ok(calloutStock.includes('US/EU (Netherlands) local warehouse spot-stock check'));
  assert.ok(calloutStock.includes('CS-WA-6098-40B'));

  // Non-stock series omits US/EU spot-stock line
  const calloutNonStock = buildCadConversionCalloutEn({
    titleEn: 'C-Alloy Custom VMS Guide AIHOT 禾茂',
    linkedSeries: ['C-Alloy'],
  });
  assert.doesNotMatch(calloutNonStock, /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/);
  assert.doesNotMatch(calloutNonStock, /\b(?:aihot|unishine|unishineled|hemao)\b/i);
  assert.ok(!calloutNonStock.includes('spot-stock'));

  // Generated callout itself passes SMB + CAD + stock checks when paired with C-Slim and verified bound evidence
  const selfCheck = evaluateCommercialConversionReadiness({
    titleEn: 'C-Slim 6x3m Outdoor Billboard Guide',
    bodyEn: calloutStock + '\nData is SPEC_CATALOG_BOUND.',
    linkedSeries: ['C-Slim'],
    structuredEvidenceRefs: [{
      id: 'd1-c-slim',
      identity: 'SPEC_CATALOG_BOUND',
      sourceUrl: 'https://www.chipshow.com/products/c-slim/',
      verificationStatus: 'verified_primary',
      claim: 'C-Slim catalog power and cabinet net weight',
      quote: '6 m x 3 m (18 sqm) C-Slim cabinet net weight',
    }],
  });
  assert.equal(selfCheck.passedCount, 4);
});

test('P0-1 regression: explicit negation, empty input, ftp URL, bare prose standards, and benchmark-only refs never false-positive', () => {
  // Exact reproducible false-positive case from v2.6 independent review
  const negated = evaluateCommercialConversionReadiness({
    titleEn: 'Procurement note',
    bodyEn: 'We cannot supply any 6 m x 3 m display. Do not request CAD layout. C-Slim is not in local stock. No EN 12966 compliance has been assessed.',
  });
  assert.equal(negated.passedCount, 0);
  assert.equal(negated.scorePct, 0);
  assert.equal(negated.checks.find(c => c.id === 'smb_sweet_spot_math')?.kind, 'content_hint');
  assert.equal(negated.checks.find(c => c.id === 'cad_layout_hook')?.kind, 'content_hint');
  assert.equal(negated.checks.find(c => c.id === 'local_warehouse_spot_stock')?.kind, 'content_hint');
  assert.equal(negated.checks.find(c => c.id === 'evidence_and_zero_hype')?.kind, 'structured_evidence');
  assert.equal(negated.d6ComplianceSummary.valid5Tier, false);
  assert.equal(negated.d6ComplianceSummary.hasStructuredEvidence, false);
  assert.equal(negated.d6ComplianceSummary.evidenceStatus, 'unassessed');

  // Additional negation tokens: can't, don't, without, never, excluded, unassessed, unavailable
  const moreNegations = evaluateCommercialConversionReadiness({
    titleEn: 'Exclusions',
    bodyEn: [
      "We can't supply 8 m x 3 m panels; <=30 sqm layouts are excluded.",
      "Don't request a CAD layout drawing; submittal drawing is unavailable.",
      'Without local stock, C-Smart fast dispatch is never offered and remains unassessed.',
    ].join(' '),
    linkedSeries: ['C-Smart'],
  });
  assert.equal(moreNegations.passedCount, 0);

  // Bare ftp:// sourceUrl and bare prose keywords never pass evidence_and_zero_hype
  const ftpCase = evaluateCommercialConversionReadiness({
    titleEn: 'Custom display',
    bodyEn: 'Request CAD layout for a 6 m x 3 m C-Slim display. Local stock available. See EN 12966 datasheet.',
    sourceUrl: 'ftp://example.org/random',
  });
  assert.equal(ftpCase.checks.find(c => c.id === 'evidence_and_zero_hype')?.passed, false);
  assert.equal(ftpCase.d6ComplianceSummary.valid5Tier, false);
  assert.equal(ftpCase.d6ComplianceSummary.validHttpSourceUrl, false);

  // Empty input distinguishes enumFormatValid (true) from hasStructuredEvidence (false)
  const empty = evaluateCommercialConversionReadiness({ titleEn: '', bodyEn: '' });
  assert.equal(empty.passedCount, 0);
  assert.equal(empty.d6ComplianceSummary.enumFormatValid, true);
  assert.equal(empty.d6ComplianceSummary.hasStructuredEvidence, false);
  assert.equal(empty.d6ComplianceSummary.valid5Tier, false);
  assert.equal(empty.d6ComplianceSummary.evidenceStatus, 'unassessed');

  // BENCHMARK_ONLY alone does not substantiate Chipshow capability claims
  const benchmarkOnly = evaluateCommercialConversionReadiness({
    titleEn: '6x3m C-Slim comparison',
    bodyEn: 'Compare 6 m x 3 m layouts and request CAD drawing with US/EU local stock check.',
    linkedSeries: ['C-Slim'],
    structuredEvidenceRefs: [{
      id: 'bench-1',
      identity: 'BENCHMARK_ONLY',
      sourceUrl: 'https://competitor.example.org/spec',
      publisher: 'Peer Brand',
      reuseMode: 'benchmark_internal_only',
    }],
  });
  assert.equal(benchmarkOnly.d6ComplianceSummary.hasStructuredEvidence, false);
  assert.equal(benchmarkOnly.d6ComplianceSummary.evidenceStatus, 'benchmark_only');
  assert.equal(benchmarkOnly.checks.find(c => c.id === 'evidence_and_zero_hype')?.passed, false);

  // Non-stock custom display with structured evidence is NOT penalized for inapplicable stock check
  const nonStockCustom = evaluateCommercialConversionReadiness({
    titleEn: 'Custom C-Alloy 6x3m Display Guide',
    bodyEn: 'Request a CAD layout drawing and steel-load summary for a 6 m x 3 m custom outdoor display.',
    linkedSeries: ['C-Alloy'],
    structuredEvidenceRefs: [{
      id: 'd1-1',
      identity: 'SPEC_CATALOG_BOUND',
      sourceUrl: 'https://www.chipshow.com/products/c-alloy/',
      verificationStatus: 'verified_primary',
      claim: 'C-Alloy custom outdoor cabinet specs',
      quote: 'C-Alloy custom outdoor cabinet weight and layout specs',
    }],
  });
  assert.equal(nonStockCustom.checks.find(c => c.id === 'local_warehouse_spot_stock')?.applicable, false);
  assert.equal(nonStockCustom.applicableCount, 3);
  assert.equal(nonStockCustom.notApplicableCount, 1);
  assert.equal(nonStockCustom.passedCount, 3);
  assert.equal(nonStockCustom.scorePct, 100);
});

test('P1-4 honest 3-denominator CRM baseline separates won deals, tech-supported won deals, and business orders', () => {
  assert.ok(CHIPSHOW_CRM_WIN_BASELINE);
  assert.equal(CHIPSHOW_CRM_WIN_BASELINE.sourceRef, 'crm_win_baseline_20261124.json');
  assert.equal(CHIPSHOW_CRM_WIN_BASELINE.denominators.length, 3);
  const byId = Object.fromEntries(CHIPSHOW_CRM_WIN_BASELINE.denominators.map(d => [d.id, d]));
  assert.equal(byId.smb_sweet_spot.summaryZh, '1,077 / 1,367 笔真实赢单 (78.79%)');
  assert.equal(byId.cad_layout_support.summaryZh, '85 / 106 笔已填技术支持赢单 (80.19%)');
  assert.equal(byId.local_warehouse_stock.summaryZh, '1,640 / 4,338 笔业务订单 (37.81%)');
});

test('P0-6 & P0-7 evaluateProjectBidMaterialCheck uses 3 tiers, applicability-before-evidence, real scope rules, addendum re-flagging, and NO fake total %', () => {
  // Tier 1: no_project_context -> generic template, no fake total %
  const noCtx = evaluateProjectBidMaterialCheck();
  assert.equal(noCtx.rulesVersion, PROJECT_BID_RULES_VERSION);
  assert.equal(noCtx.tier, 'no_project_context');
  assert.equal('scorePct' in noCtx, false);
  assert.equal('readinessPct' in noCtx, false);
  assert.equal(noCtx.counts.ready, 0);
  assert.equal(noCtx.counts.resolveBeforeSubmittal, 0);
  assert.ok(noCtx.counts.ownerConfirm > 0);
  assert.equal(noCtx.topGaps.length, 3);

  // Tier 2: requirements_without_materials -> structured gap list with applicability evaluated first
  const reqOnly = evaluateProjectBidMaterialCheck({
    context: {
      projectRef: 'EU-HWY-VMS-2026-04',
      jurisdiction: 'EU',
      scenario: 'roadway_vms',
      mountingType: 'fixed_installation',
      proposedSeries: ['C-Alloy'],
      proposedModel: 'C-Alloy-P10',
      requestedStandards: ['EN 12966:2014+A1:2018', 'CE EN 55032'],
      submissionDeadline: '2026-12-15 17:00 CET',
    },
  });
  assert.equal(reqOnly.tier, 'requirements_without_materials');
  assert.equal(reqOnly.items.find(i => i.id === 'en_12966_roadway_vms')?.applicability, 'applicable');
  assert.equal(reqOnly.items.find(i => i.id === 'en_12966_roadway_vms')?.evidence, 'missing');
  assert.equal(reqOnly.items.find(i => i.id === 'ul_safety_certification')?.applicability, 'not_applicable');
  assert.equal(reqOnly.items.find(i => i.id === 'ul_safety_certification')?.evidence, null);
  assert.equal(reqOnly.items.find(i => i.id === 'regional_warehouse_lead_time')?.applicability, 'not_applicable');
  assert.ok(reqOnly.counts.resolveBeforeSubmittal >= 3);
  assert.ok(reqOnly.counts.notApplicable >= 3);
  assert.equal(reqOnly.topGaps.length, 3);
  for (const gap of reqOnly.topGaps) {
    assert.ok(gap.missingDoc && gap.blockedStep && gap.askWhom && gap.deadline && gap.reason);
  }

  // Scope boundary 1: EN 12966 is NEVER applicable to indoor commercial retail even if mentioned
  const indoorRetail = evaluateProjectBidMaterialCheck({
    context: {
      projectRef: 'US-RETAIL-09',
      jurisdiction: 'US_CA',
      scenario: 'commercial_indoor',
      mountingType: 'fixed_installation',
      proposedSeries: ['C-Slim'],
      proposedModel: 'C-Slim-P2.6',
      requestedStandards: ['EN 12966', 'UL 48', 'FCC Part 15'],
      supplyVoltageSpec: '120/208V 60Hz',
      serviceAccessSide: 'front',
    },
    materials: [
      // UL Component Recognition (RU/E-file) MUST be flagged conflicting, NOT covered!
      {
        id: 'mat-ul-ru',
        category: 'ul_safety_certification',
        title: 'PSU UL Component Recognition E123456',
        evidenceIdentity: 'UPSTREAM_SUPPLIER_REF',
        coveredModels: ['C-Slim-P2.6'],
        standardCode: 'UL 62368-1',
        ulListingKind: 'component_recognition_ru',
        ulJurisdictionScope: 'US_CA',
        verifiedAt: '2026-11-20',
      },
      // Apparatus-only FCC Part 15 on fixed_installation -> needs_review (site EMC boundary)
      {
        id: 'mat-emc-app',
        category: 'emc_compliance_scope',
        title: 'C-Slim FCC Part 15 Class A Apparatus Report',
        evidenceIdentity: 'FIRST_PARTY_MEASURED',
        verificationStatus: 'verified_primary',
        coveredModels: ['C-Slim-P2.6'],
        standardCode: 'FCC Part 15',
        emcScope: 'apparatus_only',
        verifiedAt: '2026-11-20',
      },
      // EU 50Hz power sheet on US 60Hz project -> conflicting!
      {
        id: 'mat-pwr-eu',
        category: 'power_structural_interface',
        title: 'EU 230/400V 50Hz Power Sheet',
        evidenceIdentity: 'SPEC_CATALOG_BOUND',
        coveredModels: ['C-Slim-P2.6'],
        includesPeakAndTypicalPower: true,
        voltageGridScope: 'EU_50HZ',
        separatesCabinetWeightFromPeStamp: true,
        verifiedAt: '2026-11-20',
      },
    ],
  });
  assert.equal(indoorRetail.tier, 'requirements_with_materials');
  assert.equal(indoorRetail.items.find(i => i.id === 'en_12966_roadway_vms')?.applicability, 'not_applicable');
  assert.equal(indoorRetail.items.find(i => i.id === 'en_12966_roadway_vms')?.evidence, null);
  assert.equal(indoorRetail.items.find(i => i.id === 'ntcip_1203_protocol')?.applicability, 'not_applicable');
  assert.equal(indoorRetail.items.find(i => i.id === 'ul_safety_certification')?.evidence, 'conflicting');
  assert.equal(indoorRetail.items.find(i => i.id === 'emc_compliance_scope')?.evidence, 'needs_review');
  assert.equal(indoorRetail.items.find(i => i.id === 'emc_compliance_scope')?.actionBucket, 'owner_confirm');
  assert.equal(indoorRetail.items.find(i => i.id === 'power_structural_interface')?.evidence, 'conflicting');

  // Scope boundary 2: NTCIP 1203 requires version + feature subset + controller test; Addendum re-flags stale covered materials!
  const usVmsWithAddendum = evaluateProjectBidMaterialCheck({
    context: {
      projectRef: 'OR-DOT-DMS-2026',
      jurisdiction: 'US',
      scenario: 'roadway_vms',
      mountingType: 'fixed_installation',
      proposedSeries: ['C-Alloy'],
      proposedModel: 'C-Alloy-DMS20',
      requestedStandards: ['UL 48', 'FCC Part 15', 'NTCIP 1203 v03'],
      supplyVoltageSpec: '120/240V 60Hz',
      serviceAccessSide: 'rear',
      ntcipRequiredVersion: 'v03',
      ntcipRequiredFeatures: ['DMS Message Table', 'Pixel Status Diagnostics'],
      addendumUpdatedAt: '2026-11-22T15:00:00Z',
      addendumAffectedCategories: ['ul_safety_certification'],
      addendumSummary: 'Addendum #2 tightened outdoor enclosure rating for highway gantry mounts.',
    },
    materials: [
      {
        id: 'mat-ul-full',
        category: 'ul_safety_certification',
        title: 'C-Alloy-DMS20 UL 48 Full Display Listing',
        evidenceIdentity: 'FIRST_PARTY_MEASURED',
        verificationStatus: 'verified_primary',
        coveredModels: ['C-Alloy-DMS20'],
        standardCode: 'UL 48',
        ulListingKind: 'full_display_listing',
        ulJurisdictionScope: 'US_CA',
        verifiedAt: '2026-11-10T10:00:00Z', // BEFORE addendumUpdatedAt -> must downgrade to needs_review!
      },
      {
        id: 'mat-ntcip-ok',
        category: 'ntcip_1203_protocol',
        title: 'C-Alloy-DMS20 NTCIP 1203 v03 PRL & Controller Lab Log',
        evidenceIdentity: 'FIRST_PARTY_MEASURED',
        verificationStatus: 'verified_primary',
        coveredModels: ['C-Alloy-DMS20'],
        standardCode: 'NTCIP 1203',
        standardEdition: 'v03',
        ntcipSupportedFeatures: ['DMS Message Table', 'Pixel Status Diagnostics', 'Brightness Table'],
        hasControllerTestEvidence: true,
        verifiedAt: '2026-11-23T12:00:00Z',
      },
      {
        id: 'mat-pwr-ok',
        category: 'power_structural_interface',
        title: 'C-Alloy-DMS20 US 120/240V 60Hz Load & Weight Separation Sheet',
        evidenceIdentity: 'SPEC_CATALOG_BOUND',
        verificationStatus: 'verified_primary',
        coveredModels: ['C-Alloy-DMS20'],
        includesPeakAndTypicalPower: true,
        voltageGridScope: 'US_60HZ',
        separatesCabinetWeightFromPeStamp: true,
        verifiedAt: '2026-11-23T12:00:00Z',
      },
    ],
  });
  const ulItem = usVmsWithAddendum.items.find(i => i.id === 'ul_safety_certification');
  assert.equal(ulItem?.evidence, 'needs_review');
  assert.equal(ulItem?.addendumFlagged, true);
  assert.equal(ulItem?.actionBucket, 'resolve_before_submittal');
  assert.ok(usVmsWithAddendum.addendumAlertZh);
  assert.equal(usVmsWithAddendum.items.find(i => i.id === 'ntcip_1203_protocol')?.evidence, 'covered');
  assert.equal(usVmsWithAddendum.items.find(i => i.id === 'power_structural_interface')?.evidence, 'covered');

  // NTCIP 1203 missing controller test -> needs_review (NOT covered)
  const ntcipNoTest = evaluateProjectBidMaterialCheck({
    context: {
      jurisdiction: 'US',
      scenario: 'roadway_vms',
      proposedModel: 'C-Alloy-DMS20',
      ntcipRequiredVersion: 'v03',
      ntcipRequiredFeatures: ['DMS Message Table'],
    },
    materials: [{
      id: 'mat-ntcip-weak',
      category: 'ntcip_1203_protocol',
      title: 'NTCIP 1203 Brochure Mention',
      evidenceIdentity: 'SPEC_CATALOG_BOUND',
      coveredModels: ['C-Alloy-DMS20'],
      standardCode: 'NTCIP 1203',
      standardEdition: 'v03',
      ntcipSupportedFeatures: ['DMS Message Table'],
      hasControllerTestEvidence: false,
    }],
  });
  assert.equal(ntcipNoTest.items.find(i => i.id === 'ntcip_1203_protocol')?.evidence, 'needs_review');

  // Wrong-model certificate (C-Slim-P6 certificate submitted for C-Slim-P4 project) MUST be conflicting!
  const wrongModelCert = evaluateProjectBidMaterialCheck({
    context: {
      projectRef: 'CA-SIGN-02',
      jurisdiction: 'US_CA',
      scenario: 'outdoor_dooh',
      proposedSeries: ['C-Slim'],
      proposedModel: 'C-Slim-P4',
    },
    materials: [
      {
        id: 'mat-wrong-model',
        category: 'ul_safety_certification',
        title: 'C-Slim-P6 UL 48 Full Display Listing',
        evidenceIdentity: 'FIRST_PARTY_MEASURED',
        coveredModels: ['C-Slim-P6'],
        standardCode: 'UL 48',
        ulListingKind: 'full_display_listing',
        ulJurisdictionScope: 'US_CA',
      },
    ],
  });
  assert.equal(wrongModelCert.items.find(i => i.id === 'ul_safety_certification')?.evidence, 'conflicting');

  // US-only UL listing on US_CA project MUST be conflicting (missing Canadian cUL scope)!
  const missingCaScope = evaluateProjectBidMaterialCheck({
    context: {
      projectRef: 'CA-SIGN-03',
      jurisdiction: 'US_CA',
      scenario: 'outdoor_dooh',
      proposedModel: 'C-Slim-P4',
    },
    materials: [
      {
        id: 'mat-us-only',
        category: 'ul_safety_certification',
        title: 'C-Slim-P4 UL 48 Listing (US only)',
        evidenceIdentity: 'FIRST_PARTY_MEASURED',
        verificationStatus: 'verified_primary',
        coveredModels: ['C-Slim-P4'],
        standardCode: 'UL 48',
        ulListingKind: 'full_display_listing',
        ulJurisdictionScope: 'US',
      },
    ],
  });
  assert.equal(missingCaScope.items.find(i => i.id === 'ul_safety_certification')?.evidence, 'conflicting');
});

test('Pure-English Bid Kit export emits 0 CJK, 0 internal codenames, 0 PII, excludes BENCHMARK_ONLY, and preserves authority attributions', () => {
  const ctx = {
    projectRef: 'OR-METRO-SIGN-2026 市政标段 by AIHOT Unishine Hemao',
    jurisdiction: 'US_CA' as const,
    scenario: 'outdoor_dooh' as const,
    mountingType: 'fixed_installation' as const,
    proposedSeries: ['C-Slim'],
    proposedModel: 'C-Slim-P6',
    requestedStandards: ['UL 48', 'FCC Part 15', 'OAAA Brightness'],
    supplyVoltageSpec: '120/208V 60Hz',
    submissionDeadline: '2026-12-10 14:00 PST (contact sales@client.example.org / +1-503-555-0199)',
  };
  const check = evaluateProjectBidMaterialCheck({ context: ctx });
  const refs = [
    {
      id: 'ref-oaaa',
      identity: 'EXTERNAL_AUTHORITY_REF' as const,
      publisher: 'OAAA',
      sourceUrl: 'https://oaaa.org/digital-brightness-guidance',
      attributionRequired: true,
      attributionText: 'OAAA outdoor digital luminance guidance (scope reference only; verify local ordinance).',
    },
    {
      id: 'ref-oregon',
      identity: 'EXTERNAL_AUTHORITY_REF' as const,
      publisher: 'Oregon Metro',
      sourceUrl: 'https://www.oregonmetro.gov/procurement',
      attributionRequired: true,
      attributionText: 'Oregon Metro public procurement notice metadata (link and original summary only).',
    },
    {
      id: 'ref-rival',
      identity: 'BENCHMARK_ONLY' as const,
      publisher: 'RivalLedCorpSecret',
      sourceUrl: 'https://rival-led-secret.example.org/datasheet',
      reuseMode: 'benchmark_internal_only' as const,
      attributionText: 'RivalLedCorpSecret internal benchmark MUST NEVER LEAK.',
    },
  ];

  const checklist = buildPreBidChecklistEn({ check, context: ctx, linkedSeries: ['C-Slim'], externalReferences: refs });
  const rfi = buildRfiClarificationBlockEn({ check, context: ctx, linkedSeries: ['C-Slim'], externalReferences: refs });

  for (const out of [checklist, rfi]) {
    assert.doesNotMatch(out, /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/);
    assert.doesNotMatch(out, /\b(?:aihot|unishine|unishineled|hemao)\b/i);
    assert.doesNotMatch(out, /sales@client\.example\.org|503-555-0199/);
    assert.doesNotMatch(out, /RivalLedCorpSecret|rival-led-secret\.example\.org/);
    assert.match(out, /OAAA/);
    assert.match(out, /Oregon Metro/);
  }
  assert.match(checklist, /Branch Power & Voltage/);
  assert.match(checklist, /Service Access Clearance/);
  assert.match(checklist, /Structural Load & Local PE\/SE Stamp Boundary/);
  assert.match(checklist, /Regional Safety & EMC Scope/);
  assert.match(checklist, /Control Signal & Warehouse Lead-Time Boundary/);
  assert.match(rfi, /RFI Clarification Block/i);
  assert.match(rfi, /UL 48|UL 62368-1/);
  assert.match(rfi, /PE\/SE|structural/i);
});

test('Review hardening: atomic model-matched certs, 4-generator egress safety, strict negation/range/evidence, and unknown timezone preservation', () => {
  // Critical #1: Model A (RU-only) + Model B (US full listing) MUST NOT pass Model A as covered!
  const crossModelUl = evaluateProjectBidMaterialCheck({
    context: {
      projectRef: 'US-CROSS-MODEL',
      jurisdiction: 'US',
      scenario: 'outdoor_dooh',
      proposedModel: 'Model-A',
    },
    materials: [
      {
        id: 'mat-a-ru',
        category: 'ul_safety_certification',
        title: 'Model-A PSU RU Component',
        evidenceIdentity: 'UPSTREAM_SUPPLIER_REF',
        verificationStatus: 'verified_primary',
        coveredModels: ['Model-A'],
        ulListingKind: 'component_recognition_ru',
        ulJurisdictionScope: 'US',
      },
      {
        id: 'mat-b-full',
        category: 'ul_safety_certification',
        title: 'Model-B Full UL 48 Listing',
        evidenceIdentity: 'FIRST_PARTY_MEASURED',
        verificationStatus: 'verified_primary',
        coveredModels: ['Model-B'],
        ulListingKind: 'full_display_listing',
        ulJurisdictionScope: 'US_CA',
      },
    ],
  });
  assert.equal(crossModelUl.items.find(i => i.id === 'ul_safety_certification')?.evidence, 'conflicting');

  // Critical #1: unverified UL full listing stays needs_review
  const unverifiedUl = evaluateProjectBidMaterialCheck({
    context: { jurisdiction: 'US', scenario: 'outdoor_dooh', proposedModel: 'Model-A' },
    materials: [{
      id: 'mat-a-unverified',
      category: 'ul_safety_certification',
      title: 'Model-A UL 48 Draft',
      evidenceIdentity: 'FIRST_PARTY_MEASURED',
      verificationStatus: 'unverified',
      coveredModels: ['Model-A'],
      ulListingKind: 'full_display_listing',
      ulJurisdictionScope: 'US',
    }],
  });
  assert.equal(unverifiedUl.items.find(i => i.id === 'ul_safety_certification')?.evidence, 'needs_review');

  // Critical #1: EN 12966 2005 cert without Class L3 cannot pass 2014+A1:2018 Class L3 tender
  const staleEn = evaluateProjectBidMaterialCheck({
    context: {
      jurisdiction: 'EU',
      scenario: 'roadway_vms',
      proposedModel: 'VMS-1',
      requestedStandards: ['EN 12966:2014+A1:2018 Class L3'],
    },
    materials: [{
      id: 'mat-en-old',
      category: 'en_12966_roadway_vms',
      title: 'VMS-1 EN 12966:2005 report',
      evidenceIdentity: 'FIRST_PARTY_MEASURED',
      verificationStatus: 'verified_primary',
      coveredModels: ['VMS-1'],
      standardCode: 'EN 12966',
      standardEdition: '2005',
    }],
  });
  assert.equal(staleEn.items.find(i => i.id === 'en_12966_roadway_vms')?.evidence, 'conflicting');

  // Important #3: roadway_vms + UNKNOWN jurisdiction returns unknown (NOT not_applicable)
  const unknownRoadway = evaluateProjectBidMaterialCheck({
    context: { jurisdiction: 'UNKNOWN', scenario: 'roadway_vms' },
  });
  assert.equal(unknownRoadway.items.find(i => i.id === 'en_12966_roadway_vms')?.applicability, 'unknown');
  assert.equal(unknownRoadway.items.find(i => i.id === 'ntcip_1203_protocol')?.applicability, 'unknown');

  // Important #5: unverified EMC without FCC code & unverified addenda stay needs_review (never default covered)
  const unverifiedEmcAndAddenda = evaluateProjectBidMaterialCheck({
    context: {
      jurisdiction: 'US',
      scenario: 'outdoor_dooh',
      mountingType: 'standalone_apparatus',
      proposedModel: 'C-Slim-P6',
      submissionDeadline: '2026-12-20 14:00 PST',
    },
    materials: [
      {
        id: 'mat-emc-unv',
        category: 'emc_compliance_scope',
        title: 'Upstream note',
        evidenceIdentity: 'UPSTREAM_SUPPLIER_REF',
        verificationStatus: 'unverified',
        coveredModels: ['C-Slim-P6'],
      },
      {
        id: 'mat-add-unv',
        category: 'addenda_and_submittal_alignment',
        title: 'Unverified note',
        evidenceIdentity: 'EXTERNAL_AUTHORITY_REF',
        verificationStatus: 'unverified',
      },
    ],
  });
  assert.equal(unverifiedEmcAndAddenda.items.find(i => i.id === 'emc_compliance_scope')?.evidence, 'needs_review');
  assert.equal(unverifiedEmcAndAddenda.items.find(i => i.id === 'addenda_and_submittal_alignment')?.evidence, 'needs_review');

  // Important #1 & #2: bare evidenceIdentities, unverified catalog refs, neither/nor, ftp://, 20 to 100 sqm, negated stock series
  const trickyNeg = evaluateCommercialConversionReadiness({
    titleEn: 'Display sizing 20 to 100 sqm',
    bodyEn: [
      'We offer neither CAD drawings nor project layout services.',
      'See ftp://files.example/cad/layout for archives.',
      'No C-Slim, but US warehouse available for other series.',
    ].join('\n'),
    evidenceIdentities: ['SPEC_CATALOG_BOUND'],
    structuredEvidenceRefs: [
      { id: 'unv-cat', identity: 'EXTERNAL_AUTHORITY_REF', sourceUrl: 'https://example.org/ref', verificationStatus: 'unverified' },
      { id: 'arch-cat', identity: 'EXTERNAL_AUTHORITY_REF', sourceUrl: 'https://example.org/arch', verificationStatus: 'archive_only' },
    ],
  });
  assert.equal(trickyNeg.checks.find(c => c.id === 'smb_sweet_spot_math')?.passed, false);
  assert.equal(trickyNeg.checks.find(c => c.id === 'cad_layout_hook')?.passed, false);
  assert.equal(trickyNeg.checks.find(c => c.id === 'local_warehouse_spot_stock')?.passed, false);
  assert.equal(trickyNeg.d6ComplianceSummary.evidenceStatus, 'unassessed');
  assert.equal(trickyNeg.d6ComplianceSummary.valid5Tier, false);

  // Critical #2 & Important #6: unsafe URLs, BENCHMARK_ONLY, Japanese Kana scrubbed across all 4 outputs; unknown timezone preserved
  const dirtyChecklist = buildPreBidChecklistEn({
    context: {
      projectRef: 'BENCHMARK_ONLY カタカナ ひらがな LOT-9',
      jurisdiction: 'EU',
      scenario: 'commercial_indoor',
      submissionDeadline: '2025-11-24 12:00（页面原样，时区未注明）',
    },
    whatsappShortcode: 'BENCHMARK_ONLY',
    externalReferences: [{
      identity: 'EXTERNAL_AUTHORITY_REF',
      publisher: 'OPW Ireland',
      sourceUrl: 'https://example.org/AIHOT/中文?contact=leak@client.example',
      attributionRequired: true,
    }],
  });
  const dirtyRfi = buildRfiClarificationBlockEn({
    context: { projectRef: 'BENCHMARK_ONLY ひらがな' },
    externalReferences: [{
      identity: 'EXTERNAL_AUTHORITY_REF',
      publisher: 'OPW Ireland',
      sourceUrl: 'https://example.org/AIHOT?email=leak@client.example',
      attributionRequired: true,
    }],
  });
  const dirtyLlms = buildLlmsTxtEntry({
    titleEn: 'Guide BENCHMARK_ONLY カタカナ',
    url: 'https://www.chipshow.com/aihot/中文?email=ops@client.example',
    summaryEn: 'Summary BENCHMARK_ONLY ひらがな',
  });
  const dirtyCad = buildCadConversionCalloutEn({
    titleEn: 'C-Slim BENCHMARK_ONLY',
    whatsappShortcode: 'BENCHMARK_ONLY カタカナ',
  });
  for (const out of [dirtyChecklist, dirtyRfi, dirtyLlms, dirtyCad]) {
    assert.doesNotMatch(out, /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/);
    assert.doesNotMatch(out, /\b(?:aihot|unishine|hemao|benchmark_only)\b/i);
    assert.doesNotMatch(out, /leak@client\.example|ops@client\.example/);
  }
  assert.match(dirtyChecklist, /2025-11-24 12:00 \(original time zone not stated in source notice; verify before submittal\)/);
  assert.match(dirtyLlms, /https:\/\/www\.chipshow\.com\/guides\/pending-slug\//);

  // Re-check closure assertions: omitted verificationStatus, UNKNOWN+cUL, split EN 12966 class, lot_BENCHMARK_ONLY_4, E.164 phone, Addendum 1 vs 2, other-series-only stock
  const omittedVerUl = evaluateProjectBidMaterialCheck({
    context: { jurisdiction: 'UNKNOWN', scenario: 'outdoor_dooh', proposedModel: 'M1', requestedStandards: ['UL 48', 'cUL'] },
    materials: [{
      id: 'm-omit', category: 'ul_safety_certification', title: 'M1 UL 48', evidenceIdentity: 'FIRST_PARTY_MEASURED',
      coveredModels: ['M1'], ulListingKind: 'full_display_listing', ulJurisdictionScope: 'US',
    }],
  });
  assert.equal(omittedVerUl.items.find(i => i.id === 'ul_safety_certification')?.evidence, 'needs_review');

  const culConflict = evaluateProjectBidMaterialCheck({
    context: { jurisdiction: 'UNKNOWN', scenario: 'outdoor_dooh', proposedModel: 'M1', requestedStandards: ['UL 48', 'cUL'] },
    materials: [{
      id: 'm-us', category: 'ul_safety_certification', title: 'M1 UL 48', evidenceIdentity: 'FIRST_PARTY_MEASURED',
      verificationStatus: 'verified_primary', coveredModels: ['M1'], ulListingKind: 'full_display_listing', ulJurisdictionScope: 'US',
    }],
  });
  assert.equal(culConflict.items.find(i => i.id === 'ul_safety_certification')?.evidence, 'conflicting');

  const splitEnClass = evaluateProjectBidMaterialCheck({
    context: { jurisdiction: 'EU', scenario: 'roadway_vms', proposedModel: 'V1', requestedStandards: ['EN 12966:2014+A1:2018', 'Class L3'] },
    materials: [{
      id: 'm-l1', category: 'en_12966_roadway_vms', title: 'V1 EN 12966:2014+A1:2018 L1', evidenceIdentity: 'FIRST_PARTY_MEASURED',
      verificationStatus: 'verified_primary', coveredModels: ['V1'], standardCode: 'EN 12966', standardEdition: '2014+A1:2018', performanceClasses: ['L1'],
    }],
  });
  assert.equal(splitEnClass.items.find(i => i.id === 'en_12966_roadway_vms')?.evidence, 'needs_review');

  const staleAddendum = evaluateProjectBidMaterialCheck({
    context: { jurisdiction: 'US', scenario: 'commercial_indoor', tenderRevision: 'Addendum 2 (2026-11-23)', addendumUpdatedAt: '2026-11-23' },
    materials: [{
      id: 'm-add1', category: 'addenda_and_submittal_alignment', title: 'Addendum 1 log', evidenceIdentity: 'EXTERNAL_AUTHORITY_REF',
      verificationStatus: 'verified_primary', standardEdition: 'Addendum 1', verifiedAt: '2026-11-24T12:00:00Z',
    }],
  });
  assert.equal(staleAddendum.items.find(i => i.id === 'addenda_and_submittal_alignment')?.evidence, 'conflicting');

  const otherSeriesStock = evaluateCommercialConversionReadiness({
    titleEn: 'C-Slim display design',
    bodyEn: 'Our US warehouse has stock for another series only.',
  });
  assert.equal(otherSeriesStock.checks.find(c => c.id === 'local_warehouse_spot_stock')?.passed, false);

  const e164AndUnderscore = buildPreBidChecklistEn({
    context: { projectRef: 'lot_BENCHMARK_ONLY_4 contact_%2B12025550123_desk contact_%2b1%20202%20555%200123_desk', jurisdiction: 'US', scenario: 'commercial_indoor' },
    whatsappShortcode: 'contact_+12025550123_desk',
    externalReferences: [
      { identity: 'EXTERNAL_AUTHORITY_REF', publisher: 'Oregon Metro', sourceUrl: 'https://example.org/p?tel=contact_+12025550123_desk', attributionRequired: true },
      { identity: 'EXTERNAL_AUTHORITY_REF', publisher: 'Oregon Metro', sourceUrl: 'https://example.org/p?tel=contact_%2B12025550123_desk', attributionRequired: true },
    ],
  });
  assert.doesNotMatch(e164AndUnderscore, /BENCHMARK_ONLY|12025550123|555(?:%20|\s)0123/i);
  const redirect = 'https://notice.example/redirect?to=' + encodeURIComponent('https://agency.example/contact_%2B12025550123_desk');
  const safePdf = 'https://agency.example/cad%20files/sheet.pdf?series[]=C-Slim';
  const publicSummary = buildLlmsTxtEntry({titleEn: 'Documents', summaryEn: safePdf + ' ' + redirect});
  assert.ok(publicSummary.includes(safePdf));
  assert.doesNotMatch(publicSummary, /notice\.example|12025550123/);

  // Re-check Round 2 closures: split EN 12966 edition, Addendum 1 and Addendum 2 + pending-review title, comma other-series-only stock
  const splitEnEdition = evaluateProjectBidMaterialCheck({
    context: { jurisdiction: 'EU', scenario: 'roadway_vms', proposedModel: 'V1', requestedStandards: ['EN 12966', 'Class L3', '2014+A1:2018'] },
    materials: [{
      id: 'm-2007', category: 'en_12966_roadway_vms', title: 'V1 EN 12966:2007 L3', evidenceIdentity: 'FIRST_PARTY_MEASURED',
      verificationStatus: 'verified_primary', coveredModels: ['V1'], standardCode: 'EN 12966', standardEdition: '2007', performanceClasses: ['L3'],
    }],
  });
  assert.equal(splitEnEdition.items.find(i => i.id === 'en_12966_roadway_vms')?.evidence, 'conflicting');
  const mixedStandards = evaluateProjectBidMaterialCheck({
    context: { jurisdiction: 'EU', scenario: 'roadway_vms', proposedModel: 'V1', requestedStandards: ['EN 12966:2014+A1:2018 Class L3', 'IEC 60529', '1989', 'DIN 4102-1 Class B1'] },
    materials: [{
      id: 'en-cert', category: 'en_12966_roadway_vms', title: 'V1 EN 12966 L3', evidenceIdentity: 'FIRST_PARTY_MEASURED',
      verificationStatus: 'verified_primary', coveredModels: ['V1'], standardCode: 'EN 12966', standardEdition: '2014+A1:2018', performanceClasses: ['L3'],
    }],
  });
  assert.equal(mixedStandards.items.find(i => i.id === 'en_12966_roadway_vms')?.evidence, 'covered');
  const incompleteClasses = evaluateProjectBidMaterialCheck({
    context: { jurisdiction: 'EU', scenario: 'roadway_vms', proposedModel: 'V1', requestedStandards: ['EN 12966', 'Classes L3 and R2', '2014+A1:2018'] },
    materials: [{
      id: 'class-l3', category: 'en_12966_roadway_vms', title: 'EN 12966', evidenceIdentity: 'FIRST_PARTY_MEASURED',
      verificationStatus: 'verified_primary', coveredModels: ['V1'], standardEdition: '2014+A1:2018', performanceClasses: ['L3'],
    }],
  });
  assert.equal(incompleteClasses.items.find(i => i.id === 'en_12966_roadway_vms')?.evidence, 'needs_review');

  const multiAddendum = evaluateProjectBidMaterialCheck({
    context: { jurisdiction: 'US', scenario: 'commercial_indoor', tenderRevision: 'Addendum 1 and Addendum 2' },
    materials: [{
      id: 'm-add1-title2', category: 'addenda_and_submittal_alignment', title: 'Addendum 2 pending review', evidenceIdentity: 'EXTERNAL_AUTHORITY_REF',
      verificationStatus: 'verified_primary', standardEdition: 'Addendum 1', verifiedAt: '2026-11-24T12:00:00Z',
    }],
  });
  assert.equal(multiAddendum.items.find(i => i.id === 'addenda_and_submittal_alignment')?.evidence, 'conflicting');

  const commaOtherSeries = evaluateCommercialConversionReadiness({
    titleEn: 'C-Slim specification',
    bodyEn: 'C-Slim is made to order, and the US warehouse has stock for another series only.',
  });
  assert.equal(commaOtherSeries.checks.find(c => c.id === 'local_warehouse_spot_stock')?.passed, false);
  const limitedStock = evaluateCommercialConversionReadiness({
    titleEn: 'C-Slim specification',
    bodyEn: 'C-Slim is made to order. The US warehouse has stock, but only for other series.',
  });
  assert.equal(limitedStock.checks.find(c => c.id === 'local_warehouse_spot_stock')?.passed, false);
  const stocked = evaluateCommercialConversionReadiness({
    titleEn: 'C-Slim specification',
    bodyEn: 'C-Slim is in stock at the US warehouse, and lead times for other series vary.',
  });
  assert.equal(stocked.checks.find(c => c.id === 'local_warehouse_spot_stock')?.passed, true);
  const regionalStock = evaluateCommercialConversionReadiness({
    titleEn: 'C-Slim specification',
    bodyEn: 'C-Slim is in stock at the US warehouse, but the EU warehouse has stock for other series only.',
  });
  assert.equal(regionalStock.checks.find(c => c.id === 'local_warehouse_spot_stock')?.passed, true);
  for (const [bodyEn, expected] of [
    ['C-Slim is out of stock at both the US warehouse and the EU warehouse.', false],
    ['C-Slim is in stock at the US warehouse, and prices for other series differ.', true],
  ] as const) {
    const result = evaluateCommercialConversionReadiness({ titleEn: 'C-Slim specification', bodyEn });
    assert.equal(result.checks.find(c => c.id === 'local_warehouse_spot_stock')?.passed, expected, bodyEn);
  }
});

test('Ticket 07 public exports, standards groups and regional stock claims', () => {
  for (const url of ['https://agency.example', 'https://agency.example/cad%20files/drawing(1).pdf?series[]=C-Slim']) {
    const ref = { identity: 'EXTERNAL_AUTHORITY_REF' as const, publisher: 'Agency', sourceUrl: url, attributionRequired: true };
    for (const build of [buildPreBidChecklistEn, buildRfiClarificationBlockEn]) {
      assert.ok(build({externalReferences: [ref]}).includes('[' + url + ']'));
    }
    assert.ok(buildLlmsTxtEntry({titleEn:'Guide', summaryEn:'See (' + url + ') for dimensions.'}).includes('(' + url + ')'));
  }
  for (const phone of ['+12025550123','%2B12025550123','%2b1%20202%20555%200123']) {
    const field = 'contact_' + phone + '_desk';
    const target = 'https://agency.example/redirect?to=' + encodeURIComponent('https://agency.example/' + field);
    for (const build of [buildPreBidChecklistEn, buildRfiClarificationBlockEn]) {
      const result = build({context:{projectRef:field},externalReferences:[{identity:'EXTERNAL_AUTHORITY_REF',publisher:'Agency',sourceUrl:target}]});
      assert.doesNotMatch(result,/12025550123|555(?:%20|\s)0123|redirect\?to/);
    }
    const summary = buildLlmsTxtEntry({titleEn:'Guide', summaryEn:'See (' + target + ') for dimensions.'});
    assert.doesNotMatch(summary,/redirect\?to|\(\s*\)|\(\s*for dimensions/);
  }
  const en = 'EN 12966:2014+A1:2018';
  for (const [standards, edition, expected] of [
    [['EN 12966-1:2014+A1:2018 Class L3 (VMS)'],'2007','conflicting'],
    [[en, 'IEC 60529','1989'], '2014+A1:2018', 'covered'],
    [[en + ' Class L3','DIN 4102-1 Class B1'], '2014+A1:2018','covered'],
    [['EN 12966','Class L3','2014+A1:2018'],'2007','conflicting'],
    [[en, 'Classes: L3 and R2'],'2014+A1:2018','needs_review'],
    [[en, 'Classes L3 and R2'],'2014+A1:2018','needs_review'],
    [[en, 'Class to be determined by owner'],'2014+A1:2018','needs_review'],
  ] as const) {
    const check = evaluateProjectBidMaterialCheck({context:{jurisdiction:'EU',scenario:'roadway_vms',proposedModel:'V1',requestedStandards:standards},
      materials:[{id:'v1',title:'V1 certificate',category:'en_12966_roadway_vms',verificationStatus:'verified_primary',evidenceIdentity:'FIRST_PARTY_MEASURED',
        coveredModels:['V1'],standardCode:'EN 12966',standardEdition:edition,performanceClasses:['L3']}]});
    assert.equal(check.items.find(i => i.id === 'en_12966_roadway_vms')?.evidence, expected, standards.join(', '));
  }
  for (const [bodyEn, expected] of [
    ['C-Slim is in stock at the US warehouse, and lead times for other series vary.',true],
    ['C-Slim is in stock at the US warehouse, and prices for other series differ.',true],
    ['C-Slim is in stock at the US warehouse, but the EU warehouse has stock for other series only.',true],
    ['C-Slim is in stock at the US warehouse, but it is not available at the EU warehouse.',true],
    ['C-Slim is out of stock at both the US warehouse and the EU warehouse.',false],
    ['C-Slim is made to order, and the US warehouse has stock for another series only.',false],
    ['C-Slim is made to order. The US warehouse has stock, but only for other series.',false],
    ['C-Slim is made to order. The US warehouse has stock, but that stock is for other series only.',false],
    ['C-Slim is in stock at the US warehouse and prices for other series differ.',true],
    ['At the US warehouse, C-Slim is in stock.',true],
    ['C-Slim is in stock at the US warehouse, with no stock at the EU warehouse.',true],
    ['C-Slim has US warehouse stock, which is for other series only.',false],
    ['C-Slim has US warehouse stock, but no longer in stock.',false],
    ['C-Slim is stocked at the US warehouse, not the EU warehouse.',true],
    ['C-Slim. US warehouse.',false],
  ] as const) {
    const check = evaluateCommercialConversionReadiness({titleEn:'C-Slim specification',bodyEn});
    assert.equal(check.checks.find(i => i.id === 'local_warehouse_spot_stock')?.passed, expected, bodyEn);
  }
});

test('notice comparisons retain unchanged clauses across revisions and recheck only outdated covering evidence', () => {
  const before = {deadline:'14:00',timezone:'PST',lot:'1',scope:'panels',electrical:'120 V',structural:'wall mount',emc:'apparatus',ul:'component'};
  const after = {deadline:'16:00',timezone:'EST',lot:'2',scope:'panels and rigging',electrical:'240 V',structural:'floor mount',emc:'installed system',ul:'full display'};
  const all=compareTenderNoticeVersions(before,after);
  assert.equal(all.changes.length,8);
  assert.deepEqual(all.impactedRequirementIds,['addenda_and_submittal_alignment','power_structural_interface','emc_compliance_scope','ul_safety_certification']);
  assert.deepEqual(compareTenderNoticeVersions(before,{emc:before.emc}).changes,[]);
  assert.equal(compareTenderNoticeVersions(before,{lot:null}).changes[0]?.after,null);
  const versions=noticeVersionsSchema.parse([
    {issuedAt:'2026-11-01',clauses:before},{issuedAt:'2026-11-12',clauses:{ul:after.ul}},
    {issuedAt:'2026-11-18',clauses:{electrical:after.electrical}},{issuedAt:'2026-11-21',clauses:{ul:after.ul}},
  ]);
  assert.deepEqual(compareNoticeHistory(versions).map(v=>v.changes.length),[1,1,0]);
  assert.equal(noticeVersionsSchema.safeParse(versions.toReversed()).success,false);
  const material = {id:'listing',category:'ul_safety_certification' as const,title:'Full sign listing',evidenceIdentity:'FIRST_PARTY_MEASURED' as const,
    verificationStatus:'verified_primary' as const,coveredModels:['C-Slim'],standardCode:'UL 48',ulListingKind:'full_display_listing' as const,ulJurisdictionScope:'US' as const};
  for(const [verifiedAt,status] of [['2026-11-10','needs_review'],['2026-11-12','needs_review'],['2026-11-15','covered']] as const) {
    const check=evaluateProjectBidMaterialCheck({context:{jurisdiction:'US',scenario:'commercial_indoor',proposedModel:'C-Slim',requestedStandards:['UL 48'],tenderNoticeVersions:versions},
      materials:[{...material,verifiedAt}]});
    assert.equal(check.items.find(i=>i.id===material.category)?.evidence,status);
    if(status==='needs_review') assert.match(check.addendumAlertZh??'',/2026-11-12.*UL 要求.*full display/);
    else assert.equal(check.items.find(i=>i.id===material.category)?.addendumFlagged,false);
  }
  assert.deepEqual(parseNoticeClauses('Closing date: 25 Nov 14:00\nTime zone: PST'),{deadline:'25 Nov 14:00',timezone:'PST'});
  assert.throws(()=>parseNoticeClauses('Lot: east\nLot: west'));
});

test('notice ordering uses the printed day for mixed precision and instants for explicit offsets', () => {
  for(const [first,last,ok] of [
    ['2026-11-23','2026-11-23T06:00:00+08:00',true],
    ['2026-11-23T18:00:00-08:00','2026-11-24',true],
    ['2026-11-23','2026-11-22T18:00:00-08:00',false],
    ['2026-11-23T16:00:00Z','2026-11-24T00:00:00+08:00',false],
  ] as const) assert.equal(noticeVersionsSchema.safeParse([first,last].map(issuedAt=>({issuedAt,clauses:{scope:'display'}}))).success,ok);
  for(const jurisdiction of ['EU','UNKNOWN'] as const) {
    const context={jurisdiction,submissionDeadline:'25 Nov 14:00 PST',tenderNoticeVersions:[
      {issuedAt:'2026-11-23',clauses:{timezone:'PST'}},
      {issuedAt:'2026-11-24',clauses:{timezone:'EST',ul:'full listing',emc:'site',scope:'mount',electrical:'power',structural:'wall'}}]};
    const check=evaluateProjectBidMaterialCheck({context});
    for(const id of ['ul_safety_certification','emc_compliance_scope','addenda_and_submittal_alignment','power_structural_interface']){
      const item=check.items.find(i=>i.id===id);
      assert.equal(item?.evidence,'needs_review'); assert.equal(item?.addendumFlagged,true);
    }
    assert.match(buildPreBidChecklistEn({context}),/25 Nov 14:00 EST/);
  }
});

test('wave-20 hardening: deduplicates activeRequirements, clears omitted clauses on superseding notice, and prevents parenthesized timezone ghosting', () => {
  // 1. Parenthesized timezone de-ghosting + IANA formatting
  assert.equal(noticeDeadlineLabel('2026-12-15 15:00 (PST)', 'PST'), '2026-12-15 15:00 (PST)');
  assert.equal(noticeDeadlineLabel('2026-12-15 15:00 (PST, UTC-08:00)', 'PST'), '2026-12-15 15:00 (PST, UTC-08:00)');
  assert.equal(noticeDeadlineLabel('15:00 (PST)', 'America/Los_Angeles (PST, UTC-08:00)'), '15:00 (PST) (America/Los_Angeles, UTC-08:00)');

  // 2. activeRequirements Set deduplication + superseding clause reset contract
  const versions = noticeVersionsSchema.parse([
    {
      issuedAt: '2026-11-20',
      relation: 'original',
      clauses: { deadline: '2026-12-10 15:00', timezone: 'PST', lot: 'Lot-A', scope: 'LED display', electrical: '120V', structural: '10 kPa', ul: 'UL 48' },
    },
    {
      issuedAt: '2026-11-21',
      relation: 'addendum',
      clauses: { electrical: null },
    },
    {
      issuedAt: '2026-11-22',
      relation: 'superseding',
      clauses: { deadline: '2026-12-15 15:00 (PST)', timezone: 'PST' },
    },
  ]);
  const diffs = compareNoticeHistory(versions);

  // Addendum deduplicates multiple clauses mapping to the same requirement & retains structural -> power_structural_interface
  assert.equal(diffs[0]?.relation, 'addendum');
  assert.deepEqual(diffs[0]?.activeRequirements, ['addenda_and_submittal_alignment', 'power_structural_interface', 'ul_safety_certification']);
  const afterAddendum = evaluateProjectBidMaterialCheck({
    context: { jurisdiction: 'UNKNOWN', tenderNoticeVersions: versions.slice(0, 2) },
  });
  assert.equal(afterAddendum.items.find(i => i.id === 'ul_safety_certification')?.applicability, 'applicable');

  // Superseding replacement clears omitted prior clauses (lot, scope, structural, ul) instead of leaking them forward
  assert.equal(diffs[1]?.relation, 'superseding');
  assert.deepEqual(diffs[1]?.activeRequirements, ['addenda_and_submittal_alignment']);
  assert.equal(diffs[1]?.changes.find(c => c.field === 'structural')?.after, null);
  assert.equal(diffs[1]?.changes.find(c => c.field === 'ul')?.after, null);

  // 3. studio-geo-revenue.ts wires noticeDeadlineLabel & superseding state into checklist and requirement applicability
  const supersededContext = { jurisdiction: 'UNKNOWN' as const, tenderNoticeVersions: versions };
  const check = evaluateProjectBidMaterialCheck({ context: supersededContext });
  assert.equal(check.items.find(i => i.id === 'ul_safety_certification')?.applicability, 'unknown');
  assert.equal(check.items.find(i => i.id === 'addenda_and_submittal_alignment')?.deadlineEn, 'Before 2026-12-15 15:00 (PST)');
  const checklist = buildPreBidChecklistEn({ context: supersededContext });
  assert.match(checklist, /2026-12-15 15:00 \(PST\)/);
  assert.doesNotMatch(checklist, /\(PST\)\s+PST/);

  // IANA timezone formatting via noticeDeadlineLabel in studio-geo-revenue.ts
  const ianaChecklist = buildPreBidChecklistEn({
    context: {
      jurisdiction: 'US',
      tenderNoticeVersions: [
        { issuedAt: '2026-11-20', relation: 'original', clauses: { deadline: '2026-12-18 14:00', timezone: 'America/Los_Angeles' } },
        { issuedAt: '2026-11-21', relation: 'revision', clauses: { scope: 'Indoor lobby wall' } },
      ],
    },
  });
  assert.match(ianaChecklist, /2026-12-18 14:00 \(America\/Los_Angeles\)/);
});
