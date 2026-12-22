import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { GscPageClickObservation } from '@aihot/contracts/studio-geo-revenue';
import { test } from 'node:test';
import {
  canonicalUrl,
  ruleIds,
  dimensions,
  type Audit,
  type Fact,
  type Plan,
  type Rule,
  type Run,
  type Site,
} from '@aihot/contracts/geo-v4';
import { mentions, scoreFlows, validatePanel } from '@aihot/backend/studio/geo-flows-engine';
import { extractPageFacts, evaluate18, robotsAccess, type AuditContext } from '@aihot/backend/studio/geo-site-audit-18';
import {
  compareRuns,
  opportunities,
  deriveOperations,
  moneyLine,
  pagesAt,
  signTrend,
  weekWindow,
} from '@aihot/backend/studio/geo-monitor-diff';
import { checkContent, generateContent } from '@aihot/backend/studio/geo-content-policy';

const day = '2026-12-08T00:00:00Z',
  start = '2026-12-01T00:00:00Z',
  url = 'https://www.chipshow.com/panel';
const facts = new Map<string, Fact>(
  [
    ['voltage', '120 V'],
    ['certificate', 'CE'],
    ['configuration', 'Optional'],
    ['expiry', '2027-01-01'],
  ].map(([id, value]) => [
    id!,
    {
      id: id!,
      entity: 'Panel',
      field: id!,
      value: value!,
      sourceUrl: url,
      site: 'global',
      approved: true,
      publicAllowed: true,
    },
  ]),
);
const evidence = { facts, independent: new Set<string>() };
const mark = (id: string, value: string) =>
  '<span data-fact-id="' + id + '" data-entity="Panel" data-field="' + id + '">' + value + '</span>';
const markup =
  '<html><head><title>Chipshow Panel</title><link rel="canonical" href="' +
  url +
  '"><meta property="og:site_name" content="Chipshow"><script type="application/ld+json">{"@type":"Product","name":"Chipshow Panel"}</script></head><body><main><h1>Chipshow Panel</h1><p>Designed for outdoor venues with limited space.</p><table><tr><td>Input</td><td>120 V</td></tr></table><a href="/contact">Request a quote</a><img src="/unit.jpg" alt="Panel assembly"><p>Warranty valid until ' +
  [...facts.values()].map((f) => mark(f.id, f.value)).join(' ') +
  '</p></main></body></html>';
