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

const uploadDate = z.union([z.iso.datetime({ offset: true }), z.iso.datetime({ offset: true, precision: -1 })])
  .refine(s => Number.isFinite(Date.parse(s)));
const duration = z.string().regex(/^P(?=.*[1-9])(?=\d|T\d)(?:\d+D)?(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+S)?)?$/);
const license = z.string().regex(/^https:\/\/[^/\s\\]+(?:[/?#][^\s\\]*)?$/i).refine(raw => {
  const url = URL.parse(raw);
  return url !== null && !url.username && !url.password;
});
const imageRights = z.object({ license, acquireLicensePage: license, copyrightNotice: z.string().trim().min(1) });

// Walk untrusted JSON iteratively, including arrays, embedded entities and independent graphs.
export function* richResultNodes(root: unknown, fields?: string[]) {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (typeof node === 'string') fields?.push(node);
    if (!node || typeof node !== 'object') continue;
    for (const child of Object.values(node)) stack.push(child);
    if (!('@type' in node)) continue;
    const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
    const has = (type: string) => types.includes(type) || types.includes('https://schema.org/' + type);
    const video = has('VideoObject');
    const id = '@id' in node && typeof node['@id'] === 'string' ? node['@id'] : '';
    yield {
      id, video,
      datasetLicense: has('Dataset') && !('license' in node && license.safeParse(node.license).success),
      videoDate: video && !('uploadDate' in node && uploadDate.safeParse(node.uploadDate).success),
      videoDuration: video && !('duration' in node && duration.safeParse(node.duration).success),
      imageLicense: has('ImageObject') && !imageRights.safeParse(node).success,
    };
  }
}

export function schemaFailures(parsed:unknown, body:string, expected:number): string[] {
  const rich = new Set<string>();
  for (const node of richResultNodes(parsed)) {
    if (node.datasetLicense) rich.add('DATASET_LICENSE');
    if (node.videoDate || node.videoDuration) rich.add('VIDEO_SCHEMA');
    if (node.imageLicense) rich.add('IMAGE_LICENSE');
  }
  const result = graph.safeParse(parsed);
  if (!result.success) return ['JSON_LD', ...rich];
  const nodes = result.data['@graph'];
  const faqPages = nodes.filter(n => n['@type'] === 'FAQPage');
  const faq = faqNode.safeParse(faqPages[0]);
  if (!nodes.some(n => n['@type'] === 'TechArticle') || faqPages.length !== 1 || !faq.success) return ['JSON_LD', ...rich];
  const errors = [...rich];
  if (/"(?:offers|aggregateRating|review)"\s*:/.test(JSON.stringify(parsed))) errors.push('RICH_FIELDS');
  const pairs = visibleFaqs(body);
  if (expected < 1 || pairs.length !== expected || pairs.length !== faq.data.mainEntity.length
    || !pairs.every((b,i) => b.q === faq.data.mainEntity[i].name.trim()
      && b.a === faq.data.mainEntity[i].acceptedAnswer.text.replace(/\s+/g,' ').trim())) errors.push('FAQ_PARITY');
  return errors;
}
