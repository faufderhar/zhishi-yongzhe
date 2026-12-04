import { StrictMode, Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { exportAll, importAll, currentPin } from './db';
import { verifyPin, loadLock, saveLock, nextLock, lockLeft, LK_PIN } from './game/pin';
import { logErr, installErrLog } from './navLog';
import { setupSW, logReload } from './swUpdate';

setupSW();
installErrLog();

async function rescue(kind: 'export' | 'restore') {
  const { vault } = await currentPin();
  let pin: string | undefined;
  if (vault && !__DEV_NO_PIN__) {
    const lk = await loadLock(LK_PIN), left = lockLeft(lk);
    if (left > 0) return alert(`家长密码错误次数过多，请 ${Math.ceil(left / 1000)} 秒后再试`);
    const raw = prompt('请输入家长密码');
    if (raw === null) return;
    const ok = !!(pin = raw) && await verifyPin(pin, vault.pinHash);
    await saveLock(nextLock(lk, ok, Date.now()), LK_PIN);
    if (!ok) return alert('密码不对');
  }
  if (kind === 'export') {
    let url = ''; const a = Object.assign(document.createElement('a'), { download: '知识勇者_原始数据.json' });
    try { url = URL.createObjectURL(new Blob([JSON.stringify(await exportAll())], { type: 'application/json' })); a.href = url; document.body.appendChild(a); a.click(); }
    catch (e) { alert('导出失败：' + (e as Error).message); }
    finally { a.remove(); if (url) setTimeout(() => URL.revokeObjectURL(url), 1000); }
    return;
  }
  const inp = Object.assign(document.createElement('input'), { type: 'file', accept: '.json' });
  inp.onchange = async () => {
    const f = inp.files?.[0];
    if (!f) return;
    if (f.size > 32 * 1024 * 1024) return alert('备份文件太大，不能超过 32 MB');
    try { await importAll(JSON.parse(await f.text()), { pin }); logReload('import-rescue', 'boundary'); location.reload(); }
    catch (e) { alert('这个文件不是知识勇者的备份，或已损坏：' + (e as Error).message); }
  };
  inp.click();
}

class Boundary extends Component<{ children: ReactNode }, { err?: string }> {
  state: { err?: string } = {};
  static getDerivedStateFromError(e: Error) { return { err: String(e?.message ?? e) }; }
  componentDidCatch(e: Error, info: { componentStack?: string | null }) { logErr('boundary', String(e?.message ?? e), `${e?.stack ?? ''}\n${info.componentStack ?? ''}`); }
  render() {
    if (!this.state.err) return this.props.children;
    return <div className="center-screen" data-testid="error-boundary" style={{ padding: 32, textAlign: 'center' }}>
      <h2>游戏遇到一点问题，进度没有丢</h2><p className="hint">{this.state.err}</p>
      <div className="row gap16">
        <button className="btn big-sq" onClick={() => location.reload()}>重新加载</button>
        <button className="btn ghost big-sq" onClick={() => void rescue('export')}>导出原始数据</button>
        <button className="btn ghost big-sq" onClick={() => void rescue('restore')}>从备份恢复</button>
      </div><p className="hint">后两项需要家长密码。</p>
    </div>;
  }
}

createRoot(document.getElementById('root')!).render(<StrictMode><Boundary><App /></Boundary></StrictMode>);
