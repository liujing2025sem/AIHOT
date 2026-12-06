import { load } from 'cheerio';
import sanitizeHtml from 'sanitize-html';
import type { DowngradedClaim } from '@aihot/contracts/studio-interlock';
import { artifactHash, type BoundClaim } from '../geo-gate/index.ts';
import { hasMarketBasis, hygieneFailures } from '../geo-gate/hygiene.ts';
import { publicBody, schemaFailures, visibleFaqs } from '../geo-gate/schema.ts';
import type { GateConfig } from '../kb-ingest/policy.ts';
import { reviewedArticleGraph, type AdoptedFigure, type CandidateDocument } from '../studio/studio-interlock-document.ts';
import type { StudioInterlockReview } from '@aihot/contracts/studio-interlock';
import { stableJson } from '../lib/ids.ts';
import { renderReviewedBody } from '../studio/studio-reviewed-html.ts';
import { checkSiteRouting } from './three-site-routing.ts';
import { downgradeUnverifiedPhysicalClaims, hasPhysicalRetraction, isSafePhysicalInstruction, normalizePhysicalText } from './physical-claims.ts';

const faqHeading = /^## Frequently Asked Questions[^\n]*$/m;
const hedging = /for reference only|subject to actual|disclaimer|仅供参考|免责声明|具体以实际为准/i;
const warehouse = /\b(?:warehouses?|the Netherlands|NL|US|U\.S\.)\b.{0,75}\b(?:in[ -]stock|stocks|stocked|ready to ship|ships? immediately|spot stock|available (?:now|immediately))\b|\b(?:in[ -]stock|stocked|ready to ship|ships? immediately|available now)\b.{0,75}\b(?:warehouses?|the Netherlands|NL|US)\b/i;

