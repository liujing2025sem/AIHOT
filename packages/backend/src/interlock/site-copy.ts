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

const caveatOrQualifier = /[;()]|\b(?:but|however|although|though|while|when|whereas|unless|except|instead|otherwise|because|since|if|only|solely|alone|sometimes|usually|typically|generally|varies|vary|differs?|differently|newer|older|earlier|previous|prior|legacy|future|modern|20\d\d|gen\s*\d|different|alternate|alternative|revised|updated|separate|other|another|procedure|procedures|rule|rules|step|steps|method|methods|practice|practices|routine|routines|sequence|sequences|protocol|protocols|guideline|guidelines|policy|policies|advice|guidance|series|model|models|hardware|generation|generations|supplement|addendum|amendment|manual|handbook|bulletin|notice|note|notes|scope|condition|conditions|circumstance|circumstances|case|cases|situation|situations|exception|exceptions|waiver|override|optional|follows?\s+a|applies?\s+to|consult\w*|refer\w*|decid\w*|choos\w*|elect\w*|opt\w*|prefer\w*|depend\w*)\b/i;
const docSentenceOpener = /^(?:check|compare|confirm|document|give|keep|label|link|mark|match|record|repeat|request|retain|review|trace|use|verify|walk|for\s+(?:an?\s+\d+(?:\.\d+)?\s*(?:sqm|m2|sq\s*ft)\b|projects\s+designed\s+for\s+\d+V\b))\b/i;
const docArtifactRef = /\b(?:drawing|CAD\s+layout|cabinet\s+layout|cable\s+schedule|power\s+and\s+data\s+cable|identifier|serial\s+number|packing\s+list|production\s+register|batch\s+register|inspection\s+record|equipment\s+documentation|EU\s+declaration|NFPA\s+70|IEC\s+60364|UL\s+48|EN\s+55032|project\s+supply)\b/i;
const shortLabelBan = /[.!;]|\b(?:follows?|applies?|different|differently|differs?|varies|vary|newer|older|earlier|previous|prior|legacy|future|modern|20\d\d|gen\s*\d|procedure|procedures|rule|rules|step|steps|method|methods|practice|practices|series|model|models|hardware|supplement|manual|note|notes|scope|exception|exceptions|optional|only|solely|alone|waive\w*|overrid\w*|skip\w*|bypass\w*|unless|instead|however|caveats?|disclaimers?|alternate|alternative|revised|updated|separate|consult\w*|refer\w*|see\s+)\b/i;

