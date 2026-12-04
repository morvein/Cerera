import { useEffect, useRef } from 'react';
import { Editor, Extension, Mark, Node, type JSONContent } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { closeHistory, history, undo, redo } from '@tiptap/pm/history';
import { keymap } from '@tiptap/pm/keymap';
import { normalizeTextRanges, textRuns } from '../../desktop/board-text-ranges.mjs';
import type { BoardTextStyle, TextColorRange } from './model';

export type ColorSelection = { color: string; highlight: string };
export type TextColorController = { apply: (changes: Partial<ColorSelection>) => void };
const emptyRanges: TextColorRange[] = [];

const documentNode = Node.create({ name: 'doc', topNode: true, content: 'paragraph+' });
const paragraphNode = Node.create({ name: 'paragraph', group: 'block', content: 'inline*', parseHTML: () => [{ tag: 'p' }], renderHTML: () => ['p', 0] });
const textNode = Node.create({ name: 'text', group: 'inline' });
const breakNode = Node.create({ name: 'hardBreak', inline: true, group: 'inline', selectable: false, parseHTML: () => [{ tag: 'br' }], renderHTML: () => ['br'] });

function documentContent(label: string, ranges: TextColorRange[]): JSONContent {
  const runs = textRuns(label, ranges);
  let offset = 0;
  return { type: 'doc', content: label.split('\n').map(line => {
    const from = offset, to = offset + line.length;
    offset = to + 1;
    return { type: 'paragraph', content: runs.flatMap(run => {
      const start = Math.max(from, run.from), end = Math.min(to, run.to);
      return start < end ? [{ type: 'text', text: label.slice(start, end), marks: [{ type: 'canvasColor', attrs: { color: run.color ?? null, highlight: run.highlight ?? null } }] }] : [];
    }) };
  }) };
}

function serialize(editor: Editor) {
  let label = '';
  const ranges: TextColorRange[] = [];
  editor.state.doc.forEach((paragraph, _offset, index) => {
    if (index) label += '\n';
    paragraph.forEach(node => {
      const from = label.length;
      label += node.isText ? node.text ?? '' : node.type.name === 'hardBreak' ? '\n' : '';
      const mark = node.marks.find(mark => mark.type.name === 'canvasColor');
      if (label.length > from && mark && (mark.attrs.color != null || mark.attrs.highlight != null)) ranges.push({ from, to: label.length,
        ...(mark.attrs.color != null ? { color: mark.attrs.color as string } : {}), ...(mark.attrs.highlight != null ? { highlight: mark.attrs.highlight as string } : {}) });
    });
  });
  return { label, ranges: normalizeTextRanges(ranges, label) };
}

