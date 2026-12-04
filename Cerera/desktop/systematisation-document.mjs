import { normalizeSystematisation } from './systematisation.mjs';
import { resolveSystematisationTemplate } from './systematisation-schema.mjs';
import { translate } from './localization.mjs';

const labels = {
  'Full name':'ФИО','Date of birth':'Дата рождения','Aliases / other names':'Псевдонимы / другие имена','Nationality':'Гражданство','Occupation':'Род деятельности','Identifiers / documents':'Идентификаторы / документы','Summary':'Краткие сведения',
  'Legal name':'Юридическое название','Trading name':'Алиасы / Торговые названия','Registration / tax number':'Регистрационные номера (ОГРН и т.д.)','Jurisdiction':'Юрисдикция','Incorporation date':'Дата регистрации','Legal status':'Правовой статус','Website':'Веб-сайты / домены','Business activity':'Деятельность',
  'Type':'Тип','Address':'Адреса','Phone':'Телефоны','Email':'Email контакты','Source / notes':'Источники / примечания','Role / position':'Должность','Identifier':'Идентификатор','Contact details':'Контакт','Person / organisation':'Физическое / юридическое лицо','Identifier / jurisdiction':'Идентификатор / юрисдикция','Ownership share':'Доля','Period':'Период','Organisation':'Организация','Registration number':'Регистрационный номер','Relationship':'Связь','Metric':'Показатель','Value / currency':'Значение / валюта',
  'Key findings':'Основные выводы','Risks / open questions':'Риски / открытые вопросы','Sources and references':'Источники и ссылки','Open questions':'Открытые вопросы',
  'Type / period':'Тип / период','Country / city':'Страна / город','Street':'Улица','House / building':'Дом / корпус','Apartment / unit':'Квартира / помещение','Phone number':'Номер телефона','Operator / country':'Оператор / страна','HLR results':'Результаты HLR','Checked on':'Дата проверки','Email address':'Email адрес','SMTP results':'Результаты SMTP','Email / phone / username':'Email / телефон / имя пользователя','Service / website':'Сервис / сайт','Account / URL':'Аккаунт / ссылка','Registration findings':'Данные о регистрации','Source / date':'Источник / дата','Platform':'Платформа','Username':'Имя пользователя','Profile URL':'Ссылка на профиль','Findings / source':'Результаты / источник',
  'Incident name':'Название инцидента','Date':'Дата','Time / timezone':'Время / часовой пояс','Location':'Место','Status':'Статус','Name':'Имя / название','Role':'Роль','Identifier / contact':'Идентификатор / контакт','Date / time / timezone':'Дата / время / часовой пояс','Event':'Событие','Source / evidence':'Источник / доказательство','Evidence':'Материал','URL / reference':'Ссылка / идентификатор','Collected on':'Дата сбора','Reliability / notes':'Достоверность / примечания','Impact':'Последствия','Findings':'Выводы','Open questions / next steps':'Открытые вопросы / дальнейшие шаги',
  'Subject':'Объект','Period from':'Начало периода','Period to':'Конец периода','Timezone':'Часовой пояс','Context and scope':'Контекст и рамки','Date / time':'Дата / время','People / organisations':'Люди / организации','Source / reliability':'Источник / достоверность','Patterns and connections':'Закономерности и связи','Gaps / conflicting information':'Пробелы / противоречия',
  'Subject / account name':'Объект / название аккаунта','Username / account ID':'Имя пользователя / ID аккаунта','Bio and observations':'Описание и наблюдения','Connection / source':'Связь / источник','Content / finding':'Содержание / результат','Publication URL':'Ссылка на публикацию','Context / evidence':'Контекст / доказательства','Name / username':'Имя / никнейм',
  'Location name':'Название места','Country / region':'Страна / регион','City':'Город','Street / house / apartment':'Улица / дом / квартира','Coordinates':'Координаты','Location type':'Тип места','Description':'Описание','Connection to location':'Связь с местом','Observation':'Наблюдение','Map / image / URL':'Карта / изображение / ссылка',
};
const sectionTitles = {
  personal: ['Основные сведения','Адреса','Контакты · Телефоны / HLR','Контакты · Email / SMTP','Контакты · Регистрации','Социальные сети','Оценка'],
  company: ['Организация','Адреса и контакты','Должностные лица','Владельцы и бенефициары','Связанные организации','Финансовые сведения','Оценка бизнеса'],
  incident: ['Инцидент','Участники','Последовательность событий','Материалы','Оценка и последствия'],
  chronology: ['Объект и рамки','Хронология событий','Анализ'],
  social: ['Профиль','Связанные профили','Публикации и активность','Связи','Оценка'],
  location: ['Место','Связанные люди и организации','Наблюдения','Оценка'],
};
const text = value => value.split(/\r?\n/).flatMap((line, index) => [...(index ? [{ type:'hardBreak' }] : []), ...(line ? [{ type:'text', text:line }] : [])]);
const paragraph = value => ({ type:'paragraph', ...(value ? { content:text(value) } : {}) });
const labelNode = (label,language,custom) => ({ type:'text', text:custom || language==='en'?label:labels[label] ?? translate(label,'ru'), marks:[{ type:'fieldLabel' }] });
function field(label, value, list = false, language='ru', custom=false) {
  if (!value?.trim()) return [];
  if (list) return [{ type:'paragraph', content:[labelNode(label,language,custom)] }, { type:'bulletList', content:value.split(/\r?\n/).filter(line => line.trim()).map(line => ({ type:'listItem', content:[paragraph(line.replace(/^\s*[•·]\s*/, ''))] })) }];
  return [{ type:'paragraph', content:[labelNode(label,language,custom), { type:'hardBreak' }, ...text(value)] }];
}

