import { translate } from './localization.mjs';

const statuses = { Unverified:'Not confirmed', Investigating:'Under review', Supported:'Supported', Contradicted:'Contradicted', Confirmed:'Confirmed', Rejected:'Refuted' };
const paragraph = value => ({ type:'paragraph', content:String(value).split(/\r?\n/).flatMap((line, i) => [...(i ? [{ type:'hardBreak' }] : []), ...(line ? [{ type:'text', text:line }] : [])]) });

// The PDF and the editable Reports copy share the same document.
export function hypothesisFlow(item, related = [], files = [], language = 'ru') {
  const t = (key, ...values) => translate(key, language, ...values);
  const heading = label => ({ type:'heading', attrs:{ level:4 }, content:[{ type:'text', text:t(label) }] });
  const content = [heading('Hypothesis'), { type:'heading', attrs:{ level:2 }, content:[{ type:'text', text:item.title }] }];
  content.push(paragraph(`${t('Status')}: ${t(statuses[item.fields.status] ?? 'Not confirmed')}`));
  if (['Low','Medium','High'].includes(item.fields.confidence)) content.push(paragraph(t('Confidence: {0}', t(item.fields.confidence))));
  if (item.description) content.push(paragraph(item.description));
  for (const [key, label] of [['reasoning','Why this idea came up'], ['supporting','Supporting observations'], ['contradicting','Contradicting observations'], ['sources','Sources and links'], ['next','Next steps']]) {
    if (item.fields[key]?.trim()) content.push(heading(label), paragraph(item.fields[key]));
  }
  const live = new Map(related.filter(entry => !entry.deletedAt).map(entry => [entry.id, entry]));
  const groups = [['support','Supporting'], ['contradict','Contradicting'], ['related','Related records']];
  for (const [role, label] of groups) {
    const entries = item.refs.filter(ref => ref.role === role && live.has(ref.id)).map(ref => live.get(ref.id));
    if (!entries.length) continue;
    content.push(heading(label), { type:'bulletList', content:entries.map(entry => ({ type:'listItem', content:[paragraph([entry.title, entry.fields.url, entry.description].filter(Boolean).join('\n'))] })) });
  }
  if (files.length) content.push(heading('Evidence files'), { type:'bulletList', content:files.map(file => ({ type:'listItem', content:[paragraph(file.name)] })) });
  return { type:'doc', content:[...content, { type:'paragraph' }] };
}
