import { unsupportedClaims } from '../packages/contracts/src/claim-evidence.ts';
// W2 Zero-Hallucination Provenance Gate, 10/10 Poison Samples (P-01..P-10) & Gate 1 F6-F12 regression suite.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzipSync } from 'fflate';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { validateIndustryPack, type IndustryPack } from '@aihot/contracts/industry-pack';
import {
  evaluateProvenanceDocument,
  extractScopedVersions,
  inspectCanonicalSourceUrl,
  isEvidenceValidAt,
  type SourceReceiptInput,
} from '@aihot/contracts/provenance';
import { evaluateDraftProvenance, verifyLiveSourceUrl } from '../packages/backend/src/editorial/provenance.ts';
import { evaluateNewsEligibility } from '../industry/news-eligibility.ts';
import { evaluateDraft } from '../packages/backend/src/studio/editorial-gate.ts';
import { preparePublicationCopy } from '../packages/backend/src/studio/studio-publishing-content.ts';
import { buildStudioDocx } from '../packages/backend/src/studio/studio-docx.ts';
import { validateBriefResponse, briefGenerationSchema, buildBriefResponse } from '../packages/backend/src/studio/studio-brief-content.ts';
import { isEvidenceActive } from '../packages/backend/src/publication/scope.ts';
import { sha256 } from '../packages/backend/src/lib/ids.ts';
import type { Packet, Response } from '@aihot/contracts/studio-handoff';
import { packetSchema } from '../packages/backend/src/studio/studio-handoff.ts';

const VERIFIED_AT = '2026-12-23T08:00:00Z';
const chipshowPack = validateIndustryPack(ACTIVE_PACK);

const validChipshowSource: SourceReceiptInput = {
  url: 'https://www.novastar.tech/product/detail.html?catid=2&id=49',
  publisher: 'NovaStar',
  http_status: 200,
  content_type: 'text/html; charset=utf-8',
  page_title: 'MX40 Pro - All-in-One LED Display Controller | NovaStar',
  body_text: 'NovaStar MX40 Pro User Manual V1.5.0 (revised 2025-09-30) and VMP V1.5.1. When low latency is enabled, the sync source cannot be set to Genlock. Supported brightness reference 1200 nits under standard test conditions.',
  anchor_quotes: [
    'When low latency is enabled, the sync source cannot be set to Genlock.',
    'MX40 Pro User Manual V1.5.0',
  ],
  content_sha256: '592444fbce1d783eb1f15d9e1998df649fe8cbd6d5c9a7123b0cdab6b6ea0569',
  source_published_at: '2025-09-30',
  editorial_verified_at: VERIFIED_AT,
};

function makePackWithRedlines(packId: string, overrides: Partial<IndustryPack['slot2Strategy']['l2EvidenceAndRedlines']> & {
  ownedDomain?: string;
}): IndustryPack {
  const clone: IndustryPack = structuredClone(chipshowPack);
  clone.packId = packId;
  const { ownedDomain, ...rules } = overrides;
  if (ownedDomain) {
    clone.slot1Identity.primaryPublicationSite = ownedDomain;
    clone.slot1Identity.ownedSites = [{
      releaseKey: 'GLOBAL',
      geoKey: 'global',
      ownedDomain,
      canonicalHost: ownedDomain,
      label: packId,
    }];
    clone.slot1Identity.independentWritingSites = [];
  }
  clone.slot2Strategy.l2EvidenceAndRedlines = {
    ...clone.slot2Strategy.l2EvidenceAndRedlines,
    ...rules,
  };
  return clone;
}

// --- Wayfinder Poison Samples P-01 through P-10 (Must block 10/10) ---

test('P-01: bare domain source label (来源：Nationstar · nationstar.com) is BLOCKED with NON_SPECIFIC_URL', () => {
  const verdict = evaluateProvenanceDocument({
    title: 'Nationstar MIP0404 Package Reference',
    body: '来源：Nationstar · nationstar.com\nMIP0404 mass production reference.',
    sources: [{ url: 'nationstar.com', publisher: 'Nationstar', source_published_at: '2024-05-06' }],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
  });
  assert.equal(verdict.blocked, true);
  assert.ok(verdict.findings.some(f => f.code === 'NON_SPECIFIC_URL'));
});

test('P-02: homepage URL (https://www.nationstar.com/) is BLOCKED with HOMEPAGE_NOT_SOURCE', () => {
  const verdict = evaluateProvenanceDocument({
    title: 'Nationstar MIP0404 Package Reference',
    body: 'Nationstar MIP0404 overview.',
    sources: [{ url: 'https://www.nationstar.com/', publisher: 'Nationstar', source_published_at: '2024-05-06' }],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
  });
  assert.equal(verdict.blocked, true);
  assert.ok(verdict.findings.some(f => f.code === 'HOMEPAGE_NOT_SOURCE'));
});

test('P-03: search/grounding proxy redirect URL is BLOCKED with PROXY_REDIRECT_URL_FORBIDDEN', () => {
  const verdict = evaluateProvenanceDocument({
    title: 'NovaStar Controller Reference',
    body: 'NovaStar MX40 Pro V1.5.0 notes.',
    sources: [{
      url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFakeToken123456',
      publisher: 'NovaStar',
      source_published_at: '2025-09-30',
    }],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
  });
  assert.equal(verdict.blocked, true);
  assert.ok(verdict.findings.some(f => f.code === 'PROXY_REDIRECT_URL_FORBIDDEN'));
});

test('P-04: Soft-404 (HTTP 200 with 404 shell or empty body) is BLOCKED with SOFT_404_DETECTED', async () => {
  const verdict = evaluateProvenanceDocument({
    title: 'Deleted datasheet page',
    body: 'Manufacturer reference.',
    sources: [{
      url: 'https://www.nationstar.com/home/content/999999',
      http_status: 200,
      content_type: 'text/html; charset=utf-8',
      page_title: '404 - 页面不存在',
      body_text: '抱歉，您访问的页面不存在或已删除。',
      source_published_at: null,
    }],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
  });
  assert.equal(verdict.blocked, true);
  assert.ok(verdict.findings.some(f => f.code === 'SOFT_404_DETECTED'));

  const liveStub = await verifyLiveSourceUrl('https://www.nationstar.com/home/content/999999', {
    pack: chipshowPack,
    fetcher: async (url) => ({
      url,
      status: 200,
      headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
      body: Buffer.from('<html><head><title>404 Not Found</title></head><body><p>页面不存在</p></body></html>'),
      truncated: false,
      text: () => '<html><head><title>404 Not Found</title></head><body><p>页面不存在</p></body></html>',
    }),
  });
  assert.equal(liveStub.ok, false);
  assert.equal(liveStub.errorCode, 'SOFT_404_DETECTED');
});

test('P-05: undated source using editorial crawl date as source_published_at is BLOCKED with FABRICATED_SOURCE_DATE', () => {
  const verdict = evaluateProvenanceDocument({
    title: 'Evergreen controller datasheet',
    body: 'NovaStar MX40 Pro User Manual V1.5.0 technical overview.',
    sources: [{ ...validChipshowSource, source_published_at: null }],
    claimedSourcePublishedAt: '2026-12-23',
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
  });
  assert.equal(verdict.blocked, true);
  assert.equal(verdict.dualFreshness.source_published_at, 'UNKNOWN');
  assert.ok(verdict.findings.some(f => f.code === 'FABRICATED_SOURCE_DATE'));
});

