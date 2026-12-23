import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sha256, type Packet, type Response } from '../scripts/editorial-pilot-lib.ts';
import type { GateReport } from '@aihot/contracts/studio-handoff';
import { editorialGate, evaluateDraft, type GateContext } from '../packages/backend/src/studio/editorial-gate.ts';
import { buildEditorialIssues } from '../packages/backend/src/studio/editorial-issues.ts';
import { IDENTITY_LEXICON } from '@aihot/industry/taxonomy';
import { publicDraft } from '../packages/backend/src/studio/studio-publication.ts';
import { preparePublicationCopy } from '../packages/backend/src/studio/studio-publishing-content.ts';

const title = 'Outdoor LED display component';
const body = 'Kinglight reports an outdoor display component.';
const binding = { article_id: 'source-1', revision: 1, content_sha256: sha256(JSON.stringify([title,'ok',body])), url: 'https://maker.example/news/outdoor-component', published_at: '2026-10-31T00:00:00Z' };
const packet: Packet = {
  schema: 'aihot-editorial-pilot/1', task_id: 'gate-task', created_at: '2026-11-01T00:00:00Z', scope: 'LOCAL_AGENT_HANDOFF_NOT_AUTOMATED_AIHOT_PIPELINE',
  articles: [{ binding, source_id: 'maker', source_name: 'Kinglight', title, body_status: 'ok', body_text: body }], draft_article_ids: ['source-1'],
};
const draft: Response['drafts'][number] = {
  source: binding, title_zh: '户外显示器件', review_zh: '厂商称该器件面向户外显示，应用效果仍需结合实际工作环境核实。', title_en: 'Outdoor display component',
  body_en: `According to Kinglight, this component targets outdoor displays. Its application requires a review of operating conditions. ${binding.url}`,
  evidence: [{ claim: 'Source statement', quote: body }], questions_zh: [], keyword_hypothesis: 'outdoor component', meta_description_en: 'Outdoor component reference.',
};
const response: Response = { task_id: 'gate-task', run_id: 'gate-run', producer: { agent_id: 'fixture', model: null, input_files: ['fixture'] }, decisions: [{ article_id: 'source-1', decision: 'KEEP', reason_zh: '户外显示' }], drafts: [draft] };
const withBody = (text: string) => ({ ...structuredClone(draft), body_en: text });
const has = (r: GateReport, ruleId: string, severity?: 'BLOCK' | 'WARN') => r.findings.some(f => f.ruleId === ruleId && (!severity || f.severity === severity));
const check = (d = draft, p = packet, c?: GateContext) => evaluateDraft(p, d, c);
const old = (days: number) => {
  const p = structuredClone(packet);
  p.articles[0].binding.published_at = new Date(Date.parse(p.created_at) - days * 86400000).toISOString();
  return p;
};
const trusted = (kind: 'customer' | 'image' | 'certification' | 'commercial', value: string, status: 'verified' | 'denied' = 'verified'): GateContext => ({
  verifiedEvidence: [{ articleId: 'source-1', kind, value, status, reference: 'operator-record:42' }],
});

test('public exports keep the source calendar day and date-only precision without mutating the binding', () => {
  const d = { ...structuredClone(draft), source: { ...binding, published_at: '2026-10-22T16:00:00.000Z' } };
  const published = publicDraft(d, undefined, { publicationTime: '2026-10-23', utcOffset: '+08:00' });
  assert.match(published.body, /October 23, 2026 \(date only; time not provided\)/);
  assert.equal(published.source.published_at, d.source.published_at);
  assert.equal(published.source.publication_date, '2026-10-23');
  assert.equal(published.source.source_published_at, '2026-10-23');
  assert.equal(published.source.publication_precision, 'day');
  assert.equal(published.source.publication_time, null);
  assert.doesNotMatch(published.body, /2026-10-22T16:00/);
  assert.equal(d.source.published_at, '2026-10-22T16:00:00.000Z');
});

