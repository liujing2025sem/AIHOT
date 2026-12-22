import { load } from 'cheerio';
import { escapeUTF8 } from 'entities';
import { zipDraftFiles } from './draft-pack-assembler.ts';
import { renderReviewedBody } from './studio-reviewed-html.ts';
import { publicCopyIssue } from '@aihot/site/editorial';

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const relations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const xml = (body: string) => Buffer.from('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body);
const relationship = (kind: string, target: string) => xml(
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="' + relations + kind + '" Target="' + target + '"/></Relationships>');

function paragraph(value: string, style = 'Normal') {
  const text = escapeUTF8(value.toWellFormed().replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, ''));
  return '<w:p><w:pPr><w:pStyle w:val="' + style + '"/></w:pPr><w:r><w:t xml:space="preserve">' +
    text.replaceAll('\n', '</w:t><w:br/><w:t xml:space="preserve">') + '</w:t></w:r></w:p>';
}

export function buildStudioDocx(markdown: string, locale = 'en', html = renderReviewedBody(markdown), site?: string) {
  const $ = load(html, {}, false);
  $('a[href]').each((_, el) => {
    if ($(el).text() !== el.attribs.href) $(el).append($('<span>').text(' (' + el.attribs.href + ')'));
  });
  $('br').replaceWith('\n');
  $('img[alt]').each((_, el) => { $(el).replaceWith($('<span>').text(el.attribs.alt)); });
  const issue = publicCopyIssue(markdown + '\n' + $.root().text(), locale, site);
  if (issue) throw new Error(issue);
  const blocks = $('h1,h2,h3,h4,h5,h6,p,li,pre,figcaption,table').filter((_, el) => !$(el).parents('table,li').length);
  const content = blocks.map((_, el) => {
    if (el.name !== 'table') return paragraph($(el).text().trim(),
      el.name === 'h1' ? 'Heading1' : /^h[2-6]$/.test(el.name) ? 'Heading2' : 'Normal');
    const rows = $(el).find('tr').map((_, row) => $(row).children('th,td').map((_, cell) =>
      '<w:tc>' + paragraph($(cell).text().trim()) + '</w:tc>').get().join('')).get();
    const grid = '<w:gridCol/>'.repeat($(el).find('tr').first().children('th,td').length);
    return '<w:tbl><w:tblGrid>' + grid + '</w:tblGrid><w:tr>' + rows.join('</w:tr><w:tr>') + '</w:tr></w:tbl>';
  }).get().join('');
  const styles = ['Normal', 'Heading1', 'Heading2'].map((id, i) =>
    '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + id + '"/><w:rPr>' +
    (i ? '<w:b/>' : '') + '<w:sz w:val="' + [22, 36, 28][i] + '"/></w:rPr></w:style>').join('');
  return zipDraftFiles({
    '[Content_Types].xml': xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="' + mime + '.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'),
    '_rels/.rels': relationship('officeDocument', 'word/document.xml'),
    'word/_rels/document.xml.rels': relationship('styles', 'styles.xml'),
    'word/styles.xml': xml('<w:styles xmlns:w="' + word + '">' + styles + '</w:styles>'),
    'word/document.xml': xml('<w:document xmlns:w="' + word + '"><w:body>' +
      (content || paragraph($.root().text())) + '<w:sectPr/></w:body></w:document>'),
  });
}

export const studioDocxType = mime;
