import { useSyncExternalStore } from 'react';
import { translate } from '../desktop/localization.mjs';
export type Language='en'|'ru';
let language:Language=localStorage.getItem('cerera-language')==='ru'?'ru':'en';
const listeners=new Set<() => void>();
export const getLanguage=()=>language;
export function setLanguage(next:Language) {
  if(next!=='en'&&next!=='ru')return;
  localStorage.setItem('cerera-language',next);document.documentElement.lang=next;
  if(language===next)return;language=next;listeners.forEach(listener=>listener());
}
export function useLanguage(){return useSyncExternalStore(listener=>{listeners.add(listener);return()=>{listeners.delete(listener);};},getLanguage);}
export function t<T>(source:T,...values:unknown[]):T{return translate(source,language,...values);}
export const tf=(source:string,...values:unknown[])=>t(source,...values);
export function LanguageSelect({ onChange }: { onChange?:(language:Language)=>void }) {
  const current=useLanguage();
  return <select aria-label="Language / Язык" value={current} onChange={event=>{const next=event.target.value as Language;setLanguage(next);onChange?.(next);}}><option value="en">English</option><option value="ru">Русский</option></select>;
}
