import { ACTIVE_PACK } from '@aihot/site/pack';
import type { ProcurementExample, ProcurementStage } from './source-catalog.ts';
import { isSafePublicEnglishUrl, sanitizePublicEnglish } from './studio-geo-revenue.ts';

const stages: Record<ProcurementStage, string> = {
  '规划': 'Planning',
  '竞争采购': 'Competitive procurement',
  '拟授标': 'Intended award',
  '已订约': 'Contracted',
  '履约': 'Contract performance',
  '关闭': 'Closed',
  '未知': 'Unconfirmed',
};

const noticeChanges: Record<ProcurementExample['noticeVersionRelation'], string> = {
  '原公告': 'Original notice. Check the official notice history for subsequent changes.',
  '补遗': 'Addendum recorded. Check the official notice history for the latest requirements.',
  '修订': 'Revision recorded. Check the official notice history for the revised terms.',
  '替代': 'This notice supersedes an earlier notice. Check the official notice history.',
  '未知': 'Check the official notice history to confirm any changes.',
};

function verifiedNotice(sample: ProcurementExample): string | null {
  if (sample.evidenceIdentity !== 'EXTERNAL_AUTHORITY_REF'
      || sample.licenseAttribution.reuseMode !== 'public_notice_attribution'
      || !['verified_primary', 'verified_secondary'].includes(sample.verificationStatus)
      || sample.licenseAttribution.sourceUrl !== sample.sourceUrl
      || !isSafePublicEnglishUrl(sample.sourceUrl)) return null;
  return sample.sourceUrl;
}

