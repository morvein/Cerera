import { Extension, Mark, Node } from '@tiptap/core';
import { goToNextCell, tableEditing } from '@tiptap/pm/tables';

const Table = Node.create({
  name:'table', group:'block', content:'tableRow+', isolating:true,
  parseHTML:() => [{ tag:'table' }], renderHTML:() => ['table', ['tbody', 0]],
});
const Row = Node.create({ name:'tableRow', content:'(tableCell | tableHeader)+',
  parseHTML:() => [{ tag:'tr' }], renderHTML:() => ['tr', 0] });
const attributes = () => ({ colspan:{ default:1, parseHTML:(el:HTMLElement) => Number(el.getAttribute('colspan')) || 1 }, rowspan:{ default:1, parseHTML:(el:HTMLElement) => Number(el.getAttribute('rowspan')) || 1 }, colwidth:{ default:null, rendered:false } });
const Cell = Node.create({ name:'tableCell', content:'(paragraph | bulletList | orderedList)+', isolating:true,
  addAttributes:attributes, parseHTML:() => [{ tag:'td' }], renderHTML:({ HTMLAttributes }) => ['td', HTMLAttributes, 0] });
const Header = Node.create({ name:'tableHeader', content:'paragraph+', isolating:true,
  addAttributes:attributes, parseHTML:() => [{ tag:'th' }], renderHTML:({ HTMLAttributes }) => ['th', HTMLAttributes, 0] });
const Behaviour = Extension.create({
  name:'writingTableBehaviour',
  extendNodeSchema(extension) { const roles:Record<string,string> = { table:'table', tableRow:'row', tableCell:'cell', tableHeader:'header_cell' }; return roles[extension.name] ? { tableRole:roles[extension.name] } : {}; },
  addProseMirrorPlugins:() => [tableEditing()],
  addKeyboardShortcuts() { return { Tab:() => this.editor.commands.command(({ state, dispatch }) => goToNextCell(1)(state, dispatch)), 'Shift-Tab':() => this.editor.commands.command(({ state, dispatch }) => goToNextCell(-1)(state, dispatch)) }; },
});
const FieldLabel = Mark.create({ name:'fieldLabel', inclusive:false,
  parseHTML:() => [{ tag:'span.report-field-label' }], renderHTML:() => ['span', { class:'report-field-label' }, 0] });
export const writingTables = [Table, Row, Cell, Header, Behaviour, FieldLabel];
