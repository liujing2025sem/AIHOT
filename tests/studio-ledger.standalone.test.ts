import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateStudioDeliverables, parseCostMicros, summarizeStudioLedger,
  type DeliverablesInput, type LedgerAttemptInput, type LedgerAuditInput, type StudioLedgerInput } from '@aihot/backend/studio/studio-ledger';

const draft: DeliverablesInput = {
  draftId: 'article', taskId: 'task', version: 3, status: 'approved', approvedVersion: 3, figureSpecsCount: 2, figureItems: [],
  cover: { revision: 4, candidateCount: 2, selectedHash: 'cover', confirmed: true, confirmedVersion: 3 },
  wordpress: { syncedVersion: 3, receiptState: 'pushed', recoveryReady: false },
  socialDrafts: [
    { id: 'a', platform: 'linkedin', language: 'en', parentVersion: 3, status: 'approved' },
    { id: 'b', platform: 'facebook', language: 'en', parentVersion: 1, status: 'draft' },
  ],
};
const approved = evaluateStudioDeliverables(draft);

test('a cover style change invalidates only cover confirmation', () => {
  assert.equal(approved.bundle.state, 'ready');
  assert.equal(approved.cover.state, 'adopted_confirmed');
  const cover = { ...draft.cover, revision: 5, confirmed: false, confirmedVersion: null };
  const change = evaluateStudioDeliverables({ ...draft, cover });
  assert.deepEqual(change, { ...approved, cover: { ...approved.cover, state: 'adopted_unconfirmed', revision: 5 },
    bundle: { state: 'needs_confirmation', coverRevision: 5, confirmedVersion: null } });
});

test('a factual edit rebinds figures, preserves cover choices and invalidates current approval, delivery and derivatives', () => {
  const edited: DeliverablesInput = { ...draft, version: 4, status: 'draft', cover: { ...draft.cover, confirmed: false, confirmedVersion: null } };
  const change = evaluateStudioDeliverables(edited);
  assert.deepEqual(change, {
    prose: { status: 'draft', currentApproved: false, version: 4, approvedVersion: 3 },
    figures: { configuredCount: 2, boundVersion: 4, items: [] }, social: { total: 2, currentVersionCount: 0, staleVersionCount: 2 },
    cover: { ...approved.cover, state: 'adopted_unconfirmed' }, bundle: { state: 'needs_approval', confirmedVersion: null, coverRevision: 4 },
    wordpress: { syncedVersion: 3, state: 'synced_stale' },
  });
  assert.equal(evaluateStudioDeliverables({ ...edited, cover: { ...edited.cover, revision: 5 } }).bundle.state, 'needs_approval');
});

test('recovery and retries preserve all artifact bindings, including a confirmed coverless package', () => {
  const coverless = { ...draft, cover: { ...draft.cover, selectedHash: null } };
  const noCover = evaluateStudioDeliverables(coverless);
  assert.equal(noCover.cover.state, 'none_confirmed');
  const retry = evaluateStudioDeliverables({ ...coverless, wordpress: { ...draft.wordpress, receiptState: 'pending', recoveryReady: true } });
  assert.deepEqual(retry, { ...noCover, wordpress: { syncedVersion: 3, state: 'pending_recovery' } });
  const stale = evaluateStudioDeliverables({ ...draft, version: 4, approvedVersion: 3, cover: { ...draft.cover, selectedHash: null } });
  assert.equal(stale.cover.state, 'none_unconfirmed');
  assert.equal(stale.wordpress.state, 'synced_stale');
  for (const [receiptState, expected] of [['unknown', 'pending_recovery'], ['pending', 'pending_recovery'], ['blocked', 'blocked'], ['mismatch', 'mismatch']] as const) {
    const value = evaluateStudioDeliverables({ ...draft, wordpress: { ...draft.wordpress, receiptState } });
    assert.equal(value.wordpress.state, expected);
  }
});

