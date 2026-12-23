import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  catalogRefSchema,
  classifyProcurementNoticeStage,
  D6_SERIES_BOM_GUARD,
  inferCatalogFirstPartyClaim,
  resolveCatalogEvidenceIdentity,
  sourceCatalogFileSchema,
  sourceCatalogWebsiteSchema,
} from '@aihot/contracts/source-catalog';
import { packetShapeSchema } from '@aihot/contracts/studio-handoff';
import {
  buildCatalogCandidateDocument,
  loadSourceCatalog,
  querySourceCatalog,
  validateCatalogNote,
} from '@aihot/backend/studio/source-catalog';

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RE = /(?:\+|00)\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]\d{3,4}[\s.-]\d{3,4}/;
const CROSS_BRAND_RE = /\b(?:unishine|unishineled|hemao)\b|禾茂/i;
const INTERNAL_LEAK_RE = /drive\.google\.com|turn\d+view\d+|turn\d+search\d+/i;

test('packs/chipshow/industry/source-catalog.json validates cleanly against locked 92-site + 29-business + 6-procurement counts', () => {
  const catalog = loadSourceCatalog();
  const parsed = sourceCatalogFileSchema.parse(catalog);

  assert.equal(parsed.websites.length, 92);
  assert.equal(parsed.businessSources.length, 29);
  assert.equal(parsed.procurementExamples.length, 6);
  assert.equal(parsed.contentPlans.length, 8);

  const competitors = parsed.websites.filter((s) =>
    ['重点竞品', '补充竞品', '国际方案参考', '原库补全竞品'].includes(s.category),
  );
  const upstream = parsed.websites.filter((s) => s.category === '上游技术');
  const media = parsed.websites.filter((s) => s.category === '行业媒体');
  const downstream = parsed.websites.filter((s) => s.category === '下游市场');
  const officialData = parsed.websites.filter((s) => s.category === '官方数据');
  const ownedAndSearch = parsed.websites.filter((s) => ['自有网站', '搜索发现'].includes(s.category));
  const euTenders = parsed.businessSources.filter((b) => b.subGroup === 'eu_tender');
  const naTenders = parsed.businessSources.filter((b) => b.subGroup === 'na_tender');
  const commercial = parsed.businessSources.filter((b) => b.subGroup === 'commercial_intel');

  assert.equal(competitors.length, 31);
  assert.equal(upstream.length, 13);
  assert.equal(media.length, 6);
  assert.equal(downstream.length, 6);
  assert.equal(officialData.length, 5);
  assert.equal(ownedAndSearch.length, 4);
  assert.equal(euTenders.length, 7);
  assert.equal(naTenders.length, 9);
  assert.equal(commercial.length, 13);

  // Active Oregon Convention Center Project #4683 preserved verbatim with timezone & addenda
  const metro = parsed.procurementExamples.find((p) => p.key === 'NA-EX-METRO4683');
  assert.ok(metro, 'NA-EX-METRO4683 must be present');
  assert.equal(metro.activeOpportunity, true);
  assert.equal(metro.procurementStage, '竞争采购');
  assert.equal(metro.noticeVersionRelation, '补遗');
  assert.equal(metro.deadline, '2026-12-08 14:00 PST');
  assert.equal(metro.deadlineIso, '2026-12-08T14:00:00-08:00');
  assert.equal(metro.lastVerifiedAt, '2026-11-24');
  assert.equal(
    parsed.procurementExamples.filter((p) => p.activeOpportunity).length,
    1,
    'Only Oregon Convention Center #4683 is an active open opportunity as of 2026-11-24',
  );
});

