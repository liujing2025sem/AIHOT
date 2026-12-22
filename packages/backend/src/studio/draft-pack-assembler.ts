import { writingBrand } from '@aihot/site/editorial-ownership';
import { escapeUTF8 as escape } from 'entities';
import { zipSync } from 'fflate';
import { sha256 } from '../lib/ids.ts';

type DocumentOptions = {
  title:string; site?:string; description?:string; canonical?:string; graph?:unknown; style:string;
  body:string; engineeringBasis?:string; scriptSrc?:string;
};

export function draftDocument({title, site, description, canonical, graph, style, body, engineeringBasis, scriptSrc}:DocumentOptions) {
  const head = ['<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="robots" content="noindex, nofollow">', `<title>${escape(title)}</title>`];
  if (description) head.push(`<meta name="description" content="${escape(description)}">`);
  if (canonical) head.push(`<link rel="canonical" href="${escape(canonical)}"><meta property="og:url" content="${escape(canonical)}">`);
  if (description) head.push(`<meta property="og:type" content="article"><meta property="og:site_name" content="${writingBrand(site)}">`,
    `<meta property="og:title" content="${escape(title)}"><meta property="og:description" content="${escape(description)}">`,
    `<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${escape(title)}"><meta name="twitter:description" content="${escape(description)}">`);
  if (graph) head.push(`<script type="application/ld+json">${JSON.stringify(graph).replaceAll('<','\\u003c')}</script>`);
  if (scriptSrc) head.push(`<script defer src="${escape(scriptSrc)}"></script>`);
  const footer = engineeringBasis ? `<footer class="eng-spec-note">Engineering basis · ${escape(engineeringBasis)}</footer>` : '';
  return `<!doctype html><html lang="en"><head>${head.join('')}<style>${style}</style></head><body>${body}${footer}</body></html>`;
}

export function fileInventory(files:Record<string,Buffer>) {
  return Object.fromEntries(Object.entries(files).map(([name,data]) => [name,{bytes:data.length,sha256:sha256(data)}]));
}

export function finalizeReceipt<T extends object>(files:Record<string,Buffer>, identity:T) {
  const receipt = {...identity, inventory:fileInventory(files)};
  files['receipt.json'] = Buffer.from(JSON.stringify(receipt,null,2));
  return receipt;
}

export function zipDraftFiles(files:Record<string,Buffer>) {
  return Buffer.from(zipSync(files, {level:0, mtime:new Date(1980,0,1)}));
}
