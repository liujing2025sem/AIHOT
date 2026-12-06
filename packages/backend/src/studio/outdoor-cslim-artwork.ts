import { escapeUTF8 as escape } from 'entities';

export const tonalSamples = [
  {surface:'rear cavity', x:202, y:105, hex:'#343d40', lStar:25.07},
  {surface:'screen peak highlight', x:78, y:110, hex:'#e2e8e6', lStar:91.50},
] as const;

export const rearSealing = `<svg xmlns="http://www.w3.org/2000/svg" width="540" height="224" viewBox="0 0 540 224" role="img" data-evidence-kind="schematic" aria-labelledby="title">
<title id="title">Rear sealing schematic showing the screen face, rear cavity and cover joint</title>
<rect width="540" height="224" fill="#f3f4ee"/><g transform="translate(0 20)">
<path d="M60 40h36v110H60z" fill="#e2e8e6" stroke="#395254" stroke-width="2"/>
<path d="M116 40h140v110H116z" fill="#343d40"/><path d="M258 38h10v114h-10z" fill="#dc8650"/>
<path d="M278 37h16v116h-16z" fill="#81928b"/><g fill="none" stroke="#395254" stroke-width="2"><path d="M78 150v22H34M206 150v22h30M264 75l40-34h25M291 130h38"/></g></g>
<g font-family="Arial,sans-serif" font-size="16" fill="#243c3e"><text x="28" y="215">Screen face</text><text x="182" y="215">Rear cavity</text><text x="338" y="65">Seal interface</text><text x="338" y="155">Rear cover</text></g></svg>`;

export function dimensionsSvg(w:number, h:number, d:number) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="190" viewBox="0 0 520 190" role="img"><title>Cabinet envelope in millimetres</title>
  <rect width="520" height="190" fill="#f3f4ee"/><g stroke="#395254" stroke-width="2" fill="#e2e8e6"><rect x="65" y="18" width="130" height="130"/><rect x="310" y="18" width="12" height="130"/></g>
  <g font-family="Arial" font-size="17" fill="#243c3e"><text x="60" y="176">Face · ${w} × ${h} mm</text><text x="284" y="176">Depth · ${d} mm</text></g></svg>`;
}

export function energySvg(costLine:string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="150" role="img"><title>Annual cabinet electricity estimate</title>
  <rect width="640" height="150" fill="#f3f4ee"/><g font-family="Arial" fill="#243c3e"><text x="24" y="45" font-size="22">Annual cabinet electricity</text>
  <text x="24" y="82" font-size="18">${escape(costLine)}</text><text x="24" y="116" font-size="16">Average kW × operating hours per year × local rate</text></g></svg>`;
}

// A single printable text page using PDF's built-in Helvetica, with byte offsets for each object.
export function salesPdf(heading:string, sections:readonly {heading:string; lines:string[]}[]) {
  const literal = (s:string) => s.replaceAll('–','-').replaceAll('×','x').replaceAll('·','/').replace(/[()\\]/g,'\\$&');
  const line = (s:string, y:number, size:number) => `BT /F1 ${size} Tf 44 ${y} Td (${literal(s)}) Tj ET\n`;
  let stream = '0.10 0.23 0.24 rg\n' + line('CHIPSHOW    /    PROJECT ENGINEERING',745,12) + line(heading,690,24);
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