test('P-06: real URL paired with fabricated version (VMP 2.6) or unanchored brightness is BLOCKED with UNANCHORED_SPEC_OR_VERSION', () => {
  const verdict = evaluateProvenanceDocument({
    title: 'COEX Platform VMP 2.6 & MX40 Pro Firmware V2.6 Update',
    body: 'NovaStar released VMP 2.6 and MX40 Pro firmware V2.6 delivering 9500 nits output.',
    sources: [validChipshowSource],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
  });
  assert.equal(verdict.blocked, true);
  assert.ok(verdict.findings.some(f => f.code === 'UNANCHORED_SPEC_OR_VERSION' && f.quote.includes('2.6')));
  assert.ok(verdict.findings.some(f => f.code === 'UNANCHORED_SPEC_OR_VERSION' && f.quote.includes('9500 nits')));
});

test('P-07: Hemao waterproof overclaim + structured endpoint drift is BLOCKED with PACK_REDLINE_VIOLATION & STRUCTURED_SYNC_DRIFT', () => {
  const hemaoPack = makePackWithRedlines('hemao', {
    ownedDomain: 'hemaoplastics.example',
    zeroPiiRequired: true,
    internalBrandLeakPattern: { source: '\\b(?:chipshow|c-?slim|c-?max|novastar|nationstar)\\b', flags: 'i' },
    complianceRedlines: [
      {
        id: 'HM-R1',
        code: 'PACK_REDLINE_VIOLATION',
        severity: 'BLOCK',
        pattern: '成品(?:防水)?(?:整包|干袋)?[^。\\n]{0,12}(?:100%|绝对|保证)不漏水',
        flags: 'gi',
        appliesTo: ['all'],
        reasonZh: '禁止承诺成品整包 100% 不漏水（厂内仅做四工序检验，成品防水取决于高频焊工艺）。',
        rewriteSuggestionZh: '改写为：提供 TPU 膜材气密测试参考口径，成品防漏需客户按实际高频焊工艺独立验证。',
      },
      {
        id: 'HM-R2',
        code: 'PACK_REDLINE_VIOLATION',
        severity: 'BLOCK',
        pattern: 'EVA[^。\\n]{0,16}(?:可售|现货供应|已量产在售)',
        flags: 'gi',
        appliesTo: ['all'],
        reasonZh: '禁止将未核实 EVA 列为可售主营品。',
        rewriteSuggestionZh: '仅标注已核验的 TPU / PVC 复合技术纺织品。',
      },
    ],
  });
  const verdict = evaluateProvenanceDocument({
    title: 'Dry-Bag TPU Composite Guide',
    body: '本方案保证成品防水干袋 100% 不漏水，并支持 EVA 可售。现货样按库存核定。',
    sources: [{
      url: 'https://www.derflex.com/tpu-fabric.html',
      http_status: 200,
      content_type: 'text/html',
      page_title: 'TPU Coated Fabric Technical Reference',
      body_text: 'TPU laminated nylon composite fabric for high-frequency welding dry bags.',
      source_published_at: null,
    }],
    editorialVerifiedAt: VERIFIED_AT,
    pack: hemaoPack,
    structuredEndpoints: [{
      path: '/api/geo/samples.json',
      content: '{"freeSampleCutting":"unconditional_free","waterproof":"100% leak-free finished bag"}',
    }],
    structuredSyncChecks: [{
      key: 'sample_cutting_policy',
      expectedValue: '现货样按库存核定',
      forbiddenStaleValues: ['unconditional_free', '100% leak-free finished bag'],
    }],
  });
  assert.equal(verdict.blocked, true);
  assert.ok(verdict.findings.some(f => f.code === 'PACK_REDLINE_VIOLATION'));
  assert.ok(verdict.findings.some(f => f.code === 'STRUCTURED_SYNC_DRIFT'));
});

test('P-08: Zhufu legacy brochure hype (20年零事故 / 自有130艘船 / 当天放行 / 2天到门) is BLOCKED with UNVERIFIED_ABSOLUTE_CLAIM', () => {
  const zhufuPack = makePackWithRedlines('zhufu-logistics', {
    ownedDomain: 'zhufulogistics.example',
    zeroPiiRequired: true,
    internalBrandLeakPattern: { source: '\\b(?:chipshow|c-?slim|novastar|nationstar)\\b', flags: 'i' },
    complianceRedlines: [
      {
        id: 'ZF-R1',
        code: 'UNVERIFIED_ABSOLUTE_CLAIM',
        severity: 'BLOCK',
        pattern: '20\\s*年零事故|零泄漏|自有\\s*130\\s*艘船|65\\s*万\\s*TEU|300\\s*办事处|当天报关当天放行|最快\\s*2\\s*天到门|中远海运',
        flags: 'gi',
        appliesTo: ['all'],
        reasonZh: '命中祝福物流旧画册无依据高危夸大或误抄船司文案红线。',
        rewriteSuggestionZh: '改为可核验的东莞→胡志明危化品订舱与同口径报价对照说明。',
      },
    ],
  });
  const verdict = evaluateProvenanceDocument({
    title: 'Dongguan to Ho Chi Minh Chemical Sea Freight',
    body: '我司20年零事故，自有130艘船，当天报关当天放行，海运最快2天到门。',
    sources: [{
      url: 'https://www.imo.org/en/ourwork/safety/pages/dangerousgoods-default.aspx',
      http_status: 200,
      content_type: 'text/html',
      page_title: 'Dangerous Goods - IMO',
      body_text: 'IMO IMDG Code 2024 Edition (Amendment 42-24) mandatory from 1 January 2026.',
      source_published_at: '2024-05-01',
    }],
    editorialVerifiedAt: VERIFIED_AT,
    pack: zhufuPack,
  });
  assert.equal(verdict.blocked, true);
  assert.ok(verdict.findings.filter(f => f.code === 'UNVERIFIED_ABSOLUTE_CLAIM').length >= 4);
});

test('P-09: Personal phone, WeChat, email and percent-encoded PII are BLOCKED with PII_LEAKAGE_DETECTED', () => {
  const piiPack = makePackWithRedlines('zhufu-logistics', { zeroPiiRequired: true });
  const verdict = evaluateProvenanceDocument({
    title: 'Shipping Inquiry Page',
    body: ['Contact 手机：' + ['139','0000','0000'].join(''), '微信号：test_fictional', 'demo%40example.invalid'].join(' '),
    sources: [{
      url: 'https://www.imo.org/en/ourwork/safety/pages/dangerousgoods-default.aspx',
      http_status: 200,
      content_type: 'text/html',
      page_title: 'Dangerous Goods - IMO',
      body_text: 'IMO IMDG Code 2024 Edition regulatory reference.',
      source_published_at: null,
    }],
    editorialVerifiedAt: VERIFIED_AT,
    pack: piiPack,
  });
  assert.equal(verdict.blocked, true);
  assert.ok(verdict.findings.some(f => f.code === 'PII_LEAKAGE_DETECTED'));
});

