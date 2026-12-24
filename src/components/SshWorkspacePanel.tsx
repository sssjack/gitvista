import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, GitBranch, Loader2, Plus, RefreshCw, Server, X } from 'lucide-react';
import { buildCommitGraph } from '../lib/commit-graph';
import CommitGraph from './CommitGraph';
import DiffViewer from './DiffViewer';
import { useI18n } from '../lib/i18n';
import type { AppPreferences, DiffResult, GitCommitFile, GitFile, SshAction, SshDiffRequest, SshSnapshot, SshWorkspace, SshWorkspaceConfig } from '../../shared/types';
import './ssh-workspace.css';

const initial: SshWorkspaceConfig = { host: '', directory: '', user: '', identityFile: '' };
const api = () => window.gitvista;
const readProfiles = (): SshWorkspaceConfig[] => {
  try { const v = JSON.parse(localStorage.getItem('gitvista.sshProfiles') || '[]'); return Array.isArray(v) ? v.filter(c => c && typeof c.host === 'string' && typeof c.directory === 'string').slice(0, 20) : []; } catch { return []; }
};
const description = (c: SshWorkspaceConfig) => [c.user ? c.user + '@' : '', c.host, c.port ? ':' + c.port : '', c.directory].join('');
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);
type Selection = { kind: 'commit'; hash: string } | SshDiffRequest;
type Operation = 'branchCreate' | 'branchRename' | 'branchDelete' | 'switch' | 'merge' | 'rebase' | 'cherryPick' | 'reset' | 'push';
const operations: { type: Operation; zh: string; en: string; fields: ('name' | 'ref' | 'mode')[]; danger?: boolean }[] = [
  { type: 'branchCreate', zh: '新建分支', en: 'Create branch', fields: ['name', 'ref'] },
  { type: 'branchRename', zh: '重命名分支', en: 'Rename branch', fields: ['ref', 'name'] },
  { type: 'branchDelete', zh: '删除分支', en: 'Delete merged branch', fields: ['ref'], danger: true },
  { type: 'switch', zh: '切换分支', en: 'Switch branch', fields: ['ref'] },
  { type: 'merge', zh: '合并', en: 'Merge', fields: ['ref'] },
  { type: 'rebase', zh: '变基', en: 'Rebase', fields: ['ref'], danger: true },
  { type: 'cherryPick', zh: '拣选提交', en: 'Cherry-pick', fields: ['ref'] },
  { type: 'reset', zh: '重置 HEAD', en: 'Reset HEAD', fields: ['ref', 'mode'], danger: true },
  { type: 'push', zh: '推送当前分支', en: 'Push current branch', fields: ['name'] },
];

