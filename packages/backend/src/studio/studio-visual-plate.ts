import { readFile } from 'node:fs/promises';
import { escapeUTF8 as escape } from 'entities';
import { sha256 } from '../lib/ids.ts';

export async function visualPlate(source:string,path:string,route:'R1'|'R4',alt:string,caption:string) {
  const bytes = await readFile(new URL('./visual-assets/'+source,import.meta.url));
  const kind = route === 'R1' ? 'illustrative scene' : 'hardware rendering';
  return {bytes,path,html:`<figure data-visual-route="${route}"><img src="${escape(path)}" alt="${escape(alt)}" width="${route==='R1'?1376:1280}" height="${route==='R1'?768:720}"><figcaption>${escape(caption)}</figcaption><details><summary>Image source</summary>${route} · ${kind}<p>Source SHA-256 · ${sha256(bytes)}</p></details></figure>`};
}
