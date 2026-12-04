import MarkdownIt from 'markdown-it';
import { readFileSync } from 'node:fs';
import { InputError } from './investigations.mjs';
import reportPage from './report-page.json' with { type: 'json' };
import { systematisationFlow } from './systematisation-document.mjs';

const flowTypography = readFileSync(new URL('./report-style.css', import.meta.url), 'utf8');

export const escapeHtml = (text) => String(text ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

const markdown = new MarkdownIt({ html: false, linkify: false, breaks: true }).disable('image');
markdown.validateLink = (url) => /^https?:\/\//i.test(url);
markdown.core.ruler.after('inline', 'underline', (state) => {
  for (const inline of state.tokens) {
    if (inline.type !== 'inline') continue;
    inline.children = inline.children.flatMap((token) => {
      if (token.type !== 'text' || !token.content.includes('++')) return [token];
      return token.content.split(/(\+\+[^+\n]+\+\+)/g).filter(Boolean).flatMap((part) => {
        const value = new state.Token('text', '', 0);
        if (!part.startsWith('++') || !part.endsWith('++') || part.length <= 4) { value.content = part; return [value]; }
        value.content = part.slice(2, -2);
        return [new state.Token('u_open', 'u', 1), value, new state.Token('u_close', 'u', -1)];
      });
    });
  }
});

const themes = {
  paper: { bg: '#fff', text: '#1d2328', muted: '#4f5860', line: '#d1d6da', surface: '#f3f5f6' },
  editorial: { bg: '#fffdf9', text: '#282520', muted: '#655b4f', line: '#d5ccbc', surface: '#f1e9db' },
  dark: { bg: '#1d1e21', text: '#eeeeef', muted: '#c0c1c7', line: '#44474e', surface: '#27292e' },
};

function formatSheet(layout) {
  const colors = themes[layout.theme];
  const margin = { standard: 18, narrow: 13, wide: 26 }[layout.margin];
  const width = { standard: 760, narrow: 600, wide: 865 }[layout.width];
  const lineHeight = { normal: 1.6, relaxed: 1.82, tight: 1.36 }[layout.spacing];
  const fontSize = { standard: 15, large: 17, compact: 13 }[layout.textSize];
  const heading = { standard: 38, large: 46, compact: 31 }[layout.headingSize];
  const family = layout.font === 'serif' ? 'Georgia, "Times New Roman", serif' : '"Segoe UI",Arial,sans-serif';
  return `
    @page{size:A4;margin:${margin}mm} *{box-sizing:border-box}
    body{margin:0;background:${colors.bg};color:${colors.text};font:${fontSize}px/${lineHeight} ${family};overflow-wrap:anywhere;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    main{max-width:${width}px;margin:auto;padding:38px 34px 52px} h1,h2,h3{line-height:1.18;break-after:avoid}
    .document-title{margin:3px 0 8px;font-size:${heading}px;font-weight:620;letter-spacing:-.035em}
    .document-meta,.subtitle,figcaption{color:${colors.muted}} .document-meta{font-size:12px;margin:0 0 7px}
    .subtitle{font-size:1.2em;margin:0 0 13px} .document-head{border-bottom:1px solid ${colors.line};padding-bottom:17px;margin-bottom:28px}
    h2{font-size:${Math.round(heading * .64)}px} h3{font-size:${Math.round(heading * .5)}px} h2,h3{margin:1.1em 0 .45em}
    p,ul,ol,table,pre,figure,blockquote{margin:.6em 0 1em} p{orphans:3;widows:3}
    a{color:inherit;text-decoration:underline;text-underline-offset:2px} hr{height:1px;border:0;background:${colors.line};margin:1.7em 0}
    blockquote{border-left:2px solid ${colors.line};padding:.3em .9em;color:${colors.muted}}
    pre{padding:12px;background:${colors.surface};white-space:pre-wrap;overflow-wrap:anywhere} code{font-family:Consolas,monospace;font-size:.92em}
    table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:.95em} th,td{text-align:left;padding:7px 8px;vertical-align:top;border:1px solid ${colors.line}}
    th{background:${colors.surface};font-weight:600} thead{display:table-header-group} tr,figure{break-inside:avoid}
    figure img{display:block;width:auto;max-width:100%;max-height:520px;object-fit:contain;margin:0 auto;border:1px solid ${colors.line}}
    figcaption{font-size:.86em;margin:5px 0 12px} .attachment{border:1px solid ${colors.line};padding:8px 11px;font-size:.91em}
    .references{margin-top:2em;border-top:1px solid ${colors.line};padding-top:.55em} .references li{margin-bottom:.5em}
    .screen-footer{display:flex;justify-content:space-between;gap:15px;border-top:1px solid ${colors.line};margin-top:35px;padding-top:10px;color:${colors.muted};font-size:12px}
    @media print{main{padding:0;max-width:${width}px}.screen-footer{display:none}figure img{max-height:150mm}}
    @media(max-width:600px){main{padding:25px 18px}.document-title{font-size:30px}}
  `;
}

function localImage(graphImages, id) {
  const image = graphImages?.[id];
  if (typeof image !== 'string' || image.length > 22_000_000 || !image.startsWith('data:image/png;base64,')) return '';
  const data = image.slice(22);
  return /^[A-Za-z0-9+/]+={0,2}$/.test(data) && data.startsWith('iVBORw0KGgo') ? image : '';
}

export function renderDocument(caseId, item, graphs, graphImages, includeImages = true, language='ru') {
  if (!['dossier', 'report', 'template', 'hypothesis'].includes(item.kind) || item.deletedAt) throw new InputError('Choose a document to export.');
  if (item.kind === 'hypothesis') return renderWriting(caseId, { ...item, flow:graphs.records.hypothesisDocument(caseId, item, language), fields:{ reportStyle:'systematisation' }, layout:{ ...item.layout, numbering:false, header:'', footer:'' } }, graphs, includeImages);
  if (item.kind === 'dossier' && item.fields.sysTemplate) return renderWriting(caseId, { ...item, flow:systematisationFlow(item,language), fields:{ reportStyle:'systematisation' }, layout:{ ...item.layout, numbering:false, header:'', footer:'' } }, graphs, includeImages);
  if (item.kind === 'report' && item.flow && item.fields.reportMode === 'flow') return renderWriting(caseId, item, graphs, includeImages);
  if (item.kind === 'report' && item.sheet && item.fields.reportMode !== 'blocks') return renderSheet(caseId, item, graphs, includeImages);
  const records = graphs.records;
  const ids = [...new Set([...item.blocks.filter((block) => block.kind === 'source').map((block) => block.ref), ...item.refs.map((ref) => ref.id)])];
  const sources = caseId ? ids.map((id) => records.get(caseId, id)).filter((record) => record.kind === 'source') : [];
  const linked = new Map(sources.map((source, index) => [source.id, { source, ordinal: index + 1 }]));
  const layout = item.layout;
  const html = [];
  const plain = [`# ${item.title}`, item.fields.subtitle, item.description].filter(Boolean);
  let bytes = 0;
  function figure(caption, uri) {
    if (!uri) return `<p class="attachment">${escapeHtml(caption)}</p>`;
    bytes += uri.length;
    if (bytes > 40_000_000) throw new InputError('This document has too much embedded image data. Use smaller images or export Markdown.');
    return `<figure><img src="${escapeHtml(uri)}" alt="${escapeHtml(caption)}"><figcaption>${escapeHtml(caption)}</figcaption></figure>`;
  }

  for (const block of item.blocks) {
    switch (block.kind) {
      case 'heading':
        html.push(`<h${block.level}>${escapeHtml(block.text)}</h${block.level}>`);
        plain.push(`${'#'.repeat(block.level)} ${block.text}`);
        break;
      case 'markdown':
        html.push(markdown.render(block.text));
        plain.push(block.text);
        break;
      case 'divider': html.push('<hr>'); plain.push('---'); break;
      case 'source': {
        const { source, ordinal } = linked.get(block.ref);
        const title = block.text || source.title;
        html.push(`<p><a href="#source-${ordinal}">[${ordinal}] ${escapeHtml(title)}</a></p>`);
        plain.push(`[${ordinal}] ${title}`);
        break;
      }
      case 'file':
      case 'image': {
        const file = graphs.assets.metadata(caseId, block.ref);
        const caption = block.text || file.name;
        const uri = block.kind === 'image' && includeImages ? `data:${file.mime};base64,${graphs.assets.get(caseId, block.ref).data.toString('base64')}` : '';
        html.push(figure(caption, uri));
        plain.push(`[${block.kind === 'image' ? 'Image' : 'Attachment'}] ${caption}${file.sha256 ? ` (SHA-256 ${file.sha256})` : ''}`);
        break;
      }
      case 'graph': {
        const graph = graphs.get(caseId, block.ref);
        const caption = block.text || graph.title;
        html.push(figure(caption, includeImages ? localImage(graphImages, graph.id) : ''));
        plain.push(`[Graph] ${caption}`);
        break;
      }
    }
  }
  if (sources.length) {
    html.push(`<section class="references"><h2>Sources</h2><ol>${sources.map((source, i) => `<li id="source-${i + 1}"><strong>${escapeHtml(source.title)}</strong>${source.fields.url ? ` <a href="${escapeHtml(source.fields.url)}">${escapeHtml(source.fields.url)}</a>` : ''}${source.description ? `<br>${escapeHtml(source.description)}` : ''}</li>`).join('')}</ol></section>`);
    plain.push('## Sources', ...sources.map((source, index) => `${index + 1}. ${source.title}${source.fields.url ? ` — ${source.fields.url}` : ''}`));
  }

  const caption = layout.header || (caseId ? graphs.cases.get(caseId).title : 'Cerera');
  const label = item.kind === 'report' ? 'Report' : item.kind === 'dossier' ? 'Dossier' : 'Template';
  const output = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><title>${escapeHtml(item.title)}</title><style>${formatSheet(layout)}</style></head><body><main><header class="document-head"><p class="document-meta">${escapeHtml(label)} · ${escapeHtml(caption)}</p><h1 class="document-title">${escapeHtml(item.title)}</h1>${item.fields.subtitle ? `<p class="subtitle">${escapeHtml(item.fields.subtitle)}</p>` : ''}</header>${item.description ? `<p>${escapeHtml(item.description)}</p>` : ''}${html.join('\n')}${layout.footer ? `<footer class="screen-footer">${escapeHtml(layout.footer)}</footer>` : ''}</main></body></html>`;
  return { html: output, markdown: `${plain.join('\n\n')}\n`, layout };
}

const flowTags = { paragraph: 'p', bulletList: 'ul', orderedList: 'ol', listItem: 'li', blockquote: 'blockquote' };
const markTags = { bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code' };

function renderWriting(caseId, item, graphs, includeImages) {
  const images = new Map();
  let imageBytes = 0;
  function image(node) {
    const { asset, alt, width } = node.attrs;
    const fileName = alt || graphs.assets.metadata(caseId, asset).name;
    if (!includeImages) return '';
    if (!images.has(asset)) {
      const file = graphs.assets.get(caseId, asset);
      images.set(asset, `data:${file.mime};base64,${file.data.toString('base64')}`);
    }
    const uri = images.get(asset);
    imageBytes += uri.length;
    if (imageBytes > 48_000_000) throw new InputError('This report contains too much image data. Use smaller images or export Markdown.');
    return `<figure style="width:${width}%"><img src="${uri}" alt="${escapeHtml(fileName)}"></figure>`;
  }
  function html(node) {
    if (node.type === 'text') return (node.marks ?? []).reduce((value, mark) => {
      if (mark.type === 'fieldLabel') return `<span class="report-field-label">${value}</span>`;
      if (mark.type === 'link') return `<a href="${escapeHtml(mark.attrs.href)}">${value}</a>`;
      const tag = markTags[mark.type];
      return tag ? `<${tag}>${value}</${tag}>` : value;
    }, escapeHtml(node.text));
    if (node.type === 'reportImage') return image(node);
    if (node.type === 'hardBreak') return '<br>';
    if (node.type === 'horizontalRule') return '<hr>';
    if (node.type === 'pageBreak') return '<div class="writing-page-break" aria-hidden="true"></div>';
    if (node.type === 'table') {
      const [head, ...rows] = node.content;
      return `<table><thead>${html(head)}</thead><tbody>${rows.map(html).join('')}</tbody></table>`;
    }
    if (['tableRow','tableCell','tableHeader'].includes(node.type)) {
      const tag = { tableRow:'tr', tableCell:'td', tableHeader:'th' }[node.type];
      const span = tag === 'tr' ? '' : ` colspan="${node.attrs?.colspan ?? 1}" rowspan="${node.attrs?.rowspan ?? 1}"`;
      return `<${tag}${span}>${(node.content ?? []).map(html).join('')}</${tag}>`;
    }
    const content = (node.content ?? []).map(html).join('');
    if (node.type === 'heading') {
      const level = node.attrs.level;
      return `<h${level}><span>${content || '<br>'}</span></h${level}>`;
    }
    if (node.type === 'codeBlock') return `<pre><code>${content}</code></pre>`;
    const tag = flowTags[node.type];
    const start = tag === 'ol' && node.attrs?.start > 1 ? ` start="${node.attrs.start}"` : '';
    return tag ? `<${tag}${start}>${content || (tag === 'p' ? '<br>' : '')}</${tag}>` : content;
  }
  function markdown(node) {
    if (node.type === 'text') return (node.marks ?? []).reduce((value, mark) => {
      if (mark.type === 'link') return `[${value}](<${mark.attrs.href}>)`;
      const token = { bold: '**', italic: '_', strike: '~~', underline: '++', code: '`' }[mark.type];
      return token ? `${token}${value}${token}` : value;
    }, node.text);
    if (node.type === 'reportImage') return `[Image: ${node.attrs.alt || graphs.assets.metadata(caseId, node.attrs.asset).name}]`;
    if (node.type === 'hardBreak') return '  \n';
    if (['horizontalRule', 'pageBreak'].includes(node.type)) return '---';
    if (node.type === 'table') {
      const rows = node.content.map(row => `| ${row.content.map(cell => markdown(cell).replace(/\|/g, '\\|').replace(/\n/g, '<br>')).join(' | ')} |`);
      rows.splice(1, 0, `| ${node.content[0].content.map(() => '---').join(' | ')} |`);
      return rows.join('\n');
    }
    const parts = (node.content ?? []).map(markdown);
    if (node.type === 'heading') return `${'#'.repeat(node.attrs.level)} ${parts.join('')}`;
    if (node.type === 'blockquote') return parts.join('\n\n').split('\n').map(line => `> ${line}`).join('\n');
    if (node.type === 'codeBlock') return `\`\`\`\n${parts.join('')}\n\`\`\``;
    if (node.type === 'bulletList' || node.type === 'orderedList') return parts.map((text, i) => {
      const prefix = node.type === 'bulletList' ? '- ' : `${(node.attrs?.start ?? 1) + i}. `;
      return prefix + text.replace(/\n/g, '\n' + ' '.repeat(prefix.length));
    }).join('\n');
    return parts.join(['doc', 'listItem'].includes(node.type) ? '\n\n' : '');
  }
  const margin = { narrow: 13, standard: 18, wide: 26 }[item.layout.margin];
  const face = item.layout.font === 'serif' ? 'Georgia,"Times New Roman",serif' : '"Segoe UI",Arial,sans-serif';
  const css = `${flowTypography}
    @page{size:A4;margin:${margin}mm} *{box-sizing:border-box} body{margin:0;background:#eceef0;print-color-adjust:exact;-webkit-print-color-adjust:exact}
    .report-writing{--report-body:${face}} main{background:white;max-width:210mm;min-height:297mm;padding:${margin}mm;margin:22px auto}
    @media print{body{background:white}main{margin:0;padding:0;min-height:0;max-width:none}}
    @media screen{.writing-page-break{margin:1.3em 0;border-top:1px dashed #aab5bf}}`;
  const document = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:;style-src 'unsafe-inline';form-action 'none';base-uri 'none'"><title>${escapeHtml(item.title)}</title><style>${css}</style></head><body><main class="report-writing${item.fields.reportStyle === 'systematisation' ? ' systematisation-report' : ''}">${html(item.flow)}</main></body></html>`;
  return { html: document, markdown: `${markdown(item.flow)}\n`, layout: item.layout };
}

