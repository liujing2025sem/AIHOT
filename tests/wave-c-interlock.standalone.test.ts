import assert from 'node:assert/strict';
import { test } from 'node:test';
import { artifactHash,evaluateRelease,sha256,type ReleaseCandidate } from '../packages/backend/src/geo-gate/index.ts';
import { attest,fixture,statement,url } from './wave-c-fixture.ts';
import { transitionWorkItem,type WorkItem,type WorkState } from '../packages/backend/src/interlock/index.ts';
import { opusPreset } from '../packages/backend/src/kb-ingest/policy.ts';

test('T4 state transitions, artifact-bound double key and shared-template derailment', () => {
  const doc = fixture();
  const verdict = evaluateRelease(doc);
  assert.equal(verdict.status,'PASS',JSON.stringify(verdict));
  const item:WorkItem = {artifactId:doc.artifactId,contentHash:artifactHash(doc),site:'US',lane:1,state:'APPROVED'};
  const gate = {id:'gate-1',verdict};
  const owner = {...item,id:'owner-1'};
  const states:WorkState[] = ['OPEN','IN_REVIEW','APPROVED','RELEASED','BLOCKED','DERAILED'];
  const edges = ['OPEN>IN_REVIEW','OPEN>BLOCKED','IN_REVIEW>OPEN','IN_REVIEW>APPROVED','IN_REVIEW>BLOCKED',
    'APPROVED>RELEASED','APPROVED>BLOCKED','BLOCKED>OPEN'];
  for (const state of states) for (const to of states) {
    const transition = () => transitionWorkItem({...item,state},{to,changedPaths:[],gate});
    if (edges.includes(state+'>'+to)) assert.equal(transition(),to);
    else assert.throws(transition,/Illegal/);
  }
  const action = {to:'RELEASED' as const,changedPaths:[]};
  assert.throws(() => transitionWorkItem(item,action),/PASS/);
  assert.throws(() => transitionWorkItem(item,{...action,gate:{...gate,verdict:{...verdict,status:'FAIL'}}}),/PASS/);
  assert.throws(() => transitionWorkItem({...item,contentHash:'other'},{...action,gate}),/PASS/);
  const lane2 = {...item,lane:2 as const};
  assert.throws(() => transitionWorkItem(lane2,{...action,gate}),/owner/);
  assert.throws(() => transitionWorkItem(lane2,{...action,gate,owner:{...owner,id:gate.id}}),/Distinct/);
  assert.throws(() => transitionWorkItem(lane2,{...action,gate,owner:{...owner,site:'EU'}}),/owner/);
  assert.equal(transitionWorkItem(lane2,{...action,gate,owner}),'RELEASED');
  assert.equal(transitionWorkItem(lane2,{...action,changedPaths:['wp-content\\themes\\shared\\header.php']}),'DERAILED');
});

test('T5 independent GEO rejections against a passing artifact', () => {
  const mutations: [string,(doc:ReleaseCandidate)=>void][] = [
    ['CLAIM_BINDING',d => { d.claims[0].records = []; }],
    ['CLAIM_BINDING',d => { d.claims[0].records[0].publishable = false; }],
    ['CLAIM_REGION',d => { d.claims[0].records[0].region_scope = 'EU'; }],
    ['CLAIM_TEXT',d => { d.claims[0].text_sha256 = sha256('changed'); }],
    ['EMAIL',d => { d.markdown += '\n\n## References\nTest: qa@example.invalid'; }],
    ['PHONE',d => { d.markdown += '\n\n## References\n+1 202 555 0147'; }],
    ['CRM_ID',d => { d.markdown += '\n\n## References\n' + 'ab'.repeat(12); }],
    ['IBAN',d => { d.markdown += '\n\n## References\nDE00TEST00000000000'; }],
    ['COMPETITOR',d => { d.markdown += '\n\n## References\nUnishine'; }],
    ['WWW_EU',d => { d.markdown += '\n\n## References\nhttps://www.chipshow.eu/'; }],
    ['REGION_TEXT',d => { d.markdown += '\n\n## References\n230V'; }],
    ['FAQ_PARITY',d => { d.sidecarJson = d.sidecarJson!.replace(statement,'Changed answer.'); }],
    ['JSON_LD',d => { d.sidecarJson = '{}'; }],
    ['RICH_FIELDS',d => { d.sidecarJson = d.sidecarJson!.replace('"TechArticle"','"TechArticle","offers":{}'); }],
    ['LLMS_EU_REGION_TEXT',d => { d.llms = {...d.llms,EU:'UL 48'}; }],
    ['KB_HEALTH',d => { delete d.kbHealth; }],
    ['CLAIM_CITATION',d => { d.claims[0].records[0].source_url = ''; }],
  ];
  for (const [rule,change] of mutations) {
    const candidate = fixture(); change(candidate); attest(candidate);
    const verdict = evaluateRelease(candidate);
    assert.equal(verdict.status,'FAIL',rule);
    assert.ok(verdict.failures.includes(rule),rule + ': ' + verdict.failures.join(','));
  }
  const eu = fixture();
  eu.site = 'EU';
  eu.url = 'https://chipshow.eu/test-fixture/guide/';
  eu.claims[0].site = 'EU';
  attest(eu);
  assert.deepEqual(evaluateRelease(eu).failures,['CLAIM_REGION']);
  const doc = fixture();
  doc.markdown += '\n\n## End\nRevised text.';
  assert.deepEqual(evaluateRelease(doc).failures.sort(),['CLAIM_INVENTORY','READABILITY']);
  const neutral = fixture();
  Object.assign(neutral.claims[0].records[0],{region_scope:'UNSCOPED',record_type:'SPEC_PARAM',neutral_physical_spec:true,source_url:''});
  assert.equal(evaluateRelease(neutral).status,'FAIL');
  const config = {...opusPreset,canonicalCitations:new Map([['sample',url]])};
  assert.equal(evaluateRelease(neutral,config).status,'PASS');
  neutral.claims[0].records[0].neutral_physical_spec = false;
  assert.equal(evaluateRelease(neutral,config).status,'FAIL');
});