export function CanvasTextEditor({ id, label, ranges = emptyRanges, style, onChange, onSelection, register, onFinish, onCancel }: {
  id: string; label: string; ranges?: TextColorRange[]; style: BoardTextStyle;
  onChange: (label: string, ranges: TextColorRange[], height: number) => void;
  onSelection: (selection: ColorSelection | null) => void;
  register: (controller: TextColorController) => () => void; onFinish: () => void; onCancel: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor | null>(null);
  const callbacks = useRef({ onChange, onSelection, register, onFinish, onCancel });
  callbacks.current = { onChange, onSelection, register, onFinish, onCancel };
  const last = useRef({ label, ranges });
  useEffect(() => {
    if (!host.current) return;
    const color = Mark.create({
      name: 'canvasColor', addAttributes: () => ({ color: { default: null }, highlight: { default: null } }),
      renderHTML: ({ HTMLAttributes }) => {
        const ink = HTMLAttributes.color ?? style.color, highlight = HTMLAttributes.highlight ?? style.highlight;
        return ['span', { style: `color:${ink === 'auto' ? 'var(--text)' : ink};background-color:${highlight === 'none' ? 'transparent' : highlight}` }, 0];
      },
    });
    function selection(active: Editor) {
      const { from, to, empty } = active.state.selection;
      if (empty) { callbacks.current.onSelection(null); return; }
      let selected: ColorSelection | null = null;
      active.state.doc.nodesBetween(from, to, node => {
        if (!selected && node.isText) {
          const mark = node.marks.find(mark => mark.type.name === 'canvasColor');
          selected = { color: mark?.attrs.color ?? style.color, highlight: mark?.attrs.highlight ?? style.highlight };
        }
      });
      callbacks.current.onSelection(selected);
    }
    const editing = Extension.create({
      name: 'canvasEditing', priority: 1100,
      addProseMirrorPlugins: () => [history(), keymap({ 'Mod-z': undo, 'Mod-Shift-z': redo, 'Mod-y': redo }), new Plugin({
        appendTransaction: (_transactions, _old, state) => {
          const transaction = state.tr;
          state.doc.descendants((node, pos) => { if (node.isText && !node.marks.some(mark => mark.type.name === 'canvasColor')) transaction.addMark(pos, pos + node.nodeSize, state.schema.marks.canvasColor.create()); });
          return transaction.docChanged ? transaction : null;
        },
        filterTransaction: transaction => transaction.doc.textContent.length + transaction.doc.childCount - 1 <= 12000,
      })],
    });
    const value: Editor = new Editor({ element: host.current, content: documentContent(last.current.label, last.current.ranges), injectCSS: false, autofocus: 'end',
      extensions: [documentNode, paragraphNode, textNode, breakNode, color, editing],
      editorProps: {
        attributes: { class: 'board-text-input board-text-rich nodrag nopan nowheel', role: 'textbox', 'aria-label': 'Canvas text', 'aria-multiline': 'true', spellcheck: 'true' },
        handleKeyDown: (_view, event) => {
          if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
            event.preventDefault(); event.stopPropagation();
            if (event.key === 'Escape') callbacks.current.onCancel(); else callbacks.current.onFinish();
            return true;
          }
          return false;
        },
        handlePaste: (_view, event) => {
          const plain = event.clipboardData?.getData('text/plain');
          if (plain === undefined) return false;
          event.preventDefault();
          return value.commands.insertContent(documentContent(plain.replace(/\r\n?/g, '\n'), []).content ?? []);
        },
        handleDOMEvents: { blur: (_view, event) => {
          if (!(event.relatedTarget instanceof Element) || !event.relatedTarget.closest('.board-text-toolbar')) callbacks.current.onFinish();
          return false;
        } },
      },
      onUpdate: ({ editor: active }) => {
        const content = serialize(active);
        last.current = content;
        callbacks.current.onChange(content.label, content.ranges, active.view.dom.scrollHeight + 4);
        selection(active);
      },
      onSelectionUpdate: ({ editor: active }) => selection(active),
    });
    editor.current = value;
    const unregister = callbacks.current.register({ apply(changes) {
      const { state, view } = value;
      const { from, to, empty } = state.selection;
      if (empty) return;
      const transaction = closeHistory(state.tr);
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isText) return;
        const existing = node.marks.find(mark => mark.type.name === 'canvasColor');
        transaction.addMark(Math.max(from, pos), Math.min(to, pos + node.nodeSize), state.schema.marks.canvasColor.create({ ...existing?.attrs, ...changes }));
      });
      view.dispatch(transaction);
      view.focus();
      view.dispatch(closeHistory(value.state.tr));
    } });
    selection(value);
    return () => { unregister(); editor.current = null; value.destroy(); };
  }, [id]);
  useEffect(() => {
    const active = editor.current;
    if (!active || (label === last.current.label && ranges === last.current.ranges)) return;
    last.current = { label, ranges };
    active.commands.setContent(documentContent(label, ranges), { emitUpdate: false });
  }, [label, ranges]);
  return <div ref={host} className="board-text-editor-host"/>;
}
