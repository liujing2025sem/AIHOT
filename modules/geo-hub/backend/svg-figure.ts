export type FigureTemplate = 'grid-sizer' | 'bar-compare' | 'layer-stack' | 'signal-flow';

export type FigureParams = Record<string, unknown>;

export type FigureInput = FigureParams & {
  template: FigureTemplate;
  title?: string;
  caption?: string;
  alt_en?: string;
  caption_en?: string;
  params?: FigureParams;
};

export type ElevationInput = {
  targetWidthM: number;
  targetHeightM: number;
  actualWidthM: number;
  actualHeightM: number;
  cols: number;
  rows: number;
  cabinetMm: [number, number];
  openingDeltaMm?: [number, number];
  title?: string;
};

type NormalizedFigure = {
  template: FigureTemplate;
  title: string;
  caption: string;
  params: FigureParams;
};

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;');
const integer = (value: unknown, fallback: number, min = 1, max = Number.MAX_SAFE_INTEGER) => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? Math.max(min, Math.min(max, Math.floor(parsed))) : fallback;
};
const number = (value: unknown, fallback: number) => {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
};
const text = (value: unknown, fallback: string) => typeof value === 'string' && value.trim() ? value.trim() : fallback;

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)).map(([key, item]) => [key, stableValue(item)]));
  }
  return value;
}

function shortHash(value: unknown): string {
  const source = JSON.stringify(stableValue(value));
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).padStart(7, '0');
}

function normalize(input: FigureInput): NormalizedFigure {
  const params = input.params && typeof input.params === 'object' ? input.params : {};
  const merged = { ...params, ...input };
  return {
    template: input.template,
    title: text(merged.title ?? merged.alt_en, input.template),
    caption: text(merged.caption ?? merged.caption_en, 'Engineering diagram'),
    params: merged,
  };
}

const label = (value: string, x: number, y: number, size = 14, weight = 400, attrs = '') => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" ${attrs}>${esc(value)}</text>`;
const formatNumber = (value: number) => Number.isInteger(value) ? new Intl.NumberFormat('en-US').format(value) : new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);

function shell(input: NormalizedFigure, body: string, height = 380): string {
  const uid = shortHash(input);
  const titleId = `fig-title-${uid}`;
  const descId = `fig-desc-${uid}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 ${height}" role="img" aria-labelledby="${titleId} ${descId}"><title id="${titleId}">${esc(input.title)}</title><desc id="${descId}">${esc(input.caption)}</desc><rect width="800" height="${height}" fill="#f8f9fb"/><g font-family="Arial,Helvetica,sans-serif" fill="#111827">${body}</g></svg>`;
}

function gridFrom(value: unknown, fallback: [number, number]): [number, number] {
  if (!Array.isArray(value) || value.length !== 2) return fallback;
  return [integer(value[0], fallback[0]), integer(value[1], fallback[1])];
}

function resolutionOf(option: FigureParams, cols: number, rows: number): [number, number] {
  const candidate = option.resolutionPx;
  if (Array.isArray(candidate) && candidate.length === 2) return [integer(candidate[0], cols), integer(candidate[1], rows)];
  const pixelWidth = integer(option.pixelWidth ?? option.widthPx, 0, 0);
  const pixelHeight = integer(option.pixelHeight ?? option.heightPx, 0, 0);
  if (pixelWidth > 0 && pixelHeight > 0) return [pixelWidth, pixelHeight];
  const pitch = number(option.pitchMm ?? option.pitch_mm, 0);
  const rawCabinet = option.cabinetMm ?? option.cabinet_mm;
  const cabinetMm = Array.isArray(rawCabinet) && rawCabinet.length === 2 ? [number(rawCabinet[0], 500), number(rawCabinet[1], 500)] : [500, 500];
  if (pitch > 0) return [Math.max(1, Math.floor(cols * cabinetMm[0] / pitch)), Math.max(1, Math.floor(rows * cabinetMm[1] / pitch))];
  return [cols, rows];
}

