import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DraftStatus, ReviewObservationCategory } from '@aihot/contracts/studio-ledger';
import { documentIdentity, evaluateStudioReviewMetrics, observation, reviewObservationCategorySchema } from '@aihot/backend/studio/studio-review';

const policy = { tier: 30, backtest_confirmed: true };
const draft = (id: string, status: DraftStatus = 'draft') => ({ id, status, document: { body_en: 'Reviewed text for ' + id } });
const legacy = { version: 1, substantive: false, categories: [], minutes: 2, full_review: true,
  missed_block: false, major_fact_error: false, note: 'Checked the source' };
const record = (d: ReturnType<typeof draft>, category?: ReviewObservationCategory, day = 1) => ({
  subject: 'studio-draft:' + d.id, created_at: new Date(Date.UTC(2026, 0, day)),
  after: { ...legacy, category, document_hash: documentIdentity(d.document) },
});

test('observed drafts qualify despite an untouched sibling, but every draft in review needs an observation', () => {
  const reviewed = Array.from({ length: 10 }, (_, i) => draft('reviewed-' + i));
  const records = reviewed.map(d => record(d));
  const sibling = draft('unused');
  const metrics = evaluateStudioReviewMetrics([...reviewed, sibling], records, [], policy);
  assert.equal(metrics.totalDrafts, 10);
  assert.equal(metrics.unadoptedDrafts, 1);
  assert.equal(metrics.observedDrafts, 10);
  assert.equal(metrics.unobservedDrafts, 0);
  assert.equal(metrics.complete, true);
  assert.equal(metrics.eligible20, true);
  assert.equal(metrics.interventionRate, 0);
  assert.equal(evaluateStudioReviewMetrics([sibling], [], [], policy).complete, false);
  for (const status of ['in_review', 'approved'] as const) {
    const missing = evaluateStudioReviewMetrics([...reviewed, { ...sibling, status }], records, [], policy);
    assert.equal(missing.totalDrafts, 11);
    assert.equal(missing.unobservedDrafts, 1);
    assert.equal(missing.complete, false);
    assert.equal(missing.eligible20, false);
    assert.equal(missing.interventionRate, null);
  }
});

test('private edits retain the last submitted review until the new text enters review', () => {
  const original = draft('edited', 'in_review');
  const reviewed = record(original);
  const submitted = { subject: reviewed.subject, after: { document_hash: reviewed.after.document_hash } };
  const edited = { ...draft(original.id), document: { body_en: 'Private changes' } };
  assert.equal(evaluateStudioReviewMetrics([edited], [reviewed], [submitted]).complete, true);
  assert.equal(evaluateStudioReviewMetrics([edited], [], [submitted]).unobservedDrafts, 1);
  const resubmitted = { ...edited, status: 'in_review' as const };
  const fresh = record(resubmitted);
  const latest = { ...submitted, after: { document_hash: fresh.after.document_hash } };
  assert.equal(evaluateStudioReviewMetrics([resubmitted], [reviewed], [latest]).complete, false);
  assert.equal(evaluateStudioReviewMetrics([resubmitted], [fresh], [latest]).complete, true);
});

test('categorized and legacy observations share a trend while minutes accrue only in their category', () => {
  assert.deepEqual(observation.parse(legacy), legacy);
  assert.equal(observation.parse({ ...legacy, category: null }).category, null);
  assert.equal(observation.safeParse({ ...legacy, category: 'other' }).success, false);
  const categories = ['verify_source', 'rewrite_candidate', 'ui_operation', 'specialist_check'] as const;
  for (const category of categories) {
    assert.equal(reviewObservationCategorySchema.parse(category), category);
    assert.equal(observation.parse({ ...legacy, category }).category, category);
  }
  const ordered = [...categories, 'verify_source', undefined] as const;
  const drafts = ordered.map((_, i) => draft(String(i)));
  const records = ordered.map((category, i) => record(drafts[i], category, i + 1));
  const metrics = evaluateStudioReviewMetrics(drafts, records, []);
  assert.deepEqual(metrics.minutesByCategory, { verify_source: 4, rewrite_candidate: 2, ui_operation: 2, specialist_check: 2 });
  assert.deepEqual(metrics.trend.map(item => item.category), ordered.map(c => c ?? null).reverse());
});