/** Screen the actual title, paragraphs, FAQ and adopted caption independently of the proposed inventory. */
export function projectSiteCopy(doc: CandidateDocument, review: StudioInterlockReview, figures: AdoptedFigure[], claims: BoundClaim[], config: GateConfig, isVmsTopic = false) {
  const held = new Map<string, DowngradedClaim>();
  function eligible(text: string) {
    const [pending] = downgradeUnverifiedPhysicalClaims([text], claims, doc.site, config);
    if (!pending) return true;
    held.set(pending.originalText, pending);
    return false;
  }
  for (const text of review.proposedClaims) eligible(text);
  const body = publicBody(doc.markdown);
  const rawGraph = reviewedArticleGraph(doc.titleEn, doc.metaDescriptionEn, doc.url, review.faqs);
  const failures = schemaFailures(rawGraph, body, doc.expectedFaqs);
  const [article, faqSection = ''] = body.split(faqHeading);
  const remainder = faqSection.match(/^## [\s\S]+/m)?.[0];
  const rawBlocks = [article, remainder].filter(Boolean).join('\n\n').trim().split(/\n\s*\n/);
  const rawBasis = review.engineeringBasis ?? '';
  const rawFaqEntries = visibleFaqs(body);
  const boundClaimTexts = new Set(claims.map(c => normalizePhysicalText(c.text)));
  const isStructuralOrBoundBlock = (block: string) => {
    const t = block.trim();
    const norm = normalizePhysicalText(t);
    return /^#{1,6}\s/.test(t) || /^\|/.test(t) || /^\[[^\]]+\]\(https?:\/\/[^\s)]+\)$/.test(t)
      || boundClaimTexts.has(norm) || isSafePhysicalInstruction(t)
      || /\b(?:CAD\s+layout|installation\s+drawing|cabinet\s+drawing|service\s+drawing|cable\s+schedule|packing\s+list)\b/i.test(norm);
  };
  const allDocSentences = [
    ...rawBlocks.flatMap(b => b.split(/(?<=[.!?])\s+(?=[A-Z])/)),
    ...rawFaqEntries.flatMap(({q, a}) => [q, ...a.split(/(?<=[.!?])\s+(?=[A-Z])/)]),
    ...(rawBasis.trim() ? rawBasis.trim().split(/(?<=[.!?])\s+(?=[A-Z])/) : []),
  ];
  const docHasSafeSafetyRule = allDocSentences.some(isSafePhysicalInstruction);
  const unverifiedSiblingBlocks = docHasSafeSafetyRule
    ? new Set(rawBlocks.slice(1).filter(b => !isStructuralOrBoundBlock(b)))
    : new Set<string>();
  const unverifiedFaqs = docHasSafeSafetyRule
    ? rawFaqEntries.filter(({q, a}) => !boundClaimTexts.has(normalizePhysicalText(a)) && !isSafePhysicalInstruction(a)
      || hasPhysicalRetraction(q) || hasPhysicalRetraction(a))
    : [];
  const docHasRetraction = docHasSafeSafetyRule && (
    allDocSentences.some(hasPhysicalRetraction) || unverifiedSiblingBlocks.size > 0 || unverifiedFaqs.length > 0
  );
  function holdCrossSentence(text: string) {
    held.set(text, {status:'PENDING', evidenceLevel:'schematic',
      reason:'Safety instruction is paired with unverified commentary or retraction.', originalText:text});
  }
  function screenSentences(block: string) {
    if (unverifiedSiblingBlocks.has(block)) {
      holdCrossSentence(block);
      return [] as string[];
    }
    const sentences = block.split(/(?<=[.!?])\s+(?=[A-Z])/);
    if (sentences.length > 1 && sentences.some(isSafePhysicalInstruction) && !sentences.every(isSafePhysicalInstruction)) {
      holdCrossSentence(block);
      return [] as string[];
    }
    return sentences.filter(s => {
      if (docHasRetraction && (isSafePhysicalInstruction(s) || hasPhysicalRetraction(s))) {
        holdCrossSentence(s);
        return false;
      }
      return eligible(s);
    });
  }
  const safeMarkdown = rawBlocks.map(block => screenSentences(block).join(' ')).filter(Boolean).join('\n\n');
  const faqs = rawFaqEntries.filter(entry => {
    const {q, a} = entry;
    if (docHasRetraction && (unverifiedFaqs.includes(entry) || isSafePhysicalInstruction(q) || isSafePhysicalInstruction(a)
      || hasPhysicalRetraction(q) || hasPhysicalRetraction(a))) {
      holdCrossSentence(`${q} ${a}`);
      return false;
    }
    const question = eligible(q), answer = eligible(a);
    return question && answer && eligible(`${q} ${a}`);
  });
  const publicFigures = figures.map(f => {
    const label = f.media.evidenceLevel === 'schematic' ? 'Cabinet service schematic.' : 'Cabinet service photograph.';
    return {...f, alt:eligible(f.alt) && f.alt.trim() ? f.alt : label, caption:eligible(f.caption) && f.caption.trim() ? f.caption : label};
  });
  const validTitle = eligible(doc.titleEn), validDescription = eligible(doc.metaDescriptionEn);
  if (!validTitle || !validDescription) failures.push('PUBLIC_HEADLINE');
  const markdown = [safeMarkdown, '## Frequently Asked Questions', ...faqs.map(({q,a}, i) => '**'+(i+1)+'. '+q+'**\n\n'+a)].join('\n\n');
  const graph = reviewedArticleGraph(doc.titleEn, doc.metaDescriptionEn, doc.url, faqs);
  const publicClaims = claims.filter(c => eligible(c.text));
  const removedIds = new Set(claims.filter(c => !publicClaims.includes(c)).map(c => c.claim_id));
  const claimIds = review.claimIds.filter(id => !removedIds.has(id));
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
  const rawRelatedLinks = review.relatedLinks ?? [];
  const safeRelatedLinks = rawRelatedLinks.filter(l => eligible(l.label));
  if (safeRelatedLinks.length !== rawRelatedLinks.length) failures.push('RELATED_LINK_CLAIM');
  const basisSentences = rawBasis.trim() ? rawBasis.trim().split(/(?<=[.!?])\s+(?=[A-Z])/) : [];
  const safeBasisSentences = rawBasis.trim() ? screenSentences(rawBasis.trim()) : [];
  if (safeBasisSentences.length !== basisSentences.length) failures.push('ENGINEERING_BASIS');
  const basis = safeBasisSentences.join(' ');
  const surface = [doc.titleEn, doc.metaDescriptionEn, articleDom.root().text(), ...faqs.flatMap(f => [f.q,f.a]),
    ...publicFigures.flatMap(f => [f.alt,f.caption]), ...safeRelatedLinks.map(l => l.label)].join('\n');
  if (publicClaims.some(claim => !surface.includes(claim.text))) failures.push('CLAIM_TEXT');
  if (hedging.test(surface)) failures.push('COMMERCIAL_DISCLAIMER');
  if (warehouse.test(surface)) failures.push('WAREHOUSE_STOCK');
  failures.push(...hygieneFailures(surface, doc.site, {isVmsTopic}));
  if (hasMarketBasis(surface)) failures.push('ENGINEERING_BASIS_PLACEMENT');
  failures.push(...hygieneFailures(basis, doc.site, {isVmsTopic, ukProjectBasis:review.projectJurisdiction === 'UK'}));
  const project = review.projectJurisdiction;
  if ((project === 'US' || project === 'EU') && project !== doc.site)
    failures.push(...hygieneFailures(basis, project, {isVmsTopic}));
  if (warehouse.test(basis) || hedging.test(basis)) failures.push('ENGINEERING_BASIS');
  if (review.contentScope === 'GLOBAL' && doc.site !== 'GLOBAL')
    failures.push(...hygieneFailures(surface+'\n'+basis, 'GLOBAL', {isVmsTopic}));
  const articleLinks = articleDom('a[href]').toArray().map(a => articleDom(a).attr('href')!);
  const visibleUrls = (surface+'\n'+basis).match(/https?:\/\/[^\s<>"'()\]]+/gi) ?? [];
  const routes = checkSiteRouting(review, [...articleLinks,...visibleUrls]);
  failures.push(...routes.failures);
  return {routing:routes.routing, candidates:routes.candidates, candidate:{...publicDoc, inventory}, claims:publicClaims, failures, downgradedClaims:[...held.values()],
    articleHtml:articleDom.html(), faqs, graph, figures:publicFigures, relatedLinks:safeRelatedLinks,
    engineeringBasis:review.engineeringBasis === undefined ? undefined : basis};
}