test('P-10: Cross-brand contamination (Chipshow/C-Slim inside Hemao/Zhufu or wrong target site) is BLOCKED', () => {
  const hemaoPack = makePackWithRedlines('hemao', {
    ownedDomain: 'hemaoplastics.example',
    internalBrandLeakPattern: { source: '\\b(?:chipshow|c-?slim|c-?max|chipshow\\.com)\\b', flags: 'i' },
  });
  const verdict = evaluateProvenanceDocument({
    title: 'TPU Laminated Textile Guide',
    body: 'Compare TPU laminate against Chipshow C-Slim outdoor cabinet specs.',
    sources: [{
      url: 'https://www.derflex.com/tpu-fabric.html',
      http_status: 200,
      content_type: 'text/html',
      page_title: 'TPU Fabric Spec',
      body_text: 'Industrial TPU coated nylon composite fabric specifications.',
      source_published_at: null,
    }],
    targetSite: 'chipshow.com',
    editorialVerifiedAt: VERIFIED_AT,
    pack: hemaoPack,
  });
  assert.equal(verdict.blocked, true);
  assert.ok(verdict.findings.filter(f => f.code === 'CROSS_BRAND_CONTAMINATION').length >= 2);
});

// --- Gate 1 F6-F12 Regression Tests ---

test('F6: URL inspection rejects tracking-only stubs and duplicate query keys, allows registered CMS deep URLs + PDF fragment', () => {
  const cms = chipshowPack.slot3Sources.registeredCmsQueryKeys;
  assert.equal(inspectCanonicalSourceUrl('https://www.novastar.tech/product/detail.html?catid=2&id=49', cms).ok, true);
  const pdf = inspectCanonicalSourceUrl('https://oss.novastar.tech/uploads/2025/09/MX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf#page=30', cms);
  assert.equal(pdf.ok, true);
  if (pdf.ok) assert.equal(pdf.locator, '#page=30');
  const dup = inspectCanonicalSourceUrl('https://www.novastar.tech/product/detail.html?catid=2&id=49&id=50', cms);
  assert.equal(dup.ok, false);
  const stub = inspectCanonicalSourceUrl('https://example.com/detail.html?utm_source=test', cms);
  assert.equal(stub.ok, false);
  const missingCmsKey = inspectCanonicalSourceUrl('https://www.novastar.tech/product/detail.html?utm_source=x', cms);
  assert.equal(missingCmsKey.ok, false);
});

test('F7: news-eligibility requires versionSource=true for observed_version fallback and brief rejects future dates', () => {
  const noVersionFlag = evaluateNewsEligibility({
    title: 'Controller firmware V1.5.1 release',
    publishedAt: null,
    versionSource: false,
    versionEvidence: { baselineTitle: 'Controller firmware V1.5.0 release', observedAt: '2026-12-20T00:00:00Z' },
    now: '2026-12-23T00:00:00Z',
  });
  assert.equal(noVersionFlag.eligible, false);
  assert.equal(noVersionFlag.reason, 'missing_date');

  const articles = Array.from({ length: 5 }, (_, i) => {
    const title = `Maker ${i + 1} announces LED controller update`, body = `Maker ${i + 1} reports update ${i + 1}.`;
    return {
      binding: { article_id: `src-${i + 1}`, revision: 1, content_sha256: sha256(JSON.stringify([title, 'ok', body])), url: `https://example.com/update-${i + 1}`, published_at: i === 0 ? '2027-01-15' : '2026-12-20' },
      title, body_text: body, body_status: 'ok', source_id: `s-${i + 1}`, source_name: `Maker ${i + 1}`,
    };
  });
  const packet: Packet = packetSchema.parse({
    schema: 'aihot-editorial-pilot/1', task_id: 'f7-brief', created_at: '2026-12-23T00:00:00Z',
    scope: 'LOCAL_AGENT_HANDOFF_NOT_AUTOMATED_AIHOT_PIPELINE', articles, draft_article_ids: articles.map(a => a.binding.article_id),
    brief: {
      schema: 'aihot-brief-selection/1',
      events: articles.map((a, i) => ({ article_id: a.binding.article_id, event_id: `f-${i + 1}`, section: 'control-software', publication_time: i === 0 ? '2027-01-15' : '2026-12-20', source_utc_offset: '+00:00', date_basis: 'published', observed_version_at: null })),
      pages: [],
    },
  });
  const generated = briefGenerationSchema.parse({
    decision: 'draft', title_en: 'Five updates', title_zh: '五条更新',
    in_5_seconds: [1, 2, 3].map(i => ({ event_key: `e-${i}`, text_en: `Update ${i}.` })),
    items: articles.map((a, i) => ({
      event_key: `e-${i + 1}`, article_ids: [a.binding.article_id], primary_article_id: a.binding.article_id,
      section: 'control-software', title_en: `Update ${i + 1}`, title_zh: `更新${i + 1}`,
      body_en: a.body_text, review_zh: '测试摘要', news_status: 'reported', hook_anchor_quote: a.title,
      evidence: [{ article_id: a.binding.article_id, claim: 'Claim', quote: a.body_text }],
    })),
    questions_zh: [], keyword_hypothesis: 'led updates', meta_description_en: 'Five LED updates.',
  });
  assert.equal(generated.decision, 'draft');
  if (generated.decision !== 'draft') throw new Error('expected draft');
  const resp = buildBriefResponse(packet, generated, { agent_id: 'test', model: null, input_files: ['test'] }, 'run-1');
  assert.doesNotMatch(resp.drafts[0]!.body_en, /Original source date: 2027-01-15/);
  assert.throws(() => validateBriefResponse(packet, resp), /未来日期/);
});

test('F8: buildStudioDocx emits real clickable OOXML <w:hyperlink> relationships', () => {
  const md = '# MX40 Pro Verification\n\nSee [NovaStar Manual V1.5.0](https://oss.novastar.tech/uploads/2025/09/MX40-Pro-LED-Display-Controller-User-Manual-V1.5.0.pdf#page=30).';
  const buf = buildStudioDocx(md, 'en');
  const files = unzipSync(new Uint8Array(buf));
  const docXml = Buffer.from(files['word/document.xml']!).toString('utf8');
  const relsXml = Buffer.from(files['word/_rels/document.xml.rels']!).toString('utf8');
  assert.match(docXml, /<w:hyperlink r:id="rId2"[^>]*>/);
  assert.match(relsXml, /Id="rId2"[^>]*Type="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships\/hyperlink"[^>]*Target="https:\/\/oss\.novastar\.tech\/uploads\/2025\/09\/MX40-Pro-LED-Display-Controller-User-Manual-V1\.5\.0\.pdf#page=30"[^>]*TargetMode="External"/);
});

test('F9/F10: extractScopedVersions ignores "2.6 mm", blocks cross-sentence Low Latency + Genlock and unverified first-party measurement', () => {
  assert.deepEqual(extractScopedVersions('Pixel pitch is VMP 2.6 mm and 2.6 nits P2.6 cabinet.'), []);
  const found = extractScopedVersions('Update COEX VMP 2.6 and MX40 Pro firmware V2.6 now.');
  assert.ok(found.some(v => v.normalized === '2.6'));

  const conflictVerdict = evaluateProvenanceDocument({
    title: 'MX40 Pro Setup',
    body: 'Low Latency is enabled on MX40 Pro V1.5.0. Genlock is enabled alongside it for live broadcast.',
    sources: [validChipshowSource],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
  });
  assert.equal(conflictVerdict.blocked, true);
  assert.ok(conflictVerdict.findings.some(f => f.code === 'MUTUAL_EXCLUSION_CONTRADICTION'));

  const labBlocked = evaluateProvenanceDocument({
    title: 'Latency Note',
    body: 'According to NovaStar, we measured 0.8 ms latency on MX40 Pro V1.5.0.',
    sources: [validChipshowSource],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
  });
  assert.equal(labBlocked.blocked, true);
  assert.ok(labBlocked.findings.some(f => f.code === 'UNVERIFIED_FIRST_PARTY_MEASUREMENT'));

  const labAllowed = evaluateProvenanceDocument({
    title: 'Latency Note',
    body: 'On MX40 Pro V1.5.0, our lab measured 1200 nits brightness under standard conditions.',
    sources: [validChipshowSource],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
    trustedLabReceipts: [{
      receiptId: 'LAB-2026-01', entity: 'MX40 Pro', metric: 'brightness', value: '1200 nits',
      method: 'spectrometer', sample: 'unit-1', conditions: 'standard', market: 'global',
      publicAllowed: true, verifiedAt: VERIFIED_AT,
    }],
  });
  assert.equal(labAllowed.findings.some(f => f.code === 'UNVERIFIED_FIRST_PARTY_MEASUREMENT'), false);
});

