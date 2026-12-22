import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { BoundMediaAsset } from '../geo-gate/media.ts';
import type { Site } from '../kb-ingest/policy.ts';
import type { StudioFigureLineage } from '@aihot/contracts/studio-ledger';
import { storedFigureSpec } from '@aihot/contracts/studio-pitch';
import { audit, Conflict } from '../audit.ts';
import { sql, type Tx } from '../db.ts';
import { derivativePreviewPath } from '../kb-ingest/media-preview.ts';
import type { RevisionRequest } from './studio-revision-edits.ts';

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const identity = z.object({
  figureIndex: z.number().int().min(0).max(2), artifactId: z.string().min(1), assetId: z.string().min(1),
  sourceSha256: digest, derivativeSha256: digest,
});
const selectInput = identity.extend({ version: z.number().int().positive() }).strict();
const selectionRow = identity.extend({ adoptedVersion: z.number().int().positive(), ocrPixelCjkClean: z.boolean().nullable() });
const action = 'studio.figure.select';
const storedFigure = storedFigureSpec.loose();

/** Adopt one staged JPG. Its filename is content-addressed; a failed or unfinished render cannot replace the selection. */
export async function selectStudioFigure(id: string, input: unknown, actor: string) {
  const { version, ...selection } = selectInput.parse(input);
  return sql.begin(async tx => {
    const [draft] = await tx<{ version: number; figure: unknown; revision: Pick<RevisionRequest, 'version' | 'status'> | null }[]>`SELECT version,
      document->'figures'->${selection.figureIndex}::int AS figure, document->'revision_request' AS revision
      FROM studio_drafts WHERE id=${id} FOR UPDATE`;
    if (!draft) return null;
    if (draft.version !== version) throw new Conflict('稿件版本已变化，请刷新后再采用配图。');
    const { revision } = draft;
    if (revision?.version === version && ['queued', 'running', 'unknown'].includes(revision.status)) {
      throw new Conflict('修订尚未结束，请核对修订结果，或选择保留原稿继续。');
    }
    if (draft.figure === null) throw new Conflict('稿件中没有这个配图位置。');
    const figure = storedFigure.parse(draft.figure);
    const [binding] = await tx`SELECT 1 FROM artifact_media_bindings b JOIN media_lineage_assets m USING (asset_id)
      WHERE b.artifact_id=${selection.artifactId} AND b.asset_id=${selection.assetId}
        AND m.source_sha256=${selection.sourceSha256} AND m.derivative_sha256=${selection.derivativeSha256}
      FOR SHARE OF b,m`;
    if (!binding) throw new Conflict('配图绑定或派生版本已变化。');
    const bytes = await readFile(derivativePreviewPath(selection.derivativeSha256)).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') throw new Conflict('本机尚未收到此版本的 JPG 预览。');
      throw error;
    });
    if (createHash('sha256').update(bytes).digest('hex') !== selection.derivativeSha256)
      throw new Conflict('本地预览与登记的派生哈希不一致。');
    const adoptedVersion = version + 1;
    await tx`UPDATE studio_drafts SET version=${adoptedVersion}, status='draft', updated_by=${actor},
      updated_at=now(), reviewed_by=NULL, reviewed_at=NULL WHERE id=${id}`;
    await audit(actor, action, 'studio-draft:' + id, null, null, { ...selection, adoptedVersion, figure }, { db: tx });
    return { id, version: adoptedVersion };
  });
}

// Pick the last decision before matching the current spec. A replacement cannot revive an older slot.
function selectedFigureBindings(db: Tx, id?: string) {
  return db`SELECT d.id,d.version,d.status,d.reviewed_at,d.document->'interlock' AS review,
      slot,pick,selected_at,m.ocr_pixel_cjk_clean,
      to_jsonb(m) || jsonb_build_object('public_jpg_url',b.public_jpg_url,'public_webp_url',b.public_webp_url,
        'jsonld_sha256',b.jsonld_sha256) AS asset
    FROM (SELECT DISTINCT ON (subject,(after->>'figureIndex')::int) subject,(after->>'figureIndex')::int AS slot,
        after AS pick,created_at AS selected_at FROM audit_log
      WHERE action=${action} ${id === undefined ? db`` : db`AND subject=${'studio-draft:' + id}`}
      ORDER BY subject,(after->>'figureIndex')::int,id DESC) chosen
    JOIN studio_drafts d ON chosen.subject='studio-draft:'||d.id AND d.document->'figures'->slot=pick->'figure'
    LEFT JOIN artifact_media_bindings b ON b.artifact_id=pick->>'artifactId' AND b.asset_id=pick->>'assetId'
    LEFT JOIN media_lineage_assets m ON m.asset_id=b.asset_id AND m.source_sha256=pick->>'sourceSha256'
      AND m.derivative_sha256=pick->>'derivativeSha256'`;
}

// All engineering entry points use the same adopted slot and the topic owner's road-use decision.
export function approvedFigureBindings(db: Tx, site: Site, draftId?: string) {
  return db<{
    id: string; version: number; slot: number; artifact: string; available: Date;
    asset: BoundMediaAsset; figure: unknown; roadway: boolean;
  }[]>`SELECT s.id,s.version,s.slot,s.pick->>'artifactId' AS artifact,s.asset,
      greatest(s.selected_at,s.reviewed_at) AS available,reviewed.figure,
      EXISTS(SELECT 1 FROM topic_bridge_322 t JOIN interlock_artifacts a ON a.work_item_id=t.work_item_id
        WHERE t.question_id=s.review->>'questionId' AND t.work_item_id=s.review->>'workItemId'
          AND a.id=s.pick->>'artifactId' AND t.owner_site=${site} AND t.is_vms_topic) AS roadway
    FROM (${selectedFigureBindings(db, draftId)}) s
    CROSS JOIN LATERAL (
      SELECT jsonb_agg(f)->0 AS figure FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(s.review->'figures')='array' THEN s.review->'figures' ELSE '[]' END) f
      WHERE f->>'slot'=s.slot::text HAVING count(*)=1
    ) reviewed
    WHERE s.status='approved' AND s.asset IS NOT NULL AND s.review->>'site'=${site}
      AND s.review->>'draftVersion'=s.version::text AND s.review->>'artifactId'=s.pick->>'artifactId'
      AND (s.pick->>'adoptedVersion')::int<=s.version`;
}

export async function studioFigureLineage(id: string, db: Tx): Promise<StudioFigureLineage[]> {
  const rows = await db`SELECT slot AS "figureIndex",(pick->>'adoptedVersion')::int AS "adoptedVersion",
      pick->>'artifactId' AS "artifactId",pick->>'assetId' AS "assetId",
      pick->>'sourceSha256' AS "sourceSha256",pick->>'derivativeSha256' AS "derivativeSha256",
      ocr_pixel_cjk_clean AS "ocrPixelCjkClean"
    FROM (${selectedFigureBindings(db, id)}) selected ORDER BY slot`;
  return selectionRow.array().parse(rows).map(row => row.ocrPixelCjkClean === null
    ? { ...row, state: 'binding_changed', ocrPixelCjkClean: null, localPreviewPath: null }
    : { ...row, state: 'bound', ocrPixelCjkClean: row.ocrPixelCjkClean, localPreviewPath: derivativePreviewPath(row.derivativeSha256) });
}
