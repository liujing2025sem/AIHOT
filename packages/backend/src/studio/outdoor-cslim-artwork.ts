import { ACTIVE_PACK } from '@aihot/site/pack';
import { readFileSync } from 'node:fs';
import { escapeUTF8 as escape } from 'entities';

export const tonalSamples = [
  {surface:'rear cavity', x:270, y:166, hex:'#343d40', lStar:25.07},
  {surface:'screen peak highlight', x:199, y:44, hex:'#e2e8e6', lStar:91.50},
] as const;
export const rearSealing = readFileSync(new URL('./visual-assets/t04_r3_cslim_rear_sealing_anatomy.svg',import.meta.url),'utf8');

export function dimensionsSvg(w:number,h:number,d:number) {
  const scale=118/Math.max(w,h), width=w*scale, height=h*scale;
  const ticks=Array.from({length:25},(_,i)=>{
    const x=82+width*i/24, y=32+height*i/24, tick=i%4===0?7:3;
    return `<path d="M${x} 25v-${tick}M74 ${y}h-${tick}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="190" viewBox="0 0 520 190" role="img" data-visual-route="R2"><title>Cabinet face and depth, orthographic projections at the same scale</title><rect width="520" height="190" fill="white"/>
  <g stroke="#64748B" fill="none">${ticks}<path d="M82 25h${width}M74 32v${height}"/><rect x="82" y="32" width="${width}" height="${height}" fill="#F1F5F9"/><rect x="320" y="32" width="${d*scale}" height="${height}" fill="#CBD5E1"/>
  <path d="M320 25v-7m0 4h${d*scale}m0-4v7M336 22h28"/></g><g font-family="Arial" font-size="16" fill="#111827"><text x="82" y="177">${w} × ${h} mm</text><text x="370" y="27">${d} mm</text><text x="320" y="177">Side</text></g></svg>`;
}

export function energySvg(costLine:string) {
  const ticks=Array.from({length:25},(_,i)=>`<line x1="${116+12*i}" x2="${116+12*i}" y1="49" y2="${i%6===0?151:54}" stroke="#CBD5E1"/>`).join('');
  const bars=[6,12,18,24].map((hours,i)=>`<text x="24" y="${72+24*i}">${hours} h</text><rect x="116" y="${60+24*i}" width="${12*hours}" height="13" fill="#64748B"/><text x="${123+12*hours}" y="${72+24*i}">${hours} kWh</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" data-visual-route="R2" width="520" height="206" viewBox="0 0 520 206" role="img"><title>Daily operating hours and energy at one kilowatt of average load</title><rect width="520" height="206" fill="white"/>
  <g font-family="Arial" fill="#111827" font-size="16"><text x="24" y="31" font-size="20">Daily energy per 1 kW of average load</text>${ticks}${bars}<text x="24" y="185" font-size="15">${escape(costLine)}</text></g></svg>`;
}

// A single printable text page using PDF's built-in Helvetica, with byte offsets for each object.
export function salesPdf(heading:string, sections:readonly {heading:string; lines:string[]}[]) {
  const literal = (s:string) => s.replaceAll('–','-').replaceAll('×','x').replaceAll('·','/').replace(/[()\\]/g,'\\$&');
  const line = (s:string, y:number, size:number) => `BT /F1 ${size} Tf 44 ${y} Td (${literal(s)}) Tj ET\n`;
  let stream = '0.10 0.23 0.24 rg\n' + line(ACTIVE_PACK.slot1Identity.pdfHeaderText,745,12) + line(heading,690,24);
  let y = 630;
  for (const section of sections) {
    stream += line(section.heading,y,17);
    y -= 30;
    for (const row of section.lines) {
      stream += line(row,y,11);
      y -= 20;
    }
    y -= 24;
  }
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index,obj] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index+1} 0 obj\n${obj}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  const entries = offsets.slice(1).map(offset => String(offset).padStart(10,'0')+' 00000 n \n').join('');
  return Buffer.from(pdf+'xref\n0 6\n0000000000 65535 f \n'+entries+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
}
