import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { ruleIds, runRecord, type Rule, type Site } from '@aihot/contracts/geo-v4';
import { citationRadarResponse } from '@aihot/contracts/geo-v5';
import { buildCitationRadar, citationRadarInputSchema } from '@aihot/backend/studio/geo-citation-radar';
import { projectCitationRadar } from '@aihot/backend/studio/geo-v5-service';
import {
  buildFourPartRemediations, fourPartRemediationsInputSchema,
} from '@aihot/backend/studio/geo-audit-remediator';
import { evaluate18, extractPageFacts } from '@aihot/backend/studio/geo-site-audit-18';
import {
  runEeatSelfCheck, compileRewritePlan, registerMultiChannelDistribution, multiChannelDistributionInputSchema,
} from '@aihot/backend/studio/geo-rewriter-and-distribution';

const time = '2026-12-12T08:14:50Z';
const globalPage = 'https://www.chipshow.com/standard-billboard-dimensions-guide/';
const usPage = 'https://www.chipshowledusa.com/product/c-smart/';
const euPage = 'https://chipshow.eu/engineering/';
const aliases = ['Chipshow', 'Chip Show'];
const competitors = [{ name: 'Rival', domains: ['WWW.RIVAL.TEST'] }];
type Observation = z.input<typeof citationRadarInputSchema>['observations'][number];

function answer(id: string, urls: string[], engineId = 'chatgpt'): Observation {
  return {
    conceptId: id, engineId, track: 'NC', observedAt: time, text: 'Compare complete cabinet layouts.',
    prompt: 'How many cabinets fit ' + id + '?', citations: urls.map(url => ({ url })),
  };
}

test('radar separates unloaded, uncited and brand-only observations without inventing coverage', () => {
  const empty = buildCitationRadar({ site: 'global', observations: [], aliases, competitors });
  assert.equal(empty.ncAnswers, 0);
  assert.deepEqual(empty.seedingTargets, []);
  const result = buildCitationRadar({ site: 'global', aliases, competitors, observations: [
    answer('A', []), { ...answer('B', ['https://quora.com/brand']), track: 'BC' },
  ] });
  assert.equal(result.ncAnswers, 1);
  assert.equal(result.totalCitations, 0);
  assert.deepEqual(result.domains, []);
});

test('one canonical URL per answer, all NC sources in denominator, preserves first evidence and business queries', () => {
  const a = answer('A', ['https://WWW.Trade.test/page/?utm_source=one', 'https://trade.test/page#section', globalPage]);
  a.citations[0] = { ...a.citations[0], factId: 'PM-F01', quote: '640 × 480 mm' };
  const b = answer('B', ['https://trade.test/page?size=2'], 'gemini');
  const result = buildCitationRadar({ site: 'global', aliases, competitors, observations: [a, b] });
  assert.equal(result.totalCitations, 3);
  assert.equal(result.domains.length, 1);
  const [d] = result.domains;
  assert.equal(d.domain, 'trade.test');
  assert.equal(d.citationCount, 2);
  assert.equal(d.share, 2 / 3);
  assert.equal(d.engineCount, 2);
  assert.deepEqual(d.engines, ['chatgpt', 'gemini']);
  assert.equal(d.promptCount, 2);
  assert.equal(d.citations[0].quote, '640 × 480 mm');
  assert.equal(d.citations[0].position, 1);
  assert.equal(d.citations[1].url, 'https://trade.test/page?size=2');
});

test('owned and additional domains are additive and respect DNS boundaries', () => {
  const result = buildCitationRadar({ site: 'us', aliases, competitors, ownedDomains: ['partner.test'], observations: [
    answer('A', [globalPage, usPage, euPage, 'https://chipshow.com/', 'https://WWW.Chipshow.eu./a',
      'https://media.chipshowledusa.com/photo', 'https://sub.partner.test/post',
      'https://notchipshow.com/', 'https://chipshow.com.unrelated.test/']),
  ] });
  assert.deepEqual(result.domains.map(d => d.domain), ['chipshow.com.unrelated.test', 'notchipshow.com']);
});

