import { sql, type Tx } from '../db.ts';
import { storedStudioCovers, studioDeliveryConfirmed } from './studio-covers.ts';
import { studioDraft } from './studio.ts';
import { studioFigureLineage } from './studio-figure-lineage.ts';
import { reviewObservationCategorySchema } from './studio-review.ts';
import { studioWordPressDetail } from './studio-wordpress.ts';
import type { DraftStatus, ReviewObservationCategory, StudioCostBucket, StudioCostStatus, StudioDeliverablesSummary, StudioLedgerSummary } from '@aihot/contracts/studio-ledger';
export type { StudioDeliverablesSummary, StudioLedgerSummary } from '@aihot/contracts/studio-ledger';

export type DeliverablesInput = {
  draftId: string; taskId: string; version: number; status: DraftStatus; approvedVersion: number | null;
  figureSpecsCount: number;
  figureItems: StudioDeliverablesSummary['figures']['items'];
  cover: { revision: number; candidateCount: number; selectedHash: string | null; confirmed: boolean; confirmedVersion: number | null };
  wordpress: { syncedVersion: number | null; receiptState: 'pushed' | 'unknown' | 'mismatch' | 'blocked' | 'pending' | 'not_sent' | null; recoveryReady: boolean };
  socialDrafts: { id: string; platform: 'facebook' | 'linkedin'; language: 'en' | 'zh'; parentVersion: number; status: 'draft' | 'approved' }[];
};

function wordpressState({ receiptState, recoveryReady, syncedVersion }: DeliverablesInput['wordpress'], version: number) {
  if (receiptState === 'mismatch' || receiptState === 'blocked') return receiptState;
  if (recoveryReady || receiptState === 'pending' || receiptState === 'unknown') return 'pending_recovery';
  if (syncedVersion === null) return 'not_sent';
  return syncedVersion === version ? 'synced_current' : 'synced_stale';
}

export function evaluateStudioDeliverables(input: DeliverablesInput): StudioDeliverablesSummary {
  const { version, status, approvedVersion, cover, wordpress, socialDrafts } = input;
  const currentApproved = status === 'approved' && approvedVersion === version;
  const confirmed = currentApproved && cover.confirmed && cover.confirmedVersion === version;
  const currentVersionCount = socialDrafts.filter(post => post.parentVersion === version).length;
  return {
    prose: { version, status, approvedVersion, currentApproved },
    cover: { revision: cover.revision, candidateCount: cover.candidateCount, selectedHash: cover.selectedHash,
      state: cover.selectedHash ? (confirmed ? 'adopted_confirmed' : 'adopted_unconfirmed') : (confirmed ? 'none_confirmed' : 'none_unconfirmed') },
    figures: { configuredCount: input.figureSpecsCount, boundVersion: version, items: input.figureItems },
    bundle: { state: !currentApproved ? 'needs_approval' : confirmed ? 'ready' : 'needs_confirmation',
      confirmedVersion: cover.confirmedVersion, coverRevision: cover.revision },
    wordpress: { state: wordpressState(wordpress, version), syncedVersion: wordpress.syncedVersion },
    social: { total: socialDrafts.length, currentVersionCount, staleVersionCount: socialDrafts.length - currentVersionCount },
  };
}

export type LedgerAttemptInput = {
  receiptId: number; attempt: number; service: string; model: string | null; purpose: string; subject: string | null;
  status: 'pending' | 'received' | 'failed' | 'unknown'; cost: string | number | null; currency: string | null;
  editPlanRetry?: boolean;
  costBasis: 'actual' | 'estimated' | null; startedAt: string; finishedAt: string | null;
};
export type LedgerAuditInput = { id: number; action: string; createdAt: string; after: Record<string, unknown> | null };
export type StudioLedgerInput = {
  draftId: string; taskId: string; taskCreatedAt: string; taskReceivedAt: string | null; currentVersion: number; currentStatus: DraftStatus;
  figureSpecsCount: number; coverCandidateCount: number; selectedCoverHash: string | null; engineerReviewed: boolean;
  attempts: LedgerAttemptInput[]; audits: LedgerAuditInput[]; siblingDraftCount?: number;
};

export function parseCostMicros(cost: string | number | null | undefined): bigint | null {
  if (cost == null) return null;
  if (typeof cost === 'number') {
    if (!Number.isFinite(cost)) return null;
    cost = cost.toFixed(6);
  }
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(cost.trim());
  if (!match) return null;
  const [, sign, integer, fraction = ''] = match;
  const padded = fraction.padEnd(7, '0');
  const micros = BigInt(integer) * 1_000_000n + BigInt(padded.slice(0, 6)) + (padded[6] >= '5' ? 1n : 0n);
  return sign === '-' ? -micros : micros;
}