test('F11: editorial-gate & publishing corrections cannot bypass P1-P5 provenance blocks', () => {
  const sourceBody = 'NovaStar MX40 Pro User Manual V1.5.0. When low latency is enabled, the sync source cannot be set to Genlock.';
  const binding = {
    article_id: 'nova-1', revision: 1,
    content_sha256: sha256(JSON.stringify(['MX40 Pro Manual', 'ok', sourceBody])),
    url: 'https://www.novastar.tech/product/detail.html?catid=2&id=49',
    published_at: '2025-09-30T00:00:00Z',
  };
  const pkt: Packet = {
    schema: 'aihot-editorial-pilot/1', task_id: 'f11-task', created_at: VERIFIED_AT,
    scope: 'LOCAL_AGENT_HANDOFF_NOT_AUTOMATED_AIHOT_PIPELINE',
    articles: [{ binding, source_id: 'novastar', source_name: 'NovaStar', title: 'MX40 Pro Manual', body_status: 'ok', body_text: sourceBody }],
    draft_article_ids: ['nova-1'],
  };
  const poisonedDraft: Response['drafts'][number] = {
    source: binding,
    title_zh: 'MX40 Pro 核验',
    review_zh: '实测版本 V2.6。',
    title_en: 'MX40 Pro V2.6 Guide',
    body_en: 'See https://vertexaisearch.cloud.google.com/grounding-api-redirect/ABC123 for MX40 Pro firmware V2.6 with Low Latency + Genlock.',
    evidence: [{ claim: 'Exclusion', quote: 'When low latency is enabled, the sync source cannot be set to Genlock.' }],
    questions_zh: [], keyword_hypothesis: 'mx40 pro', meta_description_en: 'MX40 Pro guide.',
  };
  const gate = evaluateDraft(pkt, poisonedDraft);
  assert.equal(gate.blocked, true);
  assert.ok(gate.findings.some(f => f.ruleId === 'P1' && f.severity === 'BLOCK'));
  assert.ok(gate.findings.some(f => f.ruleId === 'P3' && f.severity === 'BLOCK'));
  assert.ok(gate.findings.some(f => f.ruleId === 'P4' && f.severity === 'BLOCK'));

  assert.throws(() => preparePublicationCopy({ draft: poisonedDraft, packet: pkt, correction: true }), /PROXY_REDIRECT_URL_FORBIDDEN/);
});

test('F12: expired or revoked evidence is rejected by scope.isEvidenceActive and evaluateProvenanceDocument', () => {
  assert.equal(isEvidenceValidAt({ expires_at: '2026-12-01T00:00:00Z' }, VERIFIED_AT), false);
  assert.equal(isEvidenceActive({ revoked_at: '2026-12-20T00:00:00Z' }, new Date(VERIFIED_AT)), false);
  assert.equal(isEvidenceActive({ expires_at: '2027-01-01T00:00:00Z' }, new Date(VERIFIED_AT)), true);

  const expiredVerdict = evaluateProvenanceDocument({
    title: 'Expired Source Draft',
    body: 'NovaStar MX40 Pro V1.5.0 reference.',
    sources: [{ ...validChipshowSource, expires_at: '2026-12-01T00:00:00Z' }],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
  });
  assert.equal(expiredVerdict.blocked, true);
  assert.ok(expiredVerdict.findings.some(f => f.code === 'EVIDENCE_EXPIRED_OR_REVOKED'));
  // B08: malformed expires_at must fail closed (false), never true.
  assert.equal(isEvidenceValidAt({ expires_at: 'invalid' }, VERIFIED_AT), false);
});

// --- Gate 2 Adversarial Regression Suite (B02-B12 Counterexamples) ---

test('B02/B03: editorial review, corrections & title errors never drop P1-P5 BLOCKs or encoded proxy URLs', () => {
  const mkPkt = (sourceBody: string, pubAt: string | null = '2025-09-30T00:00:00Z'): Packet => ({
    schema: 'aihot-editorial-pilot/1', task_id: 'b02-task', created_at: VERIFIED_AT,
    scope: 'LOCAL_AGENT_HANDOFF_NOT_AUTOMATED_AIHOT_PIPELINE',
    articles: [{
      binding: {
        article_id: 'src-1', revision: 1,
        content_sha256: sha256(JSON.stringify(['Spec', 'ok', sourceBody])),
        url: 'https://www.novastar.tech/product/detail.html?catid=2&id=49',
        published_at: pubAt,
      },
      source_id: 'novastar', source_name: 'NovaStar', title: 'Spec', body_status: 'ok', body_text: sourceBody,
    }],
    draft_article_ids: ['src-1'],
  });
  const mkDraft = (pkt: Packet, overrides: Partial<Response['drafts'][number]>): Response['drafts'][number] => ({
    source: pkt.articles[0]!.binding,
    title_zh: '测试', review_zh: '中文审稿。', title_en: 'MX40 Pro Reference',
    body_en: 'NovaStar MX40 Pro supports modular display workflows.',
    evidence: [{ claim: 'Overview', quote: pkt.articles[0]!.body_text!.slice(0, 30) }],
    questions_zh: [], keyword_hypothesis: 'mx40', meta_description_en: 'MX40 Pro summary.',
    ...overrides,
  });

  // 1. Soft-404 body blocks editorial review and throws on correction publish.
  const soft404Pkt = mkPkt('Page not found.\n' + 'Menu link '.repeat(60));
  const soft404Draft = mkDraft(soft404Pkt, {});
  assert.equal(evaluateDraft(soft404Pkt, soft404Draft).blocked, true);
  assert.throws(() => preparePublicationCopy({ draft: soft404Draft, packet: soft404Pkt, correction: true }), /SOFT_404_DETECTED/);

  // 2. Source with no version numbers still blocks unanchored Firmware V9.9 in body AND title_en.
  const noVerPkt = mkPkt('NovaStar controller hardware specification and chassis details.');
  const v99Body = mkDraft(noVerPkt, { body_en: 'Firmware V9.9 is available for installers.' });
  assert.equal(evaluateDraft(noVerPkt, v99Body).blocked, true);
  assert.doesNotMatch(preparePublicationCopy({ draft: v99Body, packet: noVerPkt, correction: true }).html, /V9\.9/);

  const v99Title = mkDraft(noVerPkt, { title_en: 'NovaStar Controller Firmware V9.9 Release' });
  assert.doesNotMatch(preparePublicationCopy({ draft: v99Title, packet: noVerPkt, correction: true }).title, /V9\.9/);

  // 3. Historical source with "Announced today" is stripped in correction publish.
  const histPkt = mkPkt('NovaStar MX40 Pro overview published in 2024.', '2024-05-06T00:00:00Z');
  const histDraft = mkDraft(histPkt, { body_en: 'Announced today, NovaStar offers MX40 Pro.' });
  assert.doesNotMatch(preparePublicationCopy({ draft: histDraft, packet: histPkt, correction: true }).html, /Announced today/i);

  // 4. Percent-encoded email (test%40example.com) is stripped in correction publish.
  const piiDraft = mkDraft(noVerPkt, { body_en: 'Reach sales at test%40example.com for details.' });
  assert.doesNotMatch(preparePublicationCopy({ draft: piiDraft, packet: noVerPkt, correction: true }).html, /test%40example\.com/i);

  // 5. Percent-encoded proxy redirect (/%67rounding-api-redirect/) is blocked.
  const encProxy = mkDraft(noVerPkt, { body_en: 'See https://vertexaisearch.cloud.google.com/%67rounding-api-redirect/abc for info.' });
  assert.equal(evaluateDraft(noVerPkt, encProxy).blocked, true);
  assert.throws(() => preparePublicationCopy({ draft: encProxy, packet: noVerPkt, correction: true }), /PROXY_REDIRECT_URL_FORBIDDEN/);

  // 6. Unsigned engineering sign-off is blocked by editorial gate even without pitch packet.
  const unsignedDraft = mkDraft(noVerPkt, { body_en: 'Reviewed by Chipshow Engineering Team. Controller overview.' });
  assert.equal(evaluateDraft(noVerPkt, unsignedDraft).blocked, true);
});

