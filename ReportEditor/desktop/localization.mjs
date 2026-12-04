import pairs from './locales.json' with { type:'json' };
const dictionaries = { en:new Map(), ru:new Map() };
const patterns = [];
for (const [en,ru] of pairs) {
  dictionaries.en.set(en,en); dictionaries.en.set(ru,en);
  dictionaries.ru.set(en,ru); dictionaries.ru.set(ru,ru);
  if (/\{\d+\}/.test(en) || /\{\d+\}/.test(ru)) for (const [source,language] of [[en,'en'],[ru,'ru']]) {
    const keys=[];const escaped=source.split(/(\{\d+\})/).map(part=>{
      if (/^\{\d+\}$/.test(part)) {keys.push(Number(part.slice(1,-1)));return '([\\s\\S]*?)';}
      return part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    }).join('');
    patterns.push({ expression:new RegExp('^'+escaped+'$'), keys, en, ru, language });
  }
}
export function translate(source, language='en', ...values) {
  if (typeof source !== 'string') return source;
  const dictionary=dictionaries[language==='ru'?'ru':'en'];
  const trimmed=source.trim(); let output=dictionary.get(trimmed);
  if (output===undefined) for (const pattern of patterns) {
    const match=pattern.expression.exec(trimmed);
    if (!match) continue;
    const captured={};pattern.keys.forEach((key,index)=>captured[key]=match[index+1]);
    output=pattern[language==='ru'?'ru':'en'].replace(/\{(\d+)\}/g,(_,key)=>captured[key]??'');break;
  }
  if (output===undefined) output=trimmed;
  if(values.length)output=output.replace(/\{(\d+)\}/g,(_,key)=>String(values[Number(key)]??''));
  return source.slice(0,source.indexOf(trimmed))+output+source.slice(source.indexOf(trimmed)+trimmed.length);
}
