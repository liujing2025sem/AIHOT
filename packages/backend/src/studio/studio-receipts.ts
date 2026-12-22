import { sql } from '../db.ts';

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
    FROM (${records}) receipts
    WHERE r->>'status'='published' AND r->>'visibility'='public'
      AND (r->>'wp_status'='publish' OR (r->>'wp_status' IS NULL AND r->>'url' ~ '^https?://'))
      ${scope === 'history' ? sql`` : sql`AND r->>'url' ~ '^https?://'`}`;
}