function costStatus(attempts: LedgerAttemptInput[], unverifiedAttempts: number): StudioCostStatus {
  if (!attempts.length) return 'none';
  if (unverifiedAttempts) return 'unverified';
  if (attempts.some(a => a.costBasis == null)) return 'unspecified_basis';
  return attempts.some(a => a.costBasis === 'estimated') ? 'includes_estimate' : 'actual_only';
}

function costBucket(attempts: LedgerAttemptInput[]): StudioCostBucket {
  const byCurrency = new Map<string, { actual: bigint; estimated: bigint; unspecified: bigint; total: bigint }>();
  let unverifiedAttempts = 0;
  for (const { cost, currency, costBasis } of attempts) {
    const micros = parseCostMicros(cost);
    const code = currency?.trim();
    if (micros === null || !code) {
      unverifiedAttempts++;
      continue;
    }
    const amounts = byCurrency.get(code) ?? { actual: 0n, estimated: 0n, unspecified: 0n, total: 0n };
    amounts.total += micros;
    amounts[costBasis ?? 'unspecified'] += micros;
    byCurrency.set(code, amounts);
  }
  const decimal = (micros: bigint) => {
    const digits = (micros < 0n ? -micros : micros).toString().padStart(7, '0');
    return (micros < 0n ? '-' : '') + digits.slice(0, -6) + '.' + digits.slice(-6);
  };
  return {
    byCurrency: Object.fromEntries([...byCurrency].map(([currency, amounts]) => [currency,
      { actual: decimal(amounts.actual), estimated: decimal(amounts.estimated), unspecified: decimal(amounts.unspecified), total: decimal(amounts.total) }] as const)),
    attemptCount: attempts.length, unverifiedAttempts, status: costStatus(attempts, unverifiedAttempts),
  };
}

function ledgerCosts({ attempts, taskId, siblingDraftCount: count }: StudioLedgerInput): StudioLedgerSummary['cost'] {
  const siblingDraftCount = Math.max(1, count ?? 1);
  const scopes = { exclusive: [] as LedgerAttemptInput[], sharedTask: [] as LedgerAttemptInput[], sharedPitch: [] as LedgerAttemptInput[] };
  for (const attempt of attempts) {
    const subject = attempt.subject;
    if (subject?.startsWith('studio-pitch:') || subject?.startsWith('studio-recommendation:')) scopes.sharedPitch.push(attempt);
    else if (siblingDraftCount > 1 && (subject === 'studio-task:' + taskId || subject?.startsWith('studio-fragment:' + taskId + ':'))) scopes.sharedTask.push(attempt);
    else scopes.exclusive.push(attempt);
  }
  const exclusive = costBucket(scopes.exclusive);
  const sharedTask = { ...costBucket(scopes.sharedTask), siblingDraftCount };
  const sharedPitch = costBucket(scopes.sharedPitch);
  const unverifiedAttempts = exclusive.unverifiedAttempts + sharedTask.unverifiedAttempts + sharedPitch.unverifiedAttempts;
  return { exclusive, sharedTask, sharedPitch, unverifiedAttempts, status: costStatus(attempts, unverifiedAttempts) };
}

// Worker completions also carry the initiating operator's actor.
const operatorActions = new Set([
  'studio.review.observation', 'studio.cover.upload', 'studio.cover.select', 'studio.cover.remove', 'studio.figure.select', 'studio.delivery.confirm',
  'studio.draft.save', 'studio.draft.apply-edit', 'studio.draft.approve', 'studio.draft.submit', 'studio.draft.return',
  'studio.draft.confirm', 'studio.draft.revision-cancelled', 'studio.draft.revision-recover', 'studio.task.create', 'studio.task.bind-materials',
]);

