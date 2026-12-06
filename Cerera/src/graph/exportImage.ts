import type { Theme } from '../api';
import { boardColor } from './boardStyle';
import { arrow, connectionAnchor, connectionPath, lineMarkers, sidePosition } from './geometry';
import { absolutePoint, defaultConnectionWidth, isBoardPiece, isContainer, isMedia, nodeSize, type BoardGrid, type GraphContent, type GraphNode } from './model';
import { parseBoardLink } from './media';
import { textStyle } from './textStyle';
import { textRuns } from '../../desktop/board-text-ranges.mjs';

const palettes = {
  dark: { background: '#171717', dot: '#333333', ink: '#eeeeee', line: '#bcbcbc', subtle: '#a5a5a5', card: '#232323', border: '#3a3a3a' },
  light: { background: '#f5f5f5', dot: '#d5d5d5', ink: '#252525', line: '#686868', subtle: '#606060', card: '#fdfdfd', border: '#dddddd' },
};

function escapeXml(value: string) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function clipped(value: string, width: number) {
  const count = Math.max(1, Math.floor(width / 7.1));
  const chars = Array.from(value);
  return escapeXml(chars.length > count ? `${chars.slice(0, count - 1).join('')}…` : value);
}

type Box = { x: number; y: number; width: number; height: number };

function freeText(node: GraphNode, box: Box, ink: string) {
  const style = textStyle(node);
  const drawing = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (drawing) drawing.font = `${style.italic ? 'italic ' : ''}${style.bold ? '700' : '400'} ${style.fontSize}px "${style.fontFamily}"`;
  const measure = (value: string) => drawing?.measureText(value).width ?? Array.from(value).length * style.fontSize * .55;
  const lines: { text: string; from: number; to: number }[] = [];
  let paragraphStart = 0;
  for (const paragraph of node.label.split('\n')) {
    let line = '';
    let start = paragraphStart;
    for (const character of Array.from(paragraph)) {
      if (line && measure(line + character) > box.width - 4) {
        const space = line.lastIndexOf(' ');
        const cut = space > 0 ? space + 1 : line.length;
        lines.push({ text: line.slice(0, cut), from: start, to: start + cut });
        line = line.slice(cut); start += cut;
      }
      line += character;
    }
    lines.push({ text: line, from: start, to: start + line.length });
    paragraphStart += paragraph.length + 1;
  }
  const lineHeight = style.fontSize * style.lineHeight;
  const visible = lines.slice(0, Math.max(1, Math.floor((box.height - 4) / lineHeight)));
  const x = box.x + (style.align === 'center' ? box.width / 2 : style.align === 'right' ? box.width - 2 : 2);
  const runs = textRuns(node.label, node.textRanges);
  const content = visible.map((line, index) => {
    const y = box.y + 2 + (lineHeight - style.fontSize) / 2 + style.fontSize * .84 + index * lineHeight;
    const width = measure(line.text);
    const left = x - (style.align === 'center' ? width / 2 : style.align === 'right' ? width : 0);
    let backgrounds = '';
    const spans = runs.flatMap(run => {
      const from = Math.max(line.from, run.from), to = Math.min(line.to, run.to);
      if (from >= to) return [];
      const value = node.label.slice(from, to);
      const color = run.color ?? style.color, highlight = run.highlight ?? style.highlight;
      const runX = left + measure(node.label.slice(line.from, from));
      if (highlight !== 'none') backgrounds += `<rect x="${runX}" y="${y - style.fontSize * .84}" width="${measure(value)}" height="${style.fontSize * 1.15}" fill="${escapeXml(highlight)}"/>`;
      return [`<tspan fill="${escapeXml(color === 'auto' ? ink : color)}">${escapeXml(value)}</tspan>`];
    }).join('');
    return `${backgrounds}<text x="${left}" y="${y}" xml:space="preserve" font-family="${escapeXml(style.fontFamily)}" font-size="${style.fontSize}" font-weight="${style.bold ? 700 : 400}" font-style="${style.italic ? 'italic' : 'normal'}" text-decoration="${style.underline ? 'underline' : 'none'}">${spans}</text>`;
  }).join('');
  const url = node.url ? parseBoardLink(node.url) : null;
  return url ? `<a href="${escapeXml(url.href)}">${content}</a>` : content;
}

function wrappedLines(value: string, columns: number, maxLines: number) {
  const lines = value.split(/\r?\n/).flatMap((paragraph) => {
    const chars = Array.from(paragraph);
    const wrapped: string[] = [];
    for (let start = 0; start < chars.length;) {
      const maximum = Math.min(chars.length, start + columns);
      const space = chars.lastIndexOf(' ', maximum);
      const end = maximum < chars.length && space > start ? space : maximum;
      wrapped.push(chars.slice(start, end).join('').trimEnd());
      start = chars[end] === ' ' ? end + 1 : end;
    }
    return wrapped.length ? wrapped : [''];
  });
  const visible = lines.slice(0, maxLines);
  if (lines.length > maxLines) visible[maxLines - 1] = `${visible[maxLines - 1].slice(0, columns - 1)}…`;
  return visible;
}