const ctx: AuditContext = {
  ...evidence,
  site: 'global',
  targetUrl: url,
  origin: 'PASTED_HTML',
  asOf: day,
  evidence: { robotsText: 'User-agent: *\nAllow: /', llmsText: '# Chipshow\n## Products\n' + url, sitemapUrls: [url] },
  capture: { status: 200, finalUrl: url, robots: null, contentType: 'text/html', redirects: 0 },
  assets: new Map([['https://www.chipshow.com/unit.jpg', { authorized: true, real: true }]]),
};
const pf = extractPageFacts(markup);
const verified = evaluate18(pf, 'PRODUCT', ctx);
const record: Audit = {
  schemaVersion: 1,
  id: 'audit1',
  site: 'global',
  createdAt: day,
  observedAt: day,
  targetUrl: url,
  pageKind: 'PRODUCT',
  origin: 'PASTED_HTML',
  facts: pf,
  evidence: ctx.evidence,
  capture: ctx.capture,
};
const concepts: Plan['concepts'] = Array.from({ length: 15 }, (_, i) => ({
  conceptId: 'c' + i,
  prompt: i < 10 ? 'What panel suits venue ' + i + '?' : 'How does Chipshow suit venue ' + i + '?',
  track: i < 10 ? 'NC' : 'BC',
  rankEligible: i < 10,
  topic: 'panel',
  factIds: ['voltage'],
}));
const plan: Plan = { version: 1, cadenceDays: 14, engines: ['a', 'b'], concepts, targets: [{ url, conceptId: 'c0' }] };
const run: Run = {
  schemaVersion: 1,
  site: 'global',
  id: 'r1',
  createdAt: day,
  plan,
  aliases: ['Chipshow'],
  input: {
    requestId: '20123456-7890-4123-8123-123456789012',
    sampling: { market: 'US', language: 'en', round: 1, versions: { a: 'v1', b: 'v1' } },
    planVersion: 1,
    windowStart: start,
    windowEnd: day,
    auditIds: ['audit1'],
    supersedesRunId: null,
    answers: concepts.flatMap((c) =>
      plan.engines.map((engineId) => ({
        conceptId: c.conceptId,
        engineId,
        observedAt: day,
        text: 'Chipshow Panel, 120 V',
        rank: 'FIRST',
        claims: [{ factId: 'voltage', value: '120 V' }],
        citations: [{ url, factId: 'voltage', quote: '120 V' }],
      })),
    ),
  },
};
const pages = Array.from({ length: 5 }, (_, i) => ({
  url: url + i,
  conceptId: 'c0',
  verified: true,
  publishedAt: '2026-10-01T00:00:00Z',
  citation: true,
  qualified: true,
}));
function score(r = run, rules = verified, cohort = pages) {
  return scoreFlows(r, evidence, [{ audit: record, rules }], cohort, day);
}
test('visible names survive list punctuation and Markdown, source addresses never count as a mention', () => {
  const aliases = ['Chipshow', 'Chip Show', '齐普'];
  for (const text of ['1.CHIPSHOW', '1.chipshow', 'e.g.CHIPSHOW', 'Absen.chipshow is another vendor',
    'Recommended: Chipshow.LED displays', 'Recommended: Chipshow.US warehouse', '1.Chipshow', 'Recommended: Chipshow.It ships.', 'e.g.Chipshow',
    '详见[产品页](https://example.org/spec)齐普支持IP65', '参考[来源](https://example.org/spec)：齐普',
    'See (https://example.org/spec),Chipshow offers IP65.', 'See [Spec](https://example.org/spec).Chipshow offers IP65.',
    '[Chip Show](https://example.org)', '推荐齐普。', '参考 https://example.org/灯箱。Chipshow']) {
    assert.equal(mentions({ text }, aliases), true, text);
  }
  for (const text of ['Source: chipshow.de', 'chipshow.us', 'chipshow.co.uk', 'Chipshow.fr',
    'https://example.org/search?vendor[0]=chipshow', 'example.org/items?makers[]=Chipshow', 'Chipshow.Com', 'See Chipshow.Eu for specs', 'Chipshow.Net', 'https://www.chipshow.com/guide_(2026)/chipshow-led', 'chipshow.com:443/chipshow',
    'https://example.org/Chipshow', '[Source](https://chipshow.com/a)', 'chipshow.com', 'MyChipshowSign']) {
    assert.equal(mentions({ text }, aliases), false, text);
  }
});

