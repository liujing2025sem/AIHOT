import { z } from 'zod';
import type { SourceRow } from '../sources/types.ts';
import type { DraftEvidenceItem, DraftEvidenceState, DraftEvidenceSummary, EditorialDraft, Packet } from '@aihot/contracts/studio-handoff';
import { inspectCanonicalSourceUrl } from '@aihot/contracts/provenance';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { audit, Conflict } from '../audit.ts';
import { sql, type Db } from '../db.ts';
import { clearReadCaches } from '../lib/cache.ts';
import { sha256 } from '../lib/ids.ts';
import { assertCollectEnabled } from '../sources/valve.ts';
import { refreshPublishedEvidence } from '../publication/publish.ts';
import { publicationAttribution } from '../studio/studio-receipts.ts';
import { samePage } from '../studio/studio-upgrade.ts';
import { verifyLiveSourceUrl } from './provenance.ts';

// A receipt is bound to immutable material attributes. Never trust a date returned by a writer.
const proofSchema = z.object({
  revision: z.number().int().positive(), url: z.url(),
  snapshot: z.hash('sha256'), content_sha256: z.hash('sha256'), body_sha256: z.hash('sha256'),
  source_published_at: z.union([z.literal('UNKNOWN'), z.iso.datetime()]),
  editorial_verified_at: z.iso.datetime(), anchor_quote: z.string().trim().min(8).max(220),
  canonical_url: z.url(), http_status: z.literal(200),
}).strict();

interface Material {
  id: string;
  url: string;
  title: string;
  body_status: string;
  body_text: string | null;
  revision: number;
  published_at: Date | null;
}

const compact = (text: string) => text.replace(/\s+/g, ' ').trim();
export const sourceDigest = (row: Pick<Material, 'title'|'body_status'|'body_text'>) =>
  sha256(JSON.stringify([row.title, row.body_status, row.body_text]));