test('gap requires a cited rival without Chipshow in the NC answer or its citations', () => {
  const rival = 'https://help.rival.test/board';
  const result = buildCitationRadar({ site: 'global', aliases, competitors, observations: [
    { ...answer('alias', [rival]), text: 'Other names include Chip Show.' },
    answer('gap', [rival, 'https://rival.test/second', 'https://reddit.com/thread']),
    answer('ours', [rival, globalPage]), { ...answer('mentioned', [rival]), text: 'CHIPSHOW is another option.' },
    { ...answer('direct', [rival]), track: 'BC' }, answer('lookalike', ['https://rival.test.example.org/post']),
  ] });
  assert.deepEqual(result.gapPrompts, [{
    conceptId: 'gap', engineId: 'chatgpt', prompt: 'How many cabinets fit gap?', competitors: ['Rival'],
  }]);
  assert.ok(!result.seedingTargets.some(t => t.domain.endsWith('rival.test')));
  assert.equal(result.brandCoverage.mentions,2);
  assert.equal(result.ncAnswers,5);
  assert.deepEqual(result.brandCoverage.linkOnly.map(g => g.conceptId),['ours']);
  const mixed = buildCitationRadar({site:'global',aliases,competitors,observations:[
    answer('cited-only',[globalPage,globalPage+'?utm_source=x']),
    {...answer('named-with-link',[globalPage]), text:'Chip Show is listed.'},
    {...answer('links-only',[]),links:[globalPage]},
    answer('regional',[euPage]), {...answer('branded',[globalPage]),track:'BC'},
  ]});
  assert.equal(mixed.brandCoverage.mentions,1);
  assert.deepEqual(mixed.brandCoverage.linkOnly.map(g => g.conceptId),['cited-only']);
  assert.deepEqual(mixed.unverifiedSiteLinks,[{
    conceptId:'links-only', engineId:'chatgpt', prompt:'How many cabinets fit links-only?', urls:[globalPage],
  }]);
  assert.equal(mixed.ncAnswers,4);
  assert.equal(buildCitationRadar({ site: 'global', aliases, competitors, observations: [answer('other', [rival, euPage])] }).gapPrompts.length, 1);
});

