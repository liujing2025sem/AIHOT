import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parseEnv } from 'node:util';
import { unzipSync, strFromU8 } from 'fflate';
import { evaluateGscRichResultPreflight as check } from '@aihot/backend/studio/geo-audit-remediator';
import { schemaFailures } from '@aihot/backend/geo-gate/schema';
import { buildStudioDocx } from '@aihot/backend/studio/studio-docx';
import { gscPreflightResponse } from '@aihot/contracts/geo-v5';
import { CHIPSHOW_SITES } from '@aihot/contracts/chipshow-sites';

const license = 'https://creativecommons.org/licenses/by/4.0/';
const dataset = { '@type': ['Thing', 'https://schema.org/Dataset'], license };
const video = { '@type': 'VideoObject', uploadDate: '2026-12-12T00:00:00+08:00', duration: 'PT13S' };
const image = { '@type': 'ImageObject', license, acquireLicensePage: license, copyrightNotice: 'Chipshow' };
const script = (data: unknown) => '<script type="application/ld+json">' + JSON.stringify(data) + '</script>';
const player = '<video src="/clip.mp4"></video>';
for (const { geoKey: site, canonicalHost } of Object.values(CHIPSHOW_SITES)) {
  const targetUrl = 'https://' + canonicalHost + '/guide/';
  const page = (html: string) => gscPreflightResponse.parse(check({ site, targetUrl, html }));
  const fail = (html: string, code: string) => {
    const result = page(html);
    assert.equal(result.status, 'FAIL', html);
    assert.ok(result.blockers.some(b => b.code === code && b.priority === 'P0'), JSON.stringify(result));
    assert.equal(result.packets.length, result.blockers.length);
  };
  test(site + ' · nested JSON-LD, syntax, absolute HTTPS licenses and rights', () => {
    for (const bad of [undefined, 'CC-BY-4.0', '/license', 'http://cc.test/', 'https://a:b@host.test', 'https:///bad'])
      fail(script([{ '@graph': [{ data: { ...dataset, license: bad } }] }]), 'DATASET_LICENSE_INVALID');
    for (const change of [{ license: undefined }, { acquireLicensePage: undefined }, { copyrightNotice: '  ' }])
      fail(script({ '@graph': [{ thumbnail: { ...image, ...change } }] }), 'IMAGE_OBJECT_LICENSE_MISSING');
    fail(script(dataset) + '<script TYPE="Application/LD+JSON">{</script>', 'JSON_LD_SYNTAX_INVALID');
    assert.equal(page(script([image, dataset])).status, 'PASS');
  });
  test(site + ' · real video, integer duration and local time with offset', () => {
    for (const uploadDate of [undefined, '2026-12-12', '2026-12-12T00:00:00', '2026-13-01T00:00:00Z'])
      fail(script({ ...video, uploadDate }) + player, 'VIDEO_UPLOAD_DATE_TIMEZONE');
    for (const duration of [undefined, 'PT13.4167S', 'PT0S', 'P0DT0H0M0S', 'P', 'PT', 'P1DT', '13S'])
      fail(script({ ...video, duration }) + player, 'VIDEO_DURATION_FRACTIONAL_OR_INVALID');
    for (const body of ['', '<div hidden>' + player + '</div>', '<iframe src="/map"></iframe>'])
      fail(script(video) + body, 'VIDEO_BODY_ORPHAN');
    fail(script({ ...video, '@id': '#clip' }) + '<source type="video/mp4">', 'VIDEO_BODY_ORPHAN');
    assert.equal(page(script(video) + player).status, 'PASS');
    assert.equal(page(script({ ...video, duration: 'PT1M30S', uploadDate: '2026-12-12T00:00Z' }) +
      '<iframe src="https://vimeo.com/clip"></iframe>').status, 'PASS');
  });
  test(site + ' · crawl traps, external links, numeric pagination and immutable product DOM', () => {
    for (const link of ['type="TEXT/MARKDOWN"', 'rel="alternate" href="/guide.md?x=1"'])
      fail('<head><link ' + link + '></head>', 'HEAD_MARKDOWN_ALTERNATE_TRAP');
    for (const link of ['<form action="/contact/?page=foo"></form>', '<a href="/?page=1&page=novastar-guide">X</a>'])
      fail(link, 'RESERVED_WP_PAGE_QUERY_TRAP');
    assert.equal(page('<a href="/contact/?studio_cfg=1">X</a>').status, site === 'global' ? 'PASS' : 'FAIL');
    const baselineBodyHtml = '<a href="/contact-us/?from_page=novastar-guide">X</a>';
    const product = { site, targetUrl: 'https://' + canonicalHost + '/en-us/product/c-slim/', baselineBodyHtml };
    assert.equal(check({ ...product, html: baselineBodyHtml }).status, 'PASS');
    assert.equal(check({ ...product, html: '<p>Edited</p>' }).blockers[0].code, 'CORE_PRODUCT_DOM_MUTATION');
    assert.equal(check({ ...product, baselineBodyHtml: undefined, html: '<div data-geo-inject></div>' }).status, 'FAIL');
    assert.equal(page('<a href="/?page=11">Next</a><a href="https://outside.test/?page=x">Ref</a>').status, 'PASS');
  });
  test(site + ' · retirement, language and market separation', () => {
    for (const text of ['<title>C-Beetle</title>', '<meta content="C-Lite-Plus">', script({ name: 'Buy C Lite' }),
      'Legacy C-Lite. Buy C-Lite today.']) fail(text, 'DISCONTINUED_OR_RETIRED_SKU');
    for (const text of ['110-VAC', 'AIHOT', '日本', 'テスト', '한국', '&#x4e00;', 'Commercial EN 12966',
      ...(site === 'eu' ? ['nits', '120V', '208 V', '240V', '277V', '60 Hz', 'UL 48', 'UL 1433', 'NFPA 70', 'NEC', 'FCC Part 15'] : []),
      ...(site === 'us' ? ['230V', '400V', '230/400V', '50Hz', 'CE', 'EN 55032', 'UKCA', 'EN 12966'] : [])])
      fail(text, 'CROSS_MARKET_OR_STANDARD_LEAK');
    const image = '<img src="https://www.chipshow.com/uploads/aihot-studio-1234567890abcdef12345678-figure-1-aa.png" alt="Display">';
    assert.equal(page(image).status, 'PASS');
    for (const unsafe of [image.replace('Display','AIHOT'), '<a href="https://unishineled.com/">Source</a>'])
      fail(unsafe, 'CROSS_MARKET_OR_STANDARD_LEAK');
    assert.equal(page('C-Lite was replaced by C-Carbon. Choose C-Slim.').status, 'PASS');
    assert.equal(check({ site, targetUrl, locale: 'ja', html: '日本' }).status, 'PASS');
    if (site === 'us') return;
    for (const claim of ['C-TRA-VMS meets EN 12966', 'non-EN 12966', 'not covered by EN 12966',
      'EN 12966 does not apply', 'EN 12966 is excluded', 'EN 12966 is not applicable',
      'does not require EN 12966', 'EN 12966 applies to road VMS only']) assert.equal(page(claim).status, 'PASS', claim);
    fail('C-TRA-VMS. Retail meets EN 12966.', 'CROSS_MARKET_OR_STANDARD_LEAK');
    assert.equal(check({ site, targetUrl, isVmsTopic: true, html: 'EN 12966' }).status, 'PASS');
  });
}

