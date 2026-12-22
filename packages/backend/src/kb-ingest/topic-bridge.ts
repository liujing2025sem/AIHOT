import { SHA256_HEX } from '../lib/ids.ts';
import type postgres from 'postgres';
import type { Site } from './policy.ts';

const QUESTION_ID_RE = /^CS-(?:KBQ|GEO)-[A-Z0-9-]+$/;
const ALLOWED_STATUSES = new Set(['READY_FOR_REVIEW', 'DRAFT_PENDING_LAB_EVIDENCE', 'QUEUED', 'HOLD']);

export interface TopicBridgeRecord {
  question_id: string;
  slug: string;
  owner_site: Site;
  topic_status: 'READY_FOR_REVIEW' | 'DRAFT_PENDING_LAB_EVIDENCE' | 'QUEUED' | 'HOLD';
  is_vms_topic: boolean;
  work_item_id?: string | null;
  bridge_mode?: string;
  community_signal_scope?: string;
}

export interface TopicBridgeSnapshot {
  source_sqlite_sha256: string;
  topics: readonly TopicBridgeRecord[];
}

export interface CommunitySignalGuardInput {
  sub_domain: string;
  evidence_identity: string;
  record_status: string;
  usage_scope: string;
}

/** Enforces Wave-E6 / Dragon 6.2 immutable contract: community signals never impersonate factory specs. */
export function assertCommunitySignalIsolated(signal: CommunitySignalGuardInput) {
  if (
    signal.sub_domain !== 'D4'
    || signal.evidence_identity !== 'BENCHMARK_ONLY'
    || signal.record_status !== 'HOLD'
    || signal.usage_scope !== 'TOPIC_ONLY'
  ) {
    throw Error('Community signal contract violation: must remain D4 / BENCHMARK_ONLY / HOLD / TOPIC_ONLY');
  }
}

export async function syncTopicBridge322(db: postgres.Sql, snapshot: TopicBridgeSnapshot) {
  if (!SHA256_HEX.test(snapshot.source_sqlite_sha256)) throw Error('Invalid 322-topic SQLite SHA-256');
  if (!snapshot.topics.length) throw Error('Empty topic bridge snapshot');

  const seen = new Set<string>();
  const rows = snapshot.topics.map(t => {
    if (!QUESTION_ID_RE.test(t.question_id)) throw Error('Invalid question_id: ' + t.question_id);
    if (seen.has(t.question_id)) throw Error('Duplicate question_id: ' + t.question_id);
    seen.add(t.question_id);
    if (!t.slug.trim()) throw Error('Empty slug: ' + t.question_id);
    if (!ALLOWED_STATUSES.has(t.topic_status)) throw Error('Invalid topic_status: ' + t.topic_status);
    if (t.bridge_mode && t.bridge_mode !== 'READ_ONLY_MIRROR') throw Error('Topic bridge must be READ_ONLY_MIRROR');
    if (t.community_signal_scope && t.community_signal_scope !== 'TOPIC_ONLY') {
      throw Error('Community signal scope must remain TOPIC_ONLY');
    }
    return {
      question_id: t.question_id,
      slug: t.slug.trim(),
      owner_site: t.owner_site,
      source_sqlite_sha256: snapshot.source_sqlite_sha256,
      bridge_mode: 'READ_ONLY_MIRROR',
      topic_status: t.topic_status,
      is_vms_topic: Boolean(t.is_vms_topic),
      community_signal_scope: 'TOPIC_ONLY',
      work_item_id: t.work_item_id ?? null,
    };
  });

  await db.begin(async tx => {
    for (const row of rows) {
      await tx`
        INSERT INTO topic_bridge_322
          (question_id, slug, owner_site, source_sqlite_sha256, bridge_mode,
           topic_status, is_vms_topic, community_signal_scope, work_item_id)
        VALUES
          (${row.question_id}, ${row.slug}, ${row.owner_site}, ${row.source_sqlite_sha256},
           ${row.bridge_mode}, ${row.topic_status}, ${row.is_vms_topic},
           ${row.community_signal_scope}, ${row.work_item_id})
        ON CONFLICT (question_id) DO NOTHING`;
      const [stored] = await tx`
        SELECT source_sqlite_sha256, owner_site, bridge_mode, community_signal_scope
        FROM topic_bridge_322 WHERE question_id = ${row.question_id}`;
      if (
        !stored
        || stored.source_sqlite_sha256 !== row.source_sqlite_sha256
        || stored.owner_site !== row.owner_site
        || stored.bridge_mode !== 'READ_ONLY_MIRROR'
        || stored.community_signal_scope !== 'TOPIC_ONLY'
      ) {
        throw Error('Topic bridge immutability or hash conflict: ' + row.question_id);
      }
    }
  });

  return { synced: rows.length, source_sqlite_sha256: snapshot.source_sqlite_sha256 };
}