test('structured citations and unverified answers.links stay strictly separate without duplication, brief leakage, or erased rival stats', () => {
  const rival = 'https://help.rival.test/board';
  const reddit = 'https://www.reddit.com/r/led/comments/1/guide';
  const structured = (url: string, factId: string, quote: string) => ({ url, factId, quote });
  const run = runRecord.parse({
    schemaVersion: 2,
    site: 'global',
    id: 'run-links-separation',
    createdAt: time,
    plan: {
      version: 1,
      cadenceDays: 7,
      engines: ['chatgpt', 'gemini'],
      targets: [],
      concepts: [
        { conceptId: 'both', topic: 'fit', track: 'NC', prompt: 'How to size a stadium cabinet frame?', rankEligible: true, factIds: [] },
        { conceptId: 'links-only', topic: 'power', track: 'NC', prompt: 'How to plan display breaker capacity?', rankEligible: true, factIds: [] },
        { conceptId: 'rival-and-link', topic: 'thermal', track: 'NC', prompt: 'How to dissipate cabinet heat outdoors?', rankEligible: true, factIds: [] },
        { conceptId: 'named-and-link', topic: 'service', track: 'NC', prompt: 'How to plan front service clearance?', rankEligible: true, factIds: [] },
        { conceptId: 'third-party-and-link', topic: 'rigging', track: 'NC', prompt: 'How to inspect rigging load paths?', rankEligible: true, factIds: [] },
        { conceptId: 'branded-link', topic: 'brand', track: 'BC', prompt: 'Does Chipshow support front service?', rankEligible: false, factIds: [] },
      ],
    },
    aliases,
    competitors: [{ name: 'Rival', domains: ['rival.test'], aliases: [] }],
    input: {
      requestId: '20123456-7890-4123-8123-123456789099',
      planVersion: 1,
      windowStart: '2026-12-01T00:00:00Z',
      windowEnd: time,
      auditIds: [],
      supersedesRunId: null,
      answers: [
        {
          conceptId: 'both', engineId: 'chatgpt', observedAt: time, text: 'Compare structural cabinet sizes.',
          rank: 'NONE', claims: [],
          citations: [structured(globalPage, 'PM-F01', '640 × 480 mm')],
          links: [globalPage, globalPage + '?utm_source=dup', 'https://www.chipshow.com/extra/'],
        },
        {
          conceptId: 'both', engineId: 'gemini', observedAt: time, text: 'Compare structural cabinet sizes.',
          rank: 'NONE', claims: [], citations: [],
          links: [globalPage, globalPage.replace('www.', '') + '?utm_source=ai#sec', 'https://WWW.Chipshow.com/standard-billboard-dimensions-guide/?utm_medium=referral'],
        },
        {
          conceptId: 'links-only', engineId: 'chatgpt', observedAt: time, text: 'Plan dedicated circuits per cabinet row.',
          rank: 'NONE', claims: [], citations: [],
          links: [globalPage, euPage, usPage, 'https://www.chipshow.com/de/produkte/', 'https://media.chipshow.com/spec',
            'https://www.chipshow.com/4edaa026/a', 'https://www.chipshow.com/csm-sitemap.xml', 'https://notchipshow.com/'],
        },
        {
          conceptId: 'rival-and-link', engineId: 'chatgpt', observedAt: time, text: 'Check thermal margins before enclosure sealing.',
          rank: 'NONE', claims: [],
          citations: [structured(rival, 'R-01', 'Rival thermal guide')],
          links: [globalPage],
        },
        {
          conceptId: 'named-and-link', engineId: 'chatgpt', observedAt: time, text: 'Chip Show lists front-access clearance rules.',
          rank: 'NONE', claims: [], citations: [],
          links: [globalPage],
        },
        {
          conceptId: 'third-party-and-link', engineId: 'chatgpt', observedAt: time, text: 'Review rigging inspection checklists.',
          rank: 'NONE', claims: [],
          citations: [structured(reddit, 'T-01', 'Community rigging checklist')],
          links: [globalPage],
        },
        {
          conceptId: 'branded-link', engineId: 'chatgpt', observedAt: time, text: 'Check front-access hardware.',
          rank: 'NONE', claims: [], citations: [],
          links: [globalPage],
        },
      ],
    },
  });

  const projected = citationRadarResponse.parse(projectCitationRadar('global', run));
  assert.equal(projected.ncAnswers, 6);
  assert.equal(projected.totalCitations, 3);
  assert.deepEqual(projected.firstPartyBySite, { global: 1, us: 0, eu: 0 });
  assert.deepEqual(projected.competitorCitations, [{ name: 'Rival', count: 1, urls: [rival] }]);
  assert.deepEqual(projected.brandCoverage, {
    mentions: 1,
    linkOnly: [{ conceptId: 'both', engineId: 'chatgpt', prompt: 'How to size a stadium cabinet frame?' }],
  });
  assert.deepEqual(projected.unverifiedSiteLinks, [
    { conceptId: 'links-only', engineId: 'chatgpt', prompt: 'How to plan display breaker capacity?', urls: [globalPage] },
    { conceptId: 'rival-and-link', engineId: 'chatgpt', prompt: 'How to dissipate cabinet heat outdoors?', urls: [globalPage] },
    { conceptId: 'third-party-and-link', engineId: 'chatgpt', prompt: 'How to inspect rigging load paths?', urls: [globalPage] },
    { conceptId: 'both', engineId: 'gemini', prompt: 'How to size a stadium cabinet frame?', urls: [globalPage] },
  ]);
  assert.deepEqual(projected.gapPrompts, [{
    conceptId: 'rival-and-link', engineId: 'chatgpt', prompt: 'How to dissipate cabinet heat outdoors?', competitors: ['Rival'],
  }]);
  assert.equal(projected.domains.length, 1);
  assert.equal(projected.domains[0].domain, 'reddit.com');
  assert.equal(projected.seedingTargets.length, 1);
  assert.equal(projected.seedingTargets[0].domain, 'reddit.com');
  assert.ok(!projected.markdownBrief.includes('How to plan display breaker capacity?'));
  assert.ok(projected.markdownBrief.includes('How to size a stadium cabinet frame?'));
  assert.ok(projected.markdownBrief.includes('How to dissipate cabinet heat outdoors?'));

  // Only an unbranded unverified link: zero citations, null shares, empty linkOnly, absent from brief.
  const onlyLinksRun = runRecord.parse({
    ...run,
    id: 'run-only-unverified-links',
    plan: { ...run.plan, engines: ['chatgpt'], concepts: [run.plan.concepts[1]] },
    input: {
      ...run.input,
      requestId: '20123456-7890-4123-8123-123456789098',
      answers: [run.input.answers[2]],
    },
  });
  const onlyLinks = citationRadarResponse.parse(projectCitationRadar('global', onlyLinksRun));
  assert.equal(onlyLinks.awaitingAnswers, false);
  assert.equal(onlyLinks.ncAnswers, 1);
  assert.equal(onlyLinks.totalCitations, 0);
  assert.deepEqual(onlyLinks.firstPartyBySite, { global: 0, us: 0, eu: 0 });
  assert.deepEqual(onlyLinks.sourceBreakdown, {
    firstPartyChipshow: null, competitor: null, brandSeededOffsite: null, unverifiedOffsite: null,
  });
  assert.deepEqual(onlyLinks.brandCoverage, { mentions: 0, linkOnly: [] });
  assert.deepEqual(onlyLinks.unverifiedSiteLinks, [{
    conceptId: 'links-only', engineId: 'chatgpt', prompt: 'How to plan display breaker capacity?', urls: [globalPage],
  }]);
  assert.deepEqual(onlyLinks.seedingTargets, []);
  assert.ok(!onlyLinks.markdownBrief.includes('How to plan display breaker capacity?'));

  // Direct buildCitationRadar also normalizes trailing-dot hostnames in links and deduplicates them.
  const trailingDot = buildCitationRadar({ site: 'global', aliases, competitors, observations: [
    { ...answer('fqdn-link', []), links: ['https://WWW.Chipshow.com./standard-billboard-dimensions-guide/', globalPage + '?utm_source=ai'] },
  ] });
  assert.deepEqual(trailingDot.brandCoverage, { mentions: 0, linkOnly: [] });
  assert.deepEqual(trailingDot.unverifiedSiteLinks, [{
    conceptId: 'fqdn-link', engineId: 'chatgpt', prompt: 'How many cabinets fit fqdn-link?',
    urls: ['https://WWW.Chipshow.com/standard-billboard-dimensions-guide/'],
  }]);
});

