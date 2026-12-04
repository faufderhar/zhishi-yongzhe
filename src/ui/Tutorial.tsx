import { useEffect, useRef, useState } from 'react';
import type { BandConfig } from '../game/grades';
import type { Character } from '../game/characters';
import { afterVoiceThen } from '../tts';
import { Sprite, QBAN_CLOUD, preloadQban, qbanUrl, speak, useKFit, useTimers } from './battleShared';
const K_QS: [string, [string, string], [string, string], string][] = [
  ['哪个是苹果？', ['🍎', '苹果'], ['🚗', '汽车'], '我是{n}！哪个是苹果？点一点苹果'],
  ['哪个是小狗？', ['🐶', '小狗'], ['🐱', '小猫'], '答对了，爱心亮起来啦！再来：哪个是小狗？'],
  ['哪个是红色的？', ['🔴', '红色'], ['🔵', '蓝色'], '听不清就点小喇叭再听一遍。哪个是红色的？'],
];
export function KinderTutorial({ c, onDone }: { c: Character; onDone: () => void }) {
  const [step, setStep] = useState(1), [lit, setLit] = useState(0), [wig, setWig] = useState(false), [done, setDone] = useState(false);
  const kst = useRef<HTMLDivElement>(null), off = useRef<(() => void) | null>(null), { later, clear } = useTimers();
  useKFit(kst); useEffect(() => { preloadQban(QBAN_CLOUD); return () => off.current?.(); }, []);
  const [q, ok, no, say] = K_QS[step - 1], qState = wig ? 'mischief' : lit ? 'happy' : 'default';
  useEffect(() => { if (done) return; clear(); speak(say.replace('{n}', c.name)); later(() => speak(q), 7000); }, [step, done]);
  const right = () => { if (done) return; setWig(false); setLit(l => l + 1); if (step < 3) { setStep(step + 1); return; } setDone(true); clear(); speak('练习完成，开始闯关啦！'); later(() => { off.current = afterVoiceThen(2000, 6000, onDone); }, 0); };
  const wrong = () => { if (done) return; setWig(true); speak('嗯～再想想'); later(() => setWig(false), 1000); };
  const opts = [['ok', ok, '#d5f0c4', 'tut-apple', right, step === 1, false], ['no', no, '#cfe3ff', 'tut-car', wrong, false, wig]] as const;
  return <div className="kbattle tutorial" data-testid="tutorial-kinder">
    <div className="ktop"><span className="tut-steps" data-testid="tut-steps">练习 {step}/3</span>
      <div className="kbubble"><button className={`kspeaker ${step === 3 ? 'pointed' : ''}`} aria-label="再听一遍" onClick={() => speak(q)}>🔊</button>{step === 3 && <span className="finger at-speaker" aria-hidden>👆</span>}<div className="kq" data-testid="tut-q">{q}</div></div>
      <div className="hearts"><span className="hearts-label">开心值</span>{[0, 1, 2].map(i => <span key={i} className={`kheart ${i < lit ? 'on' : 'off'} ${i === lit - 1 ? 'pop' : ''}`}>{i < lit ? '💖' : '♥'}</span>)}<b className="hearts-num">{lit}/3</b></div></div>
    <div className="kstage" ref={kst}><div className={`unit-wrap kpup-wrap ${wig ? 'headshake' : ''}`}><div className="breathe"><Sprite className="kpup" c={c} /></div></div>
      <div className="unit-wrap kmon-wrap"><div className="breathe slow"><img className="kmon qban" src={qbanUrl(QBAN_CLOUD, qState)} alt="小乌云" data-testid="tut-mon" data-qban={qState} draggable={false} /></div></div></div>
    <div className="kopts">{(step === 2 ? [opts[1], opts[0]] : opts).map(([k, [e, t], bg, tid, fn, ptr, w]) => <button key={k} className={`kopt ${w ? 'kwiggle' : ''}`} style={{ background: bg }} data-testid={tid} onClick={fn}><span className="kface"><span className="kface-emo">{e}</span><span className="kface-txt">{t}</span></span>{ptr && <span className="finger" aria-hidden>👆</span>}</button>)}</div>
    {done && <div className="tut-done" data-testid="tut-done">🎉 练习完成，开始闯关啦！</div>}<button className="chip skip skip-corner" data-testid="tutorial-skip" onClick={onDone}>跳过练习 ⏭</button></div>;
}
export function StdTutorial({ cfg, onDone, onlyCard3 }: { cfg: BandConfig; onDone: () => void; onlyCard3?: boolean }) {
  const r = cfg.battle === 'full', all: [string, string][] = [
    ['答对题目就能出手攻击怪物', 'q'], [`怪物头上的图标是它下一步要做什么：⚔ 攻击 / ⚡ 蓄力 / 🛡 护盾${r ? '，点一下能看说明' : ''}`, 'm'],
    [!r ? '答对后会自动帮你出招' : `⚔ 我方回合答对就攻击，答错会被反击（有机会闪开）；🛡 对方回合答对就能闪避${cfg.band === 'G2' || cfg.band === 'G3' ? '！' : '，答得快还能攒专注！'}`, 'a'],
    ['血条空了也别怕，答对 2 道错题就能复活', 'h'], ...(cfg.band === 'H' ? [['我方回合挑一张题卡，重击伤害高但答错挨打也多；有把握可以打开「押注」，押了答错就闪不开哦', 'q'] as [string, string]] : []),
  ], cards = onlyCard3 ? [all[2]] : all, [i, setI] = useState(0), [t, at] = cards[i];
  useEffect(() => { if (cfg.autoTTS) speak(t); }, [i]);
  return <div className="tut-overlay" data-testid="tutorial-std"><div className={`tut-hi at-${at}`} aria-hidden /><div className={`tut-card at-${at}`}><button className="chip skip" data-testid="tutorial-skip" onClick={onDone}>跳过</button><small>{i + 1} / {cards.length}</small><p>{t}</p><button className="btn" data-testid="tutorial-next" onClick={() => i + 1 < cards.length ? setI(i + 1) : onDone()}>{i + 1 < cards.length ? '下一步' : '开始！'}</button></div></div>;
}
