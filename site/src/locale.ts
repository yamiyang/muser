export type Locale = 'zh' | 'en';

function preferredLocale(): Locale {
  if (typeof window === 'undefined') return 'zh';
  const explicit = new URL(location.href).searchParams.get('lang');
  if (explicit === 'zh' || explicit === 'en') return explicit;
  try {
    const saved = localStorage.getItem('motmot-locale');
    if (saved === 'zh' || saved === 'en') return saved;
  } catch {
    /* File viewers may disable local storage. */
  }
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export const en = preferredLocale() === 'en';
export const locale = en ? 'en' : 'zh-CN';
export const t = (zh: string, english: string) => (en ? english : zh);

export function switchLanguage() {
  const url = new URL(location.href);
  const target = en ? 'zh' : 'en';
  url.searchParams.set('lang', target);
  try {
    localStorage.setItem('motmot-locale', target);
  } catch {
    /* The URL is enough to switch this page. */
  }
  location.assign(url.href);
}
