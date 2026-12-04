import { derived, writable, get } from 'svelte/store';
import { translate } from '../desktop/localization.mjs';
import { api } from './desktop';
export type Language='en'|'ru';
const initial:Language=localStorage.getItem('polya-language')==='ru'?'ru':'en';
export const language=writable<Language>(initial);
export const translator=derived(language,locale=>(source:unknown,...values:unknown[]):string=>translate(String(source??''),locale,...values));
export const translateText=(source:string,...values:unknown[])=>translate(source,get(language),...values);
export async function setLanguage(locale:Language){
  localStorage.setItem('polya-language',locale);document.documentElement.lang=locale;language.set(locale);
  if(api)await api.preference('language',locale);
}
export async function loadLanguage(){const saved=await api.preference<Language>('language');if(saved==='en'||saved==='ru')await setLanguage(saved);else document.documentElement.lang=initial;}