test('5-tier evidence_identity purity, BOM guard, and anti-T1-first-party trap are strictly enforced', () => {
  const catalog = loadSourceCatalog();

  for (const site of catalog.websites) {
    assert.notEqual(site.evidenceIdentity, 'FIRST_PARTY_MEASURED', `${site.key} must not claim FIRST_PARTY_MEASURED`);
    assert.equal(site.evidenceIdentity, resolveCatalogEvidenceIdentity(site.category));
    if (site.category === '上游技术') {
      assert.equal(site.evidenceIdentity, 'UPSTREAM_SUPPLIER_REF');
      assert.equal(site.bomGuard, D6_SERIES_BOM_GUARD);
    } else {
      assert.equal(site.bomGuard, null);
    }
    assert.equal(
      inferCatalogFirstPartyClaim({ tier: 'T1', evidenceIdentity: site.evidenceIdentity }),
      false,
      'tier === T1 must never grant first_party=true',
    );
  }

  for (const bs of catalog.businessSources) {
    assert.equal(bs.evidenceIdentity, 'EXTERNAL_AUTHORITY_REF');
  }
  for (const ex of catalog.procurementExamples) {
    assert.equal(ex.evidenceIdentity, 'EXTERNAL_AUTHORITY_REF');
  }

  // Negative schema checks: reject identity laundering & missing BOM guard
  const competitorSample = catalog.websites.find((s) => s.key === 'absen')!;
  assert.throws(() =>
    sourceCatalogWebsiteSchema.parse({ ...competitorSample, evidenceIdentity: 'FIRST_PARTY_MEASURED' }),
  );
  assert.throws(() =>
    sourceCatalogWebsiteSchema.parse({ ...competitorSample, evidenceIdentity: 'EXTERNAL_AUTHORITY_REF' }),
  );

  const upstreamSample = catalog.websites.find((s) => s.key === 'novastar')!;
  assert.throws(() =>
    sourceCatalogWebsiteSchema.parse({ ...upstreamSample, bomGuard: null }),
  );

  const metroCandidate = buildCatalogCandidateDocument({ kind: 'procurement_example', key: 'NA-EX-METRO4683' });
  assert.throws(() =>
    catalogRefSchema.parse({ ...metroCandidate.catalogRef, evidenceIdentity: 'FIRST_PARTY_MEASURED' }),
  );

  const upstreamCandidate = buildCatalogCandidateDocument({ kind: 'site', key: 'novastar' });
  assert.equal(upstreamCandidate.catalogRef.evidenceIdentity, 'UPSTREAM_SUPPLIER_REF');
  assert.equal(upstreamCandidate.catalogRef.bomGuard, D6_SERIES_BOM_GUARD);
  assert.throws(() =>
    catalogRefSchema.parse({ ...upstreamCandidate.catalogRef, bomGuard: null }),
  );
});

test('procurement notice semantics cleanly separate UK Contract Award Notice vs Contract Details Notice and TED changes/results', () => {
  const ukAwardIntent = classifyProcurementNoticeStage({
    regime: 'UK Procurement Act 2023 / Find a Tender',
    nativeNoticeType: 'Contract Award Notice',
  });
  assert.equal(ukAwardIntent.procurementStage, '拟授标');
  assert.match(ukAwardIntent.note, /standstill|拟签约/);

  const ukContracted = classifyProcurementNoticeStage({
    regime: 'UK Procurement Act 2023 / Find a Tender',
    nativeNoticeType: 'Contract Details Notice',
  });
  assert.equal(ukContracted.procurementStage, '已订约');

  const tedUnawarded = classifyProcurementNoticeStage({
    regime: 'EU TED',
    nativeNoticeType: 'Contract Award Result',
    isUnawarded: true,
  });
  assert.equal(tedUnawarded.procurementStage, '关闭');

  const tedChange = classifyProcurementNoticeStage({
    regime: 'EU TED',
    nativeNoticeType: 'Contract Modification / Change Notice',
  });
  assert.equal(tedChange.noticeVersionRelation, '修订');

  const oregonItb = classifyProcurementNoticeStage({
    regime: 'Oregon Metro Local Public Contracting',
    nativeNoticeType: 'Invitation to Bid',
    hasAddenda: true,
  });
  assert.equal(oregonItb.procurementStage, '竞争采购');
  assert.equal(oregonItb.noticeVersionRelation, '补遗');

  // Verify UK portal record explicitly documents the CAN vs CDN distinction
  const fts = loadSourceCatalog().businessSources.find((b) => b.key === 'find-a-tender');
  assert.ok(fts?.noticeSemanticsNote);
  assert.match(fts.noticeSemanticsNote, /Contract Award Notice/);
  assert.match(fts.noticeSemanticsNote, /Contract Details Notice/);
});

