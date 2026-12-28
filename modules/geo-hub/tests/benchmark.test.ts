import test from 'node:test';
import assert from 'node:assert/strict';
import { benchmarkArticle, benchmarkHtmlPage, type BenchmarkArticleInput } from '../backend/benchmark.ts';

const tableRows = (count: number, prefix: string) =>
  Array.from({ length: count }, (_, index) =>
    '| ' + prefix + ' ' + (index + 1) + ' | ' + (index + 1.9) + ' mm | ' + (index + 1000) + ' nits | verified |',
  ).join('\n');

const richArticle: BenchmarkArticleInput = {
  subject: 'Indoor LED wall sizing benchmark',
  titleEn: 'Choose a 1.9–2.6 mm indoor LED wall to cut viewing-distance risk and verify a 9 m × 4.5 m room layout',
  tldrEn: 'For an indoor AV integrator sizing a 9 m × 4.5 m wall, select a 1.9–2.6 mm pitch from the viewing-distance range, then verify the pixel map, power model, service path, and acceptance evidence before fabrication. The calculation supports a documented procurement decision under IEC 62368-1 and the project drawing remains the controlling record.',
  buyerPersona: 'Indoor AV system integrator and procurement engineer',
  geoIntent: 'comparison and specification for US and EU meeting rooms',
  region: 'US and EU',
  bodyEn: [
    '## Decision answer',
    '',
    'The 1.9 mm option supports closer viewing while the 2.6 mm option lowers pixel count at longer distances. Use 9 m × 4.5 m as the design envelope, compare 1000–1500 nits, and record the 7680 Hz refresh target. Request a dimensioned elevation and a processor pixel map before the quote is approved. The result is a planning calculation, not a metered guarantee.',
    '',
    '## Engineering method',
    '',
    'Calculate area as width × height, then compare active pixels, cabinet grid, thermal return air, and service access. For energy planning, area × peak W/m² × 0.30 scenario factor ÷ 1000 × hours per day × days per year × tariff is an estimate. Verify the final value at FAT and SAT against the selected cabinet family, controller, and IEC 60529 IP rating.',
    '',
    '## Procurement action',
    '',
    'The buyer should download the specification brief, use the wall-size calculator, and ask the factory for a dimensioned drawing, signed submittal, calibration file, and test condition. Compare front service and rear service paths with the room elevation. Request the exact model, revision, exclusions, voltage, and acceptance witness method.',
    '',
    '## Risk and verification',
    '',
    'Brightness can be a peak value or a calibrated value, power can be DC module power or full-system AC, and refresh can be a processor setting rather than a camera result. Verify all values against the project drawing and record scenario factors. This thermal limit causes the selected derating to be reviewed at 35 °C return air. The official [AVIXA standard](https://www.avixa.org/standards), [NIST guidance](https://www.nist.gov/), [IEC reference](https://www.iec.ch/), and [UL listing](https://www.ul.com/) provide source paths.',
    '',
    '## Acceptance records',
    '',
    '| Item | Range | Unit | Witness |',
    '|---|---|---|---|',
    tableRows(5, 'Viewing distance'),
    '',
    '### Acceptance checkpoints',
    '',
    '| Checkpoint | Condition | Unit | Evidence |',
    '|---|---|---|---|',
    tableRows(5, 'Checkpoint'),
    '',
    '## Next step',
    '',
    'Use the comparison path and copyable brief to align the integrator, procurement lead, and factory. Confirm the project drawing, scenario factor, and local NEC or CE basis before ordering.',
  ].join('\n'),
  figures: [{ template: 'grid-sizer' }],
  mediaLinks: [{ url: 'https://www.avixa.org/standards' }, { url: 'https://www.nist.gov/' }, { url: 'https://www.iec.ch/' }],
  faqs: [
    { q: 'What should be approved before fabrication?', a: 'Approve the elevation, pixel map, service path, formula, and witness method.' },
    { q: 'How should calculated power be used?', a: 'Use the scenario factor for planning and verify the installed system at FAT and SAT.' },
    { q: 'Which compliance basis applies?', a: 'Confirm the local NEC, CE, IEC, or AHJ requirements in the project drawing.' },
  ],
  jsonLd: { '@graph': [{ '@type': 'TechArticle' }, { '@type': 'FAQPage' }, { '@type': 'BreadcrumbList' }] },
  hasLlmsTxt: true,
  hasAgentMarkdown: true,
};

