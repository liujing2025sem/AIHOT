import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AiCitationSnapshotSchema,
  buildCadConversionCalloutEn,
  buildLlmsTxtEntry,
  CHIPSHOW_CRM_WIN_BASELINE,
  CHIPSHOW_WAREHOUSE_STOCK_SERIES,
  evaluateCommercialConversionReadiness,
  latestPlatformCitationStatus,
  PublishedGeoOutcomeSchema,
  recordAiCitationCheckCommand,
  summarizeGeoOutcomes,
  upsertPublishedGeoOutcomeCommand,
  type PublishedGeoOutcomeView,
} from '@aihot/contracts/studio-geo-revenue';
import * as seoGeoBarrel from '@aihot/contracts/studio-seo-geo';
import * as rootBarrel from '@aihot/contracts';

test('studio-geo-revenue exports are re-exported cleanly via studio-seo-geo and root index', () => {
  assert.equal(seoGeoBarrel.CHIPSHOW_CRM_WIN_BASELINE.wonDealsTotal, 1367);
  assert.equal(rootBarrel.evaluateCommercialConversionReadiness, evaluateCommercialConversionReadiness);
  assert.equal(seoGeoBarrel.seoGeoBoardOptions.parse({ view: 'outcomes' }).view, 'outcomes');
});

test('CRM win baseline preserves exact verified 2026-11-24 figures with FIRST_PARTY_MEASURED identity', () => {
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
    evidenceIdentities: ['SPEC_CATALOG_BOUND', 'EXTERNAL_AUTHORITY_REF'],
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

  // CJK, brand leak, hype, and legacy 4-tier enum are all caught
  for (const dirty of [
    { bodyEn: '6x3m CAD layout 汉字 leak', flag: 'cjkLeak' as const },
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

  // Generated callout itself passes SMB + CAD + stock checks when paired with C-Slim
  const selfCheck = evaluateCommercialConversionReadiness({
    titleEn: 'C-Slim 6x3m Outdoor Billboard Guide',
    bodyEn: calloutStock + '\nData is SPEC_CATALOG_BOUND.',
    linkedSeries: ['C-Slim'],
    evidenceIdentities: ['SPEC_CATALOG_BOUND'],
  });
  assert.equal(selfCheck.passedCount, 4);
});
