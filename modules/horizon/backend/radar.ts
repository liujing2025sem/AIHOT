import { z } from 'zod';
import { sql, type Tx } from '@aihot/backend/db';
import { Conflict, audit } from '@aihot/backend/audit';
import { sha256, stableJson } from '@aihot/backend/lib/ids';
import { identityKeyForUrl } from '@aihot/backend/lib/url';
import { upsertMaterial } from '@aihot/backend/content/materials';
import { channels, type BatchReceipt, type SignalData } from '../contract.ts';
import { mergeSignal, parseBatch } from './parse.ts';
import { importRequest, readRun } from './runs.ts';

export async function importBatch(input: unknown, actor: string): Promise<BatchReceipt> {
  const request = importRequest.parse(input);
  const source =
    request.kind === 'upload'
      ? { items: request.items, label: '本地文件' }
      : await readRun(request.name, request.stage);
  const { rows, received, skipped } = parseBatch(source.items);
  const id = sha256(stableJson({ rows, received, skipped }));
  const { label } = source;
  return sql.begin(async (tx) => {
    const [batch] = await tx`INSERT INTO horizon_imports (id, label, received, skipped, added, refreshed, actor)
      VALUES (${id}, ${label}, ${received}, ${skipped}, 0, 0, ${actor})
      ON CONFLICT (id) DO NOTHING RETURNING id`;
    if (!batch) return { label, received, skipped, added: 0, refreshed: 0, repeated: true };
    const inserted = await tx<{ id: string }[]>`INSERT INTO horizon_signals (id, document, published_at)
      SELECT id, document, (document->>'publishedAt')::timestamptz
      FROM jsonb_to_recordset(${tx.json(rows.map(([id, document]) => ({ id, document })))}::jsonb) AS input(id text, document jsonb)
      ORDER BY id ON CONFLICT (id) DO NOTHING RETURNING id`;
    const created = new Set(inserted.map((r) => r.id));
    const known = new Map(rows.filter(([key]) => !created.has(key)));
    const previous = await tx<{ id: string; document: SignalData }[]>`
      SELECT id, document FROM horizon_signals WHERE id = ANY(${[...known.keys()]}::text[]) ORDER BY id FOR UPDATE`;
    const changes: { id: string; document: SignalData }[] = [];
    for (const row of previous) {
      const merged = mergeSignal(row.document, known.get(row.id)!);
      if (stableJson(merged) === stableJson(row.document)) continue;
      changes.push({ id: row.id, document: merged });
    }
    const refreshed = changes.length;
    if (refreshed)
      await tx`UPDATE horizon_signals AS h SET document=input.document,
      published_at=(input.document->>'publishedAt')::timestamptz, version=h.version+1
      FROM jsonb_to_recordset(${tx.json(changes)}::jsonb) AS input(id text, document jsonb) WHERE h.id=input.id`;
    const receipt = { label, received, skipped, added: inserted.length, refreshed, repeated: false };
    await tx`UPDATE horizon_imports SET added=${receipt.added}, refreshed=${refreshed} WHERE id=${id}`;
    await audit(actor, 'horizon.import', 'horizon-batch:' + id, null, null, receipt, { db: tx });
    return receipt;
  });
}

const decision = z
  .object({
    operation: z.enum(['saved', 'dismissed', 'inbox', 'material']),
    items: z
      .array(z.object({ id: z.string().regex(/^[0-9a-f]{64}$/), version: z.number().int().positive() }).strict())
      .min(1)
      .max(12)
      .refine((items) => new Set(items.map((item) => item.id)).size === items.length, '选择中有重复新闻'),
  })
  .strict();

async function toMaterial(tx: Tx, signal: SignalData) {
  const [linked] = await tx<
    { id: string }[]
  >`SELECT id FROM articles WHERE identity_key=${identityKeyForUrl(signal.url)}`;
  if (linked) return linked.id;
  const sourceId = 'horizon-' + sha256(signal.host).slice(0, 24);
  await tx`INSERT INTO sources (id, name, kind, config, tier, participation_mode, interval_minutes, enabled, health, tags)
    VALUES (${sourceId}, ${'Horizon / ' + signal.host}, 'external', '{}'::jsonb, 'T2', 'isolated', 1440, true, 'ok', ${['horizon']})
    ON CONFLICT (id) DO NOTHING`;
  const [source] = await tx`SELECT enabled, kind, participation_mode FROM sources WHERE id=${sourceId} FOR SHARE`;
  if (!source.enabled || source.kind !== 'external' || source.participation_mode !== 'isolated') {
    throw new Conflict('该来源已停用或配置有变，请先在信源配置中核对。');
  }
  const result = await upsertMaterial(
    {
      sourceId,
      url: signal.url,
      title: signal.title,
      publishedAt: new Date(signal.publishedAt),
      via: 'horizon',
      bodyStatus: 'none',
      backfill: 'horizon-import',
      excerpt: signal.excerpt || null,
      raw: { channels: signal.channels.map((c) => channels[c]) },
    },
    tx,
  );
  if (!result.created) throw new Conflict('原文刚刚被其他操作收录，请刷新后再关联。');
  const [isolated] = await tx`SELECT 1 FROM articles a WHERE a.id=${result.articleId}
    AND a.source_id=${sourceId} AND NOT EXISTS (SELECT 1 FROM publications p WHERE p.article_id=a.id)`;
  if (!isolated) throw new Conflict('原文匹配了已有的公开信源，本批未入库。请在信源管理中核对归属。');
  return result.articleId;
}

type Locked = { id: string; version: number; document: SignalData; state: string; article_id: string | null };

export async function decide(input: unknown, actor: string) {
  const { items, operation } = decision.parse(input);
  const wanted = new Map(items.map((i) => [i.id, i.version]));
  return sql.begin(async (tx) => {
    const rows = await tx<Locked[]>`SELECT id, version, document, state, article_id FROM horizon_signals
      WHERE id=ANY(${[...wanted.keys()]}::text[]) ORDER BY id FOR UPDATE`;
    if (rows.length !== items.length || rows.some((row) => row.version !== wanted.get(row.id))) {
      throw new Conflict('线索已更新，请刷新后再处理。');
    }
    const articles: string[] = [];
    for (const row of rows) {
      const state = operation === 'material' ? 'saved' : operation;
      const articleId =
        operation === 'material' ? (row.article_id ?? (await toMaterial(tx, row.document))) : row.article_id;
      if (articleId) articles.push(articleId);
      if (state === row.state && articleId === row.article_id) continue;
      await tx`UPDATE horizon_signals SET state=${state}, article_id=${articleId}, version=version+1 WHERE id=${row.id}`;
      await audit(
        actor,
        'horizon.' + operation,
        'horizon:' + row.id,
        null,
        { state: row.state, articleId: row.article_id },
        { state, articleId },
        { db: tx },
      );
    }
    return { articles };
  });
}