function boardElement(node: GraphNode, box: Box, theme: Theme) {
  const { x, y, width, height } = box;
  const colors = boardColor(node.tone, theme);
  if (node.kind === 'ink') {
    const points = node.points?.map((point) => `${x + point.x},${y + point.y}`).join(' ') ?? '';
    return `<polyline points="${points}" fill="none" stroke="${colors.ink}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  const paint = `fill="${colors.fill}" stroke="${colors.border}" stroke-width="1.1"`;
  const note = node.kind === 'sticky';
  const centerX = x + width / 2;
  const centerY = y + height / 2;
  const surfaces = {
    rectangle: `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${note ? 5 : 9}" ${paint}/>`,
    ellipse: `<ellipse cx="${centerX}" cy="${centerY}" rx="${width / 2}" ry="${height / 2}" ${paint}/>`,
    diamond: `<polygon points="${centerX},${y} ${x + width},${centerY} ${centerX},${y + height} ${x},${centerY}" ${paint}/>`,
  };
  const top = note ? `<path d="M${x + 4} ${y + 1}h${width - 8}" stroke="${colors.border}" stroke-width="2.5" stroke-linecap="round"/>` : '';
  const columns = Math.max(1, Math.floor((node.shape === 'diamond' ? width * .54 : node.shape === 'ellipse' ? width * .63 : width - 26) / 7.1));
  const lines = wrappedLines(node.label, columns, Math.max(1, Math.floor((height - 20) / 18)));
  const textX = note ? x + 13 : centerX;
  const textY = note ? y + 26 : centerY - (lines.length - 1) * 9 + 4;
  const label = lines.map((line, index) => `<tspan x="${textX}" y="${textY + index * 18}">${escapeXml(line)}</tspan>`).join('');
  return `${surfaces[node.shape ?? 'rectangle']}${top}<text text-anchor="${note ? 'start' : 'middle'}" fill="${colors.ink}" font-size="13" font-weight="530">${label}</text>`;
}