function gridPanel(option: FigureParams, x: number, title: string, targetWidth: number, targetHeight: number): string {
  const rawCabinet = option.cabinetMm ?? option.cabinet_mm;
  const cabinetWidthM = Array.isArray(option.cabinet_m) && option.cabinet_m.length === 2 ? number(option.cabinet_m[0], 0.5) : Array.isArray(rawCabinet) && rawCabinet.length === 2 ? number(rawCabinet[0], 500) / 1000 : 0.5;
  const cabinetHeightM = Array.isArray(option.cabinet_m) && option.cabinet_m.length === 2 ? number(option.cabinet_m[1], 0.5) : Array.isArray(rawCabinet) && rawCabinet.length === 2 ? number(rawCabinet[1], 500) / 1000 : 0.5;
  const cols = integer(option.cols, Math.max(1, Math.round(targetWidth / cabinetWidthM)));
  const rows = integer(option.rows, Math.max(1, Math.round(targetHeight / cabinetHeightM)));
  const availableWidth = 340;
  const availableHeight = 205;
  const scale = Math.min(availableWidth / targetWidth, availableHeight / targetHeight);
  const panelWidth = targetWidth * scale;
  const panelHeight = targetHeight * scale;
  const left = x + (availableWidth - panelWidth) / 2;
  const top = 66 + (availableHeight - panelHeight) / 2;
  const cellWidth = panelWidth / cols;
  const cellHeight = panelHeight / rows;
  const cells = cols * rows <= 240
    ? Array.from({ length: cols * rows }, (_, index) => `<rect x="${left + (index % cols) * cellWidth}" y="${top + Math.floor(index / cols) * cellHeight}" width="${cellWidth}" height="${cellHeight}" fill="#ffffff" stroke="#9aa7b5" stroke-width="1"/>`).join('')
    : `<path d="M${left} ${top + panelHeight / 2}H${left + panelWidth} M${left + panelWidth / 2} ${top}V${top + panelHeight}" stroke="#9aa7b5" stroke-width="1"/>`;
  const [pixelWidth, pixelHeight] = resolutionOf(option, cols, rows);
  const count = integer(option.count, cols * rows, 0);
  return `${label(title, x + availableWidth / 2, 34, 16, 700, 'text-anchor="middle"')}<rect x="${left}" y="${top}" width="${panelWidth}" height="${panelHeight}" fill="#eaf2f8" stroke="#0f4c81" stroke-width="2"/>${cells}${label(`${cols} × ${rows} cabinets (${count} total)`, x + availableWidth / 2, 305, 14, 700, 'text-anchor="middle"')}${label(`${formatNumber(pixelWidth)} × ${formatNumber(pixelHeight)} px`, x + availableWidth / 2, 329, 13, 400, 'text-anchor="middle"')}${label(`${targetWidth.toFixed(2)} m × ${targetHeight.toFixed(2)} m opening`, x + availableWidth / 2, 351, 12, 400, 'text-anchor="middle"')}`;
}

function gridSizer(input: NormalizedFigure): string {
  const target = Array.isArray(input.params.target_m) && input.params.target_m.length === 2 ? input.params.target_m : undefined;
  const width = number(input.params.targetWidthM ?? input.params.widthM ?? input.params.targetW ?? target?.[0], 2);
  const height = number(input.params.targetHeightM ?? input.params.heightM ?? input.params.targetH ?? target?.[1], 1.125);
  const cols = integer(input.params.cols, 4);
  const rows = integer(input.params.rows, 3);
  const options = Array.isArray(input.params.options) ? input.params.options.filter((item): item is FigureParams => Boolean(item) && typeof item === 'object') : [];
  const option1 = input.params.option1 && typeof input.params.option1 === 'object' ? input.params.option1 as FigureParams : options[0] ?? { cols, rows, resolutionPx: input.params.resolutionPx };
  const option2 = input.params.option2 && typeof input.params.option2 === 'object' ? input.params.option2 as FigureParams : options[1] ?? { cols, rows, resolutionPx: input.params.resolutionPx };
  const targetWidth = Math.max(0.01, width);
  const targetHeight = Math.max(0.01, height);
  return `${label(input.title, 32, 28, 18, 700)}${gridPanel(option1, 25, text(option1.label, 'Option 1'), targetWidth, targetHeight)}${gridPanel(option2, 410, text(option2.label, 'Option 2'), targetWidth, targetHeight)}${label('TRUE opening aspect ratio preserved inside each viewport', 400, 375, 12, 400, 'text-anchor="middle"')}`;
}

