import path from 'node:path';
import type { GateVerdict } from '../geo-gate/index.ts';
import type { Site } from '../kb-ingest/policy.ts';

export type WorkState = 'OPEN'|'IN_REVIEW'|'APPROVED'|'RELEASED'|'BLOCKED'|'DERAILED';
export interface ArtifactKey { artifactId:string; contentHash:string; site:Site }
export interface WorkItem extends ArtifactKey { state:WorkState; lane:1|2 }
export interface ApprovalReceipt extends ArtifactKey { id:string }
export interface Transition {
  to:WorkState; changedPaths:readonly string[];
  gate?:{id:string; verdict:GateVerdict};
  owner?:ApprovalReceipt;
}

// Include both sides of renames in the diff supplied by the caller.
export function touchesSharedTemplate(name:string) {
  const file = path.posix.normalize(name.replaceAll('\\','/')).toLowerCase();
  return /(?:^|\/)(?:wp-content\/themes|wp-includes\/theme-compat|elementor_library|wp_template(?:_part)?|(?:wp|wordpress|shared)[-_/]templates?|theme-builder|elementor\/templates?|templates?|template-parts)(?:\/|$)/.test(file);
}
const allowed: Record<WorkState,readonly WorkState[]> = {
  OPEN:['IN_REVIEW','BLOCKED'], IN_REVIEW:['OPEN','APPROVED','BLOCKED'], APPROVED:['RELEASED','BLOCKED'],
  BLOCKED:['OPEN'], RELEASED:[], DERAILED:[],
};
function matches(key:ArtifactKey, item:WorkItem) {
  return key.artifactId === item.artifactId && key.contentHash === item.contentHash && key.site === item.site;
}

export function transitionWorkItem(item:WorkItem, action:Transition):WorkState {
  if (action.changedPaths.some(touchesSharedTemplate)) return 'DERAILED';
  if (!allowed[item.state]?.includes(action.to)) throw Error('Illegal transition: ' + item.state + ' -> ' + action.to);
  if (item.lane === 2 && ['APPROVED','RELEASED'].includes(action.to)) {
    if (!action.owner?.id.trim() || !matches(action.owner,item)) throw Error('Matching owner receipt required');
  }
  if (action.to === 'RELEASED') {
    const gate = action.gate;
    if (!gate?.id.trim() || gate.verdict.status !== 'PASS' || gate.verdict.failures.length
      || !matches(gate.verdict,item)) throw Error('Matching PASS gate receipt required');
    if (item.lane === 2 && gate.id.trim() === action.owner!.id.trim()) throw Error('Distinct receipts required');
  }
  return action.to;
}
