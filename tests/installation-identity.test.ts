import './setup.ts';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { ACTIVE_PACK_ID, LEGACY_INSTALLATION_PACK_ID } from '@aihot/site/pack';
import { sql, closeDb, one } from '@aihot/backend/db';
import {
  INSTALLATION_IDENTITY_KEY as key,
  assertInstallationIdentityMatch,
  verifyAndPersistInstallationIdentity as bind,
  verifyInstallationBeforeMigration as preflight,
} from '@aihot/backend/installation-identity';

after(closeDb);

test('a new pack cannot opt itself into legacy registration', () => {
  assert.throws(() => assertInstallationIdentityMatch(null, {
    activePackId: 'new-wp-site', hasExistingPublications: true, allowLegacyUnmarked: true,
  }), /INSTALLATION_PACK_MISMATCH/);
});

test('concurrent first starts use the same durable database identity, including after restart', async () => {
  await sql`DELETE FROM settings WHERE key = ${key}`;
  await preflight();
  const starts = await Promise.all(Array.from({ length: 5 }, () => bind()));
  const { identity } = await bind();
  assert.equal(identity.packId, ACTIVE_PACK_ID);
  assert.equal(identity.schemaVersion, 1);
  for (const start of starts) assert.deepEqual(start.identity, identity);
  await preflight();
  // Earlier v6 rows do not carry a schemaVersion. A restart should not rewrite them.
  const original = one(await sql`UPDATE settings SET value = value - 'schemaVersion' WHERE key = ${key} RETURNING value`);
  assert.deepEqual((await bind()).identity, original.value);
});

test('a competing first start cannot boot after another pack claims the database', async () => {
  await sql`DELETE FROM settings WHERE key = ${key}`;
  const other = { packId: 'another-pack', installationId: randomUUID(), initializedAt: new Date().toISOString(), databaseProfile: 'portable-v1' };
  const { rejected } = await sql.begin(async tx => {
    await tx`INSERT INTO settings (key, value) VALUES (${key}, ${tx.json(other)})`;
    const rejected = assert.rejects(bind(), /INSTALLATION_PACK_MISMATCH/);
    // Hold the competing insert until the guard is actually waiting on our uncommitted row.
    const deadline = Date.now() + 5000;
    for (;;) {
      const [waiter] = await tx`SELECT 1 FROM pg_locks
        WHERE NOT granted AND transactionid IN (SELECT transactionid FROM pg_locks WHERE pid = pg_backend_pid() AND granted)`;
      if (waiter) return { rejected };
      assert.ok(Date.now() < deadline, 'second connection did not reach the concurrent insert');
    }
  });
  await rejected;
  await assert.rejects(preflight(), /INSTALLATION_PACK_MISMATCH/);
  const result = spawnSync(process.execPath, ['scripts/migrate.ts'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /INSTALLATION_PACK_MISMATCH/);
  const { value } = one(await sql`SELECT value FROM settings WHERE key = ${key}`);
  assert.deepEqual(value, other);
  await sql`DELETE FROM settings WHERE key = ${key}`;
});

test('an invalid or mismatched persisted identity stops migrations and startup without rebinding', async () => {
  const { identity } = await bind();
  const opposite = identity.databaseProfile === 'portable-v1' ? 'legacy-primary' : 'portable-v1';
  for (const bad of [null, { ...identity, schemaVersion: 9 }, { ...identity, initializedAt: 'not-a-date' },
    { ...identity, installationId: 'not-a-uuid' }, { ...identity, databaseProfile: opposite }]) {
    await sql`UPDATE settings SET value = ${JSON.stringify(bad)}::text::jsonb WHERE key = ${key}`;
    await assert.rejects(preflight(), /INVALID_INSTALLATION_IDENTITY|INSTALLATION_PACK_MISMATCH/);
    await assert.rejects(bind(), /INVALID_INSTALLATION_IDENTITY|INSTALLATION_PACK_MISMATCH/);
    assert.deepEqual(one(await sql`SELECT value FROM settings WHERE key = ${key}`).value, bad);
  }
  await sql`DELETE FROM settings WHERE key = ${key}`;
});

test('an unmarked queue, saved settings, drafts in progress or seeded sources all require owner confirmation', async () => {
  await sql`DELETE FROM settings WHERE key = ${key}`;
  const refuse = async () => {
    await assert.rejects(preflight(), /INSTALLATION_PACK_MISMATCH/);
    await assert.rejects(bind(), /INSTALLATION_PACK_MISMATCH/);
    assert.equal((await sql`SELECT 1 FROM settings WHERE key = ${key}`).length, 0);
  };
  await sql`CREATE SCHEMA pgboss`;
  await sql`CREATE TABLE pgboss.job (id int)`;
  await sql`INSERT INTO pgboss.job VALUES (1)`;
  await refuse();
  await sql`DELETE FROM pgboss.job`;
  await sql`INSERT INTO settings (key, value) VALUES ('geo.previous', '{}')`;
  await refuse();
  await sql`DELETE FROM settings WHERE key = 'geo.previous'`;
  await sql`INSERT INTO studio_tasks (id, request, created_by) VALUES ('pending', '{}', 'editor')`;
  await refuse();
  await sql`DELETE FROM studio_tasks WHERE id = 'pending'`;
  await sql`INSERT INTO sources (id, name, kind) VALUES ('sample', 'Sample', 'external')`;
  await refuse();
  const { database } = one(await sql<{ database: string }[]>`SELECT current_database() AS database`);
  await assert.rejects(bind(sql, { packId: 'wrong-pack', database }), /INSTALLATION_PACK_MISMATCH/);
  await assert.rejects(bind(sql, { packId: ACTIVE_PACK_ID, database: 'another_db' }), /INSTALLATION_PACK_MISMATCH/);
  await refuse();
  if (ACTIVE_PACK_ID !== LEGACY_INSTALLATION_PACK_ID) {
    await assert.rejects(bind(sql, { packId: ACTIVE_PACK_ID, database }), /INSTALLATION_PACK_MISMATCH/);
    return;
  }
  await sql.begin(async tx => {
    await tx`CREATE TEMP TABLE schema_migrations (name text) ON COMMIT DROP`;
    await assert.rejects(bind(tx, { packId: ACTIVE_PACK_ID, database }), /INSTALLATION_PACK_MISMATCH/);
  });
  const result = spawnSync(process.execPath, [
    'packages/backend/src/installation-identity.ts', '--register-legacy', ACTIVE_PACK_ID, database,
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  const { identity } = await bind();
  assert.ok(result.stdout.includes(identity.installationId));
  assert.equal(identity.databaseProfile, 'legacy-primary');
  await preflight();
  assert.deepEqual((await bind()).identity, identity);
});
