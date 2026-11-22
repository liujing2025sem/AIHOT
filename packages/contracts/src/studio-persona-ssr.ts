import type { GeoPersona } from './studio-geo-personas.ts';

// Within each set the statements run from 1 (declines) to 5 (requests a formal quote).
export const SSR_B2B_ANCHOR_SETS = [
  [
    'Generic marketing fluff. Missing operating power specs and compliance standards. Cannot submit this for engineering and will not inquire. 营销空话，缺工况参数，不询盘。',
    'Basic product category only. Voltage and thermal limits lack test evidence. Unlikely to inquire until critical specs arrive. 关键工况缺失，暂不询盘。',
    'Some initial numbers help. Local tariff assumptions and installation clearance need clarification before RFQ. 部分参数可用，待补条件再评估。',
    'Power and luminance metrics cover our operating conditions. The applicable standards have clear caveats. Likely to shortlist and send a technical inquiry. 倾向发起技术询盘。',
    'Complete power and thermal breakdown with source-verified evidence and compliance scope. Ready to request BOM, CAD drawing, and formal project quote. 工况标准与证据齐全，准备索取正式报价。',
  ],
  [
    'Vague promotional claims and generic marketing language. Missing operating specs and power draw. I cannot submit and will not inquire. 宣传空泛，缺少参数，不会询价。',
    'I recognize the display category but critical voltage and heat limits are missing. Unlikely to contact the supplier yet. 缺测试数据，暂缓询盘。',
    'Partial parameters answer part of our question. Need clarification on local compliance and service clearance before deciding. 参数部分可用，仍需澄清。',
    'Documented power draw, luminance and relevant standards address key constraints. I would shortlist this vendor for a technical inquiry. 可列入候选，发起技术询盘。',
    'Verified peak and dimmed kWh breakdown, UL 48 and front-service clearance complete the submittal. Ready to request a BOM, CAD drawing and formal quote. 索取 BOM 和 CAD 正式报价。',
  ],
  [
    'Marketing fluff without concrete specifications. Missing power specs, standards and clearance. No engineering submittal possible. Will not inquire. 营销空话不询盘。',
    'The basic sign description lacks critical operating conditions or verifiable tests. Major details missing so unlikely to inquire. 关键工况缺失，暂不询盘。',
    'The initial measurements are useful but the tariff and local approval remain open. Neutral pending clarification before RFQ. 等补齐安装条件再评估。',
    'The operating envelope and standards are documented with limitations. Likely to send a technical inquiry and shortlist the supplier. 工况与标准较完整，倾向技术询盘。',
    'Complete measurable operating conditions, power and thermal evidence fit the project. Request the bill of materials, CAD drawings and formal quotation now. 证据齐全，准备索取 BOM/CAD 正式报价。',
  ],
] as const;

type Vector = Map<string, number>;
function vector(text: string): Vector {
  const words = text.normalize('NFKC').toLowerCase().match(/[a-z0-9]+|[\p{Script=Han}]+/gu) ?? [];
  const features: Vector = new Map();
  function add(key: string, weight: number) {
    features.set(key, (features.get(key) ?? 0) + weight);
  }
  words.forEach((word, i) => {
    add('w:' + word, 1);
    if (i) add('b:' + words[i - 1] + ' ' + word, 1.5);
    const sizes = /\p{Script=Han}/u.test(word) ? [2, 3, 4] : [3, 4];
    for (const n of sizes) {
      for (let j = 0; j <= word.length - n; j++) add('c:' + word.slice(j, j + n), n === 2 ? 1 : 0.45);
    }
  });
  const norm = Math.sqrt([...features.values()].reduce((sum, v) => sum + v * v, 0));
  for (const [key, value] of features) features.set(key, value / norm);
  return features;
}

const referenceVectors = SSR_B2B_ANCHOR_SETS.map(set => set.map(vector));
function rating(text: string, epsilon: number) {
  if (!Number.isFinite(epsilon) || epsilon < 0) throw new RangeError('SSR epsilon must be finite and non-negative');
  const reaction = vector(text);
  const perSetSimilarities = referenceVectors.map(set => set.map(anchor => {
    let dot = 0;
    for (const [key, weight] of anchor) dot += weight * (reaction.get(key) ?? 0);
    return Math.min(1, dot);
  }));
  const probabilities = perSetSimilarities.map(row => {
    const min = Math.min(...row), least = row.indexOf(min);
    const weights = row.map((value, index) => value - min + (index === least ? epsilon : 0));
    const total = weights.reduce((sum, w) => sum + w, 0);
    return weights.map(w => total > 0 ? w / total : 0.2);
  });
  const means = probabilities[0]!.map((_, r) => probabilities.reduce((sum, p) => sum + p[r]!, 0) / probabilities.length);
  const mass = means.reduce((sum, p) => sum + p, 0);
  const pmf = means.map(value => value / mass);
  const expectedIntent = Number(pmf.reduce((sum, p, i) => sum + p * (i + 1), 0).toFixed(2));
  return { pmf, expectedIntent, perSetSimilarities };
}

export type PersonaSsrInput = {
  persona: GeoPersona;
  titleEn: string;
  bodyEn: string;
  buyerReactionText?: string;
  epsilon?: number;
};

export function evaluatePersonaSsrIntent({ persona, titleEn, bodyEn, buyerReactionText, epsilon = 0.02 }: PersonaSsrInput) {
  const text = (titleEn + '\n' + bodyEn).toLowerCase();
  const coveredConditions = [], missingConditions = [];
  for (const { id, label, terms } of persona.mandatoryConditions) {
    const matchedTerms = terms.filter(term => text.includes(term.toLowerCase()));
    if (matchedTerms.length) coveredConditions.push({ id, label, matchedTerms });
    else missingConditions.push({ id, label, expectedTerms: terms });
  }
  const elicitationPrompt = [
    'Role-play the following procurement buyer reviewing an LED display draft.',
    [persona.nameZh, persona.roleLabel, persona.regionLabel].join(' · '),
    persona.operatingContextEn, persona.budgetAndTariffEn,
    'Applicable standards: ' + persona.complianceStandards.join(', '),
    'Buyer questions:', ...persona.fanOutPromptsEn,
    'Read the draft below. In 2–4 sentences describe which specifications helped, what is still missing for submittal, and whether you would request a BOM, CAD drawing and formal quote.',
    'Write natural free text only; do NOT output a numeric 1-5 rating, per arXiv:2510.08338 SSR protocol.',
    titleEn, bodyEn,
  ].join('\n\n');
  return { coveredConditions, missingConditions, coverageScore: Math.round(coveredConditions.length * 100 / persona.mandatoryConditions.length),
    elicitationPrompt, ssr: buyerReactionText?.trim() ? rating(buyerReactionText, epsilon) : null };
}