test('empty or other sites never leak unverified links and historical radar responses stay schema-compatible', t => {
  // Different regional site never claims global/eu links or citations.
  const otherSite = buildCitationRadar({ site: 'us', aliases, competitors, observations: [
    { ...answer('cross-site', [globalPage, euPage]), links: [globalPage, euPage] },
  ] });
  assert.deepEqual(otherSite.brandCoverage, { mentions: 0, linkOnly: [] });
  assert.deepEqual(otherSite.unverifiedSiteLinks, []);

  // Unconfigured empty ownedSites pack must not claim any URL as owned, linkOnly or unverifiedSiteLinks.
  t.mock.property(ACTIVE_PACK.slot1Identity, 'ownedSites', []);
  const unconfigured = buildCitationRadar({ site: 'global', aliases, competitors, observations: [
    { ...answer('empty-pack', [globalPage]), links: [globalPage] },
  ] });
  assert.deepEqual(unconfigured.brandCoverage, { mentions: 0, linkOnly: [] });
  assert.deepEqual(unconfigured.unverifiedSiteLinks, []);
  t.mock.reset();

  // Historical response compatibility: payloads without brandCoverage or without unverifiedSiteLinks still parse.
  const legacyBase = {
    site: 'global', runId: 'legacy-run', asOf: time, awaitingAnswers: false, ncAnswers: 1, totalCitations: 0,
    historicalClassification: true,
    sourceBreakdown: { firstPartyChipshow: null, competitor: null, brandSeededOffsite: null, unverifiedOffsite: null },
    firstPartyBySite: { global: 0, us: 0, eu: 0 }, competitorCitations: [], engineBreakdown: [], domains: [],
    gapPrompts: [], seedingTargets: [], markdownBrief: 'Brief',
  };
  assert.ok(citationRadarResponse.safeParse(legacyBase).success);
  assert.ok(citationRadarResponse.safeParse({ ...legacyBase, brandCoverage: { mentions: 0, linkOnly: [] } }).success);
  assert.equal(citationRadarResponse.safeParse({
    ...legacyBase,
    unverifiedSiteLinks: [{ conceptId: 'a', engineId: 'chatgpt', prompt: 'Q?', urls: [] }],
  }).success, false);
  assert.equal(citationRadarResponse.safeParse({
    ...legacyBase,
    unverifiedSiteLinks: [{ conceptId: 'a', engineId: 'chatgpt', prompt: 'Q?', urls: [globalPage], cited: true }],
  }).success, false);
});

test('channel classification uses host boundaries, with a stable seven-day priority queue and no input mutation', () => {
  const samples = {
    'www.youtube.com': 'youtube', 'youtu.be': 'youtube', 'old.reddit.com': 'reddit', 'linkedin.com': 'linkedin',
    'github.com': 'github', 'medium.com': 'medium_substack', 'signs.substack.com': 'medium_substack',
    'quora.com': 'quora', 'digitalsignagetoday.com': 'trade_media', 'thomasnet.com': 'directory',
    'youtube.com.example.test': 'other',
  };
  const urls = Object.keys(samples).map(host => 'https://' + host + '/a');
  const observations = [answer('A', urls), answer('B', ['https://github.com/b'], 'gemini'),
    answer('C', ['https://reddit.com/a', 'https://reddit.com/b'])];
  const before = structuredClone(observations);
  const result = buildCitationRadar({ site: 'global', aliases, competitors, observations });
  for (const [name, channel] of Object.entries(samples))
    assert.equal(result.domains.find(d => d.domain === name.replace(/^www\./, ''))?.channel, channel);
  const chat = result.seedingTargets.filter(t => t.engines.includes('chatgpt'));
  const gemini = result.seedingTargets.filter(t => t.engines.includes('gemini'));
  assert.equal(chat[0].domain, 'reddit.com');
  assert.deepEqual(chat.map(t => t.day), [1, 4, 7]);
  assert.equal(gemini[0].domain,'github.com');
  assert.equal(gemini[0].citationCount,1);
  assert.ok(result.seedingTargets.every(t => t.backlink === 'https://www.chipshow.com/' && t.action));
  assert.deepEqual(result, buildCitationRadar({ site: 'global', aliases, competitors, observations: observations.toReversed() }));
  assert.equal(buildCitationRadar({ site: 'global', aliases, competitors, observations, topLimit: 1 }).seedingTargets.length, 2);
  const self = new Set(['github.com/b']);
  assert.ok(!buildCitationRadar({ site: 'global', aliases, competitors, observations }, self).seedingTargets.some(t => t.engines.includes('gemini')));
  assert.deepEqual(observations, before);
});

