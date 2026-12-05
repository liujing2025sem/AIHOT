import { z } from 'zod';

const graph = z.object({
  '@context':z.literal('https://schema.org'),
  '@graph':z.array(z.looseObject({'@type':z.unknown()})),
});
const faqNode = z.object({mainEntity:z.array(z.object({
  name:z.string(), acceptedAnswer:z.object({text:z.string()}),
}))});

export function publicBody(markdown: string) {
  const start = '<!-- PUBLISHABLE_ARTICLE_START -->';
  const end = '<!-- PUBLISHABLE_ARTICLE_END -->';
  return (markdown.includes(start) ? markdown.split(start)[1].split(end)[0] : markdown).trim();
}

export function extractSchema(markdown:string, sidecarJson?:string): unknown {
  if (sidecarJson !== undefined) return JSON.parse(sidecarJson)?.json_ld;
  const match = markdown.match(/```json\s*(\{[\s\S]*?"@context"\s*:\s*"https:\/\/schema\.org"[\s\S]*?\})\s*```/);
  return match && JSON.parse(match[1]);
}

export function visibleFaqs(body: string) {
  const section = body.split(/^## Frequently Asked Questions[^\n]*$/m)[1]?.split(/^## /m)[0] ?? '';
  const pairs = /\*\*\d+\.\s*([^\n]+?)\*\*\s*\n+([^\n][\s\S]*?)(?=\n\*\*\d+\.|\s*$)/g;
  return [...section.matchAll(pairs)].map(m => ({
    q:m[1].replaceAll('`','').trim(), a:m[2].replaceAll('`','').replace(/\s+/g,' ').trim(),
  }));
}

export function schemaFailures(parsed:unknown, body:string, expected:number): string[] {
  const result = graph.safeParse(parsed);
  if (!result.success) return ['JSON_LD'];
  const nodes = result.data['@graph'];
  const faqPages = nodes.filter(n => n['@type'] === 'FAQPage');
  const faq = faqNode.safeParse(faqPages[0]);
  if (!nodes.some(n => n['@type'] === 'TechArticle') || faqPages.length !== 1 || !faq.success) return ['JSON_LD'];
  const errors:string[] = [];
  if (/"(?:offers|aggregateRating|review)"\s*:/.test(JSON.stringify(parsed))) errors.push('RICH_FIELDS');
  const pairs = visibleFaqs(body);
  if (expected < 1 || pairs.length !== expected || pairs.length !== faq.data.mainEntity.length
    || !pairs.every((b,i) => b.q === faq.data.mainEntity[i].name.trim()
      && b.a === faq.data.mainEntity[i].acceptedAnswer.text.replace(/\s+/g,' ').trim())) errors.push('FAQ_PARITY');
  return errors;
}
