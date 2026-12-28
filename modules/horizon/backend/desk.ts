import { sql, one } from '@aihot/backend/db';
import { keywordMatch } from '@aihot/backend/admin/studio-question-match';
import { scoreHorizonSignal } from './scoring.ts';
import type { StudioQuestionRow } from '@aihot/backend/admin/studio-questions';
import {
  querySchema,
  type Batch,
  type Channel,
  type Desk,
  type Pulse,
  type Signal,
  type SignalData,
  type State,
} from '../contract.ts';

const score = sql`(CASE WHEN jsonb_array_length(document->'readings') = 1 THEN (document->'readings'->0->>'score')::numeric END)`;
const byTime = sql`published_at DESC, id`;
const sort = {
  latest: byTime,
  score: sql`${score} DESC NULLS LAST, ${byTime}`,
  discussion: sql`(document->>'comments')::int DESC, ${byTime}`,
};

export async function pulse(): Promise<Pulse> {
  const [counts, days, recent] = await Promise.all([
    sql<Omit<Pulse, 'days' | 'recent'>[]>`SELECT count(*)::int AS total,
      count(*) FILTER (WHERE state='inbox')::int AS inbox,
      count(*) FILTER (WHERE state='saved')::int AS saved,
      count(article_id)::int AS linked, count(DISTINCT document->>'host')::int AS hosts,
      count(${score})::int AS analyzed,
      (SELECT to_char(max(created_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') FROM horizon_imports) AS "lastImport" FROM horizon_signals`,
    sql<Pulse['days']>`WITH last_day AS (
      SELECT (max(published_at) AT TIME ZONE 'Asia/Shanghai')::date AS d FROM horizon_signals
    ), series AS (
      SELECT d - generate_series(0,13) AS d FROM last_day WHERE d IS NOT NULL
    ), edition AS (
      SELECT (published_at AT TIME ZONE 'Asia/Shanghai')::date AS d, id, document, published_at FROM horizon_signals
      WHERE published_at >= (SELECT (d-13)::timestamp AT TIME ZONE 'Asia/Shanghai' FROM last_day)
    ), ranked AS (
      SELECT d,id,document,row_number() OVER(PARTITION BY d ORDER BY ${byTime}) AS n FROM edition
    ) SELECT to_char(s.d,'YYYY-MM-DD') AS date, count(r.id)::int AS count,
      coalesce(jsonb_agg(jsonb_build_object('id',r.id,'title',document->>'title','host',document->>'host',
        'publishedAt',document->>'publishedAt','score',${score}) ORDER BY n) FILTER (WHERE n<=4), '[]'::jsonb) AS leads
    FROM series s LEFT JOIN ranked r USING(d) GROUP BY s.d ORDER BY s.d`,
    sql<Pulse['recent']>`SELECT id, document->>'title' AS title, document->>'host' AS host,
      document->>'publishedAt' AS "publishedAt", ${score} AS score
      FROM horizon_signals WHERE state='inbox' ORDER BY ${sort.score} LIMIT 4`,
  ]);
  return { ...one(counts), days, recent };
}

type Row = { id: string; document: SignalData; state: State; version: number; article_id: string | null };
const present = (row: Row): Signal => ({
  ...row.document,
  analysis: row.document.readings.length === 1 ? row.document.readings[0] : null,
  id: row.id,
  state: row.state,
  version: row.version,
  articleId: row.article_id,
  aihotScore: scoreHorizonSignal(row.document),
});

export async function desk(input: unknown): Promise<Desk> {
  const query = querySchema.parse(input);
  const { tab, channel, q, date, id } = query;
  const order = query.order === 'aihot' || query.sort === 'score' ? 'score' : query.sort ?? query.order;
  const state = tab === 'all' ? sql`true` : tab === 'material' ? sql`article_id IS NOT NULL` : sql`state=${tab}`;
  const match = sql`${state}
    AND ${channel ? sql`(document->'channels') ? ${channel}` : sql`true`}
    AND ${date ? sql`(published_at AT TIME ZONE 'Asia/Shanghai')::date = ${date}::date` : sql`true`}
    AND ${
      q
        ? sql`strpos(lower(concat_ws(' ', document->>'title',document->>'host',document->>'excerpt',
      (SELECT string_agg(concat_ws(' ',r->>'summary',r->>'tags'),' ') FROM jsonb_array_elements(document->'readings') r))), lower(${q})) > 0`
        : sql`true`
    }`;
  const pageSize = 20;
  const [summary, totals, batches, origins] = await Promise.all([
    pulse(),
    sql<{ count: number }[]>`SELECT count(*)::int AS count FROM horizon_signals WHERE ${match}`,
    sql<
      Batch[]
    >`SELECT received, added, refreshed, skipped, label, to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt"
      FROM horizon_imports ORDER BY created_at DESC, id LIMIT 6`,
    sql<{ channel: Channel; count: number }[]>`SELECT channel, count(*)::int AS count
      FROM horizon_signals, jsonb_array_elements_text(document->'channels') AS x(channel)
      GROUP BY channel ORDER BY count DESC, channel`,
  ]);
  const resultCount = one(totals).count;
  const page = Math.min(query.page, Math.max(1, Math.ceil(resultCount / pageSize)));
  const data = order === 'score'
    ? await sql<Row[]>`SELECT id, document, state, version, article_id FROM horizon_signals WHERE ${match} ORDER BY ${byTime}`
    : await sql<Row[]>`SELECT id, document, state, version, article_id FROM horizon_signals WHERE ${match} ORDER BY ${sort[order]} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
  const ordered = data.map(present);
  const rows = order === 'score'
    ? ordered.sort((a, b) => (b.aihotScore?.total ?? -1) - (a.aihotScore?.total ?? -1) || a.id.localeCompare(b.id)).slice((page - 1) * pageSize, page * pageSize)
    : ordered;
  const selected = id ? (rows.find((r) => r.id === id) ?? null) : (rows[0] ?? null);
  const related = selected ? await relatedQuestions(selected) : [];
  return {
    pulse: summary,
    query: { ...query, page },
    rows,
    selected,
    related,
    batches,
    origins,
    pageSize,
    resultCount,
  };
}

async function relatedQuestions(item: Signal) {
  const questions = await sql<Pick<StudioQuestionRow, 'id' | 'document'>[]>`
    SELECT id, document FROM studio_questions WHERE document->>'active'='true' ORDER BY updated_at DESC, id`;
  const terms = [item.title, item.excerpt, ...item.readings.flatMap((r) => r.tags)].join(' ');
  return questions
    .map(({ id, document }) => ({
      id,
      question: document.question,
      matches: keywordMatch(document, terms),
    }))
    .filter((q) => q.matches > 0)
    .sort((a, b) => b.matches - a.matches)
    .slice(0, 3);
}
