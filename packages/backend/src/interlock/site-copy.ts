import { load } from 'cheerio';
import sanitizeHtml from 'sanitize-html';
import type { DowngradedClaim } from '@aihot/contracts/studio-interlock';
import { artifactHash, type BoundClaim } from '../geo-gate/index.ts';
import { hygieneFailures } from '../geo-gate/hygiene.ts';
import { publicBody, schemaFailures, visibleFaqs } from '../geo-gate/schema.ts';
import type { GateConfig } from '../kb-ingest/policy.ts';
import { articleGraph, type AdoptedFigure, type CandidateDocument } from '../studio/studio-interlock-document.ts';
import type { StudioInterlockReview } from '@aihot/contracts/studio-interlock';
import { stableJson } from '../lib/ids.ts';
import { renderReviewedBody } from '../studio/studio-reviewed-html.ts';
import { downgradeUnverifiedPhysicalClaims } from './physical-claims.ts';

const faqHeading = /^## Frequently Asked Questions[^\n]*$/m;
const hedging = /for reference only|subject to actual|disclaimer|仅供参考|免责声明|具体以实际为准/i;
const warehouse = /\b(?:warehouses?|the Netherlands|NL|US|U\.S\.)\b.{0,75}\b(?:in[ -]stock|stocks|stocked|ready to ship|ships? immediately|spot stock|available (?:now|immediately))\b|\b(?:in[ -]stock|stocked|ready to ship|ships? immediately|available now)\b.{0,75}\b(?:warehouses?|the Netherlands|NL|US)\b/i;

/** Screen the actual title, paragraphs, FAQ and adopted caption independently of the proposed inventory. */
export function projectSiteCopy(doc: CandidateDocument, review: StudioInterlockReview, figures: AdoptedFigure[], claims: BoundClaim[], config: GateConfig) {
  const held = new Map<string, DowngradedClaim>();
  function eligible(text: string) {
    const [pending] = downgradeUnverifiedPhysicalClaims([text], claims, doc.site, config);
    if (!pending) return true;
    held.set(pending.originalText, pending);
    return false;
  }
  for (const text of review.proposedClaims) eligible(text);
  const body = publicBody(doc.markdown);
  const rawGraph = articleGraph(doc.titleEn, doc.metaDescriptionEn, doc.url, review.faqs);
  const failures = schemaFailures(rawGraph, body, doc.expectedFaqs);
  const [article, faqSection = ''] = body.split(faqHeading);
  const remainder = faqSection.match(/^## [\s\S]+/m)?.[0];
  const safeMarkdown = [article, remainder].filter(Boolean).join('\n\n').trim().split(/\n\s*\n/).map(block =>
    block.split(/(?<=[.!?])\s+(?=[A-Z])/).filter(eligible).join(' ')).filter(Boolean).join('\n\n');
  const faqs = visibleFaqs(body).filter(({q, a}) => {
    const question = eligible(q), answer = eligible(a);
    return question && answer;
  });
  const publicFigures = figures.map(f => {
    const label = f.media.evidenceLevel === 'schematic' ? 'Cabinet service schematic.' : 'Cabinet service photograph.';
    return {...f, alt:eligible(f.alt) && f.alt.trim() ? f.alt : label, caption:eligible(f.caption) && f.caption.trim() ? f.caption : label};
  });
  const validTitle = eligible(doc.titleEn), validDescription = eligible(doc.metaDescriptionEn);
  if (!validTitle || !validDescription) failures.push('PUBLIC_HEADLINE');
  const markdown = [safeMarkdown, '## Frequently Asked Questions', ...faqs.map(({q,a}, i) => '**'+(i+1)+'. '+q+'**\n\n'+a)].join('\n\n');
  const graph = articleGraph(doc.titleEn, doc.metaDescriptionEn, doc.url, faqs);
  const publicClaims = claims.filter(c => eligible(c.text));
  const removedIds = new Set(claims.filter(c => !publicClaims.includes(c)).map(c => c.claim_id));
  const claimIds = review.claimIds.filter(id => !removedIds.has(id));
  // Both the reviewed source and the outward projection are sealed by the registered release hash.
  const sidecarJson = stableJson({json_ld:graph, reviewedSourceHash:artifactHash(doc), claimIds,
    figures:publicFigures.map(({media, alt, caption}) => ({slot:media.slot, alt, caption}))});
  const publicDoc = {...doc, markdown, sidecarJson, expectedFaqs:faqs.length,
    evidence:doc.evidence.filter(e => eligible(e.claim)), structuredEvidenceRefs:doc.structuredEvidenceRefs.filter(r => eligible(r.claim ?? ''))};
  const inventory = {artifactHash:artifactHash(publicDoc), claimIds};
  const html = sanitizeHtml(renderReviewedBody(safeMarkdown), {allowedTags:['p','h2','h3','h4','ul','ol','li','strong','em','a',
    'blockquote','table','thead','tbody','tr','th','td'], allowedAttributes:{a:['href']}, allowedSchemes:['https','http'], allowProtocolRelative:false});
  const articleDom = load(html, {}, false);
  const lead = articleDom.root().children().first();
  const wordCount = lead.text().trim().split(/\s+/).length;
  if (!lead.is('p') || wordCount < 45 || wordCount > 60) failures.push('DIRECT_ANSWER');
  lead.attr('id', 'direct-answer');
  const surface = [doc.titleEn, doc.metaDescriptionEn, articleDom.root().text(), ...faqs.flatMap(f => [f.q,f.a]),
    ...publicFigures.flatMap(f => [f.alt,f.caption])].join('\n');
  if (publicClaims.some(claim => !surface.includes(claim.text))) failures.push('CLAIM_TEXT');
  if (hedging.test(surface)) failures.push('COMMERCIAL_DISCLAIMER');
  if (warehouse.test(surface)) failures.push('WAREHOUSE_STOCK');
  failures.push(...hygieneFailures(surface, doc.site));
  const canonical = new URL(doc.url);
  if (canonical.protocol !== 'https:' || canonical.search || canonical.hash || canonical.port
    || doc.site === 'GLOBAL' && /^\/[a-z]{2}(?:-[a-z]{2,8})*(?:\/|$)/i.test(canonical.pathname)) failures.push('CANONICAL_PATH');
  return {candidate:{...publicDoc, inventory}, claims:publicClaims, failures, downgradedClaims:[...held.values()],
    articleHtml:articleDom.html(), faqs, graph, figures:publicFigures};
}
