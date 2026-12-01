/* 单屏年级切换器：地图页右上角按需打开，一次展示 4 个学段共 15 个年级（替代原先 选学段 → 选年级 二级跳） */
import { STAGES, stageOf, needsGate, type StageId } from '../game/stages';
import { GRADE_LABEL, type GradeKey } from '../game/questions';
import { speak } from '../tts';
import { SOON_LINE } from '../game/voiceLines';

export function GradePick({ current, profileGrade, onPick, onBack, who, needPin }: {
  stage?: StageId;
  current: GradeKey;
  profileGrade: GradeKey;
  who?: string;
  needPin?: boolean;
  onPick: (g: GradeKey) => void;
  onBack: () => void;
}) {
  const myStage = stageOf(profileGrade);
  const curStage = stageOf(current);
  return (
    <div className="grade-switcher" data-testid="grade-pick">
      <div className="map-top">
        <button className="back-inline labeled" data-testid="grade-back" onClick={onBack} aria-label="返回地图">← <small>返回</small></button>
        <h2>🎓 切换年级</h2>
        {who && <span className="who" data-testid="grade-who">{who}</span>}
        <span className="grow" />
        {current !== profileGrade && (
          <button className="chip hot" data-testid="grade-home-back" onClick={() => { speak(GRADE_LABEL[profileGrade]); onPick(profileGrade); }}>
            ↩ 回到我的年级（{GRADE_LABEL[profileGrade]}）
          </button>
        )}
      </div>
      <div className="grade-switcher-body">
        {needPin && <p className="hint grade-switcher-hint">切换到其他年级需要输入家长密码确认。</p>}
        {STAGES.map(st => {
          const isMineStage = st.id === myStage;
          const isCurStage = st.id === curStage;
          return (
            <section
              key={st.id}
              className={`grade-stage-group ${isMineStage ? 'mine-stage' : ''} ${isCurStage ? 'active-stage' : ''}`}
              data-testid={'stage-' + st.id}
            >
              <header className="grade-stage-head">
                <span className="gs-icon" aria-hidden>{st.icon}</span>
                <h3>{st.label}</h3>
                {isMineStage && <span className="gs-badge">我的学段</span>}
              </header>
              <div className="grade-stage-grid">
                {st.grades.map(g => {
                  if (!g.grade) {
                    return (
                      <button
                        key={g.key}
                        className="grade-item-btn locked"
                        data-testid={'grade-' + g.key}
                        aria-disabled="true"
                        aria-label={`${g.label}，敬请期待`}
                        onClick={() => speak(SOON_LINE(g.label))}
                      >
                        <span className="g-label">🔒 {g.label}</span>
                        <small className="g-badge">敬请期待</small>
                      </button>
                    );
                  }
                  const isCur = g.grade === current;
                  const isMine = g.grade === profileGrade;
                  const lockedByPin = !!needPin && needsGate(profileGrade, g.grade) && !isCur;
                  return (
                    <button
                      key={g.key}
                      className={`grade-item-btn ${isCur ? 'on' : ''} ${isMine ? 'mine' : ''}`}
                      data-testid={'grade-' + g.key}
                      aria-label={g.label}
                      aria-current={isCur ? 'page' : undefined}
                      onClick={() => { speak(g.label); onPick(g.grade!); }}
                    >
                      {g.icon && <span className="g-icon" aria-hidden data-testid={'grade-icon-' + g.key}>{g.icon}</span>}
                      <span className="g-label">{g.label}</span>
                      {isCur && isMine ? (
                        <small className="g-badge cur">当前 · 我的</small>
                      ) : isCur ? (
                        <small className="g-badge cur">当前</small>
                      ) : isMine ? (
                        <small className="g-badge mine">我的年级</small>
                      ) : null}
                      {lockedByPin && <span className="g-lock" aria-hidden title="需家长密码">🔒</span>}
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** 兼容保留导出：直接复用单屏年级切换器 */
export function StagePick(props: { current: GradeKey; profileGrade: GradeKey; onPick: (s: StageId) => void; onBack: () => void; who?: string }) {
  return <GradePick current={props.current} profileGrade={props.profileGrade} who={props.who} onBack={props.onBack} onPick={g => props.onPick(stageOf(g))} />;
}
