import { canonicalUrl } from '@aihot/contracts/geo-url';
import { inlineSourceUrls, inspectCanonicalSourceUrl } from '@aihot/contracts/provenance';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { z } from 'zod';
import { safeId, type EditorialDraft, type Packet } from '@aihot/contracts/studio-handoff';
import { sql } from '../db.ts';

type AttributionDraft = Pick<EditorialDraft, 'brief' | 'body_en' | 'evidence'> & { source?: EditorialDraft['source'] };

// Historical receipts supply only these fields. Do not load an entire editing packet to recover them.
const sourceEvidence = z.object({
  articles: z.array(z.object({
    binding: z.object({ article_id: safeId, url: z.url() }), title: z.string(), body_text: z.string().nullish(),
  })),
  primary: safeId.optional(), body: z.string(), quotes: z.array(z.string()),
  facts: z.array(z.object({ id: z.string(), article_id: z.string().nullish() })),
  used: z.array(z.string()).nullable(),
});

// Historical links also use alternate schemes and www. Keep that identity, after removing
// the same tracking parameters as the editorial check. Model selectors and PDF pages survive.
function citationKey(raw: string) {
  // Only use the scheme alias for matching. The actual source still has to pass HTTPS verification.
  const parsed = inspectCanonicalSourceUrl(raw.replace(/^http:/i,'https:'), ACTIVE_PACK.slot3Sources.registeredCmsQueryKeys);
  return canonicalUrl(parsed.ok ? parsed.canonicalUrl + (parsed.locator ?? '') : raw);
}

function creditedSources({ articles, primary, body, quotes, facts, used }: z.infer<typeof sourceEvidence>) {
  const ids = new Set<string>(), cited = new Set<string>(), matched = new Set<string>();
  // A common quote cannot identify a secondary source by itself.
  for (const quote of quotes) {
    if (!quote.trim()) continue;
    const hits = articles.filter(a => a.title.includes(quote) || a.body_text?.includes(quote));
    for (const article of hits) cited.add(article.binding.article_id);
    if (hits.length) matched.add(quote);
    if (hits.length === 1 && !used) ids.add(hits[0].binding.article_id);
  }
  if (used) {
    for (const fact of facts) if (fact.article_id && used.includes(fact.id)) ids.add(fact.article_id);
  }
  // An unparseable URL in prose cannot identify a source. Keep meaningful query and section keys.
  const links = new Set(inlineSourceUrls(body).filter(raw => URL.canParse(raw)).map(citationKey));
  const unique = articles.find(a => ids.has(a.binding.article_id));
  const linked = articles.filter(a => links.has(citationKey(a.binding.url))).map(a => a.binding.article_id);
  for (const id of linked) ids.add(id);
  const primaryId = primary ?? unique?.binding.article_id ?? articles.find(a =>
    ids.has(a.binding.article_id) && cited.has(a.binding.article_id))?.binding.article_id;
  if (primaryId) ids.add(primaryId);
  return { primaryId, matched, ids, linked };
}

export function historicalSourceIds(value: unknown) {
  const parsed = sourceEvidence.safeParse(value);
  if (!parsed.success) return null;
  return creditedSources(parsed.data).ids;
}

export function publicationAttribution(packet: Pick<Packet, 'articles' | 'pitch'>, draft: AttributionDraft) {
  const { articles } = packet;
  const plan = packet.pitch?.fragments_plan;
  const { primaryId, matched, ids, linked } = creditedSources({
    articles, primary: draft.source?.article_id, body: draft.body_en, quotes: draft.evidence.map(e => e.quote),
    facts: plan?.facts ?? [], used: plan?.fragments?.flatMap(f => f.used_facts) ?? null,
  });
  const primary = articles.find(a => a.binding.article_id === primaryId)?.binding;
  const evidence = draft.evidence.filter(e => matched.has(e.quote));
  const selected = draft.brief ? new Set([...linked, ...draft.brief.items.flatMap(item => item.sources.map(s => s.article_id))]) : ids;
  const decisions = articles.map(({ binding: { article_id } }) => selected.has(article_id)
    ? { article_id, decision: 'KEEP', reason_zh: '成稿使用了该来源。' }
    : { article_id, decision: 'SKIP', reason_zh: '仅供备选，成稿未采用。' });
  return { primary, evidence, decisions, sourceIds: [...selected] };
}

export const receiptAction = 'studio.publishing.receipt';
export const publicationPrefix = 'studio-publication:';
export type PublicReceipt = { id: string; draft: string; version: string; url: string };

// A story remains previously reported when withdrawn. Revenue requires the latest decision
// for the requested receipt, including withdrawals, before testing visibility.
export function publishedReceipts(scope: 'history' | { latest: ReturnType<typeof sql> }) {
  const records = scope === 'history'
    ? sql`SELECT after AS r FROM audit_log WHERE action=${receiptAction}`
    : sql`SELECT DISTINCT ON(subject) after AS r FROM audit_log
        WHERE action=${receiptAction} AND subject IN (${scope.latest}) ORDER BY subject,id DESC`;
  return sql`SELECT r->>'id' AS id,r->>'draft_id' AS draft,r->>'version' AS version,r->>'url' AS url
      ${scope === 'history' ? sql`, nullif(r->'source_ids','null'::jsonb) AS source_ids,
        CASE WHEN r->>'source_ids' IS NULL THEN r->>'content' END AS published_body` : sql``}
    FROM (${records}) receipts
    WHERE r->>'status'='published' AND r->>'visibility'='public'
      AND (r->>'wp_status'='publish' OR (r->>'wp_status' IS NULL AND r->>'url' ~ '^https?://'))
      ${scope === 'history' ? sql`` : sql`AND r->>'url' ~ '^https?://'`}`;
}
