// Public scope at read time. Every query that decides whether a report is public now,
// listed, selected, or evidence of its fact uses these predicates over `publications p` (and, for
// evidence, `fact_articles fa`); no other module spells visibility, the release time or the composite
// rule in SQL, and grouping takes the composite rule from here too. What a publication holds is
// derived once, at publish time, by publish.ts and rules.ts.
import { sql } from "../db.ts";
import { independentSelectedSources } from './rules.ts';
export { isEvidenceValidAt as isEvidenceActive } from "@aihot/contracts/provenance";

// Match the UTC/offset timestamp contract before asking PostgreSQL to validate the calendar.
// One malformed JSON receipt must not abort a whole public feed.
function validInstant(value: ReturnType<typeof sql>) {
  return sql`(${value} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$'
    AND pg_input_is_valid(${value}, 'timestamptz'))`;
}

// The hash uses the exact JSON tuple in sourceDigest, without PostgreSQL's separator spaces.
// Most historical articles have no receipt. Do not materialise their bodies for this check.
const materialMatches = sql`CASE WHEN a.editorial_source->>'revision' = a.revision::text
  AND a.editorial_source->>'url' = a.url AND a.body_status = 'ok'
  AND a.editorial_source->>'source_published_at' = coalesce(
    to_char(a.published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'UNKNOWN')
  THEN a.editorial_source->>'snapshot' = encode(sha256(convert_to(
    '[' || to_json(a.title)::text || ',' || to_json(a.body_status)::text || ',' || to_json(a.body_text)::text || ']', 'UTF8')), 'hex')
  ELSE false END`;

const verification: ReturnType<typeof sql> = sql`a.editorial_source->>'editorial_verified_at'`;
export const verifiedMaterialTime = sql`CASE WHEN ${materialMatches}
  AND NOT (a.editorial_source ? 'state') AND a.editorial_source->>'http_status' = '200'
  AND a.editorial_source->>'content_sha256' ~ '^[a-f0-9]{64}$'
  AND a.editorial_source->>'body_sha256' ~ '^[a-f0-9]{64}$'
  AND length(a.editorial_source->>'anchor_quote') >= 8 AND ${validInstant(verification)}
  THEN ${verification} END`;

// A publication never inherits another revision's verification, even under the same article ID.
export const boundPublication = sql`p.url = a.url AND EXISTS (
  SELECT 1 FROM analyses bound WHERE bound.id = p.analysis_id AND bound.article_id = a.id AND bound.input_revision = a.revision
)`;
export const verifiedAtColumn = sql`CASE WHEN ${boundPublication} THEN ${verifiedMaterialTime} END`;

/** No recorded limit keeps historical reports readable. A bad expiry or any revocation hides them. */
export function activeEvidenceCondition(now: Date) {
  const expiry: ReturnType<typeof sql> = sql`ev_an.output->>'provenance_expires_at'`;
  return sql`NOT EXISTS (
    SELECT 1 FROM articles a WHERE a.id = p.article_id AND a.editorial_source->>'state' = 'revoked'
      AND ${boundPublication} AND ${materialMatches}
  ) AND NOT EXISTS (
    SELECT 1 FROM analyses ev_an WHERE ev_an.id = p.analysis_id AND (
      nullif(ev_an.output->>'provenance_revoked_at', '') IS NOT NULL
      OR CASE
        WHEN nullif(${expiry}, '') IS NULL THEN false
        WHEN ${validInstant(expiry)} THEN (${expiry})::timestamptz < ${now}
        WHEN ${expiry} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND pg_input_is_valid(${expiry}, 'date')
          THEN (((${expiry})::date + 1)::timestamp AT TIME ZONE 'UTC') <= ${now}
        ELSE true
      END
    )
  )`;
}

/** These reports share their fact's display slot; independent sources keep their own selected card. */
export function foldableSelectionCondition() {
  return sql`(NOT p.selected OR p.source_id <> ALL(${independentSelectedSources()}::text[]))`;
}

/**
 * Only confirmed news enters p.selected (publish.ts). The release timestamp also supports
 * historical imports and ensures every outlet uses the same actual publication time.
 */
export function releasedCondition(now: Date) {
  return sql`(NOT p.selected OR p.visible_after <= ${now})`;
}

