import { ACTIVE_PACK } from '@aihot/site/pack';
import { escapeUTF8 as escape } from 'entities';

export const brandTheme = `
*{box-sizing:border-box}
html{background:#FFFFFF;color:#111827;font:16px/1.6 'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-variant-numeric:tabular-nums}
body{max-width:72rem;margin:auto;padding:0 clamp(1rem,5vw,4rem) 4rem}
.mast{display:flex;align-items:center;gap:clamp(1rem,4vw,3rem);border-bottom:1px solid #CBD5E1;padding:1rem 0;color:#4B5563;font-size:.84rem}
.mast strong{color:#111827;font-weight:850;font-style:italic;letter-spacing:-.04em;font-size:1.35rem}.mast strong::before{content:'';display:inline-block;width:.38em;height:.76em;background:#00613A;transform:skew(-12deg);margin-right:.24em}
h1,h2,h3{line-height:1.13;text-wrap:balance}h1{font-weight:730;letter-spacing:-.045em;font-size:clamp(2.05rem,4.2vw,3.65rem);max-width:30ch;margin:.65em 0 .35em}
h2{font-size:clamp(1.35rem,2.6vw,1.9rem);margin:1.6em 0 .55em;letter-spacing:-.03em}h3{margin:1.4em 0 .4em}p{max-width:73ch}#direct-answer{color:#4B5563;font-size:1.08rem}
a{color:inherit;text-underline-offset:.2em}.action,.choice a,.download{display:inline-block;text-decoration:none;background:#00613A;color:white;padding:.65rem 1rem;border-radius:4px;font-weight:650}.action:hover,.choice a:hover,.download:hover{background:#004D2E}
:focus-visible{outline:3px solid #00613A;outline-offset:3px}::selection{background:#ECFDF3;color:#004D2E}
figure{margin:1.6rem 0;border:1px solid #E2E8F0;background:#F8F9FA;border-radius:5px}
figure>img,figure>svg{display:block;width:100%;height:auto;object-fit:contain;background:white}figure figcaption,figure details{padding:.65rem 1rem;color:#4B5563;font-size:.87rem}figure details{border-top:1px solid #E2E8F0}
summary{cursor:pointer}dd,pre,#notice,#copy-status{overflow-wrap:anywhere}dd{margin-left:0}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}caption{text-align:left;font-weight:700}th,td{padding:.6rem .4rem;text-align:left;vertical-align:top;border-bottom:1px solid #E2E8F0}thead,fieldset{background:#F7F8FA}
fieldset{min-width:0;margin:1rem 0;padding:1rem;border:1px solid #CBD5E1}label{display:inline-grid;gap:.2rem;margin:.3rem .65rem .3rem 0}button,select,input,textarea{font:inherit;max-width:100%}button,select,textarea{background:white;color:#111827;border:1px solid #CBD5E1;border-radius:4px;padding:.45rem .65rem}button{cursor:pointer}button:disabled{opacity:.55}textarea{width:100%}
.hardware{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:1.5rem;align-items:center}.hardware figure{margin:0}canvas{width:100%;aspect-ratio:16/9;touch-action:none}
.eng-spec-note{color:#4B5563;margin-top:2.5rem;padding-top:1rem;border-top:1px solid #E2E8F0;font-size:.85rem}
.receipt-option,.rfq-option,.choice{display:none}.receipt-option:target,.rfq-option:target,#std:checked~.normal,#high-bright:checked~.bright{display:block}
.badge{font-weight:600}th[scope=row]{word-break:normal;overflow-wrap:normal}#notice,#copy-status{white-space:pre-line}[hidden]{display:none!important}
@media(max-width:640px){.hardware{grid-template-columns:1fr}.mast{flex-wrap:wrap;gap:.25rem 1rem}td,th{overflow-wrap:anywhere}.mast nav{font-size:.76rem}figure figcaption{font-size:.82rem}}
@media print{body{max-width:none;padding:0;font-size:11pt}.mast,button,.download{display:none}figure,tr{break-inside:avoid}h1{font-size:24pt}}`;

export function masthead(section:string) {
  return `<header class="mast"><strong>${escape(ACTIVE_PACK.slot1Identity.brandThemeHeaderBrand)}</strong><nav aria-label="Breadcrumb">Home / Engineering Guides / ${escape(section)}</nav></header>`;
}