export async function verifyMaterial(id: string, actor: string,
  fetcher?: NonNullable<Parameters<typeof verifyLiveSourceUrl>[1]>['fetcher']) {
  assertCollectEnabled();
  // Every completed check has a receipt, even if the evidence was already revoked or never verified.
  const subject = 'content:' + id;
  const latest = sql`SELECT max(id) AS check_id FROM audit_log WHERE subject=${subject} AND action='studio.material.verify'`;
  const [before] = await sql<(Material & {config: SourceRow['config']; check_id: string | null})[]>`
    SELECT a.id,a.revision,a.url,a.title,a.body_status,a.body_text,a.published_at,s.config,(${latest}) AS check_id
    FROM articles a JOIN sources s ON s.id=a.source_id WHERE a.id=${id}`;
  if (!before) return null;
  const original = compact(before.body_text ?? '');
  if (before.body_status !== 'ok' || original.length < 8) throw new Conflict('原文尚未补齐，不能核验。');
  const live = await verifyLiveSourceUrl(before.url, { fetcher, sourceConfig: before.config });
  // A timestamp from a feed or a prior scrape is not itself evidence of a publication date.
  const sameDate = live.ok && live.sourceDate.publishedAt?.getTime() === before.published_at?.getTime();
  const sameText = live.ok && live.pageText.includes(original);
  const snapshot = sourceDigest(before);
  const receipt = live.ok && sameText && sameDate ? proofSchema.parse({
    revision: before.revision, url: before.url, snapshot, content_sha256: live.contentSha256,
    canonical_url: live.canonicalUrl + (live.locator ?? ''), body_sha256: sha256(live.bodyText),
    anchor_quote: original.slice(0, 180), http_status: live.httpStatus,
    source_published_at: before.published_at?.toISOString() ?? 'UNKNOWN', editorial_verified_at: live.editorialVerifiedAt,
  }) : null;
  const notice = receipt ? '原文与材料一致，已记录核验时间。'
    : !live.ok ? live.reasonZh : !sameDate ? '原页发布日期与材料不一致或缺少依据，请核对来源日期。'
    : '原页已变化或无法逐字匹配，请核对材料版本。';
  let revokedNow = false;
  await sql.begin(async tx => {
    const [current] = await tx<(Material & { editorial_source: unknown })[]>`
      SELECT revision,url,title,body_status,body_text,published_at,editorial_source FROM articles
      WHERE id=${id} FOR UPDATE`;
    // Read after acquiring the lock so a check committed while waiting cannot be missed.
    const [last] = await tx<{check_id:string | null}[]>`${latest}`;
    if (!current || last.check_id !== before.check_id || current.revision !== before.revision || current.url !== before.url ||
        current.published_at?.getTime() !== before.published_at?.getTime() || sourceDigest(current) !== snapshot) {
      throw new Conflict('核验期间原文或凭证已变化，结果未保存。');
    }
    const previous = storedCheck.safeParse(current.editorial_source);
    const bound = previous.success && previous.data.revision === current.revision &&
      previous.data.url === current.url && previous.data.snapshot === snapshot &&
      previous.data.source_published_at === (current.published_at?.toISOString() ?? 'UNKNOWN');
    const reason = !live.ok ? live.errorCode : !sameText ? 'CONTENT_CHANGED' : 'DATE_CHANGED';
    // The verifier also uses SOFT_404_DETECTED for non-200 statuses. A rate limit, access
    // challenge, server error or a transport outage cannot revoke an existing publication.
    const definitive = live.ok || live.httpStatus === 404 || live.httpStatus === 410 ||
      (live.httpStatus === 200 && live.errorCode === 'SOFT_404_DETECTED') ||
      ((live.httpStatus === null || live.httpStatus === 200) &&
        ['HOMEPAGE_NOT_SOURCE', 'PROXY_REDIRECT_URL_FORBIDDEN', 'NON_SPECIFIC_URL'].includes(live.errorCode));
    const priorState = bound && 'state' in previous.data ? previous.data.state : null;
    const state = priorState === 'revoked' || definitive ? 'revoked' : 'pending';
    // Only a prior, matching verification establishes a link to public evidence. Historical
    // materials without that proof remain readable and cannot authorize a new delivery.
    if (receipt || (bound && state !== priorState)) {
      const next = receipt ?? {
        revision:current.revision, url:current.url, snapshot,
        source_published_at:current.published_at?.toISOString() ?? 'UNKNOWN',
        state, reason, checked_at:live.editorialVerifiedAt,
      };
      revokedNow = !receipt && state === 'revoked';
      await tx`UPDATE articles SET editorial_source=${tx.json(next)} WHERE id=${id}`;
      await refreshPublishedEvidence(tx, id, revokedNow);
    }
    await audit(actor,'studio.material.verify',subject,notice,null,
      receipt ?? {revision:before.revision,verified:false,reason,state:bound ? state : 'unverified'}, {db:tx});
  });
  if (revokedNow) clearReadCaches();
  return {verified:!!receipt, notice, receipt};
}

const storedCheck = proofSchema.or(proofSchema.pick({ revision:true, url:true, snapshot:true, source_published_at:true })
  .extend({state:z.enum(['pending','revoked']), reason:z.string(), checked_at:z.iso.datetime()}));
export { verifiedMaterialTime } from '../publication/scope.ts';

type CurrentMaterial = Material & {editorial_source:unknown};

// The same decision feeds the review screen and the locked delivery check.
// Verifying the original must not change packets already handed to a writer.
function materialEvidence(article: Packet['articles'][number], row: CurrentMaterial | undefined) {
  const b = article.binding;
  const published = b.published_at ?? 'UNKNOWN';
  const result = (state: DraftEvidenceState, material_verified_at: string | null = null) => ({ state, material_verified_at });
  if (!row || row.revision !== b.revision || row.url !== b.url ||
      (row.published_at?.toISOString() ?? 'UNKNOWN') !== published ||
      sourceDigest(row) !== b.content_sha256 || sourceDigest(article) !== b.content_sha256) {
    return result('changed_revision');
  }
  const parsed = storedCheck.safeParse(row.editorial_source);
  if (!parsed.success) return result('unverified');
  const proof = parsed.data;
  if (proof.revision !== row.revision || proof.url !== b.url || proof.snapshot !== b.content_sha256 ||
      proof.source_published_at !== published) return result('unverified');
  if ('state' in proof) return result(proof.state);
  if (row.body_status !== 'ok' || !compact(row.body_text ?? '').includes(proof.anchor_quote)) return result('unverified');
  return result(proof.editorial_verified_at === b.editorial_verified_at ? 'valid' : 'unverified', proof.editorial_verified_at);
}