/** Listed on public surfaces at `now`: public, pool eligible, released, and active evidence. */
export function listedCondition(now: Date) {
  return sql`p.visibility = 'public' AND p.eligible AND ${releasedCondition(now)} AND ${activeEvidenceCondition(now)}`;
}

/** Story reports include older editorial material outside the pool, but never withdrawn, unreleased, or revoked content. */
export function storyReportCondition(now: Date) {
  return sql`p.visibility = 'public' AND s.participation_mode = 'editorial' AND ${releasedCondition(now)} AND ${activeEvidenceCondition(now)}`;
}

/** Seats and the ledger are settled before a scheduled release can appear on public surfaces. */
export function activeSelectionCondition(now: Date) {
  return sql`p.visibility = 'public' AND p.selected AND ${activeEvidenceCondition(now)}`;
}

/** Selected set as the website shows it (home timeline, reading groups, topics): every selected active report. */
export function selectedCondition(now: Date) {
  return sql`${activeSelectionCondition(now)} AND p.visible_after <= ${now}`;
}

/**
 * The selected set as machines receive it (v1, RSS, the sync ledger): the representative of ordinary
 * reports of each fact, plus any independently displayed selected articles (publish.ts settleSeats).
 */
export function seatedCondition(now: Date) {
  return sql`${selectedCondition(now)} AND p.seat`;
}

/** The report was published from a composite (multi-topic) analysis: it only mentions facts. */
export function compositeCondition() {
  return sql`EXISTS (SELECT 1 FROM analyses evidence_an WHERE evidence_an.id = p.analysis_id AND evidence_an.output->>'scope' = 'composite')`;
}

/**
 * The same rule over the latest analysis of report `article`, for grouping (recall, story roots,
 * consolidation) and for publish.ts when it picks a publication's fact. They decide from the newest
 * analysis, which `p.analysis_id` only points to once the publication is rebuilt from it, and recall
 * also meets reports without a publication. Missing scope is unknown, never composite.
 */
export function latestCompositeCondition(article: ReturnType<typeof sql>) {
  return sql`(SELECT scope_analysis.output->>'scope' = 'composite' FROM analyses scope_analysis
    WHERE scope_analysis.article_id = ${article}
    ORDER BY scope_analysis.input_revision DESC, scope_analysis.id DESC LIMIT 1) IS TRUE`;
}

/** The membership that may identify this article in publication and Studio selection. */
export function reportingMembership(article: ReturnType<typeof sql>) {
  return sql`SELECT fa.fact_id, f.story_id FROM fact_articles fa JOIN facts f ON f.id = fa.fact_id
    LEFT JOIN stories s ON s.id = f.story_id
    WHERE fa.article_id = ${article} AND NOT ${latestCompositeCondition(article)}
      AND fa.role IN ('primary', 'report') AND (s.id IS NULL OR s.merged_into IS NULL)
    ORDER BY (fa.role = 'primary') DESC, fa.created_at, fa.fact_id LIMIT 1`;
}

/**
 * Evidence for a later identity decision: not a composite and not explicitly withdrawn.
 * A summary-only report or one awaiting publication keeps its existing eligibility.
 * Historical memberships and judgements are retained independently of this predicate.
 */
export function groupingEvidenceCondition(article: ReturnType<typeof sql>) {
  return sql`NOT ${latestCompositeCondition(article)} AND NOT EXISTS (
    SELECT 1 FROM publications grouping_publication
    WHERE grouping_publication.article_id = ${article} AND grouping_publication.visibility = 'withdrawn')`;
}

/** `fa` links report `p` to a fact as evidence: a primary or report membership, never a composite. */
export function evidenceCondition() {
  return sql`fa.role <> 'mention' AND NOT ${compositeCondition()}`;
}

/**
 * Report `p` is still evidence of its own fact (`publications.fact_id`, written at publish time): a
 * membership removed or turned into a mention since then no longer counts.
 */
export function ownFactEvidenceCondition() {
  return sql`EXISTS (SELECT 1 FROM fact_articles fa WHERE fa.fact_id = p.fact_id AND fa.article_id = p.article_id AND ${evidenceCondition()})`;
}