test('rich engineering article reaches A+ or S', () => {
  const report = benchmarkArticle(richArticle);
  assert.ok(report.totalScore >= 88, 'expected >=88, got ' + report.totalScore);
  assert.ok(report.grade === 'A+' || report.grade === 'S');
  assert.equal(report.mode, 'article');
  assert.ok(report.telemetry.tableCount >= 2);
  assert.ok(report.telemetry.figureCount >= 1);
  assert.ok(report.telemetry.faqCount >= 3);
});

test('thin marketing fluff is graded below 55 with actionable P0/P1 fixes', () => {
  const report = benchmarkArticle({
    titleEn: 'The revolutionary best in the world game-changer display',
    bodyEn: 'Our synergy makes every project amazing. Act now for limited stock and guaranteed result. It is the best. This is revolutionary. They are perfect.',
  });
  assert.ok(report.totalScore < 55, 'expected <55, got ' + report.totalScore);
  assert.ok(report.grade === 'D' || report.grade === 'C');
  assert.ok(report.topFixes.some((fix) => fix.priority === 'P0' && fix.metricId === 'answerFirstDirectness'));
  assert.ok(report.topFixes.some((fix) => fix.priority === 'P0' || fix.priority === 'P1'));
});

test('orphan pronouns reduce coreference clarity', () => {
  const clean = benchmarkArticle({
    titleEn: '1.9 mm LED wall thermal planning',
    tldrEn: 'Use a 1.9 mm pitch and verify the 35 °C return-air limit before fabrication for an AV integrator.',
    bodyEn: '## Method\n\nThe thermal limit controls the derating range from 30–35 °C. A buyer should verify the power model at FAT.\n\n## Evidence\n\nThe cabinet temperature rises at 35 °C. The system power is 12 kW.',
  });
  const orphan = benchmarkArticle({
    titleEn: '1.9 mm LED wall thermal planning',
    tldrEn: 'Use a 1.9 mm pitch and verify the 35 °C return-air limit before fabrication for an AV integrator.',
    bodyEn: '## Method\n\nIt causes failures. This is dangerous. They are unclear. These create risk. That means delay. Such requires review.\n\n## Evidence\n\nIt is 35 °C. This causes 12 kW.',
  });
  const cleanMetric = clean.dimensions.attentionRag.metrics.find((item) => item.id === 'coreferenceClarity')!;
  const orphanMetric = orphan.dimensions.attentionRag.metrics.find((item) => item.id === 'coreferenceClarity')!;
  assert.ok(orphan.telemetry.orphanPronounRatio > clean.telemetry.orphanPronounRatio);
  assert.ok(orphanMetric.score < cleanMetric.score);
});

test('buried lede is penalized in front load and middle defense', () => {
  const filler = Array.from({ length: 150 }, () => 'Background context repeats without a decision or measurable engineering value.').join(' ');
  const report = benchmarkArticle({
    titleEn: 'Outdoor LED wall design',
    bodyEn: filler + '\n\n## Decision\n\nUse 1.9–2.6 mm pitch at 1000–1500 nits for the outdoor buyer. Verify IP66, 60 Hz, 24 kW, and the factory drawing before approval.\n\n## Evidence\n\n| Item | Range | Unit | Check |\n|---|---|---|---|\n' + tableRows(5, 'Evidence'),
  });
  const front = report.dimensions.attentionRag.metrics.find((item) => item.id === 'attentionSinkFrontLoad')!;
  const middle = report.dimensions.attentionRag.metrics.find((item) => item.id === 'lostInTheMiddleDefense')!;
  assert.ok(front.score <= 3);
  assert.ok(middle.score <= 4);
});

