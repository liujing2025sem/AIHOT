import { ACTIVE_PACK } from '@aihot/site/pack';
import { brandTheme } from './chipshow-brand-theme.ts';
import { z } from 'zod';
import { draftDocument, fileInventory, zipDraftFiles } from './draft-pack-assembler.ts';
import { escapeUTF8 as escape } from 'entities';
import { sha256 } from '../lib/ids.ts';
import { compileLocalSiteDraftPack } from './site-draft-pack.ts';
import { compileCmax4kPack } from './cmax-4k-draft-pack.ts';
import { compileOutdoorCslimPack } from './outdoor-cslim-draft-pack.ts';
import { sql } from '../db.ts';
import { Conflict } from '../audit.ts';
import { lockStudioPublication } from './studio.ts';
import { renderReviewedBody } from './studio-reviewed-html.ts';
import { storedStudioCovers, selectedStudioCover, readStudioCover, studioDeliveryConfirmed } from './studio-covers.ts';
import { previewStudioDraftMedia } from './studio-draft-media.ts';
import { studioUpgradeContext } from './studio-upgrade.ts';

const requestSchema = z.object({ version: z.coerce.number().int().positive(), coverRevision: z.coerce.number().int().nonnegative() });

/** Snapshot under the same draft lock as approval. Download never changes publication or delivery receipts. */
export async function exportStudioManualPackage(id: string, input: unknown) {
  const b = requestSchema.parse(input);
  const confirmed = await sql.begin(async tx => {
    const publication = await lockStudioPublication(id, b.version, tx);
    if (!publication) return null;
    const covers = await storedStudioCovers(id, tx);
    if (covers.revision !== b.coverRevision || !studioDeliveryConfirmed(covers, b.version)) {
      throw new Conflict('成品确认已过期，请核对当前正文和封面后重新确认。');
    }
    const campaigns = ACTIVE_PACK.slot5Delivery.campaigns as Record<string, Record<string, string>>;
    const indoorQ = campaigns.cmax4k?.questionId;
    const outdoorUsQ = campaigns.outdoorCslim?.usQuestionId;
    const outdoorEuQ = campaigns.outdoorCslim?.euQuestionId;
    if (indoorQ && publication.draft.interlock?.questionId === indoorQ) return 'indoor-4k' as const;
    if ((outdoorUsQ && publication.draft.interlock?.questionId === outdoorUsQ) || (outdoorEuQ && publication.draft.interlock?.questionId === outdoorEuQ))
      return 'outdoor-highbright' as const;
    if (publication.draft.interlock) return 'site-draft' as const;
    // A prior interlock adoption still owns the export when a subsequent handoff omits its review.
    const [adoption] = await tx`SELECT 1 FROM audit_log l
      JOIN interlock_artifacts a ON a.id=l.after->>'artifactId'
      JOIN topic_bridge_322 topic ON topic.work_item_id=a.work_item_id
      WHERE l.subject=${'studio-draft:'+id} AND l.action='studio.figure.select' LIMIT 1`;
    if (adoption) return 'site-draft' as const;
    const selected = selectedStudioCover(covers);
    const files: Record<string, Buffer> = {};
    if (selected) files['cover.png'] = await readStudioCover(selected.contentHash);
    const preview = await previewStudioDraftMedia(publication.packet, publication.draft);
    const notices = [...publication.figureIssues, ...preview.issues];
    const figures = preview.figures.filter(figure => figure.role === 'informative').map((figure, index) => {
      const name = `figures/figure-${index + 1}.png`;
      const data = Buffer.from(figure.src.slice(figure.src.indexOf(',') + 1), 'base64');
      files[name] = data;
      return { file: name, sha256: sha256(data), alt_en: figure.alt_en, caption_en: figure.caption_en };
    });
    const figureHtml = figures.map(figure => `<figure><img src="${figure.file}" alt="${escape(figure.alt_en)}">${figure.caption_en ? `<figcaption>${escape(figure.caption_en)}</figcaption>` : ''}</figure>`).join('\n');
    const bodyMarkdown = `${publication.body}\n${figureHtml ? '\n'+figureHtml+'\n' : ''}`;
    const markdown = `# ${publication.title}\n\n${bodyMarkdown}`;
    const content = renderReviewedBody(bodyMarkdown);
    const coverHtml = selected ? `<figure><img src="cover.png" alt="${escape(selected.alt_en)}">${selected.caption_en ? `<figcaption>${escape(selected.caption_en)}</figcaption>` : ''}</figure>` : '';
    const upgrade = studioUpgradeContext(publication.packet);
    const html = draftDocument({site:publication.target_site, title:publication.title, description:publication.meta_description, canonical:upgrade?.target_existing_url ?? undefined,
      style:brandTheme,
      body:`<article><h1>${escape(publication.title)}</h1>${coverHtml}${content}</article>`});
    files['article.html']=Buffer.from(html);files['article.md']=Buffer.from(markdown);files['content.html']=Buffer.from(content);
    files['seo.json'] = Buffer.from(JSON.stringify({ title: publication.title, meta_description: publication.meta_description,
      keyword_hypothesis: publication.draft.keyword_hypothesis, target_site: publication.target_site,
      existing_url: upgrade?.target_existing_url ?? null, cover: selected ? { file: 'cover.png', alt_en: selected.alt_en, caption_en: selected.caption_en } : null, figures }, null, 2));
    files['操作说明.txt'] = Buffer.from(`这份交付包对应已批准正文版本 ${b.version} 和已确认封面。\n\narticle.html 用于完整预览。content.html 为英文正文，article.md 为 Markdown。SEO 标题、描述、封面 ALT 与图注见 seo.json。封面和配图需要由运营上传。\n\n下载不会发布文章，也不会标记已经送达。${upgrade ? `\n此稿用于更新已有页面：${upgrade.target_existing_url}。请核对原网址，避免另建重复页面。原页覆盖仍须用户确认。\n` : ''}${selected ? '' : '\n本包未采用封面。\n'}${notices.map(issue => '\n配图提示：' + issue.message).join('')}\n`);
    files['delivery.json'] = Buffer.from(JSON.stringify({ draft_id: id, version: b.version, cover_revision: covers.revision,
      confirmed_at: covers.confirmation!.at, state: 'manual_upload_required', published: false,
      files: Object.entries(fileInventory(files)).map(([file, entry]) => ({file, ...entry})),
      source_urls: publication.used.map(source => source.url),
      source_verifications: publication.used.map(source => ({ url: source.url,
        source_published_at: source.published_at ?? 'UNKNOWN', editorial_verified_at: source.editorial_verified_at ?? null })),
      upgrade: upgrade ? { target_url: upgrade.target_existing_url, target_post_id: upgrade.target_post_id, notice: upgrade.notice } : null,
      figure_notices: notices }, null, 2));
    return { type: 'application/zip', extension: `v${b.version}.zip`, body: zipDraftFiles(files) };
  });
  if (confirmed === 'indoor-4k') {
    const result = await compileCmax4kPack(sql,{draftId:id,draftVersion:b.version});
    if (!result.ok) throw new Conflict(result.errorCode);
    return {type:'application/zip', extension:`v${b.version}.zip`, body:zipDraftFiles(result.pack.files)};
  }
  if (confirmed === 'outdoor-highbright') {
    const result = await compileOutdoorCslimPack(sql,{draftId:id,draftVersion:b.version});
    if (!result.ok) throw new Conflict(result.errorCode);
    return {type:'application/zip', extension:`v${b.version}.zip`, body:result.pack.archive};
  }
  if (confirmed !== 'site-draft') return confirmed;
  const result = await compileLocalSiteDraftPack(sql, {draftId:id, draftVersion:b.version}, 'archive');
  if (!result.ok) throw new Conflict(result.verdict.failures.join(', '));
  return {type:'application/zip', extension:`v${b.version}.zip`, body:zipDraftFiles(result.files)};
}