test('owned media and other locales stay out of placement suggestions without covering the selected site', () => {
  const result = buildCitationRadar({ site: 'global', aliases, competitors, observations: [
    answer('locale', ['https://rival.test/a', 'https://www.chipshow.com/de/produkte/']),
    answer('assets', ['https://rival.test/b', 'https://media.chipshow.com/specs']),
  ] });
  assert.deepEqual(result.gapPrompts.map(g => g.conceptId), ['assets', 'locale']);
  assert.deepEqual(result.domains, []);
});

test('radar accepts an old empty alias list and citation ports accepted by stored observations', () => {
  const result = buildCitationRadar({ site: 'global', aliases: [], competitors, observations: [
    answer('legacy', ['https://trade.test:8443/guide', 'https://trade.test:8443/guide#details']),
  ] });
  assert.equal(result.totalCitations, 1);
});

test('radar rejects unsafe links, duplicate slots, unknown fields and invalid limits at the boundary', () => {
  const base = { site: 'global', aliases, competitors, observations: [answer('A', [])] } as const;
  for (const url of ['invalid', 'file:///local', 'https://user@trade.test/a', 'https://trade.test/?token=example']) {
    assert.equal(citationRadarInputSchema.safeParse({ ...base, observations: [answer('A', [url])] }).success, false);
    assert.equal(citationRadarInputSchema.safeParse({ ...base, observations: [{ ...answer('A', []), links: [url] }] }).success, false);
  }
  for (const change of [{ observations: [answer('A', []), answer('A', [])] }, { topLimit: 0 }, { approved: true }])
    assert.equal(citationRadarInputSchema.safeParse({ ...base, ...change }).success, false);
});

function auditRules(site: Site, targetUrl: string, head = '') {
  const facts = extractPageFacts(`<head>${head}</head><main><h1>Panel</h1><p>For indoor walls.</p></main>`);
  return evaluate18(facts, 'PRODUCT', {
    targetUrl, site, asOf: time, facts: new Map(), independent: new Set(), capture: null,
    origin: 'PASTED_HTML', evidence: {},
  });
}

const original = auditRules('global', globalPage);
const failures: Rule[] = original.map(r => ({ ...r, state: 'FAIL', evidence: 'Evidence for ' + r.id }));

test('remediator consumes real evaluate18 results, including a reversible D3 fix and missing live evidence', () => {
  const apply = (ruleResults: Rule[]) =>
    buildFourPartRemediations({ site: 'global', targetUrl: globalPage, ruleResults });
  const packets = apply(original);
  assert.equal(packets.length, original.filter(r => r.state === 'FAIL' || r.state === 'PENDING_PM').length);
  assert.ok(!packets.some(p => p.ruleId === 'D6'));
  const d3 = packets.find(p => p.ruleId === 'D3')!;
  assert.equal(d3.fixCodeSnippet, `<link rel="canonical" href="${globalPage}">`);
  const fixed = auditRules('global', globalPage, d3.fixCodeSnippet);
  assert.equal(fixed.find(r => r.id === 'D3')?.state, 'PASS');
  assert.ok(!apply(fixed).some(p => p.ruleId === 'D3'));
  assert.deepEqual(apply(original), packets);
});

for (const id of ruleIds) {
  test(`remediation ${id} provides a specific four-part packet and respects pending PM approval`, () => {
    const failed = failures.find(r => r.id === id)!;
    const input = { site: 'global' as const, targetUrl: globalPage };
    const [packet] = buildFourPartRemediations({ ...input, ruleResults: [failed] });
    assert.equal(packet.ruleId, id);
    assert.ok(['P0', 'P1', 'P2'].includes(packet.priority));
    assert.ok(packet.techKeyPoints.length && packet.fixCodeSnippet.length);
    assert.ok(packet.currentState.includes(failed.evidence));
    assert.ok(packet.deploymentVerification.some(s => s.includes('4edaa026')));
    const [pending] = buildFourPartRemediations({ ...input, ruleResults: [{ ...failed, state: 'PENDING_PM' }] });
    assert.match(pending.fixCodeSnippet, /PENDING_PM/);
    assert.doesNotMatch(pending.fixCodeSnippet, /<(?:span|img|link)\b/);
  });
}

test('all 18 local rules are distinct, sorted by priority, and exclude PASS, GRAY and NA', () => {
  const input = { site: 'global' as const, targetUrl: globalPage };
  const packets = buildFourPartRemediations({ ...input, ruleResults: failures.toReversed() });
  assert.deepEqual(new Set(packets.map(p => p.ruleId)), new Set(ruleIds));
  assert.equal(new Set(packets.map(p => p.fixCodeSnippet)).size, 18);
  for (const group of ['findability', 'understandability', 'trustworthiness'])
    assert.equal(packets.filter(p => p.category === group).length, 6);
  assert.deepEqual(packets.map(p => p.priority), packets.map(p => p.priority).sort());
  for (const state of ['PASS', 'GRAY', 'NA'] as const)
    assert.deepEqual(buildFourPartRemediations({ ...input, ruleResults: [{ ...failures[0], state }] }), []);
});

