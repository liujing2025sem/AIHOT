import type { planUhd4kWall } from '@aihot/contracts/studio-4k-configurator';

type Layout = Extract<ReturnType<typeof planUhd4kWall>,{ok:true}>;

export function cmaxElevation(w:Layout) {
  const x=44, y=44, width=336, height=width*w.wallHMm/w.wallWMm;
  const dx=width/w.columns, dy=height/w.rows;
  const mx=w.cropLeftPx*width/w.nativeWidthPx, my=w.cropTopPx*height/w.nativeHeightPx;
  const cells=Array.from({length:w.totalCabinets},(_,i)=>
    `<rect x="${x+(i%w.columns)*dx}" y="${y+Math.floor(i/w.columns)*dy}" width="${dx}" height="${dy}" fill="#F1F5F9" stroke="#94A3B8" stroke-width=".7"/>`).join('');
  const right=x+width, bottom=y+height;
  const corners=[x+mx,right-mx].flatMap(cx=>[y+my,bottom-my].map(cy=>
    `<path d="M${cx-4} ${cy}h8M${cx} ${cy-4}v8" stroke="#0F172A"/>`)).join('');
  return `<figure><svg xmlns="http://www.w3.org/2000/svg" data-visual-route="R2" role="img" aria-labelledby="elevation" width="440" height="272" viewBox="0 0 440 272"><title id="elevation">Cabinet elevation with centered UHD window</title>
  <rect width="440" height="272" fill="#FFFFFF"/><rect x="4" y="4" width="432" height="264" fill="#F8FAFC"/>
  <g font-family="Arial,sans-serif" font-size="14" fill="#0F172A">
  <text x="44" y="24">${w.wallWMm} mm / ${w.nativeWidthPx} px</text>
  <text transform="translate(410 140) rotate(-90)" text-anchor="middle">${w.wallHMm} mm / ${w.nativeHeightPx} px</text>
  <path d="M${x} 30v10m0-5H${right}m0-5v10M386 ${y}h8m-4 0V${bottom}m-4 0h8" fill="none" stroke="#64748B"/>
  ${cells}<path d="M${x} ${y}h${width}v${height}h-${width}z M${x+mx} ${y+my}h${width-2*mx}v${height-2*my}h-${width-2*mx}z" fill-rule="evenodd" fill="#CBD5E1" opacity=".8"/>
  <rect x="${x+mx}" y="${y+my}" width="${width-2*mx}" height="${height-2*my}" fill="none" stroke="#0F172A" stroke-width="1.4"/>${corners}
  <text x="44" y="255">${w.targetWidthPx}×${w.targetHeightPx} UHD · 1:1 active window</text></g></svg>
  <figcaption><strong>Front elevation · ${w.columns}×${w.rows} cabinet grid.</strong> The outer band reserves ${w.cropLeftPx} px on each side and ${w.cropTopPx} px above and below the image.</figcaption>
  <details><summary>Drawing basis</summary>R2 · Integer cabinet layout at native pixel pitch. Marks locate the four corners of the centered source.</details></figure>`;
}
