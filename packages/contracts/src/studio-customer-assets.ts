import type { ProcurementExample, ProcurementStage } from './source-catalog.ts';
import { isSafePublicEnglishUrl, sanitizePublicEnglish } from './studio-geo-revenue.ts';

const stages: Record<ProcurementStage, string> = {
  '规划':'Planning', '竞争采购':'Competitive procurement', '拟授标':'Intended award',
  '已订约':'Contracted', '履约':'Contract performance', '关闭':'Closed', '未知':'Unconfirmed',
};
function reference(sample: ProcurementExample): string | null {
  if (sample.evidenceIdentity !== 'EXTERNAL_AUTHORITY_REF' || sample.licenseAttribution.reuseMode !== 'public_notice_attribution'
      || !['verified_primary','verified_secondary'].includes(sample.verificationStatus)
      || !isSafePublicEnglishUrl(sample.sourceUrl) || sample.licenseAttribution.sourceUrl !== sample.sourceUrl) return null;
  return sanitizePublicEnglish(sample.buyer) + ' — ' + sample.sourceUrl;
}

export function projectOpportunityCard(sample: ProcurementExample): string | null {
  const ref = reference(sample);
  if (!ref || !sample.buyerBriefEn) return null;
  const brief = sample.buyerBriefEn;
  const deadline = sanitizePublicEnglish(sample.deadline?.split(/[（(]/)[0] ?? '') || 'Confirm the original deadline';
  const zone = /[\u3000-\u9fff]/.test(sample.timezone ?? '') ? '' : sanitizePublicEnglish(sample.timezone ?? '');
  return [
    '# ' + sanitizePublicEnglish(brief.project),
    'Buyer: ' + sanitizePublicEnglish(sample.buyer), 'Notice: ' + sanitizePublicEnglish(sample.sourceId),
    'Stage at last catalog check (' + sample.lastVerifiedAt + '): ' + stages[sample.procurementStage] + '. Check the current official notice before bidding.',
    'Scope: ' + sanitizePublicEnglish(brief.scope),
    'Original deadline: ' + deadline + ' — ' + (zone || 'Time zone not stated in the notice; confirm with the buyer.'),
    'Notice changes: ' + sanitizePublicEnglish(brief.addenda),
    'Manufacturer documents to request: configuration-specific cabinet weight, mounting drawings, maximum electrical load, data connections and service clearance. Confirm which party supplies the display.',
    'Official notice: ' + ref,
  ].join('\n\n');
}

export function interfaceMatrix(samples: ProcurementExample[]): string | null {
  const refs = ['boamp','etenders-ie'].map(key => {
    const sample = samples.find(s => s.sourcePortalKey === key);
    return sample ? reference(sample) : null;
  });
  if (refs.some(ref => !ref)) return null;
  return ['# Display Interface and Responsibility Matrix',
    'Suggested allocation for bid clarification. Confirm contractual ownership with the buyer.',
    '| Interface | Manufacturer (Chipshow) | Integrator / installer | Design / construction owner |',
    '|---|---|---|---|',
    '| Power and data | Supply cabinet voltage, peak load, pinouts and control topology | Coordinate routes, connections and commissioning | Assign branch circuits, distribution, capacity and local electrical design |',
    '| Weight and mounting | Provide cabinet weights, fixing points and mounting drawings | Check tolerances and coordinate attachment hardware | Design supports, anchors and building load path; engage a locally licensed PE/SE where required |',
    '| Thermal and service | Document heat output, ventilation and access envelopes | Verify clearances, cooling and service access on site | Approve room ventilation, penetrations and maintenance space |',
    '| Fire and handover | Supply product documents, training and warranty scope | Arrange installation, tests and operator training | Assign fire alarm relocation, fire stopping, inspection and final acceptance |',
    'Scope examples: Chaumont included training, warranty and remote assistance. The Irish OPW services framework included equipment, installation and technical support.',
    ...refs.map(ref => 'Official notice: ' + ref)].join('\n');
}

export const tariffs = {
  US: { currency:'USD', rate:0.1427, label:'US commercial average, September 2026 (preliminary), EIA Table 5.6.A', url:'https://www.eia.gov/electricity/monthly/epm_table_grapher.php?t=epmt_5_6_a' },
  EU: { currency:'EUR', rate:0.1800, label:'EU non-household, 500–2,000 MWh/year, H1 2026, including non-recoverable taxes, Eurostat nrg_pc_205', url:'https://ec.europa.eu/eurostat/databrowser/view/nrg_pc_205/default/table?lang=en' },
} as const;
export type EnergyInputs = { peak:number; dayKw:number; nightKw:number; dayHours:number; nightHours:number; days:number; years:number; rate:number; capital?:number; annualService?:number };
export function energyCostBlock(input:EnergyInputs, region:keyof typeof tariffs, format:'markdown'|'html', siteTariff=false): string | null {
  const {peak,dayKw,nightKw,dayHours,nightHours,days,years,rate,capital,annualService} = input;
  if (!Object.values(input).every(n => n === undefined || Number.isFinite(n) && n >= 0)
    || !(peak > 0 && days > 0 && days <= 366 && years > 0) || dayHours+nightHours > 24 || dayHours+nightHours <= 0
    || !Number.isInteger(days) || !Number.isInteger(years) || dayKw > peak || nightKw > peak) return null;
  const t = tariffs[region], money = (n:number) => t.currency + ' ' + n.toFixed(2);
  const energy = (dayKw*dayHours + nightKw*nightHours)*days;
  const rows = [
    ['Maximum connected load',peak+' kW at 100% output; use for electrical design review'],
    ['Daytime operating load',dayKw+' kW for '+dayHours+' h/day'],['Night operating load',nightKw+' kW for '+nightHours+' h/day'],
    ['Operating schedule',days+' days/year for '+years+' years'],['Annual electricity use',energy.toFixed(2)+' kWh'],
    ['Energy tariff',t.currency+' '+rate.toFixed(4)+'/kWh ('+(siteTariff?'site tariff':'reference rate')+')'],
    ['Annual energy cost',money(energy*rate)],['Energy cost over study period',money(energy*rate*years)],
  ];
  if (capital !== undefined && annualService !== undefined) rows.push(['Capital cost',money(capital)],['Annual service cost',money(annualService)],['Undiscounted ownership cost',money(capital+(energy*rate+annualService)*years)]);
  const heading='Commercial LED Electricity and Night-Dimming Budget';
  const note='Use measured operating kW for each time band. Night load already reflects dimming. Replace the reference with the site tariff; exclude demand charges unless calculated separately. Confirm circuit design at full load.';
  const citation=t.label+' — '+t.url;
  if (format==='html') return '<h2>'+heading+'</h2><p>'+note+'</p><table><thead><tr><th>Input or result</th><th>Value</th></tr></thead><tbody>'+rows.map(([k,v])=>'<tr><th>'+k+'</th><td>'+v+'</td></tr>').join('')+'</tbody></table><p>'+citation+'</p>';
  return ['# '+heading,note,'| Input or result | Value |','|---|---|',...rows.map(([k,v])=>'| '+k+' | '+v+' |'),citation].join('\n');
}
