// W3 Four-Pack Validation, Zero-PII, 4x3 Cross-Brand Isolation, Pre-Deployment & Website GEO Deliverable Tests.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { evaluatePackRedlines, validateIndustryPack, type IndustryPack } from '@aihot/contracts/industry-pack';
import { exportStudioBundle, listPackIds, readPackRaw, scanPackSafety, verifyStudioBundleSync } from '../scripts/aihot-pack.ts';
import {
  checkStructuredEndpointSync,
  evaluateProvenanceDocument,
  scanDecodedPii,
} from '@aihot/contracts/provenance';
import { assertInstallationIdentityMatch } from '../packages/backend/src/installation-identity.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERIFIED_AT = '2026-12-23T08:00:00Z';

test('a site cannot be activated under the wrong publishing slot or share that slot with another site', () => {
  const { pack } = readPackRaw('chipshow');
  const [first] = pack.slot1Identity.ownedSites;
  for (const sites of [[{ ...first, releaseKey: 'OTHER' }], [{ ...first, geoKey: 'us' }], [first, first]]) {
    assert.throws(() => validateIndustryPack({ ...pack, slot1Identity: { ...pack.slot1Identity, ownedSites: sites } }), z.ZodError);
  }
});

test('the offline demo evaluates edits against the actual gate, isolates evidence, and rejects stale exports', () => {
  using dir = mkdtempDisposableSync(path.join(tmpdir(), 'studio-demo-'));
  const bundle = path.join(dir.path, 'bundle.json');
  const output = path.join(dir.path, 'demo.html');
  const run = () => execFileSync(process.execPath, [
    path.join(ROOT, 'scripts/build-studio-demo.mjs'), '--bundle', bundle, '--out', output,
  ], { stdio: 'pipe' });
  exportStudioBundle(bundle);
  run();
  const html = readFileSync(output, 'utf8');
  const script = html.match(/<script id="studio-checks">([\s\S]*?)<\/script>/);
  assert.ok(script);
  runInNewContext(script[1] + `
    for (const sample of data.samples) {
      const state = ui.preset(sample.packId, sample.id);
      const result = ui.check(sample.packId, state);
      assert.equal(result.status, 'BLOCK', sample.id);
      for (const code of sample.expectedCodes) assert.ok(result.findings.some(f => f.code === code), sample.id);
    }
    for (const id of data.bundle.packOrder) {
      const clean = ui.preset(id, 'CLEAN');
      const {before, after} = ui.compare(id);
      assert.ok(after.passed > before.passed);
      assert.equal(after.status, id === 'b2b-universal' ? 'HOLD' : 'PASS');
      assert.equal(ui.check(id, {...clean, body:''}).status, 'HOLD');
    }
    const led = ui.preset('chipshow', 'CLEAN');
    const changed = ui.check('chipshow', {...led, body:'Output is 79341 nits.'});
    assert.ok(changed.findings.some(f => f.code === 'UNANCHORED_SPEC_OR_VERSION'));
    const fabric = ui.preset('hemao', 'CLEAN');
    assert.equal(ui.check('hemao', {...fabric, url:led.url, date:'UNKNOWN'}).status, 'HOLD');
    assert.equal(ui.check('hemao', {...fabric, condition:'missing'}).status, 'BLOCK');
    assert.ok(ui.score('hemao', {...fabric, title:'Guide'}).passed < ui.compare('hemao').after.passed);
  `, { assert, URL, URLSearchParams, TextEncoder, TextDecoder });
  const changed = JSON.parse(readFileSync(bundle, 'utf8'));
  changed.packs.hemao.complianceRedlines = [];
  writeFileSync(bundle, JSON.stringify(changed));
  assert.throws(run, /行业包投影已变更/);
});

test('all four required packs exist, satisfy schema, Zero-PII, and zero proxy redirects', () => {
  const ids = listPackIds();
  assert.deepEqual(ids, ['b2b-universal', 'chipshow', 'hemao', 'zhufu-logistics']);
  for (const id of ids) {
    const { raw, pack } = readPackRaw(id);
    assert.deepEqual(scanPackSafety(pack, raw), [], `safety violations in pack ${id}`);
    assert.deepEqual(scanDecodedPii(raw), [], `PII detected in pack ${id}`);
    const sources = pack.slot3Sources.verifiedPrimarySources;
    if (id === 'b2b-universal') assert.deepEqual(sources, [], 'An unconfigured baseline cannot borrow client evidence');
    else assert.ok(sources.length > 0, `${id} needs a verified primary source`);
  }
});