async function evidenceItems(articles: Packet['articles'], db: Db, lock: boolean) {
  const ids = articles.map(a => a.binding.article_id);
  if (!ids.length) return [];
  const rows = await db<CurrentMaterial[]>`
    SELECT id,revision,url,title,body_status,body_text,published_at,editorial_source
    FROM articles WHERE id IN ${db(ids)} ORDER BY id ${lock ? db`FOR SHARE` : db``}`;
  const byId = new Map(rows.map(row => [row.id, row]));
  return articles.map(article => {
    const b = article.binding;
    return {
      ...materialEvidence(article, byId.get(b.article_id)),
      article_id:b.article_id, title:article.title, url:b.url,
      canonical_url_ok:inspectCanonicalSourceUrl(b.url, ACTIVE_PACK.slot3Sources.registeredCmsQueryKeys).ok,
      source_published_at:b.published_at ?? 'UNKNOWN', editorial_verified_at:b.editorial_verified_at ?? null,
    };
  });
}

export function deliveryMaterials(packet: Packet, draft: EditorialDraft) {
  const ids = new Set(publicationAttribution(packet,draft).sourceIds);
  const page = packet.pitch?.output_type === 'update' ? packet.pitch.existing_url :
    packet.editorial_plan?.action === 'update_page' ? packet.editorial_plan.existing_url : null;
  const original = page && packet.articles.find(a => samePage(a.binding.url, page));
  if (original) ids.add(original.binding.article_id);
  return ids;
}

/** Capture current receipts in one locked read. An operator must resolve every mismatch before syncing. */
export async function refreshedBindings(packet: Packet, draft: EditorialDraft, db: Db) {
  const ids = deliveryMaterials(packet, draft);
  const selected = packet.articles.filter(a => ids.has(a.binding.article_id));
  if (!ids.has(draft.source.article_id) || selected.length !== ids.size) throw new Conflict('已采用的原文已变更，请核对稿件。');
  const rows = await evidenceItems(selected, db, true);
  return selected.map(({binding},i) => {
    const item = rows[i];
    if (item.state === 'changed_revision') throw new Conflict('原文已变化，不能同步到旧稿，请重新核对。');
    if (!item.canonical_url_ok || !item.material_verified_at) throw new Conflict('有原文尚未核验或已撤销，请先核验全部已采用的材料。');
    return {...binding, editorial_verified_at:item.material_verified_at};
  });
}

export async function draftEvidenceSummary(packet: Packet, draft: EditorialDraft, db: Db): Promise<DraftEvidenceSummary> {
  const adoptedIds = deliveryMaterials(packet, draft);
  const adopted: DraftEvidenceItem[] = [];
  const candidates: DraftEvidenceItem[] = [];
  for (const item of await evidenceItems(packet.articles, db, false)) {
    if (adoptedIds.has(item.article_id)) adopted.push({...item, role:'adopted'});
    else candidates.push({...item, role:'candidate'});
  }
  return {adopted, candidates, adopted_ready:adopted.filter(item => item.state === 'valid' && item.canonical_url_ok).length,
    adopted_total:adoptedIds.size};
}

export async function requireVerifiedMaterials(packet: Packet, ids: readonly string[], db: Db) {
  const wanted = new Set(ids);
  const selected = packet.articles.filter(a => wanted.has(a.binding.article_id));
  if (!wanted.size || selected.length !== wanted.size) throw new Conflict('未绑定全部原文材料，不能对外发布。');
  for (const item of await evidenceItems(selected, db, true)) {
    if (item.state === 'revoked') throw new Conflict('所用原文证据已被撤销，快照已失效，不能继续对外交付。');
    if (item.state === 'pending') throw new Conflict('原文核验暂挂，交付凭证已失效，请重新核验。');
    if (item.state !== 'valid' || !item.canonical_url_ok) {
      throw new Conflict('原文尚未核验或快照已失效，请到材料详情核验原文后重新备料。');
    }
  }
}