function publicField(value: string | null | undefined): string {
  if (!value || /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(value)) return '';
  return sanitizePublicEnglish(value).replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

type InterfaceRow = [interfaceName: string, manufacturer: string, integrator: string, owner: string];

const projectProfiles = {
  infrastructure: {
    scenario: 'Site infrastructure for a display installation',
    scope: 'Check the notice for the construction interfaces and confirm whether display supply is separate.',
    documents: ['Equipment interface drawings, connected load, data entry points and mounting loads (when a display is identified)', 'Site service routes and structural and fire interface requirements from the design team'],
    interfaces: [
      ['Site power and data', 'Supply equipment loads and connection points if the display has been selected', 'Coordinate power and low-voltage routes and site tie-ins', 'Assign electrical distribution, circuits and local design'],
      ['Building load path', 'Supply cabinet weights and fixing points if the display has been selected', 'Check site dimensions and installation tolerances', 'Design supports, anchors and the load path. Engage a locally licensed PE/SE where required'],
      ['Fire and finishes', 'Document equipment access and clearances', 'Coordinate wall openings, work sequence and reinstatement', 'Assign fire alarm changes, fire stopping and inspections where in scope'],
    ],
  },
  ownerFurnished: {
    scenario: 'Owner-furnished equipment installation',
    scope: 'The scope concerns installation for owner-furnished equipment. Confirm the equipment and scope from the notice.',
    documents: ['From the owner, the furnished equipment schedule and existing manufacturer drawings', 'From the equipment manufacturer, nameplate electrical data, wiring diagrams, and the warranty and commissioning requirements'],
    interfaces: [
      ['Furnished equipment', 'Provide records for the equipment actually supplied', 'Check equipment received against the owner’s schedule', 'Identify and furnish the equipment and appoint the equipment supplier contact'],
      ['Electrical connections', 'Provide power, control and termination drawings for the furnished equipment', 'Check compatibility and install connections within the awarded scope', 'Approve site supply and designate the local electrical design lead'],
      ['Acceptance and warranty', 'Document manufacturer warranty and commissioning requirements', 'Confirm tests and handover against the installation scope', 'Assign acceptance and record the boundary between equipment and installation warranties'],
    ],
  },
  expiredIntent: {
    scenario: 'Expired notice of intent to award',
    scope: 'Historical notice of intent. Check the official record separately for any resulting award.',
    documents: ['Confirm the award record and final scope with the buyer before requesting manufacturer documents', 'If preparing a future replacement, request compatibility drawings and service and warranty information for the installed equipment'],
    interfaces: [
      ['Award and scope', 'Supply records only for equipment verified as installed', 'Check existing interfaces for a future replacement if requested', 'Confirm the award record, installed equipment and any future procurement separately'],
    ],
  },
  standard: {
    scenario: null,
    scope: 'Consult the official notice to confirm the work scope and equipment responsibilities.',
    documents: [],
    interfaces: [
      ['Power and data', 'Provide cabinet voltage, peak load and control connections', 'Coordinate routes, connections and commissioning', 'Assign branch circuits, distribution and local electrical design'],
      ['Weight and mounting', 'Provide cabinet weights, fixing points and drawings', 'Verify tolerances and coordinate attachment hardware', 'Design supports, anchors and load path. Engage a locally licensed PE/SE where required'],
      ['Thermal and service', 'Document heat output, ventilation and access', 'Verify clearances, cooling and service access on site', 'Approve ventilation, penetrations and maintenance space'],
      ['Fire and handover', 'Provide equipment documents, training and warranty scope', 'Arrange installation, tests and operator training', 'Assign fire stopping, inspection and final acceptance where in scope'],
    ],
  },
} satisfies Record<string, { scenario: string | null; scope: string; documents: string[]; interfaces: InterfaceRow[] }>;

const stageDocuments: Record<ProcurementStage, string[]> = {
  '规划': ['Equipment envelope and preliminary connected loads', 'Outline service clearances and maintenance needs'],
  '竞争采购': ['Drawings for the proposed equipment, connected loads and site interfaces', 'Tender-required compliance records, service access and warranty terms'],
  '拟授标': ['Confirm the award status and awarded scope before requesting model-specific records'],
  '已订约': ['Contract equipment schedule and approved interface drawings', 'Agreed acceptance criteria and warranty terms'],
  '履约': ['Approved submittals, as-built drawings and commissioning records', 'Maintenance manuals and warranty handover documents'],
  '关闭': ['For future planning, request published scope and handover requirements', 'Verify any award or follow-on procurement with the buyer'],
  '未知': ['Confirm the procurement stage and supply scope with the buyer before requesting product-specific records'],
};

function projectDetails(sample: ProcurementExample) {
  const context = [sample.title, sample.scope, sample.technologyClass, sample.buyerBriefEn?.scope].join(' ');
  const noticeType = [sample.nativeNoticeType, sample.title].join(' ');
  const status = [sample.nativeNoticeType, sample.statusShort, sample.statusDetail].join(' ');
  const expiredIntent = !sample.activeOpportunity
    && /notice of intent|\bNOI\b|拟直接授标意向/i.test(noticeType)
    && /\bexpired\b|已过期|截止已过/i.test(status);
  const profile = expiredIntent ? projectProfiles.expiredIntent
    : /owner[- ]furnished|owner[- ]supplied|业主供货|业主提供/i.test(context) ? projectProfiles.ownerFurnished
    : /infrastructure|structural reinforcement|基础设施|结构加固/i.test(context) ? projectProfiles.infrastructure
    : projectProfiles.standard;

  // Native catalog text may be localized. When a brief is absent, describe the
  // recorded stage and interface scope in English using the official notice ID.
  const noticeId = publicField(sample.sourceId);
  const buyer = publicField(sample.buyer) || 'Buyer named in the official notice';
  const stage = stages[sample.procurementStage];
  const documents = profile.documents.length ? profile.documents : stageDocuments[sample.procurementStage];
  return {
    project: publicField(sample.buyerBriefEn?.project) || (noticeId ? 'Procurement notice ' + noticeId : 'Public procurement notice'),
    buyer,
    noticeId: noticeId || 'See the official notice',
    scope: publicField(sample.buyerBriefEn?.scope) || profile.scope,
    changes: publicField(sample.buyerBriefEn?.addenda) || noticeChanges[sample.noticeVersionRelation],
    stage,
    scenario: profile.scenario ?? stage + ' project',
    documents: profile.documents.length && sample.procurementStage === '关闭' && !expiredIntent
      ? ['Use the closed notice for future planning. Confirm any follow-on procurement.', ...documents]
      : documents,
    interfaces: profile.interfaces,
  };
}

export function projectOpportunityCard(sample: ProcurementExample): string | null {
  const url = verifiedNotice(sample);
  if (!url) return null;
  const project = projectDetails(sample);
  const deadline = publicField(sample.deadline.split(/[（(]/, 1)[0]);
  const zone = publicField(sample.timezone);
  const deadlineText = deadline
    ? deadline + (zone ? ' — ' + zone : ' — Time zone not stated in the catalog. Confirm with the buyer.')
    : 'Confirm the original deadline with the buyer.';
  const statusAction = sample.activeOpportunity
    ? 'Check the current official notice before bidding.'
    : 'Check the official notice for any award or follow-on opportunity.';
  const relatedNotices = [...new Set(sample.relatedNoticeUrls)]
    .filter(related => related !== url && isSafePublicEnglishUrl(related));
  return [
    '# ' + project.project,
    'Buyer: ' + project.buyer,
    'Notice: ' + project.noticeId,
    'Stage at last catalog check (' + sample.lastVerifiedAt + '): ' + project.stage + '. ' + statusAction,
    'Scenario: ' + project.scenario,
    'Scope: ' + project.scope,
    'Original deadline: ' + deadlineText,
    'Notice changes: ' + project.changes,
    'Manufacturer documents to request:\n' + project.documents.map(document => '- ' + document).join('\n'),
    'Official notice: ' + url,
    ...relatedNotices.map(related => 'Related notice: ' + related),
  ].join('\n\n');
}

export function interfaceMatrix(samples: ProcurementExample[]): string | null {
  const sections = samples.flatMap(sample => {
    const url = verifiedNotice(sample);
    if (!url) return [];
    const project = projectDetails(sample);
    return [[
      '## ' + project.project,
      '',
      'Scenario: ' + project.scenario + ' · ' + project.stage + '.',
      '',
      '| Interface | Manufacturer | Integrator / installer | Buyer / design owner |',
      '|---|---|---|---|',
      ...project.interfaces.map(row => '| ' + row.join(' | ') + ' |'),
      '',
      'Official notice: ' + url,
    ].join('\n')];
  });
  if (!sections.length) return null;
  return [
    '# Display Interface and Responsibility Matrix',
    'Suggested allocation for bid clarification or reference planning. Confirm contractual ownership with the buyer.',
    ...sections,
  ].join('\n\n');
}

const eurostatTariffUrl = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/nrg_pc_205?lang=en&freq=S&unit=KWH&tax=X_VAT&currency=EUR&geo=EU27_2020&time=2026-S1&siec=E7000';
const eurostatTariffBasis = 'H1 2026; excluding VAT and other recoverable taxes and levies (X_VAT); Eurostat nrg_pc_205';

export const tariffs = {
  US: {
    currency: 'USD',
    rate: 0.1427,
    label: 'US commercial average, September 2026 (preliminary), EIA Table 5.6.A',
    url: 'https://www.eia.gov/electricity/monthly/epm_table_grapher.php?t=epmt_5_6_a',
  },
  EU: {
    currency: 'EUR',
    rate: 0.2165,
    label: 'EU27 non-household band IB, 20–499 MWh/year; ' + eurostatTariffBasis,
    url: eurostatTariffUrl + '&nrg_cons=MWH20-499',
  },
  EU_IC: {
    currency: 'EUR',
    rate: 0.1800,
    label: 'EU27 non-household band IC, 500–1,999 MWh/year (large venue); ' + eurostatTariffBasis,
    url: eurostatTariffUrl + '&nrg_cons=MWH500-1999',
  },
} as const;

export type EnergyInputs = {
  peak: number; dayKw: number; nightKw: number; dayHours: number; nightHours: number;
  days: number; years: number; rate: number; capital?: number; annualService?: number;
};

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function energyCostBlock(input: EnergyInputs, region: keyof typeof tariffs, format: 'markdown' | 'html', siteTariff = false): string | null {
  const { peak, dayKw, nightKw, dayHours, nightHours, days, years, rate, capital, annualService } = input;
  const finiteNonnegative = (value: number) => Number.isFinite(value) && value >= 0;
  const operatingHours = dayHours + nightHours;
  if (![peak, dayKw, nightKw, dayHours, nightHours, days, years, rate].every(finiteNonnegative)
    || !(peak > 0 && days > 0 && days <= 366 && years > 0)
    || operatingHours > 24 || operatingHours <= 0 || !Number.isInteger(days) || !Number.isInteger(years)
    || dayKw > peak || nightKw > peak
    || (capital === undefined) !== (annualService === undefined)) return null;

  const annualKwh = (dayKw * dayHours + nightKw * nightHours) * days;
  const annualEnergyCost = annualKwh * rate;
  const periodEnergyCost = annualEnergyCost * years;
  if (![annualKwh, annualEnergyCost, periodEnergyCost].every(Number.isFinite)) return null;

  const tariff = tariffs[region];
  const money = (value: number) => tariff.currency + ' ' + value.toFixed(2);
  const rows = [
    ['Maximum connected load', peak + ' kW at 100% output; use for electrical design review'],
    ['Daytime operating load', dayKw + ' kW for ' + dayHours + ' h/day'],
    ['Night operating load', nightKw + ' kW for ' + nightHours + ' h/day'],
    ['Operating schedule', days + ' days/year for ' + years + ' years'],
    ['Annual electricity use', annualKwh.toFixed(2) + ' kWh'],
    ['Energy tariff', tariff.currency + ' ' + rate.toFixed(4) + '/kWh (' + (siteTariff ? 'site tariff' : 'reference rate') + ')'],
    ['Annual energy cost', money(annualEnergyCost)],
    ['Energy cost over study period', money(periodEnergyCost)],
  ];
  if (capital !== undefined && annualService !== undefined) {
    const totalOwnershipCost = capital + (annualEnergyCost + annualService) * years;
    if (![capital, annualService, totalOwnershipCost].every(finiteNonnegative)) return null;
    rows.push(['Capital cost', money(capital)], ['Annual service cost', money(annualService)], ['Undiscounted ownership cost', money(totalOwnershipCost)]);
  }

  const heading = ACTIVE_PACK.slot4Editorial.energyBudgetHeading ?? 'Commercial Equipment Electricity and Night-Dimming Budget';
  const note = 'Use measured operating kW for each time band. Night load already reflects dimming. Replace the reference with the site tariff; exclude demand charges unless calculated separately. Confirm circuit design at full load.';
  if (format === 'html') {
    return '<h2>' + escapeHtml(heading) + '</h2><p>' + escapeHtml(note) + '</p>'
      + '<table><caption>' + escapeHtml(heading) + '</caption><thead><tr><th scope="col">Input or result</th><th scope="col">Value</th></tr></thead><tbody>'
      + rows.map(([label, value]) => '<tr><th scope="row">' + escapeHtml(label) + '</th><td>' + escapeHtml(value) + '</td></tr>').join('')
      + '</tbody></table><p><a target="_blank" rel="noopener noreferrer" href="' + escapeHtml(tariff.url) + '">' + escapeHtml(tariff.label) + '</a></p>';
  }
  return [
    '# ' + heading, note, '| Input or result | Value |', '|---|---|',
    ...rows.map(([label, value]) => '| ' + label + ' | ' + value + ' |'),
    tariff.label + ' — ' + tariff.url,
  ].join('\n');
}
