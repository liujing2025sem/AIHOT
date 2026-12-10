import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FLOW_WEIGHTS,
  SI_MATURE_DAYS,
  SI_MIN_PAGES,
  SCHEMA_VERSION,
  belongsToSite,
  checkState,
  configWrite,
  dimensions,
  geoPlan,
  generateWrite,
  geoSite,
  lampState,
  offlineAudit,
  ruleIds,
  runWrite,
} from '@aihot/contracts/geo-v4';

test('the frozen score weights and SI observation contract are complete', () => {
  assert.deepEqual(Object.keys(FLOW_WEIGHTS), dimensions);
  assert.equal(
    Object.values(FLOW_WEIGHTS).reduce((a, b) => a + b, 0),
    100,
  );
  assert.deepEqual([SI_MIN_PAGES, SI_MATURE_DAYS, SCHEMA_VERSION], [5, 28, 1]);
  assert.equal(Object.isFrozen(FLOW_WEIGHTS), true);
});
test('three sites, five rule states and eighteen ordered rules have no aliases', () => {
  assert.deepEqual(geoSite.options, ['global', 'us', 'eu']);
  assert.equal(new Set(ruleIds).size, 18);
  assert.deepEqual(checkState.options, ['PASS', 'FAIL', 'PENDING_PM', 'GRAY', 'NA']);
  assert.deepEqual(lampState.options, ['GREEN', 'YELLOW', 'RED', 'GRAY']);
  assert.equal(belongsToSite('https://chipshow.eu/equipment', 'us'), false);
  assert.equal(belongsToSite('https://www.chipshow.com/de/shop', 'global'), false);
  assert.equal(belongsToSite('https://www.chipshow.com/product/panel', 'global'), true);
});
const plan = { version: 1, cadenceDays: 14, concepts: [], engines: ['one'], targets: [] };
const id = '20123456-7890-4123-8123-123456789012';
test('every generator accepts only fact selectors and rejects authority-bearing input', () => {
  for (const kind of ['SCHEMA', 'FAQ', 'LLMS_TXT']) {
    const request = { kind, entityId: 'Panel', factIds: ['width'] };
    assert.ok(generateWrite.safeParse(request).success);
    for (const key of ['approved', 'publicAllowed', 'promotions', 'site', 'facts', 'value', 'unrecognized']) {
      assert.equal(generateWrite.safeParse({ ...request, [key]: true }).success, false);
    }
  }
});
test('writes reject client authority, unknown fields and duplicate engine slots', () => {
  const cfg = {
    requestId: id,
    expectedRevision: 0,
    plan,
    brand: { aliases: ['Chipshow'], competitors: [], narratives: [] },
  };
  assert.ok(configWrite.safeParse(cfg).success);
  assert.ok(!configWrite.safeParse({ ...cfg, brand: { ...cfg.brand, approved: true } }).success);
  assert.ok(!geoPlan.safeParse({ ...plan, engines: ['one', 'one'] }).success);
  assert.ok(
    !offlineAudit.safeParse({
      requestId: id,
      targetUrl: 'https://chipshow.eu/',
      pageKind: 'INDEX',
      source: { kind: 'PASTED_HTML', html: '<main>Hi</main>', status: 200 },
    }).success,
  );
  const start = '2026-12-01T00:00:00Z',
    end = '2026-12-08T00:00:00Z';
  const answer = { conceptId: 'c1', engineId: 'one', observedAt: start, text: 'Observed response' };
  assert.ok(
    !runWrite.safeParse({
      requestId: id,
      planVersion: 1,
      windowStart: start,
      windowEnd: end,
      answers: [answer, answer],
    }).success,
  );
});