export function graphSvg(content: GraphContent, theme: Theme, images = new Map<string, string>(), grid: BoardGrid = 'dots') {
  const colors = palettes[theme];
  const byId = new Map(content.nodes.map((node) => [node.id, node]));
  const boxes = new Map(content.nodes.map((node) => [node.id, { ...absolutePoint(node, byId), ...nodeSize(node) }]));
  const routes = content.edges.flatMap(edge => {
    const from = boxes.get(edge.source), to = boxes.get(edge.target);
    if (!from || !to) return [];
    const sourceSide = edge.sourceSide ?? 'right', targetSide = edge.targetSide ?? 'left';
    const source = connectionAnchor(from, sourceSide), target = connectionAnchor(to, targetSide);
    const route = connectionPath(edge.style, source, target, from.x, sidePosition[sourceSide], sidePosition[targetSide]);
    // Include the path's coordinate hull so outward bends cannot be cropped from PNG/SVG.
    const coordinates = route[0].match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)?.map(Number) ?? [];
    const xs = coordinates.filter((_, index) => index % 2 === 0), ys = coordinates.filter((_, index) => index % 2 === 1);
    const bounds = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    return [{ edge, route, bounds }];
  });
  const all = [...boxes.values(), ...routes.map(item => item.bounds)];
  const x = Math.min(...all.map((box) => box.x)) - 42;
  const y = Math.min(...all.map((box) => box.y)) - 42;
  const width = Math.ceil(Math.max(...all.map((box) => box.x + box.width)) - x + 42);
  const height = Math.ceil(Math.max(...all.map((box) => box.y + box.height)) - y + 42);
  const viewBox = all.length ? `${x} ${y} ${width} ${height}` : '0 0 600 400';
  const scale = all.length ? Math.min(1, 4096 / Math.max(width, height)) : 1;
  const imageWidth = all.length ? Math.max(1, Math.ceil(width * scale)) : 600;
  const imageHeight = all.length ? Math.max(1, Math.ceil(height * scale)) : 400;
  const frames = content.nodes.filter(isContainer).map((node) => {
    const box = boxes.get(node.id)!;
    return `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="9" stroke="${colors.border}" fill="${colors.card}" fill-opacity=".5"${node.kind === 'frame' ? ' stroke-dasharray="5 4"' : ''}/><text x="${box.x + 12}" y="${box.y + 21}" fill="${colors.subtle}" font-size="12">${clipped(node.label, box.width - 24)}</text>`;
  }).join('');
  const edges = routes.map(({ edge, route: [path, labelX, labelY] }) => {
    const marker = lineMarkers(edge.direction, 'arrow');
    const label = edge.label ? `<rect x="${labelX - edge.label.length * 3.25 - 5}" y="${labelY - 9}" width="${edge.label.length * 6.5 + 10}" height="18" rx="4" fill="${colors.background}" stroke="${colors.border}"/><text x="${labelX}" y="${labelY + 4}" text-anchor="middle" fill="${colors.ink}" font-size="11">${escapeXml(edge.label)}</text>` : '';
    return `<path d="${path}" fill="none" stroke="${colors.line}" stroke-width="${edge.strokeWidth ?? defaultConnectionWidth}" stroke-linecap="round"${edge.dashed ? ' stroke-dasharray="5 4"' : ''}${marker.markerStart ? ` marker-start="${marker.markerStart}"` : ''}${marker.markerEnd ? ` marker-end="${marker.markerEnd}"` : ''}/>${label}`;
  }).join('');
  const nodes = content.nodes.filter((node) => !isContainer(node)).map((node) => {
    const box = boxes.get(node.id)!;
    if (node.kind === 'label') return freeText(node, box, colors.ink);
    if (isBoardPiece(node) || node.kind === 'ink') return boardElement(node, box, theme);
    if (isMedia(node)) {
      const { x, y, width, height } = box;
      const surface = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="9" fill="${colors.card}" stroke="${colors.border}"/>`;
      if (node.kind === 'image') {
        const uri = node.assetId ? images.get(node.assetId) : undefined;
        const image = uri ? `<image x="${x + 2}" y="${y + 2}" width="${width - 4}" height="${height - 40}" preserveAspectRatio="xMidYMid meet" href="${escapeXml(uri)}"/>` : '';
        return `${surface}${image}<text x="${x + 10}" y="${y + height - 13}" fill="${colors.ink}" font-size="12">${clipped(node.label, width - 20)}</text>`;
      }
      const description = node.kind === 'link' ? parseBoardLink(node.url ?? '')?.host ?? '' : node.description;
      return `${surface}<text x="${x + 13}" y="${y + height / 2 - 4}" fill="${colors.ink}" font-size="13">${clipped(node.label, width - 26)}</text><text x="${x + 13}" y="${y + height / 2 + 14}" fill="${colors.subtle}" font-size="11">${clipped(description, width - 26)}</text>`;
    }
    const card = node.kind === 'entity';
    const surface = card
      ? `<rect x="${box.x + 2}" y="${box.y}" width="${box.width - 4}" height="${box.height}" rx="7" fill="${colors.card}" stroke="${colors.border}"/><rect x="${box.x + 13}" y="${box.y + 16}" width="12" height="12" rx="3" fill="none" stroke="${colors.subtle}"/>`
      : `<rect x="${box.x + 4}" y="${box.y + 6}" width="${box.width - 8}" height="${box.height - 12}" rx="4" fill="${colors.background}"/>`;
    const subtype = card ? `<text x="${box.x + 33}" y="${box.y + 34}" font-size="10" fill="${colors.subtle}">${escapeXml(node.entityType || 'Entity')}</text>` : '';
    return `${surface}<text x="${box.x + (card ? 33 : 11)}" y="${box.y + (card ? 20 : 22)}" font-size="13" fill="${colors.ink}">${clipped(node.label, box.width - (card ? 44 : 22))}</text>${subtype}`;
  }).join('');
  const [left, top, boxWidth, boxHeight] = viewBox.split(' ');
  const gridMark = grid === 'lines' ? `<path d="M20 0H0V20" fill="none" stroke="${colors.dot}" stroke-width=".5"/>` : `<circle cx="1" cy="1" r="1" fill="${colors.dot}"/>`;
  const gridSize = grid === 'lines' ? 20 : 24;
  const arrowMarker = `<marker id="arrow" viewBox="0 0 ${arrow.width} ${arrow.height}" markerWidth="${arrow.width / defaultConnectionWidth}" markerHeight="${arrow.height / defaultConnectionWidth}" refX="${arrow.tip}" refY="${arrow.middle}" orient="auto-start-reverse" markerUnits="strokeWidth"><path d="${arrow.shape}" fill="${colors.line}"/></marker>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${imageWidth}" height="${imageHeight}" viewBox="${viewBox}"><defs><pattern id="grid" width="${gridSize}" height="${gridSize}" patternUnits="userSpaceOnUse">${gridMark}</pattern>${arrowMarker}</defs><rect x="${left}" y="${top}" width="${boxWidth}" height="${boxHeight}" fill="${colors.background}"/>${grid === 'none' ? '' : `<rect x="${left}" y="${top}" width="${boxWidth}" height="${boxHeight}" fill="url(#grid)"/>`}<g font-family="Segoe UI, Arial, sans-serif">${frames}${edges}${nodes}</g></svg>`;
  return { svg, imageWidth, imageHeight };
}

export async function graphPng(image: ReturnType<typeof graphSvg>) {
  const url = URL.createObjectURL(new Blob([image.svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const source = new Image();
    source.src = url;
    await source.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(2, 4096 / Math.max(image.imageWidth, image.imageHeight));
    canvas.width = Math.round(image.imageWidth * scale);
    canvas.height = Math.round(image.imageHeight * scale);
    const drawing = canvas.getContext('2d');
    if (!drawing) throw new Error('Could not prepare the PNG image.');
    drawing.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}
