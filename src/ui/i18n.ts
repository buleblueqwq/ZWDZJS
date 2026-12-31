import type { Lang } from '../engine/types';

/** 极简双语工具：界面文本直接写「中文 / English」，由当前语言决定取哪一半 */
let currentLang: Lang = 'zh';

export function setLang(lang: Lang): void {
  currentLang = lang;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  }
}

export function getLang(): Lang {
  return currentLang;
}

/** 根据当前语言返回对应文本 */
export function L(zh: string, en: string): string {
  return currentLang === 'en' ? en : zh;
}

/** 取配置对象上的双语字段（name/nameEn 这类） */
export function pickLang(obj: object | null | undefined, field: string, enField?: string): string {
  if (!obj) return '';
  const rec = obj as Record<string, unknown>;
  const en = enField ?? `${field}En`;
  const v = currentLang === 'en' ? rec[en] ?? rec[field] : rec[field];
  return typeof v === 'string' ? v : '';
}
