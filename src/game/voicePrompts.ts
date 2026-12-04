import { GRACE_VOICE, SLEEPY_VOICE, TIMEUP_K_TEXT, ROTATE_K_TEXT, K_NOSTAR_TEXT, K_AGAIN_TEXT, K_NOSTAR_WHY, K_FIRST_LINE } from './playtime';
import { dynamicPrompts } from './voiceLines';
import { TERM_TEXT } from './kinderTerm';

export const VOICE_PROMPTS: Record<string, string> = {
  dui: '对', cuo: '错', retry: '再试试～', think: '嗯～再想想',
  praise1: '真棒！', praise2: '太厉害了！', praise3: '答对啦！', praise4: '你好聪明！',
  cloud_friend: '小乌云变成你的好朋友啦！', hold_pause: '按住不放就能暂停',
  tut_q1: '哪个是苹果？', tut_s2: '答对了，爱心亮起来啦！再来：哪个是小狗？', tut_s3: '听不清就点小喇叭再听一遍。哪个是红色的？', tut_q2: '哪个是小狗？', tut_q3: '哪个是红色的？', tut_done: '练习完成，开始闯关啦！',
  res_k0: '每道题都认真学会啦！下次试试第一次就答对哦', res_k1: '越来越棒啦！', res_k2: '太厉害啦！',
  back: '返回', back_grade: '返回选年级', stage_k: '幼儿园', grade_k1: '小班', stage_p: '小学', grade_1: '一年级', grade_2: '二年级',
  grace: GRACE_VOICE, sleepy: SLEEPY_VOICE, timeup_k: TIMEUP_K_TEXT, rotate_k: ROTATE_K_TEXT,
  res_k_done: K_NOSTAR_TEXT, res_k_again: K_AGAIN_TEXT, res_k_why: K_NOSTAR_WHY,
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`res_k_first_${i + 1}`, K_FIRST_LINE(i + 1)])),
  k_term1_intro: TERM_TEXT.intro[1], k_term2_intro: TERM_TEXT.intro[2], k_term1_end: TERM_TEXT.end[1], k_term2_end: TERM_TEXT.end[2],
  k_term1_medal: TERM_TEXT.medal[1], k_term2_medal: TERM_TEXT.medal[2], k_term_heart: TERM_TEXT.heart, k_term_retry: TERM_TEXT.retry,
  k_term1_sleep: TERM_TEXT.sleep[1], k_term2_sleep: TERM_TEXT.sleep[2],
  ...dynamicPrompts(),
};
export const PROMPT_BY_TEXT: Record<string, string> = Object.fromEntries(Object.entries(VOICE_PROMPTS).map(([id, t]) => [t, id]));