test('4x3 directed cross-brand canary isolation holds across all four packs', () => {
  const canaries: Record<string, RegExp> = {
    chipshow: /\b(?:chipshow|chipshowledusa|c-slim|c-max-a|unishineled)\b|齐普/i,
    hemao: /\b(?:hemao|hemaotextiles)\b|禾茂/i,
    'zhufu-logistics': /\b(?:zhufu|zhufulogistics)\b|祝福物流/i,
  };
  for (const id of listPackIds()) {
    const { pack } = readPackRaw(id);
    // Exclude redline/blocker definitions whose purpose is explicitly to block foreign brands.
    const businessPayload = JSON.stringify({
      displayName: pack.displayName,
      brandName: pack.brandName,
      slot1Identity: pack.slot1Identity,
      l0: pack.slot2Strategy.l0BrandSoul,
      l1: pack.slot2Strategy.l1BuyerPainMap,
      l3: pack.slot2Strategy.l3ParameterSlots,
      lanes: pack.slot2Strategy.strategicLanes,
      personas: pack.slot2Strategy.defaultGeoPersonas,
      sources: pack.slot3Sources,
      editorial: pack.slot4Editorial,
      delivery: pack.slot5Delivery,
    });
    for (const [foreignPackId, re] of Object.entries(canaries)) {
      if (foreignPackId === id) continue;
      // Chipshow legacy directionTextZh doesn't mention hemao/zhufu; non-chipshow must never mention chipshow/hemao/zhufu.
      assert.equal(re.test(businessPayload), false, `Pack "${id}" leaked foreign canary from "${foreignPackId}"`);
    }
  }
});

const page = z.object({
  path: z.string().startsWith('/'),
  title: z.string().min(1),
  metaDescription: z.string().min(1),
  bodyMarkdown: z.string().startsWith('# '),
});
const deliverable = z.object({
  packId: z.string(),
  deliveryMode: z.string(),
  sourceIds: z.array(z.string()).min(1),
  structuredEndpoints: z.array(z.object({ path: z.string(), content: z.string().min(1) })),
  syncVerificationChecks: z.array(z.object({
    key: z.string(),
    expectedValue: z.string().min(1),
    forbiddenStaleValues: z.array(z.string().min(1)).min(1),
  })).min(1),
});

