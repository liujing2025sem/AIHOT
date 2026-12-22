import { load } from 'cheerio';
import sanitizeHtml from 'sanitize-html';
import type { DowngradedClaim } from '@aihot/contracts/studio-interlock';
import { artifactHash, type BoundClaim } from '../geo-gate/index.ts';
import { hasMarketBasis, hygieneFailures } from '../geo-gate/hygiene.ts';
import { publicBody, schemaFailures, visibleFaqs } from '../geo-gate/schema.ts';
import type { GateConfig } from '../kb-ingest/policy.ts';
import { reviewedArticleGraph, type AdoptedFigure, type CandidateDocument } from '../studio/studio-interlock-document.ts';
import type { StudioInterlockReview } from '@aihot/contracts/studio-interlock';
import { sha256, stableJson } from '../lib/ids.ts';
import { renderReviewedBody } from '../studio/studio-reviewed-html.ts';
import { checkSiteRouting } from './three-site-routing.ts';
import { downgradeUnverifiedPhysicalClaims, normalizePhysicalText, signedPhysicalTexts } from './physical-claims.ts';

const faqHeading = /^## Frequently Asked Questions[^\n]*$/m;
const hedging = /for reference only|subject to actual|disclaimer|仅供参考|免责声明|具体以实际为准/i;
const warehouse = /\b(?:warehouses?|the Netherlands|NL|US|U\.S\.)\b.{0,75}\b(?:in[ -]stock|stocks|stocked|ready to ship|ships? immediately|spot stock|available (?:now|immediately))\b|\b(?:in[ -]stock|stocked|ready to ship|ships? immediately|available now)\b.{0,75}\b(?:warehouses?|the Netherlands|NL|US)\b/i;
const fallbackTitle = 'Cabinet service clearance guide';
const fallbackDescription = 'Review cabinet service access against the approved installation drawing.';

function splitSentences(text: string) {
  return text.trim().split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean);
}

/** Cryptographic digest across all seven public surfaces so a signed physical rule cannot be paired with edited copy. */
export function signedDocumentHash(doc: Pick<CandidateDocument, 'titleEn'|'metaDescriptionEn'|'markdown'>,
  review: Pick<StudioInterlockReview, 'faqs'|'engineeringBasis'|'relatedLinks'>, figures: readonly Pick<AdoptedFigure, 'alt'|'caption'>[]) {
  return sha256(stableJson({
    titleEn: doc.titleEn, metaDescriptionEn: doc.metaDescriptionEn, body: publicBody(doc.markdown),
    faqs: review.faqs, engineeringBasis: review.engineeringBasis ?? '',
    relatedLinks: (review.relatedLinks ?? []).map(l => l.label),
    figures: figures.map(f => ({alt: f.alt, caption: f.caption})),
  }));
}