function itemValues(input: NormalizedFigure): Array<{ name: string; value: number }> {
  const rawItems = input.params.items;
  if (Array.isArray(rawItems) && rawItems.length) {
    return rawItems.map((item, index) => {
      if (item && typeof item === 'object') {
        const record = item as Record<string, unknown>;
        return { name: text(record.label ?? record.label_en ?? record.name, `Item ${index + 1}`), value: number(record.value, 0) };
      }
      return { name: `Item ${index + 1}`, value: number(item, 0) };
    });
  }
  const labels = Array.isArray(input.params.labels) ? input.params.labels : ['Peak', 'Planning average', 'Reference'];
  const values = Array.isArray(input.params.values) ? input.params.values : [100, 60, 40];
  return labels.map((name, index) => ({ name: text(name, `Item ${index + 1}`), value: number(values[index], 0) }));
}

function barCompare(input: NormalizedFigure): { body: string; height: number } {
  const items = itemValues(input);
  const height = items.length > 4 ? Math.max(360, 110 + items.length * 46) : 380;
  const max = Math.max(1, ...items.map((item) => Math.abs(item.value)));
  const bars = items.map((item, index) => {
    const y = 64 + index * 46;
    const barWidth = Math.max(2, Math.abs(item.value) / max * 520);
    return `${label(item.name, 32, y + 21, 14, 700)}<rect x="190" y="${y}" width="${barWidth}" height="28" fill="${index === 0 ? '#0f4c81' : '#0284c7'}"/><text x="${Math.min(760, 200 + barWidth)}" y="${y + 20}" font-size="14">${esc(formatNumber(item.value))}</text>`;
  }).join('');
  return { body: `${label(input.title, 32, 30, 18, 700)}${bars}<line x1="190" y1="50" x2="190" y2="${Math.min(height - 34, 80 + items.length * 46)}" stroke="#9aa7b5"/>${label('relative comparison', 32, height - 18, 13)}`, height };
}

function layerStack(input: NormalizedFigure): string {
  const values = Array.isArray(input.params.layers) ? input.params.layers : Array.isArray(input.params.columns) ? input.params.columns : ['SMD', 'COB', 'MiP', 'GOB'];
  const layers = values.slice(0, 4).map((value, index) => text(value, ['SMD', 'COB', 'MiP', 'GOB'][index] ?? `Layer ${index + 1}`));
  const width = 720 / Math.max(2, layers.length);
  const cards = layers.map((name, index) => {
    const x = 40 + index * width;
    const engineeringLabel = name === 'SMD' ? 'surface-mount package' : name === 'COB' ? 'chip-on-board package' : name === 'MiP' ? 'mini / micro LED package' : 'glue-on-board protection';
    return `<rect x="${x + 8}" y="92" width="${width - 16}" height="178" rx="6" fill="${index % 2 ? '#d9e8f3' : '#ffffff'}" stroke="#0f4c81" stroke-width="2"/>${label(name, x + width / 2, 130, 20, 700, 'text-anchor="middle"')}${label(engineeringLabel, x + width / 2, 164, 12, 400, 'text-anchor="middle"')}${label('LED module layer', x + width / 2, 218, 13, 700, 'text-anchor="middle"')}${label(`${index + 1} / ${layers.length}`, x + width / 2, 248, 12, 400, 'text-anchor="middle"')}`;
  }).join('');
  return `${label(input.title, 32, 30, 18, 700)}${cards}${label('distinct package and protection layers', 400, 335, 13, 400, 'text-anchor="middle"')}`;
}