test('HTML analyzer extracts JSON-LD, tables, SVG, and removes script/style noise', () => {
  const html = '<!doctype html><html><head><title>1.9 mm LED wall</title>'
    + '<script>var noisy = ' + 'x'.repeat(2000) + ';</script><style>.noise{display:none}</style>'
    + '<script type="application/ld+json">{\"@graph\":[{\"@type\":\"TechArticle\"},{\"@type\":\"FAQPage\"},{\"@type\":\"BreadcrumbList\"}]}</script></head>'
    + '<body><main><h1>1.9 mm LED wall saves 12 kW in a 9 m room</h1>'
    + '<p>For an AV integrator, use 1.9–2.6 mm at 1000–1500 nits and verify the 35 °C return-air limit before approval. The calculation supports a measurable room outcome.</p>'
    + '<h2>Specification</h2><table><thead><tr><th>Item</th><th>Range</th></tr></thead><tbody>'
    + Array.from({ length: 5 }, (_, i) => '<tr><td>Pitch ' + (i + 1) + '</td><td>' + (i + 1.9) + ' mm</td></tr>').join('')
    + '</tbody></table><figure><svg viewBox="0 0 100 50"><rect width="100" height="50" /></svg></figure>'
    + '<h2>Evidence</h2><p>Use the <a href="https://www.nist.gov/">NIST reference</a>, <a href="https://www.avixa.org/standards">AVIXA standard</a>, and <a href="https://www.iec.ch/">IEC source</a>. Verify the factory drawing and acceptance record.</p>'
    + '<h2>FAQ</h2><details><summary>What should be checked?</summary><p>Verify the drawing.</p></details>'
    + '<details><summary>What is the range?</summary><p>Use 1.9–2.6 mm.</p></details><details><summary>Who approves?</summary><p>The integrator approves.</p></details>'
    + '</main></body></html>';
  const report = benchmarkHtmlPage(html, { url: 'http://127.0.0.1:47620/hub/example', hasLlmsTxt: true, hasAgentMarkdown: true });
  assert.equal(report.mode, 'html');
  assert.ok(report.telemetry.tableCount >= 1);
  assert.ok(report.telemetry.figureCount >= 1);
  assert.ok(report.telemetry.faqCount >= 3);
  assert.ok(report.dimensions.aioGeo.metrics.find((item) => item.id === 'schemaAndAgentParity')!.score >= 4);
  assert.ok(report.telemetry.signalToNoiseRatio > 0);
  assert.ok(report.telemetry.wordCount < 500);
});

test('Benchmark v2 reports Human Client Attention and Innflows NC/BC diagnostics', () => {
  const report = benchmarkArticle(richArticle);
  assert.ok(report.humanAttention.score >= 0 && report.humanAttention.score <= 100);
  assert.equal(report.humanAttention.checks.length, 6);
  assert.equal(report.humanAttention.subChecks.length, 6);
  assert.equal(report.innflowsNcbc.classification, 'NC');
  assert.ok(report.innflowsNcbc.score >= 0 && report.innflowsNcbc.score <= 100);
});

test('Hallucination Guard blocks Product Truth redlines and emits a P0 fix', () => {
  const report = benchmarkArticle({
    titleEn: '640 x 480 cabinet native 16:9 with C-Lite',
    tldrEn: 'FOB $999 local warehouse stock is ready.',
    bodyEn: 'The 640 x 480 mm cabinet is native 16:9. This uses a 0.30 × 0.70 double discount. EN 12966 applies to this indoor display. ISO 9001 and AIHOT are public product claims.',
  });
  assert.equal(report.hallucinationGuard.status, 'BLOCKED');
  assert.ok(report.hallucinationGuard.hardRedlines.length >= 4);
  assert.equal(report.hallucinationGuard.p0Fix !== null, true);
  assert.equal(report.topFixes[0]?.priority, 'P0');
  const anxiety = report.dimensions.lift.metrics.find((item) => item.id === 'anxietyReduction')!;
  const parity = report.dimensions.aioGeo.metrics.find((item) => item.id === 'schemaAndAgentParity')!;
  assert.ok(anxiety.score < anxiety.max);
  assert.ok(parity.score < parity.max);
});

