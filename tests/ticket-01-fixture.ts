import sharp from 'sharp';
import { sha256 } from '@aihot/backend/lib/ids';
import type { StudioInterlockReview } from '@aihot/contracts/studio-interlock';

export const query = 'can led wall power supply and receiving card be replaced from the front on steel frame';
export const url = 'https://www.chipshow.com/guides/front-service-clearance/';
export const title = 'How to Check Front Service Access on a Steel Frame';
export const source = 'Mark the cabinet opening and frame members on the same drawing.';
export const lead = 'Check the service path for the power supply and receiving card against the cabinet drawing and the installed steel frame. Mark the opening, support rails and cable routes on the same drawing. Request a CAD layout for the installation under review so the project team can compare available access with the cabinet service instructions.';
const faq = {q:'Which drawing should the installer bring?', a:source};
export const unsignedService = ['Maintenance is possible without shutting power off.', 'Service modules without turning power off.',
  'Replace PSU without disconnecting mains.'];
export const proposed = ['The power supply has a 70 mm stroke.', 'A 7-pin connector supports hot-swap.',
  'The receiving card supports live maintenance.', 'This steel frame guarantees full front extraction.',
  'The cabinet needs 92 mm clearance.', ...unsignedService];
const sections = [lead, '## How should the installer check the opening?',
  '| Project input | What to mark |\n| --- | --- |\n| Frame drawing | Rails beside the service opening |',
  'For an 18 sqm example, request a CAD layout with the power supply and receiving card marked.', source, '[Service drawing]('+url+')'];
const cleanBody = [...sections, '## Frequently Asked Questions', '**1. '+faq.q+'**\n\n'+faq.a].join('\n\n');
const privateFaq = {q:'What connector does the schematic show?', a:proposed[1]};
const body = [...sections, proposed[3], ...unsignedService, '## Frequently Asked Questions', '**1. '+faq.q+'**\n\n'+faq.a,
  '**2. '+privateFaq.q+'**\n\n'+privateFaq.a].join('\n\n');

export async function b014Fixture() {
  const original = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="310" height="180" viewBox="0 0 310 180"><rect width="310" height="180" fill="white"/><g fill="none" stroke="#265866" stroke-width="4"><rect x="24" y="18" width="262" height="144"/><rect x="45" y="36" width="84" height="100"/><rect x="153" y="58" width="94" height="64"/><path d="M170 90h92m-12-10 12 10-12 10"/></g></svg>');
  const [jpg, webp] = await Promise.all([sharp(original).jpeg().toBuffer(), sharp(original).webp().toBuffer()]);
  const figure = {slot:0, assetId:'B014-schematic', sourceSha256:sha256(original), derivedJpgSha256:sha256(jpg),
    webpPath:'https://www.chipshow.com/media/figures/b014-service.webp', webpSha256:sha256(webp),
    evidenceLevel:'schematic', licenseScope:'GLOBAL_WEB'} as const;
  const review: StudioInterlockReview = {workItemId:'B014-work', artifactId:'B014-artifact', draftVersion:2, questionId:'CS-GEO-041',
    site:'GLOBAL', canonicalUrl:url, claimIds:['B014-inspection','B014-extraction'], proposedClaims:proposed, faqs:[faq,privateFaq], figures:[figure],
    kbHealth:'PASS', readability:{bodyHash:sha256(cleanBody), exitCode:0, candidates:0, bareLists:0},
    llms:{GLOBAL:'Global service guide', US:'US service guide', EU:'EU service guide'},
    structuredEvidenceRefs:[{id:'B014-fact', claim:source, quote:source, sourceUrl:url, identity:'SPEC_CATALOG_BOUND',
      verificationStatus:'verified_primary', reuseMode:'link_and_summary'}]};
  const draft = {source:{url}, title_en:title, title_zh:'钢架前维护检查', body_en:body,
    meta_description_en:'Compare the cabinet service opening with the steel frame drawing and bring the component layout to a project clearance review.',
    review_zh:'结合项目图纸核对检修开口和钢架位置。', evidence:[{claim:source,quote:source}], questions_zh:[],
    figures:[{template:'layer-stack', params:{}, alt_en:'Cabinet outline and service opening shown on the frame drawing', caption_en:proposed[2]}],
    keyword_hypothesis:query, interlock:review};
  return {draft, review, figure, original, jpg, webp};
}
