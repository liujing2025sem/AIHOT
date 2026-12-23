import { ACTIVE_PACK } from '@aihot/site/pack';
import { sha256 } from '../lib/ids.ts';
import type postgres from 'postgres';

const CANONICAL_OWNED_RE = new RegExp(ACTIVE_PACK.slot1Identity.canonicalOwnedHttps.pattern);
const EU_NON_WWW_BLOCK = ACTIVE_PACK.slot1Identity.euNonWwwBlock;
const EU_NON_WWW_RE = EU_NON_WWW_BLOCK ? new RegExp(EU_NON_WWW_BLOCK.pattern, 'i') : null;

export interface DerivedAtomInput {
  atomId: string;
  parentRecordId: string;
  atomType: 'SPEC_PARAM' | 'ANSWER';
  snippetText: string;
  regionScope: 'US' | 'EU' | 'US_EU' | 'GLOBAL';
  canonicalUrl: string;
  reviewer: string;
  publishable?: boolean;
}

/**
 * Opus 5.5 Derived Atomization (Migration 0115):
 * Extracts an atomic SPEC_PARAM / ANSWER child from a SOURCE_PROSE parent while keeping
 * the parent SOURCE_PROSE permanently publishable=false.
 */
export async function createDerivedAtom(db: postgres.Sql, input: DerivedAtomInput) {
  if (!input.atomId.trim() || !input.reviewer.trim() || !input.snippetText.trim()) {
    throw Error('atomId, reviewer, and snippetText are required');
  }
  if (!CANONICAL_OWNED_RE.test(input.canonicalUrl)) {
    throw Error(ACTIVE_PACK.slot1Identity.canonicalOwnedHttps.errorMessage);
  }
  if (input.regionScope === 'EU' && EU_NON_WWW_RE?.test(input.canonicalUrl)) {
    throw Error(EU_NON_WWW_BLOCK!.errorMessage);
  }
  const snippetSha256 = sha256(input.snippetText);

  return db.begin(async tx => {
    const [parent] = await tx`
      SELECT record_id, record_type, publishable
      FROM kb_records WHERE record_id = ${input.parentRecordId} FOR UPDATE`;
    if (!parent) throw Error('Unknown parent record: ' + input.parentRecordId);
    if (parent.record_type !== 'SOURCE_PROSE') {
      throw Error('Derived atomization requires SOURCE_PROSE parent');
    }
    if (parent.publishable) {
      throw Error('SOURCE_PROSE parent must never be publishable');
    }
    const [inserted] = await tx`
      INSERT INTO kb_derived_atoms
        (atom_id, parent_record_id, atom_type, snippet_text, snippet_sha256,
         region_scope, canonical_url, reviewer, publishable)
      VALUES
        (${input.atomId.trim()}, ${input.parentRecordId}, ${input.atomType},
         ${input.snippetText.trim()}, ${snippetSha256}, ${input.regionScope},
         ${input.canonicalUrl}, ${input.reviewer.trim()}, ${Boolean(input.publishable)})
      RETURNING atom_id, parent_record_id, snippet_sha256, publishable`;
    return inserted;
  });
}
