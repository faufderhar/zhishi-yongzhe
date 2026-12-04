import { BANK_RELEASE } from './bankStore';
declare const __RELEASE__: string; declare const __BUILD__: string;
export const VERSION_LABEL = `${typeof __RELEASE__ === 'string' ? __RELEASE__ : 'dev'} · 题库${BANK_RELEASE} · ${typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'}`;