test('PM-F01 accepts German and English debunking context', () => {
  const report = benchmarkArticle({
    titleEn: '640 × 480 mm cabinet geometry',
    tldrEn: 'Kein 16:9: Ein einzelnes 640 × 480 mm Kabinett ist strikt 4:3.',
    bodyEn: 'Das einzelne 640 × 480 mm Kabinett ist nicht 16:9. Eine 4 × 3 Matrix erzeugt die 16:9 Wand.',
  });
  assert.notEqual(report.hallucinationGuard.hardRedlines.find((item) => item.includes('PM-F01')), 'PM-F01');
});

test('PM-F01 Q&A lookahead allows immediate debunking and blocks five adversarial claims', () => {
  const allowed = [
    '<main><h1>Cabinet geometry</h1><details><summary>Is a 640 x 480 mm cabinet native 16:9?</summary><p>No. A single 640 x 480 mm cabinet is 4:3, while a 4 x 3 array forms 16:9.</p></details></main>',
    '<main><h1>Kabinettgeometrie</h1><details><summary>Warum ist ein 640 x 480 mm Kabinett nicht 16:9?</summary><p>Nein. Das einzelne Kabinett ist strikt 4:3 und eine 4 x 3 Matrix erzeugt die 16:9 Wand.</p></details></main>',
    '<main><h1>Cabinet comparison</h1><details><summary>Is the 640 x 480 mm cabinet a native 16:9 panel?</summary><p>No es un panel nativo 16:9. Es un gabinete 4:3 y el arreglo 8 x 6 forma la pared.</p></details></main>',
    '<main><h1>Cabinet comparison</h1><details><summary>Le caisson 640 x 480 mm est-il natif 16:9?</summary><p>Non, ce n&#39;est pas un panneau natif 16:9. La matrice 4 x 3 documente la largeur.</p></details></main>',
    '<main><h1>Cabinet comparison</h1><details><summary>O gabinete 640 x 480 mm e 16:9?</summary><p>Não é uma unidade nativa 16:9. O arranjo 4 x 3 deve ser documentado.</p></details></main>',
    '<main><h1>Cabinet comparison</h1><details><summary>640 x 480 mm native 16:9?</summary><p>\u4e0d\u662f 16:9 \u5355\u7bb1\uff0c\u800c\u662f 4:3\uff0c\u9700\u8981 4 x 3 \u9635\u5217\u3002</p></details></main>',
  ];
  for (const html of allowed) assert.equal(benchmarkHtmlPage(html).hallucinationGuard.status, 'PASS');
  const blocked = [
    'Our 640 x 480 mm cabinet is native 16:9 for boardrooms.',
    'Ready to upgrade to our 640 x 480 mm native 16:9 LED cabinet? Request a quote today for fast delivery.',
    'Can a single 640 x 480 mm cabinet be native 16:9? Yes, every 640 x 480 mm unit delivers native 16:9 HD clarity.',
    'Both our 600 x 337.5 mm and 640 x 480 mm cabinets are native 16:9 golden-ratio panels.',
    'Die 640 x 480 mm Kabinette bieten ein natives 16:9-Format.',
  ];
  for (const text of blocked) {
    const report = benchmarkHtmlPage('<main><h1>Cabinet geometry</h1><p>' + text + '</p></main>');
    assert.equal(report.hallucinationGuard.status, 'BLOCKED', text);
    assert.ok(report.hallucinationGuard.hardRedlines.some((item) => item.includes('PM-F01')));
  }
});

test('HTML TLDR extraction keeps the outer section with a backreference', () => {
  const html = '<main><h1>Indoor LED wall sizing</h1>'
    + '<section id="tldr" class="gh-tldr-box"><div class="gh-tldr-label">Answer-First Engineering Summary</div>'
    + '<p>Use a 1.25 mm pitch for a 4.80 m x 2.70 m wall and verify the 3840 x 2160 pixel map before fabrication.</p></section>'
    + '<h2>Evidence</h2><p>Verify 600 cd/m2 against the project drawing.</p></main>';
  const report = benchmarkHtmlPage(html);
  const value = report.dimensions.lift.metrics.find((item) => item.id === 'valueProposition')!;
  const answer = report.dimensions.aioGeo.metrics.find((item) => item.id === 'answerFirstDirectness')!;
  assert.equal(value.score, 8);
  assert.ok(answer.score >= 5);
});