const at = (seconds: number) => new Date(Date.UTC(2026, 10, 21) + seconds * 1000).toISOString();
const input: StudioLedgerInput = { draftId: 'article', taskId: 'task', taskCreatedAt: at(0), taskReceivedAt: at(12), currentVersion: 3,
  currentStatus: 'draft', figureSpecsCount: 2, coverCandidateCount: 3, selectedCoverHash: 'cover', engineerReviewed: true, attempts: [], audits: [] };
const audit = (id: number, action: string, after: LedgerAuditInput['after'], seconds = id): LedgerAuditInput => ({ id, action, after, createdAt: at(seconds) });
const attempt = (patch: Partial<LedgerAttemptInput> = {}): LedgerAttemptInput => ({ receiptId: 17, attempt: 1, purpose: 'studio_editorial',
  subject: 'studio-task:task', service: 'model', model: null, status: 'received', cost: '0.100000', currency: 'CNY', costBasis: 'actual',
  startedAt: at(1), finishedAt: at(10), ...patch });

test('an offline generated article has one lineage, no adoption, no billed calls and unrecorded review time', () => {
  const ledger = summarizeStudioLedger(input);
  assert.deepEqual(ledger.units.articles, { generated: 1, adopted: 0, deliveredWordpress: 0, adoptedVersions: [], deliveredVersions: [] });
  assert.equal(ledger.cases.generatedUnadopted, true);
  assert.equal(ledger.cases.adopted, false);
  assert.equal(ledger.cost.status, 'none');
  assert.deepEqual(ledger.cost.exclusive.byCurrency, {});
  assert.equal(ledger.timing.operatorReviewMinutes, null);
});

test('distinct approvals, bundle fingerprints and verified pushes use their own units', () => {
  const ledger = summarizeStudioLedger({ ...input, audits: [
    ...[2, 2, 3].map((version, i) => audit(i, 'studio.draft.approve', { version })),
    ...['A', 'A', 'B'].map((fingerprint, i) => audit(i + 4, 'studio.delivery.confirm', { confirmation: { version: 2, fingerprint } })),
    audit(7, 'studio.delivery.confirm', { confirmation: { version: 3, fingerprint: 'A' } }),
    ...[2, 2, 3].map((version, i) => audit(i + 8, 'studio.draft.wordpress', { version, state: 'pushed' })),
    audit(11, 'studio.draft.wordpress', { version: 4, state: 'unknown' }),
  ] });
  assert.deepEqual(ledger.units, {
    articles: { generated: 1, adopted: 1, deliveredWordpress: 1, adoptedVersions: [2, 3], deliveredVersions: [2, 3] },
    bundles: { confirmedVersions: [2, 3], confirmedCount: 3, duplicateConfirmRequests: 1 },
    images: { candidateCovers: 3, adoptedCovers: 1, configuredFigures: 2 },
  });
  assert.equal(ledger.cases.adopted, true);
  assert.equal(ledger.cases.generatedUnadopted, false);
  assert.equal(ledger.cases.duplicateDeliveryRequests, 2);
});

test('failed and unknown bills, partial retries and exact currency totals survive aggregation', () => {
  const ledger = summarizeStudioLedger({ ...input, attempts: [
    attempt({ status: 'failed' }), attempt({ attempt: 2, cost: 0.2, costBasis: 'estimated', status: 'unknown' }),
    attempt({ receiptId: 18, currency: 'USD', cost: '0.000001', purpose: 'studio_fragment' }),
    attempt({ receiptId: 19, cost: null, purpose: 'studio_revision' }), attempt({ receiptId: 20, currency: null, subject: 'draft:rev:3' }),
  ] });
  assert.deepEqual(ledger.cost.exclusive, { byCurrency: { CNY: { actual: '0.100000', estimated: '0.200000', unspecified: '0.000000', total: '0.300000' },
    USD: { actual: '0.000001', estimated: '0.000000', unspecified: '0.000000', total: '0.000001' } }, attemptCount: 5, unverifiedAttempts: 2, status: 'unverified' });
  assert.equal(ledger.cost.unverifiedAttempts, 2);
  assert.equal(ledger.cases.billedFailedOrUnknownAttempts, 2);
  assert.equal(ledger.cases.partialRetryAttempts, 4);
  assert.equal(ledger.units.articles.generated, 1);
  assert.equal(ledger.attempts.generationAttempts, 5);
  const editPlan = summarizeStudioLedger({ ...input, attempts: [attempt({ purpose: 'studio_prep_edit_plan', editPlanRetry: true })] });
  assert.equal(editPlan.cases.partialRetryAttempts, 1);
  assert.equal(editPlan.attempts.generationAttempts, 0);
});