test('release graph checks nested rights and video metadata without requiring an HTML player in Markdown', () => {
  const graph = (data: unknown[]) => ({ '@context': 'https://schema.org', '@graph': [
    { '@type': 'TechArticle', data }, { '@type': 'FAQPage', mainEntity: [{ name: 'Size?', acceptedAnswer: { text: 'Small.' } }] },
  ] });
  const body = '## Frequently Asked Questions\n**1. Size?**\nSmall.';
  assert.deepEqual(schemaFailures(graph([dataset, image, video]), body, 1), []);
  const invalid = [dataset, image, video].map(item => ({ '@type': item['@type'] }));
  assert.deepEqual(schemaFailures(graph(invalid), body, 1).sort(), ['DATASET_LICENSE', 'IMAGE_LICENSE', 'VIDEO_SCHEMA']);
  assert.deepEqual(schemaFailures(graph([{ ...video, duration: 'PT13.4167S' }]), body, 1), ['VIDEO_SCHEMA']);
});

test('DOCX contains styled headings, text, table, sources and metadata in OOXML parts', () => {
  const zip = buildStudioDocx('# Display guide\n\n## Fit\n\nMeasure width & depth.\n\n| Model | Size |\n|---|---|\n| C-Slim | 480 mm |\n\n[Source](https://chipshow.eu/guides/cabinet-size)\n\nMeta description: Dimensions');
  const files = unzipSync(zip);
  for (const key of ['[Content_Types].xml', '_rels/.rels', 'word/_rels/document.xml.rels', 'word/styles.xml', 'word/document.xml'])
    assert.ok(files[key]);
  assert.match(strFromU8(files['[Content_Types].xml']), /wordprocessingml.document.main\+xml/);
  const doc = strFromU8(files['word/document.xml']);
  for (const text of ['w:val="Heading1"', 'w:val="Heading2"', '>Display guide<', '>Fit<', 'Measure width &amp; depth.',
    '<w:tbl>', '<w:tr>', '<w:tc>', '>C-Slim<', '>480 mm<', 'https://chipshow.eu/', 'Meta description: Dimensions'])
    assert.ok(doc.includes(text), text);
  assert.doesNotMatch(zip.toString(), /aihot/i);
  assert.throws(() => buildStudioDocx('AIHOT'), /PUBLIC_BRAND_LEAK/);
  assert.throws(() => buildStudioDocx('Unishine LED cabinet'), /PUBLIC_BRAND_LEAK/);
  assert.throws(() => buildStudioDocx('Display from Hemao'), /PUBLIC_BRAND_LEAK/);
  assert.doesNotThrow(() => buildStudioDocx('Unishine guide', 'en', undefined, 'unishineled.com'));
  assert.throws(() => buildStudioDocx('Hemao guide', 'en', undefined, 'unishineled.com'), /PUBLIC_BRAND_LEAK/);
  assert.doesNotThrow(() => buildStudioDocx('[Source](https://example.org/原厂说明)'));
  assert.doesNotThrow(() => buildStudioDocx('[Source](https://example.org/notes(2026)/原厂说明)'));
  assert.throws(() => buildStudioDocx('**He**mao guide'), /PUBLIC_BRAND_LEAK/);
  assert.throws(() => buildStudioDocx('[原厂说明](https://example.org/source)'), /CJK/);
  assert.doesNotThrow(() => buildStudioDocx('日本語の仕様', 'ja'));
});