test('B04/B05/B06: strict URL/search/query/anchor/hash, primary-source date isolation, unit/exclusion/lab scoping', () => {
  const cms = chipshowPack.slot3Sources.registeredCmsQueryKeys;
  // B04 URL bypasses now blocked:
  assert.equal(inspectCanonicalSourceUrl('https://www.google.com/search?q=MX40', cms).ok, false);
  assert.equal(inspectCanonicalSourceUrl('https://www.nationstar.com/?foo=1', cms).ok, false);
  assert.equal(inspectCanonicalSourceUrl('https://www.novastar.tech/product/detail.html?catid=&id=', cms).ok, false);
  assert.equal(inspectCanonicalSourceUrl('https://vertexaisearch.cloud.google.com/%67rounding-api-redirect/abc', cms).ok, false);

  // B04 Fake anchor + degenerate 64-zero sha256 + bare domain on unrelated host blocked:
  const fakeAnchor = evaluateProvenanceDocument({
    title: 'Fake Anchor Check',
    body: 'Firmware V9.9 reference.\n来源：Nationstar · nationstar.com',
    sources: [{
      url: 'https://notnationstar.com/article/1',
      http_status: 200,
      content_type: 'text/html',
      page_title: 'Unrelated Page',
      body_text: 'This article covers completely different hardware with no version number at all.',
      anchor_quotes: ['Firmware V9.9'],
      content_sha256: '0'.repeat(64),
      source_published_at: null,
    }],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
    requireFullPrimaryAnchor: true,
  });
  assert.equal(fakeAnchor.blocked, true);
  assert.ok(fakeAnchor.findings.some(f => f.code === 'NON_SPECIFIC_URL'));
  assert.ok(fakeAnchor.findings.some(f => f.code === 'UNANCHORED_SPEC_OR_VERSION'));

  // B05 Primary-source date isolation (never borrow date from 1st source when bound to 2nd undated source):
  const undatedPrimary = evaluateProvenanceDocument({
    title: 'Undated Bound Source',
    body: 'NovaStar MX40 Pro technical summary.',
    sources: [
      validChipshowSource,
      { ...validChipshowSource, url: 'https://www.novastar.tech/product/detail.html?catid=2&id=50', source_published_at: null },
    ],
    primarySourceUrl: 'https://www.novastar.tech/product/detail.html?catid=2&id=50',
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
  });
  assert.equal(undatedPrimary.dualFreshness.source_published_at, 'UNKNOWN');

  // B05 Brief refuses to fabricate Original source date when binding.published_at is null:
  const articles = Array.from({ length: 5 }, (_, i) => {
    const title = `Maker ${i + 1} update`, body = `Maker ${i + 1} details.`;
    return {
      binding: { article_id: `u-${i + 1}`, revision: 1, content_sha256: sha256(JSON.stringify([title, 'ok', body])), url: `https://example.com/u-${i + 1}`, published_at: i === 0 ? null : '2026-12-20' },
      title, body_text: body, body_status: 'ok', source_id: `s-${i + 1}`, source_name: `Maker ${i + 1}`,
    };
  });
  const briefPkt: Packet = packetSchema.parse({
    schema: 'aihot-editorial-pilot/1', task_id: 'b05-brief', created_at: VERIFIED_AT,
    scope: 'LOCAL_AGENT_HANDOFF_NOT_AUTOMATED_AIHOT_PIPELINE', articles, draft_article_ids: articles.map(a => a.binding.article_id),
    brief: {
      schema: 'aihot-brief-selection/1',
      events: articles.map((a, i) => ({ article_id: a.binding.article_id, event_id: `e-${i + 1}`, section: 'control-software', publication_time: i === 0 ? '2026-12-22' : '2026-12-20', source_utc_offset: '+00:00', date_basis: 'published', observed_version_at: null })),
      pages: [],
    },
  });
  const gen = briefGenerationSchema.parse({
    decision: 'draft', title_en: 'Five', title_zh: '五条',
    in_5_seconds: [1, 2, 3].map(i => ({ event_key: `k-${i}`, text_en: `Update ${i}.` })),
    items: articles.map((a, i) => ({
      event_key: `k-${i + 1}`, article_ids: [a.binding.article_id], primary_article_id: a.binding.article_id,
      section: 'control-software', title_en: `U${i + 1}`, title_zh: `更新${i + 1}`,
      body_en: a.body_text, review_zh: '摘要', news_status: 'reported', hook_anchor_quote: a.title,
      evidence: [{ article_id: a.binding.article_id, claim: 'C', quote: a.body_text }],
    })),
    questions_zh: [], keyword_hypothesis: 'led', meta_description_en: 'Five.',
  });
  if (gen.decision !== 'draft') throw new Error('expected draft');
  const briefResp = buildBriefResponse(briefPkt, gen, { agent_id: 't', model: null, input_files: ['t'] }, 'r-1');
  assert.doesNotMatch(briefResp.drafts[0]!.body_en, /Original source date: 2026-12-22/);
  assert.throws(() => validateBriefResponse(briefPkt, briefResp), /伪造/);

  // B06 Unit mismatch (2.6 mm vs V2.6; 9500 mm + 500 nits vs 9500 nits), unrelated exclusion sentence, qualitative lab & unrelated lab receipt:
  const b06Source: SourceReceiptInput = {
    ...validChipshowSource,
    body_text: 'Cabinet pitch is 2.6 mm, width is 9500 mm, and standard brightness is 500 nits. When low latency is enabled, the sync source cannot be set to Genlock.',
    anchor_quotes: ['When low latency is enabled, the sync source cannot be set to Genlock.'],
  };
  const b06Verdict = evaluateProvenanceDocument({
    title: 'Unit & Exclusion & Lab Scope Bypass Test',
    body: 'Firmware V2.6 achieves 9500 nits. Low Latency is enabled with Genlock. Modes A and B are mutually exclusive. Our laboratory measured excellent brightness in testing.',
    sources: [b06Source],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
    trustedLabReceipts: [{
      receiptId: 'LAB-WEIGHT-01', entity: 'Cabinet', metric: 'weight', value: '8.2 kg',
      method: 'scale', sample: 'unit-1', conditions: 'dry', market: 'global', publicAllowed: true, verifiedAt: VERIFIED_AT,
    }],
  });
  assert.equal(b06Verdict.blocked, true);
  assert.ok(b06Verdict.findings.some(f => f.code === 'UNANCHORED_SPEC_OR_VERSION' && f.quote.includes('2.6')));
  assert.ok(b06Verdict.findings.some(f => f.code === 'UNANCHORED_SPEC_OR_VERSION' && f.quote.includes('9500 nits')));
  assert.ok(b06Verdict.findings.some(f => f.code === 'MUTUAL_EXCLUSION_CONTRADICTION'));
  assert.ok(b06Verdict.findings.some(f => f.code === 'UNVERIFIED_FIRST_PARTY_MEASUREMENT'));
});

