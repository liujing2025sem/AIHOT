import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scoreHorizonSignal } from '../modules/horizon/backend/scoring.ts';

const base = {
  title: 'Outdoor LED display procurement',
  excerpt: 'A buyer compares a specification and a cost range.',
  url: 'https://example.org/story',
  publishedAt: '2026-12-27T02:00:00.000Z',
  channels: ['rss'],
};

test('future Horizon signals are not rewarded as fresh', () => {
  const score = scoreHorizonSignal(base, new Date('2026-12-27T01:00:00.000Z'));
  assert.equal(score.axes.freshness, 0);
});

test('empty evidence objects do not inflate Horizon evidence scores', () => {
  const empty = scoreHorizonSignal({
    ...base,
    readings: [{ summary: 'Technical summary', blocks: [{}, {}], references: [{}, {}] }],
  }, new Date('2026-12-27T02:00:00.000Z'));
  const meaningful = scoreHorizonSignal({
    ...base,
    readings: [{ summary: 'Technical summary', blocks: [{ content: 'Measured boundary' }], references: [{ url: 'https://example.org/spec' }] }],
  }, new Date('2026-12-27T02:00:00.000Z'));
  assert.ok(meaningful.axes.evidenceRichness > empty.axes.evidenceRichness);
  assert.ok(meaningful.axes.geoCitation > empty.axes.geoCitation);
});
