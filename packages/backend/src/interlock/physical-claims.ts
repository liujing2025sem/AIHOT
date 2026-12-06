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
// with a maintenance action is held unless it is an unconditional single-clause safety rule.
const benignElectricalNoun = /\b(?:power suppl(?:y|ies)|power(?: and data)? cables?|power rating|power review|power draw|supply drawing|project service)\b/gi;
const multiClauseOrPermissive = /[,;:]|\b(?:although|though|unless|except|but|however|yet|whereas|or|may|can|could|might|discretion|optional|option|prefer\w*|choose|permitted|allowed|supported|possible|if\s+desired|without|skip\w*|avoid\w*|bypass\w*|omit\w*|eliminat\w*|unnecessary|needless|free\s+of|non-?disruptive)\b/i;
const liveWorkProhibited = /^(?:(?:always|technicians?|installers?|operators?|the\s+(?:cabinet|display|screen|module|unit|wall))\s+)?(?:never|do not|don't|must not|cannot|can't|not allowed to|prohibited from)\s+(?:be\s+|attempt\s+to\s+|perform\s+)?(?:servic\w*|maint\w*|replac\w*|swap\w*|remov\w*|extract\w*|repair\w*|work\w*|open\w*|touch\w*)\b/i;
const mandatoryPowerOffBefore = /^(?:(?:always\s+)?(?:disconnect|isolate|shut\s+down|shut\s+off|power\s+off|power\s+down|turn\s+off|switch\s+off|de-?energize|unplug)|(?:technicians?|installers?|operators?|you)\s+(?:must|shall)\s+(?:always\s+)?(?:disconnect|isolate|shut\s+down|shut\s+off|power\s+off|power\s+down|turn\s+off|switch\s+off|de-?energize|unplug))\b.*\b(?:before|prior\s+to)\b.*\b(?:servic\w*|maint\w*|replac\w*|swap\w*|remov\w*|extract\w*|repair\w*|open\w*|access\w*)\b/i;
const mandatoryOnlyAfterPowerOff = /^only\s+(?:servic\w*|maint\w*|replac\w*|swap\w*|remov\w*|extract\w*|repair\w*|open\w*|access\w*)\b.*\bafter\b.*\b(?:disconnect\w*|isolat\w*|shut\w*\s+(?:down|off)|power\w*\s+(?:off|down)|turn\w*\s+off|switch\w*\s+off|de-?energiz\w*|unplug\w*)\b/i;
const negationCue = /\b(?:no|not|never|zero|does\s+not|do\s+not|doesn't|don't|need\s+not|needn't|isn't|aren't)\b/i;
const directEnergized = /\b(?:(?:7|seven)[ -]*pin|hot[ -]*(?:swap\w*|plug\w*)|powered[ -]*on|power[ -]*on|(?:live|powered)[ -]*(?:maintenance|servic\w*|swap\w*|replac\w*|power|supply|mains|work|cabinet|display|module)|under (?:live )?(?:power|load)|uninterrupted (?:operation|playback|display|broadcast|service|power|running)|runs?\s+uninterrupted)\b|(?<!de-?)\benergiz\w*\b/i;
const electricalEnergyOrState = /\b(?:power\w*|mains|electric\w*|volt\w*|amp\w*|(?:draw(?:s|ing)?|carry(?:ing)?|conduct(?:s|ing)?|flow(?:s|ing)?|electrical|electric|mains|ac|dc|load|supply|input|line)\s+current|current\s+(?:flow\w*|draw\w*|pass\w*|load|supply|remains?|continues?|stays?)|circuit\w*|breaker\w*|busbar\w*|grid|feed|supply|shut[ -]?down|shut\s+down|outage|downtime|blackout|live|switched\s+on|turned\s+on|remains?\s+on|stays?\s+on|left\s+on|kept\s+on|still\s+on|running|active|lit|illuminated|emitting\s+light|on[- ]air|broadcast\w*|playback|video|signal|charged|unplug\w*|de-?energiz\w*|disconnect\w*|isolat\w*)\b/i;
const maintenanceAction = /\b(?:servic\w*|maint\w*|replac\w*|swap\w*|remov\w*|extract\w*|repair\w*|chang\w*|pull\w*|open\w*|access\w*)\b/i;
const standaloneShutdownClaim = /\b(?:shut[ -]?down|shut\s+down|power[ -]?off|outage|downtime|blackout|de-?energiz\w*|power\s+cut|power\s+interruption)\b/i;
const extraction = /\b(?:extract\w*|remov\w*|replac\w*|withdraw\w*|pull\w* out|slide\w* out|come[s]? out)\b/i;

function isUnverifiedEnergizedServicing(text: string) {
  if (!multiClauseOrPermissive.test(text)) {
    if (liveWorkProhibited.test(text) && !/\band\b/i.test(text)) return false;
    if (!negationCue.test(text) && (mandatoryPowerOffBefore.test(text) || mandatoryOnlyAfterPowerOff.test(text))) return false;
  }
  if (directEnergized.test(text)) return true;
  if (standaloneShutdownClaim.test(text) && (multiClauseOrPermissive.test(text) || negationCue.test(text))) return true;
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