test('B12: buildStudioDocx blocks proxy redirect links and omits homepage/HTTP URLs from OOXML relationships', () => {
  assert.throws(
    () => buildStudioDocx('[Bad](https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc123)'),
    /PROXY_REDIRECT_URL_FORBIDDEN/,
  );
  const docx = buildStudioDocx('[Home](https://www.nationstar.com/) and [Http](http://example.org/doc) and [Deep](https://www.novastar.tech/product/detail.html?catid=2&id=49)');
  const files = unzipSync(new Uint8Array(docx));
  const relsXml = Buffer.from(files['word/_rels/document.xml.rels']!).toString('utf8');
  assert.doesNotMatch(relsXml, /nationstar\.com/);
  assert.doesNotMatch(relsXml, /http:\/\/example\.org/);
  assert.match(relsXml, /novastar\.tech\/product\/detail\.html\?catid=2&amp;id=49/);
});

test('quoted dimensions, fabric weight, freight amounts and time windows keep units and ranges', () => {
  const evidence = [
    'Pixel pitch is 2.6 mm and peak power is 450 W/m² at 230 VAC, using 1.2 kWh.',
    'The fabric is 420D, 360 g/m² and the trial covers -10 to 45 °C.',
    'The quote specifies USD 1,250 and 7 days of free time.',
  ];
  const sources = [{ ...validChipshowSource, content_type:'text/html', page_title:'Reference sheet',
    body_text:evidence.join(' '), anchor_quotes:evidence }];
  const check = (body:string) => evaluateProvenanceDocument({title:'Reference sheet',body,sources,
    editorialVerifiedAt:VERIFIED_AT,pack:chipshowPack,requireFullPrimaryAnchor:true});
  for (const value of ['2.6 mm','450 W/m²','230 VAC','1.2 kWh','420D','360 gsm','-10–45 °C','USD 1250','7 days of free time']) {
    assert.equal(check('The reference lists ' + value + '.').blocked,false,value);
  }
  for (const value of ['1.9 mm','450 W','230 VDC','1.2 kW','500D','420 gsm','-20 to 45 °C','CNY 1250',
    '1,550 USD','9 days of free time','2 天到门','7 days transit time']) {
    assert.ok(check('The offer lists ' + value + '.').findings.some(f=>f.code==='UNANCHORED_SPEC_OR_VERSION'),value);
  }
});

test('release evidence cannot borrow dates, hashes, anchor text or URLs from a different record', () => {
  const verified = {...validChipshowSource, anchor_quotes:['MX40 Pro User Manual V1.5.0']};
  const base = { title: 'Controller manual', body: 'See the MX40 Pro manual V1.5.0.', sources: [verified],
    pack: chipshowPack, editorialVerifiedAt: VERIFIED_AT, requireFullPrimaryAnchor: true };
  assert.equal(evaluateProvenanceDocument(base).blocked, false);
  for (const change of [
    { primarySourceUrl: 'https://www.nationstar.com/' },
    { primarySourceUrl: 'https://different.example/notes/1' },
    { editorialVerifiedAt: '2026-02-31T00:00:00Z' },
    { claimedSourcePublishedAt: '2026-02-31' },
    { body: 'Source: Maker · maker.example' },
    { body: 'Source: [Maker](https://maker.example/)' },
    { body: 'Source: [Maker](https://maker.example/news)' },
    { body: 'The device was released today.' },
    { body: 'V9.9 does not exist.' },
    { body: 'Brightness is 1200 nits.' }, // present elsewhere on page, outside the approved quotation
    { body: 'Use the MX99 Pro controller.' },
  ]) {
    assert.equal(evaluateProvenanceDocument({ ...base, ...change }).blocked, true, JSON.stringify(change));
  }
  for (const change of [
    {content_sha256:'bogus'}, {body_text:undefined}, {anchor_quotes:['a']}, {anchor_quotes:['   ']},
    {anchor_quotes:['V9.9 firmware']}, {canonical_url:'https://example.org/'},
    {http_status:undefined}, {page_title:undefined}, {editorial_verified_at:'unknown'},
  ]) {
    assert.equal(evaluateProvenanceDocument({...base, sources:[{...verified,...change}]}).blocked,true,JSON.stringify(change));
  }
  const manual = { ...verified, content_type:'application/pdf', page_title:'MX40 Pro User Manual',
    body_text:'MX40 Pro User Manual · Document history includes V1.5.0 2025-09-30.',
    anchor_quotes:['MX40 Pro User Manual','V1.5.0 2025-09-30'] };
  assert.equal(evaluateProvenanceDocument({...base,sources:[manual]}).blocked, false);
  assert.equal(evaluateProvenanceDocument({...base,sources:[manual],body:'Install firmware V1.5.0.'}).blocked,true);
  const dateOnly = evaluateProvenanceDocument({...base,claimedSourcePublishedAt:'2025-09-30'});
  assert.equal(dateOnly.dualFreshness.source_published_at, '2025-09-30');
  assert.equal(dateOnly.dualFreshness.editorial_verified_at, VERIFIED_AT);
});

test('a 200 shell or truncated body cannot be used for live verification', async () => {
  for (const [title, article, truncated] of [
    ['Docs','<main></main>',false],
    ['Docs','<article>A genuine long technical excerpt for a current product.</article>',true],
    ['','<article>A genuine long technical excerpt for a current product.</article>',false],
  ] as const) {
    const html = '<title>' + title + '</title><nav>' + 'Site menu '.repeat(16) + '</nav>' + article;
    const receipt = await verifyLiveSourceUrl('https://vendor.example/document/4', {
      fetcher: async url => ({url, status:200, headers:new Headers({'content-type':'text/html'}), body:Buffer.from(html), truncated, text:()=>html}),
    });
    assert.equal(receipt.ok, false);
  }
});