function signalFlow(input: NormalizedFigure): string {
  const rawGrid = input.params.grid;
  const legacyGrid = Array.isArray(rawGrid) && rawGrid.length > 0 && rawGrid.every((row) => Array.isArray(row));
  const steps = (Array.isArray(input.params.steps) ? input.params.steps : legacyGrid ? (rawGrid as unknown[]).flat() : ['Source', 'Processor', 'Distribution', 'Cabinet', 'Display']).map((value, index) => text(value, `Step ${index + 1}`));
  const rawPorts = input.params.ports;
  const ports = Array.isArray(rawPorts) ? Math.max(1, Math.min(16, rawPorts.length)) : integer(rawPorts, 4, 1, 16);
  const grid = legacyGrid ? [Math.max(1, (rawGrid as unknown[]).reduce<number>((max, row) => Math.max(max, Array.isArray(row) ? row.length : 0), 0)), Math.max(1, (rawGrid as unknown[]).length)] as [number, number] : gridFrom(rawGrid, [Math.max(1, steps.length), 1]);
  const cols = Math.max(1, grid[0]);
  const rows = Math.max(1, grid[1]);
  const cellWidth = 720 / cols;
  const cellHeight = 190 / rows;
  const positions = steps.map((_, index) => {
    const column = index % cols;
    const row = Math.floor(index / cols) % rows;
    return { x: 40 + column * cellWidth, y: 80 + row * cellHeight };
  });
  const uid = shortHash(input);
  const markerId = `arrow-${uid}`;
  const nodes = steps.map((name, index) => {
    const position = positions[index]!;
    const centerX = position.x + cellWidth / 2;
    const centerY = position.y + 35;
    const next = index < positions.length - 1 ? positions[index + 1]! : undefined;
    const connector = next ? `<path d="M${centerX + Math.min(56, cellWidth / 2 - 8)} ${centerY}H${next.x + Math.max(8, Math.min(24, cellWidth / 2 - 56))}" stroke="#0284c7" stroke-width="3" marker-end="url(#${markerId})"/>` : '';
    const portDots = Array.from({ length: Math.min(ports, 16) }, (_, port) => `<circle cx="${position.x + 10 + (port % 8) * Math.min(12, (cellWidth - 28) / 8)}" cy="${position.y + 10 + Math.floor(port / 8) * 10}" r="2" fill="#0f4c81"/>`).join('');
    return `${connector}<rect x="${position.x + 8}" y="${position.y + 14}" width="${Math.max(64, cellWidth - 16)}" height="70" rx="5" fill="#ffffff" stroke="#0f4c81" stroke-width="2"/>${portDots}${label(name, centerX, centerY + 5, 13, 700, 'text-anchor="middle"')}`;
  }).join('');
  const backup = input.params.backup === true ? `<path d="M${positions.at(-1)!.x + cellWidth / 2} ${positions.at(-1)!.y + 98}V300H${positions[0]!.x + cellWidth / 2}V${positions[0]!.y + 98}" stroke="#d97706" stroke-width="3" stroke-dasharray="8 6" fill="none" marker-end="url(#${markerId})"/>${label('backup return path', 400, 324, 12, 700, 'text-anchor="middle"')}` : '';
  return `${label(input.title, 32, 30, 18, 700)}<defs><marker id="${markerId}" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0,0 L0,6 L6,3 z" fill="#0284c7"/></marker></defs>${nodes}${backup}${label(`${ports} × 1G ports | grid ${cols} × ${rows}`, 32, 365, 13)}`;
}

export function renderHubFigureSvg(input: FigureInput): string {
  const normalized = normalize(input);
  if (normalized.template === 'grid-sizer') return shell(normalized, gridSizer(normalized));
  if (normalized.template === 'bar-compare') {
    const rendered = barCompare(normalized);
    return shell(normalized, rendered.body, rendered.height);
  }
  if (normalized.template === 'layer-stack') return shell(normalized, layerStack(normalized));
  return shell(normalized, signalFlow(normalized));
}

/**
 * A buyer-facing architectural elevation. The dashed frame is the requested opening, while the
 * light cabinet array shows the fitted integer grid and the silhouette fixes the scale in one glance.
 */
