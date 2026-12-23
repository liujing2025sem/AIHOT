/** Extract software/firmware/document version tokens while ignoring dimensions like "2.6 mm" or "2.6 nits" (F9). */
export function extractScopedVersions(text: string): Array<{ raw: string; normalized: string; start: number; end: number }> {
  const out: Array<{ raw: string; normalized: string; start: number; end: number }> = [];
  const re = /\b(?:(?:[A-Z]{2,}[A-Z0-9-]*\s+(?:[A-Z][a-z]+\s+)?|)(?:firmware|software|release|version|edition|amendment|controller|platform|manual|driver|build|rev)\s+|(?:[A-Z]{2,}[A-Z0-9-]*\s+(?:[A-Z][a-z]+\s+)?))?(?:v|V)?(\d+\.\d+(?:\.\d+){0,2})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const num = m[1]!;
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 24);
    const before = text.slice(Math.max(0, m.index - 24), m.index);
    if (/^\s*(?:mm|cm|m|ft|in|μm|µm|nm|nits?|cd\/m[²2]|k?Hz|k?Wh?|W|mA|V|VAC|VDC|ms|s|°C|℃|%|kg|lbs|sqm|m2|m²|px|g\/m|oz|TEU|gsm)\b/i.test(after)) continue;
    if (/(?:^|[^\w])P$/i.test(before) || /^(?:19|20)\d{2}\.\d{1,2}/.test(num)) continue;
    const hasPrefix = /(?:^|\s)(?:v|V)\d/.test(m[0])
      || /(?:firmware|software|release|version|edition|amendment|controller|platform|manual|driver|build|rev|版本|固件)/i.test(m[0] + ' ' + before)
      || /^[A-Z]{2,}[A-Z0-9-]*\s+/.test(m[0]);
    if (!hasPrefix) continue;
    out.push({ raw: m[0].trim(), normalized: num, start: m.index, end: m.index + m[0].length });
  }
  return out;
}

type ScopedSpecToken = { raw: string; value: string; canonicalUnit: string; start: number; end: number };
const MODEL_TOKEN = /\b[a-z]{2,}(?:-[a-z]+)*-?\d{2,}[a-z0-9]*(?:[-\s]+Pro)?\b/gi;
const modelKey = (value: string) => value.toLowerCase().replace(/[-\s]+/g, ' ');
const models = (sentence: string) => Array.from(sentence.matchAll(MODEL_TOKEN), m => modelKey(m[0]));

function versionKind(text: string, start: number, end: number) {
  // Bind the version to its nearest document or software noun, across verbs but not clauses.
  const lead = text.slice(Math.max(0, start - 68), end).split(/[。！？;，,\n]|[.!?](?=\s)/).at(-1)!;
  const role = /\b(?:firmware|software|manual|driver|specification|documentation)\b|固件|软件|手册|驱动程序|规格书/gi;
  const before = lead.match(role)?.at(-1);
  const after = text.slice(end, end + 40).replace(/^\s*(?:的|(?:is\s+)?(?:(?:the|a|new|current|latest)\s+)*)/i, '');
  const next = role.exec(after);
  const word = before ?? (next?.index === 0 ? next[0] : undefined);
  if (!word) return null;
  const aliases: Record<string, string> = { 固件:'firmware', 软件:'software', 手册:'manual', 驱动程序:'driver', 规格书:'specification' };
  return aliases[word] ?? word.toLowerCase();
}

function claimSubjects(text: string, start: number, end: number, inherit = false) {
  // Keep decimals intact. Group co-subjects, but never give a later model the first one's predicate.
  const lead = text.slice(0,start).split(/[。！？;；\n]|[.!?](?=\s)/);
  const left = lead.at(-1)!;
  const right = text.slice(end).split(/[。！？;；\n]|[.!?](?=\s|$)/,1)[0];
  const sentence = left + text.slice(start,end) + right;
  const mentions = [...sentence.matchAll(MODEL_TOKEN)];
  if (!mentions.length) return inherit && lead.length > 1 ? models(lead.at(-2)!) : [];
  if (mentions.length === 1) return [modelKey(mentions[0][0])];
  const groups: { start:number; end:number; names:string[] }[] = [];
  for (const match of mentions) {
    const last = groups.at(-1);
    const name = modelKey(match[0]);
    if (last && /^\s*(?:,?\s*(?:and|or)|[,&/、和与及])\s*$/i.test(sentence.slice(last.end,match.index))) {
      last.names.push(name);
      last.end = match.index + match[0].length;
    } else groups.push({ start:match.index, end:match.index + match[0].length, names:[name] });
  }
  if (groups.length === 1 && /分别|\brespectively\b/i.test(sentence)) {
    const values = extractScopedSpecs(sentence);
    const index = values.findIndex(v => v.start === left.length);
    if (index >= 0 && values.length === mentions.length) return [groups[0].names[index]];
    // Do not infer a shared specification from an unpaired comparison.
    return [];
  }
  const claimEnd = left.length + end - start;
  const previous = groups.findLast(g => g.start < claimEnd);
  const next = groups.find(g => g.start >= claimEnd);
  if (!previous) return groups[0].names;
  if (!next) return previous.names;
  // "5000 nits, compared with 7500 nits for the B model" puts the second subject after the value.
  const connector = sentence.slice(claimEnd, next.start).trim();
  if (/^(?:(?:for|on|in|from|by)(?:\s+(?:the|an?|this|that|our|its))?|用于|对应|适用于|来自)$/i.test(connector)) return next.names;
  return previous.names;
}