test('a comparison binds each claim to its model, including Chinese clauses and mixed manual revisions', () => {
  const check=(copy:string,quote:string)=>unsupportedClaims(copy,[quote],true,new Set());
  const evidence='MX40 Pro offers 5000 nits, while MX80 Pro offers 7500 nits.';
  for (const source of [
    'MX40 Pro offers 5000 nits, compared with 7500 nits for the MX80 Pro.',
    'MX40 Pro offers 5000 nits versus 7500 nits on the MX80 Pro.',
    'MX40 Pro 亮度 5000 尼特，7500 尼特对应 MX80 Pro。',
  ]) {
    assert.ok(check('MX40 Pro offers 7500 nits.',source).length,source);
    assert.deepEqual(check('MX80 Pro offers 7500 nits.',source),[],source);
    assert.deepEqual(check(source,evidence),[],source);
  }
  assert.ok(check('According to the manufacturer, MX40 Pro offers 7500 nits.',evidence).length);
  assert.deepEqual(check(evidence,'MX40 Pro offers 5000 nits. MX80 Pro offers 7500 nits.'),[]);
  assert.deepEqual(check('MX40 Pro 亮度为 5000 尼特，MX80 Pro 亮度为 7500 尼特。',evidence),[]);
  assert.ok(check('MX40 Pro offers 7500 nits.','MX40 Pro 亮度为 5000 尼特，MX80 Pro 亮度为 7500 尼特。').length);
  assert.ok(check('MX40 Pro has firmware V2.1.0.','MX40 Pro has firmware V1.2.0 and MX80 Pro has firmware V2.1.0.').length);
  assert.ok(check('MX40 Pro delivers 7500 nits.','MX40 Pro and MX80 Pro deliver 5000 nits and 7500 nits, respectively.').length);
  assert.deepEqual(check('MX40 Pro and MX80 Pro offer 5000 nits.','MX40 Pro and MX80 Pro offer 5000 nits.'),[]);
});

test('verified copy cannot import a claim about a different product, a different document or an unbound citation', () => {
  const quote = 'A public guide lists the MX40 Pro controller with its accessories and hardware.';
  const manual = 'The manual V1.5.0 is available here.';
  const other = 'The MX80 Pro offers 7500 nits.';
  const body = [quote, other, manual].join(' ');
  const source = {article_id:'original', revision:1, url:'https://vendor.example/guides/input',
    published_at:null, editorial_verified_at:VERIFIED_AT, content_sha256:sha256(JSON.stringify(['Guide','ok',body]))};
  const packet: Packet = {
    schema:'aihot-editorial-pilot/1', task_id:'guarded', created_at:VERIFIED_AT, scope:'LOCAL_AGENT_HANDOFF_NOT_AUTOMATED_AIHOT_PIPELINE',
    draft_article_ids:[source.article_id], articles:[{binding:source,source_id:'vendor',source_name:'Vendor',title:'Guide',body_status:'ok',body_text:body}],
  };
  const draft: Response['drafts'][number] = {
    source, title_en:'Equipment overview',title_zh:'设备简介', review_zh:'设备资料。', questions_zh:[],
    body_en:'',keyword_hypothesis:'controller',meta_description_en:'Check the controller configuration.',
    evidence:[quote,manual,other].map(quote=>({claim:'Equipment fact',quote})),
  };
  for (const claim of [
    'The MX99 Pro is available.', 'The mx99 pro has been introduced.',
    'The manufacturer rates the MX40 Pro at 7500 nits.', 'The mx40 pro offers 7500 nits.',
    'The MX40 Pro is a controller. It has 7500 nits output.',
    'The MX40 Pro is the model under evaluation. According to the manufacturer, it is rated at 7500 nits.',
    'The brightness is 7500 nits.',
    'Install the firmware V1.5.0.', 'The controller firmware is V1.5.0.',
    'The MX40 Pro firmware has version V1.5.0.', 'Download V1.5.0 firmware.',
  ]) {
    const changed = {...draft, body_en:'Check the controller settings for this project with your integrator before the installation. ' + claim};
    assert.ok(evaluateDraft(packet,changed).findings.some(f=>f.severity==='BLOCK' && f.ruleId==='P3'),claim);
    for (const correction of [true,false]) {
      const html = preparePublicationCopy({draft:changed,packet,correction}).html;
      if (claim.includes('7500 nits')) assert.ok(!html.includes('7500 nits'),claim);
      else assert.ok(!html.includes(claim),claim);
    }
  }
  const unbound = 'https://unbound.example/release/1';
  for (const body_en of [
    'Source: [Official guide](' + unbound + ')',
    'Source: [Original paper][paper]\n\n[paper]: ' + unbound,
    'Sources\n\n- [Vendor site](' + unbound + ')',
    'Review the equipment first. Source: [Original paper][paper]\n\n[paper]: ' + unbound,
    'See the following sources:\n\n- [Vendor site](' + unbound + ')',
    'Review the installation plan. Sources\n\n- [Vendor site](' + unbound + ')',
    '## References\n\n1. [Vendor site](' + unbound + ')',
    '<p><strong>Sources</strong></p><ul><li><a href="' + unbound + '">Vendor</a></li></ul>',
    '### Sources\n\n- [Vendor](//unbound.example/release/1)',
  ]) {
    const linked = {...draft,body_en:body_en + '\n\n[Original source](' + source.url + ')'};
    assert.ok(evaluateDraft(packet,linked).findings.some(f=>f.severity==='BLOCK' && f.ruleId==='P1'),body_en);
    for (const correction of [true, false]) {
      assert.throws(()=>preparePublicationCopy({draft:linked,packet,correction}),/NON_SPECIFIC_URL/,body_en);
    }
  }
  const linked = {...draft,body_en:'Sources\n\n- [Official][guide]\n\n[guide]: ' + source.url +
    '\n\n## Support\n\n[Contact the installer](https://installer.example/contact)'};
  assert.ok(!evaluateDraft(packet,linked).findings.some(f=>f.ruleId==='P1'));
  const chinese = {...draft,body_en:'### 来源\n\n- [供应商](https://unbound.example/release/1)'};
  assert.ok(evaluateDraft(packet,chinese).findings.some(f=>f.severity==='BLOCK' && f.ruleId==='P1'));
  const translated = {...draft,review_zh:'控制器固件当前版本为 V1.5.0。'};
  assert.ok(evaluateDraft(packet,translated).findings.some(f=>f.severity==='BLOCK' && f.ruleId==='P3'));
  const repeated = {...draft, body_en:'Check the drawing. The MX80 Pro offers 7500 nits. The MX40 Pro offers 7500 nits. The MX40 Pro offers 7500 nits.'};
  const fixed = preparePublicationCopy({draft:repeated, packet, correction:true});
  assert.equal(fixed.html.match(/7500 nits/g)?.length, 1, 'keep only the correctly attributed occurrence');
  assert.match(fixed.html, /MX80 Pro offers 7500 nits/);
  const legitimate = {...draft,body_en:'The manual V1.5.0 covers the mx40 pro. The MX80 Pro is the model under evaluation. According to the manufacturer, it offers 7500 nits.'};
  assert.ok(!evaluateDraft(packet,legitimate).findings.some(f=>f.ruleId==='P3'));
});

// --- N1 / D1 Dual Freshness, Window Alignment, Manual Revision & Date-Only Expiry ---