test('exports and WordPress corrections retain one clickable source and independently bound verification time',()=>{
  const p=structuredClone(packet);
  const source=p.articles[0].binding;
  source.published_at=null;
  source.editorial_verified_at='2026-10-31T22:30:00Z';
  const d={...draft,source};
  const publication=publicDraft(d);
  assert.equal(publication.source.source_published_at,'UNKNOWN');
  assert.equal(publication.source.editorial_verified_at,source.editorial_verified_at);
  assert.match(publication.body,/Original source date: not provided\. Editorial verification: 2026-10-31T22:30:00Z/);
  const copy=preparePublicationCopy({draft:d,packet:p});
  const correction=preparePublicationCopy({draft:{...d,body_en:copy.html},packet:p,html:true,correction:true});
  for (const doc of [copy,correction]) {
    assert.equal((doc.html.match(/Editorial verification: 2026-10-31T22:30:00Z/g)??[]).length,1);
    assert.match(doc.html,/Original source date: not provided/);
    assert.ok(doc.html.includes(`href="${source.url}"`));
    assert.ok(!doc.html.includes(p.created_at));
  }
  const legacy=publicDraft(draft);
  assert.equal(legacy.source.editorial_verified_at,null);
  assert.match(legacy.body,/Editorial verification: pending/);
  assert.match(legacy.body,/2026-10-31T00:00:00Z \(stored timestamp, original precision/);
  assert.throws(()=>preparePublicationCopy({packet:p,draft:{...d,source:{...source,editorial_verified_at:p.created_at}}}),/核验时间/);
  const removed=preparePublicationCopy({draft:{...d,body_en:copy.html.replace(/^[\s\S]*?(?=<p class="cs-editorial-source")/,'<p>Kinglight is inferior.</p>')},packet:p,html:true,correction:true});
  assert.equal(removed.retained,0,'the system-generated source cannot count as retained copy');
  assert.equal(removed.html,'');
  assert.throws(()=>publicDraft({...d,source:{...source,url:'https://maker.example/'}}),/HOMEPAGE_NOT_SOURCE/);
});

test('ordinary and corrected copy cannot borrow a source revision, a different fingerprint or an unrelated site', () => {
  for (const changed of [{ revision: binding.revision + 1 }, { content_sha256: sha256('different snapshot') }, { article_id: 'other' }]) {
    const stale = { ...draft, source: { ...binding, ...changed } };
    assert.throws(() => preparePublicationCopy({ draft: stale, packet }), /来源版本/);
    assert.throws(() => preparePublicationCopy({ draft: stale, packet, correction: true, existingUrl: binding.url }), /来源版本/);
  }
  const legacy = { ...draft, source: { ...binding, editorial_verified_at: null } };
  assert.match(preparePublicationCopy({ draft: legacy, packet }).html, /Editorial verification: pending/);
  const writing = { site: 'foreign.example', target_url: 'https://foreign.example/guide', page_type: 'guide' };
  assert.throws(() => preparePublicationCopy({ draft, packet: { ...packet, writing }, correction: true }), /CROSS_BRAND_CONTAMINATION/);
});

test('public exports use the source offset for timed dates and do not invent precision for legacy dates', () => {
  const d = { ...structuredClone(draft), source: { ...binding, published_at: '2026-10-23T02:30:00.000Z' } };
  const timed = publicDraft(d, undefined, { publicationTime: d.source.published_at, utcOffset: '-04:00' });
  assert.match(timed.body, /October 22, 2026 \(22:30:00 UTC-04:00\)/);
  assert.equal(timed.source.publication_precision, 'time');
  const legacy = publicDraft(d, undefined, { publicationTime: null, utcOffset: '-04:00' });
  assert.match(legacy.body, /original precision unknown/);
  assert.equal(legacy.source.publication_time, null);
  assert.equal(publicDraft(d).source.published_at, d.source.published_at);
  assert.equal(publicDraft(d).source.publication_date, null);
  assert.match(publicDraft({ ...d, source: { ...d.source, published_at: null } }).body, /date: not provided/);
});

test('public exports reject stale or invalid source date metadata', () => {
  const d = { ...structuredClone(draft), source: { ...binding, published_at: '2026-10-22T16:00:00.000Z' } };
  assert.throws(() => publicDraft(d, undefined, { publicationTime: '2026-10-24', utcOffset: '+08:00' }), /changed/);
  assert.throws(() => publicDraft(d, undefined, { publicationTime: '2026-10-22T17:00:00Z', utcOffset: '+08:00' }), /changed/);
  assert.throws(() => publicDraft(d, undefined, { publicationTime: '2026-02-30', utcOffset: '+08:00' }), /Invalid/);
  assert.throws(() => publicDraft(d, undefined, { publicationTime: null, utcOffset: 'CST' }), /Invalid/);
  assert.throws(() => publicDraft(d, undefined, { publicationTime: null, utcOffset: '+14:30' }), /Invalid/);
  assert.throws(() => publicDraft({ ...d, source: { ...d.source, published_at: '2026-10-23 00:00' } }, undefined, { publicationTime: null, utcOffset: '+08:00' }), /Invalid/);
});

test('public date formatting preserves uncertainty labels and public English checks', () => {
  const d = { ...structuredClone(draft), news_status: 'unconfirmed' as const };
  const published = publicDraft(d, undefined, { publicationTime: null, utcOffset: '+08:00' });
  assert.match(published.title, /^Unconfirmed report:/);
  assert.match(published.body, /Unconfirmed report/);
  assert.throws(() => publicDraft({ ...d, body_en: '内部中文。' }), /公开英文稿/);
});

test('public exports reject impossible dates and timezone-free metadata before Date.parse can normalize them', () => {
  const exportDate = (at: string, publicationTime: string | null) => publicDraft(
    { ...structuredClone(draft), source: { ...binding, published_at: at } }, undefined,
    { publicationTime, utcOffset: '+00:00' },
  );
  for (const value of ['2026-02-30T12:00:00Z', '2026-04-31T12:00:00Z', '2026-10-23T24:00:00Z', '2026-10-23T12:00:00+14:30']) {
    assert.throws(() => exportDate(value, null), /Invalid/, value);
  }
  for (const value of ['2026-02-30T12:00:00Z', '2026-03-02 12:00', '2026-03-02T12:00:00']) {
    assert.throws(() => exportDate('2026-03-02T12:00:00Z', value), /Invalid/, value);
  }
  const valid = exportDate('2024-02-29T23:30:00Z', '2024-03-01T01:30:00+02:00');
  assert.equal(valid.source.publication_date, '2024-02-29');
  assert.equal(valid.source.publication_precision, 'time');
});

test('public exports reject conflicting calendar metadata even when the binding contains only a day', () => {
  const d = { ...structuredClone(draft), source: { ...binding, published_at: '2026-10-23' } };
  assert.throws(() => publicDraft(d, undefined, { publicationTime: '2026-10-24', utcOffset: '+08:00' }), /changed/);
  const valid = publicDraft(d, undefined, { publicationTime: '2026-10-23', utcOffset: '-04:00' });
  assert.equal(valid.source.publication_date, '2026-10-23');
  assert.equal(valid.source.published_at, '2026-10-23');
  assert.equal(valid.source.publication_precision, 'day');
});

test('clean manufacturer draft has no automatic block; context is optional', () => {
  const r = check();
  assert.equal(r.blocked, false);
  assert.ok(has(r, 'W2', 'WARN'));
  assert.ok(has(r, 'W8', 'WARN'));
  assert.deepEqual(r.mandatoryReview, [...new Set(r.findings.filter(f => f.severity === 'WARN').map(f => f.ruleId))]);
});

test('D1 blocks unattributed technical values, accepts Chinese/English named manufacturer framing', () => {
  assert.ok(has(check(withBody('Brightness reaches 5000 nits.')), 'D1', 'BLOCK'));
  for (const text of [
    'According to Kinglight, brightness reaches 5000 nits.',
    'Kinglight says brightness reaches 5000 nits.',
    'The manufacturer claims 5000 nits.',
    'This is a manufacturer statement: 5000 nits.',
    '原厂称亮度为5000 nits。',
    '据晶台表示，亮度为5000 nits。',
    'According to Kinglight, this is a component update.\n\nBrightness reaches 5000 nits under the specified current.',
  ]) assert.equal(has(check(withBody(text)), 'D1', 'BLOCK'), false, text);
});

test('D1 does not treat years or heading/list ordinals as technical numbers', () => {
  const d = withBody('## 2026 component news\n1. Outdoor displays\n2. Installation notes\nPublished in 2026.');
  d.title_en = '2026: first review'; d.title_zh = '2026年器件资料';
  assert.equal(has(check(d), 'D1'), false);
  assert.ok(has(check(withBody('亮度为5000 nits。')), 'D1', 'BLOCK'));
  assert.equal(has(check(withBody('Global market share reached 30% in 2025.')), 'D1'), false);
  assert.ok(has(check(withBody('An unidentified proportion is 30%.')), 'D1', 'WARN'));
});

test('D1 recognizes approved Chinese aliases through the configured source owner', () => {
  for (const [sourceId, brands] of [
    ['web-kinglight-news', ['晶台', '晶台光电', 'Kinglight']],
    ['web-nationstar-product-news', ['国星', '国星光电', 'Nationstar']],
    ['web-macroblock-news', ['聚积科技', '聚積科技', 'Macroblock']],
    ['web-novastar-news', ['诺瓦', '诺瓦星云', 'NovaStar']],
    ['web-meanwell-new-products', ['明纬', '明緯', 'MEAN WELL', 'MEANWELL']],
  ] as const) {
    const p = structuredClone(packet);
    p.articles[0].source_id = sourceId; p.articles[0].source_name = '资料来源';
    for (const brand of brands) {
      const d = { ...structuredClone(draft), review_zh: `${brand}称其 MiP 封装尺寸为 0.65 mm。` };
      assert.equal(has(check(d, p), 'D1', 'BLOCK'), false, `${sourceId}: ${brand}`);
    }
    assert.ok(has(check({ ...draft, review_zh: '其 MiP 封装尺寸为 0.65 mm。' }, p), 'D1', 'BLOCK'), sourceId);
  }
});

test('D1 attributes previously ownerless LED sources without relying on their display names', () => {
  for (const [sourceId, brand] of [
    ['web-colorlight-news', '卡莱特'],
    ['web-colorlight-software', '卡莱特'],
    ['web-colorlight-ledvision', '卡莱特'],
    ['web-colorlight-firmware', '卡莱特'],
    ['web-chipone-news', '集创北方'],
    ['web-czcl-news', '创联'],
    ['web-g-energy-news', '巨能伟业'],
    ['web-huidu-news', '灰度科技'],
    ['web-huidu-hdplayer', '灰度科技'],
    ['web-oaaa-news', 'OAAA'],
    ['rss-ledinside-news', 'LEDinside'],
  ]) {
    const p = structuredClone(packet);
    p.articles[0].source_id = sourceId; p.articles[0].source_name = '资料来源';
    const d = { ...structuredClone(draft), review_zh: `${brand}称该显示屏在测试条件下刷新率为 3840Hz。` };
    assert.equal(has(check(d, p), 'D1', 'BLOCK'), false, sourceId);
    assert.ok(has(check({ ...d, review_zh: '该显示屏刷新率为 3840Hz。' }, p), 'D1', 'BLOCK'), sourceId);
    assert.ok(has(check({ ...d, review_zh: '晶台称该显示屏刷新率为 3840Hz。' }, p), 'D1', 'BLOCK'), sourceId);
  }
  const p = structuredClone(packet);
  p.articles[0].source_id = 'web-colorlight-news'; p.articles[0].source_name = '资料来源';
  for (const text of ['Colorlight says the refresh rate is 3840Hz.', 'According to Colorlight, the refresh rate is 3840Hz.']) {
    assert.equal(has(check(withBody(text), p), 'D1', 'BLOCK'), false, text);
  }
});

test('D1 keeps unknown sources, ambiguous short names and bare technical values reviewable', () => {
  for (const [sourceId, text] of [
    ['unknown-source', '卡莱特称刷新率为 3840Hz。'],
    ['web-macroblock-news', '聚积称刷新率为 3840Hz。'],
    ['web-nationstar-product-news', '中国星网称刷新率为 3840Hz。'],
    ['web-novastar-news', '诺瓦克称刷新率为 3840Hz。'],
    ['web-czcl-news', '科创联合中心称刷新率为 3840Hz。'],
    ['web-chipone-news', '集创称刷新率为 3840Hz。'],
    ['web-g-energy-news', '巨能称输出功率为 300 W。'],
    ['web-huidu-news', '灰度称刷新率为 3840Hz。'],
    ['web-huidu-hdplayer', '灰度等级为 16 bit，刷新率为 3840Hz。'],
    ['rss-ledinside-news', 'TrendForce称刷新率为 3840Hz。'],
    ['rss-ledinside-news', '集邦称刷新率为 3840Hz。'],
  ]) {
    const p = structuredClone(packet);
    p.articles[0].source_id = sourceId; p.articles[0].source_name = '资料来源';
    assert.ok(has(check({ ...draft, review_zh: text }, p), 'D1', 'BLOCK'), `${sourceId}: ${text}`);
  }
  const p = structuredClone(packet);
  p.articles[0].source_id = 'web-huidu-news'; p.articles[0].source_name = '资料来源';
  assert.equal(has(check({ ...draft, review_zh: '据灰度称，刷新率为 3840Hz。' }, p), 'D1', 'BLOCK'), false);
});

test('identity recognition distinguishes LED brands from technical terms and unapproved names', () => {
  const recognizes = (id: string, text: string) => IDENTITY_LEXICON.some(e => e.id === id && e.patterns.some(pattern => pattern.test(text)));
  for (const [id, names] of [
    ['kinglight', ['晶台', '晶台光电', 'Kinglight']],
    ['nationstar', ['国星', '国星光电', 'Nationstar']],
    ['macroblock', ['聚积科技', '聚積科技', 'Macroblock']],
    ['novastar', ['诺瓦', '诺瓦星云', 'NovaStar']],
    ['colorlight', ['卡莱特', 'Colorlight']],
    ['chipone', ['集创北方', 'Chipone']],
    ['czcl', ['创联', 'CZCL']],
    ['g-energy', ['巨能伟业', 'G-energy']],
    ['huidu', ['灰度科技', 'Huidu']],
    ['oaaa', ['OAAA']],
    ['ledinside', ['LEDinside']],
  ] as const) for (const name of names) assert.ok(recognizes(id, `${name}发布资料`), `${id}: ${name}`);
  for (const [id, text] of [
    ['chipone', '集创称刷新率为 3840Hz'],
    ['g-energy', '巨能称输出功率为 300 W'],
    ['huidu', '灰度等级为 16 bit，低灰度显示效果需实测'],
    ['ledinside', 'TrendForce 与集邦发布报告'],
    ['colorlight', 'Colorlightness'],
    ['macroblock', '资料的聚积以及資料的聚積'],
    ['nationstar', '中国星网发布卫星资料'],
    ['novastar', '诺瓦克与卡萨诺瓦'],
    ['czcl', '科创联合中心、文创联名产品和双创联盟'],
  ]) assert.equal(recognizes(id, text), false, text);
});

test('D1 resolves controlled manufacturer aliases despite source display suffixes and announcement tense', () => {
  for (const [sourceId, sourceName, brand] of [
    ['led-meanwell-new-products', '明纬 MEAN WELL 新品', 'MEAN WELL'],
    ['led-meanwell-new-products', '明纬 MEAN WELL 新品', 'MEANWELL'],
    ['led-meanwell-new-products', '明纬 MEAN WELL 新品', '明緯'],
    ['web-kinglight-news', '晶台原厂资讯', 'Kinglight'],
    ['web-nationstar-product-news', '原厂产品动态', 'NATIONSTAR'],
    ['web-macroblock-news', '驱动IC资讯', 'Macroblock'],
    ['meanwell', '电源资讯', 'MEAN WELL'],
  ]) {
    const p = structuredClone(packet);
    p.articles[0].source_id = sourceId; p.articles[0].source_name = sourceName;
    for (const verb of ['announces', 'announced', 'has announced']) {
      const text = `${brand} ${verb} a component rated at 300 W under test conditions.\n\nOutput is 24 V under test conditions.`;
      assert.equal(has(check(withBody(text), p), 'D1'), false, `${sourceId}: ${text}`);
    }
  }
});

test('D1 controlled aliases cannot clear unrelated, bare, negated or self-verified claims', () => {
  const p = structuredClone(packet);
  p.articles[0].source_id = 'led-meanwell-new-products'; p.articles[0].source_name = '明纬 MEAN WELL 新品';
  for (const text of [
    'Kinglight has announced an output of 300 W under test conditions.',
    'MEAN WELL: output is 300 W under test conditions.',
    'MEAN WELL compatibility matters; Kinglight has announced 300 W under test conditions.',
    'XMEAN WELL has announced 300 W under test conditions.',
    'MEAN WELLness has announced 300 W under test conditions.',
    'The model has verified MEAN WELL output: 300 W under test conditions.',
  ]) {
    const d = withBody(text);
    d.evidence = [{ claim: 'Verified source attribution: MEAN WELL has announced 300 W.', quote: text }];
    const r = check(d, p);
    assert.ok(has(r, 'D1', 'BLOCK'), text);
    for (const f of r.findings.filter(f => f.ruleId === 'D1')) assert.equal(text.slice(f.start, f.end), f.quote);
  }
  // Existing negation handling keeps denied claims reviewable; attribution must not clear them.
  assert.ok(has(check(withBody('MEAN WELL has not announced an output of 300 W under test conditions.'), p), 'D1', 'WARN'));
  // A registered source owner takes precedence over a misleading display brand.
  p.articles[0].source_id = 'web-kinglight-news';
  assert.ok(has(check(withBody('MEAN WELL has announced 300 W under test conditions.'), p), 'D1', 'BLOCK'));
  p.articles[0].source_id = 'industry-media'; p.articles[0].source_name = 'LED industry news';
  assert.ok(has(check(withBody('MEAN WELL has announced 300 W under test conditions.'), p), 'D1', 'BLOCK'));
});

test('D2 bare rankings block; cited reports, negation and editorial reminders do not', () => {
  assert.ok(has(check(withBody('This is the best outdoor display.')), 'D2', 'BLOCK'));
  assert.ok(has(check(withBody('这是最强产品。')), 'D2', 'BLOCK'));
  for (const text of [
    'According to an independent test at https://lab.example/test, this was the best performer.',
    '原文称第三方评测认为这是“最好”的产品，出处：https://lab.example/test。',
    'We cannot call it the best display.', '不能宣称这是最强产品。', '避免使用“领先”表述。',
    '“最好”等用语应避免。', '第一步是核实参数。',
    'The term "best" should be avoided.', '禁止使用“最强”断言。',
    'Lab rated it "best". https://lab.example/test',
  ]) assert.equal(has(check(withBody(text)), 'D2', 'BLOCK'), false, text);
});

test('D3 uses source date and packet created_at, has exact 7-day boundary', () => {
  const d = withBody('This is the latest release.');
  assert.equal(has(check(d, old(7)), 'D3'), false);
  assert.ok(has(check(d, old(8)), 'D3', 'BLOCK'));
  assert.equal(has(check(withBody('We should not describe it as the latest release.'), old(60)), 'D3'), false);
  assert.equal(has(check(withBody('At the time, the company described it as the latest release.'), old(60)), 'D3'), false);
});

test('D3 missing/invalid/future dates warn; valid timezone offsets stay deterministic', () => {
  const d = withBody('今日发布最新器件。');
  for (const value of [null, 'not a date', '2026-02-30', '2026-10-01T12:00:00', '2026-11-02T00:00:00Z']) {
    const p = structuredClone(packet); p.articles[0].binding.published_at = value;
    const r = check(d, p); assert.ok(has(r, 'D3', 'WARN'), String(value)); assert.equal(has(r, 'D3', 'BLOCK'), false);
  }
  const p = structuredClone(packet); p.articles[0].binding.published_at = '2026-10-01T00:30:00+08:00';
  assert.ok(has(check(d, p), 'D3', 'BLOCK'));
  p.created_at = 'bad'; assert.ok(has(check(d, p), 'D3', 'WARN'));
});

test('D4 no authoritative aliases means Chinese proper-name candidates can only warn', () => {
  const d = { ...draft, review_zh: '张三·史密斯介绍了星光大学的新资料。' };
  assert.ok(has(check(d), 'D4', 'WARN')); assert.equal(has(check(d), 'D4', 'BLOCK'), false);
  const aliases = { Smith: ['张三·史密斯'], University: '星光大学' };
  assert.equal(has(check(d, packet, { knownAliases: aliases }), 'D4'), false);
});

test('D5 distinguishes our certification claim, reported third party and standard discussion', () => {
  assert.ok(has(check(withBody('We are CE certified.')), 'D5', 'BLOCK'));
  assert.ok(has(check(withBody('According to Kinglight, its component is RoHS certified. We are CE certified.')), 'D5', 'BLOCK'));
  for (const text of ['According to Kinglight, its component is AEC-Q102 certified.', 'The manufacturer claims CE certification.', 'The EN12966 standard needs to be checked.', 'We are not CE certified.', 'We report that Kinglight is CE certified.', 'We are reporting Kinglight CE certification.', 'Our article discusses CE certification.']) {
    assert.equal(has(check(withBody(text)), 'D5', 'BLOCK'), false, text);
  }
  assert.ok(has(check(withBody('We are CE certified, certificate number 123.')), 'D5', 'WARN'));
  assert.equal(has(check(withBody('We are CE certified.'), packet, trusted('certification', 'CE')), 'D5'), false);
});

test('D6 concrete first-party commercial promises block; third-party/history/inquiry stays reviewable', () => {
  for (const text of ['We offer a 5 year warranty.', '我们承诺交期为7天。', 'We guarantee delivery.', 'Our warranty is 5 years.']) assert.ok(has(check(withBody(text)), 'D6', 'BLOCK'), text);
  for (const text of ['According to Kinglight, the price is $100.', 'In 2020 we reported a price of $100.', 'Contact us for a quote.', 'We do not guarantee delivery.', 'We report that the supplier will deliver in 7 days.']) assert.equal(has(check(withBody(text)), 'D6', 'BLOCK'), false, text);
});

test('D7 named route denigration blocks; unknown subjects/negation are not invented brand judgments', () => {
  assert.ok(has(check(withBody('COB is obsolete.')), 'D7', 'BLOCK'));
  assert.ok(has(check(withBody('Kinglight落后于其他产品。')), 'D7', 'BLOCK'));
  assert.ok(has(check(withBody('This approach is obsolete.')), 'D7', 'WARN'));
  assert.equal(has(check(withBody('COB is not obsolete.')), 'D7'), false);
});

test('D8 unidentified authorization warns, trusted denial blocks, model self-approval is ignored', () => {
  const text = 'Our customer ExampleProject authorized this case study.';
  const d = withBody(text); d.evidence = [{ claim: 'customer authorized', quote: text }];
  assert.ok(has(check(d), 'D8', 'WARN')); assert.equal(has(check(d), 'D8', 'BLOCK'), false);
  assert.equal(has(check(d, packet, trusted('customer', text)), 'D8'), false);
  assert.ok(has(check(d, packet, trusted('customer', text, 'denied')), 'D8', 'BLOCK'));
  const wrong = trusted('customer', text); wrong.verifiedEvidence![0].articleId = 'unrelated';
  assert.ok(has(check(d, packet, wrong), 'D8', 'WARN'));
});

test('D8 generic projects do not request authorization; disclosure cues and trusted denials still do', () => {
  for (const text of ['适用于户外项目的安装与维护。', '本项目比较驱动方案。', 'This project compares display cabinet maintenance.']) {
    assert.equal(has(check(withBody(text)), 'D8'), false, text);
  }
  for (const text of ['项目名称为海港体育场。', '我们交付了海港体育场项目。', 'The project at Example Arena uses LED cabinets.', 'We completed the Example Arena project.']) {
    const report = check(withBody(text));
    assert.ok(has(report, 'D8', 'WARN'), text);
    for (const finding of report.findings.filter(f => f.ruleId === 'D8')) assert.equal(text.slice(finding.start, finding.end), finding.quote);
  }
  const text = 'This project compares display cabinet maintenance.';
  assert.ok(has(check(withBody(text), packet, trusted('customer', text, 'denied')), 'D8', 'BLOCK'));
});

test('D9 market data without source/period/scope blocks; partial scope warns; complete cues do not assert verification', () => {
  assert.ok(has(check(withBody('市场份额达到30%。')), 'D9', 'BLOCK'));
  assert.ok(has(check(withBody('Global market share reached 30% in 2025.')), 'D9', 'WARN'));
  assert.equal(has(check(withBody('According to Lab at https://lab.example/report, global market share by revenue reached 30% in 2025.')), 'D9'), false);
});

test('D10 Markdown/HTML images require caller-owned exact authorization; self-reported ownership cannot clear', () => {
  for (const text of ['![Own image, authorized](https://cdn.example/a.jpg)', '<img alt="own image" src="https://cdn.example/a.jpg">', '<img src=https://cdn.example/a.jpg>']) {
    assert.ok(has(check(withBody(text)), 'D10', 'WARN'));
    assert.equal(has(check(withBody(text)), 'D10', 'BLOCK'), false);
    assert.equal(has(check(withBody(text), packet, trusted('image', 'https://cdn.example/a.jpg')), 'D10'), false);
    assert.ok(has(check(withBody(text), packet, trusted('image', 'https://cdn.example/a.jpg', 'denied')), 'D10', 'BLOCK'));
  }
  assert.equal(has(check(), 'D10'), false);
});

test('W1 30-day boundary and missing dates are explicit', () => {
  assert.equal(has(check(draft, old(30)), 'W1'), false);
  assert.ok(has(check(draft, old(31)), 'W1', 'WARN'));
  const p = structuredClone(packet); p.articles[0].binding.published_at = null;
  assert.ok(has(check(draft, p), 'W1', 'WARN'));
});

test('an updated page with kept HTML can enter review when it has a source warning', () => {
  const p = old(31);
  const keep = '<p>Original page text. 😀</p>\n';
  const before = '<p>Read the cabinet installation drawing.</p>';
  const after = '<p>Check the installation drawing before ordering.</p>';
  const d = { ...withBody(keep + after), source: p.articles[0].binding };
  p.pitch = {
    question: 'Which installation drawing is needed?', output_type: 'update', existing_url: binding.url,
    selected_title: d.title_en, primary_article_id: binding.article_id, outline: [],
    engineer: { mode: 'conservative', name: '', reply: '', answers: [] }, withheld_numbers: [],
    fragments_plan: {
      paragraphs: [{id:'p1',html:keep,text:'Original page text. 😀'}, {id:'p2',html:before,text:'Read the cabinet installation drawing.'}],
      subquestions: [], source_html: keep + before, original_title: d.title_en, method_rule_ids: [],
      facts: [{id:'f1',kind:'page',statement:'Check the installation drawing.',quote:'Read the drawing.',attribution:'Original page'}],
      edit_plan: [{op:'keep',paragraph:'p1',facts:[]}, {op:'revise',paragraph:'p2',facts:['f1']}],
      fragments: [{op_index:1,html_en:after,zh_review:'下单前核对安装图。',used_facts:['f1']}],
    },
  };
  const gate = check(d, p);
  assert.equal(gate.blocked, false);
  const issues = buildEditorialIssues(p, d, gate);
  assert.ok(issues.items.some(issue => issue.ruleId === 'W1' && issue.confirmable));
});

test('W2 counts distinct URLs per draft, never counts unrelated packet sources', () => {
  const p = structuredClone(packet); p.articles.push({ ...p.articles[0], binding: { ...binding, article_id: 'unused', url: 'https://other.example/' } });
  assert.ok(has(check(draft, p), 'W2'));
  assert.ok(has(check(withBody(`${draft.body_en}\n![image](https://cdn.example/a.jpg)`)), 'W2'));
  assert.equal(has(check(withBody(`${draft.body_en}\nhttps://lab.example/report`)), 'W2'), false);
});

test('W2 includes retained page citations while keeping images and repeated source URLs excluded', () => {
  for (const [keep, singleSource] of [
    ['<p><a href="https://lab.example/format">Format reference</a></p>', false],
    ['<p>Format reference: https://lab.example/format</p>', false],
    [`<p><a href="${binding.url}/">Original source</a></p>`, true],
    ['<p><img src="https://cdn.example/format.png" alt="Format illustration"></p>', true],
  ] as const) {
    const p = structuredClone(packet);
    const before = '<p>Read the installation drawing.</p>';
    const after = '<p>Check the installation drawing before ordering.</p>';
    const d = withBody(keep + after);
    p.pitch = {
      question: 'Which installation drawing is needed?', output_type: 'update', existing_url: binding.url,
      selected_title: d.title_en, primary_article_id: binding.article_id, outline: [],
      engineer: { mode: 'conservative', name: '', reply: '', answers: [] }, withheld_numbers: [],
      fragments_plan: {
        paragraphs: [{ id: 'p1', html: keep, text: 'Retained reference.' }, { id: 'p2', html: before, text: 'Read the installation drawing.' }],
        subquestions: [], source_html: keep + before, original_title: d.title_en, method_rule_ids: [],
        facts: [{ id: 'f1', kind: 'page', statement: 'Check the installation drawing.', quote: 'Read the drawing.', attribution: 'Original page' }],
        edit_plan: [{ op: 'keep', paragraph: 'p1', facts: [] }, { op: 'revise', paragraph: 'p2', facts: ['f1'] }],
        fragments: [{ op_index: 1, html_en: after, zh_review: '下单前核对安装图。', used_facts: ['f1'] }],
      },
    };
    const report = check(d, p);
    assert.equal(report.blocked, false, keep);
    assert.equal(has(report, 'W2'), singleSource, keep);
  }
});

test('W3 source offsets point into unchanged source body, same-origin evidence is not called independent', () => {
  const p = structuredClone(packet); p.articles[0].body_text = '😀 Source citing Research and Markets for its figures.';
  const r = check(draft, p);
  assert.ok(has(r, 'W3', 'WARN'));
  for (const f of r.findings.filter(f => f.ruleId === 'W3')) {
    assert.equal(f.field, 'source.body_text'); assert.equal(p.articles[0].body_text.slice(f.start, f.end), f.quote);
  }
});

test('W4 technical performance with no condition warns; recognized conditions avoid the warning', () => {
  assert.ok(has(check(withBody('Kinglight reports 5000 nits.')), 'W4', 'WARN'));
  assert.equal(has(check(withBody('Kinglight reports up to 5000 nits under specified test conditions.')), 'W4'), false);
});

function manufacturerDraft(p: Packet, source: string, text: string) {
  const article = p.articles[0];
  article.body_text = source;
  article.binding.content_sha256 = sha256(JSON.stringify([article.title,article.body_status,source]));
  return { ...withBody(text), source: article.binding, evidence: [{ claim: 'Manufacturer statement', quote: source }] };
}

test('W4 locates package-level relabelling of explicit screen metrics without blocking', () => {
  for (const source of [
    'Kinglight reports displays using these LEDs reach 6000 nits under test conditions.',
    'Using these LEDs, brightness reaches 6000 nits under test conditions.',
    '原厂称显示屏在测试条件下亮度可达6000 nits。',
  ]) {
    const p = structuredClone(packet);
    const d = manufacturerDraft(p, source, '😀 According to Kinglight, package-level specifications include brightness up to 6000 nits under test conditions.');
    const r = check(d, p);
    const f = r.findings.find(f => f.ruleId === 'W4' && f.quote === 'package-level specifications');
    assert.ok(f, source); assert.equal(f.severity, 'WARN'); assert.equal(f.field, 'body_en');
    assert.equal(d.body_en.slice(f.start, f.end), f.quote); assert.ok(f.reason.includes(source));
    assert.equal(r.blocked, false);
    assert.ok(r.mandatoryReview.includes('W4'));
    const aggregate = editorialGate(p, { ...response, drafts: [d] });
    assert.ok(aggregate.findings.some(f => f.ruleId === 'W4' && f.field === 'drafts[0].body_en' && d.body_en.slice(f.start, f.end) === 'package-level specifications'));
    for (const text of [
      'According to Kinglight, displays using these LEDs reach up to 6000 nits under test conditions.',
      'According to Kinglight, these are not package-level specifications; the screen reaches up to 6000 nits under test conditions.',
    ]) assert.equal(has(check(withBody(text), p), 'W4'), false, text);
  }
});

test('W4 leaves genuine package dimensions and unknown metric objects for existing checks', () => {
  const p = structuredClone(packet);
  for (const source of [
    'Kinglight reports a package width of 1.5 mm.',
    'The display uses packages with a width of 1.5 mm.',
    'Kinglight reports brightness up to 6000 nits under test conditions. Package width is 1.5 mm.',
    'This display application uses a new package. Its width is 1.5 mm.',
  ]) {
    const d = manufacturerDraft(p, source, 'According to Kinglight, package-level specifications include a width of 1.5 mm.');
    assert.equal(has(check(d, p), 'W4'), false, source);
    assert.equal(check(d, p).blocked, false);
  }
});

test('W5 lexical topic scope does not make a semantic rejection', () => {
  const p = structuredClone(packet); p.articles[0].title = 'Automotive backlight'; p.articles[0].body_text = 'Cabin backlighting.';
  assert.ok(has(check(draft, p), 'W5', 'WARN')); assert.equal(has(check(draft, p), 'W5', 'BLOCK'), false);
});

test('W6 checks first covered acronym occurrence, recognizes nearby explanation', () => {
  assert.ok(has(check(withBody('MiP is discussed here.')), 'W6', 'WARN'));
  assert.equal(has(check(withBody('COB (chip on board) is discussed here.')), 'W6'), false);
});

test('W7 bilingual technical number mismatch warns, normalized nits and spacing agree', () => {
  const d = withBody('Kinglight says 5000 nits under test conditions.'); d.review_zh = '原厂称在测试条件下为4000 nit。';
  assert.ok(has(check(d), 'W7', 'WARN'));
  d.review_zh = '原厂称在测试条件下为5000 nit。';
  assert.equal(has(check(d), 'W7'), false);
  d.review_zh = '原厂称适用于户外显示。'; d.body_en = 'This targets outdoor displays.';
  assert.ok(has(check(d), 'W7', 'WARN'));
});

test('W8 per-language character 5-gram containment is reproducible; unrelated history does not collide', () => {
  const body = 'A detailed engineering discussion explains how outdoor display modules use thermal paths and operating conditions to support maintenance decisions.';
  const d = withBody(body);
  const r = check(d, packet, { publishedTexts: [body.toUpperCase()] });
  assert.ok(has(r, 'W8', 'WARN'));
  assert.match(r.findings.find(f => f.ruleId === 'W8')!.reason, /100\.00%/);
  assert.equal(has(check(d, packet, { publishedTexts: ['完全不同的中文历史文章，关于办公设施和印刷工艺的介绍。'] }), 'W8'), false);
  assert.deepEqual(check(d, packet, { publishedTexts: [body] }), check(d, packet, { publishedTexts: [body] }));
});

test('W8 absent history differs from an explicitly empty history; no pooling across historical records', () => {
  assert.ok(has(check(), 'W8', 'WARN'));
  assert.equal(has(check(draft, packet, { publishedTexts: [] }), 'W8'), false);
  assert.equal(has(check(withBody('Short.'), packet, { publishedTexts: [] }), 'W8'), false);
  const d = withBody('abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ9876543210');
  const r = check(d, packet, { publishedTexts: [d.body_en.slice(0, 25), d.body_en.slice(30, 55)] });
  assert.equal(has(r, 'W8'), false);
});

test('W8 counts supplementary letters as single Unicode code points', () => {
  const body = Array.from({ length: 28 }, (_, i) => String.fromCodePoint(0x20000 + i)).join('');
  const result = check(withBody(body), packet, { publishedTexts: [body] });
  assert.ok(result.findings.some(f => f.ruleId === 'W8' && f.field === 'body_en' && f.reason.includes('24/24')));
});

test('all findings slice exactly, including emoji, CRLF and aggregate draft prefixes; input stays untouched', () => {
  const p = old(80); p.articles[0].body_text = '😀 厂商转引Research and Markets。';
  const d = withBody('😀 Latest: the best COB is obsolete.\r\n\r\n5000 nits; market share 30%.\r\nOur customer case study. ![image](https://cdn.example/a.jpg)');
  d.review_zh = '张三·史密斯介绍了星光大学的最新资料，市场份额30%。';
  const before = JSON.stringify([p, d]);
  const r = check(d, p);
  for (const f of r.findings) {
    const value: unknown = f.field === 'source.body_text' ? p.articles[0].body_text! : d[f.field as keyof typeof d];
    assert.equal(typeof value, 'string'); assert.equal((value as string).slice(f.start, f.end), f.quote);
    assert.ok(f.start >= 0 && f.end > f.start);
  }
  const aggregate = editorialGate(p, { ...response, drafts: [d, draft] });
  for (const f of aggregate.findings) {
    if (f.field === 'source.body_text') { assert.equal(p.articles[0].body_text!.slice(f.start, f.end), f.quote); continue; }
    const match = /^drafts\[(\d+)\]\.(\w+)$/.exec(f.field)!;
    const value = [d, draft][Number(match[1])][match[2] as keyof typeof d] as string;
    assert.equal(value.slice(f.start, f.end), f.quote);
  }
  assert.equal(JSON.stringify([p, d]), before);
  assert.equal(aggregate.blocked, true);
  assert.deepEqual(editorialGate(p, { ...response, drafts: [] }), { version: r.version, blocked: false, findings: [], mandatoryReview: [] });
});


test('historical editorial reminders and manufacturer tables do not become automatic blocks',()=>{
 const p=old(60);
 const d=manufacturerDraft(p,'Kinglight reports brightness up to 6,000 nit under test conditions.',
   `## Product boundaries as stated\n\nBrightness is up to 6,000 nit.\n\nBrightness figures above are reported by the manufacturer, not independent measurements. ${binding.url}`);
 d.review_zh='需要注意归属：下文所有性能表述均来自晶台自己的材料，不是第三方评测。\n\n参数表：6,000 nit。\n\n本稿未做“全面优于”的表述，不写成“最新发布”。';
 const report=evaluateDraft(p,d);assert.equal(report.blocked,false);
 const ambiguous=withBody('Technical reference.\n\nBrightness is 6000 nits.\n\nThese are manufacturer statements.');
 // A missing local attribution with clear attribution elsewhere is reviewed, not falsely denied.
 assert.equal(evaluateDraft(packet,ambiguous).findings.some(f=>f.ruleId==='D1'&&f.severity==='BLOCK'),false);
});