export function renderHubElevationSvg(input: ElevationInput): string {
  const uid = shortHash(input);
  const titleId = `elevation-title-${uid}`;
  const descId = `elevation-desc-${uid}`;
  const targetWidth = Math.max(0.01, input.targetWidthM);
  const targetHeight = Math.max(0.01, input.targetHeightM);
  const actualWidth = Math.max(0.01, input.actualWidthM);
  const actualHeight = Math.max(0.01, input.actualHeightM);
  const cols = Math.max(1, Math.floor(input.cols));
  const rows = Math.max(1, Math.floor(input.rows));
  const deltaWidth = input.openingDeltaMm?.[0] ?? Math.round((actualWidth - targetWidth) * 1000);
  const deltaHeight = input.openingDeltaMm?.[1] ?? Math.round((actualHeight - targetHeight) * 1000);
  const frame = { x: 96, y: 126, width: 720, height: 430 };
  const scale = Math.min(frame.width / targetWidth, frame.height / targetHeight);
  const openingWidth = targetWidth * scale;
  const openingHeight = targetHeight * scale;
  const openingX = frame.x + (frame.width - openingWidth) / 2;
  const openingY = frame.y + (frame.height - openingHeight) / 2;
  const arrayWidth = actualWidth * scale;
  const arrayHeight = actualHeight * scale;
  const arrayX = openingX + (openingWidth - arrayWidth) / 2;
  const arrayY = openingY + (openingHeight - arrayHeight) / 2;
  const seamX = Array.from({ length: Math.max(0, cols - 1) }, (_, index) => arrayX + ((index + 1) * arrayWidth) / cols).map((x) => `<line x1="${x.toFixed(2)}" y1="${arrayY.toFixed(2)}" x2="${x.toFixed(2)}" y2="${(arrayY + arrayHeight).toFixed(2)}"/>`).join('');
  const seamY = Array.from({ length: Math.max(0, rows - 1) }, (_, index) => arrayY + ((index + 1) * arrayHeight) / rows).map((y) => `<line x1="${arrayX.toFixed(2)}" y1="${y.toFixed(2)}" x2="${(arrayX + arrayWidth).toFixed(2)}" y2="${y.toFixed(2)}"/>`).join('');
  const silhouetteX = 965;
  const silhouetteBottom = 556;
  const silhouetteTop = silhouetteBottom - 300;
  const silhouette = `<circle cx="${silhouetteX}" cy="${silhouetteTop + 22}" r="22" fill="#d5dbe3"/><path d="M${silhouetteX} ${silhouetteTop + 46} L${silhouetteX} ${silhouetteBottom - 80} M${silhouetteX} ${silhouetteTop + 92} L${silhouetteX - 46} ${silhouetteTop + 170} M${silhouetteX} ${silhouetteTop + 92} L${silhouetteX + 46} ${silhouetteTop + 170} M${silhouetteX} ${silhouetteBottom - 80} L${silhouetteX - 42} ${silhouetteBottom} M${silhouetteX} ${silhouetteBottom - 80} L${silhouetteX + 42} ${silhouetteBottom}" fill="none" stroke="#8b95a3" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`;
  const labelText = (text: string, x: number, y: number, size = 16, weight = 400, anchor = 'start') => `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}" fill="#243142">${esc(text)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 680" role="img" aria-labelledby="${titleId} ${descId}"><title id="${titleId}">${esc(input.title ?? 'Architectural elevation')}</title><desc id="${descId}">Target opening, fitted cabinet array, fit delta and a 1.80 m human scale reference.</desc><rect width="1200" height="680" fill="#FFFFFF"/><rect x="32" y="32" width="1136" height="616" rx="14" fill="#F7F8FA" stroke="#E3E7ED"/><g font-family="Arial,Helvetica,sans-serif"><text x="64" y="84" font-size="22" font-weight="700" fill="#172033">${esc(input.title ?? 'Architectural elevation')}</text><rect x="${openingX.toFixed(2)}" y="${openingY.toFixed(2)}" width="${openingWidth.toFixed(2)}" height="${openingHeight.toFixed(2)}" fill="none" stroke="#607086" stroke-width="3" stroke-dasharray="12 8"/><rect x="${arrayX.toFixed(2)}" y="${arrayY.toFixed(2)}" width="${arrayWidth.toFixed(2)}" height="${arrayHeight.toFixed(2)}" fill="#FFFFFF" stroke="#1B6CA8" stroke-width="3"/><g stroke="#9AA7B5" stroke-width="1">${seamX}${seamY}</g>${labelText('TARGET OPENING', openingX, Math.max(108, openingY - 14), 13, 700)}${labelText(`${targetWidth.toFixed(2)} m × ${targetHeight.toFixed(2)} m`, openingX, Math.max(126, openingY - 1), 15, 400)}${labelText(`FITTED ARRAY ${cols} × ${rows}`, arrayX, arrayY + arrayHeight + 28, 14, 700)}${labelText(`fit delta ${deltaWidth >= 0 ? '+' : ''}${deltaWidth} mm × ${deltaHeight >= 0 ? '+' : ''}${deltaHeight} mm`, arrayX, arrayY + arrayHeight + 51, 14, 400)}${labelText(`${input.cabinetMm[0]} × ${input.cabinetMm[1]} mm cabinet seams`, frame.x, 600, 13, 400)}<line x1="${silhouetteX}" y1="${silhouetteBottom}" x2="${silhouetteX}" y2="${silhouetteTop}" stroke="#AEB7C3" stroke-width="2" stroke-dasharray="5 5"/>${silhouette}${labelText('1.80 m', silhouetteX + 36, silhouetteTop + 6, 18, 700)}${labelText('human scale reference', silhouetteX + 36, silhouetteTop + 29, 13, 400)}</g></svg>`;
}

export const renderSvgFigure = renderHubFigureSvg;
export const generateSvgFigure = renderHubFigureSvg;
export const generateFigure = renderHubFigureSvg;
export const generateElevationSvg = renderHubElevationSvg;