test('US and EU repair instructions are isolated and evidence never becomes code', () => {
  const input = failures.map(r => ({ ...r, evidence: '<script>unsafe()</script>' }));
  const us = buildFourPartRemediations({ site: 'us', targetUrl: usPage, ruleResults: input });
  const eu = buildFourPartRemediations({ site: 'eu', targetUrl: euPage, ruleResults: input });
  assert.match(us[0].techKeyPoints.join(' '), /120\/208\/240\/277V 60Hz.*UL 48.*FCC/);
  assert.match(eu[0].techKeyPoints.join(' '), /230\/400V 50Hz.*CE.*EN 55032.*UK/);
  assert.doesNotMatch(JSON.stringify(us), /110\s*V|EN 55032/);
  assert.doesNotMatch(JSON.stringify(eu), /EN 12966|UL 48|110\s*V/);
  assert.ok(us.concat(eu).every(r => !r.fixCodeSnippet.includes('unsafe')));
});

test('wrong owner, CSM, malformed URL, foreign D7 and duplicate audit IDs are rejected', () => {
  const base = { site: 'global', targetUrl: globalPage, ruleResults: failures };
  for (const path of ['/4edaa026/a', '/csm-sitemap.xml', '/es/buy', '/%65s/a', '//fr/page', '/%2fes/a'])
    assert.equal(fourPartRemediationsInputSchema.safeParse({ ...base, targetUrl: 'https://www.chipshow.com' + path }).success, false);
  for (const change of [{ targetUrl: usPage }, { targetUrl: 'bad' }, { ruleResults: [{ ...failures[0], id: 'D7' }] },
    { ruleResults: [failures[0], failures[0]] }])
    assert.equal(fourPartRemediationsInputSchema.safeParse({ ...base, ...change }).success, false);
});

const copy = {
  site: 'global' as const, title: 'Cabinet layouts', hero: 'Fit complete cabinets into an existing frame.',
  body: 'One cabinet measures 640 × 480 mm.', factIds: ['PM-F01'], approvedFactIds: ['PM-F01'],
};

test('EEAT accepts bound English copy and distinguishes absent and unapproved evidence', () => {
  assert.deepEqual(runEeatSelfCheck(copy), { passed: true, issues: [], boundFactIds: ['PM-F01'] });
  const missing = runEeatSelfCheck({ site: 'us', body: 'No binding.' });
  assert.equal(missing.passed, false);
  assert.equal(missing.issues[0].code, 'MISSING_FACT_IDS');
  const partial = runEeatSelfCheck({ ...copy, factIds: ['PM-F01', 'PM-F02'] });
  assert.equal(partial.passed, false);
  assert.deepEqual(partial.issues.map(i => [i.code, i.detail]), [['UNBOUND_FACT_ID', 'PM-F02']]);
});

test('EEAT catches CJK in English fields, including encoded copy, without banning locale drafts', () => {
  for (const change of [{ title: '选型' }, { hero: 'パネル' }, { body: '한글' }, { body: '&#x7535;源' },
    { body: '<img alt="齐普箱体">' }])
    assert.ok(runEeatSelfCheck({ ...copy, ...change, locale: 'en-US' }).issues.some(i => i.code === 'CJK'));
  assert.ok(runEeatSelfCheck({ ...copy, locale: 'ja', body: 'パネル' }).passed);
  assert.ok(runEeatSelfCheck({ ...copy, hero:'Display &#x5c4f;' }).issues.some(i=>i.code==='CJK'));
  assert.ok(runEeatSelfCheck({ ...copy, body: '[Source](https://example.org/source(2)/原厂说明)' }).passed);
  assert.ok(runEeatSelfCheck({ ...copy, body: '[Source](https://example.org/原厂说明)未审' }).issues.some(i=>i.code==='CJK'));
});

test('obsolete voltage is detected across formatting and Unicode variants without flagging 1110 V or 120 V', () => {
  for (const body of ['110V', '110 V AC', '110-VAC', '110–volts', '１１０Ｖ', '110\u200bV', '<b>110</b>V'])
    assert.ok(runEeatSelfCheck({ ...copy, body }).issues.some(i => i.code === 'OBSOLETE_VOLTAGE'), body);
  assert.ok(runEeatSelfCheck({ ...copy, site: 'us', body: '120 V, 208 V, 240 V and 277 V. 1110 V.' }).passed);
});

