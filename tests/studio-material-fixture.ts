import assert from 'node:assert/strict';
import { escapeUTF8 } from 'entities';
import { sql } from '@aihot/backend/db';
import { verifyMaterial } from '@aihot/backend/editorial/verified-material';

// Exercise the real verifier using a response supplied in memory. No external fetch or direct receipt writes.
export async function verifyPage(id: string, text?: string, expected = true) {
  const [article] = await sql`SELECT title,body_text,published_at FROM articles WHERE id=${id}`;
  assert.ok(article?.body_text, 'source material must exist before verification');
  const date = article.published_at
    ? '<meta property="article:published_time" content="' + article.published_at.toISOString() + '">' : '';
  const html = '<title>' + escapeUTF8(article.title) + '</title>' + date +
    '<main>' + escapeUTF8(text ?? article.body_text) + '</main>';
  const result = await verifyMaterial(id, 'test:material', async url => ({
    url, status:200, headers:new Headers({'content-type':'text/html'}),
    body:Buffer.from(html), text:()=>html, truncated:false,
  }));
  assert.ok(result);
  assert.equal(result.verified, expected, result.notice);
}