test('packs/chipshow/industry/source-catalog.json contains zero PII, zero cross-brand leaks, zero internal Drive/session refs, and leaves sources.json untouched', () => {
  const rawCatalogText = readFileSync(new URL('../packs/chipshow/industry/source-catalog.json', import.meta.url), 'utf8');
  assert.equal(EMAIL_RE.test(rawCatalogText), false, 'Catalog must not contain email PII');
  assert.equal(PHONE_RE.test(rawCatalogText), false, 'Catalog must not contain phone PII');
  assert.equal(CROSS_BRAND_RE.test(rawCatalogText), false, 'Catalog must not contain cross-brand leaks');
  assert.equal(INTERNAL_LEAK_RE.test(rawCatalogText), false, 'Catalog must not leak internal Drive URLs or turn/view refs');

  // Active 24-entry crawl seed file remains intact
  const crawlSources = JSON.parse(readFileSync(new URL('../packs/chipshow/industry/sources.json', import.meta.url), 'utf8')) as {
    sources?: unknown[];
  };
  assert.equal(Array.isArray(crawlSources.sources), true);
  assert.equal(crawlSources.sources?.length, 24);
});

test('querySourceCatalog filters cleanly with zero outbound network calls', () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (() => {
    throw new Error('Outbound network calls are forbidden in source catalog');
  }) as typeof fetch;
  try {
    const all = querySourceCatalog({});
    assert.equal(all.readOnly, true);
    assert.equal(all.outboundNetworkCalls, 0);
    assert.equal(all.websites.length, 92);
    assert.equal(all.businessSources.length, 29);
    assert.equal(all.procurementExamples.length, 6);
    assert.equal(all.summary.euTenderPortals, 7);
    assert.equal(all.summary.naTenderPortals, 9);
    assert.equal(all.summary.commercialIntelSources, 13);

    const euOnly = querySourceCatalog({ region: 'EU' });
    assert.ok(euOnly.websites.length > 0 && euOnly.websites.every((s) => s.region === 'EU'));
    assert.ok(euOnly.businessSources.every((b) => b.region === 'EU'));
    assert.equal(euOnly.procurementExamples.length, 3);
    assert.ok(euOnly.procurementExamples.every((p) => p.region === 'EU'));

    const naOpen = querySourceCatalog({ region: 'NA', stage: '竞争采购' });
    assert.equal(naOpen.procurementExamples.length, 1);
    assert.equal(naOpen.procurementExamples[0]?.key, 'NA-EX-METRO4683');

    const byColumn = querySourceCatalog({ customerColumn: '项目机会' });
    assert.ok(byColumn.websites.every((s) => s.customerColumn === '项目机会'));
    assert.ok(byColumn.businessSources.every((b) => b.customerColumn === '项目机会'));
    assert.ok(byColumn.procurementExamples.every((p) => p.customerColumn === '项目机会'));

    const searched = querySourceCatalog({ q: 'Oregon Convention Center' });
    assert.equal(searched.procurementExamples.length, 1);
    assert.equal(searched.procurementExamples[0]?.key, 'NA-EX-METRO4683');

    const byCat = querySourceCatalog({ category: '欧洲采购' });
    assert.equal(byCat.websites.length, 7);
    assert.equal(byCat.businessSources.length, 7);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('validateCatalogNote rejects PII and cross-brand leaks while accepting clean technical notes', () => {
  assert.doesNotThrow(() => validateCatalogNote('重点核对电源接口、结构荷载及 Addendum 2 附件清单'));
  assert.throws(() => validateCatalogNote('请联系 alice@customer.example 报价'), /隐私|邮箱|PII/i);
  assert.throws(() => validateCatalogNote('电话 +1 415 555 0199 跟进'), /隐私|电话|PII/i);
  assert.throws(() => validateCatalogNote('参考 unishine 方案回复'), /品牌/);
  assert.throws(() => validateCatalogNote('联系禾茂团队处理'), /品牌/);
});

test('strict editorial_plan contract accepts optional origin=catalog and catalog_refs without breaking legacy packets', () => {
  const { catalogRef } = buildCatalogCandidateDocument({ kind: 'procurement_example', key: 'NA-EX-METRO4683' });
  const basePacket = {
    schema: 'aihot-editorial-pilot/1' as const,
    task_id: 'studio-task-01',
    created_at: '2026-11-25T00:00:00.000Z',
    scope: 'LOCAL_AGENT_HANDOFF_NOT_AUTOMATED_AIHOT_PIPELINE' as const,
    articles: [],
    draft_article_ids: [],
    editorial_plan: {
      card_id: 'recommendation-abc123',
      question_id: null,
      selection_origin: 'operator' as const,
      action: 'new_explainer' as const,
      question: 'Oregon Convention Center LED Wall Infrastructure',
      existing_url: '',
      requires_first_party: false,
    },
  };

  // Legacy packet without origin/catalog_refs still passes strict schema
  assert.ok(packetShapeSchema.parse(basePacket));

  // Catalog-promoted packet with origin + catalog_refs passes strict schema
  const catalogPacket = packetShapeSchema.parse({
    ...basePacket,
    editorial_plan: {
      ...basePacket.editorial_plan,
      origin: 'catalog' as const,
      catalog_refs: [catalogRef],
    },
  });
  assert.equal(catalogPacket.editorial_plan?.origin, 'catalog');
  assert.equal(catalogPacket.editorial_plan?.catalog_refs?.[0]?.key, 'NA-EX-METRO4683');

  // Strict schema still rejects unknown fields
  assert.throws(() =>
    packetShapeSchema.parse({
      ...basePacket,
      editorial_plan: {
        ...basePacket.editorial_plan,
        unexpected_field: true,
      },
    }),
  );
});

test('verified catalog notices produce English opportunity cards without a separate English brief', async () => {
  const { projectOpportunityCard } = await import('@aihot/contracts/studio-customer-assets');
  const samples = loadSourceCatalog().procurementExamples;
  for (const row of samples) {
    for (const card of [projectOpportunityCard(row), projectOpportunityCard({ ...row, buyerBriefEn: undefined })]) {
      assert.ok(card && card.includes(row.sourceUrl), row.key);
      assert.doesNotMatch(card, /[\u3000-\u9fff]|BENCHMARK_ONLY|AIHOT|UPSTREAM_SUPPLIER_REF/);
      assert.match(card, /Scenario:.*Original deadline:.*Manufacturer documents/s);
      for (const url of row.relatedNoticeUrls) assert.ok(card.includes('Related notice: ' + url), row.key);
    }
    assert.equal(projectOpportunityCard({ ...row, verificationStatus: 'unverified' }), null);
    assert.equal(projectOpportunityCard({ ...row, evidenceIdentity: 'BENCHMARK_ONLY' } as unknown as typeof row), null);
  }
  const infrastructure = samples.find(row => row.key === 'NA-EX-METRO4683')!;
  const ownerFurnished = samples.find(row => row.key === 'NA-EX-CCUSCOREBOARD')!;
  const expiredIntent = samples.find(row => row.key === 'NA-EX-PAVCO')!;
  const cardWithoutBrief = (row: typeof infrastructure) => projectOpportunityCard({ ...row, buyerBriefEn: undefined }) ?? '';
  assert.match(cardWithoutBrief(infrastructure), /Site infrastructure.*construction interfaces.*Addendum recorded.*mounting loads/s);
  const ownerCard = cardWithoutBrief(ownerFurnished);
  assert.match(ownerCard, /Owner-furnished equipment installation.*closed notice for future planning.*nameplate electrical data/s);
  assert.doesNotMatch(ownerCard, /\bLED\b|mounting loads/);
  assert.match(cardWithoutBrief(expiredIntent), /Expired notice of intent.*supersedes an earlier notice.*Confirm the award record/s);

  const unsafeUrl = 'https://example.org/%E4%B8%AD%E6%96%87';
  const relatedNoticeUrl = infrastructure.relatedNoticeUrls[0];
  const filtered = projectOpportunityCard({
    ...infrastructure,
    relatedNoticeUrls: [relatedNoticeUrl, relatedNoticeUrl, unsafeUrl, infrastructure.sourceUrl],
  }) ?? '';
  assert.ok(filtered.includes('Related notice: ' + relatedNoticeUrl));
  assert.equal(filtered.match(/Related notice:/g)?.length, 1);
  assert.ok(!filtered.includes(unsafeUrl));
});

test('interface matrix attributes each verified project and uses scope-specific responsibility rows', async () => {
  const { interfaceMatrix } = await import('@aihot/contracts/studio-customer-assets');
  const samples = loadSourceCatalog().procurementExamples;
  const infrastructure = samples.find(row => row.key === 'NA-EX-METRO4683')!;
  const ownerFurnished = samples.find(row => row.key === 'NA-EX-CCUSCOREBOARD')!;
  const expiredIntent = samples.find(row => row.key === 'NA-EX-PAVCO')!;
  const infrastructureMatrix = interfaceMatrix([infrastructure]) ?? '';
  assert.match(infrastructureMatrix, /Site power and data.*Building load path.*PE\/SE.*fire stopping/s);
  assert.doesNotMatch(infrastructureMatrix, /Furnished equipment|Acceptance and warranty/);
  const ownerMatrix = interfaceMatrix([ownerFurnished]) ?? '';
  assert.match(ownerMatrix, /Furnished equipment.*Electrical connections.*Acceptance and warranty/s);
  assert.doesNotMatch(ownerMatrix, /Building load path|fire stopping/);
  assert.match(interfaceMatrix([expiredIntent]) ?? '', /Expired notice of intent.*Award and scope/s);
  const benchmark = { ...expiredIntent, evidenceIdentity: 'BENCHMARK_ONLY' } as unknown as typeof expiredIntent;
  const linkOnly = { ...expiredIntent, licenseAttribution: { ...expiredIntent.licenseAttribution, reuseMode: 'link_and_original_summary' as const } };
  assert.equal(interfaceMatrix([benchmark, linkOnly]), null);
  const verifiedMatrix = interfaceMatrix(samples) ?? '';
  assert.ok(verifiedMatrix.includes('www.boamp.fr') && verifiedMatrix.includes('www.etenders.gov.ie'));
  assert.equal(interfaceMatrix([infrastructure, benchmark, linkOnly]), infrastructureMatrix);
});

test('electricity budgets reject input and result overflow and require a complete ownership pair', async () => {
  const { energyCostBlock, tariffs } = await import('@aihot/contracts/studio-customer-assets');
  const input = { peak: 15, dayKw: 6, nightKw: 2, dayHours: 10, nightHours: 6, days: 300, years: 2, rate: 0.20, capital: 1000, annualService: 50 };
  for (const invalid of [
    { peak: Infinity },
    { peak: 1e308, dayKw: 1e308 },
    { rate: Number.MAX_VALUE },
    { rate: 1e100, years: Number.MAX_VALUE },
    { annualService: Number.MAX_VALUE },
    { annualService: undefined },
    { capital: undefined },
    { nightHours: 20 },
  ]) assert.equal(energyCostBlock({ ...input, ...invalid }, 'EU', 'html'), null, JSON.stringify(invalid));

  const budget = energyCostBlock(input, 'EU', 'markdown', true);
  assert.ok(budget?.includes('21600.00 kWh') && budget.includes('EUR 4320.00') && budget.includes('EUR 9740.00') && budget.includes('site tariff'));
  const noOwnership = energyCostBlock({ ...input, annualService: undefined, capital: undefined }, 'EU', 'markdown') ?? '';
  assert.match(noOwnership, /Energy cost over study period/);
  assert.doesNotMatch(noOwnership, /Undiscounted ownership cost/);

  assert.equal(tariffs.EU.rate, 0.2165);
  assert.equal(tariffs.EU_IC.rate, 0.1800);
  assert.equal(tariffs.US.rate, 0.1427);
  const html = energyCostBlock({ ...input, rate: tariffs.EU.rate }, 'EU', 'html') ?? '';
  assert.match(html, /<table><caption>[^<]+<\/caption><thead><tr><th scope="col">Input or result<\/th><th scope="col">Value<\/th>/);
  assert.match(html, /<th scope="row">Energy tariff<\/th><td>EUR 0\.2165\/kWh/);
  const href = html.match(/<a target="_blank" rel="noopener noreferrer" href="([^"]+)">EU27 non-household band IB/)?.[1];
  assert.ok(href && href.includes('&amp;nrg_cons=MWH20-499') && !href.replaceAll('&amp;', '').includes('&'));
  const citation = new URL(href.replaceAll('&amp;', '&'));
  assert.equal(citation.hostname, 'ec.europa.eu');
  assert.equal(citation.searchParams.get('time'), '2026-S1');
  assert.equal(citation.searchParams.get('tax'), 'X_VAT');
  const icBudget = energyCostBlock({ ...input, rate: tariffs.EU_IC.rate }, 'EU_IC', 'markdown') ?? '';
  assert.match(icBudget, /EUR 0\.1800\/kWh.*band IC.*H1 2026.*nrg_cons=MWH500-1999/s);
});
