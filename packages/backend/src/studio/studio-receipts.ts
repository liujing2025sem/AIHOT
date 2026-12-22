import type { EditorialDraft, Packet } from '@aihot/contracts/studio-handoff';
import { sql } from '../db.ts';

type AttributionDraft = Pick<EditorialDraft, 'brief' | 'body_en' | 'evidence'> & { source?: EditorialDraft['source'] };

// A quote shared by several snapshots cannot establish secondary credit by itself.
// A brief identifies sources directly. An update records which bound facts survived assembly.
export function publicationAttribution(packet: Pick<Packet, 'articles' | 'pitch'>, draft: AttributionDraft) {
  const { articles } = packet;
  const plan = packet.pitch?.fragments_plan;
  const ids = new Set<string>();
  const cited = new Set<string>();
  const evidence = draft.evidence.filter(({ quote }) => {
    const hits = articles.filter(a => a.title.includes(quote) || a.body_text?.includes(quote));
    for (const article of hits) cited.add(article.binding.article_id);
    if (hits.length === 1 && !plan?.fragments) ids.add(hits[0].binding.article_id);
    return hits.length > 0;
  });
  const primary = draft.source ?? articles.find(a => cited.has(a.binding.article_id))?.binding;
  if (primary) ids.add(primary.article_id);
  if (plan?.fragments) {
    const used = new Set(plan.fragments.flatMap(f => f.used_facts));
    for (const fact of plan.facts) if (fact.article_id && used.has(fact.id)) ids.add(fact.article_id);
  }
  const links = new Set(Array.from(draft.body_en.matchAll(/https?:\/\/[^\s<>)"']+/gi),
    m => m[0].replace(/[.,;:!?]+$/, '').replaceAll('&amp;', '&')));
  for (const { binding } of articles) if (links.has(binding.url)) ids.add(binding.article_id);
  const selected = draft.brief ? new Set(draft.brief.items.flatMap(item => item.sources.map(s => s.article_id))) : ids;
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
      ${scope === 'history' ? sql`, r->'source_ids' AS source_ids` : sql``}
    FROM (${records}) receipts
    WHERE r->>'status'='published' AND r->>'visibility'='public'
      AND (r->>'wp_status'='publish' OR (r->>'wp_status' IS NULL AND r->>'url' ~ '^https?://'))
      ${scope === 'history' ? sql`` : sql`AND r->>'url' ~ '^https?://'`}`;
}
