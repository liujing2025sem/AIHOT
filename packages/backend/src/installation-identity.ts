// A site and its worker share a single database. Only a fresh install may claim it automatically.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { packIdSchema } from '@aihot/contracts/industry-pack';
import { ACTIVE_PACK_ID, LEGACY_INSTALLATION_PACK_ID } from '@aihot/site/pack';
import { closeDb, one, sql, type Db } from './db.ts';

export const INSTALLATION_IDENTITY_KEY = 'aihot_installation_identity';
const identitySchema = z.strictObject({
  schemaVersion: z.literal(1).optional(), // The first v6 bindings predate the version field.
  packId: packIdSchema,
  databaseProfile: z.enum(['legacy-primary', 'portable-v1']),
  installationId: z.uuid(),
  initializedAt: z.iso.datetime({ offset: true }),
});
export type InstallationIdentity = z.infer<typeof identitySchema>;
export type DatabaseProfile = InstallationIdentity['databaseProfile'];

export function assertInstallationIdentityMatch(
  stored: InstallationIdentity | null,
  opts: { activePackId?: string; hasExistingPublications?: boolean; allowLegacyUnmarked?: boolean } = {},
): { ok: true; effectiveProfile: DatabaseProfile } {
  const activePackId = opts.activePackId ?? ACTIVE_PACK_ID;
  const profile = activePackId === LEGACY_INSTALLATION_PACK_ID ? 'legacy-primary' : 'portable-v1';
  if (!stored) {
    if (opts.hasExistingPublications && !(opts.allowLegacyUnmarked && profile === 'legacy-primary')) {
      throw new Error('INSTALLATION_PACK_MISMATCH: unmarked database contains existing data. Check ownership and legacy registration in the v6 installation guide.');
    }
    return { ok: true, effectiveProfile: profile };
  }
  if (stored.packId !== activePackId || stored.databaseProfile !== profile) {
    throw new Error(`INSTALLATION_PACK_MISMATCH: database belongs to "${stored.packId}" (${stored.databaseProfile}), cannot boot "${activePackId}" (${profile}).`);
  }
  return { ok: true, effectiveProfile: stored.databaseProfile };
}

async function storedIdentity(db: Db) {
  const [row] = await db<{ value: unknown }[]>`SELECT value FROM settings WHERE key = ${INSTALLATION_IDENTITY_KEY}`;
  if (!row) return null;
  const identity = identitySchema.safeParse(row.value);
  if (!identity.success) throw new Error(`INVALID_INSTALLATION_IDENTITY: check settings.${INSTALLATION_IDENTITY_KEY} before startup`);
  return identity.data;
}

// Unpublished tasks, customer settings and pending jobs also indicate ownership. On a fresh
// database only the migration ledger and default budgets are populated. Older schemas vary.
async function hasInstallationData(db: Db) {
  const tables = await db<{ name: string }[]>`
    SELECT n.nspname || '.' || c.relname AS name
    FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
    WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition
      AND ((n.nspname = current_schema() AND c.relname NOT IN ('schema_migrations', 'budgets'))
        OR (n.nspname = 'pgboss' AND c.relname IN ('job', 'schedule')))`;
  const occupied = tables.reduce((condition, { name }) =>
    db`${condition} OR EXISTS (SELECT 1 FROM ${db(name)})`, db`false`);
  return one(await db<{ occupied: boolean }[]>`SELECT ${occupied} AS occupied`).occupied;
}

async function inspectInstallation(db: Db, settingsExist: boolean, allowLegacyUnmarked: boolean) {
  let stored = settingsExist ? await storedIdentity(db) : null;
  const occupied = !stored && await hasInstallationData(db);
  // A concurrent owner may have committed between the first read and the occupancy check.
  if (occupied && settingsExist) stored = await storedIdentity(db);
  const { effectiveProfile } = assertInstallationIdentityMatch(stored, { hasExistingPublications: occupied, allowLegacyUnmarked });
  return { stored, effectiveProfile };
}

/** Check before any DDL. A first install does not have the settings table yet. */
export async function verifyInstallationBeforeMigration(db: Db = sql) {
  const { ready } = one(await db<{ ready: boolean }[]>`SELECT to_regclass('settings') IS NOT NULL AS ready`);
  await inspectInstallation(db, ready, false);
}

/** Re-read the winner of a concurrent API / worker start, never the loser's proposed identity. */
export async function verifyAndPersistInstallationIdentity(db: Db = sql, legacy?: { packId: string; database: string }) {
  const { ready } = one(await db<{ ready: boolean }[]>`SELECT to_regclass('settings') IS NOT NULL AS ready`);
  if (!ready) throw new Error('INSTALLATION_SCHEMA_UNINITIALIZED: settings table missing; run npm run db:migrate before startup');
  if (legacy) {
    const { name, installed } = one(await db<{ name: string; installed: boolean }[]>`
      SELECT current_database() AS name, EXISTS (SELECT 1 FROM schema_migrations WHERE name = '0004_admin_ops.sql') AS installed`);
    if (!installed || legacy.database !== name || legacy.packId !== ACTIVE_PACK_ID || legacy.packId !== LEGACY_INSTALLATION_PACK_ID) {
      throw new Error('INSTALLATION_PACK_MISMATCH: registration requires the original installation ledger, legacy pack ID and exact database name');
    }
  }
  const { stored, effectiveProfile } = await inspectInstallation(db, true, !!legacy);
  if (stored) return { ok: true as const, identity: stored };
  const created: InstallationIdentity = {
    schemaVersion: 1, packId: ACTIVE_PACK_ID, databaseProfile: effectiveProfile,
    installationId: randomUUID(), initializedAt: new Date().toISOString(),
  };
  await db`
    INSERT INTO settings (key, value, updated_by)
    VALUES (${INSTALLATION_IDENTITY_KEY}, ${db.json(created)}, ${legacy ? 'legacy-registration' : 'installation-identity-guard'})
    ON CONFLICT (key) DO NOTHING`;
  const identity = await storedIdentity(db);
  if (!identity) throw new Error('INVALID_INSTALLATION_IDENTITY: no durable installation identity after registration');
  assertInstallationIdentityMatch(identity);
  return { ok: true as const, identity };
}

if (import.meta.main) {
  const [command, packId, database, ...extra] = process.argv.slice(2);
  if (command !== '--register-legacy' || !packId || !database || extra.length) {
    throw new Error('Usage: node packages/backend/src/installation-identity.ts --register-legacy <packId> <database>');
  }
  try {
    const { identity } = await verifyAndPersistInstallationIdentity(sql, { packId, database });
    console.log(`Verified installation ${identity.installationId} for ${identity.packId}.`);
  } finally { await closeDb(); }
}
