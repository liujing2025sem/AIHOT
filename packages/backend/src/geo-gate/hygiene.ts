import type { Site } from '../kb-ingest/policy.ts';

// Seam-1 v2.0 patterns. Only the rule name leaves the scanner, never the matched PII.
const patterns = {
  CJK:/[\u3400-\u9fff]/,
  COMPETITOR:/\b(?:unishine|unishineled|absen|unilumin|daktronics|samsung|lg\b|roe\s*visual|ledx|leyard|liantronics|barco|sony|planar|aihot|hemao)\b/i,
  EMAIL:/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i,
  PHONE:/(?:\+\d{1,3}[\s.-]?)(?:\(?\d{2,4}\)?[\s.-]?){2,4}\d{3,4}/,
  CRM_ID:/\b[0-9a-f]{24}\b/, IBAN:/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/,
  OBSOLETE_VOLTAGE:/\b110\s*v\b/i, ZERO_DB:/\b0\s*db\b/i,
  INTERNAL_TOKEN:/\b(?:SPEC_CATALOG_BOUND|EXTERNAL_AUTHORITY_REF|UPSTREAM_SUPPLIER_REF|FIRST_PARTY_MEASURED|CFG-[a-f0-9]+|NEEDS_PM_VERIFY|UNKNOWN)\b/,
  WWW_EU:/www\.chipshow\.eu/i,
};
export function hygieneFailures(text:string, site:Site) {
  const errors = Object.entries(patterns).filter(([,pattern]) => pattern.test(text)).map(([id]) => id);
  if (site === 'EU' && /\b(?:UL\s*48|NFPA\s*70|NEC\b|FCC\s*Part\s*15|120V|208V|277V|AHJ)\b/i.test(text)) errors.push('REGION_TEXT');
  if (site === 'US' && /\b(?:CE\s+conformity|LVD\s+2014|EMC\s+2014|EN\s*55032|IEC\s*60364|EN\s*12966|230V|400V|50Hz)\b/i.test(text)) errors.push('REGION_TEXT');
  return errors;
}