/** Screen every public surface uniformly: document-level physical rules require signed_physical_text bound to signed_document_sha256. */
export function projectSiteCopy(doc: CandidateDocument, review: StudioInterlockReview, figures: AdoptedFigure[], claims: BoundClaim[], config: GateConfig, isVmsTopic = false) {
  const held = new Map<string, DowngradedClaim>();
  const requiredDocumentSha256 = signedDocumentHash(doc, review, figures);
  const signed = signedPhysicalTexts(claims, doc.site, config, requiredDocumentSha256);
  function eligible(text: string) {
    const [pending] = downgradeUnverifiedPhysicalClaims([text], claims, doc.site, config,
      {allowUnsignedSafetyInstructions:false, requiredDocumentSha256});
    if (!pending) return true;
    held.set(pending.originalText, pending);
    return false;
  }
  function screenParagraph(block: string) {
    if (eligible(block)) return block;
    const sentences = splitSentences(block);
    if (sentences.length <= 1 || sentences.some(s => signed.has(normalizePhysicalText(s)))) return '';
    const kept = sentences.filter(eligible);
    if (kept.length === sentences.length) return '';
    const joined = kept.join(' ');
    return kept.length && eligible(joined) ? joined : '';
  }
  for (const text of review.proposedClaims) eligible(text);
  const body = publicBody(doc.markdown);
  const rawGraph = reviewedArticleGraph(doc.titleEn, doc.metaDescriptionEn, doc.url, review.faqs);
  const failures = schemaFailures(rawGraph, body, doc.expectedFaqs);
  const [article, faqSection = ''] = body.split(faqHeading);
  const remainder = faqSection.match(/^## [\s\S]+/m)?.[0];
  const rawBlocks = [article, remainder].filter(Boolean).join('\n\n').trim().split(/\n\s*\n/);
  function screenTableRows(rows: string[][], heading: string) {
    let headers: string[] = [];
    for (const cells of rows) {
      if (!cells.length) continue;
      if (!headers.length) headers = cells;
      const joined = cells.join(' ');
      if (!eligible(joined) || heading && !eligible(`${heading} ${joined}`)) return false;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        if (cell && (!eligible(cell) || !splitSentences(cell).every(eligible))) return false;
        if (cell && headers[i] && headers !== cells && !eligible(`${headers[i]} ${cell}`)) return false;
      }
    }
    return true;
  }
  function screenTable(block: string, heading: string) {
    const rows = block.trim().split('\n').map(l => l.trim()).filter(Boolean)
      .map(line => line.replace(/^\||\|$/g, '').split('|').map(c => c.trim()))
      .filter(cells => !cells.every(c => /^:?-{2,}:?$/.test(c)));
    return screenTableRows(rows, heading) ? block : '';
  }
  function screenHtmlTable(block: string, heading: string) {
    const dom = load(block, {}, false);
    const fullText = block.replace(/<\/?(?:caption|thead|tbody|tfoot|tr|th|td|p|div|li|br)\b[^>]*>/gi, ' ').replace(/\s+/g, ' ').trim();
    if (!fullText || !eligible(fullText) || heading && !eligible(`${heading} ${fullText}`)) return '';
    for (const el of dom('caption,tfoot,p,li').toArray()) {
      const elText = dom(el).text().trim();
      if (elText && (!eligible(elText) || !splitSentences(elText).every(eligible))) return '';
    }
    const rows = dom('tr').toArray().map(tr => dom(tr).find('th,td').toArray().map(cell => dom(cell).text().trim()));
    return rows.length && screenTableRows(rows, heading) ? block : '';
  }
  let currentHeading = '', prevParagraph = '';
  const safeMarkdown = rawBlocks.map(block => {
    const t = block.trim();
    const mdHeading = t.match(/^#{1,6}\s+(.+)$/);
    if (mdHeading) {
      const text = mdHeading[1].trim();
      if (screenParagraph(text) !== text) { currentHeading = ''; return ''; }
      currentHeading = text;
      prevParagraph = '';
      return block;
    }
    if (/^<h[1-6]\b/i.test(t)) {
      const text = load(t, {}, false).text().trim();
      if (screenParagraph(text) !== text) { currentHeading = ''; return ''; }
      currentHeading = text;
      prevParagraph = '';
      return block;
    }
    if (t.startsWith('|')) return screenTable(t, currentHeading);
    if (/<table\b/i.test(t)) return screenHtmlTable(t, currentHeading);
    const bareLink = t.match(/^\[([^\]]+)\]\(https?:\/\/[^\s)]+\)$/);
    if (bareLink) return screenParagraph(bareLink[1]) === bareLink[1] ? block : '';
    const screened = screenParagraph(t);
    if (!screened) return '';
    if (!signed.has(normalizePhysicalText(screened)) && (screened.split(/\s+/).length <= 4 || /\d/.test(screened))) {
      if (currentHeading && !eligible(`${currentHeading} ${screened}`)) return '';
      if (prevParagraph && !eligible(`${prevParagraph} ${screened}`)) return '';
    }
    prevParagraph = screened;
    return screened;
  }).filter(Boolean).join('\n\n');
  const faqs = visibleFaqs(body).filter(({q, a}) => {
    const question = splitSentences(q).every(eligible);
    const answer = splitSentences(a).every(eligible);
    return question && answer && eligible(`${q} ${a}`);
  });
  const publicFigures = figures.map(f => {
    const label = f.media.evidenceLevel === 'schematic' ? 'Cabinet service schematic.' : 'Cabinet service photograph.';
    const alt = f.alt.trim(), caption = f.caption.trim();
    const altOk = Boolean(alt) && screenParagraph(alt) === alt;
    const capOk = Boolean(caption) && screenParagraph(caption) === caption;
    return {...f, alt:altOk ? f.alt : label, caption:capOk ? f.caption : label};
  });
  const validTitle = screenParagraph(doc.titleEn.trim()) === doc.titleEn.trim();
  const validDescription = screenParagraph(doc.metaDescriptionEn.trim()) === doc.metaDescriptionEn.trim();
  if (!validTitle || !validDescription) failures.push('PUBLIC_HEADLINE');
  const safeTitleEn = validTitle ? doc.titleEn : fallbackTitle;
  const safeMetaDescriptionEn = validDescription ? doc.metaDescriptionEn : fallbackDescription;
  const markdown = [safeMarkdown, '## Frequently Asked Questions', ...faqs.map(({q,a}, i) => '**'+(i+1)+'. '+q+'**\n\n'+a)].join('\n\n');
  const graph = reviewedArticleGraph(safeTitleEn, safeMetaDescriptionEn, doc.url, faqs);
  const publicClaims = claims.filter(c => eligible(c.text));
  const removedIds = new Set(claims.filter(c => !publicClaims.includes(c)).map(c => c.claim_id));
  const claimIds = review.claimIds.filter(id => !removedIds.has(id));
  const sidecarJson = stableJson({json_ld:graph, reviewedSourceHash:artifactHash(doc), claimIds,
    figures:publicFigures.map(({media, alt, caption}) => ({slot:media.slot, alt, caption}))});
  const publicDoc = {...doc, titleEn:safeTitleEn, metaDescriptionEn:safeMetaDescriptionEn, markdown, sidecarJson, expectedFaqs:faqs.length,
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
  const safeRelatedLinks = rawRelatedLinks.filter(l => screenParagraph(l.label.trim()) === l.label.trim());
  if (safeRelatedLinks.length !== rawRelatedLinks.length) failures.push('RELATED_LINK_CLAIM');
  const rawBasis = review.engineeringBasis ?? '';
  const basis = rawBasis.trim() ? screenParagraph(rawBasis.trim()) : '';
  if (rawBasis.trim() && basis !== rawBasis.trim()) failures.push('ENGINEERING_BASIS');
  const surface = [safeTitleEn, safeMetaDescriptionEn, articleDom.root().text(), ...faqs.flatMap(f => [f.q,f.a]),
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
    titleEn:safeTitleEn, metaDescriptionEn:safeMetaDescriptionEn,
    articleHtml:articleDom.html(), faqs, graph, figures:publicFigures, relatedLinks:safeRelatedLinks,
    engineeringBasis:review.engineeringBasis === undefined ? undefined : basis};
}