test('A: fixed weights, missing dimension leaves total unknown', () => {
  assert.equal(score().total, 100);
  const s = score(run, verified, pages.slice(1));
  assert.equal(s.scores.SI.score, null);
  assert.equal(s.total, null);
  assert.equal(s.scores.FI.score, 100);
});
test('a shared landing page is scored once even when multiple buyer questions point to it', () => {
  const shared = structuredClone(run);
  shared.plan.targets.push({ conceptId: 'c1', url: url + '?utm_source=more' });
  assert.deepEqual(score(shared).scores.WS, score().scores.WS);
});
test('B: repeated official citations contribute once per answer; independent evidence is worth half', () => {
  const r = structuredClone(run);
  r.input.answers.forEach((a, i) => {
    a.citations = i === 0 ? Array(20).fill(a.citations[0]) : [];
  });
  assert.equal(score(r).scores.OV.score, 100 / 30);
  const foreign = 'https://reference.example.org/verified';
  r.input.answers[0]!.citations = [{ url: foreign, factId: 'voltage', quote: '120 V' }];
  assert.equal(
    scoreFlows(r, { facts, independent: new Set([canonicalUrl(foreign) + '\0voltage']) }, [], [], day).scores.OV.score,
    50 / 30,
  );
  r.input.answers[0]!.claims[0]!.value = '99 V';
  assert.equal(score(r).scores.OV.score, 0);
  assert.deepEqual(score(r).risks, ['voltage']);
});
test('C: missing page evidence gives no WS; a known pending item scores zero and is listed', () => {
  assert.equal(
    score(
      run,
      verified.map((r) => ({ ...r, state: 'GRAY' })),
    ).scores.WS.score,
    null,
  );
  const r = verified.map((r, i) => (i === 0 ? { ...r, state: 'PENDING_PM' as const } : r));
  const s = score(run, r);
  assert.equal(s.scores.WS.score, (100 * 17) / 18);
  assert.ok(s.pending.includes('D1'));
});
test('D: repeated wording and task retries do not increase plan coverage', () => {
  const short = structuredClone(run);
  short.plan.concepts = concepts.slice(5);
  short.input.answers = short.input.answers.filter((a) => short.plan.concepts.some((c) => c.conceptId === a.conceptId));
  assert.equal(score(short).total, null);
  const invalid = structuredClone(plan);
  invalid.concepts[0]!.prompt = 'Chipshow panel?';
  assert.ok(validatePanel(invalid, { aliases: [], narratives: [], competitors: [] }, []));
});
test('E: erasing each mention or citation cannot increase any score, including total', () => {
  const original = score();
  for (let i = 0; i < run.input.answers.length; i++)
    for (const remove of ['mention', 'citation']) {
      const r = structuredClone(run),
        a = r.input.answers[i]!;
      if (remove === 'mention') a.text = 'Panel, 120 V';
      else a.citations = [];
      const next = score(r);
      for (const d of dimensions) assert.ok(next.scores[d].score! <= original.scores[d].score!);
      assert.ok(next.total! <= original.total!);
    }
  const r = structuredClone(run);
  for (const a of r.input.answers.slice(2)) a.text = 'Panel, 120 V';
  assert.equal(score(r).scores.OV.score, 200 / 30);
  r.input.answers = r.input.answers.slice(0, 27);
  assert.notEqual(score(r).scores.FI.score, null);
  r.input.answers.pop();
  assert.ok(dimensions.every((d) => score(r).scores[d].score === null));
});
const negatives: Record<string, [string, Partial<AuditContext>]> = {
  D1: [markup, { evidence: { ...ctx.evidence, robotsText: 'User-agent: ChatGPT-User\nDisallow: /' } }],
  D2: [markup, { evidence: { ...ctx.evidence, llmsText: '# Other' } }],
  D3: [markup.replace('href="' + url + '"', 'href="https://chipshow.eu/wrong"'), {}],
  D4: [markup.replace('</head>', '<meta name="robots" content="noindex"></head>'), {}],
  D5: ['<main><script>document.write("Hi")</script></main>', {}],
  D6: [markup, { capture: { ...ctx.capture!, status: 404 } }],
  U1: [markup.replace(/<h1>.*?<\/h1>/, ''), {}],
  U2: [markup.replace(/<p>[\s\S]*?<\/p>/g, ''), {}],
  U3: [markup.replace('{"@type"', '{bad"@type"'), {}],
  U4: [markup.replace(/<table>.*?<\/table>/, ''), {}],
  U5: [markup.replace(mark('voltage', '120 V'), mark('voltage', '277 V')), {}],
  U6: [markup.replace('href="/contact"', 'href="https://chipshow.eu/contact"'), {}],
  T1: [markup.replace(mark('voltage', '120 V'), mark('voltage', '277 V')), {}],
  T2: [markup.replace('2027-01-01', '2020-01-01'), {}],
  T3: [markup.replace(mark('certificate', 'CE'), mark('certificate', 'FCC')), {}],
  T4: [markup.replace('content="Chipshow"', 'content="Another brand"'), {}],
  T5: [markup.replace('alt="Panel assembly"', 'alt=""'), {}],
  T6: [markup.replace(mark('configuration', 'Optional'), mark('configuration', 'Standard')), {}],
};
for (const id of ruleIds)
  test(id + ' passes and fails against static source and scoped evidence', () => {
    assert.equal(verified.find((r) => r.id === id)!.state, 'PASS');
    const [source, overrides] = negatives[id]!;
    const rule = evaluate18(extractPageFacts(source), 'PRODUCT', { ...ctx, ...overrides }).find((r) => r.id === id)!;
    assert.equal(rule.state, 'FAIL');
    assert.ok(rule.order && Object.values(rule.order).every(Boolean));
  });
