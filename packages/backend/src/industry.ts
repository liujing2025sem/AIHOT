// Server-only pack data. A pack with an empty crawl roster cannot seed a feed,
// use another installation's candidate directory, or inherit its research links.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { SOURCE_KINDS, SOURCE_PARTICIPATION } from '@aihot/contracts/admin';
import { ACTIVE_PACK } from '@aihot/site/pack';

const { packId, slot3Sources: { editorialSourceIds, categories, verifiedPrimarySources } } = ACTIVE_PACK;
export const hasCrawlRoster = editorialSourceIds.length > 0;
export const industryRoot = new URL('../../../packs/' + packId + '/industry/', import.meta.url);

export function industryData(name: string): unknown {
  return JSON.parse(readFileSync(new URL(name, industryRoot), 'utf8'));
}

const seed = z.strictObject({
  id: z.string().min(1), name: z.string().min(1), kind: z.enum(SOURCE_KINDS),
  config: z.record(z.string(), z.json()), tier: z.string().default('T2'),
  owner_entity_id: z.string().nullable().default(null),
  participation_mode: z.enum(SOURCE_PARTICIPATION).default('editorial'),
  interval_minutes: z.number().int().positive().default(60),
  tags: z.array(z.string()).default([]),
  site_fulltext: z.boolean().default(false), syndicate_fulltext: z.boolean().default(false),
  enabled: z.boolean().default(true),
});

export const sourceConfig = hasCrawlRoster
  ? z.object({ sources: z.array(seed) }).parse(industryData('sources.json'))
  : { sources: [] };
const configured = new Set(sourceConfig.sources.map(s => s.id));
if (configured.size !== sourceConfig.sources.length || configured.size !== editorialSourceIds.length
  || editorialSourceIds.some(id => !configured.has(id))) {
  throw Error('Source roster does not match the active pack ' + packId);
}

const group = z.enum(['company', 'field', 'genre']);
const topics = z.object({
  groups: z.array(z.object({ key: group, name: z.string(), blurb: z.string() })),
  topics: z.array(z.object({
    slug: z.string(), name: z.string(), group, definition: z.string(),
    entityId: z.string().optional(), aliases: z.array(z.string()).optional(), tags: z.array(z.string()).optional(),
  })),
});

export const topicDirectory = topics.parse(hasCrawlRoster ? industryData('topics.json') : {
  groups: [{ key: 'field', name: ACTIVE_PACK.industryLabel, blurb: ACTIVE_PACK.slot2Strategy.l0BrandSoul.positioning }],
  topics: categories.map(({ key, label, description }) => ({
    slug: key, name: label, group: 'field', tags: [label], definition: description,
  })),
});

const site = z.object({ name: z.string(), url: z.url(), terms: z.array(z.string()) });
const reference = z.object({ name: z.string(), url: z.url(), topic: z.string(), scope: z.string() });

// Primary references are individual pages, never automatic news feeds.
export const researchSites = hasCrawlRoster ? site.array().parse(industryData('research-sources.json')) : [];
export const researchPages = hasCrawlRoster ? reference.array().parse(industryData('reference-pages.json'))
  : verifiedPrimarySources.map(s => ({ name: s.publisher, url: s.url, topic: s.topic_tags.join(' '), scope: s.title }));

export function questionExamples() {
  if (hasCrawlRoster) return industryData('question-map.example.json');
  const strategy = ACTIVE_PACK.slot2Strategy;
  const questions = strategy.l1BuyerPainMap.topBuyerQuestions.map(question => ({
    question, question_en: question, roles: ['未知'], dimension: '场景', scenario: ACTIVE_PACK.industryLabel,
    keywords_en: [ACTIVE_PACK.slot4Editorial.draftPromptContextEn], active: false,
  }));
  return { questions };
}
