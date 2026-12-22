import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import postgres from 'postgres';
import { writingPolicyBundle } from '@aihot/backend/studio/writing-policy-bundle';

const liveDatabase = 'postgres://postgres@127.0.0.1:55432/aihot_live';
const required = {
  NODE_ENV: 'development', AIHOT_ENVIRONMENT: 'local', SITE_URL: 'http://127.0.0.1:3000', API_BASE_URL: 'http://127.0.0.1:3001',
  PORT: '3000', API_HOST: '127.0.0.1', API_PORT: '3001', WEB_HOST: '127.0.0.1', WEB_PORT: '3000', DATABASE_URL: liveDatabase,
  DEV_AUTH_ROLE: 'admin', DEV_AUTH_DISPLAY_NAME: 'Chipshow Operator', STUDIO_WORKER_ONLY: 'true',
  COLLECT_ENABLED: 'false', MODEL_CALLS_ENABLED: 'false', FEISHU_CONTENT_PUSH_ENABLED: 'false', FEISHU_INTERNAL_ENABLED: 'false',
  INDEXNOW_SUBMIT_ENABLED: 'false', STUDIO_DELIVERY_MODE: 'manual', WP_DRAFT_PUSH_ENABLED: 'false',
};
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function provision() {
  if (!existsSync('.env')) {
    const settings = { ...required, ADMIN_PASSWORD: Array.from({length:20}, () => alphabet[randomInt(alphabet.length)]).join(''),
      SESSION_SECRET: randomBytes(32).toString('hex'), IMG_PROXY_SIGN_SECRET: randomBytes(32).toString('hex') };
    writeFileSync('.env', Object.entries(settings).map(([key,v]) => key + '=' + v).join('\n') + '\n', {flag:'wx',mode:0o600});
  }
  const file = parseEnv(readFileSync('.env','utf8'));
  assertLocalEnvironment({...file, ...process.env});
  if (!file.ADMIN_PASSWORD || !file.SESSION_SECRET || !file.IMG_PROXY_SIGN_SECRET) throw Error('Missing local credentials in .env');
  writeFileSync('.data/LOCAL_ACCESS.md', [
    '# Chipshow local operator access', '', 'Web and operator desk: http://127.0.0.1:3000/admin/workbench',
    'API health: http://127.0.0.1:3001/api/health', 'PostgreSQL: 127.0.0.1:55432 / aihot_live',
    'Local password: ' + file.ADMIN_PASSWORD, '', 'Processes: .data/live-pids.json', 'Logs: .data/logs/',
  ].join('\n') + '\n', {mode:0o600});
}

export function assertLocalEnvironment(env = process.env) {
  for (const [key, value] of Object.entries(required)) {
    // Older local files can omit the listener defaults. The controller supplies them explicitly.
    if (env[key] !== value) throw Error('Local workspace requires ' + key + '=' + value);
  }
  const data = path.resolve('.data');
  for (const [key, target] of [['AIHOT_DATA_DIR',data], ['AIHOT_WRITING_RULES_ROOT',path.join(data,'runtime-policies/chipshow-writing-rules-v2.1-candidate')]]) {
    if (env[key] && path.resolve(env[key]!) !== target) throw Error('Unexpected local path for ' + key);
  }
  if (env.AIHOT_CREDENTIALS_DIR) throw Error('Local workspace expects credentials in .env');
}

if (import.meta.main) {
  const [action, pid] = process.argv.slice(2);
  if (action === 'provision') provision();
  else if (action === 'policy') {
    assertLocalEnvironment();
    if (writingPolicyBundle({writing:{site:'chipshow.com'}}).manifest.private.status !== 'loaded') throw Error('Private writing policy unavailable');
    console.log('Chipshow private writing policy loaded.');
  } else {
    const db = postgres(action === 'create-db' ? 'postgres://postgres@127.0.0.1:55432/postgres' : liveDatabase, {max:1,connect_timeout:3});
    try {
      if (action === 'create-db') {
        if (!(await db`SELECT 1 FROM pg_database WHERE datname='aihot_live'`).length) await db`CREATE DATABASE aihot_live`;
      } else if (action === 'heartbeat') {
        const [row] = await db`SELECT value->>'at' AS at FROM settings WHERE key='heartbeat.worker'
          AND value->>'pid'=${pid} AND updated_at > now() - interval '2 minutes'`;
        console.log(row?.at ?? 'stale / missing');
      } else throw Error('Unknown live runtime action');
    } finally { await db.end(); }
  }
}
