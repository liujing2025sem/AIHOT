import { readFile } from 'node:fs/promises';
import { escapeUTF8 as escape } from 'entities';
import { sha256 } from '../lib/ids.ts';

export async function visualPlate(source:string,path:string,route:'CAD'|'R4',alt:string,caption:string) {
  const bytes = await readFile(new URL('./visual-assets/'+source,import.meta.url));
  const kind = route === 'CAD' ? 'exploded schematic' : 'hardware rendering';
  return {bytes,path,html:`<figure data-visual-route="${route}"${route === 'CAD' ? ' data-evidence-kind="schematic"' : ''}><img src="${escape(path)}" alt="${escape(alt)}" width="${route==='CAD'?1672:1280}" height="${route==='CAD'?941:720}"><figcaption>${escape(caption)}</figcaption><details><summary>Image source</summary>${route} · ${kind}<p>Source SHA-256 · ${sha256(bytes)}</p></details></figure>`};
}