// Compare the quantity as written. Neither a currency nor an area denominator can be inferred.
const number = String.raw`[+\-−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const currency = 'USD|EUR|CNY|RMB|VND|GBP|CAD|AUD|HKD|SGD';
const quantity = new RegExp(
  '(?<![a-z0-9_.])(?:(?:(' + currency + ')\\s*|([$€£¥]))(' + number + ')|(' + number + ')' +
  '(?:\\s*(?:[–—~～-]|to|至)\\s*(' + number + '))?\\s*(' + currency +
  '|nits?|cd/m[²2]|尼特|ms|k?hz|mm|毫米|cm|μm|µm|k?wh|k?w(?:\\s*/\\s*m[²2])?|vac|vdc|v|mA|°[CF]|℃|gsm|g/m[²2]|D|denier|days?|hours?|天|小时)(?![a-z0-9_]))',
  'gi',
);
const aliases: Record<string,string> = {
  'nit':'nits', 'cd/m2':'nits', '尼特':'nits', '毫米':'mm', 'g/m2':'gsm', '℃':'°c', 'denier':'d', 'µm':'μm',
  'days':'day', '天':'day', '小时':'hour', 'hours':'hour', 'rmb':'cny', '€':'eur', '£':'gbp',
};

function extractScopedSpecs(text: string): ScopedSpecToken[] {
  const out: ScopedSpecToken[] = [];
  for (const m of text.matchAll(quantity)) {
    const [raw, money, symbol, amount, low, high, suffix] = m;
    const unit = (money ?? symbol ?? suffix).toLowerCase().replace(/²/g,'2').replace(/\s/g,'');
    let canonicalUnit = aliases[unit] ?? unit;
    const start = m.index, end = start + raw.length;
    if (canonicalUnit === 'day' || canonicalUnit === 'hour') {
      // Scope duration to a named service, without reinterpreting calendar dates and writing windows.
      const context = text.slice(Math.max(start-42,0),end+38).split(/[。！？\n,，;；]|[.!?](?=\s)/)
        .find(segment => segment.includes(raw)) ?? '';
      if (/free\s*(?:time|days?|detention|demurrage)|免箱|免堆|免租/i.test(context)) canonicalUnit += ':free';
      else if (/transit|shipping|door.to.door|delivery|lead time|到门|交期|送达|航程/i.test(context)) canonicalUnit += ':delivery';
      else continue;
    }
    const value = (amount ?? (high ? low + '…' + high : low)).replaceAll(',', '').replaceAll('−','-');
    out.push({raw, value, canonicalUnit, start, end});
  }
  return out;
}

/** Match only statements within the selected evidence. Keep visible text offsets for review and correction. */
export function unsupportedClaims(text: string, evidence: readonly string[], scoped: boolean, manualRevisions: ReadonlySet<string>) {
  const rejected: {quote:string; start:number; end:number; reasonZh:string; repairZh:string}[] = [];
  // A filename or an opaque path segment is not a model claim in the copy.
  const copy = text.replace(/https?:\/\/[^\s<>")\]]+/gi, url => ' '.repeat(url.length));
  const supported = new Set(evidence.flatMap(models));
  if (scoped) {
    for (const m of copy.matchAll(MODEL_TOKEN)) {
      if (supported.has(modelKey(m[0]))) continue;
      rejected.push({quote:m[0], start:m.index, end:m.index + m[0].length,
        reasonZh:'型号不在已核验的原文摘录中。', repairZh:'核对产品型号和对应标题，补齐该型号的原文摘录。'});
    }
  }
  const versions = evidence.flatMap(body => extractScopedVersions(body).map(v => ({
    version:v.normalized, kind:versionKind(body,v.start,v.end), subjects:claimSubjects(body,v.start,v.end),
  })));
  for (const ver of extractScopedVersions(copy)) {
    const kind = versionKind(copy,ver.start,ver.end);
    if (kind === 'manual' && manualRevisions.has(ver.normalized)) continue;
    const subjects = claimSubjects(copy,ver.start,ver.end);
    if (versions.some(v => v.version === ver.normalized && (!scoped || (
      (!kind || v.kind === kind) && (!v.subjects.length || subjects.every(model => v.subjects.includes(model)))
    )))) continue;
    rejected.push({quote:ver.raw, start:ver.start, end:ver.end,
      reasonZh:'版本号与原文中的产品或文件类型不匹配。', repairZh:'核对型号与文件类型，分别查证手册、软件和固件版本。'});
  }
  const specs = evidence.flatMap(body => extractScopedSpecs(body).map(spec => ({
    ...spec, subjects:claimSubjects(body,spec.start,spec.end),
  })));
  for (const spec of extractScopedSpecs(copy)) {
    const around = copy.slice(Math.max(0, spec.start - 30), spec.end + 30);
    if (/(?:并非|不是|未核实|待确认|example|illustrative|hypothet)/i.test(around)) continue;
    const subjects = scoped ? claimSubjects(copy,spec.start,spec.end,true) : [];
    // An unnamed number cannot choose between multiple products in the evidence.
    const ambiguous = scoped && !subjects.length && supported.size > 1;
    if (!ambiguous && specs.some(s => s.value === spec.value && s.canonicalUnit === spec.canonicalUnit &&
        subjects.every(model => s.subjects.includes(model)))) continue;
    rejected.push({quote:spec.raw, start:spec.start, end:spec.end,
      reasonZh:'关键规格数值未在绑定的原文中以同单位出现，禁止跨型号或跨单位拼凑。', repairZh:'核对原文中该型号的指标与单位，否则移除该数值。'});
  }
  return rejected;
}
