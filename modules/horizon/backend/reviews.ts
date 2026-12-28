import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { sql, type Tx } from '@aihot/backend/db';
import { audit, Conflict } from '@aihot/backend/audit';
import { stableJson, sha256 } from '@aihot/backend/lib/ids';
import { studioDraft } from '@aihot/backend/studio/studio';
import { stripTags, truncate } from '@aihot/backend/lib/text';
import { articleLink } from './parse.ts';
import {
  ballot,
  criteria,
  type Basis,
  type Briefing,
  type BriefSelection,
  type Choices,
  type Review,
  type ReviewPage,
  type ReviewSummary,
} from '../review.ts';
import type { SignalData } from '../contract.ts';

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const ids = z
  .array(hash)
  .min(1)
  .max(3)
  .refine((a) => new Set(a).size === a.length);
const selection = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('signals'), ids }).strict(),
  z.object({ kind: z.literal('draft'), id: z.uuid() }).strict(),
]);
const query = z
  .object({
    round: z.uuid().optional(),
    signals: z
      .string()
      .transform((s) => s.split(','))
      .pipe(ids)
      .optional(),
    draft: z.uuid().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length <= 1);
const start = z
  .object({
    question: z.string().trim().min(3).max(500),
    selection,
    stamp: hash,
  })
  .strict();
const candidate = z
  .object({
    code: hash,
    name: z.string().trim().min(1).max(96),
    body: z.string().trim().min(30).max(30000),
  })
  .strict();
const submit = z.object({ id: z.uuid(), candidates: z.tuple([candidate, candidate]) }).strict();
const vote = z.object({ id: z.uuid(), choices: ballot }).strict();

type Candidate = { name: string; body: string };
type Row = {
  id: string;
  packet: Briefing;
  code: string;
  created_by: string;
  candidates: [Candidate, Candidate] | null;
};

async function selectedSources(pick: BriefSelection, db: Tx): Promise<Basis[]> {
  if (pick.kind === 'draft') {
    const draft = await studioDraft(pick.id, db);
    if (!draft) throw new Conflict('稿件不存在。请重新选择。');
    const sources = draft.source_snapshots.map(({ title, binding, body_text }) => ({
      title,
      version: binding.revision,
      url: articleLink.parse(binding.url),
      publishedAt: binding.published_at,
      excerpt: truncate(stripTags(body_text ?? ''), 480),
    }));
    if (!sources.length || sources.some((s) => !s.excerpt)) throw new Conflict('请先补全本批原文，再准备盲评。');
    return sources;
  }
  const rows = await db<{ document: SignalData; version: number }[]>`
    SELECT document, version FROM horizon_signals WHERE id=ANY(${pick.ids}::text[]) ORDER BY id FOR SHARE`;
  if (rows.length !== pick.ids.length) throw new Conflict('新闻已变化，请回到雷达重新选择。');
  return rows.map(({ document: r, version }) => ({
    title: r.title,
    url: r.url,
    publishedAt: r.publishedAt,
    excerpt: r.excerpt,
    version,
  }));
}

async function preview(pick: BriefSelection, db: Tx) {
  const sources = await selectedSources(pick, db);
  return { selection: pick, sources, stamp: sha256(stableJson(sources)) };
}

function tally(votes: Choices[]) {
  const count = (key: keyof Choices) => {
    const result = { a: 0, tie: 0, b: 0 };
    for (const choices of votes) result[choices[key]]++;
    return result;
  };
  return {
    accuracy: count('accuracy'),
    expertise: count('expertise'),
    clarity: count('clarity'),
    value: count('value'),
    brand: count('brand'),
  };
}

async function readRound(id: string, actor: string): Promise<Review> {
  const [r] = await sql<Row[]>`SELECT * FROM horizon_reviews WHERE id=${id}`;
  if (!r) throw new Conflict('找不到这轮评审。');
  const context = {
    id,
    packet: r.packet,
    code: r.code,
    mine: actor === r.created_by,
    practice: actor.startsWith('dev:') || actor === r.created_by,
  };
  if (!r.candidates) return { ...context, bodies: null, result: null };
  const [left, right] = r.candidates;
  const bodies: [string, string] = [left.body, right.body];
  const [own] = await sql<
    { choices: Choices }[]
  >`SELECT choices FROM horizon_ballots WHERE review_id=${id} AND voter=${actor}`;
  if (!own) return { ...context, bodies, result: null };
  const votes = await sql<
    { choices: Choices }[]
  >`SELECT choices FROM horizon_ballots WHERE review_id=${id} AND voter<>${r.created_by} AND voter NOT LIKE 'dev:%'`;
  return {
    ...context,
    bodies,
    result: {
      names: [left.name, right.name],
      choices: own.choices,
      independent: votes.length,
      counts: tally(votes.map((v) => v.choices)),
    },
  };
}

export async function reviewPage(raw: unknown, actor: string): Promise<ReviewPage> {
  const p = query.parse(raw);
  const history = await sql<ReviewSummary[]>`
    SELECT r.id, r.packet->>'question' AS question, r.candidates IS NOT NULL AS prepared,
      r.created_by=${actor} AS mine, b.voter IS NOT NULL AS voted,
      to_char(r.created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD') AS date
    FROM horizon_reviews r LEFT JOIN horizon_ballots b ON b.review_id=r.id AND b.voter=${actor}
    ORDER BY r.created_at DESC, r.id LIMIT 50`;
  if (p.round) return { history, review: await readRound(p.round, actor), preview: null };
  const pick: BriefSelection | null = p.signals
    ? { kind: 'signals', ids: p.signals }
    : p.draft
      ? { kind: 'draft', id: p.draft }
      : null;
  return { history, review: null, preview: pick ? await sql.begin((tx) => preview(pick, tx)) : null };
}

export async function freezeQuestion(raw: unknown, actor: string) {
  const { question, selection: pick, stamp } = start.parse(raw);
  return sql.begin(async (tx) => {
    const current = await preview(pick, tx);
    if (current.stamp !== stamp) throw new Conflict('这批来源已更新，请刷新并核对摘录后重试。');
    if (current.sources.some((s) => !s.excerpt))
      throw new Conflict('存在仅有标题的线索。请补齐原文后从稿件发起。');
    const packet = { question, sources: current.sources, kind: pick.kind };
    const id = randomUUID();
    const code = sha256(stableJson(packet));
    await tx`INSERT INTO horizon_reviews (id, packet, code, created_by) VALUES (${id}, ${tx.json(packet)}, ${code}, ${actor})`;
    await audit(
      actor,
      'horizon.review.freeze',
      'horizon-review:' + id,
      null,
      null,
      { code, sources: packet.sources.length },
      { db: tx },
    );
    return { id };
  });
}

const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{Cf}]+/gu, '');