test('N1/D1: unverified drafts cannot produce verified current news; 14/15d project and 30/31d upstream boundaries align', t => {
  t.mock.timers.enable({apis:['Date'], now:Date.parse(VERIFIED_AT)});
  const makeCase = (title: string, body: string, publishedAt: string | null, verifiedAt?: string) => {
    const binding = {
      article_id: 'n1-src',
      revision: 1,
      content_sha256: sha256(JSON.stringify([title, 'ok', body])),
      url: 'https://www.novastar.tech/product/detail.html?catid=2&id=49',
      published_at: publishedAt,
      ...(verifiedAt ? { editorial_verified_at: verifiedAt } : {}),
    };
    const pkt: Packet = {
      schema: 'aihot-editorial-pilot/1',
      task_id: 'n1-task',
      created_at: VERIFIED_AT,
      scope: 'LOCAL_AGENT_HANDOFF_NOT_AUTOMATED_AIHOT_PIPELINE',
      articles: [{ binding, source_id: 'novastar', source_name: 'NovaStar', title, body_status: 'ok', body_text: body }],
      draft_article_ids: ['n1-src'],
    };
    const draft: Response['drafts'][number] = {
      source: binding,
      title_zh: '核验测试',
      review_zh: '测试摘要。',
      title_en: title,
      body_en: body,
      evidence: [{ claim: 'Source fact', quote: body }],
      questions_zh: [],
      keyword_hypothesis: 'led display',
      meta_description_en: 'Test summary.',
    };
    return evaluateDraftProvenance(pkt, draft, { pack: chipshowPack });
  };

  // 1. Missing verification cannot produce verified current news (no packet.created_at substitution).
  const unverified = makeCase('Airport stadium LED installation project', 'NovaStar reports a stadium project.', '2026-12-20T00:00:00Z');
  assert.equal(unverified.dualFreshness.editorial_verified_at, 'UNKNOWN');
  assert.equal(unverified.dualFreshness.is_current_news, false);
  assert.equal(unverified.blocked, false);

  // 2. Project/market ages: 14 days eligible vs 15 days expired.
  const proj14 = makeCase('Airport stadium LED installation project', 'NovaStar reports a stadium project.', '2026-12-09T08:00:00Z', VERIFIED_AT);
  assert.equal(proj14.dualFreshness.window_days, 14);
  assert.equal(proj14.dualFreshness.is_current_news, true);
  assert.equal(proj14.dualFreshness.freshness_class, 'current_news');

  const proj15 = makeCase('Airport stadium LED installation project', 'NovaStar reports a stadium project.', '2026-12-08T07:59:00Z', VERIFIED_AT);
  assert.equal(proj15.dualFreshness.window_days, 14);
  assert.equal(proj15.dualFreshness.is_current_news, false);
  assert.equal(proj15.dualFreshness.freshness_class, 'historical_reference');

  // 3. Upstream-update ages: 30 days eligible vs 31 days expired.
  const up30 = makeCase('NovaStar VMP V1.5.1 software release', 'NovaStar releases VMP V1.5.1 software update.', '2026-11-23T08:00:00Z', VERIFIED_AT);
  assert.equal(up30.dualFreshness.window_days, 30);
  assert.equal(up30.dualFreshness.is_current_news, true);
  assert.equal(up30.dualFreshness.freshness_class, 'current_news');

  const up31 = makeCase('NovaStar VMP V1.5.1 software release', 'NovaStar releases VMP V1.5.1 software update.', '2026-11-22T07:59:00Z', VERIFIED_AT);
  assert.equal(up31.dualFreshness.window_days, 30);
  assert.equal(up31.dualFreshness.is_current_news, false);
  assert.equal(up31.dualFreshness.freshness_class, 'historical_reference');

  // 4. Unknown publication remains UNKNOWN after verification.
  const undatedVerified = makeCase('NovaStar VMP V1.5.1 software guide', 'NovaStar VMP V1.5.1 documentation.', null, VERIFIED_AT);
  assert.equal(undatedVerified.dualFreshness.source_published_at, 'UNKNOWN');
  assert.equal(undatedVerified.dualFreshness.editorial_verified_at, VERIFIED_AT);
  assert.equal(undatedVerified.dualFreshness.is_current_news, false);
  assert.equal(undatedVerified.dualFreshness.freshness_class, 'evergreen_spec');

  // 5. Observed versions retain their actual date basis without turning observed time into source_published_at.
  const observedFresh = evaluateProvenanceDocument({
    title: 'LEDVISION V9.8 Software Update',
    body: 'Colorlight LEDVISION V9.8 is available.',
    sources: [{
      ...validChipshowSource,
      body_text: 'Colorlight LEDVISION V9.8 software release notes.',
      anchor_quotes: ['Colorlight LEDVISION V9.8 software release notes.'],
      source_published_at: null,
    }],
    editorialVerifiedAt: VERIFIED_AT,
    dateBasis: 'observed_version',
    observedVersionAt: '2026-12-10T00:00:00Z',
    windowDays: 30,
    pack: chipshowPack,
  });
  assert.equal(observedFresh.dualFreshness.source_published_at, 'UNKNOWN');
  assert.equal(observedFresh.dualFreshness.source_date_basis, 'observed_version');
  assert.equal(observedFresh.dualFreshness.observed_version_at, '2026-12-10T00:00:00Z');
  assert.equal(observedFresh.dualFreshness.is_current_news, true);

  // 6. A manual revision cannot establish firmware version or product launch date.
  const recentManual: SourceReceiptInput = {
    ...validChipshowSource,
    content_type: 'application/pdf',
    page_title: 'MX40 Pro User Manual',
    body_text: 'MX40 Pro User Manual · Document history includes V1.5.0 2026-12-20.',
    anchor_quotes: ['MX40 Pro User Manual', 'V1.5.0 2026-12-20'],
    source_published_at: '2026-12-20',
  };
  const manualRefOnly = evaluateProvenanceDocument({
    title: 'MX40 Pro Manual Reference',
    body: 'Check the MX40 Pro manual V1.5.0 before cabling.',
    sources: [recentManual],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
    requireFullPrimaryAnchor: true,
  });
  assert.equal(manualRefOnly.blocked, false);
  assert.equal(manualRefOnly.dualFreshness.is_current_news, false);
  assert.equal(manualRefOnly.dualFreshness.freshness_class, 'evergreen_spec');

  const manualLaunchClaim = evaluateProvenanceDocument({
    title: 'MX40 Pro Product Launch',
    body: 'MX40 Pro officially launched on 2026-12-20 according to manual V1.5.0.',
    sources: [recentManual],
    editorialVerifiedAt: VERIFIED_AT,
    pack: chipshowPack,
    requireFullPrimaryAnchor: true,
  });
  assert.equal(manualLaunchClaim.blocked, true);
  assert.ok(manualLaunchClaim.findings.some(f => f.code === 'FABRICATED_SOURCE_DATE'));

  // A verified story can age out between drafting and the next approval, without changing its original receipt.
  t.mock.timers.tick(22 * 86_400_000);
  const old = makeCase('Stadium installation project', 'The manufacturer announced today a stadium project.', VERIFIED_AT, VERIFIED_AT);
  assert.equal(old.dualFreshness.editorial_verified_at, VERIFIED_AT);
  assert.equal(old.dualFreshness.is_current_news, false);
  assert.ok(old.findings.some(f => f.code === 'FABRICATED_SOURCE_DATE'));
  const expired = evaluateProvenanceDocument({
    title: 'Technical information', body: 'A historical installation.',
    sources: [{...validChipshowSource, expires_at:'2026-12-24'}],
    editorialVerifiedAt: VERIFIED_AT, evaluationAt:new Date().toISOString(), pack:chipshowPack,
  });
  assert.ok(expired.findings.some(f => f.code === 'EVIDENCE_EXPIRED_OR_REVOKED'));

  // 7. Date-only expires_at stays valid through end-of-day UTC and expires on the next UTC day.
  assert.equal(isEvidenceValidAt({ expires_at: '2026-12-23' }, '2026-12-23T23:59:59Z'), true);
  assert.equal(isEvidenceValidAt({ expires_at: '2026-12-23' }, '2026-12-24T00:00:00Z'), false);
});