function ledgerTiming(input: StudioLedgerInput, audits: LedgerAuditInput[]) {
  const created = Date.parse(input.taskCreatedAt);
  let earliest = created;
  let latest = Math.max(created, input.taskReceivedAt ? Date.parse(input.taskReceivedAt) : created);
  const intervals: [number, number][] = [];
  for (const attempt of input.attempts) {
    const start = Date.parse(attempt.startedAt);
    const end = attempt.finishedAt ? Date.parse(attempt.finishedAt) : NaN;
    if (Number.isFinite(start)) {
      earliest = Math.min(earliest, start);
      latest = Math.max(latest, start);
    }
    if (Number.isFinite(end)) latest = Math.max(latest, end);
    if (end >= start) intervals.push([start, end]);
  }
  let backgroundWaitMs = 0, previousEnd = -Infinity;
  for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
    backgroundWaitMs += Math.max(0, end - Math.max(start, previousEnd));
    previousEnd = Math.max(previousEnd, end);
  }
  const observations = new Map<number, Record<string, unknown>>();
  let parallelOverlap = false;
  for (const { action, createdAt, after } of audits) {
    const time = Date.parse(createdAt);
    if (Number.isFinite(time)) {
      earliest = Math.min(earliest, time);
      latest = Math.max(latest, time);
    }
    if (action === 'studio.review.observation' && typeof after?.version === 'number') {
      observations.set(after.version, after);
    }
    if (operatorActions.has(action)) {
      parallelOverlap ||= intervals.some(([start, end]) => start < time && time < end);
    }
  }
  let operatorReviewMinutes: number | null = null;
  const reviewMinutesByCategory: Partial<Record<ReviewObservationCategory, number>> = {};
  for (const { minutes, category } of observations.values()) {
    if (typeof minutes !== 'number') continue;
    operatorReviewMinutes = (operatorReviewMinutes ?? 0) + minutes;
    const parsed = reviewObservationCategorySchema.safeParse(category);
    if (parsed.success) reviewMinutesByCategory[parsed.data] = (reviewMinutesByCategory[parsed.data] ?? 0) + minutes;
  }
  return { wallClockMs: Math.max(0, latest - earliest), backgroundWaitMs,
    operatorReviewMinutes, ...(Object.keys(reviewMinutesByCategory).length ? { reviewMinutesByCategory } : {}),
    specialistReviewRecorded: input.engineerReviewed, parallelOverlap };
}

export function summarizeStudioLedger(input: StudioLedgerInput): StudioLedgerSummary {
  const audits = input.audits.toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id - b.id);
  const approvals = new Set<number>(), pushes = new Set<number>(), confirmations = new Set<string>(), bundleVersions = new Set<number>();
  let duplicatePushes = 0, duplicateConfirmRequests = 0;
  for (const { action, after } of audits) {
    const version = after?.version;
    if (action === 'studio.draft.approve' && typeof version === 'number') approvals.add(version);
    if (action === 'studio.draft.wordpress' && after?.state === 'pushed' && typeof version === 'number') {
      if (pushes.has(version)) duplicatePushes++;
      pushes.add(version);
    }
    if (action === 'studio.delivery.confirm') {
      const confirmation = after?.confirmation as { version?: number; fingerprint?: string } | undefined;
      if (typeof confirmation?.version !== 'number' || typeof confirmation.fingerprint !== 'string') continue;
      const key = confirmation.version + ':' + confirmation.fingerprint;
      if (confirmations.has(key)) duplicateConfirmRequests++;
      confirmations.add(key);
      bundleVersions.add(confirmation.version);
    }
  }
  const versions = (items: Set<number>) => [...items].sort((a, b) => a - b);
  const { attempts } = input;
  return {
    units: {
      articles: { generated: 1, adopted: Number(approvals.size > 0), deliveredWordpress: Number(pushes.size > 0),
        adoptedVersions: versions(approvals), deliveredVersions: versions(pushes) },
      bundles: { confirmedVersions: versions(bundleVersions), confirmedCount: confirmations.size, duplicateConfirmRequests },
      images: { candidateCovers: input.coverCandidateCount, adoptedCovers: Number(!!input.selectedCoverHash), configuredFigures: input.figureSpecsCount },
    },
    attempts: { total: attempts.length, generationAttempts: attempts.filter(a => ['studio_editorial', 'studio_fragment', 'studio_revision'].includes(a.purpose)).length },
    cases: { adopted: input.currentStatus === 'approved' || approvals.size > 0, generatedUnadopted: approvals.size === 0,
      billedFailedOrUnknownAttempts: attempts.filter(a => (a.status === 'failed' || a.status === 'unknown') && (parseCostMicros(a.cost) ?? 0n) > 0n).length,
      partialRetryAttempts: attempts.filter(a => a.attempt > 1 || a.editPlanRetry || a.purpose === 'studio_fragment' || a.purpose === 'studio_revision' || a.subject?.includes(':rev:')).length,
      duplicateDeliveryRequests: duplicatePushes + duplicateConfirmRequests },
    cost: ledgerCosts(input),
    timing: ledgerTiming(input, audits),
  };
}

