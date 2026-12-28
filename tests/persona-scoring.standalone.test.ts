import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PERSONA_DIMENSIONS,
  personaWeighting,
  scorePersonaExperience,
} from '@aihot/contracts/persona-scoring';

const observed = (score: number) => PERSONA_DIMENSIONS.map((id) => ({
  id,
  score,
  state: 'proxy' as const,
  applicability: 'required' as const,
  evidenceIds: ['evidence-1'],
  sampleSize: 1,
  confidence: 0.7,
}));

test('persona scorecard keeps proxy, unknown and human-confirmed states separate', () => {
  const proxy = scorePersonaExperience({
    personaId: 'buyer',
    taskId: 'task-1',
    recordedAt: '2026-12-27T01:00:00.000Z',
    dimensions: observed(80),
    source: 'deterministic_audit',
    gate: 'pass',
  });
  assert.equal(proxy.weightedScore, 80);
  assert.equal(proxy.effectiveScore, 80);
  assert.equal(proxy.state, 'proxy_only');
  assert.deepEqual(personaWeighting('engineer'), {
    evidence_quality: 30,
    answer_usefulness: 15,
    task_completion: 30,
    reversibility: 15,
    human_care: 10,
  });
});

test('missing required evidence does not become a zero or a passing score', () => {
  const dimensions = observed(80).map((dimension, index) => index === 0
    ? { ...dimension, score: null, state: 'unknown' as const, evidenceIds: [] }
    : dimension);
  const scorecard = scorePersonaExperience({
    personaId: 'engineer',
    taskId: 'task-2',
    recordedAt: '2026-12-27T01:00:00.000Z',
    dimensions,
    source: 'deterministic_audit',
  });
  assert.equal(scorecard.weightedScore, null);
  assert.equal(scorecard.effectiveScore, null);
  assert.equal(scorecard.state, 'not_measured');
  assert.equal(scorecard.coverage, 0.8);
});

test('review gate applies a provisional ceiling and blocked gate is zero', () => {
  const review = scorePersonaExperience({
    personaId: 'marketing_operator',
    taskId: 'task-3',
    recordedAt: '2026-12-27T01:00:00.000Z',
    dimensions: observed(95),
    source: 'human_review',
    gate: 'review',
  });
  const blocked = scorePersonaExperience({
    personaId: 'marketing_operator',
    taskId: 'task-4',
    recordedAt: '2026-12-27T01:00:00.000Z',
    dimensions: observed(95),
    source: 'human_review',
    gate: 'blocked',
  });
  assert.equal(review.effectiveScore, 78);
  assert.equal(review.state, 'observed');
  assert.equal(blocked.effectiveScore, 0);
});