// One editable document is used for both the PDF and the Reports copy.
export function systematisationFlow(item,language='ru') {
  const template = resolveSystematisationTemplate(item.fields.sysTemplate, item.fields.sysSchema);
  const custom = template.id.startsWith('custom-');
  const data = JSON.parse(normalizeSystematisation(item.fields.sysTemplate, item.fields.sysData, item.fields.sysSchema));
  const content = item.description ? [paragraph(item.description)] : [];
  template.sections.forEach((section, index) => {
    const body = [];
    if (section.fields) for (const [key, label] of section.fields) {
      if (template.id === 'company' && key === 'website') continue;
      body.push(...field(label, data[section.id][key], template.id === 'company' && ['trading','registration'].includes(key),language,custom));
    }
    if (section.columns) {
      const rows = data[section.id].filter(row => Object.values(row).some(Boolean));
      if (template.id === 'company' && section.id === 'addresses') {
        for (const [key, label] of section.columns) {
          if (key === 'email') body.push(...field('Website', data.main.website, true,language));
          body.push(...field(label, rows.map(row => row[key]).filter(Boolean).join('\n'), true,language));
        }
      } else if (rows.length) {
        const columns = section.columns.filter(([key]) => rows.some(row => row[key]));
        body.push({ type:'table', content:[
          { type:'tableRow', content:columns.map(([, label]) => ({ type:'tableHeader', content:[paragraph(custom || language==='en'?label:labels[label] ?? label)] })) },
          ...rows.map(row => ({ type:'tableRow', content:columns.map(([key]) => ({ type:'tableCell', content:[paragraph(row[key] || '')] })) })),
        ] });
      }
    }
    if (body.length) content.push({ type:'heading', attrs:{ level:4 }, content:[{ type:'text', text:custom || language==='en'?section.title:sectionTitles[template.id][index] }] }, ...body);
  });
  return { type:'doc', content:content.length ? [...content, paragraph('')] : [paragraph(translate('Нет заполненных сведений.',language))] };
}
