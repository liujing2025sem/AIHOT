import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempDisposableSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { load } from 'cheerio';
import { unzipSync } from 'fflate';
import { readPackRaw } from '../scripts/aihot-pack.ts';

const { assembleReleaseArchive, checkDestination, createArchive, platformPaths, staticSite } = await import(
  new URL('../scripts/package-aihot-platform.mjs', import.meta.url).href
);
const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const read = (bytes: Uint8Array) => Buffer.from(bytes).toString('utf8');
const root = path.resolve(import.meta.dirname, '..');

function example(id: string) {
  const { pack } = readPackRaw(id);
  const dir = path.join(root, 'packs', id, 'deliverables');
  const sample = JSON.parse(readFileSync(path.join(dir, readdirSync(dir).find(n => n.endsWith('-sample.json'))!), 'utf8'));
  // Deliberately offline fixtures to exercise binding, not a substitute for the live receipt required by the CLI.
  const fixtures = pack.slot3Sources.verifiedPrimarySources.map(s => ({
    ...s, packId: id, canonical_url: s.url, page_title: s.title, anchor_quotes: [s.anchor_quote],
    body_excerpt: 'Fixture context: ' + s.anchor_quote, body_sha256: sha(Buffer.from('Fixture context: ' + s.anchor_quote)),
  }));
  return { pack, sample, fixtures };
}

test('a release never wipes an old output, a project subfolder or its junction alias', () => {
  using tmp = mkdtempDisposableSync(path.join(tmpdir(), 'aihot-release-'));
  const keep = path.join(tmp.path, 'RELEASE.json');
  writeFileSync(keep, 'old output');
  assert.throws(() => checkDestination(tmp.path, [root]), /UNSAFE_RELEASE_DIR/);
  assert.equal(readFileSync(keep, 'utf8'), 'old output');
  assert.throws(() => checkDestination(path.join(root, 'site', 'other'), [root]), /UNSAFE_RELEASE_DIR/);
  const alias = path.join(tmp.path, 'alias');
  const target = path.join(tmp.path, 'target');
  mkdirSync(target);
  symlinkSync(target, alias, 'junction');
  assert.throws(() => checkDestination(path.join(alias, 'new'), [root]), /UNSAFE_RELEASE_DIR/);
  assert.equal(checkDestination(path.join(tmp.path, 'new'), [root]), path.join(tmp.path, 'new'));
});

test('platform sources keep runtime dependencies but exclude private history, test data and unknown attachments', () => {
  for (const f of ['scripts/build-studio-demo.mjs', 'scripts/verify-live-editorial-batch.ts', 'docs/operations-v6.md', 'industry/taxonomy.ts', 'industry/profile.ts', 'packs/chipshow/industry/profile.ts', 'packs/chipshow/industry/topics.json', 'site/brand/Logo.tsx', 'site/pages/terms.md', 'scripts/migrate.ts', 'database/profiles/portable-v1.json']) {
    assert.equal(platformPaths(f), true, f);
  }
  for (const f of ['.env.local', 'docs/editorial/snapshots/body.txt', 'apps/web/tests/user.ts', 'apps/web/private/customer.json', 'crm/notes.csv', 'packs/hemao/facts.docx', 'packs/hemao/notes.json', 'site/private/source.txt']) {
    assert.equal(platformPaths(f), false, f);
  }
});

test('archive validates every path, payload, and deterministic checksum, including nested sources', () => {
  const bytes = Buffer.from('safe');
  for (const f of ['../item.txt', '/abs', 'site/../raw', 'C:/bad', 'site/AUX.txt', 'site/..\\bad', 'site/file%2Ftrick', 'site/.env.preview']) {
    assert.throws(() => createArchive({ [f]: bytes }), /Unsafe/, f);
  }
  assert.throws(() => createArchive({ 'site/a': bytes, 'site/A': bytes }), /duplicate/);
  assert.throws(() => createArchive({ 'packages/source.ts': Buffer.from('user%2540example.org') }), /PII_LEAKAGE/);
  assert.throws(() => createArchive({ 'database/migrations/x.sql': Buffer.from('user@example.org') }), /PII_LEAKAGE/);
  assert.throws(() => createArchive({ 'site/data.txt': Buffer.from('-----BEGIN PRIVATE KEY-----') }), /secret/);
  const names = ['site/intro.html', 'site/api/scope.json'];
  const one = createArchive({ [names[0]]: bytes, [names[1]]: bytes });
  const two = createArchive({ [names[1]]: bytes, [names[0]]: bytes });
  assert.equal(sha(one.zip), sha(two.zip));
  const files = unzipSync(one.zip);
  const manifest = JSON.parse(read(files['MANIFEST.json']));
  assert.deepEqual(manifest.files, names.toSorted().map(file => ({ file, bytes: bytes.length, sha256: sha(bytes) })));
  const sums = read(files['SHA256SUMS.txt']);
  for (const key of [...names, 'MANIFEST.json']) assert.ok(sums.includes(sha(files[key]) + '  ' + key + '\n'));
});