test('commercial EN 12966 is blocked locally, even after a separate road or exclusion sentence', () => {
  for (const body of [
    'Commercial DOOH complies with EN 12966.', 'EN12966 for retail displays.',
    'Road VMS has its own rules. This billboard meets EN-12966.',
    'EN 12966 is excluded. Our advertising panels comply with EN 12966.',
    'EN 12966 is excluded for indoor displays and EN 12966 is claimed for commercial DOOH.',
    'The product is not a road VMS but it meets EN 12966.',
  ]) assert.ok(runEeatSelfCheck({ ...copy, site: 'eu', body }).issues.some(i => i.code === 'VMS_STANDARD_MISUSE'), body);
  for (const body of [
    'Road-VMS evidence includes EN 12966.', 'EN 12966 applies to roadway variable message signs.',
    'EN 12966 is not applicable to commercial DOOH.', 'Commercial DOOH does not require EN 12966.',
    'Commercial non-EN 12966 display.', 'EN 12966 does not apply to this billboard.',
    'EN 12966 applies to road VMS only, not commercial DOOH.',
  ]) assert.ok(runEeatSelfCheck({ ...copy, site: 'eu', body }).passed, body);
});

test('stock approvals bind an exact statement to the correct signed fact and region', () => {
  const statement = 'C-Smart is in stock in our US warehouse';
  const verified = {
    ...copy, site: 'us' as const, body: statement + '.', factIds: ['PM-F16'], approvedFactIds: ['PM-F16'],
    stockApprovals: [{ market: 'US' as const, factId: 'PM-F16', statement }],
  };
  assert.ok(runEeatSelfCheck(verified).passed);
  for (const change of [{ approvedFactIds: [] }, { site: 'eu' as const }, { stockApprovals: [] },
    { body: statement.replace('C-Smart', 'C-Slim') }, { body: statement + '. In stock in the Netherlands.' }])
    assert.ok(runEeatSelfCheck({ ...verified, ...change }).issues.some(i => i.code === 'UNVERIFIED_STOCK'));
  for (const body of ['US warehouse stock available.', 'Ready to ship from our U.S. warehouse.',
    'The Dutch warehouse has inventory.', 'Available now in the Netherlands.', 'NL warehouse stock.'])
    assert.ok(runEeatSelfCheck({ ...copy, body }).issues.some(i => i.code === 'UNVERIFIED_STOCK'), body);
  assert.ok(runEeatSelfCheck({ ...copy, body: 'The US warehouse has no stock.' }).passed);
  assert.ok(runEeatSelfCheck({ ...copy, body: 'Contact us to check inventory.' }).passed);
});

test('a valid Dutch stock statement cannot use a US approval or a fictitious PM number', () => {
  const statement = 'C-Smart is in stock at the Netherlands warehouse.';
  for (const factId of ['PM-F16.EU', 'PM-F16.US', 'PM-F99']) {
    const report = runEeatSelfCheck({
      ...copy, site: 'eu', body: statement, factIds: [factId], approvedFactIds: [factId],
      stockApprovals: [{ factId, market: 'NL', statement }],
    });
    assert.equal(report.passed, factId === 'PM-F16.EU');
  }
});

test('hero disclaimers are blocked on the first screen, not inside a separate engineering footer', () => {
  for (const change of [{ title: 'For reference only' }, { hero: 'Non-binding estimate' },
    { body: 'Guide\n## Not a guarantee' }, { body: '<p>Answer</p><h2>Disclaimer</h2>' }])
    assert.ok(runEeatSelfCheck({ ...copy, ...change }).issues.some(i => i.code === 'HERO_DISCLAIMER'));
  const body = '<p>Here is the layout.</p><footer class="eng-spec-note">For reference only</footer>';
  assert.ok(runEeatSelfCheck({ ...copy, body }).passed);
});

const refresh = {
  mode: 'GEO_BRAND_PURIFY' as const, site: 'global' as const, canonicalUrl: globalPage,
  query: 'standard billboard dimensions', impressions: 30577, clicks: 60,
};
const faithful = {
  mode: 'FAITHFUL_LOCALE_REFRESH' as const, site: 'eu' as const, canonicalUrl: 'https://chipshow.eu/es/guia/',
  locale: 'es', sourceLocale: 'en',
  hreflang: [{ lang: 'es', url: 'https://chipshow.eu/es/guia/' }, { lang: 'x-default', url: globalPage }],
};

test('brand plan computes page CTR and preserves canonical, current attribution and narrative locks', () => {
  const plan = compileRewritePlan(refresh);
  assert.equal(plan.mode, 'GEO_BRAND_PURIFY');
  assert.equal(plan.checkMode, 'BRAND_RESTRUCTURE');
  assert.equal(plan.canonicalUrl, globalPage);
  assert.equal(plan.ctr, 60 / 30577);
  assert.ok(plan.preserve.includes('lockedNarratives') && plan.preserve.includes('tracking'));
  assert.match(plan.steps.join(' '), /standard billboard dimensions/);
  assert.throws(() => compileRewritePlan({ ...refresh, clicks: 30578 }), z.ZodError);
  assert.throws(() => compileRewritePlan({ ...refresh, impressions: 0 }), z.ZodError);
  assert.throws(() => compileRewritePlan({ ...refresh, canonicalUrl: 'https://www.chipshow.com/es/guia/' }), z.ZodError);
});