function splitSentences(text: string) {
  return text.trim().split(/(?<=[.!?])\s+|\n+/).map(s => s.trim()).filter(Boolean);
}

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
  const rawRelatedLinks = review.relatedLinks ?? [];
  const boundClaimTexts = new Set(claims.map(c => normalizePhysicalText(c.text)));
  const isAllowedSentence = (sentence: string) => {
    const norm = normalizePhysicalText(sentence);
    if (boundClaimTexts.has(norm) || isSafePhysicalInstruction(sentence)) return true;
    if (hasPhysicalRetraction(sentence) || caveatOrQualifier.test(norm)) return false;
    return docSentenceOpener.test(norm) && docArtifactRef.test(norm);
  };
  const isAllowedShortLabel = (text: string, maxWords: number, allowQuestion = false) => {
    const norm = normalizePhysicalText(text);
    if (boundClaimTexts.has(norm) || isSafePhysicalInstruction(text)) return true;
    if (hasPhysicalRetraction(text)) return false;
    if (allowQuestion && /\?$/.test(norm)) return !shortLabelBan.test(norm);
    return norm.split(/\s+/).length <= maxWords && !/\?/.test(norm) && !shortLabelBan.test(norm);
  };
  const isAllowedTableBlock = (block: string) => {
    const lines = block.trim().split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length < 2 || !lines.every(l => l.startsWith('|'))) return false;
    for (let idx = 0; idx < lines.length; idx++) {
      const cells = lines[idx].replace(/^\||\|$/g, '').split('|').map(c => c.trim());
      if (cells.every(c => /^:?-{2,}:?$/.test(c))) continue;
      for (const cell of cells) {
        if (!cell) continue;
        if (idx === 0 && isAllowedShortLabel(cell, 4, true)) continue;
        if (idx > 0 && isAllowedShortLabel(cell, 2)) continue;
        if (!splitSentences(cell).every(isAllowedSentence)) return false;
      }
    }
    return true;
  };
  const allDocSentences = [
    ...rawBlocks.flatMap(splitSentences),
    ...rawFaqEntries.flatMap(({q, a}) => [q, ...splitSentences(a)]),
    ...splitSentences(rawBasis),
    ...splitSentences(doc.titleEn),
    ...splitSentences(doc.metaDescriptionEn),
    ...rawRelatedLinks.map(l => l.label),
    ...figures.flatMap(f => [f.alt, f.caption]),
  ];
  const docHasSafeSafetyRule = allDocSentences.some(isSafePhysicalInstruction);
  const invalidBlocks = new Set<string>();
  const unverifiedSentences = new Set<string>();
  if (docHasSafeSafetyRule) {
    for (const block of rawBlocks) {
      const t = block.trim();
      const heading = t.match(/^#{1,6}\s+(.+)$/);
      const bareLink = t.match(/^\[([^\]]+)\]\(https?:\/\/[^\s)]+\)$/);
      if (heading) {
        if (!isAllowedShortLabel(heading[1], 8, true)) invalidBlocks.add(block);
      } else if (bareLink) {
        if (!isAllowedShortLabel(bareLink[1], 5)) invalidBlocks.add(block);
      } else if (t.startsWith('|')) {
        if (!isAllowedTableBlock(t)) invalidBlocks.add(block);
      } else {
        for (const s of splitSentences(t)) if (!isAllowedSentence(s)) unverifiedSentences.add(s);
      }
    }
    for (const s of splitSentences(rawBasis)) if (!isAllowedSentence(s)) unverifiedSentences.add(s);
    for (const s of splitSentences(doc.metaDescriptionEn)) if (!isAllowedSentence(s)) unverifiedSentences.add(s);
  }
  const unverifiedFaqs = docHasSafeSafetyRule
    ? rawFaqEntries.filter(({q, a}) => !splitSentences(a).every(s => boundClaimTexts.has(normalizePhysicalText(s)) || isSafePhysicalInstruction(s))
      || hasPhysicalRetraction(q) || hasPhysicalRetraction(a) || shortLabelBan.test(normalizePhysicalText(q)))
    : [];
  const invalidTitle = docHasSafeSafetyRule && !isAllowedShortLabel(doc.titleEn, 14, true);
  const invalidDescription = docHasSafeSafetyRule && !splitSentences(doc.metaDescriptionEn).every(isAllowedSentence);
  const invalidRelatedLinks = docHasSafeSafetyRule
    ? new Set(rawRelatedLinks.filter(l => !isAllowedShortLabel(l.label, 14, true)))
    : new Set<(typeof rawRelatedLinks)[number]>();
  const invalidFigureTexts = docHasSafeSafetyRule
    ? new Set(figures.flatMap(f => [f.alt, f.caption]).filter(t => !isAllowedShortLabel(t.replace(/\.$/, ''), 12)))
    : new Set<string>();
  const docHasRetraction = docHasSafeSafetyRule && (
    allDocSentences.some(hasPhysicalRetraction) || invalidBlocks.size > 0 || unverifiedSentences.size > 0
    || unverifiedFaqs.length > 0 || invalidTitle || invalidDescription
    || invalidRelatedLinks.size > 0 || invalidFigureTexts.size > 0
  );
  if (docHasRetraction) failures.push('PHYSICAL_SAFETY_RETRACTION');
  function holdCrossSentence(text: string) {
    held.set(text, {status:'PENDING', evidenceLevel:'schematic',
      reason:'Safety instruction is paired with unverified commentary or retraction.', originalText:text});
  }
  function screenSentences(block: string) {
    if (invalidBlocks.has(block)) {
      holdCrossSentence(block);
      return [] as string[];
    }
    const sentences = splitSentences(block);
    if (sentences.length > 1 && sentences.some(isSafePhysicalInstruction) && !sentences.every(isSafePhysicalInstruction)) {
      holdCrossSentence(block);
      return [] as string[];
    }
    return sentences.filter(s => {
      if (unverifiedSentences.has(s) || docHasRetraction && (isSafePhysicalInstruction(s) || hasPhysicalRetraction(s))) {
        holdCrossSentence(s);
        return false;
      }
      return eligible(s);
    });
  }
  const safeMarkdown = rawBlocks.map(block => {
    const t = block.trim();
    if (/^#{1,6}\s|^\|/.test(t)) {
      const hasRule = docHasRetraction && splitSentences(t.replace(/^#{1,6}\s+/, '').replace(/\|/g, '\n')).some(s => isSafePhysicalInstruction(s) || hasPhysicalRetraction(s));
      return (invalidBlocks.has(block) || hasRule) ? (holdCrossSentence(block), '') : (eligible(block) ? block : '');
    }
    const bareLink = t.match(/^\[([^\]]+)\]\(https?:\/\/[^\s)]+\)$/);
    if (bareLink) {
      return (invalidBlocks.has(block) || docHasRetraction && (isSafePhysicalInstruction(bareLink[1]) || hasPhysicalRetraction(bareLink[1])))
        ? (holdCrossSentence(block), '') : (eligible(bareLink[1]) ? block : '');
    }
    return screenSentences(block).join(' ');
  }).filter(Boolean).join('\n\n');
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
    const altOk = !invalidFigureTexts.has(f.alt) && !(docHasRetraction && isSafePhysicalInstruction(f.alt)) && eligible(f.alt) && Boolean(f.alt.trim());
    const capOk = !invalidFigureTexts.has(f.caption) && !(docHasRetraction && isSafePhysicalInstruction(f.caption)) && eligible(f.caption) && Boolean(f.caption.trim());
    if (invalidFigureTexts.has(f.alt)) holdCrossSentence(f.alt);
    if (invalidFigureTexts.has(f.caption)) holdCrossSentence(f.caption);
    return {...f, alt:altOk ? f.alt : label, caption:capOk ? f.caption : label};
  });
  if (invalidTitle) holdCrossSentence(doc.titleEn);
  if (invalidDescription) holdCrossSentence(doc.metaDescriptionEn);
  const validTitle = !invalidTitle && eligible(doc.titleEn), validDescription = !invalidDescription && eligible(doc.metaDescriptionEn);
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
  const safeRelatedLinks = rawRelatedLinks.filter(l => {
    if (invalidRelatedLinks.has(l) || docHasRetraction && isSafePhysicalInstruction(l.label)) {
      holdCrossSentence(l.label);
      return false;
    }
    return eligible(l.label);
  });
  if (safeRelatedLinks.length !== rawRelatedLinks.length) failures.push('RELATED_LINK_CLAIM');
  const basisSentences = splitSentences(rawBasis);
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
