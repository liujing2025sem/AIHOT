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
// Fail-closed boundary: any unsigned sentence pairing electrical energy, power state, or active playback
// with a maintenance action is held unless the ENTIRE sentence (^...$, zero wildcards) matches a strict
// unconditional de-energize-before-service or live-work-prohibition grammar.
const benignElectricalNoun = /\b(?:power suppl(?:y|ies)|power(?: and data)? cables?|power rating|power review|power draw|supply drawing|project service)\b/gi;
const powerTarget = '(?:the\\s+)?(?:mains(?:\\s+power)?|electrical\\s+supply|power\\s+supply|power|cabinet|display|screen|wall|unit)';
const serviceUnit = '(?:the\\s+)?(?:power\\s+supply|receiving\\s+card|cabinet|display|screen|wall|module|modules|unit|rear\\s+cover|front\\s+cover)';
const isolateVerb = '(?:disconnect|isolate|shut\\s+down|shut\\s+off|power\\s+off|power\\s+down|turn\\s+off|switch\\s+off|de-?energize|unplug)';
const isolateGerund = '(?:disconnecting|isolating|shutting\\s+(?:down|off)|powering\\s+(?:off|down)|turning\\s+off|switching\\s+off|de-?energizing|unplugging)';
const serviceWord = '(?:servic\\w*|maint\\w*|replac\\w*|swap\\w*|remov\\w*|extract\\w*|repair\\w*|open\\w*|access\\w*)';
const exactSafePowerOffBefore = new RegExp(
  `^(?:always\\s+)?${isolateVerb}(?:\\s+and\\s+${isolateVerb})?\\s+${powerTarget}\\s+(?:before|prior\\s+to)\\s+(?:(?:all|any|front|rear|module|cabinet|power\\s+supply|receiving\\s+card)\\s+){0,2}${serviceWord}(?:\\s+${serviceUnit})?\\.?$`,
  'i',
);
const exactSafeOnlyAfterPowerOff = new RegExp(
  `^only\\s+${serviceWord}\\s+${serviceUnit}\\s+after\\s+${isolateGerund}\\s+${powerTarget}\\.?$`,
  'i',
);
const exactSafeProhibition = new RegExp(
  `^(?:(?:${serviceUnit}\\s+)?(?:must\\s+not|cannot)\\s+be\\s+|(?:never|do\\s+not|don't)\\s+)${serviceWord}(?:\\s+${serviceUnit})?\\s+(?:(?:while|when|with)\\s+(?:${powerTarget}\\s+)?(?:(?:is|are)\\s+)?(?:energized|live|powered(?:\\s+on)?|on|present)|under\\s+(?:live\\s+)?(?:power|load))\\.?$`,
  'i',
);
const negationOrOptional = /\b(?:without|no|not|never|zero|optional|unnecessary|needless|avoid\w*|skip\w*|bypass\w*|omit\w*|eliminat\w*|free\s+of|does\s+not|do\s+not|doesn't|don't|need\s+not|needn't|isn't|aren't|non-?disruptive|or)\b/i;
const directEnergized = /\b(?:(?:7|seven)[ -]*pin|hot[ -]*(?:swap\w*|plug\w*)|powered[ -]*on|power[ -]*on|(?:live|powered)[ -]*(?:maintenance|servic\w*|swap\w*|replac\w*|power|supply|mains|work|cabinet|display|module)|under (?:live )?(?:power|load)|uninterrupted (?:operation|playback|display|broadcast|service|power|running)|runs?\s+uninterrupted)\b|(?<!de-?)\benergiz\w*\b/i;
const electricalEnergyOrState = /\b(?:power\w*|mains|electric\w*|volt\w*|amp\w*|(?:draw(?:s|ing)?|carry(?:ing)?|conduct(?:s|ing)?|flow(?:s|ing)?|electrical|electric|mains|ac|dc|load|supply|input|line)\s+current|current\s+(?:flow\w*|draw\w*|pass\w*|load|supply|remains?|continues?|stays?)|circuit\w*|breaker\w*|busbar\w*|grid|feed|supply|shut[ -]?down|shut\s+down|outage|downtime|blackout|live|switched\s+on|turned\s+on|remains?\s+on|stays?\s+on|left\s+on|kept\s+on|still\s+on|running|active|lit|illuminated|emitting\s+light|on[- ]air|broadcast\w*|playback|video|signal|interrupt\w*|continuous\s+operation|normal\s+operation|stays?\s+bright|remains?\s+bright|charged|unplug\w*|de-?energiz\w*|disconnect\w*|isolat\w*)\b/i;
const maintenanceAction = /\b(?:servic\w*|maint\w*|replac\w*|swap\w*|remov\w*|extract\w*|repair\w*|chang\w*|pull\w*|open\w*|access\w*)\b/i;
const standaloneShutdownClaim = /\b(?:shut[ -]?down|shut\s+down|power[ -]?off|outage|downtime|blackout|de-?energiz\w*|power\s+cut|power\s+interruption)\b/i;
const extraction = /\b(?:extract\w*|remov\w*|replac\w*|withdraw\w*|pull\w* out|slide\w* out|come[s]? out)\b/i;

function isUnverifiedEnergizedServicing(text: string) {
  if (exactSafePowerOffBefore.test(text) || exactSafeOnlyAfterPowerOff.test(text) || exactSafeProhibition.test(text))
    return false;
  if (directEnergized.test(text)) return true;
  if (standaloneShutdownClaim.test(text) && negationOrOptional.test(text)) return true;
  const scrubbed = text.replace(benignElectricalNoun, ' ');
  return electricalEnergyOrState.test(scrubbed) && maintenanceAction.test(scrubbed);
}

function physicalReason(text: string) {
  if (isUnverifiedEnergizedServicing(text))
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
