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
const liveWorkProhibited = /\b(?:never|do not|don't|must not|cannot|can't|not allowed to|prohibited from)\s+(?:attempt\s+to\s+|perform\s+)?(?:servic\w*|maint\w*|replac\w*|swap\w*|remov\w*|extract\w*|repair\w*|work\w*|open\w*|touch\w*)\b/i;
const directEnergized = /\b(?:(?:7|seven)[ -]*pin|hot[ -]*(?:swap\w*|plug\w*)|(?:live|energized|powered(?:[ -]*on)?|power[ -]*on)[ -]*(?:maintenance|servic\w*|swap\w*|replac\w*|module|cabinet)|(?:maintenance|servic\w*|replac\w*|swap\w*) (?:live|powered(?: on)?|under power|under load)|under (?:live )?(?:power|load)|uninterrupted (?:operation|playback|display|broadcast))\b/i;
const powerStaysOn = /\b(?:(?:(?:mains|cabinet|screen|display|wall|system) )?(?:power|mains|supply|display|screen|cabinet|wall|system) (?:stays?|remains?|can stay|can remain|is kept|kept|is still|continues? to run|keeps? running) (?:still )?(?:on|live|energized|connected|powered(?: on)?|active|running)|keep\w* (?:the )?(?:(?:mains|cabinet|screen|display|wall) )?(?:power|mains|supply|display|screen|cabinet|wall) (?:on|live|energized|powered(?: on)?|running)|(?:while|remain\w*) (?:still )?(?:energized|powered(?: on)?|live)|while (?:the )?(?:(?:mains|cabinet|screen|display|wall) )?(?:power|mains|supply|display|screen|cabinet) (?:is |remains |stays )?(?:still )?(?:on|live|energized|connected|running)|with (?:the )?(?:(?:mains|cabinet|screen|display|wall) )?(?:power|mains|supply|screen|display|cabinet) (?:still )?(?:on|energized|powered(?: on)?|live|running))\b/i;
const shutdownAction = /(?:shut[ -]?down|shut down|power[ -]?off|power (?:off|down)|turn(?:ing)? (?:(?:the )?(?:power|mains|supply|screen|display|cabinet|wall) )?(?:off|down)|switch(?:ing)? (?:(?:the )?(?:power|mains|supply|screen|display|cabinet|wall) )?(?:off|down)|shutting (?:(?:the )?(?:power|mains|supply|screen|display|cabinet|wall) )?(?:off|down)|powering (?:(?:the )?(?:power|mains|supply|screen|display|cabinet|wall) )?(?:off|down)|taking (?:(?:the )?(?:power|mains|supply|screen|display|cabinet|wall) )?(?:off|down)|cut(?:ting)? (?:the )?(?:power|mains|supply|electricity)|disconnect(?:ing)? (?:the )?(?:power|mains|supply|electricity)|isolat(?:e|ing) (?:the )?(?:power|mains|supply|electricity)|de-?energiz\w*|unplug\w*|power cut|power isolation|power interruption|outage|downtime)/i;
const noShutdown = new RegExp(
  `\\b(?:without (?:a |an |any )?${shutdownAction.source}|(?:no|zero) (?:need to )?${shutdownAction.source}|(?:does not|do not|doesn't|don't|need not|never) (?:require|need)(?: to)? (?:a |an |any )?${shutdownAction.source}|(?:no need|not necessary|unnecessary) to ${shutdownAction.source})\\b`,
  'i',
);
const extraction = /\b(?:extract\w*|remov\w*|replac\w*|withdraw\w*|pull\w* out|slide\w* out|come[s]? out)\b/i;

function physicalReason(text: string) {
  if (!liveWorkProhibited.test(text) && (directEnergized.test(text) || powerStaysOn.test(text) || noShutdown.test(text)))
    return 'Connector configuration or energized servicing needs signed physical evidence.';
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
