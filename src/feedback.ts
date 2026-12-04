import { beep, softDong } from './tts';
export const isAndroid = () => /Android/i.test(navigator.userAgent);
export const haptic = (pattern: number | number[]) => { try { if (isAndroid() && 'vibrate' in navigator) navigator.vibrate(pattern); } catch { /* */ } };
export const flash = (kind: 'good' | 'bad') => { const el = document.createElement('div'); el.className = 'screen-flash ' + kind; document.body.appendChild(el); setTimeout(() => el.remove(), 450); };
export const answerFeedback = (good: boolean) => { flash(good ? 'good' : 'bad'); beep(good); haptic(good ? 30 : [60, 40, 60]); };
export const softBump = () => { softDong(); haptic(20); };
