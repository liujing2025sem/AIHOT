import type { Site } from '../kb-ingest/policy.ts';

// Seam-1 v2.0 + Wave-12 Canonical v2.2 patterns. Only the rule name leaves the scanner, never the matched PII.
const patterns = {
  CJK:/[\u3400-\u9fff]/,
  COMPETITOR:/\b(?:unishine|unishineled|absen|unilumin|daktronics|samsung|lg\b|roe\s*visual|ledx|leyard|liantronics|barco|sony|planar|aihot|hemao|mingpu)\b/i,
  QUARANTINED_PATENT:/\bUS10009589B2\b|明普|禾茂/i,
  EMAIL:/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i,
  PHONE:/(?:\+\d{1,3}[\s.-]?)(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{3,4}/,
  CRM_ID:/\b[0-9a-f]{24}\b/, IBAN:/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/,
  OBSOLETE_VOLTAGE:/\b110[\s\-–]*v(?:ac|olts?)?\b/i, ZERO_DB:/\b0\s*db\b/i,
  INTERNAL_TOKEN:/\b(?:SPEC_CATALOG_BOUND|EXTERNAL_AUTHORITY_REF|UPSTREAM_SUPPLIER_REF|FIRST_PARTY_MEASURED|CFG-[a-f0-9]+|NEEDS_PM_VERIFY|UNKNOWN)\b/,
  WWW_EU:/www\.chipshow\.eu/i,
};

const EU_FORBIDDEN_US_REG = /\b(?:UL\s*48|UL\s*1433|NFPA\s*70|NEC(?:\s+Article)?\b|FCC\s*Part\s*15|120\s*V|208\s*V|240\s*V|277\s*V|60\s*Hz|AHJ|US\s+local\s+warehouse)\b/i;
const US_FORBIDDEN_EU_REG = /\b(?:CE(?:\s+conformity)?|UKCA|LVD|EMC|EN\s*55032|EN\s*60320|IEC\s*60364|\bErP\b|230\s*V|230\s*\/\s*400\s*V|400\s*V|50\s*Hz|Netherlands\s+EU\s+local\s+warehouse)\b/i;
const EN_12966_VMS_ONLY = /\bEN\s*12966\b/i;

export function hasMarketBasis(text:string) {
  return EU_FORBIDDEN_US_REG.test(text) || US_FORBIDDEN_EU_REG.test(text);
}

const jointUkConformity = /\b(?:EU|CE)\b[^.\n]{0,60}\b(?:covers?|applies to|and|also valid in)\s+(?:the\s+)?(?:UK|United Kingdom)\b|\b(?:UK|United Kingdom)\s+(?:and|under)\s+(?:the\s+)?EU\s+(?:compliance|conformity)\b/i;

export interface HygieneOptions {
  isVmsTopic?: boolean;
  ukProjectBasis?: boolean;
}

export function hygieneFailures(text:string, site:Site, options:HygieneOptions = {}) {
  const errors = Object.entries(patterns).filter(([,pattern]) => pattern.test(text)).map(([id]) => id);
  if (site === 'GLOBAL' && (EU_FORBIDDEN_US_REG.test(text) || US_FORBIDDEN_EU_REG.test(text))) errors.push('REGION_TEXT');
  if (site === 'EU') {
    const separateUkBasis = options.ukProjectBasis && /\b(?:UK|United Kingdom)\b/i.test(text) && !/\b(?:CE|EU|LVD|EMC)\b/i.test(text);
    if (EU_FORBIDDEN_US_REG.test(text) || jointUkConformity.test(text) || /\bUKCA\b/i.test(text) && !separateUkBasis)
      errors.push('REGION_TEXT');
  }
  if (site === 'US' && (US_FORBIDDEN_EU_REG.test(text) || EN_12966_VMS_ONLY.test(text))) errors.push('REGION_TEXT');
  if (!options.isVmsTopic && EN_12966_VMS_ONLY.test(text)) errors.push('VMS_STANDARD_MISUSE');
  return errors;
}

export function publicCopyIssue(text: string, locale: string) {
  if (/\baihot\b/i.test(text)) return 'PUBLIC_BRAND_LEAK';
  if (/^en(?:-|$)/i.test(locale) && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text))
    return 'CJK';
}
