import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { unzipSync, strFromU8 } from 'fflate';
import { engineeringGraphic, engineeringFiles } from '../packages/backend/src/studio/studio-engineering-vision.ts';
import { buildFigure } from '../packages/backend/src/studio/studio-figures.ts';
import { checkRights } from '../packages/backend/src/studio/studio-figure-auth.ts';
import { figureAuthorizationFailures } from '../packages/backend/src/studio/studio-figure-auth.ts';
import { rasterizeDeterministicFigure, renderDeterministicFigure } from '../packages/backend/src/studio/studio-figures-render.ts';

const layout = { kind: 'layer-stack' as const, columns: ['SMD', 'MiP'] as ('SMD' | 'MiP')[] };
const auth = { provenanceId: 'prov-1', rightsId: 'rights-1', licenseScope: 'US_EU_WEB' as const, site: 'US' as const };

test('V5-06 deterministic SVG and WebP use a fixed 1600x900 canvas', async () => {
  const first = renderDeterministicFigure(layout, 'LED packaging cross section', false);
  const second = renderDeterministicFigure(layout, 'LED packaging cross section', false);
  assert.equal(first, second);
  assert.match(first, /viewBox="0 0 1600 900" width="1600" height="900"/);
  const webp = await rasterizeDeterministicFigure(first);
  const metadata = await sharp(webp).metadata();
  assert.deepEqual([metadata.width, metadata.height], [1600, 900]);
});

test('four engineering panels export repeatable geometry and an offline storyboard from identical inputs', async () => {
  for (const [template, values] of [
    ['cabinet_fit', ['10 x 5 m', '960 x 960 mm']],
    ['port_load', ['COEX Test v1.2', '320 x 180 px', '10 x 5 cabinets', '650000 px', '8 bit', '60 Hz']],
    ['us_power', ['277/480 VAC 60 Hz', '100-240 VAC']],
    ['eu_scope', ['Commercial signage', 'EU indoor retail project']],
  ] as const) {
    const first = engineeringGraphic(template, [...values]);
    const repeated = engineeringGraphic(template, [...values]);
    assert.deepEqual(repeated, first);
    const image = await rasterizeDeterministicFigure(first.svg);
    assert.deepEqual(await rasterizeDeterministicFigure(repeated.svg), image);
    assert.doesNotMatch(first.svg, /<script|href=|<image/);
    const item = { draftId: 'd', draftVersion: 1, artifactId: 'a', assetId: 'm', template,
      purpose: 'storyboard' as const, factIds: values.map((_,i) => 'f' + i) };
    const bundle = engineeringFiles(item, first, image, { fixture: true });
    assert.deepEqual(engineeringFiles(item, first, image, { fixture: true }), bundle);
    const files = unzipSync(bundle);
    assert.equal(strFromU8(files['figure.svg']), first.svg);
    assert.ok(strFromU8(files['caption.vtt']).includes(first.caption));
    assert.equal(JSON.parse(strFromU8(files['figure.json'])).caption, first.caption);
    assert.ok(JSON.parse(strFromU8(files['receipt.json'])).inventory['figure.webp'].sha256);
    if (template === 'cabinet_fit') {
      assert.match(first.rows[1][1], /10 × 5 = 50/);
      assert.match(first.rows[2][1], /11 × 6 = 66/);
    }
    if (template === 'port_load') assert.match(first.rows[2][1], /rounded up to 5/);
  }
  assert.throws(() => engineeringGraphic('us_power', ['110 VAC', '100-240 VAC']));
  assert.throws(() => engineeringGraphic('eu_scope', ['Commercial VMS', 'EU retail']));
  assert.throws(() => engineeringGraphic('port_load', ['COEX', '640 x 480 px', '2 x 2 cabinets', '500000 px', '8 bit', '60 Hz']));
});

test('cabinet and full wall aspect ratios cannot be interchanged', async () => {
  const result = await buildFigure({ template: 'grid-sizer', params: {}, alt_en: 'Single cabinet', caption_en: '640x480 mm 16:9 cabinet' }, []);
  assert.equal(result.usable, false);
  assert.match(result.notes.join(' '), /4:3.*4 × 3.*16:9/);
  const wall = engineeringGraphic('cabinet_fit', ['2.56 x 1.44 m', '640 x 480 mm']);
  assert.match(wall.rows[1][1], /4 × 3 = 12/);
});

test('a rights ID on the draft cannot replace the ledger and its market, purpose and version checks', () => {
  const item = { ...auth, slot: 0, assetId: 'm1', evidenceLevel: 'schematic' as const, sourceSha256: '1'.repeat(64),
    derivedJpgSha256: '2'.repeat(64), webpPath: 'https://www.chipshowledusa.com/media/figures/m.webp', webpSha256: '3'.repeat(64) };
  const context = { draftId: 'd', draftVersion: 2, artifactId: 'a', site:'US' as const };
  const grant = { ...auth, ...context, site: 'us' as const, assetId: 'm1', sourceSha256: item.sourceSha256,
    evidenceSha256: '4'.repeat(64), owner: 'Test', portrait: 'not_applicable' as const, evidenceRef: 'e1',
    purposes: ['web' as const], expiresAt: null, revokedAt: null };
  const now = new Date('2026-12-21T00:00:00Z');
  assert.deepEqual(checkRights(null, item, context, 'web', now), ['MEDIA_AUTH_MISSING']);
  assert.deepEqual(checkRights(grant, item, context, 'web', now), []);
  assert.deepEqual(checkRights(grant, item, context, 'storyboard', now), ['MEDIA_AUTH_PURPOSE']);
  assert.deepEqual(checkRights(grant, item, { ...context, draftVersion: 3 }, 'web', now), ['MEDIA_AUTH_BINDING']);
  assert.deepEqual(checkRights({ ...grant, revokedAt: now.toISOString() }, item, context, 'web', now), ['MEDIA_AUTH_REVOKED']);
});

test('V5-06 authorization rejects missing, expired, revoked and cross-site rights', () => {
  assert.deepEqual(figureAuthorizationFailures(auth), []);
  assert.deepEqual(figureAuthorizationFailures({ ...auth, rightsId: undefined }), ['MEDIA_AUTH_INVALID']);
  assert.deepEqual(figureAuthorizationFailures({ ...auth, rightsId: '' }), ['MEDIA_AUTH_INVALID']);
  assert.deepEqual(figureAuthorizationFailures({ ...auth, expiresAt: '2026-01-01T00:00:00Z' }, new Date('2026-12-21T00:00:00Z')), ['MEDIA_AUTH_EXPIRED']);
  assert.deepEqual(figureAuthorizationFailures({ ...auth, revokedAt: '2026-12-20T00:00:00Z' }, new Date('2026-12-21T00:00:00Z')), ['MEDIA_AUTH_REVOKED']);
  assert.deepEqual(figureAuthorizationFailures({ ...auth, licenseScope: 'EU_WEB' }), ['MEDIA_AUTH_SCOPE']);
});
