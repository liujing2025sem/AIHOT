import { artifactHash,sha256,type ReleaseCandidate } from '../packages/backend/src/geo-gate/index.ts';
import { publicBody } from '../packages/backend/src/geo-gate/schema.ts';

export const statement = 'Request a CAD layout for the example.';
export const url = 'https://www.chipshowledusa.com/test-fixture/spec-sheet/';
export function fixture():ReleaseCandidate {
  const markdown = [
    'For a planning example under review, start with the available space and request a CAD layout for a sample area of 18 sqm. The reviewer can compare the cabinet layout with the project drawing and ask the installer to confirm the dimensions before using the example for a project.',
    '## What should the reviewer check?', '| Item | Action |\n| --- | --- |\n| Drawing | Review |',
    statement, '[Example source](' + url + ')', '## Frequently Asked Questions', '**1. What can the reviewer request?**\n\n' + statement,
  ].join('\n\n');
  const doc:ReleaseCandidate = {
    artifactId:'test-artifact',site:'US',titleEn:'How to Review an Example Cabinet Layout Drawing',
    metaDescriptionEn:'Review a sample planning drawing, compare the cabinet layout with project dimensions, and request the information needed to check the example.',
    url:'https://www.chipshowledusa.com/test-fixture/guide/',sourceUrl:url,markdown,
    sidecarJson:JSON.stringify({json_ld:{'@context':'https://schema.org','@graph':[
      {'@type':'TechArticle'},{'@type':'FAQPage',mainEntity:[{name:'What can the reviewer request?',acceptedAnswer:{text:statement}}]}]}}),
    expectedFaqs:1, claims:[{claim_id:'test-claim',text:statement,text_sha256:sha256(statement),site:'US',
      records:[{record_id:'sample',record_type:'ANSWER',normalized_state:'VERIFIED',publishable:true,
        region_scope:'US',neutral_physical_spec:false,source_url:url}]}],
    evidence:[{claim:statement,quote:'Example for automated tests.'}],
    structuredEvidenceRefs:[{id:'sample',identity:'EXTERNAL_AUTHORITY_REF',claim:statement,quote:'Example for automated tests.',
      sourceUrl:url,verificationStatus:'verified_primary',reuseMode:'link_and_summary'}],
    kbHealth:'PASS',llms:{US:'US fixture',EU:'EU fixture',GLOBAL:'Global fixture'},
  };
  attest(doc);
  return doc;
}
export function attest(doc:ReleaseCandidate) {
  doc.inventory = {artifactHash:artifactHash(doc),claimIds:['test-claim']};
  doc.readability = {bodyHash:sha256(publicBody(doc.markdown)),exitCode:0,candidates:0,bareLists:0};
}
