import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import pairs from '../desktop/locales.json' with {type:'json'};
import { translate } from '../desktop/localization.mjs';
import { systematisationFlow } from '../desktop/systematisation-document.mjs';

test('translations preserve interpolated user data, spacing and unknown content',()=>{
  assert.equal(translate('Settings','ru'),'Настройки');
  assert.equal(translate('Настройки','en'),'Settings');
  assert.equal(translate('  Settings  ','ru'),'  Настройки  ');
  assert.equal(translate('Remove row {0} from {1}','ru',2,'Settings'), 'Удалить строку 2 из Settings');
  assert.equal(translate('Remove row 2 from Settings','ru'), 'Удалить строку 2 из Settings');
  assert.equal(translate('Данные пользователя / user data','en'),'Данные пользователя / user data');
  assert.equal(translate('Unknown <tag> & value','ru'),'Unknown <tag> & value');
});
test('generated Systematisation labels follow language while findings stay unchanged',()=>{
  const item={fields:{sysTemplate:'company',sysData:JSON.stringify({main:{name:'Open link',jurisdiction:'Украина'},people:[{name:'Settings',role:'Директор'}]})}};
  const en=JSON.stringify(systematisationFlow(item,'en')),ru=JSON.stringify(systematisationFlow(item,'ru'));
  assert.match(en,/Company overview/);assert.match(ru,/Организация/);
  for(const output of [en,ru]){assert.match(output,/Open link/);assert.match(output,/Settings/);assert.match(output,/Украина/);assert.match(output,/Директор/);}
});
test('every literal interface translation key has a bilingual catalog entry',()=>{
  const known=new Set(pairs.flat()),missing=new Set();
  const neutral=/^(?:A|X|Y|Cerera|Ctrl K|H[1-6]|HTML|PDF|URL|Markdown|Language \/ Язык|https:\/\/…|scale\(\{0\}\)|url\(\{0\}\)|\{0\}px|\{date\}|\{page\}|\{title\}|\{total\}|Аа Бб Aa)$/;
  function files(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?files(join(dir,entry.name)):/\.tsx$/.test(entry.name)?[join(dir,entry.name)]:[]);}
  for(const file of files(fileURLToPath(new URL('../src/',import.meta.url)))){
    const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
    function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(source)==='t'&&ts.isStringLiteral(node.arguments[0])){const key=node.arguments[0].text.trim();if(key&&!known.has(key)&&!neutral.test(key))missing.add(key);}ts.forEachChild(node,visit);}visit(source);
  }
  assert.deepEqual([...missing].sort(),[]);
});