function hasSignature(body: string, names: string[]) {
  const plain = body.normalize('NFKC').replace(/\p{Cf}/gu, '');
  const label =
    /^\s*(?:author|writer|model|producer|作者|署名|撰稿人|模型)\s*[:：]|(?:written|generated|produced|drafted)\s+by\b/im;
  const byline = /^\s*(?:By|by)\s+[\p{Lu}][\p{Letter} \t.'’_-]{1,70}$/mu;
  const identifiers =
    /https?:\/\/|@|<[^>]+>|\b(?:gpt|chatgpt|gemini|claude|openai|anthropic|neon|astra|deepseek)(?=\d|\b)/i;
  return (
    label.test(plain) ||
    byline.test(plain) ||
    identifiers.test(plain) ||
    names.some((n) => normalize(plain).includes(n))
  );
}

export async function addCandidates(raw: unknown, actor: string) {
  const { id, candidates } = submit.parse(raw);
  const [a, b] = candidates;
  const names = candidates.map((c) => normalize(c.name));
  if (normalize(a.body) === normalize(b.body)) throw new Conflict('两份正文相同，请核对候选文件。');
  if (names.some((n) => !n) || names[0] === names[1]) throw new Conflict('请提供两个不同的来源标识。');
  if (candidates.some((c) => hasSignature(c.body, names))) {
    throw new Conflict('正文里有署名、链接、模型标识或标记，请先移除。');
  }
  return sql.begin(async (tx) => {
    const [r] = await tx<Row[]>`SELECT * FROM horizon_reviews WHERE id=${id} FOR UPDATE`;
    if (!r || r.created_by !== actor || r.candidates)
      throw new Conflict('仅发起人可为等待收稿的题目提交一次稿件。');
    if (candidates.some((c) => c.code !== r.code))
      throw new Conflict('题面编号不一致，请用相同的问题和材料重新准备。');
    const pair = (randomInt(2) ? [a, b] : [b, a]).map(({ name, body }) => ({ name, body }));
    await tx`UPDATE horizon_reviews SET candidates=${tx.json(pair)} WHERE id=${id}`;
    await audit(
      actor,
      'horizon.review.pair',
      'horizon-review:' + id,
      null,
      null,
      { received: pair.length },
      { db: tx },
    );
    return { id };
  });
}

export async function submitBallot(raw: unknown, actor: string) {
  const { id, choices } = vote.parse(raw);
  return sql.begin(async (tx) => {
    const [row] = await tx`INSERT INTO horizon_ballots (review_id, voter, choices)
      SELECT id, ${actor}, ${tx.json(choices)} FROM horizon_reviews WHERE id=${id} AND candidates IS NOT NULL
      ON CONFLICT (review_id,voter) DO NOTHING RETURNING review_id`;
    if (!row) throw new Conflict('本轮尚未收齐稿件，或已提交过评审。请刷新查看。');
    await audit(
      actor,
      'horizon.review.vote',
      'horizon-review:' + id,
      null,
      null,
      { dimensions: Object.keys(criteria).length },
      { db: tx },
    );
    return { id };
  });
}