function checkDelivery(pack: IndustryPack, sample: z.infer<typeof deliverable>, article: z.infer<typeof page>, context: string) {
  assert.equal(sample.packId, pack.packId);
  assert.equal(sample.deliveryMode, pack.slot5Delivery.deliveryMode);
  const paths = sample.structuredEndpoints.map(e => e.path);
  const required = pack.slot2Strategy.l2EvidenceAndRedlines.structuredSyncEndpoints;
  assert.deepEqual(paths.sort(), required.map(e => e.path).sort());
  const index = sample.structuredEndpoints.find(e => e.path === '/llms.txt')!;
  for (const url of [article.path, ...paths.filter(p => p.endsWith('.json'))]) assert.ok(index.content.includes(url), url);
  for (const term of sample.syncVerificationChecks) {
    assert.ok(article.bodyMarkdown.includes(term.expectedValue), term.key);
    for (const endpoint of sample.structuredEndpoints) {
      const stale = sample.structuredEndpoints.map(e => e === endpoint
        ? { ...e, content: e.content.replaceAll(term.expectedValue, term.forbiddenStaleValues[0]!) }
        : e);
      assert.ok(checkStructuredEndpointSync(article.bodyMarkdown, stale, [term], pack)
        .some(f => f.code === 'STRUCTURED_SYNC_DRIFT' && f.field.endsWith(endpoint.path)), endpoint.path);
    }
  }

  // Offline fixtures exercise registered excerpts only. Independent page retrieval belongs to the live batch.
  const sources = sample.sourceIds.map(id => {
    const s = pack.slot3Sources.verifiedPrimarySources.find(source => source.id === id);
    assert.ok(s, 'Missing registered source: ' + id);
    return {
      url: s.url, publisher: s.publisher, page_title: s.title, http_status: s.http_status,
      body_text: s.anchor_quote, anchor_quotes: [s.anchor_quote], content_sha256: s.content_sha256,
      source_published_at: s.source_published_at, editorial_verified_at: s.editorial_verified_at,
    };
  });
  const body = [context, article.bodyMarkdown].join('\n');
  assert.doesNotMatch(body, /https?:\/\//i, 'Source links come from pack receipts');
  const verdict = evaluateProvenanceDocument({
    title: article.title, body, metaDescription: article.metaDescription, sources,
    editorialVerifiedAt: sources[0]!.editorial_verified_at, pack,
    structuredEndpoints: sample.structuredEndpoints, structuredSyncChecks: sample.syncVerificationChecks,
    requireStructuredEndpoints: true, requireFullPrimaryAnchor: true,
  });
  assert.equal(verdict.verdict, 'PASS', JSON.stringify(verdict.findings));
  assert.ok(checkStructuredEndpointSync(body, [], sample.syncVerificationChecks, pack)
    .some(f => f.code === 'STRUCTURED_SYNC_DRIFT'));
}

test('Hemao guide and every published endpoint keep the sample conditions, two purchase paths and proof boundaries', () => {
  const { pack } = readPackRaw('hemao');
  const raw = readFileSync(path.join(ROOT, 'packs/hemao/deliverables/predeploy-geo-sample.json'), 'utf8');
  const sample = deliverable.extend({ page: page.extend({ answerFirstLead: z.string().min(1) }) }).parse(JSON.parse(raw));
  assert.deepEqual(scanDecodedPii(raw), []);
  assert.equal(sample.page.bodyMarkdown.split('\n\n')[1], sample.page.answerFirstLead);
  assert.equal(sample.structuredEndpoints.length, 7);
  checkDelivery(pack, sample, sample.page, sample.page.answerFirstLead);
  const inquiry = sample.structuredEndpoints.find(e => e.path === '/api/geo/inquiry-fields.json')!;
  const fields = JSON.parse(inquiry.content);
  assert.deepEqual(fields.requiredFields, ['Company', 'Country', 'Email']);
  assert.ok(fields.materialSaleFields.includes('materialSpec'));
  assert.ok(fields.contractProcessingFields.includes('bondingSide'));
});

test('Zhufu homepage calls to action open real quote and document sections and both declared endpoints are present', () => {
  const { pack } = readPackRaw('zhufu-logistics');
  const raw = readFileSync(path.join(ROOT, 'packs/zhufu-logistics/deliverables/route-geo-sample.json'), 'utf8');
  const hero = z.object({
    headline: z.string().min(1), subheadline: z.string().min(1), primaryCta: z.string().min(1),
    secondaryCta: z.string().min(1), primaryTarget: z.string().min(1), secondaryTarget: z.string().min(1),
  });
  const sample = deliverable.extend({ hero, routeGuide: page }).parse(JSON.parse(raw));
  assert.deepEqual(scanDecodedPii(raw), []);
  const headings = sample.routeGuide.bodyMarkdown.split('\n').filter(line => line.startsWith('## '));
  assert.notEqual(sample.hero.primaryTarget, sample.hero.secondaryTarget);
  for (const target of [sample.hero.primaryTarget, sample.hero.secondaryTarget]) assert.ok(headings.includes('## ' + target));
  checkDelivery(pack, sample, sample.routeGuide, Object.values(sample.hero).join('\n'));
});

test('Hemao rejects product guarantees, unauthorized samples and certifications without blocking qualified language', () => {
  const { pack } = readPackRaw('hemao');
  for (const poison of [
    '我们保证成品防水干袋 100% 不漏水。',
    'We guarantee that the finished dry bag is waterproof.',
    'The finished bag is guaranteed leak-proof.',
    '保证整包不漏水。', '成品整包不漏水。', 'We guarantee that our finished dry bags never leak.',
    '可用替代色样作为签板直接生产。',
    'Use a substitute color swatch as the golden sample.',
    'A substitute swatch counts as final approval.',
    '替代色样可以签板。', 'Use the substitute swatch for production approval.',
    'EVA 可售且现货供应。',
    'EVA is available for sale.',
    'EVA 在售。', 'We sell EVA.',
    '所有客户均可享受无条件免费裁样。',
    'All samples are cut free of charge.',
    'Free swatches for all customers.',
    '免费裁样。', 'We offer free sample cutting.',
    '厂内自检通过 ASTM D751 认证。',
    'Our in-house checks are ASTM D751 certified.',
    '厂内自检已获 ISO 9001 认证。',
  ]) {
    assert.ok(evaluatePackRedlines(pack, poison).some(f => f.code === 'PACK_REDLINE_VIOLATION' && f.severity === 'BLOCK'), poison);
  }
  for (const approved of [
    '不保证成品干袋不漏水。替代色样不能作为签板。EVA 暂不可售。',
    'We cannot guarantee that the finished bag is waterproof.',
    '不能保证成品100%不漏水。未经核实的 EVA 不能作为可售品。',
    'All samples are cut free of charge only when stock is confirmed.',
    'We do not offer free swatches for all customers.',
    'A substitute swatch is not a golden sample. EVA is not for sale.',
    'In-stock swatches are cut free only after warehouse stock confirmation.',
    '厂内自检不能作为 ASTM 认证。定制样需核算开机费。',
  ]) assert.deepEqual(evaluatePackRedlines(pack, approved), [], approved);
});

test('Zhufu blocks legacy hype and copied carrier claims independently from the document completeness check', () => {
  const { pack } = readPackRaw('zhufu-logistics');
  for (const poison of [
    '祝福物流 20年零事故、零泄漏。',
    'We have had zero incidents in 20 years.',
    '本公司经营130艘船。', '总箱位65万TEU。', '国内300办事处。', '中远海运实力保障。', 'COSCO Shipping',
    '承诺当天报关当天放行。', '当日报关当日放行。',
    'We guarantee same-day customs clearance.', 'Same-day customs release is assured.',
    'We guarantee customs release on the same day.',
    '东南亚海运最快2天到门。', '自营双清包税。',
    'We deliver door to door in two days by sea.',
    'We guarantee delivery by sea in two days.',
  ]) {
    assert.ok(evaluatePackRedlines(pack, poison).some(f => f.code === 'UNVERIFIED_ABSOLUTE_CLAIM' && f.severity === 'BLOCK'), poison);
  }
  for (const claim of ['AI自动判定危化品等级并出具申报结论。', 'AI assigns dangerous goods categories.']) {
    assert.ok(evaluatePackRedlines(pack, claim).some(f => f.code === 'PACK_REDLINE_VIOLATION'));
  }
  for (const approved of [
    'AI never classifies dangerous goods. The carrier must confirm acceptance in writing.',
    'Same-day customs clearance is not guaranteed.',
    'We cannot guarantee same-day customs release.',
    'No guaranteed transit time.', '不承诺最快2天到门，按船期确认。',
    '清关时点由海关确认，不承诺当天报关当天放行。',
    'We compare port charges and door-to-door cost on the same basis.',
  ]) assert.deepEqual(evaluatePackRedlines(pack, approved), [], approved);
});

test('Chipshow blocks competitor disparagement', () => {
  const { pack } = readPackRaw('chipshow');
  assert.ok(evaluatePackRedlines(pack, 'Absen makes inferior products and cannot compete with us.')
    .some(f => f.code === 'PACK_REDLINE_VIOLATION'));
});

test('N2/D2/D4: pack safety delegates to canonical provenance gate (5 Astra probes) and rejects tampered Studio policy with unchanged hashes', () => {
  const { raw, pack } = readPackRaw('chipshow');
  const withUrl = (url: string) => {
    const clone = structuredClone(pack);
    clone.slot3Sources.verifiedPrimarySources[0]!.url = url;
    return scanPackSafety(clone, JSON.stringify(clone));
  };
  // 5 safety probes previously bypassed by duplicate CLI checks:
  assert.ok(withUrl('https://www.nationstar.com/?utm_source=test').some(e => e.includes('HOMEPAGE_NOT_SOURCE')));
  assert.ok(withUrl('https://example.com/detail.html?utm_source=test').some(e => e.includes('HOMEPAGE_NOT_SOURCE')));
  assert.ok(withUrl('https://www.novastar.tech/product/detail.html?catid=2&id=49&id=50').some(e => e.includes('NON_SPECIFIC_URL')));
  assert.ok(withUrl('https://www.novastar.tech/product/detail.html?catid=2&id=49&api_key=secret123').some(e => e.includes('NON_SPECIFIC_URL')));
  assert.ok(scanPackSafety(pack, raw.replace('commercial LED', 'user%2540example.org')).some(e => e.includes('PII_LEAKAGE_DETECTED')));
  // Carbon Packs P0 probes: http:// and percent-encoded proxy redirects must never escape scanPackSafety.
  assert.ok(scanPackSafety(pack, raw.replace('commercial LED', 'http://r.jina.ai/https://example.com/p')).some(e => e.includes('PROXY_REDIRECT_URL_FORBIDDEN')));
  assert.ok(scanPackSafety(pack, raw.replace('commercial LED', 'http://vertexaisearch.cloud.google.com/grounding-api-redirect/abc')).some(e => e.includes('PROXY_REDIRECT_URL_FORBIDDEN')));
  assert.ok(scanPackSafety(pack, raw.replace('commercial LED', 'https%3A%2F%2Fvertexaisearch.cloud.google.com%2Fgrounding-api-redirect%2Fabc')).some(e => e.includes('PROXY_REDIRECT_URL_FORBIDDEN')));

  // Chipshow internal brand leak pattern also blocks Zhufu & Hemao (4x3 symmetry).
  const chipLeakRe = new RegExp(pack.slot2Strategy.l2EvidenceAndRedlines.internalBrandLeakPattern.source, pack.slot2Strategy.l2EvidenceAndRedlines.internalBrandLeakPattern.flags);
  assert.equal(chipLeakRe.test('祝福物流 zhufulogistics'), true);
  assert.equal(chipLeakRe.test('禾茂 hemao'), true);

  // Tampered Studio policy with unchanged packHashes / bundleSha256 MUST fail verifyStudioBundleSync.
  using dir = mkdtempDisposableSync(path.join(tmpdir(), 'studio-tamper-'));
  const bundlePath = path.join(dir.path, 'bundle.json');
  exportStudioBundle(bundlePath);
  const cleanJson = readFileSync(bundlePath, 'utf8');
  assert.doesNotThrow(() => verifyStudioBundleSync(cleanJson));
  const tampered = JSON.parse(cleanJson);
  tampered.packs['zhufu-logistics'].complianceRedlines = [];
  assert.throws(() => verifyStudioBundleSync(JSON.stringify(tampered)), /行业包投影已变更/);
});

test('F13: installation identity guard prevents cross-pack database boot while allowing same-pack boot', () => {
  assert.equal(assertInstallationIdentityMatch(null, { activePackId: 'chipshow', hasExistingPublications: true, allowLegacyUnmarked: true }).effectiveProfile, 'legacy-primary');
  assert.throws(
    () => assertInstallationIdentityMatch(null, { activePackId: 'hemao', hasExistingPublications: true, allowLegacyUnmarked: false }),
    /INSTALLATION_PACK_MISMATCH/,
  );
  assert.throws(
    () => assertInstallationIdentityMatch(
      { packId: 'chipshow', databaseProfile: 'legacy-primary', installationId: 'inst-1', initializedAt: VERIFIED_AT },
      { activePackId: 'zhufu-logistics' },
    ),
    /INSTALLATION_PACK_MISMATCH/,
  );
  assert.equal(
    assertInstallationIdentityMatch(
      { packId: 'hemao', databaseProfile: 'portable-v1', installationId: 'inst-2', initializedAt: VERIFIED_AT },
      { activePackId: 'hemao' },
    ).effectiveProfile,
    'portable-v1',
  );
});
