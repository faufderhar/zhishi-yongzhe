import { STAGES, stageOf, needsGate, type StageId } from '../game/stages';
import { GRADE_LABEL, type GradeKey } from '../game/questions';
import { speak } from '../tts';
import { SOON_LINE } from '../game/voiceLines';

export function GradePick({ current, profileGrade, onPick, onBack, who, needPin }: {
  stage?: StageId; current: GradeKey; profileGrade: GradeKey; who?: string; needPin?: boolean;
  onPick: (g: GradeKey) => void; onBack: () => void;
}) {
  const myStage = stageOf(profileGrade), curStage = stageOf(current);
  return (
    <div className="grade-switcher" data-testid="grade-pick">
      <div className="map-top">
        <button className="back-inline labeled" data-testid="grade-back" onClick={onBack} aria-label="返回地图">← <small>返回</small></button>
        <h2>🎓 切换年级</h2>
        {who && <span className="who" data-testid="grade-who">{who}</span>}
        <span className="grow" />
        {current !== profileGrade && <button className="chip hot" data-testid="grade-home-back" onClick={() => { speak(GRADE_LABEL[profileGrade]); onPick(profileGrade); }}>↩ 回到我的年级（{GRADE_LABEL[profileGrade]}）</button>}
      </div>
      <div className="grade-switcher-body">
        {needPin && <p className="hint grade-switcher-hint">切换到其他年级需要输入家长密码确认。</p>}
        {STAGES.map(st => (
          <section key={st.id} className={`grade-stage-group ${st.id === myStage ? 'mine-stage' : ''} ${st.id === curStage ? 'active-stage' : ''}`} data-testid={'stage-' + st.id}>
            <header className="grade-stage-head">
              <span className="gs-icon" aria-hidden>{st.icon}</span><h3>{st.label}</h3>
              {st.id === myStage && <span className="gs-badge">我的学段</span>}
            </header>
            <div className="grade-stage-grid">{st.grades.map(g => {
              const locked = !g.grade, isCur = g.grade === current, isMine = g.grade === profileGrade;
              const badge = locked ? ['', '敬请期待'] : isCur && isMine ? ['cur', '当前 · 我的'] : isCur ? ['cur', '当前'] : isMine ? ['mine', '我的年级'] : null;
              return (
                <button key={g.key} className={`grade-item-btn ${locked ? 'locked' : ''} ${isCur ? 'on' : ''} ${isMine ? 'mine' : ''}`}
                  data-testid={'grade-' + g.key} aria-disabled={locked ? 'true' : undefined} aria-current={isCur ? 'page' : undefined}
                  aria-label={locked ? `${g.label}，敬请期待` : g.label} onClick={() => locked ? speak(SOON_LINE(g.label)) : (speak(g.label), onPick(g.grade!))}>
                  {!locked && g.icon && <span className="g-icon" aria-hidden data-testid={'grade-icon-' + g.key}>{g.icon}</span>}
                  <span className="g-label">{locked ? `🔒 ${g.label}` : g.label}</span>
                  {badge && <small className={`g-badge ${badge[0]}`.trim()}>{badge[1]}</small>}
                  {!locked && !!needPin && needsGate(profileGrade, g.grade!) && !isCur && <span className="g-lock" aria-hidden title="需家长密码">🔒</span>}
                </button>
              );
            })}</div>
          </section>
        ))}
      </div>
    </div>
  );
}

export const StagePick = (p: { current: GradeKey; profileGrade: GradeKey; onPick: (s: StageId) => void; onBack: () => void; who?: string }) => <GradePick current={p.current} profileGrade={p.profileGrade} who={p.who} onBack={p.onBack} onPick={g => p.onPick(stageOf(g))} />;