function renderSheet(caseId, item, graphs, includeImages) {
  const { width, height, fonts } = reportPage;
  const images = new Map();
  let bytes = 0;
  function image(id) {
    if (!images.has(id)) {
      const file = graphs.assets.get(caseId, id);
      if (!file.mime.startsWith('image/')) throw new InputError('Choose an image file for the report.');
      images.set(id, `data:${file.mime};base64,${file.data.toString('base64')}`);
    }
    const data = images.get(id);
    bytes += data.length;
    if (bytes > 48_000_000) throw new InputError('This report contains too much image data. Use smaller images or export Markdown.');
    return data;
  }
  const plain = [`# ${item.title}`];
  const sheets = [];
  for (const page of item.sheet.pages) {
    if (plain.length > 1) plain.push('---');
    if (includeImages) {
      const background = page.image ? `<img class="paper-background" style="object-fit:${page.backgroundFit}" src="${image(page.image)}" alt="">` : '';
      const elements = page.objects.map((object) => {
        const position = `left:${object.x}px;top:${object.y}px;width:${object.width}px;height:${object.height}px`;
        if (object.kind === 'image') return `<div class="object" style="${position}"><img style="object-fit:${object.fit}" src="${image(object.asset)}" alt=""></div>`;
        const style = `${position};font-family:${escapeHtml(fonts[object.font])};font-size:${object.size}px;color:${object.color};text-align:${object.align};font-weight:${object.bold ? '700' : '400'};font-style:${object.italic ? 'italic' : 'normal'};text-decoration:${object.underline ? 'underline' : 'none'};line-height:${object.lineHeight};padding:${object.padding}px`;
        const text = escapeHtml(object.text || (object.kind === 'link' ? object.url : ''));
        return object.kind === 'link' ? `<a class="object" style="${style}" href="${escapeHtml(object.url)}">${text}</a>` : `<div class="object" style="${style}">${text}</div>`;
      });
      sheets.push(`<article class="paper" style="background:${page.background}">${background}${elements.join('')}</article>`);
    }
    for (const object of [...page.objects].sort((first, second) => first.y - second.y || first.x - second.x)) {
      if (object.kind === 'image') plain.push(`[Image] ${graphs.assets.metadata(caseId, object.asset).name}`);
      else if (object.kind === 'link') plain.push(`[${(object.text || object.url).replace(/[\[\]\\]/g, '\\$&')}](<${object.url}>)`);
      else if (object.text) plain.push(object.text);
    }
  }
  const css = `
    @page{size:A4;margin:0} *{box-sizing:border-box}
    body{margin:0;background:#eceef0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .paper{position:relative;margin:22px auto;width:${width}px;height:${height}px;overflow:hidden;isolation:isolate}
    .object{position:absolute;display:block;white-space:pre-wrap;overflow-wrap:anywhere;overflow:hidden}
    .paper img{width:100%;height:100%;display:block}.paper-background{position:absolute;inset:0}
    @media print{body{background:white}.paper{width:210mm;height:296.9mm;margin:0;break-after:page}.paper:last-child{break-after:auto}}`;
  const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><title>${escapeHtml(item.title)}</title><style>${css}</style></head><body>${sheets.join('')}</body></html>`;
  return { html, markdown: `${plain.join('\n\n')}\n`, layout: { ...item.layout, numbering: false, header: '', footer: '' } };
}
