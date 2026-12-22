import { decodeHTML } from 'entities';
import type { DowngradedClaim } from '@aihot/contracts/studio-interlock';
import type { BoundClaim } from '../geo-gate/index.ts';
import { regionCompatible, type GateConfig, type Site } from '../kb-ingest/policy.ts';

function plain(text: string) {
  return decodeHTML(text.replace(/<\/?(?:p|div|br|li|tr|td|th|caption|figcaption|blockquote|section|article|h[1-6])\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, ''))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^#{1,6}\s+/, '')
    .normalize('NFKC').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[*_\x60]/g, '').replace(/\s+/g, ' ').trim();
}

const dimension = /\b(?:\d+(?:[.,]\d+)?|seventy)\s*[- ]?\s*(?:(?:mm|cm|m|in|inches|inch|ft|feet|millimet(?:er|re)s?|centimet(?:er|re)s?)\b|[″′"])|\b(?:mm|cm|in|inches|inch|ft|feet|millimet(?:er|re)s?|centimet(?:er|re)s?|\(m\))\)?\s*(?:[:=]|\s)\s*\d+(?:[.,]\d+)?\b/i;
const serviceSpace = /\b(?:clearance|gap|travel|stroke|depth|opening|extraction|service space|withdrawal|standoff|headroom)\b/i;
// Fail-closed boundary: any unsigned physical maintenance/replacement claim or electrical-energy field-work claim
// is held unless the ENTIRE sentence (^...$, zero wildcards, finite closed vocabulary) matches an unconditional
// mains-isolation, live-work-prohibition, or pre-service drawing-check rule.
const benignServiceNoun = /\b(?:front\s+service\s+access|axial\s+front-service\s+module|service\s+(?:access|path|opening|instructions?|drawing|schematic|photograph|guide)|project\s+service)\b/gi;
const benignElectricalNoun = /\b(?:power\s+suppl(?:y|ies)|power(?:\s+and\s+data)?\s+cables?|power\s+rating|power\s+review|power\s+draw|supply\s+drawing|project\s+service)\b/gi;
const mainsTarget = '(?:the\\s+)?(?:mains(?:\\s+power)?|electrical\\s+supply|ac\\s+power|power)';
const hardwareUnit = '(?:the\\s+)?(?:cabinet|display|screen|wall|unit)';
const serviceUnit = '(?:(?:the|a|an)\\s+)?(?:power\\s+supply|receiving\\s+card|cabinet|display|screen|wall|module|modules|unit|rear\\s+cover|front\\s+cover)';
const mainsIsolateVerb = '(?:disconnect|isolate|shut\\s+down|shut\\s+off|power\\s+off|power\\s+down|turn\\s+off|switch\\s+off|de-?energize)';
const mainsIsolateGerund = '(?:disconnecting|isolating|shutting\\s+(?:down|off)|powering\\s+(?:off|down)|turning\\s+off|switching\\s+off|de-?energizing)';
const serviceVerb = '(?:service|servicing|maintain|maintaining|maintenance|replace|replacing|replacement|swap|swapping|remove|removing|removal|extract|extracting|extraction|repair|repairing|open|opening|access|accessing)';
const servicePassive = '(?:serviced|maintained|replaced|swapped|removed|extracted|repaired|opened|accessed)';
const serviceModifier = '(?:all|any|front|rear|module|cabinet|power\\s+supply|receiving\\s+card)';
const servicePhrase = `(?:${serviceModifier}\\s+){0,2}${serviceVerb}(?:\\s+${serviceUnit})?`;
const exactSafePowerOffBefore = new RegExp(
  `^(?:always\\s+)?(?:${mainsIsolateVerb}(?:\\s+and\\s+${mainsIsolateVerb})?\\s+${mainsTarget}\\s+(?:before|prior\\s+to)\\s+${servicePhrase}|de-?energize\\s+${hardwareUnit}\\s+(?:before|prior\\s+to)\\s+(?:(?:front|rear)\\s+)?(?:service|servicing|maintenance))\\.?$`,
  'i',
);
const exactSafeOnlyAfterPowerOff = new RegExp(
  `^only\\s+${serviceVerb}\\s+${serviceUnit}\\s+after\\s+${mainsIsolateGerund}\\s+${mainsTarget}\\.?$`,
  'i',
);
const exactSafeProhibition = new RegExp(
  `^(?:(?:${serviceUnit}\\s+)?(?:must\\s+not|cannot)\\s+be\\s+${servicePassive}|(?:never|do\\s+not|don't)\\s+${serviceVerb}(?:\\s+${serviceUnit})?)\\s+(?:(?:while|when|with)\\s+(?:(?:(?:${mainsTarget}|${hardwareUnit})\\s+)?(?:(?:is|are)\\s+)?(?:energized|live|powered(?:\\s+on)?|on)|${mainsTarget}\\s+(?:(?:is|are)\\s+)?present)|under\\s+(?:live\\s+)?(?:power|load))\\.?$`,
  'i',
);
const exactSafeDrawingCheck = new RegExp(
  `^(?:check|review|verify|confirm|inspect)\\s+(?:the\\s+)?(?:current\\s+|approved\\s+|latest\\s+)?(?:cabinet|frame|installation|service)\\s+drawing\\s+(?:before|prior\\s+to)\\s+${servicePhrase}\\.?$`,
  'i',
);
const directEnergized = /\b(?:(?:7|seven)[ -]*pin|hot[ -]*(?:swap\w*|plug\w*)|powered[ -]*on|power[ -]*on|(?:live|powered)[ -]*(?:maintenance|servic\w*|swap\w*|replac\w*|power|supply|mains|work|cabinet|display|module)|under (?:live )?(?:power|load)|uninterrupted (?:operation|playback|display|broadcast|service|power|running)|runs?\s+uninterrupted)\b|(?<!de-?)\benergiz\w*\b/i;
const electricalEnergyOrState = /\b(?:power\w*|mains|electric\w*|volt\w*|amp\w*|\d+(?:\.\d+)?\s*(?:v|vac|vdc|kv|a|amp|amps|w|kw|hz)|terminals?|(?:draw(?:s|ing)?|carry(?:ing)?|conduct(?:s|ing)?|flow(?:s|ing)?|electrical|electric|mains|ac|dc|load|supply|input|line)\s+current|current\s+(?:flow\w*|draw\w*|pass\w*|load|supply|remains?|continues?|stays?)|circuit\w*|breaker\w*|busbar\w*|grid|feed|supply|shut[ -]?down|shut\s+down|outage|downtime|blackout|live|switched\s+on|turned\s+on|remains?\s+on|stays?\s+on|left\s+on|kept\s+on|still\s+on|running|active|operational|functioning|on-?line|online|lit|illuminated|emitting\s+light|on[- ]air|broadcast\w*|playback|video|signal|interrupt\w*|continuous\s+operation|normal\s+operation|stays?\s+bright|remains?\s+bright|charged|unplug\w*|de-?energiz\w*|disconnect\w*|isolat\w*)\b/i;
const liveStateContinuity = /\b(?:live|operational|on[- ]air|uninterrupted|zero\s+downtime|no\s+(?:downtime|outage|blackout|shutdown|interruption)|(?:remains?|stays?|kept|left|still|continues?\s+(?:to\s+)?(?:be|run\w*|operat\w*|play\w*|display\w*|broadcast\w*|flow\w*|glow\w*|function\w*)|keeps?\s+(?:run\w*|operat\w*|play\w*|display\w*|broadcast\w*|glow\w*))\s+(?:active|running|powered|energized|on|on-?line|online|lit|illuminated|bright|functioning|working|at\s+\d+(?:\.\d+)?\s*(?:v|vac|vdc|kv|a|amp|amps|w|kw|hz))|(?:playback|video|signal|broadcast|display|screen|wall|cabinet|current|power|electricity)\s+(?:continues?|stays?\s+(?:on|active|running|bright|lit)|remains?\s+(?:on|active|running|bright|lit)))\b/i;
const maintenanceOperation = /\b(?:servic\w*|maint\w*|replac\w*|swap\w*|exchang\w*|interchang\w*|change-?out\w*|remov\w*|extract\w*|repair\w*|rework\w*|refit\w*|retrofit\w*|overhaul\w*|disassembl\w*|reassembl\w*|detach\w*|unmount\w*|dismount\w*|eject\w*|chang\w*\s+(?:(?:a|an|the)\s+)?(?:module|modules|power\s+supply|psu|receiving\s+card|card|cabinet|unit|display|screen|part|parts|component|components)|pull\w*\s+(?:out\s+)?(?:(?:a|an|the)\s+)?(?:module|modules|power\s+supply|psu|receiving\s+card|card|cabinet|unit|part|parts|component|components)|open\w*\s+(?:(?:a|an|the)\s+)?(?:cabinet|unit|display|screen|wall|rear\s+cover|front\s+cover|module|housing|enclosure|panel)|access\w*\s+(?:the\s+)?(?:power\s+supply|psu|receiving\s+card|module|modules|internals|wiring|terminals))\b/i;
const broadFieldWork = /\b(?:work\w*|intervention\w*|handling|troubleshoot\w*|adjust\w*|wiring|access\w*|open\w*|chang\w*|pull\w*)\b/i;
const standaloneShutdownClaim = /\b(?:shut[ -]?down|shut\s+down|power[ -]?off|power(?:ing)?\s+down|outage|downtime|blackout|de-?energiz\w*|unplug\w*|plugged\s+in|power\s+cut|power\s+interruption|breaker\s+(?:off|on|open\w*|clos\w*|trip\w*|isolation|disconnect\w*))\b/i;
const disconnectAction = /\b(?:disconnect\w*|isolat\w*|trip(?:ped|ping)?|shut(?:ting)?\s+off|power(?:ing)?\s+off|turn(?:ing)?\s+off|switch(?:ing)?\s+(?:off|on)|cut(?:ting)?(?:\s+off)?|(?:stay\w*|remain\w*|keep\w*|kept|leav\w*|left|still)\s+(?:connected|closed|supplied|fed|on))\b/i;
const powerSourceWord = /\b(?:mains|ac\s+power|electrical\s+supply|electric\w*\s+power|power\s+supply|power\s+feed|power\s+line|breaker|grid|wall\s+power|line\s+power|power)\b/i;
const mainsOnlyWord = /\b(?:mains|ac\s+power|electrical\s+supply|electric\w*\s+power|power\s+feed|power\s+line|breaker|grid|wall\s+power|line\s+power)\b/i;
const mainsStateWord = /\b(?:connect\w*|disconnect\w*|isolat\w*|open\w*|clos\w*|trip\w*|off|on|live|active|present|supplied|fed|shut|switch\w*|turn\w*)\b/i;
const extraction = /\b(?:extract\w*|remov\w*|replac\w*|withdraw\w*|pull\w* out|slide\w* out|come[s]? out)\b/i;

function isExactSafeInstruction(text: string) {
  return exactSafePowerOffBefore.test(text) || exactSafeOnlyAfterPowerOff.test(text)
    || exactSafeProhibition.test(text) || exactSafeDrawingCheck.test(text);
}

export function normalizePhysicalText(text: string) {
  return plain(text);
}

export function signedPhysicalTexts(claims: readonly BoundClaim[], site: Site, policy: GateConfig, requiredDocumentSha256?: string): Set<string> {
  return new Set(claims.filter(c => c.site === site && c.records.some(r =>
    r.normalized_state === 'VERIFIED' && r.publishable && ['ANSWER', 'SPEC_PARAM'].includes(r.record_type)
    && r.signed_physical_text === c.text
    && (!requiredDocumentSha256 || r.signed_document_sha256 === requiredDocumentSha256)
    && regionCompatible(r.region_scope, site, r.record_type, r.neutral_physical_spec, policy)))
    .map(c => plain(c.text)));
}

function physicalReason(text: string, allowUnsignedSafetyInstructions: boolean) {
  if (allowUnsignedSafetyInstructions && isExactSafeInstruction(text)) return undefined;
  const noUrls = text.replace(/https?:\/\/[^\s)]+/gi, ' ');
  const elecScrubbed = noUrls.replace(benignElectricalNoun, ' ');
  const svcScrubbed = noUrls.replace(benignServiceNoun, ' ');
  if (directEnergized.test(text)
    || liveStateContinuity.test(elecScrubbed)
    || standaloneShutdownClaim.test(text)
    || disconnectAction.test(text) && powerSourceWord.test(text)
    || mainsOnlyWord.test(text) && mainsStateWord.test(text)
    || electricalEnergyOrState.test(elecScrubbed) && (maintenanceOperation.test(svcScrubbed) || broadFieldWork.test(elecScrubbed)))
    return 'Connector configuration or energized servicing needs signed physical evidence.';
  if (dimension.test(text) && (serviceSpace.test(text) || /\b(?:70|seventy)[ -]*(?:mm|millimet)/i.test(text)))
    return 'The service dimension needs a signed measurement for this configuration.';
  const inspectionQuestion = /^(?:can|how (?:can|should|do)|what|which)\b.*\?$/i.test(text);
  if (/\b(?:guarantee\w*|assure\w*|zero|no rear)\b/i.test(text) && serviceSpace.test(text)
    || !inspectionQuestion && /\bfront(?:al)?\b/i.test(text) && extraction.test(text) && /\b(?:steel|frame|fully|full|guarantee\w*|can|allows?)\b/i.test(text))
    return 'Front extraction needs sign-off for the specified cabinet and frame.';
  if (maintenanceOperation.test(svcScrubbed))
    return 'Servicing or component-replacement claims need signed physical evidence.';
}

/** A promotion for a drawing or a different statement cannot sign a physical operation. */
export function downgradeUnverifiedPhysicalClaims(statements: readonly string[], claims: readonly BoundClaim[],
  site: Site, policy: GateConfig, options?: { allowUnsignedSafetyInstructions?: boolean; requiredDocumentSha256?: string }): DowngradedClaim[] {
  const allowUnsignedSafetyInstructions = options?.allowUnsignedSafetyInstructions ?? true;
  const signed = signedPhysicalTexts(claims, site, policy, options?.requiredDocumentSha256);
  const held = new Map<string, DowngradedClaim>();
  for (const original of statements) {
    const key = plain(original);
    const reason = physicalReason(key, allowUnsignedSafetyInstructions);
    if (reason && !signed.has(key)) held.set(key, {status:'PENDING', evidenceLevel:'schematic', reason, originalText:original});
  }
  return [...held.values()];
}