test('DOCX preserves direct links outside paragraphs and refuses to reduce a source to a domain or dead label',()=>{
  for (const text of ['Source: Maker · maker.example', '[Original source](https://maker.example/)', '[Source](http://maker.example/guide)', '<p><a href="https://maker.example/news">Source</a></p>']) {
    assert.throws(()=>buildStudioDocx(text),/HOMEPAGE_NOT_SOURCE|NON_SPECIFIC_URL/);
  }
  const html='<h1>Guide</h1><div>See <a href="https://maker.example/guides/fit#size">Original source</a> for dimensions.</div>';
  const files=unzipSync(buildStudioDocx(html));
  const doc=strFromU8(files['word/document.xml']);
  assert.match(doc,/See /);
  assert.match(doc,/<w:hyperlink r:id="rId2"/);
  assert.match(doc,/for dimensions\./);
  assert.match(strFromU8(files['word/_rels/document.xml.rels']),/Target="https:\/\/maker.example\/guides\/fit#size"/);
});

test('unset runtime valves and the deployment example default to offline manual delivery', async () => {
  const defaults = {
    COLLECT_ENABLED: 'collectEnabled', MODEL_CALLS_ENABLED: 'modelCallsEnabled',
    FEISHU_CONTENT_PUSH_ENABLED: 'feishuContentPushEnabled', FEISHU_INTERNAL_ENABLED: 'feishuInternalEnabled',
    INDEXNOW_SUBMIT_ENABLED: 'indexNowSubmitEnabled', WP_DRAFT_PUSH_ENABLED: 'wpDraftPushEnabled',
    STUDIO_DELIVERY_MODE: 'studioDeliveryMode',
  } as const;
  const example = parseEnv(readFileSync(new URL('../.env.example', import.meta.url), 'utf8'));
  const saved = { ...process.env };
  try {
    for (const key of Object.keys(defaults)) delete process.env[key];
    const { config } = await import(new URL('../packages/backend/src/config.ts?offline-defaults', import.meta.url).href) as typeof import('@aihot/backend/config');
    for (const [key, name] of Object.entries(defaults)) {
      const value = name === 'studioDeliveryMode' ? 'manual' : false;
      assert.equal(example[key], String(value), key);
      assert.equal(config[name], value, key);
    }
  } finally {
    for (const key of Object.keys(defaults)) if (saved[key] !== undefined) process.env[key] = saved[key];
  }
});