test('decimal costs round directly to signed micro-units, including above the safe integer range', () => {
  assert.equal(parseCostMicros(' +9007199254740993.123456 '), 9007199254740993123456n);
  assert.equal(parseCostMicros('1.9999995'), 2000000n);
  assert.equal(parseCostMicros('-0.00000051'), -1n);
  assert.equal(parseCostMicros('-0.0000004'), 0n);
  assert.equal(parseCostMicros(0), 0n);
  assert.equal(parseCostMicros(0.2), 200000n);
  for (const cost of [null, undefined, '', ' ', '1e3', '1.2.3', Infinity, NaN]) assert.equal(parseCostMicros(cost), null);
});

test('currency totals reconcile across actual, estimated and unspecified bases', () => {
  const attempts = ['CNY', 'USD'].flatMap(currency => [
    attempt({ currency, cost: '9007199254740993.123456' }),
    attempt({ currency, cost: '-1.0000005', costBasis: 'estimated' }),
    attempt({ currency, cost: '0.000006', costBasis: null }),
  ]);
  const { cost } = summarizeStudioLedger({ ...input, attempts });
  for (const currency of ['CNY', 'USD']) {
    const amounts = cost.exclusive.byCurrency[currency];
    assert.deepEqual(amounts, { actual: '9007199254740993.123456', estimated: '-1.000001', unspecified: '0.000006', total: '9007199254740992.123461' });
    assert.equal(parseCostMicros(amounts.actual)! + parseCostMicros(amounts.estimated)! + parseCostMicros(amounts.unspecified)!, parseCostMicros(amounts.total));
  }
});

test('cost status preserves missing bills, unknown bases and estimates even with zero cost', () => {
  const fixtures = [
    [[], 'none', 0],
    [[attempt({ cost: 0 })], 'actual_only', 0],
    [[attempt({ costBasis: 'estimated' })], 'includes_estimate', 0],
    [[attempt(), attempt({ cost: 0, costBasis: 'estimated' })], 'includes_estimate', 0],
    [[attempt({ costBasis: 'estimated' }), attempt({ costBasis: null })], 'unspecified_basis', 0],
    [[attempt({ costBasis: null }), attempt({ cost: 'oops' }), attempt({ currency: ' ' })], 'unverified', 2],
  ] as const;
  for (const [attempts, expected, missing] of fixtures) {
    const { cost } = summarizeStudioLedger({ ...input, attempts: [...attempts] });
    assert.equal(cost.status, expected);
    assert.equal(cost.exclusive.status, expected);
    assert.equal(cost.unverifiedAttempts, missing);
    if (attempts.some(a => a.costBasis === 'estimated')) assert.ok(!['actual_only', 'verified'].includes(cost.status));
  }
});