async function readReport(id: string, db: Tx) {
  const [draft] = await db<{
    taskId: string; version: number; status: DraftStatus; figureSpecsCount: number; engineerReviewed: boolean;
    pitchId: string | null; taskCreatedAt: string; taskReceivedAt: string | null; siblingDraftCount: number;
  }[]>`SELECT d.task_id AS "taskId", d.version, d.status,
    (SELECT count(*)::int FROM studio_drafts s WHERE s.task_id = d.task_id) AS "siblingDraftCount",
    CASE WHEN jsonb_typeof(d.document->'figures') = 'array' THEN jsonb_array_length(d.document->'figures') ELSE 0 END AS "figureSpecsCount",
    coalesce(t.request #>> '{pitch,engineer,mode}' = 'engineer', false) AS "engineerReviewed",
    coalesce(t.request #>> '{editorial_plan,card_id}',
      (SELECT id FROM studio_recommendations WHERE task_id = d.task_id ORDER BY created_at DESC LIMIT 1)) AS "pitchId",
    t.created_at::text AS "taskCreatedAt", t.received_at::text AS "taskReceivedAt"
    FROM studio_drafts d JOIN studio_tasks t ON t.id=d.task_id WHERE d.id=${id}`;
  if (!draft) return null;
  const { taskId, version, status, figureSpecsCount, pitchId } = draft;
  const draftSubject = 'studio-draft:' + id, taskSubject = 'studio-task:' + taskId;
  const [figureItems, cover, wordpress, socialDrafts, audits, attempts] = await Promise.all([
    studioFigureLineage(id, db),
    storedStudioCovers(id, db), studioWordPressDetail(id, db),
    db<DeliverablesInput['socialDrafts']>`SELECT id, document->>'platform' AS platform, document->>'language' AS language,
      parent_version AS "parentVersion", status FROM studio_social_drafts WHERE draft_id=${id}`,
    db<LedgerAuditInput[]>`SELECT id, action, created_at::text AS "createdAt",
      jsonb_build_object('version', after->'version', 'state', after->'state',
        'confirmation', after->'confirmation', 'minutes', after->'minutes', 'category', after->'category') AS after
      FROM audit_log WHERE subject IN (${draftSubject}, ${taskSubject})`,
    db<LedgerAttemptInput[]>`SELECT a.receipt_id AS "receiptId", a.attempt, a.service, a.model, r.purpose, r.subject,
      (r.purpose='studio_prep_edit_plan' AND r.logical_key LIKE '%:edit-plan-after-%') AS "editPlanRetry",
      a.status, a.cost::text, a.currency, a.cost_basis AS "costBasis", a.started_at::text AS "startedAt", a.finished_at::text AS "finishedAt"
      FROM receipt_attempts a JOIN receipts r ON r.id=a.receipt_id
      WHERE r.subject IN (${taskSubject}, ${draftSubject}) OR starts_with(r.subject, ${draftSubject + ':'})
        OR starts_with(r.subject, ${'studio-revision:' + id + ':'}) OR starts_with(r.subject, ${'studio-fragment:' + taskId + ':'})
        ${pitchId ? db`OR starts_with(r.subject, ${'studio-pitch:' + pitchId + ':'}) OR r.subject=${'studio-recommendation:' + pitchId}` : db``}`,
  ]);
  return {
    wordpress,
    deliverables: evaluateStudioDeliverables({ draftId: id, taskId, version, status, approvedVersion: wordpress.approvedVersion, figureSpecsCount, figureItems,
      cover: { revision: cover.revision, candidateCount: cover.candidates.length, selectedHash: cover.selectedHash,
        confirmed: studioDeliveryConfirmed(cover, version), confirmedVersion: cover.confirmation?.version ?? null },
      wordpress: { syncedVersion: wordpress.syncedVersion, receiptState: wordpress.receipt?.state ?? null, recoveryReady: wordpress.recoveryReady }, socialDrafts }),
    ledger: summarizeStudioLedger({ ...draft, draftId: id, currentVersion: version, currentStatus: status,
      coverCandidateCount: cover.candidates.length, selectedCoverHash: cover.selectedHash, attempts, audits }),
  };
}

const snapshot = 'isolation level repeatable read read only';

export function studioDraftReport(id: string) {
  return sql.begin(snapshot, async tx => {
    const report = await readReport(id, tx);
    return report && { deliverables: report.deliverables, ledger: report.ledger };
  });
}

export function studioDraftWithReport(id: string) {
  return sql.begin(snapshot, async tx => {
    const [draft, report] = await Promise.all([studioDraft(id, tx), readReport(id, tx)]);
    return draft && report && { ...draft, ...report };
  });
}
