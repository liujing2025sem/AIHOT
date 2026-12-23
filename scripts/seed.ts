// Re-runnable. The selected pack owns new rows. Existing admin choices remain untouched.
import { z } from 'zod';
import { closeDb, sql } from '@aihot/backend/db';
import { hasCrawlRoster, industryData, sourceConfig } from '@aihot/backend/industry';
import { verifyAndPersistInstallationIdentity } from '@aihot/backend/installation-identity';
import { assertSupportedConfig } from '@aihot/backend/sources/config-keys';

async function seed(sources: typeof sourceConfig.sources) {
  await verifyAndPersistInstallationIdentity();
  for (const source of sources) assertSupportedConfig(source.kind, source.config);
  let added = 0;
  for (const s of sources) {
    const inserted = await sql`
      INSERT INTO sources (id, name, kind, config, tier, first_party, owner_entity_id, participation_mode, interval_minutes, tags, site_fulltext, syndicate_fulltext, enabled, next_fetch_at)
      VALUES (${s.id}, ${s.name}, ${s.kind}, ${sql.json(s.config)}, ${s.tier}, ${s.tier === 'T1'}, ${s.owner_entity_id},
              ${s.participation_mode}, ${s.interval_minutes}, ${s.tags}, ${s.site_fulltext}, ${s.syndicate_fulltext},
              ${s.enabled}, now())
      ON CONFLICT (id) DO NOTHING RETURNING id`;
    added += inserted.length;
  }
  console.log(`sources: ${added} added, ${sources.length - added} already there`);
}

export async function seedIndustrySources() {
  await seed(sourceConfig.sources);
}

// The offline pilot and its original install entry point share the same paused roster.
export async function seedPilotSources() {
  if (!hasCrawlRoster) throw Error('The active pack has no collection pilot.');
  const rows = z.object({ existing_source_refs: z.array(z.object({ source_id: z.string() })).min(1) })
    .parse(industryData('led-source-plan.json')).existing_source_refs;
  const paused = rows.map(({ source_id }) => {
    const row = sourceConfig.sources.find(s => s.id === source_id);
    if (!row) throw Error('Missing pilot source: ' + source_id);
    return { ...row, enabled: false, site_fulltext: false, syndicate_fulltext: false };
  });
  await seed(paused);
  return paused.map(row => row.id);
}

if (import.meta.main) {
  try { await seedIndustrySources(); } finally { await closeDb(); }
}