test('task costs change scope with siblings while draft and pitch calls keep their owners', () => {
  const attempts = ['studio-draft:article', 'studio-draft:article:cover', 'studio-revision:article:2',
    'studio-task:task', 'studio-fragment:task:0', 'studio-pitch:card:1', 'studio-recommendation:card'].map((subject, i) =>
    attempt({ subject, cost: String(2 ** i) }));
  for (const siblingDraftCount of [1, 3]) {
    const { cost } = summarizeStudioLedger({ ...input, siblingDraftCount, attempts });
    assert.equal('byCurrency' in cost, false);
    assert.equal(cost.sharedPitch.attemptCount, 2);
    assert.equal(cost.sharedPitch.byCurrency.CNY.total, '96.000000');
    assert.equal(cost.exclusive.attemptCount, siblingDraftCount === 1 ? 5 : 3);
    assert.equal(cost.exclusive.byCurrency.CNY.total, siblingDraftCount === 1 ? '31.000000' : '7.000000');
    assert.equal(cost.sharedTask.siblingDraftCount, siblingDraftCount);
    if (siblingDraftCount === 1) {
      assert.deepEqual(cost.sharedTask, { siblingDraftCount, byCurrency: {}, attemptCount: 0, unverifiedAttempts: 0, status: 'none' });
    } else {
      assert.equal(cost.sharedTask.attemptCount, 2);
      assert.equal(cost.sharedTask.byCurrency.CNY.total, '24.000000');
    }
  }
  const { cost } = summarizeStudioLedger({ ...input, siblingDraftCount: 3, attempts: [
    attempt({ subject: 'studio-draft:article' }), attempt({ cost: null }), attempt({ subject: 'studio-pitch:card:1', currency: null }),
  ] });
  assert.equal(cost.exclusive.status, 'actual_only');
  assert.equal(cost.status, 'unverified');
  assert.equal(cost.unverifiedAttempts, 2);
});

test('wall time, union of background intervals and latest human observation per version stay independent', () => {
  const ledger = summarizeStudioLedger({ ...input, attempts: [
    attempt({ startedAt: at(8), finishedAt: at(15) }), attempt(), attempt({ startedAt: at(4), finishedAt: at(6) }),
    attempt({ startedAt: at(20), finishedAt: at(22) }), attempt({ startedAt: at(25), finishedAt: null }),
    attempt({ startedAt: at(24), finishedAt: at(23) }),
  ], audits: [
    audit(7, 'studio.review.observation', { version: 2, minutes: 4 }, 30),
    audit(1, 'studio.review.observation', { version: 2, minutes: 9 }, 5),
    audit(3, 'studio.review.observation', { version: 1, minutes: 2 }),
  ] });
  assert.deepEqual(ledger.timing, { wallClockMs: 30000, backgroundWaitMs: 16000, operatorReviewMinutes: 6, specialistReviewRecorded: true, parallelOverlap: true });
  const boundaries = summarizeStudioLedger({ ...input, attempts: [attempt()], audits: [
    audit(1, 'studio.review.observation', { version: 1, minutes: 0 }, 1), audit(2, 'studio.draft.approve', { version: 2 }, 10),
    audit(3, 'studio.draft.revised', { version: 2 }, 5),
  ] });
  assert.equal(boundaries.timing.parallelOverlap, false);
  assert.equal(boundaries.timing.operatorReviewMinutes, 0);
});

test('pitch preparation before task creation contributes to the total wall time', () => {
  const attempts = [attempt({ subject: 'studio-pitch:card:1', startedAt: at(-20), finishedAt: at(10) })];
  const { timing } = summarizeStudioLedger({ ...input, attempts });
  assert.equal(timing.wallClockMs, 32000);
  assert.equal(timing.backgroundWaitMs, 30000);
  assert.ok(timing.wallClockMs >= timing.backgroundWaitMs);
  const earlierAudit = audit(1, 'studio.task.create', {}, -25);
  assert.equal(summarizeStudioLedger({ ...input, attempts, audits: [earlierAudit] }).timing.wallClockMs, 37000);
});

test('timing categories sum only the latest observation on each version', () => {
  const observe = (id: number, version: number, minutes: number | null, category?: string) =>
    audit(id, 'studio.review.observation', { version, minutes, category });
  const { timing } = summarizeStudioLedger({ ...input, audits: [
    observe(1, 1, 9, 'ui_operation'), observe(2, 1, 3, 'verify_source'), observe(3, 2, 5, 'verify_source'),
    observe(4, 3, 0, 'rewrite_candidate'), observe(5, 4, null, 'specialist_check'), observe(6, 5, 2, 'invalid'),
    observe(7, 6, 4, 'ui_operation'), observe(8, 6, 1),
  ] });
  assert.equal(timing.operatorReviewMinutes, 11);
  assert.deepEqual(timing.reviewMinutesByCategory, { verify_source: 8, rewrite_candidate: 0 });
});