for (const id of ['hemao', 'zhufu-logistics']) {
  test(id + ' preview has actionable links, source records, independent dates and exact public endpoints', () => {
    const { pack, sample } = example(id);
    const { sources: receipts } = JSON.parse(readFileSync(path.join(root, 'docs/editorial/verified-sources.json'), 'utf8'));
    const profile = { packId:id, displayName:pack.displayName, packSha256:readPackRaw(id).sha256,
      deliveryMode:pack.slot5Delivery.deliveryMode, verifiedPrimarySourceCount:sample.sourceIds.length };
    const rev = { commit:'a'.repeat(40), epoch:1, kernel:{sha256:'b'.repeat(64)} };
    const files = unzipSync(assembleReleaseArchive(staticSite(pack, sample, receipts), rev, [profile], pack).zip);
    assert.deepEqual(JSON.parse(read(files['PACK_CATALOG.json'])).packs,[profile]);
    assert.equal(JSON.parse(read(files['RELEASE.json'])).activePack.packId,id);
    assert.throws(() => assembleReleaseArchive({},rev,[{...profile,displayName:'Chipshow'}],pack),/CROSS_BRAND/);
    const guide = (sample.page ?? sample.routeGuide).path.slice(1) + 'index.html';
    const rootPage = load(read(files['site/index.html']));
    const $ = load(read(files['site/' + guide]));
    assert.equal($('article h1').length, 1);
    assert.equal($('meta[name=robots]').attr('content'), 'noindex,nofollow');
    assert.equal($('meta[property="og:site_name"]').attr('content'), pack.brandName);
    const links = rootPage('a').map((_, link) => rootPage(link).attr('href')).get();
    assert.ok(links.includes(guide + '#inquiry'));
    assert.ok(links.includes(guide));
    for (const href of links) {
      const [name, anchor] = href.split('#');
      assert.equal(name, guide);
      if (anchor) assert.equal($('h2#' + anchor).length, 1);
    }
    assert.equal($('form,input,script:not([type="application/ld+json"])').length, 0);
    const back = $('a[href]').toArray().find(a => path.posix.join(path.posix.dirname(guide), $(a).attr('href')!) === 'index.html');
    assert.ok(back && $(back).text().includes('Back'));
    const download = $('a[download]').attr('href');
    assert.ok(download);
    const copy = read(files[path.posix.join('site', path.posix.dirname(guide), download)]);
    assert.equal(copy, $('pre').text());
    assert.ok(copy.includes(pack.slot5Delivery.aiStudioDemo.geoBeforeAfter.inquiryPrompt));
    assert.match(copy, /Nothing has been sent/);
    assert.match(copy, /no submission form/);
    assert.doesNotMatch(copy, /https?:|mailto:/i);
    if (sample.hero) {
      for (const action of [sample.hero.primaryCta, sample.hero.secondaryCta]) {
        assert.equal(rootPage('a').filter((_, a) => rootPage(a).text() === action).length, 1);
      }
      const corridor = JSON.parse(read(files['site/api/geo/corridors.json']));
      for (const field of [corridor.p0Corridor, ...corridor.quoteBasis, ...corridor.reviewFields, ...corridor.requiredDocuments]) assert.ok(copy.includes(field), field);
      assert.match(copy, /Pickup city/);
      assert.match(copy, /Delivery point/);
    } else {
      const fields = JSON.parse(read(files['site/api/geo/inquiry-fields.json']));
      const tree = JSON.parse(read(files['site/api/geo/decision-tree.json']));
      for (const field of [...fields.requiredFields, ...fields.materialSaleFields, ...fields.contractProcessingFields]) {
        assert.ok(copy.toLowerCase().replace(/[^a-z]/g, '').includes(field.toLowerCase()), field);
      }
      for (const zone of tree.zones) assert.ok(copy.includes(zone));
      assert.match(copy, /Contact faces/);
      assert.match(copy, /Sample color/);
      assert.match(copy, /DWR or silicone disclosure/);
      assert.match(copy, /Heat limit \(°C\)/);
    }
    const sources = pack.slot3Sources.verifiedPrimarySources.filter(s => sample.sourceIds.includes(s.id));
    const article = JSON.parse($('script[type="application/ld+json"]').text());
    assert.ok(!Object.hasOwn(article, 'citation'));
    assert.equal(article.hasPart.length, sources.length);
    for (const s of sources) {
      const part = article.hasPart.find((p: { citation: { url: string } }) => p.citation.url === s.url);
      assert.equal(part['@type'], 'Quotation');
      assert.equal(part.text, s.anchor_quote);
      const card = $(part['@id']);
      assert.ok(card.text().includes(part.description));
      assert.equal(part.citation.publisher.name, s.publisher);
      assert.ok(card.text().includes(s.publisher));
      assert.match(part.description, /does not (?:establish|verify)/);
      assert.match(part.description, sample.hero ? /IMDG Code.*quote.*carrier acceptance/i : /TPU.*stock.*setup fee/i);
      assert.equal(card.find('blockquote').attr('cite'), s.url);
      assert.ok($('footer').text().includes(s.anchor_quote));
      assert.ok($('footer').text().includes(s.source_published_at));
      assert.ok($('footer').text().includes(s.editorial_verified_at));
      assert.ok($('footer').text().includes(s.content_sha256));
      assert.equal($('footer a').filter((_, a) => $(a).attr('href') === s.url).length, 1);
    }
    for (const ep of sample.structuredEndpoints) {
      const body = read(files['site' + ep.path]);
      if (ep.path.endsWith('.json')) assert.deepEqual(JSON.parse(body), JSON.parse(ep.content));
      else assert.equal(body.trim(), ep.content.trim());
    }
    assert.deepEqual(Object.keys(files).sort(), [
      '00_A2A_INDEX.md','RELEASE.json','PACK_CATALOG.json','MANIFEST.json','SHA256SUMS.txt',
      'site/index.html','site/' + guide,path.posix.join('site',path.posix.dirname(guide),download),
      ...sample.structuredEndpoints.map((endpoint:{path:string})=>'site' + endpoint.path),
    ].sort());
  });

  test(id + ' cannot ship stale evidence, stray HTML, personal or cross-brand data, or missing endpoints', () => {
    const { pack, sample, fixtures } = example(id);
    const build = () => createArchive(staticSite(pack, sample, fixtures), pack);
    assert.throws(() => staticSite(pack, sample, []), /Verified source mismatch/);
    assert.throws(() => staticSite(pack, sample, fixtures.map(s => ({ ...s, content_sha256: '0'.repeat(64) }))), /Verified source mismatch/);
    assert.throws(() => staticSite(pack, sample, fixtures.map(s => ({ ...s, canonical_url: 'https://example.org/unrelated' }))), /Verified source mismatch/);
    assert.throws(() => staticSite(pack, sample, fixtures.map(s => ({ ...s, body_excerpt: 'An unrelated document.' }))), /Verified source mismatch/);
    assert.throws(() => staticSite(pack, { ...sample, structuredEndpoints: [] }, fixtures));
    const inquiry = pack.slot5Delivery.aiStudioDemo.geoBeforeAfter;
    const unscoped = structuredClone(pack);
    for (const source of unscoped.slot3Sources.verifiedPrimarySources) delete source.evidence_scope;
    assert.throws(() => staticSite(unscoped, sample, fixtures), /Missing citation scope/);
    const other = structuredClone(pack);
    other.slot5Delivery.aiStudioDemo.geoBeforeAfter.targetUrl = '/another-guide/';
    assert.throws(() => staticSite(other, sample, fixtures), /belongs to another page/);
    other.slot5Delivery.aiStudioDemo.geoBeforeAfter.targetUrl = inquiry.targetUrl;
    other.slot5Delivery.aiStudioDemo.geoBeforeAfter.inquiryPrompt = 'Use the ordinary canal: buyer%40example.org';
    assert.throws(() => staticSite(other, sample, fixtures), /PII_LEAKAGE/);
    sample.structuredEndpoints.push(sample.structuredEndpoints[0]);
    assert.throws(build, /STRUCTURED_SYNC_DRIFT/);
    sample.structuredEndpoints.pop();
    const page = sample.page ?? sample.routeGuide;
    const original = page.bodyMarkdown;
    for (const bad of ['<script>alert(1)</script>', '[invented](https://example.org/x)', 'Chipshow', 'sales%40example.org']) {
      page.bodyMarkdown = original + '\n\n' + bad;
      assert.throws(build, /Blocked customer material|Unregistered HTML|PII_LEAKAGE|CROSS_BRAND/);
    }
    page.bodyMarkdown = original;
    sample.structuredEndpoints[0].content += '\nchipshow';
    assert.throws(build, /CROSS_BRAND|Blocked customer material/);
    sample.structuredEndpoints[0].content = sample.structuredEndpoints[0].content.replaceAll(page.path, '/missing-path/');
    assert.throws(build, /llms\.txt missing guide path/);
    sample.structuredEndpoints[0].path = '/../index.html';
    assert.throws(build);
  });
}