export default function SshWorkspacePanel({ settings, onClose, onBusy }: { settings: AppPreferences; onClose: () => void; onBusy: (value: string) => void }) {
  const { language } = useI18n();
  const tr = (zh: string, en: string) => language === 'zh' ? zh : en;
  const [sessions, setSessions] = useState<SshWorkspace[]>([]);
  const [profiles, setProfiles] = useState(readProfiles);
  const [config, setConfig] = useState<SshWorkspaceConfig>(initial);
  const [adding, setAdding] = useState(true);
  const [active, setActive] = useState('');
  const [snapshot, setSnapshot] = useState<SshSnapshot>();
  const [selection, setSelection] = useState<Selection>();
  const [commitFiles, setCommitFiles] = useState<GitCommitFile[]>([]);
  const [diff, setDiff] = useState<DiffResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [output, setOutput] = useState('');
  const [message, setMessage] = useState('');
  const [limit, setLimit] = useState(100);
  const [checked, setChecked] = useState<string[]>([]);
  const [tool, setTool] = useState<Operation>();
  const [pendingConfirmation, setPendingConfirmation] = useState<{ request: SshAction; text: string; id: string }>();
  const [values, setValues] = useState({ name: '', ref: '', mode: 'mixed' });
  const session = sessions.find(s => s.id === active);
  const graph = useMemo(() => buildCommitGraph(snapshot?.commits || [], { rowHeight: 34 }), [snapshot?.commits]);
  // Superseded reads never overwrite the current connection or file.
  const generation = useRef(0), selectionGeneration = useRef(0);
  const mounted = useRef(true);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prior = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => prior?.focus();
  }, []);
  function keyboard(e: React.KeyboardEvent) {
    e.stopPropagation();
    if (e.key === 'Escape' && !busy && !reading) { e.preventDefault(); if (pendingConfirmation) setPendingConfirmation(undefined); else onClose(); }
    if (e.key === 'Tab') {
      const nodes = [...((pendingConfirmation ? panel.current?.querySelector('.ssh-confirm') : panel.current)?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]') || [])];
      if (e.shiftKey && (document.activeElement === nodes[0] || document.activeElement === panel.current)) { e.preventDefault(); nodes.at(-1)?.focus(); }
      else if (!e.shiftKey && document.activeElement === nodes.at(-1)) { e.preventDefault(); nodes[0]?.focus(); }
    }
  }
  useEffect(() => {
    mounted.current = true;
    void api().sshList().then(list => { if (!mounted.current) return; setSessions(list); if (list.length) { setActive(list[0].id); setAdding(false); void reload(list[0].id, 100); } }).catch(e => setError(errorText(e)));
    return () => { mounted.current = false; generation.current++; selectionGeneration.current++; };
  }, []);
  function clearSelection() { selectionGeneration.current++; setSelection(undefined); setDiff(null); setCommitFiles([]); setChecked([]); setReading(false); }
  async function reload(id = active, count = limit) {
    const version = ++generation.current;
    setBusy(true); onBusy(tr('读取 SSH 仓库', 'Reading SSH repository')); setError(''); setSnapshot(undefined); clearSelection();
    try { const next = await api().sshSnapshot(id, count); if (mounted.current && version === generation.current) setSnapshot(next); }
    catch (e) { if (mounted.current && version === generation.current) setError(errorText(e)); }
    finally { if (mounted.current && version === generation.current) { setBusy(false); onBusy(''); } }
  }
  async function connect(event: React.FormEvent) {
    event.preventDefault(); if (busy) return;
    setBusy(true); onBusy(tr('连接 SSH', 'Connecting SSH')); setError('');
    try {
      const entry = await api().sshConnect(config);
      setSessions(await api().sshList()); setActive(entry.id); setAdding(false); setLimit(100); setTool(undefined); setMessage('');
      const list = [entry.config, ...profiles.filter(c => description(c) !== description(entry.config))].slice(0, 20);
      setProfiles(list); try { localStorage.setItem('gitvista.sshProfiles', JSON.stringify(list)); } catch {}
      await reload(entry.id, 100);
    } catch (e) { setError(errorText(e)); setBusy(false); onBusy(''); }
  }
  function forget(c: SshWorkspaceConfig) {
    const list = profiles.filter(p => description(p) !== description(c)); setProfiles(list);
    try { localStorage.setItem('gitvista.sshProfiles', JSON.stringify(list)); } catch {}
  }
  async function disconnect(id: string) {
    if (busy) return;
    try {
      await api().sshDisconnect(id);
      const list = await api().sshList(); setSessions(list);
      if (active === id) { setSnapshot(undefined); clearSelection(); setActive(''); setAdding(true); setTool(undefined); setMessage(''); }
    } catch (e) { setError(errorText(e)); }
  }
  async function choose(next: Selection) {
    const version = ++selectionGeneration.current;
    setSelection(next); setDiff(null); setReading(true); setError('');
    if (!('path' in next) || next.kind !== 'commit') setCommitFiles([]);
    try {
      if ('path' in next) {
        const result = await api().sshDiff(active, next);
        if (mounted.current && version === selectionGeneration.current) setDiff(result);
      } else {
        const result = await api().sshCommitFiles(active, next.hash);
        if (mounted.current && version === selectionGeneration.current) setCommitFiles(result);
      }
    } catch (e) { if (mounted.current && version === selectionGeneration.current) setError(errorText(e)); }
    finally { if (mounted.current && version === selectionGeneration.current) setReading(false); }
  }
  async function action(request: SshAction, confirm?: string) {
    if (!active || busy || reading || !snapshot) return;
    if (confirm) { setPendingConfirmation({ request, text: confirm + '\n' + description(session!.config), id: active }); return; }
    setBusy(true); onBusy(tr('执行远程 Git 操作', 'Running remote Git operation')); setError(''); setOutput('');
    let failure = '';
    try { const r = await api().sshAction(active, request); setOutput(r.output); if (request.type === 'commit') setMessage(''); setTool(undefined); }
    catch (e) { failure = errorText(e); }
    finally {
      await reload(active);
      if (failure) setError(previous => previous ? failure + '\n' + previous : failure);
    }
  }
  const selectedFiles = snapshot?.files.filter(f => checked.includes(f.path)) || [];
  // A rename can affect both paths. Keep both in the operation's literal pathspecs.
  const selectedPaths = (files: GitFile[]) => [...new Set(files.flatMap(f => [f.path, ...(f.oldPath ? [f.oldPath] : [])]))];
  const head = snapshot?.branches.some(b => b.current && !b.remote) ? snapshot.head : undefined;
  const spec = operations.find(o => o.type === tool);
  function openTool(type: Operation, ref = '') {
    setValues({ name: type === 'push' ? snapshot?.remotes[0] || '' : '', ref, mode: 'mixed' }); setTool(type);
  }
  function executeTool(event: React.FormEvent) {
    event.preventDefault(); if (!spec || !snapshot) return;
    const request: SshAction = { type: spec.type, name: values.name || undefined, ref: values.ref || undefined, mode: values.mode };
    if (spec.type === 'push') { request.expectedHead = head; request.ref = snapshot.branch; }
    void action(request, spec.danger ? tr('此操作可能改写远端工作区，请确认操作和目标。', 'This can change remote history or files. Confirm the action and target.') + '\n' + (values.ref || '') + ' ' + (spec.type === 'reset' ? values.mode : '') : spec.type === 'push' ? tr('确认推送已审阅的当前分支？', 'Push the reviewed current branch?') + '\n' + snapshot.branch + ' → ' + values.name + '/' + snapshot.branch + '\n' + (head || '') : undefined);
  }
  const chosenHash = selection?.kind === 'commit' ? selection.hash : undefined;
  return <div className="ssh-panel" ref={panel} tabIndex={-1} onKeyDown={keyboard} role="dialog" aria-modal="true" aria-label={tr('SSH 远程工作区', 'SSH remote workspace')}>
    <header className="ssh-head"><Server size={20}/><strong>{tr('SSH 远程工作区', 'SSH remote workspace')}</strong><span>{tr('在服务器上运行 Git · 不克隆本地副本', 'Run Git on the server · no local clone')}</span><button className="icon-button" disabled={busy || reading || !!pendingConfirmation} aria-label={tr('关闭 SSH 工作区', 'Close SSH workspace')} onClick={onClose}><X size={20}/></button></header>
    <div className="ssh-layout" inert={!!pendingConfirmation}>
      <aside className="ssh-connections">
        <button className="primary-button" disabled={busy} onClick={() => { setAdding(true); setConfig(initial); setTool(undefined); }}><Plus size={15}/>{tr('添加远程项目', 'Add remote project')}</button>
        <h3>{tr('已连接项目', 'Connected projects')}</h3>
        {sessions.map(s => <div className={'ssh-project ' + (s.id === active && !adding ? 'selected' : '')} key={s.id}><button disabled={busy} onClick={() => { setActive(s.id); setAdding(false); setLimit(100); setTool(undefined); setMessage(''); void reload(s.id, 100); }} title={description(s.config)}><strong>{s.name}</strong><small>{description(s.config)}</small></button><button className="icon-button" disabled={busy} aria-label={tr('断开连接', 'Disconnect') + ' ' + s.name} onClick={() => void disconnect(s.id)}><X size={14}/></button></div>)}
        <h3>{tr('最近连接', 'Recent connections')}</h3>
        {profiles.map(c => <div className="ssh-project" key={description(c)}><button disabled={busy} onClick={() => { setConfig(c); setAdding(true); }}><strong>{c.host}</strong><small>{c.directory}</small></button><button className="icon-button" disabled={busy} aria-label={tr('移除记录', 'Forget profile')} onClick={() => forget(c)}><X size={13}/></button></div>)}
      </aside>
      <main className="ssh-main">
        {error && <div className="ssh-error" role="alert">{error}</div>}
        {adding ? <form className="ssh-connect" onSubmit={connect}>
          <h2>{tr('连接远程 Linux 仓库', 'Connect to a remote Linux repository')}</h2>
          <p>{tr('可填写 SSH 主机、端口、用户名，或 ~/.ssh/config 中的主机别名。GitVista 不保存密码，不自动信任未知主机。', 'Use a host, port and username, or a host alias in ~/.ssh/config. GitVista never stores passwords or automatically trusts unknown hosts.')}</p>
          <label className="form-field"><span>{tr('SSH 主机或别名', 'SSH host or alias')}</span><input autoFocus value={config.host} required disabled={busy} placeholder="dev-server" onChange={e => setConfig(c => ({ ...c, host: e.target.value }))}/></label>
          <div className="ssh-form-row"><label className="form-field"><span>{tr('用户名（可选）', 'Username (optional)')}</span><input value={config.user || ''} disabled={busy} placeholder="developer" onChange={e => setConfig(c => ({ ...c, user: e.target.value }))}/></label><label className="form-field"><span>{tr('端口（可选）', 'Port (optional)')}</span><input type="number" min={1} max={65535} value={config.port || ''} disabled={busy} placeholder="22" onChange={e => setConfig(c => ({ ...c, port: e.target.value ? Number(e.target.value) : undefined }))}/></label></div>
          <label className="form-field"><span>{tr('远程项目路径', 'Remote project path')}</span><input value={config.directory} required disabled={busy} placeholder="/home/developer/project" onChange={e => setConfig(c => ({ ...c, directory: e.target.value }))}/></label>
          <label className="form-field"><span>{tr('本地 SSH 私钥路径（可选）', 'Local SSH identity file (optional)')}</span><input value={config.identityFile || ''} disabled={busy} placeholder="~/.ssh/id_ed25519" onChange={e => setConfig(c => ({ ...c, identityFile: e.target.value }))}/></label>
          <p className="ssh-help">{tr('首次连接先在系统终端验证主机指纹并配置密钥或 SSH agent。远端 Git 使用 Linux 账户已有的配置和授权。', 'For a first connection, verify the host fingerprint in your terminal and configure a key or SSH agent. Remote Git uses the Linux account’s existing credentials and configuration.')}</p>
          <button className="primary-button" disabled={busy}>{busy ? <Loader2 className="spin" size={15}/> : <Server size={15}/>} {tr('连接并打开', 'Connect and open')}</button>
        </form> : <>
          <div className="ssh-repo-bar"><div><strong>{session?.name}</strong><small>{session && description(session.config)}</small></div><button className="secondary-button" disabled={busy || reading} onClick={() => void reload()}><RefreshCw size={14}/>{tr('刷新', 'Refresh')}</button></div>
          {busy && !snapshot && <div className="inline-loading"><Loader2 className="spin" size={20}/>{tr('读取服务器状态…', 'Reading remote status…')}</div>}
          {!snapshot && !busy && <p className="ssh-help">{tr('无法读取远端工作区。请检查 SSH 连接并刷新；这不是干净工作区状态。', 'Remote workspace unavailable. Check SSH and refresh; this does not mean the working tree is clean.')}</p>}
          {snapshot && <>
            <div className="ssh-ops"><span className="ssh-branch"><GitBranch size={15}/>{snapshot.branch} {snapshot.upstream && '→ ' + snapshot.upstream} · ↑{snapshot.ahead} ↓{snapshot.behind}</span>
              <button disabled={busy || reading} onClick={() => void action({ type: 'fetch' })}><RefreshCw size={14}/> {tr('获取', 'Fetch')}</button>
              <button disabled={busy || reading} onClick={() => void action({ type: 'pull' })}><ArrowDown size={14}/> {tr('拉取（仅快进）', 'Pull (ff-only)')}</button>
              <button disabled={busy || reading || !head || !snapshot.remotes.length} onClick={() => openTool('push')}><ArrowUp size={14}/> {tr('推送', 'Push')}</button>
              <select aria-label={tr('Git 操作', 'Git operation')} value="" disabled={busy || reading} onChange={e => openTool(e.target.value as Operation)}><option value="">{tr('其他 Git 操作…', 'Other Git operations…')}</option>{operations.filter(o => o.type !== 'push').map(o => <option key={o.type} value={o.type}>{tr(o.zh,o.en)}</option>)}</select>
            </div>
            {snapshot.operation && <div className="ssh-operation">{tr('正在进行', 'In progress')}: {snapshot.operation} {(['continue', 'abort', ...(snapshot.operation !== 'merge' ? ['skip'] : [])] as const).map(op => <button key={op} disabled={busy || reading} onClick={() => void action({ type: op as SshAction['type'] }, op !== 'continue' ? tr('确认修改或中止当前远程操作？', 'Confirm changing or aborting the remote operation?') : undefined)}>{op}</button>)}</div>}
            {tool && spec && <form className="ssh-tool" onSubmit={executeTool}><strong>{tr(spec.zh,spec.en)}</strong>{spec.fields.map(f => <label className="form-field" key={f}><span>{f === 'name' ? (tool === 'push' ? tr('目标远端', 'Remote') : tr('名称', 'Name')) : f === 'ref' ? tr('目标引用（创建分支时可留空）','Reference (optional when creating a branch)') : tr('重置模式','Reset mode')}</span>{f === 'mode' ? <select value={values.mode} onChange={e => setValues(v => ({...v, mode:e.target.value}))}><option>mixed</option><option>soft</option><option>hard</option></select> : tool === 'push' && f === 'name' ? <select value={values.name} onChange={e => setValues(v => ({...v,name:e.target.value}))}>{snapshot.remotes.map(r => <option key={r}>{r}</option>)}</select> : <input required={f !== 'ref' || tool !== 'branchCreate'} value={values[f]} onChange={e => setValues(v => ({...v,[f]:e.target.value}))} placeholder={f === 'ref' ? 'HEAD / main / commit hash' : 'feature/example'}/>}</label>)}<button type="button" className="secondary-button" disabled={busy} onClick={() => setTool(undefined)}>{tr('取消','Cancel')}</button><button className={spec.danger ? 'danger-button' : 'primary-button'} disabled={busy || reading}>{tr('执行','Run')}</button></form>}
            <div className="ssh-workbench">
              <section className="ssh-changes"><h3>{tr('远程工作区变更','Remote working changes')} <span>{snapshot.files.length}</span></h3>
                <div className="ssh-file-actions"><button disabled={busy || reading || !selectedFiles.some(f => f.unstaged && !f.conflict)} onClick={() => void action({ type:'stage',paths:selectedPaths(selectedFiles.filter(f=>f.unstaged&&!f.conflict)) })}>{tr('暂存','Stage')}</button><button disabled={busy||reading||!selectedFiles.some(f=>f.staged&&!f.conflict)} onClick={() => void action({type:'unstage',paths:selectedPaths(selectedFiles.filter(f=>f.staged&&!f.conflict))})}>{tr('取消暂存','Unstage')}</button><button disabled={busy||reading||!selectedFiles.some(f=>f.unstaged&&!f.conflict&&f.index!=='?')} onClick={() => void action({type:'discard',paths:selectedFiles.filter(f=>f.unstaged&&!f.conflict&&f.index!=='?').map(f=>f.path)},tr('丢弃选中文件的未暂存更新？','Discard selected unstaged changes?'))}>{tr('丢弃','Discard')}</button></div>
                <div className="ssh-file-list">{snapshot.files.map(f => <div key={f.path} className="ssh-file"><input type="checkbox" aria-label={f.path} checked={checked.includes(f.path)} disabled={busy || reading} onChange={e=>setChecked(v=>e.target.checked?[...v,f.path]:v.filter(p=>p!==f.path))}/><span className={f.conflict?'ssh-conflict':''} title={f.path}>{f.path}</span>{f.staged&&<button disabled={busy} title={tr('查看暂存差异','View staged diff')} onClick={()=>void choose({kind:'staged',path:f.path,oldPath:f.oldPath})}>{f.index} ↑</button>}{f.unstaged&&<button disabled={busy} title={tr('查看工作区差异','View working diff')} onClick={()=>void choose({kind:'working',path:f.path,oldPath:f.oldPath})}>{f.worktree} ↓</button>}</div>)}
                {!snapshot.files.length && <p>{tr('没有工作区改动','Working tree clean')}</p>}</div>
                {!!selectedFiles.some(f=>f.conflict) && <div className="ssh-file-actions">{(['ours','theirs','mark'] as const).map(mode=><button key={mode} disabled={busy||reading} onClick={()=>void action({type:'resolve',mode,paths:selectedFiles.filter(f=>f.conflict).map(f=>f.path)},tr('确认解决选中的冲突？','Resolve selected conflicts?')+' '+mode)}>{mode}</button>)}</div>}
                {snapshot.files.some(f=>f.conflict)&&<p className="ssh-help">{tr('也可在远程 IDE 中手动修改，再刷新并选择 mark。变基中的 ours/theirs 由 Git 定义。','You can edit in your remote IDE, refresh, then mark resolved. Git defines ours/theirs during rebase.')}</p>}
                <textarea aria-label={tr('提交说明','Commit message')} value={message} onChange={e=>setMessage(e.target.value)} disabled={busy} placeholder={tr('提交说明','Commit message')} rows={3}/>
                <button className="primary-button" disabled={busy||reading||!message.trim()||!snapshot.files.some(f=>f.staged)||snapshot.files.some(f=>f.conflict)} onClick={()=>void action({type:'commit',message,expectedHead:snapshot.head,expectedIndex:snapshot.index},tr('提交当前所有暂存文件？','Commit all currently staged files?')+'\n'+snapshot.files.filter(f=>f.staged).map(f=>f.path).join('\n'))}>{tr('提交暂存区','Commit staged files')}</button>
              </section>
              <section className="ssh-preview"><h3>{'path' in (selection || {}) ? (selection as SshDiffRequest).path : tr('文件差异','File diff')}</h3>{reading ? <div className="inline-loading"><Loader2 className="spin" size={18}/></div> : <DiffViewer key={'path' in (selection || {}) ? (selection as SshDiffRequest).path : ''} diff={diff} path={'path' in (selection || {}) ? (selection as SshDiffRequest).path : undefined} split={settings.diffView==='split'} wordWrap={settings.wordWrap} fontSize={settings.codeFontSize}/>}</section>
              <section className="ssh-history"><div className="ssh-history-head"><h3>{tr('分支与提交历史','Branches & history')}</h3><select aria-label={tr('远程分支列表','Remote branch list')} value={snapshot.branch} disabled={busy||reading} onChange={e=>openTool('switch',e.target.value)}>{!snapshot.branches.some(b=>!b.remote&&b.name===snapshot.branch)&&<option>{snapshot.branch}</option>}{snapshot.branches.map(b=><option disabled={b.remote} key={b.name}>{b.name}</option>)}</select></div><div className="ssh-history-scroll"><div className="ssh-history-graph"><CommitGraph graph={graph} commits={snapshot.commits} selected={chosenHash} disabled={busy} onSelect={hash=>void choose({kind:'commit',hash})} onParent={(hash,missing)=>{if(!missing)void choose({kind:'commit',hash});else if(snapshot.hasMore && limit < 500){setLimit(n=>Math.min(500,n+100));void reload(active,Math.min(500,limit+100));}}} onContext={hash=>openTool('cherryPick',hash)} rowHeight={34}/><div className="ssh-commit-rows">{snapshot.commits.map(c=><button key={c.hash} disabled={busy} className={chosenHash===c.hash?'selected':''} title={c.subject} onClick={()=>void choose({kind:'commit',hash:c.hash})}><code>{c.short}</code><span>{c.subject}</span><small>{c.refs}</small><small>{c.author}</small></button>)}</div></div>{snapshot.hasMore&&limit<500&&<button className="secondary-button" disabled={busy||reading} onClick={()=>{setLimit(limit+100);void reload(active,limit+100);}}>{tr('加载更多','Load more')}</button>}</div>
                {!!chosenHash && <div className="ssh-commit-files"><strong>{chosenHash.slice(0,8)}</strong>{commitFiles.map(f=><button key={f.path} disabled={busy} onClick={()=>void choose({kind:'commit',hash:chosenHash,path:f.path,oldPath:f.oldPath})}>{f.status} · {f.path}</button>)}</div>}
              </section>
            </div>
          </>}
          {output&&<pre className="ssh-output">{output}</pre>}
        </>}
      </main>
    </div>
    {pendingConfirmation && <div className="ssh-confirm-backdrop"><section className="ssh-confirm" role="alertdialog" aria-modal="true" aria-label={tr('确认远程操作','Confirm remote operation')}><h3>{tr('确认远程操作','Confirm remote operation')}</h3><pre>{pendingConfirmation.text}</pre><div className="modal-actions"><button autoFocus className="secondary-button" onClick={()=>setPendingConfirmation(undefined)}>{tr('取消','Cancel')}</button><button className="primary-button" onClick={()=>{const c=pendingConfirmation;setPendingConfirmation(undefined);if(c.id===active)void action(c.request);}}>{tr('确认','Confirm')}</button></div></section></div>}
  </div>;
}
