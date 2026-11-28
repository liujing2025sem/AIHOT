import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { z } from 'zod';
import { externalSchema, manifestSchema, packageFile } from '../studio/commercial-kb.ts';
import type { KbState, Region } from './policy.ts';

const field = z.string().refine(s => !s.includes('\0'), 'NUL in text');
const token = field.refine(s => s.length > 0 && s === s.trim(), 'invalid identifier');
const factSchema = z.strictObject({
  record_id:token, cfg_id:field, record_type:token, display_title:field, item_label:field,
  source_value:field, commercial_copy:field, record_status:token, use_permission:token,
  scope_text:field, source_family:field, requested_family:field, source_locator:field,
  source_doc_ref:field, source_snapshot_ref:field, source_url:field,
});
export type Fact = z.infer<typeof factSchema>;
export const originalStatuses = ['ORIGINAL_NUMBER_MATCHED', 'ORIGINAL_DOCUMENT_READ'];

export function resolveState(raw: string, map: ReadonlyMap<string,KbState>): KbState {
  return map.get(raw) ?? 'BLOCKED';
}

export function initialMapping(status: string): KbState {
  if (status.startsWith('HISTORICAL')) return 'RETIRED';
  return originalStatuses.includes(status) ? 'CANDIDATE' : 'BLOCKED';
}

// Scope and proposed commercial copy contain page/market hints. Patent IDs and source-document
// geography alone do not describe the market of the public claim.
function regionHint(f: Fact): Region {
  const context = f.scope_text + '\n' + f.commercial_copy;
  const us = /北美|美国|\b(?:US|USA|North America)\b/i.test(context);
  const eu = /欧洲|欧盟|\b(?:EU|Europe)\b/i.test(context);
  return us && eu ? 'US_EU' : us ? 'US' : eu ? 'EU' : 'UNSCOPED';
}

export async function readSnapshot(directory: string) {
  const root = await realpath(directory);
  const read = async (name: string) => (await readFile((await packageFile(root,name)).file,'utf8')).replace(/^\uFEFF/,'');
  const manifest = manifestSchema.strict().parse(JSON.parse(await read('manifest.json')));
  const rows: (Fact & {content_hash:string; region_scope:Region})[] = [];
  const ids = new Set<string>();
  const files = [...manifest.batchFiles,...manifest.externalFiles];
  if (new Set(files).size !== files.length) throw Error('Duplicate snapshot file');
  const lines = async (name: string) => (await read(name)).split(/\r?\n/).filter(s => s.trim());
  function unique(id: string) {
    if (ids.has(id)) throw Error('Duplicate evidence ID: ' + id);
    ids.add(id);
  }
  for (const name of manifest.batchFiles) {
    for (const line of await lines(name)) {
      const fact = factSchema.parse(JSON.parse(line));
      unique(fact.record_id);
      const content_hash = createHash('sha256').update(JSON.stringify(fact)).digest('hex');
      rows.push({...fact, content_hash, region_scope:regionHint(fact)});
    }
  }
  let external = 0;
  for (const name of manifest.externalFiles) {
    for (const line of await lines(name)) {
      const ref = externalSchema.strict().parse(JSON.parse(line));
      unique(ref.id);
      external++;
    }
  }
  if (rows.length !== manifest.recordCount || external !== manifest.externalCount) throw Error('Manifest count mismatch');
  const count = (key: 'record_type' | 'use_permission' | 'record_status' | 'region_scope') => {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row[key], (counts.get(row[key]) ?? 0) + 1);
    return Object.fromEntries(counts);
  };
  return {rows, totals:{shards:manifest.batchFiles.length, external, facts:rows.length,
    types:count('record_type'), permissions:count('use_permission'), statuses:count('record_status'), regions:count('region_scope')}};
}