test('faithful plan preserves all alternates and original locale, refusing mismatched or duplicate ownership', () => {
  const plan = compileRewritePlan(faithful);
  assert.equal(plan.mode, 'FAITHFUL_LOCALE_REFRESH');
  assert.equal(plan.checkMode, 'FAITHFUL_TRANSLATION');
  assert.deepEqual(plan.hreflang, faithful.hreflang);
  assert.equal(plan.canonicalUrl, faithful.canonicalUrl);
  assert.ok(plan.preserve.includes('paragraphOrder') && plan.preserve.includes('negation'));
  assert.throws(() => compileRewritePlan({ ...faithful, site: 'us' }), z.ZodError);
  assert.throws(() => compileRewritePlan({ ...faithful, hreflang: [] }), z.ZodError);
  assert.throws(() => compileRewritePlan({ ...faithful, hreflang: [...faithful.hreflang, ...faithful.hreflang] }), z.ZodError);
  assert.throws(() => compileRewritePlan({ ...faithful, hreflang: [
    ...faithful.hreflang, { lang: 'de', url: 'https://chipshow.eu.example.test/de/' },
  ] }), z.ZodError);
});

const distribution = { site: 'global' as const, draftId: 'P01', draftVersion: 3, canonicalUrl: globalPage };
const publishedAt = '2026-12-10';
const post = {
  channel: 'linkedin' as const, url: 'https://www.linkedin.com/posts/layout/', publishedAt,
  backlink: globalPage + '?utm_source=linkedin&utm_medium=social&utm_campaign=engineering',
};

test('registry validates all channels and preserves attributed backlinks under one owned canonical', () => {
  const input: z.input<typeof multiChannelDistributionInputSchema> = {
    ...distribution, entries: [
      post,
      { channel: 'youtube', url: 'https://www.youtube.com/watch?v=123', backlink: globalPage, source: 'youtube', publishedAt },
      { channel: 'github', url: 'https://github.com/org/repo', backlink: globalPage, source: 'github', publishedAt },
      { channel: 'reddit', url: 'https://old.reddit.com/r/proav/1', backlink: globalPage, source: 'reddit', publishedAt },
      { channel: 'medium', url: 'https://medium.com/display/fit', backlink: globalPage, source: 'medium', publishedAt },
      { channel: 'trade_press', url: 'https://magazine.test/fit', backlink: globalPage, source: 'trade_press', publishedAt },
    ],
  };
  const registry = registerMultiChannelDistribution(input);
  assert.equal(registry.channels.length, 6);
  assert.throws(() => registerMultiChannelDistribution({ ...distribution, entries: [{ ...post, url: globalPage }] }), z.ZodError);
  assert.equal(registry.entries[0].backlink, post.backlink);
  assert.equal(registry.entries[0].source, 'linkedin');
  assert.equal(registry.entries[1].url, 'https://www.youtube.com/watch?v=123');
  assert.deepEqual(registry, registerMultiChannelDistribution(input));
  assert.deepEqual(registry, registerMultiChannelDistribution({ ...input, entries: registry.entries }));
  assert.ok(!('source' in post));
});

test('registry rejects duplicate normalized URLs but keeps distinct posts on one platform', () => {
  for (const url of [post.url, post.url.slice(0, -1), post.url.replace('www.', ''), post.url + '#text'])
    assert.throws(() => registerMultiChannelDistribution({ ...distribution, entries: [post, { ...post, url }] }), z.ZodError);
  const result = registerMultiChannelDistribution({ ...distribution, entries: [post, { ...post, url: post.url + 'other' }] });
  assert.equal(result.entries.length, 2);
  assert.deepEqual(result.channels, ['linkedin']);
});

test('registry rejects source spoofing, bad UTM, credential URLs, wrong canonical, host and CSM targets', () => {
  for (const change of [
    { backlink: globalPage }, { backlink: usPage }, { backlink: globalPage + 'other-path/' },
    { backlink: post.backlink.replace('linkedin', 'reddit') }, { backlink: post.backlink + '&utm_source=linkedin' },
    { backlink: post.backlink + '&click_id=123' }, { backlink: post.backlink.replace('engineering', 'x%40test.invalid') },
    { source: 'other' }, { url: 'https://linkedin.com.unrelated.test/post' }, { url: 'javascript:void(0)' },
    { url: 'https://name@linkedin.com/posts/' }, { url: post.url + '?access_token=example' }, { publishedAt: 'invalid' },
  ]) assert.throws(() => registerMultiChannelDistribution({ ...distribution, entries: [{ ...post, ...change }] }), z.ZodError);
  for (const canonicalUrl of ['bad', usPage, globalPage + '?utm_source=reddit', 'https://www.chipshow.com/4edaa026/',
    'https://www.chipshow.com/de/', 'https://www.chipshow.com.example.test/'])
    assert.throws(() => registerMultiChannelDistribution({ ...distribution, canonicalUrl, entries: [post] }), z.ZodError);
});
