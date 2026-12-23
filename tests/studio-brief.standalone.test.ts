// Regression fixtures are intentionally synthetic. They are not a collected or publishable issue.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packetSchema, sha256, validateResponse, responseFormat, instructions, type Packet, type Response } from '../scripts/editorial-pilot-lib.ts';
import { briefGenerationSchema, buildBriefResponse, briefDraftSegments, evaluateBriefDraft, syncBriefSources } from '../packages/backend/src/studio/studio-brief-content.ts';
import type { BriefMaterial } from '../packages/backend/src/studio/studio-materials.ts';
import { composeStudioBrief, selectBriefEvents } from '../packages/backend/src/studio/studio-brief.ts';
import { assessBriefMaterials } from '../packages/backend/src/studio/studio-brief-inspection.ts';
import type { GateReport } from '@aihot/contracts/studio-handoff';
import { evaluateDraft } from '../packages/backend/src/studio/editorial-gate.ts';
import { preparePublicationCopy } from '../packages/backend/src/studio/studio-publishing-content.ts';
import { buildStudioDocx } from '../packages/backend/src/studio/studio-docx.ts';
import { unzipSync, strFromU8 } from 'fflate';
import { config } from '../packages/backend/src/config.ts';

const at = '2026-11-09T00:00:00.000Z';
function fixture(count = 5) {
  const articles = Array.from({ length: count }, (_, i) => {
    const title = `Maker ${i + 1} announces a new LED driver IC`, body = `Maker ${i + 1} says the IC supports ${1000 + i * 100} Hz at the stated scan ratio. This is a manufacturer statement.`;
    return { binding: { article_id: `brief-source-${i + 1}`, revision: 1, content_sha256: sha256(JSON.stringify([title, 'ok', body])), url: `https://example.com/driver-${i + 1}`, published_at: '2026-11-03T00:00:00.000Z' }, title, body_text: body, body_status: 'ok', source_id: `maker-${i + 1}`, source_name: `Maker ${i + 1}` };
  });
  const packet: Packet = packetSchema.parse({ schema: 'aihot-editorial-pilot/1', task_id: 'brief-fixture', created_at: at, scope: 'LOCAL_AGENT_HANDOFF_NOT_AUTOMATED_AIHOT_PIPELINE', articles, draft_article_ids: articles.map(a => a.binding.article_id),
    brief: { schema: 'aihot-brief-selection/1', events: articles.map((a, i) => ({ article_id: a.binding.article_id, event_id: `fact-${i + 1}`, section: 'components-ics', publication_time: '2026-11-03', source_utc_offset: '+00:00', date_basis: 'published', observed_version_at: null })), pages: [{ url: 'https://chipshow.com/buyers-guide/', title: 'A buyer guide' }] } });
  const generated = briefGenerationSchema.parse({ decision: 'draft', title_en: 'Five LED driver updates', title_zh: '五条驱动器件更新',
    in_5_seconds: [1, 2, 3].map(i => ({ event_key: `driver-${i}`, text_en: `Maker ${i} announces an IC.` })),
    items: articles.map((a, i) => ({ event_key: `driver-${i + 1}`, article_ids: [a.binding.article_id], primary_article_id: a.binding.article_id, section: 'components-ics', title_en: `Maker ${i + 1} announces an IC`, title_zh: `厂商${i + 1}发布器件`, body_en: a.body_text, review_zh: `厂商称支持 ${1000 + i * 100} Hz，限原文扫描条件。`, news_status: 'reported', hook_anchor_quote: a.title,
      evidence: [{ article_id: a.binding.article_id, claim: 'Manufacturer claim with its scan condition.', quote: a.body_text.split('. ')[0] }], go_deeper: { url: 'https://chipshow.com/buyers-guide/', label_en: 'IC selection guide' } })),
    questions_zh: [], keyword_hypothesis: 'LED driver updates', meta_description_en: 'Manufacturer driver announcements with original dates and sources.' });
  assert.equal(generated.decision, 'draft');
  if (generated.decision !== 'draft') throw Error('fixture');
  const response = buildBriefResponse(packet, generated, { agent_id: 'test-fixture', model: null, input_files: ['synthetic fixtures'] }, 'brief-run');
  const materials: BriefMaterial[] = articles.map((a, i) => ({ id: a.binding.article_id, title: a.title, url: a.binding.url, revision: 1, source_id: a.source_id, source_name: a.source_name, body_text: a.body_text, body_status: 'ok', published_at: a.binding.published_at, publication_time: '2026-11-03', source_utc_offset: '+00:00', category: 'components-ics', event_id: `fact-${i + 1}`, backfill_reason: null, discovered_at: '2026-11-03', source_baseline_at: null, baseline_title: null, baseline_body: null, version_observed_at: null, reference_only: false, already_published: false }));
  return { packet, generated, response, materials };
}

