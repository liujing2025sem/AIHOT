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
const liveWorkProhibited = /\b(?:never|do not|don't|must not|cannot|can't|not allowed to|prohibited from)\s+(?:be\s+|attempt\s+to\s+|perform\s+)?(?:servic\w*|maint\w*|replac\w*|swap\w*|remov\w*|extract\w*|repair\w*|work\w*|open\w*|touch\w*)\b/i;
const directEnergized = /\b(?:(?:7|seven)[ -]*pin|hot[ -]*(?:swap\w*|plug\w*)|powered[ -]*on|power[ -]*on|(?:live|powered)[ -]*(?:maintenance|servic\w*|swap\w*|replac\w*|power|supply|mains|work|cabinet|display|module)|(?:maintenance|servic\w*|replac\w*|swap\w*) live|under (?:live )?(?:power|load)|uninterrupted (?:operation|playback|display|broadcast|service|power|running)|runs?\s+uninterrupted)\b|(?<!de-?)\benergiz\w*\b/i;
const powerOrUnit = /\b(?:power|mains|supply|electricity|voltage|cabinet|display|screen|wall|system|module|psu|receiving card)\b/i;
const activeOnState = /\b(?:(?:switched|turned|kept|stays?|remains?|left|still|powered)\s+on|(?:power|mains|supply|electricity|cabinet|display|screen|wall|system)\s+(?:is|are|be|being|remains?|stays?)\s+(?:still\s+)?on(?!\s+(?:a|an|the|this|that|your|its|each|steel|frame|wall|side|back|front|rear))|(?:is|are|be|being|stays?|remains?|kept|keep\w*|continues?|left|still)\s+(?:still\s+)?(?:live|active|running|powered|connected|operational|supplied|lit|applied)|(?:keeps?|continues?)\s+running|keep\w*\s+(?:the\s+)?(?:(?:mains|cabinet|screen|display|wall)\s+)?(?:power|mains|supply|cabinet|display|screen|wall|system)\s+(?:on|live|active|running|powered|connected|operational|supplied|lit|applied)|with\s+(?:the\s+)?(?:(?:mains|cabinet|screen|display|wall)\s+)?(?:power|mains|supply|cabinet|display|screen|wall)\s+(?:still\s+)?(?:on|live|active|running|powered|connected|operational|supplied|lit|applied))\b/i;
const powerOffEvent = /\b(?:shut[ -]?down|shut\w*\s+(?:[\w-]+\s+){0,3}(?:off|down)|power[ -]?off|power\w*\s+(?:[\w-]+\s+){0,3}(?:off|down)|turn\w*\s+(?:[\w-]+\s+){0,3}off|switch\w*\s+(?:[\w-]+\s+){0,3}off|tak\w*\s+(?:[\w-]+\s+){0,3}(?:off|down)|de-?energiz\w*|disconnect\w*\s+(?:[\w-]+\s+){0,2}(?:power|mains|supply|electricity|feed|breaker|cabinet|display|unit)|(?:power|mains|supply|electrical|breaker)\s+isolation|isolat\w*\s+(?:[\w-]+\s+){0,2}(?:power|mains|supply|electricity|feed|circuit|breaker|cabinet|display|unit)|interrupt\w*\s+(?:[\w-]+\s+){0,2}(?:power|mains|supply|electricity|feed|operation|playback|display|screen|cabinet|wall)|(?:power|service|signal|display|screen|playback)\s+interruption|cut\w*\s+(?:[\w-]+\s+){0,2}(?:power|mains|supply|electricity)|power\s+cut|unplug\w*|outage|downtime|blackout)\b/i;
const negationOrOptional = /\b(?:without|no|not|never|zero|optional|unnecessary|needless|avoid\w*|skip\w*|bypass\w*|omit\w*|eliminat\w*|free\s+of|does\s+not|do\s+not|doesn't|don't|need\s+not|needn't|isn't|aren't|non-?disruptive)\b/i;
const extraction = /\b(?:extract\w*|remov\w*|replac\w*|withdraw\w*|pull\w* out|slide\w* out|come[s]? out)\b/i;

function physicalReason(text: string) {
  if (!liveWorkProhibited.test(text) && (
    directEnergized.test(text)
    || (powerOrUnit.test(text) && activeOnState.test(text))
    || (powerOffEvent.test(text) && negationOrOptional.test(text))
  )) return 'Connector configuration or energized servicing needs signed physical evidence.';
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