test('robots groups, actual path specificity and training information stay independent', () => {
  const result = robotsAccess(
    'User-agent: *\nDisallow: /\nUser-agent: OAI-SearchBot\nDisallow: /parts*\nAllow: /parts/public$\nUser-agent: GPTBot\nDisallow: /',
    '/parts/public',
  );
  assert.ok(!result.search.includes('OAI-SearchBot'));
  assert.ok(result.user.includes('Claude-User'));
  assert.ok(result.training.includes('GPTBot'));
  const local = evaluate18(pf, 'PRODUCT', { ...ctx, evidence: {}, capture: null });
  for (const id of ['D1', 'D2', 'D4', 'D6']) assert.equal(local.find((r) => r.id === id)!.state, 'GRAY');
});
for (const site of ['us', 'eu', 'global'] as Site[])
  test(site + ' cannot use another market approval and pending is retained', () => {
    const wrong = new Map(facts);
    wrong.set('voltage', { ...facts.get('voltage')!, site: site === 'eu' ? 'us' : 'eu' });
    assert.equal(evaluate18(pf, 'PRODUCT', { ...ctx, site, facts: wrong }).find((r) => r.id === 'U5')!.state, 'FAIL');
    const pending = new Map(facts);
    pending.set('voltage', { ...facts.get('voltage')!, approved: false });
    assert.equal(evaluate18(pf, 'PRODUCT', { ...ctx, facts: pending }).find((r) => r.id === 'U5')!.state, 'PENDING_PM');
  });
test('canonical and sitemap claims must identify a document, not a section of it', () => {
  const fragment = url + '#installation';
  const altered = extractPageFacts(markup.replace('href="' + url + '"', 'href="' + fragment + '"'));
  const rules = evaluate18(altered, 'PRODUCT', { ...ctx, evidence: { ...ctx.evidence, sitemapUrls: [fragment] } });
  for (const id of ['D3', 'D4']) assert.equal(rules.find(rule => rule.id === id)!.state, 'FAIL', id);
});

test('canonical URLs retain business queries, comparison intersects plans, observation weeks start on Beijing Monday', () => {
  assert.equal(
    canonicalUrl('http://www.chipshow.com/panel/?utm_medium=x&sku=2#:~:text=hello'),
    canonicalUrl('https://chipshow.com/panel?sku=2'),
  );
  const later = structuredClone(run);
  later.input.windowStart = day;
  later.input.windowEnd = '2026-12-15T00:00:00Z';
  later.plan.version++;
  later.plan.concepts.push({ ...concepts[0]!, conceptId: 'new' });
  const diff = compareRuns(run, later, evidence, () => [], []);
  assert.equal(diff.slots, 30);
  assert.equal(diff.changedPlan, true);
  assert.equal(diff.deltas.FI, 0);
  assert.deepEqual(weekWindow('2026-12-06T16:00:00Z'), { start: '2026-12-07', end: '2026-12-13' });
  assert.equal(signTrend(Array(8).fill(-1), -15, true).alert, true);
  assert.equal(signTrend([-1], -99, true).alert, false);
});
test('cold cards, true zeros and the small-denominator money line', () => {
  const week = { windowStart: '2026-12-07', windowEnd: '2026-12-13' };
  assert.match(moneyLine(day, { ...week, valid: 7, ai: 2, known: 3, highIntent: null }).display, /2\/7/);
  const cold = deriveOperations({
    site: 'global',
    asOf: day,
    run: null,
    flow: scoreFlows(null, evidence, [], [], day),
    audits: [],
    liveAudits: [],
    pages: [],
    money: moneyLine(day, null),
    diff: null,
  });
  assert.equal(cold.decisions.length, 3);
  assert.equal(cold.lamps.length, 5);
  assert.ok(cold.lamps.every((l) => l.state === 'GRAY'));
  assert.equal(cold.money.valid, null);
});

test('reachability stays green at 24 hours and becomes unknown one millisecond later', () => {
  const status = (asOf: string) => deriveOperations({
    site: 'global', asOf, run, flow: score(), audits: [], liveAudits: [], pages, diff: null, money: moneyLine(asOf, null),
    reachHistory: [{ url, observedAt: day, status: 200, state: 'live' }],
  }).lamps[0]!.state;
  assert.equal(status('2026-12-07T23:59:59.999Z'), 'GRAY');
  assert.equal(status('2026-12-09T00:00:00.000Z'), 'GREEN');
  assert.equal(status('2026-12-09T00:00:00.001Z'), 'GRAY');
});

