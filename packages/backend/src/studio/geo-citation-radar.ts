import { z } from 'zod';
import { chipshowSiteForHostname, packBacklink } from '@aihot/contracts/chipshow-sites';
import { mentions } from './geo-flows-engine.ts';
import { belongsToSite, geoPlan, geoSite, observation, runRecord } from '@aihot/contracts/geo-v4';
import { citationHost, geoPageKey } from '@aihot/contracts/geo-url';

const domain = z.string().trim().transform(citationHost).pipe(z.hostname());
const matches = (name: string, root: string) => name === root || name.endsWith('.' + root);
const concept = geoPlan.shape.concepts.element;
const reference = observation.shape.citations.unwrap().element;
const citationUrl = z.string().trim()
  .transform(raw => raw.replace(/^(https?:\/\/[\w.-]+)\.(?=[\/:?#]|$)/i, '$1'))
  .pipe(reference.shape.url);
const citation = reference.partial({ factId: true, quote: true }).extend({ url: citationUrl });

// Join the plan's question and track to each answer. A raw link is not a verified fact.
export const citationRadarInputSchema = z.strictObject({
  site: geoSite,
  aliases: runRecord.shape.aliases,
  observations: z.array(observation.extend({
    prompt: concept.shape.prompt,
    track: concept.shape.track,
    citations: z.array(citation).max(80),
    links: z.array(citationUrl).max(80).optional(),
  })).max(1200).refine(rows => new Set(rows.map(r => r.engineId + '\0' + r.conceptId)).size === rows.length,
    'Each concept and engine can occur only once per run'),
  competitors: z.array(z.strictObject({
    name: z.string().trim().min(1).max(120),
    domains: z.array(domain).max(12),
    aliases: z.array(z.string().trim().min(1)).max(20).optional(),
  })).max(30),
  ownedDomains: z.array(domain).max(64).default([]),
  topLimit: z.int().min(1).max(3).default(3),
});

const channels = [
  ['youtube', ['youtube.com', 'youtu.be'], 'Publish an engineering walkthrough with chapters and a full transcript.'],
  ['reddit', ['reddit.com', 'redd.it'], 'Disclose affiliation and answer the troubleshooting question with test conditions.'],
  ['linkedin', ['linkedin.com'], 'Publish an attributed engineering case with a reproducible example.'],
  ['github', ['github.com', 'github.io'], 'Share a documented calculator with inputs, tests and a license.'],
  ['medium_substack', ['medium.com', 'substack.com'], 'Write a worked buyer example with assumptions and sources.'],
  ['quora', ['quora.com'], 'Answer the specific buyer question and disclose the source.'],
  ['trade_media', ['digitalsignagetoday.com', 'sixteen-nine.net', 'ravepubs.com', 'commercialintegrator.com',
    'avixa.org', 'avnetwork.com', 'ledinside.com', 'ledsmagazine.com', 'signsofthetimes.com', 'displaydaily.com'],
    'Pitch a verified engineering case to the editor.'],
  ['directory', ['thomasnet.com', 'globalsources.com', 'alibaba.com', 'made-in-china.com', 'clutch.co', 'europages.com'],
    'Verify the listing owner and correct the product evidence.'],
] as const;

export function seedingChannelFor(hostname: string) {
  const name = citationHost(hostname);
  const match = channels.find(([, roots]) => roots.some(root => matches(name, root)));
  if (match) return { channel: match[0], action: match[2] };
  return { channel: 'other' as const, action: 'Review the publisher and submission policy before proposing a placement.' };
}

type Edge = z.infer<typeof citation> & { answerExcerpt: string; conceptId: string; engineId: string; prompt: string; position: number };
type ObservationKey = Pick<Edge, 'conceptId' | 'engineId' | 'prompt'>;
type Gap = ObservationKey & { competitors: string[] };
type UnverifiedSiteLink = ObservationKey & { urls: string[] };

export function buildCitationRadar(input: z.input<typeof citationRadarInputSchema>, seeded: ReadonlySet<string> = new Set()) {
  const { site, observations, aliases, competitors, ownedDomains, topLimit } = citationRadarInputSchema.parse(input);
  const references: (Edge & { domain: string; owner?: z.infer<typeof geoSite>; rival?: string })[] = [];
  const byDomain = new Map<string, Edge[]>();
  const gapPrompts: Gap[] = [];
  const brandCoverage: { mentions: number; linkOnly: ObservationKey[] } = { mentions: 0, linkOnly: [] };
  const unverifiedSiteLinks: UnverifiedSiteLink[] = [];
  const nc = observations.filter(r => r.track === 'NC')
    .sort((a, b) => a.engineId.localeCompare(b.engineId, 'en') || a.conceptId.localeCompare(b.conceptId, 'en'));

  for (const { conceptId, prompt, engineId, text, citations, links } of nc) {
    const seen = new Set<string>();
    const rivals = new Set<string>();
    const named = mentions({ text }, aliases);
    let citedHere = false;
    for (const [index, ref] of citations.entries()) {
      const key = geoPageKey(ref.url);
      if (seen.has(key)) continue;
      seen.add(key);
      const name = citationHost(new URL(ref.url).hostname);
      const owner = chipshowSiteForHostname(name)?.geoKey;
      const own = owner || ownedDomains.some(root => matches(name, root));
      const rival = own ? undefined : competitors.find(c => c.domains.some(root => matches(name, root)));
      const edge = { ...ref, conceptId, prompt, engineId, position: index + 1, answerExcerpt: text.slice(0, 360) };
      references.push({ ...edge, domain: name, owner, rival: rival?.name });
      if (own) {
        if (owner === site && belongsToSite(ref.url, site)) citedHere = true;
        continue;
      }
      if (rival) {
        rivals.add(rival.name);
        continue;
      }
      const edges = byDomain.get(name) ?? [];
      edges.push(edge);
      byDomain.set(name, edges);
    }

    const siteLinks: string[] = [];
    const seenLinks = new Set<string>();
    for (const raw of links ?? []) {
      if (!belongsToSite(raw, site)) continue;
      const key = geoPageKey(raw);
      if (seenLinks.has(key)) continue;
      seenLinks.add(key);
      siteLinks.push(raw);
    }

    // Only a visible name earns a mention. Structured citations and raw answers.links stay separate.
    if (named) brandCoverage.mentions++;
    else if (citedHere) brandCoverage.linkOnly.push({ conceptId, prompt, engineId });
    else if (siteLinks.length) unverifiedSiteLinks.push({ conceptId, prompt, engineId, urls: siteLinks });
    if (!named && !citedHere && rivals.size) gapPrompts.push({ conceptId, prompt, engineId, competitors: [...rivals].sort() });
  }

  // The denominator includes all NC citations, even though owned and rival sites are not placement targets.
  const totalCitations = references.length;
  const domains = Array.from(byDomain, ([domain, citations]) => {
    const engines = [...new Set(citations.map(c => c.engineId))];
    return {
      domain, ...seedingChannelFor(domain),
      citationCount: citations.length, share: citations.length / totalCitations,
      engines, engineCount: engines.length, promptCount: new Set(citations.map(c => c.conceptId)).size, citations,
    };
  }).sort((a, b) => b.citationCount - a.citationCount || b.engineCount - a.engineCount ||
    b.promptCount - a.promptCount || a.domain.localeCompare(b.domain, 'en'));

  const eligible = references.filter(r => !r.owner && !r.rival && byDomain.has(r.domain) &&
    !seeded.has(geoPageKey(r.url)));
  const backlink = packBacklink;
  const seedingTargets = !backlink ? [] : [...Map.groupBy(eligible, r => r.engineId)].flatMap(([engineId, refs]) => {
    const targets = Array.from(Map.groupBy(refs, r => r.domain), ([domain, rows]) => ({
      domain, citationCount: rows.length, questions: new Set(rows.map(e => e.conceptId)).size,
      quotes: rows.filter(e => e.factId && e.quote).length,
    })).sort((a,b) => b.citationCount - a.citationCount || b.questions - a.questions ||
      b.quotes - a.quotes || a.domain.localeCompare(b.domain,'en'));
    return targets.slice(0, topLimit).map(({domain, citationCount}, i) => ({
      rank: i + 1, day: 1 + i * 3, domain, ...seedingChannelFor(domain), citationCount,
      engines: [engineId], backlink,
    }));
  });
  return {
    site, ncAnswers: nc.length, totalCitations, brandCoverage, unverifiedSiteLinks,
    domains, gapPrompts, seedingTargets, references,
  };
}
