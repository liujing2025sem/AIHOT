import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { test } from 'node:test';
import { migrationPlan } from '../scripts/migration-safety.ts';

const tables = [
  'kb_status_map', 'kb_records', 'kb_promotions', 'interlock_work_items', 'interlock_artifacts',
  'interlock_releases', 'claims', 'claim_bindings',
  'kb_derived_atoms', 'media_lineage_assets', 'artifact_media_bindings', 'topic_bridge_322',
];
const migrations = tables.map((table,i) => 'database/migrations/' + String(107+i).padStart(4,'0') + '_' + table + '.sql');

test('T6 Wave C added only approved paths and never edited the previous release', () => {
  // This is a historical acceptance check. Include both delivered phases, not every later release.
  const changes = execFileSync('git', ['diff','--name-status','--no-renames','d8a8f03','4283b5e'], { encoding: 'utf8' });
  for (const row of changes.trim().split(/\r?\n/)) {
    const [status, file] = row.split('\t');
    assert.equal(status, 'A', row);
    assert.ok(migrations.includes(file) || /^packages\/backend\/src\/(?:geo-gate|interlock|kb-ingest)\/[\w-]+\.ts$/.test(file)
      || /^tests\/wave-c-[\w.-]+\.ts$/.test(file),file);
  }
});

test('T6 current Wave C DDL remains create-only and all external actions default off', () => {
  for (const [i,name] of migrations.entries()) {
    const ddl = readFileSync(name,'utf8');
    assert.equal(migrationPlan(ddl).kind,'transaction');
    assert.ok(ddl.startsWith('CREATE TABLE '+tables[i]+' ('));
  }
  const example = parseEnv(readFileSync('.env.example','utf8'));
  const off = ['COLLECT_ENABLED','MODEL_CALLS_ENABLED','WP_DRAFT_PUSH_ENABLED','FEISHU_CONTENT_PUSH_ENABLED',
    'FEISHU_INTERNAL_ENABLED','INDEXNOW_SUBMIT_ENABLED'];
  for (const flag of off) assert.equal(example[flag],'false',flag);
  assert.equal(example.STUDIO_DELIVERY_MODE,'manual');
  // Check actual application defaults in a clean process. Existing credentials are never loaded.
  const env = {...process.env, AIHOT_CREDENTIALS_DIR:'/nonexistent-wave-c-test'};
  for (const key of [...off,'STUDIO_DELIVERY_MODE']) delete (env as NodeJS.ProcessEnv)[key];
  const script = [
    "import {config} from './packages/backend/src/config.ts';",
    "import assert from 'node:assert/strict';",
    "assert.deepEqual([config.collectEnabled,config.modelCallsEnabled,config.wpDraftPushEnabled,",
    "config.feishuContentPushEnabled,config.feishuInternalEnabled,config.indexNowSubmitEnabled,config.studioDeliveryMode],",
    "[false,false,false,false,false,false,'manual']);",
  ].join('\n');
  execFileSync(process.execPath,['--input-type=module','-e',script],{env,stdio:['ignore','inherit','inherit']});
});