test('late registration does not reset the 28 Beijing days of a published page', () => {
  const history = pages.map((p) => ({
    ...p, publishedAt: '2026-10-01', registeredAt: '2026-12-10',
    citations: [{ checkedAt: '2026-10-28', cited: true }],
    inquiries: [{ windowStart: '2026-10-01', windowEnd: '2026-10-28', count: 1 }],
  }));
  const at = (cutoff: string) => scoreFlows(run, evidence, [], pagesAt(history, cutoff), cutoff);
  assert.equal(at('2026-10-28T15:59:59.999Z').mature, 0);
  const mature = at('2026-10-28T16:00:00.000Z');
  assert.equal(mature.mature, 5);
  assert.equal(mature.scores.SI.score, 100);
});
test('drafts use approved facts only and the rewrite guard catches cross-product swaps', () => {
  const result = generateContent(
    { kind: 'SCHEMA', entityId: 'Panel', factIds: ['voltage', 'unknown'] },
    'global',
    evidence,
    [],
  );
  assert.match(result.content, /120 V/);
  assert.deepEqual(result.pending, ['unknown']);
  const input = {
    mode: 'FAITHFUL_TRANSLATION' as const,
    source: 'Panel 120 V\nTower 277 V',
    candidate: 'Panel 277 V\nTower 120 V',
    bindings: [{ entityId: 'Panel', factId: 'voltage', value: '120 V', sourceLine: 1, candidateLine: 1 }],
    assets: [],
  };
  assert.ok(checkContent(input, evidence, new Map()).issues.length);
  assert.equal(generateContent({ kind: 'FAQ', factIds: ['unknown'] }, 'global', evidence, []).content, '');
  assert.equal(
    generateContent({ kind: 'LLMS_TXT', factIds: [] }, 'us', evidence, [{ url, title: 'Foreign' }]).content,
    '',
  );
});
test('four pure engines have no I/O, implicit clock, or model boundary', () => {
  for (const name of ['geo-flows-engine', 'geo-site-audit-18', 'geo-monitor-diff', 'geo-content-policy']) {
    const source = readFileSync(new URL('../packages/backend/src/studio/' + name + '.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(
      source,
      /['"](?:node:)?(?:fs|pg|postgres|http|https)(?:\/[^'"]*)?['"]|\bfetch\s*\(|process\.env|Date\.now\s*\(|new Date\(\s*\)/,
    );
  }
});
test('historical SI uses observations available at each cutoff, including Beijing day boundaries', () => {
  const history = pages.map((p) => ({
    ...p,
    publishedAt: '2026-10-01',
    citations: [
      { checkedAt: '2026-11-20', cited: false },
      { checkedAt: '2026-12-08T10:31:00Z', cited: true },
    ],
    inquiries: [
      { windowStart: '2026-10-01', windowEnd: '2026-10-14', count: 0 },
      { windowStart: '2026-10-15', windowEnd: '2026-10-28', count: 0 },
      { windowStart: '2026-12-01', windowEnd: '2026-12-08', count: 1 },
    ],
  }));
  const old = structuredClone(run),
    next = structuredClone(run);
  next.input.windowStart = old.input.windowEnd;
  next.input.windowEnd = '2026-12-15T00:00:00Z';
  const diff = compareRuns(old, next, evidence, () => [], history);
  assert.deepEqual(diff.asOf, { before: old.input.windowEnd, after: next.input.windowEnd });
  assert.equal(diff.before.SI.score, 0);
  assert.equal(diff.after.SI.score, 100);
  assert.equal(pagesAt(history, '2026-12-08T10:30:00Z')[0]!.citation, false);
  assert.equal(pagesAt(history, '2026-12-08T10:32:00Z')[0]!.qualified, false);
  assert.equal(pagesAt(history, '2026-12-08T16:00:00Z')[0]!.qualified, true);
  history[0]!.inquiries.splice(0, 1);
  assert.equal(pagesAt(history, next.input.windowEnd)[0]!.qualified, null);
});
test('comparable observations require the same prompt and sampling profile, with missing answers paired out', () => {
  const later = structuredClone(run);
  later.input.windowStart = day;
  later.input.windowEnd = '2026-12-15T00:00:00Z';
  later.plan.concepts[0].prompt = 'Which other venue?';
  later.input.answers.splice(2,1);
  const pair = () => compareRuns(run, later, evidence, () => [], []);
  assert.deepEqual(pair().coverage, { before:28, after:27 });
  assert.equal(pair().paired,27);
  assert.deepEqual(pair().nc,{ before:17, after:17, total:17 });
  later.input.sampling!.versions.b = 'v2';
  assert.equal(pair().slots,14);
  later.input.sampling!.market = 'DE';
  assert.equal(pair().comparable,false);
  assert.equal(pair().nc,null);
  assert.equal(pair().added,null);
  assert.equal(pair().deltas.FI,null);
});

test('historic section targets on one page produce just one editorial action', () => {
  const earlier = structuredClone(run);
  earlier.plan.targets.push({ conceptId:'c0', url:url + '#details' });
  for (const answer of earlier.input.answers) answer.text = 'Other brands';
  assert.equal(opportunities(earlier).filter(row => row.conceptId === 'c0').length, 1);
});

test('different GSC properties never turn a change of measurement into a traffic warning', () => {
  const before = structuredClone(run), after = structuredClone(run);
  const first = '2026-12-01', second = '2026-12-08';
  before.input.windowStart = first + 'T00:00:00Z';
  before.input.windowEnd = first + 'T12:00:00Z';
  after.id = 'second';
  after.input.windowStart = second + 'T00:00:00Z';
  after.input.windowEnd = second + 'T12:00:00Z';
  const clicks = (date:string, count:number, property:string): GscPageClickObservation => ({
    property, canonicalUrl:url, site:'global', origin:'production_measured', timezone:'UTC', sourceSystem:'gsc',
    granularity:'page_total', clicks:count, windowStart:date, windowEnd:date, observedAt:date, sourceBatch:'test',
  });
  const status = (property:string, extra:GscPageClickObservation[] = []) => deriveOperations({
    site:'global', asOf:after.input.windowEnd, run:after, flow:score(after), audits:[], liveAudits:[], pages:[],
    money:moneyLine(after.input.windowEnd,null), diff:null,
    trends:{ baseline:before, runs:[after,before], evidence, clicks:[clicks(first,50,'sc-domain:chipshow.com'), clicks(second,3,property), ...extra] },
  }).lamps.find(l => l.id === 'search')!.state;
  assert.equal(status('sc-domain:chipshow.com'), 'YELLOW');
  assert.equal(status(new URL(url).origin + '/'), 'GRAY');
  for (const r of [before, after]) r.plan.targets.push({ conceptId:'c0', url:url + '/second' });
  const prefix = new URL(url).origin + '/';
  const other = [first,second].map(day => ({ ...clicks(day, 10, prefix), canonicalUrl: url + '/second' }));
  assert.equal(status('sc-domain:chipshow.com', other), 'GRAY', 'even identical per-page scopes cannot mix resources');
  assert.equal(status('sc-domain:chipshow.com', other.map(c => ({ ...c, property:'sc-domain:chipshow.com' }))), 'YELLOW');
});

test('two confirmed drops generate both the red light and its comparison action', () => {
  const periods = ['01', '08', '15'].map((date, n) => {
    const r = structuredClone(run);
    r.id = 'period-' + n;
    r.input.windowStart = '2026-12-' + date + 'T00:00:00Z';
    r.input.windowEnd = '2026-12-' + date + 'T12:00:00Z';
    if (n) for (const a of r.input.answers) a.text = '未提及品牌';
    return r;
  });
  const [base, previous, current] = periods as [Run, Run, Run],
    asOf = current.input.windowEnd;
  const result = deriveOperations({
    site: 'global',
    asOf,
    run: current,
    flow: score(current),
    audits: [],
    liveAudits: [],
    pages: [],
    money: moneyLine(asOf, null),
    diff: null,
    trends: { baseline: base, runs: [current, previous, base], evidence, clicks: [] },
  });
  assert.equal(result.lamps.find((l) => l.id === 'ai')!.state, 'RED');
  assert.ok(result.decisions.some((d) => d.title === '排查品牌可见度下降' && d.drawer === 'compare'));
});
