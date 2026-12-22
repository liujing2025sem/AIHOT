import assert from 'node:assert/strict';
import test from 'node:test';
import { brandKnowledgeSyncWrite } from '@aihot/contracts/geo-v5';
import { mergeLockedNarratives } from '@aihot/backend/studio/geo-v5-kb-sync';

test('V5-05 import preserves locked narratives and keeps omitted records', () => {
  const current = [
    { entityId: 'P1', expression: 'Approved statement', locked: true },
    { entityId: 'P2', expression: 'Editable statement', locked: false },
  ];
  const merged = mergeLockedNarratives(current, [
    { entityId: 'P1', expression: 'Attempted overwrite', locked: false },
    { entityId: 'P2', expression: 'Updated statement', locked: false },
    { entityId: 'P3', expression: 'New statement', locked: true },
  ]);
  assert.deepEqual(merged, [
    current[0],
    { entityId: 'P2', expression: 'Updated statement', locked: false },
    { entityId: 'P3', expression: 'New statement', locked: true },
  ]);
});

test('V5-05 sync input requires the complete workspace, domain and market identity', () => {
  const valid = {
    requestId: '00000000-0000-4000-8000-000000000001',
    expectedRevision: 0,
    sourceBatchId: 'batch-20261221',
    identity: {
      workspaceId: 255,
      workspace: 'Chipshow Global LED Display',
      brand: 'Chipshow',
      domain: 'chipshow.com',
      market: 'global',
      samplingMarket: 'US',
    },
    narratives: [],
  };
  assert.equal(brandKnowledgeSyncWrite.parse(valid).identity.domain, 'chipshow.com');
  assert.equal(brandKnowledgeSyncWrite.parse(valid).identity.samplingMarket, 'US');
  assert.throws(() => brandKnowledgeSyncWrite.parse({ ...valid, identity: { ...valid.identity, market: 'us' } }));
  assert.throws(() => brandKnowledgeSyncWrite.parse({ ...valid, identity: { ...valid.identity, brand: 'Other' } }));
});

test('V5-05 sync input rejects duplicate narrative entities at the boundary', () => {
  const input = {
    requestId: '00000000-0000-4000-8000-000000000002',
    expectedRevision: 0,
    sourceBatchId: 'batch-20261221',
    identity: {
      workspaceId: 255,
      workspace: 'Chipshow Global LED Display',
      brand: 'Chipshow',
      domain: 'chipshow.com',
      market: 'global',
      samplingMarket: 'US',
    },
    narratives: [
      { entityId: 'P1', expression: 'One', locked: true },
      { entityId: 'P1', expression: 'Two', locked: true },
    ],
  };
  assert.throws(() => brandKnowledgeSyncWrite.parse(input));
});
