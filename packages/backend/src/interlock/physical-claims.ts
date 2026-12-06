import { decodeHTML } from 'entities';
import type { DowngradedClaim } from '@aihot/contracts/studio-interlock';
import type { BoundClaim } from '../geo-gate/index.ts';
import { regionCompatible, type GateConfig, type Site } from '../kb-ingest/policy.ts';

function plain(text: string) {
  return decodeHTML(text.replace(/<[^>]+>/g, '')).normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[*_\x60]/g, '').replace(/\s+/g, ' ').trim();
}

const dimension = /\b(?:\d+(?:[.,]\d+)?|seventy)\s*[- ]?\s*(?:(?:mm|cm|m|in|inches|inch|ft|feet|millimet(?:er|re)s?|centimet(?:er|re)s?)\b|[″′"])/i;
const serviceSpace = /\b(?:clearance|gap|travel|stroke|depth|opening|extraction|service space|withdrawal|standoff|headroom)\b/i;
const powered = /\b(?:(?:7|seven)[ -]*pin|hot[ -]*(?:swap\w*|plug\w*)|(?:live|energized|powered(?:[ -]*on)?|power[ -]*on)[ -]*(?:maintenance|servic\w*|swap\w*|replac\w*|module|cabinet)|(?:maintenance|servic\w*|replac\w*|swap\w*) (?:live|powered(?: on)?|under power|under load)|under (?:live )?(?:power|load)|(?:while|remain\w*) (?:still )?(?:energized|powered(?: on)?|live)|while (?:the )?(?:power|mains|supply|display|screen|cabinet) (?:is |remains )?(?:still )?(?:on|live|energized|connected)|with (?:the )?(?:power|mains|supply|screen|display|cabinet) (?:still )?(?:on|energized|powered(?: on)?|live)|without (?:(?:powering|shutting|turning|switching|cutting|taking) (?:(?:the )?(?:power|supply|mains|screen|display|cabinet) )?(?:off|down)|de-?energizing|(?:isolating|disconnecting|removing|cutting) (?:the )?(?:power|supply|mains|electricity)))\b/i;
const extraction = /\b(?:extract\w*|remov\w*|replac\w*|withdraw\w*|pull\w* out|slide\w* out|come[s]? out)\b/i;

function physicalReason(text: string) {
  if (powered.test(text)) return 'Connector configuration or energized servicing needs signed physical evidence.';
  if (dimension.test(text) && (serviceSpace.test(text) || /\b(?:70|seventy)[ -]*(?:mm|millimet)/i.test(text)))
    return 'The service dimension needs a signed measurement for this configuration.';
  const inspectionQuestion = /^(?:can|how (?:can|should|do)|what|which)\b.*\?$/i.test(text);
  if (/\b(?:guarantee\w*|assure\w*|zero|no rear)\b/i.test(text) && serviceSpace.test(text)
    || !inspectionQuestion && /\bfront(?:al)?\b/i.test(text) && extraction.test(text) && /\b(?:steel|frame|fully|full|guarantee\w*|can|allows?)\b/i.test(text))
    return 'Front extraction needs sign-off for the specified cabinet and frame.';
}

/** A promotion for a drawing or a different statement cannot sign a physical operation. */
export function downgradeUnverifiedPhysicalClaims(statements: readonly string[], claims: readonly BoundClaim[],
  site: Site, policy: GateConfig): DowngradedClaim[] {
  const signed = new Set(claims.filter(c => c.site === site && c.records.some(r =>
    r.normalized_state === 'VERIFIED' && r.publishable && ['ANSWER', 'SPEC_PARAM'].includes(r.record_type)
    && r.signed_physical_text === c.text && regionCompatible(r.region_scope, site, r.record_type, r.neutral_physical_spec, policy)))
    .map(c => plain(c.text)));
  const held = new Map<string, DowngradedClaim>();
  for (const original of statements) {
    const key = plain(original);
    const reason = physicalReason(key);
    if (reason && !signed.has(key)) held.set(key, {status:'PENDING', evidenceLevel:'schematic', reason, originalText:original});
  }
  return [...held.values()];
}