test('five or twelve independent sources become exactly one review draft, never scatter drafts', () => {
  for (const n of [5, 12]) {
    const { packet, response, materials } = fixture(n);
    assert.equal(selectBriefEvents(materials, materials.map(a => a.id), at).length, n);
    const received = validateResponse(packet, response);
    assert.equal(received.drafts.length, 1);
    assert.equal(received.drafts[0].brief?.items.length, n);
    assert.equal((received.drafts[0].body_en.match(/class="cs-brief"/g) ?? []).length, 1);
    assert.equal((received.drafts[0].body_en.match(/id="brief-highlight-/g) ?? []).length, 3);
    assert.equal((received.drafts[0].body_en.match(/Original source date: 2026-11-03/g) ?? []).length, n);
    assert.doesNotMatch(received.drafts[0].body_en, /\.cs-brief\s*\{|<style|<script|\[UPDATE\]/);
    assert.equal(briefDraftSegments(received.drafts[0]).length, n);
  }
});

test('brief footers preserve a CMS direct link, original date, observed version and verification as separate facts',()=>{
  const {packet,generated,response}=fixture();
  const first=packet.articles[0].binding, second=packet.articles[1].binding;
  first.url='https://example.com/product/detail.html?catid=2&id=49#features';
  first.editorial_verified_at='2026-11-08T19:12:33Z';
  const [a,b]=packet.brief!.events;
  a.date_basis='observed_version';
  a.observed_version_at='2026-11-06T11:00:00Z';
  b.date_basis='observed_version';
  b.observed_version_at='2026-11-05T12:00:00Z';
  b.publication_time=second.published_at=null;
  const issue=buildBriefResponse(packet,generated,response.producer,'brief-verified');
  const draft=issue.drafts[0];
  assert.match(draft.body_en,/catid=2&amp;id=49#features/);
  assert.match(draft.body_en,/Original source date: 2026-11-03; new version observed: 2026-11-06T11:00:00Z · Editorial verification: 2026-11-08T19:12:33Z/);
  assert.match(draft.body_en,/Original source date: not provided; new version observed: 2026-11-05T12:00:00Z · Editorial verification: pending/);
  assert.doesNotMatch(draft.body_en,/Editorial verification: 2026-11-09/);
  assert.doesNotThrow(()=>validateResponse(packet,issue));
  const docx=unzipSync(buildStudioDocx(draft.body_en));
  assert.match(strFromU8(docx['word/document.xml']),/Editorial verification: 2026-11-08T19:12:33Z/);
  assert.match(strFromU8(docx['word/_rels/document.xml.rels']),/detail.html\?catid=2&amp;id=49#features/);
  const changed=structuredClone(issue);
  changed.drafts[0].brief!.items[1].sources[0].editorial_verified_at=at;
  assert.throws(()=>validateResponse(packet,changed),/来源版本/);
  draft.body_en=draft.body_en.replace(first.editorial_verified_at,at);
  assert.throws(()=>validateResponse(packet,issue),/核验时间/);
});

test('sync keeps edited copy and event order while updating primary and additional sources by identity', () => {
  const { packet, generated, response } = fixture(6);
  const extra = generated.items.pop()!;
  generated.items[1].article_ids.push(extra.primary_article_id);
  generated.items[1].evidence.push(...extra.evidence);
  generated.items.reverse();
  packet.articles[1].binding.editorial_verified_at = '2026-11-08T18:00:00Z';
  const secondary = packet.articles[5].binding, observed = packet.brief!.events[5];
  secondary.url = 'https://example.com/product/detail.html?id=49&utm_source=feed&catid=2#features';
  observed.date_basis = 'observed_version';
  observed.observed_version_at = '2026-11-06T11:00:00Z';
  observed.publication_time = secondary.published_at = null;
  const issue = buildBriefResponse(packet, generated, response.producer, 'brief-sync');
  const draft = validateResponse(packet, issue).drafts[0];
  draft.body_en = draft.body_en.replace('Maker 2 says', '<em>According to Maker 2</em>,')
    .replace('catid=2&amp;id=49#features', 'id=49&amp;utm_source=feed&amp;catid=2#features')
    .replace('2026-11-03 · Editorial verification: pending', '2026-11-03')
    .replace('2026-11-06T11:00:00Z · Editorial verification: pending', '2026-11-06T11:00:00Z');
  draft.review_zh += '\n编辑已核对扫描条件。';
  assert.throws(() => validateResponse(packet, { ...issue, drafts: [draft] }), /核验时间/);
  const original = structuredClone(draft), current = structuredClone(packet);
  current.articles[4].binding.editorial_verified_at = '2026-11-10T01:00:00Z';
  current.articles[1].binding.editorial_verified_at = '2026-11-10T02:00:00Z';
  current.articles[5].binding.editorial_verified_at = '2026-11-10T03:00:00Z';
  current.articles[0].binding.editorial_verified_at = '2026-11-10T04:00:00Z';
  const before = structuredClone(current);
  const synced = syncBriefSources(draft, current);
  const expected = buildBriefResponse(current, generated, response.producer, 'brief-sync').drafts[0];
  assert.deepEqual(synced, { ...expected, review_zh: draft.review_zh,
    body_en: expected.body_en.replace('Maker 2 says', '<em>According to Maker 2</em>,') });
  assert.match(synced.body_en, /catid=2&amp;id=49#features"[^>]*>Additional source<\/a> · Original source date: not provided; new version observed: 2026-11-06T11:00:00Z · Editorial verification: 2026-11-10T03:00:00Z/);
  assert.doesNotThrow(() => validateResponse(current, { ...issue, drafts: [synced] }));
  assert.deepEqual(syncBriefSources(synced, current), synced);
  assert.deepEqual(draft, original);
  assert.deepEqual(current, before);
});

test('sync rejects version drift, displaced sources, false dates and damaged brief structure', () => {
  const { packet, response } = fixture();
  const draft = validateResponse(packet, response).drafts[0];
  const current = structuredClone(packet);
  current.articles[0].binding.editorial_verified_at = at;
  for (const change of [{ revision: 2 }, { content_sha256: '0'.repeat(64) }, { published_at: null }, { url: 'https://example.com/other' }]) {
    const changed = structuredClone(current);
    Object.assign(changed.articles[2].binding, change);
    assert.throws(() => syncBriefSources(draft, changed), /来源版本/);
  }
  assert.throws(() => syncBriefSources({ ...draft, source: packet.articles[1].binding }, current), /主身份/);
  assert.throws(() => syncBriefSources(draft, { ...current, brief: undefined }), /选材快照/);
  const reordered = structuredClone(draft);
  const [, second, third] = reordered.brief!.items;
  [second.sources, third.sources] = [third.sources, second.sources];
  assert.throws(() => syncBriefSources(reordered, current), /原文链接/);
  const edit = (body_en: string) => syncBriefSources({ ...draft, body_en }, current);
  assert.throws(() => edit(draft.body_en.replace('driver-2', 'driver-3')), /原文链接/);
  assert.throws(() => edit(draft.body_en.replace('2026-11-03', '2026-11-04')), /原文日期/);
  assert.throws(() => edit(draft.body_en.replace('pending', at)), /核验时间/);
  assert.throws(() => edit(draft.body_en.replace('pending</p>', 'pending')), /段落边界/);
  assert.throws(() => edit(draft.body_en.replace(/<li[^>]*>.*?<\/li>/, '')), /结构/);
  assert.throws(() => edit(draft.body_en.replace(/<p class="cs-brief-source">.*?<\/p>/, '')), /信源数量/);
});

test('an additional brief source cannot use a landing page, replace the anchor or falsify its clock',()=>{
  const {packet,generated,response}=fixture();
  const source=packet.articles[2].binding;
  const build=()=>buildBriefResponse(packet,generated,response.producer,'brief-bad-link');
  for(const url of ['https://example.com/','https://example.com/news','https://vertexaisearch.cloud.google.com/grounding-api-redirect/test']) {
    source.url=url;
    assert.throws(build,/HOMEPAGE_NOT_SOURCE|PROXY_REDIRECT_URL_FORBIDDEN/);
  }
  source.url='https://example.com/driver-3';
  const swapped=structuredClone(response);
  swapped.drafts[0].body_en=swapped.drafts[0].body_en.replace('>Original source</a>','></a>Original source');
  assert.throws(()=>validateResponse(packet,swapped),/原文链接/);
  packet.brief!.events[2].publication_time='2026-11-05';
  assert.throws(build,/calendar date changed/);
});

test('site copy and corrections keep every brief event with its own evidence and source clock',()=>{
  const {packet,response}=fixture();
  const draft=response.drafts[0];
  const copy=preparePublicationCopy({draft,packet});
  assert.ok(copy.html.includes('In 5 seconds'));
  assert.equal((copy.html.match(/class="cs-brief-source"/g)??[]).length,5);
  assert.equal((copy.html.match(/Editorial verification: pending/g)??[]).length,5);
  assert.equal(copy.issues.some(i=>i.code==='editorial_block'),false);
  const correction=(body_en:string)=>preparePublicationCopy({draft:{...draft,body_en},packet,correction:true,html:true});
  assert.doesNotThrow(()=>correction(copy.html));
  assert.throws(()=>correction(copy.html.replace('https://example.com/driver-4','https://example.com/')),/原文链接|HOMEPAGE_NOT_SOURCE/);
  assert.throws(()=>correction(copy.html.replace('Editorial verification: pending','Editorial verification: 2026-11-09T00:00:00Z')),/核验时间/);
});

test('brief membership cannot weaken legacy per-source draft count or source evidence', () => {
  const { packet, response } = fixture();
  const legacy = structuredClone(packet); delete legacy.brief;
  assert.throws(() => validateResponse(legacy, response), /普通任务/);
  const notABrief = structuredClone(response); delete notABrief.drafts[0].brief;
  assert.throws(() => validateResponse(packet, notABrief), /1 篇合集/);
  const repeated = structuredClone(response); repeated.drafts.push(repeated.drafts[0]);
  assert.throws(() => validateResponse(packet, repeated), /1 篇合集/);
  const incorrectQuote = structuredClone(response);
  incorrectQuote.drafts[0].brief!.items[1].evidence[0].quote = packet.articles[0].body_text!;
  assert.throws(() => validateResponse(packet, incorrectQuote), /本事件/);
  const crossBound = structuredClone(response);
  crossBound.drafts[0].brief!.items[1].evidence[0].article_id = packet.articles[0].binding.article_id;
  assert.throws(() => validateResponse(packet, crossBound), /本事件/);
});

test('duplicate event/source/URL selections cannot make a five-event quota', () => {
  const { packet, generated, materials } = fixture();
  assert.throws(() => selectBriefEvents(materials.slice(0, 4), materials.slice(0, 4).map(a => a.id), at), /5–12/);
  for (const key of ['event_id', 'url', 'title', 'body_text'] as const) {
    const duplicate = structuredClone(materials); duplicate[1] = { ...duplicate[1], [key]: duplicate[0][key] };
    assert.throws(() => selectBriefEvents(duplicate, duplicate.map(a => a.id), at), /同一事件|重复原文/);
  }
  const wrongGroup = structuredClone(packet); wrongGroup.brief!.events[1].event_id = wrongGroup.brief!.events[0].event_id;
  assert.throws(() => buildBriefResponse(wrongGroup, generated, { agent_id: 'test', model: null, input_files: ['fixture'] }, 'run'), /重复计入/);
  const fakeCount = structuredClone(generated); fakeCount.items[1].event_key = fakeCount.items[0].event_key;
  assert.throws(() => buildBriefResponse(packet, fakeCount, { agent_id: 'test', model: null, input_files: ['fixture'] }, 'run'), /同一事件/);
});

test('selection inspection counts eligible events before five materials and explains correctable problems', () => {
  const { materials } = fixture(6);
  const before = structuredClone(materials), ids = materials.map(a => a.id);
  const partial = assessBriefMaterials(materials.slice(0, 3), ids.slice(0, 3), at);
  assert.deepEqual(partial.counts, { selected: 3, independent_events: 3, eligible_independent_events: 3, additional_events_needed: 2 });
  assert.equal(partial.can_compose, false);
  const valid = assessBriefMaterials(materials.slice(0, 5), ids.slice(0, 5), at);
  assert.equal(valid.can_compose, true); assert.equal(valid.events.length, 5);
  const changed = structuredClone(materials);
  changed[1].url = changed[0].url + '?utm_source=syndication';
  changed[5].body_status = 'partial'; changed[5].published_at = null;
  const report = assessBriefMaterials(changed, ids, at);
  assert.equal(report.counts.independent_events, 5);
  assert.equal(report.counts.eligible_independent_events, 4);
  assert.equal(report.counts.additional_events_needed, 1);
  assert.equal(report.can_compose, false);
  assert.ok(report.duplicates[0]?.matched_by.includes('canonical_url'));
  assert.equal(report.materials[1].duplicate_of, ids[0]);
  assert.deepEqual(report.events.map(event => event.article_id), [ids[0], ...ids.slice(2, 5)]);
  assert.match(report.materials[1].issues.at(-1)!.action_zh, /保留|移除/);
  assert.deepEqual(report.materials[5].issues.map(issue => issue.code), ['missing_body', 'missing_date']);
  assert.match(report.materials[5].issues[1].action_zh, /原文/);
  assert.deepEqual(materials, before, 'the report never mutates original material records');
});

test('inspection merges transitive identity clues and preserves observed-version date evidence', () => {
  const { materials } = fixture(5), ids = materials.map(a => a.id);
  materials[1].event_id = materials[0].event_id;
  materials[2].title = materials[1].title;
  materials[3].body_text = materials[2].body_text;
  const report = assessBriefMaterials(materials, ids, at);
  assert.equal(report.counts.independent_events, 2);
  assert.deepEqual(report.duplicates[0]?.article_ids, ids.slice(0, 4));
  assert.deepEqual(new Set(report.duplicates[0]?.matched_by), new Set(['event_id', 'title', 'body']));
  assert.deepEqual(report.events.map(event => event.article_id), [ids[0], ids[4]]);
  assert.equal(report.can_compose, false);
  const newer = structuredClone(fixture(5).materials);
  newer[0] = { ...newer[0], title: 'LEDVISION 9.8 software update', source_id: 'web-colorlight-ledvision',
    published_at: null, source_baseline_at: '2026-10-01', discovered_at: '2026-11-03' };
  const version = assessBriefMaterials(newer, newer.map(a => a.id), at);
  assert.equal(version.materials[0].code, 'eligible');
  assert.equal(version.materials[0].date_basis, 'observed_version');
  assert.equal(version.can_compose, true);
});

test('headlines anchor to their own event; links use the registered owned-page allowlist', () => {
  const { packet, generated } = fixture();
  const wrongAnchor = structuredClone(generated); wrongAnchor.items[1].hook_anchor_quote = packet.articles[0].body_text!;
  assert.throws(() => buildBriefResponse(packet, wrongAnchor, { agent_id: 'test', model: null, input_files: ['fixture'] }, 'run'), /主出处/);
  const injected = structuredClone(generated); injected.items[0].body_en += '<img src=x onerror=alert(1)>';
  const escaped = buildBriefResponse(packet, injected, { agent_id: 'test', model: null, input_files: ['fixture'] }, 'run');
  assert.doesNotMatch(escaped.drafts[0].body_en, /<img/); assert.match(escaped.drafts[0].body_en, /&lt;img/);
  const foreignLink = structuredClone(generated); foreignLink.items[0].go_deeper!.url = 'https://example.net/not-an-owned-page';
  assert.throws(() => buildBriefResponse(packet, foreignLink, { agent_id: 'test', model: null, input_files: ['fixture'] }, 'run'), /已登记/);
});

test('14/30 windows, already-published items and undated references are real preflight failures', () => {
  const { materials } = fixture();
  const ids = materials.map(a => a.id);
  for (const flag of ['reference_only', 'already_published'] as const) {
    const changed = structuredClone(materials); changed[0][flag] = true;
    assert.throws(() => selectBriefEvents(changed, ids, at), /参考资料|已发过/);
  }
  const unknown = structuredClone(materials); unknown[0].published_at = null; unknown[0].publication_time = null;
  assert.throws(() => selectBriefEvents(unknown, ids, at), /缺少原文日期/);
  const twenty = structuredClone(materials); twenty[0].published_at = '2026-10-20';
  assert.equal(selectBriefEvents(twenty, ids, at).length, 5);
  twenty[0].title = 'Maker announces a stadium installation';
  assert.throws(() => selectBriefEvents(twenty, ids, at), /14 天/);
  const stale = structuredClone(materials); stale[0].published_at = '2026-09-01';
  assert.throws(() => selectBriefEvents(stale, ids, at), { message: `“${stale[0].title.slice(0, 45)}”：已超过这类新闻的 30 天时效窗口。` });

  // Exact 14/15d project_market and 30/31d upstream_update boundaries.
  const proj14 = structuredClone(materials);
  proj14[0].title = 'Maker announces a stadium installation';
  proj14[0].published_at = '2026-10-26T00:00:00.000Z';
  assert.equal(selectBriefEvents(proj14, ids, at).length, 5);
  const proj15 = structuredClone(proj14);
  proj15[0].published_at = '2026-10-25T00:00:00.000Z';
  assert.throws(() => selectBriefEvents(proj15, ids, at), /14 天/);
  const up30 = structuredClone(materials);
  up30[0].published_at = '2026-10-10T00:00:00.000Z';
  assert.equal(selectBriefEvents(up30, ids, at).length, 5);
  const up31 = structuredClone(up30);
  up31[0].published_at = '2026-10-09T00:00:00.000Z';
  assert.throws(() => selectBriefEvents(up31, ids, at), /30 天/);
});

test('a proven new software version retains unknown publication date and can follow an older same-URL version', () => {
  const { packet, response, materials } = fixture();
  const current = { ...materials[0], title: 'LEDVISION 9.8 software update', source_id: 'web-colorlight-ledvision', published_at: null, publication_time: null, source_baseline_at: '2026-10-01', discovered_at: '2026-11-03' };
  materials[0] = current;
  const selected = selectBriefEvents(materials, materials.map(a => a.id), at);
  assert.equal(selected[0].date_basis, 'observed_version');
  assert.equal(selected[0].observed_version_at, '2026-11-03T00:00:00.000Z');
  const held: Response = { ...response, decisions: response.decisions.map(d => ({ ...d, decision: 'HOLD', reason_zh: '去重后只剩四个事件，不凑数。' })), drafts: [] };
  assert.equal(validateResponse(packet, held).drafts.length, 0);
});

test('editing away a source, whole event, or required summary fails the current-draft gate', () => {
  const { packet, response } = fixture();
  const edited = structuredClone(response);
  edited.drafts[0].body_en = edited.drafts[0].body_en.replace('Maker 2 says the IC supports', 'According to Maker 2, the IC supports');
  assert.equal(validateResponse(packet, edited).drafts.length, 1, 'ordinary English copyediting preserves the one-brief structure');
  for (const changed of [
    response.drafts[0].body_en.replace('href="https://example.com/driver-2"', 'href="https://example.com/wrong"'),
    response.drafts[0].body_en.replace('class="cs-brief-item"', 'class="removed"'),
    response.drafts[0].body_en.replace(/<li[^>]*>Maker 1 announces an IC.<\/li>/, ''),
    response.drafts[0].body_en.replace('Original source date: 2026-11-03', 'Original source date: 2026-11-09'),
  ]) {
    const result = evaluateDraft(packet, { ...response.drafts[0], body_en: changed }, { publishedTexts: [] });
    assert.equal(result.blocked, true); assert.ok(result.findings.some(f => f.severity === 'BLOCK'));
  }
});

test('portable task handoff keeps the dedicated one-brief format and never represents placeholders as news', () => {
  const { packet } = fixture();
  const format = responseFormat(packet);
  assert.equal(format.drafts.length, 1);
  assert.equal('brief' in format.drafts[0] && format.drafts[0].brief?.items.length, 5);
  assert.match(format.drafts[0].body_en, /TEMPLATE ONLY/);
  assert.match(instructions(packet), /不足 5 个事件时 drafts=\[\]/);
  assert.match(instructions(packet), /不能按素材各写一篇/);
});

test('event gates use only that event sources and preserve full-document and source offsets', () => {
  const { packet, response } = fixture(), draft = response.drafts[0], calls: Packet[] = [];
  const gate = evaluateBriefDraft(packet, draft, (scoped, fragment): GateReport => {
    calls.push(scoped);
    const start = fragment.body_en.indexOf('Maker 2 says');
    return { version: 'test', mandatoryReview: [], blocked: start >= 0, findings: start < 0 ? [] : [
      { ruleId: 'D1', severity: 'BLOCK', field: 'body_en', start, end: start + 12, quote: fragment.body_en.slice(start, start + 12), reason: 'test finding' },
      { ruleId: 'W3', severity: 'WARN', field: 'source.body_text', start: 0, end: 5, quote: 'Maker', reason: 'source finding' },
    ] };
  });
  assert.equal(calls.length, 9);
  for(const call of calls) for(const article of call.articles) {
    const exact=packet.articles.find(a=>a.binding.article_id===article.binding.article_id)!;
    assert.equal(article.body_text,exact.body_text,'the signed source body must not include other articles or extra newlines');
  }
  const scopedCalls = calls.slice(0, -1);
  assert.ok(scopedCalls.every(call => call.articles.length === 1));
  for (let i = 0; i < 5; i++) assert.ok(scopedCalls.some(call => call.articles[0].binding.article_id === packet.articles[i].binding.article_id));
  const finding = gate.findings.find(f => f.reason === 'test finding')!;
  assert.equal(finding.start, draft.body_en.indexOf('Maker 2 says'));
  assert.equal(finding.quote, draft.body_en.slice(finding.start, finding.end));
  assert.ok(gate.findings.some(f => f.field === 'source[brief-source-2].body_text'));
});

test('unavailable model refuses composition before querying any database or publishing', async t => {
  const previous = config.modelCallsEnabled; config.modelCallsEnabled = false; t.after(() => { config.modelCallsEnabled = previous; });
  const { materials } = fixture();
  await assert.rejects(composeStudioBrief({ article_ids: materials.map(a => a.id) }, 'test'), /尚未开启写作|缺少密钥|尚未选择写作模型|不可用/);
});
