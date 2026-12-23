import { load } from 'cheerio';
import { escapeUTF8 } from 'entities';
import type { AnyNode } from 'domhandler';
import { inspectCanonicalSourceUrl, inspectInlineSources } from '@aihot/contracts/provenance';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { zipDraftFiles } from './draft-pack-assembler.ts';
import { renderReviewedBody, renderedCitations } from './studio-reviewed-html.ts';
import { publicCopyIssue } from '@aihot/site/editorial';

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const relNs = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relations = relNs + '/';
const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const xml = (body: string) => Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body);
const cleanText = (value: string) => escapeUTF8(value.toWellFormed().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, ''));
const relationship = (kind: string, target: string) => xml(
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="' + relations + kind + '" Target="' + escapeUTF8(target) + '"/></Relationships>');

function textRun(value: string, hyperlinkStyle = false) {
  const escaped = cleanText(value);
  const rPr = hyperlinkStyle ? '<w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr>' : '';
  return '<w:r>' + rPr + '<w:t xml:space="preserve">' +
    escaped.replaceAll('\n', '</w:t><w:br/><w:t xml:space="preserve">') + '</w:t></w:r>';
}

function paragraph(runs: string, style = 'Normal') {
  return '<w:p><w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' + runs + '</w:p>';
}

export function buildStudioDocx(markdown: string, locale = 'en', html = renderReviewedBody(markdown), site?: string) {
  const $ = load(html, {}, false);
  const policies = ACTIVE_PACK.slot3Sources.registeredCmsQueryKeys;
  const invalid = inspectInlineSources(markdown, policies, undefined, renderedCitations($)).find(f => f.severity === 'BLOCK');
  if (invalid) throw new Error(`${invalid.code}: ${invalid.reasonZh}`);
  const hyperlinks: Array<{ id: string; url: string }> = [];
  const registerHyperlink = (href: string, label: string): string | null => {
    const checked = inspectCanonicalSourceUrl(href, policies);
    if (!checked.ok) {
      if (checked.code === 'PROXY_REDIRECT_URL_FORBIDDEN' || /^(?:(?:original|additional|primary)\s+)?sources?\b|^(?:来源|原文|出处)/i.test(label.trim())) {
        throw new Error(`${checked.code}: ${checked.reasonZh}`);
      }
      return null;
    }
    const canonical = checked.locator ? `${checked.canonicalUrl}${checked.locator}` : checked.canonicalUrl;
    const existing = hyperlinks.find(h => h.url === canonical);
    if (existing) return existing.id;
    const id = 'rId' + (hyperlinks.length + 2);
    hyperlinks.push({ id, url: canonical });
    return id;
  };
  $('a[href]').each((_, el) => {
    const href = el.attribs.href;
    if ($(el).text() !== href) $(el).append($('<span>').text(' (' + href + ')'));
  });
  $('br').replaceWith('\n');
  $('img[alt]').each((_, el) => { $(el).replaceWith($('<span>').text(el.attribs.alt)); });
  const issue = publicCopyIssue(markdown + '\n' + $.root().text(), locale, site);
  if (issue) throw new Error(issue);

  const renderInline = (node: AnyNode): string => {
    if (node.type === 'text') return node.data ? textRun(node.data) : '';
    if (node.type !== 'tag') return '';
    if (node.name === 'a') {
      const label = $(node).text();
      const rId = registerHyperlink(node.attribs.href ?? '', label);
      if (rId && label) return '<w:hyperlink r:id="' + rId + '" w:history="1">' + textRun(label, true) + '</w:hyperlink>';
      return label ? textRun(label) : '';
    }
    return node.children.map(renderInline).join('');
  };

  // Walk mixed HTML in order. A paragraph-only selector loses links directly under a section or div.
  function renderBlocks(nodes: AnyNode[]): string {
    let blocks = '', runs = '';
    for (const node of nodes) {
      if (node.type !== 'tag' || !/^(?:h[1-6]|p|li|ul|ol|pre|figcaption|figure|table|div|section|aside|article|blockquote|header|footer|main)$/.test(node.name)) {
        if (runs || node.type !== 'text' || node.data.trim()) runs += renderInline(node);
        continue;
      }
      if (runs) { blocks += paragraph(runs); runs = ''; }
      if (node.name === 'table') {
        const rows = $(node).find('tr').map((_, row) => $(row).children('th,td').map((_, cell) =>
          '<w:tc>' + paragraph(renderInline(cell)) + '</w:tc>').get().join('')).get();
        const grid = '<w:gridCol/>'.repeat($(node).find('tr').first().children('th,td').length);
        blocks += '<w:tbl><w:tblGrid>' + grid + '</w:tblGrid><w:tr>' + rows.join('</w:tr><w:tr>') + '</w:tr></w:tbl>';
      } else if (/^(?:h[1-6]|p|li|pre|figcaption)$/.test(node.name)) {
        blocks += paragraph(renderInline(node), node.name === 'h1' ? 'Heading1' : /^h/.test(node.name) ? 'Heading2' : 'Normal');
      } else blocks += renderBlocks(node.children);
    }
    return blocks + (runs ? paragraph(runs) : '');
  }
  const content = renderBlocks($.root().contents().toArray());
  const styles = ['Normal', 'Heading1', 'Heading2'].map((id, i) =>
    '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + id + '"/><w:rPr>' +
    (i ? '<w:b/>' : '') + '<w:sz w:val="' + [22, 36, 28][i] + '"/></w:rPr></w:style>').join('');
  const docRels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="' + relations + 'styles" Target="styles.xml"/>' +
    hyperlinks.map(h => '<Relationship Id="' + h.id + '" Type="' + relations + 'hyperlink" Target="' + escapeUTF8(h.url) + '" TargetMode="External"/>').join('') +
    '</Relationships>';
  return zipDraftFiles({
    '[Content_Types].xml': xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="' + mime + '.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'),
    '_rels/.rels': relationship('officeDocument', 'word/document.xml'),
    'word/_rels/document.xml.rels': xml(docRels),
    'word/styles.xml': xml('<w:styles xmlns:w="' + word + '">' + styles + '</w:styles>'),
    'word/document.xml': xml('<w:document xmlns:w="' + word + '" xmlns:r="' + relNs + '"><w:body>' +
      content + '<w:sectPr/></w:body></w:document>'),
  });
}

export const studioDocxType = mime;
