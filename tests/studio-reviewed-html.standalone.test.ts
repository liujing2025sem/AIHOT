import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderReviewedBody, sanitizeReviewedHtml } from '@aihot/backend/studio/studio-reviewed-html';

test('reviewed markup retains table spans and ordered list numbering', () => {
  const html = '<table><tr><th scope="row" colspan="2" rowspan="2">Size</th><td rowspan="2">A</td></tr></table><ol start="3" type="A"><li value="5">Panel</li></ol>';
  assert.equal(sanitizeReviewedHtml(html), html);
});

test('indented upgrade sections retain their English markup', () => {
  const section = '<section class="cs-brief-item"><p>Panel sizes</p></section>';
  assert.equal(renderReviewedBody('    ' + section), section);
});

test('fenced code stays code, including literal HTML inside the fence', () => {
  const section = '<section>after fence</section>';
  for (const fence of ['```ts', '~~~html']) {
    const html = renderReviewedBody([fence, '    <section>inside fence</section>', fence[0]!.repeat(4), '    ' + section].join('\r\n'));
    assert.equal(html, '<pre><code>    &lt;section&gt;inside fence&lt;/section&gt;\n</code></pre>\n' + section);
  }
});

test('reviewed HTML omits scripts, event handlers and script URLs', () => {
  const html = renderReviewedBody('<script>bad()</script><img src="https://example.test/panel.png" onerror="bad()"><a href="javascript:bad()">Panel</a>');
  assert.match(html, /<a>Panel<\/a>/);
  assert.doesNotMatch(html, /script|onerror|bad\(\)/i);
});
