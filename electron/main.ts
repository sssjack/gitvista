import { SshWorkspaceService } from './ssh-workspace';
import { setBundledGit, setBundledGitPreferred } from './git-runtime';
import { maintainRuntimeCache, resourceUsage, clearRuntimeCache } from './resource-service';
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as git from './git-service';
import { DEFAULT_PREFERENCES } from '../shared/types';
import type { AppSettings, CommitFileSelection, GitAction, GitWorkingState, RepoEntry, WindowClosePrompt, WindowCloseResponse } from '../shared/types';
import { APP_THEMES, normalizeSettings, validatePreferences } from './settings-service';
import { msg, msgf, setMessageLanguage } from '../shared/messages';
import { canonicalRendererPath, createRendererUrlValidator } from './renderer-origin';
import { COMPACT_WIDTH, DesktopCompanion, HEIGHT } from './desktop-companion';
import { clearCredentials, credentialUrl, rememberCredentials, validateCredentials } from './git-credentials';
import type { DesktopCommand, GitLogResult } from '../shared/types';
import type { WorkspaceBatch, WorkspaceOverview, WorkspaceProgress, WorkspacePushPlan, WorkspaceScan } from '../shared/types';
import { discoverRepositories, hasGitMarker, scanWorkspace, workspaceDirectory, readWorkspaceDirectory, readWorkspaceFile } from './workspace-service';

/**
 * 主进程的对话框与错误信息跟随界面语言。
 * Git 服务内部保持中文错误原文，在 IPC 边界统一查表翻译，
 * 这样服务层与测试都与语言无关，也不会漏掉某条新错误。
 */
function applyLanguage(language: AppSettings['language']): void {
  setMessageLanguage(language);
}
function localized(error: unknown): Error {
  const text = error instanceof Error ? error.message : String(error);
  const failure = /^Git 操作失败（(.+)，退出码 (-?\d+)）：([\s\S]*)$/.exec(text);
  return new Error(failure ? msgf('Git 操作失败（{0}，退出码 {1}）：{2}', failure[1], failure[2], failure[3]) : msg(text));
}

let window: BrowserWindow | null = null;
let miniWindow: BrowserWindow | null = null;
let settings: AppSettings = { ...DEFAULT_PREFERENCES, repos: [] };
let settingsPath = '';
let saveQueue = Promise.resolve();
let activeOperations = 0;
let executableChangeInProgress = false;
let pendingSettingsWrites = 0;
let closePrompt: WindowClosePrompt | null = null;
let resolvingCloseChoice = false;
let companion: DesktopCompanion | undefined;
let quitting = false;
const approvedRepos = new Set<string>();
const approvedWorkspaces = new Set<string>();
const workspaceRuns = new Set<string>();
const workspaceRepositories = new Map<string, RepoEntry[]>();
const workspacePlans = new Map<string, { root: string; created: number; plans: Map<string, git.PreparedWorkspacePush> }>();
const devUrl = !app.isPackaged && process.env.GITVISTA_DEV_URL === 'http://127.0.0.1:5179' ? process.env.GITVISTA_DEV_URL : undefined;
const rendererFile = devUrl ? '' : canonicalRendererPath(path.join(__dirname, '../dist/index.html'));
const rendererUrlMatches = devUrl ? () => false : createRendererUrlValidator(rendererFile);
const miniRendererFile = devUrl ? '' : canonicalRendererPath(path.join(__dirname, '../dist/mini.html'));
const miniRendererUrlMatches = devUrl ? () => false : createRendererUrlValidator(miniRendererFile);
const repoKey = (value: string) => path.resolve(value).toLowerCase();
const readRequests = new Map<string, AbortController>();
let resourceTimer: NodeJS.Timeout | undefined;
app.commandLine.appendSwitch('disk-cache-size', String(32 * 1024 * 1024));

async function readQuery(surface: 'main' | 'mini', repo: string, query: import('../shared/types').GitQuery, requestKey?: unknown) {
  if (requestKey === undefined) return git.query(repo, query);
  if (typeof requestKey !== 'string' || !requestKey || requestKey.length > 200) throw new Error('无效的查询标识。');
  const key = `${surface}:${requestKey}`;
  readRequests.get(key)?.abort();
  if (readRequests.size >= 128 && !readRequests.has(key)) throw new Error('读取请求过多，请稍后重试。');
  const controller = new AbortController();
  readRequests.set(key, controller);
  try { return await git.query(repo, query, controller.signal); }
  finally { if (readRequests.get(key) === controller) readRequests.delete(key); }
}
function pruneSessionMetadata(): void {
  for (const [id, plan] of workspacePlans) if (Date.now() - plan.created > 600_000) workspacePlans.delete(id);
  if (activeOperations) return;
  const locations = new Set(settings.repos.map(entry => repoKey(entry.path)));
  for (const root of workspaceRepositories.keys()) if (!locations.has(root) && !workspaceRuns.has(root)) workspaceRepositories.delete(root);
  for (const root of approvedWorkspaces) if (!locations.has(root) && !workspaceRuns.has(root)) approvedWorkspaces.delete(root);
  const members = new Set([...workspaceRepositories.values()].flatMap(entries => entries.map(entry => repoKey(entry.path))));
  for (const repo of approvedRepos) if (!locations.has(repo) && !members.has(repo)) approvedRepos.delete(repo);
}

async function withOperation<T>(work: () => Promise<T>): Promise<T> {
  if (executableChangeInProgress) throw new Error('正在验证并切换 Git 程序，请稍后再执行 Git 操作。');
  activeOperations++;
  companion?.publish();
  try { return await work(); } finally { activeOperations--; companion?.publish(); }
}

function queueSettings<T>(work: () => Promise<T>): Promise<T> {
  pendingSettingsWrites++;
  const task = saveQueue.catch(() => {}).then(work).finally(() => { pendingSettingsWrites--; });
  saveQueue = task.then(() => {}, () => {});
  return task;
}
async function persist(next: AppSettings) {
  await fs.mkdir(path.dirname(settingsPath), { recursive: true });
  await fs.writeFile(`${settingsPath}.tmp`, JSON.stringify(next, null, 2), 'utf8');
  await fs.rename(`${settingsPath}.tmp`, settingsPath);
  settings = next;
  applyLanguage(next.language);
  const { repos: _repos, lastRepo: _lastRepo, ...preferences } = next;
  if (window && !window.isDestroyed()) window.webContents.send('gv:preferences:changed', preferences);
  companion?.publish();
}
function publishClosePrompt(prompt: WindowClosePrompt | null): void {
  closePrompt = prompt;
  if (window && !window.isDestroyed()) window.webContents.send('gv:window:close-prompt', prompt);
}
function openClosePrompt(kind: WindowClosePrompt['kind']): void {
  if (closePrompt || !window || window.isDestroyed()) return;
  if (!window.isVisible() || window.isMinimized()) {
    if (companion) companion.restore();
    else { window.restore(); window.show(); }
  }
  publishClosePrompt({ id: randomUUID(), kind });
}
const cannotQuit = () => activeOperations > 0 || executableChangeInProgress || pendingSettingsWrites > 0;
function showOperationCloseNotice(): void { openClosePrompt('busy'); }
function applyWindowClose(behavior: 'quit' | 'tray'): void {
  if (!window || window.isDestroyed() || quitting) return;
  if (behavior === 'quit') app.quit();
  else if (companion) companion.hide();
  else window.hide();
}
function requestWindowClose(): void {
  if (closePrompt || resolvingCloseChoice || !window || window.isDestroyed()) return;
  if (settings.closeBehavior === 'ask') openClosePrompt('choice');
  else applyWindowClose(settings.closeBehavior);
}
async function respondToWindowClose(value: unknown): Promise<void> {
  const response = value as Partial<WindowCloseResponse> | null;
  if (!response || typeof response.id !== 'string' || !['quit', 'tray', 'cancel'].includes(response.action || '') || typeof response.remember !== 'boolean') throw new Error('无效的关闭选项。');
  if (!closePrompt || response.id !== closePrompt.id) throw new Error('关闭提示已失效，请重新操作。');
  if (resolvingCloseChoice) throw new Error('正在处理关闭请求，请稍候。');
  if (response.action === 'cancel') { publishClosePrompt(null); return; }
  if (closePrompt.kind !== 'choice') throw new Error('请等待当前 Git 操作或设置保存完成后关闭窗口。');
  const behavior = response.action as 'quit' | 'tray';
  if (behavior === 'quit' && cannotQuit()) throw new Error('请等待当前 Git 操作或设置保存完成后关闭窗口。');
  resolvingCloseChoice = true;
  try {
    if (response.remember) await queueSettings(() => persist({ ...settings, closeBehavior: behavior }));
    // The operation state can change while the preference is being written.
    if (behavior === 'quit' && cannotQuit()) throw new Error('请等待当前 Git 操作或设置保存完成后关闭窗口。');
    publishClosePrompt(null);
    applyWindowClose(behavior);
  } finally { resolvingCloseChoice = false; }
}
async function registerRepo(value: string): Promise<RepoEntry> {
  const entry = await git.openRepository(value);
  await queueSettings(async () => {
    await persist({ ...settings, repos: [entry, ...settings.repos.filter(repo => repoKey(repo.path) !== repoKey(entry.path))].slice(0, 30), lastRepo: entry.path });
    approvedRepos.add(repoKey(entry.path));
  });
  void companion?.refresh();
  return entry;
}
async function registerWorkspace(value: unknown): Promise<RepoEntry> {
  const root = await workspaceDirectory(value);
  const entry: RepoEntry = { path: root, name: path.basename(root), kind: 'workspace', lastOpened: new Date().toISOString() };
  approvedWorkspaces.add(repoKey(root));
  await queueSettings(() => persist({ ...settings, repos: [entry, ...settings.repos.filter(repo => repoKey(repo.path) !== repoKey(root))].slice(0, 30), lastRepo: root }));
  void companion?.refresh();
  return entry;
}
async function openLocation(value: string): Promise<RepoEntry> {
  const root = await workspaceDirectory(value);
  if (settings.repos.some(entry => entry.kind === 'workspace' && repoKey(entry.path) === repoKey(root))) return registerWorkspace(root);
  if (await hasGitMarker(root)) {
    if (!(await git.repositoryHasCommits(root)) && (await discoverRepositories(root, true)).repositories.length) return registerWorkspace(root);
    return registerRepo(root);
  }
  return registerWorkspace(root);
}
function requireWorkspace(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !approvedWorkspaces.has(repoKey(value))) throw new Error('请先打开此多仓库工作区。');
}
async function approvedScan(root: string): Promise<WorkspaceScan> {
  requireWorkspace(root);
  const scan = await scanWorkspace(root);
  if (repoKey(scan.root) !== repoKey(root)) throw new Error('工作区路径已变化，请重新打开。');
  for (const entry of scan.repositories) approvedRepos.add(repoKey(entry.path));
  workspaceRepositories.set(repoKey(root), scan.repositories);
  return scan;
}
function workspaceTargets(scan: WorkspaceScan, requested: unknown): string[] {
  if (!Array.isArray(requested) || !requested.length || requested.length > 100 || requested.some(repo => typeof repo !== 'string')) throw new Error('请选择要处理的仓库。');
  const members = new Map(scan.repositories.map(entry => [repoKey(entry.path), entry.path]));
  return [...new Set(requested.map(repo => { const member = members.get(repoKey(repo)); if (!member) throw new Error('仓库不在当前工作区中，请重新扫描。'); return member; }))];
}
async function workspaceOverview(root: string): Promise<WorkspaceOverview> {
  const scan = await approvedScan(root);
  const repositories: WorkspaceOverview['repositories'] = [];
  for (let index = 0; index < scan.repositories.length; index += 4) {
    repositories.push(...await Promise.all(scan.repositories.slice(index, index + 4).map(async entry => {
      try { return { entry, snapshot: await git.query(entry.path, { type: 'snapshot', limit: 30 }) as import('../shared/types').GitSnapshot }; }
      catch (error) { return { entry, error: localized(error).message }; }
    })));
  }
  return { scan, repositories };
}
async function workspacePreview(root: string, requested: unknown, includeChanges: unknown): Promise<WorkspacePushPlan> {
  if (typeof includeChanges !== 'boolean') throw new Error('无效的批量推送参数。');
  const scan = await approvedScan(root);
  const repos = workspaceTargets(scan, requested);
  const result: WorkspacePushPlan = { id: randomUUID(), includeChanges, items: [] };
  const plans = new Map<string, git.PreparedWorkspacePush>();
  for (const repo of repos) {
    try {
      const plan = await git.prepareWorkspacePush(repo, includeChanges);
      // Do not automatically stage a nested repository as part of its parent.
      const nested = scan.repositories.map(entry => entry.path).filter(child => repoKey(child).startsWith(repoKey(repo) + path.sep)).map(child => path.relative(repo, child).replaceAll('\\', '/'));
      if (plan.files.some(file => nested.some(child => file.path === child || file.path.startsWith(child + '/')))) throw new Error('父仓库包含子仓库改动，请分别在单仓库中检查后提交。');
      plans.set(repoKey(repo), plan); result.items.push({ repo, preview: plan.preview, files: plan.files });
    } catch (error) { result.items.push({ repo, files: [], error: localized(error).message }); }
  }
  for (const [id, plan] of workspacePlans) if (plan.root === repoKey(root) || Date.now() - plan.created > 600_000) workspacePlans.delete(id);
  workspacePlans.set(result.id, { root: repoKey(root), created: Date.now(), plans });
  while (workspacePlans.size > 4) workspacePlans.delete(workspacePlans.keys().next().value!);
  return result;
}
async function workspaceBatch(root: string, request: WorkspaceBatch): Promise<WorkspaceProgress[]> {
  requireWorkspace(root);
  if (!request || !['fetch', 'pull', 'push'].includes(request.operation)) throw new Error('无效的批量操作。');
  const key = repoKey(root);
  if (workspaceRuns.has(key)) throw new Error('此工作区已有批量操作正在执行。');
  workspaceRuns.add(key);
  try {
    const repos = workspaceTargets(await approvedScan(root), request.repos);
    const plan = request.operation === 'push' && typeof request.planId === 'string' ? workspacePlans.get(request.planId) : undefined;
    if (request.operation === 'push') {
      if (!plan || plan.root !== key || Date.now() - plan.created > 600_000 || repos.some(repo => !plan.plans.has(repoKey(repo)))) throw new Error('推送预览已失效，请重新生成预览。');
      if (repos.some(repo => plan.plans.get(repoKey(repo))!.files.length) && (typeof request.message !== 'string' || !request.message.trim() || request.message.length > 50_000)) throw new Error('请填写本次批量提交的说明。');
      workspacePlans.delete(request.planId!);
    }
    const results: WorkspaceProgress[] = [];
    for (const repo of repos) {
      const base = { root, repo, operation: request.operation };
      window?.webContents.send('gv:workspace:progress', { ...base, status: 'running', output: '' });
      let progress: WorkspaceProgress;
      try {
        requireRepo(repo);
        if (request.operation === 'push') {
          const result = await git.applyWorkspacePush(plan!.plans.get(repoKey(repo))!, request.message);
          progress = { ...base, status: result.skipped ? 'skipped' : 'success', output: msg(result.output).slice(-32_000), commitHash: result.commitHash };
        } else {
          const result = await git.action(repo, { type: request.operation, ...(request.operation === 'pull' ? { mode: settings.pullStrategy } : {}) });
          progress = { ...base, status: 'success', output: msg(result.output).slice(-32_000) };
        }
      } catch (error) { progress = { ...base, status: 'failed', output: localized(error).message.slice(-32_000), commitHash: (error as Error & { commitHash?: string }).commitHash }; }
      results.push(progress); window?.webContents.send('gv:workspace:progress', progress);
    }
    return results;
  } finally { workspaceRuns.delete(key); void companion?.refresh(); }
}
function requireRepo(repo: unknown): asserts repo is string {
  if (typeof repo !== 'string' || !approvedRepos.has(repoKey(repo))) throw new Error('请先通过“打开仓库”选择此仓库。');
}
async function chooseDirectory(title: string): Promise<string | null> {
  const result = await dialog.showOpenDialog(window!, { title, properties: ['openDirectory', 'createDirectory'] });
  return result.canceled ? null : result.filePaths[0] || null;
}
const dangerousActions: Partial<Record<GitAction['type'], string>> = {
  discard: '丢弃所选文件的未暂存修改？这些修改无法通过 Git 找回。',
  reset: '重置当前分支？soft 保留暂存，mixed 取消暂存，hard 会丢弃已跟踪文件的未提交修改。',
  branchDelete: '删除所选本地分支？强制删除可能使尚未合并的提交失去分支引用。',
  tagDelete: '删除所选本地标签？',
  stashDrop: '删除这条储藏记录？尚未恢复的修改可能无法找回。',
  remoteRemove: '移除此远程配置及其远程跟踪引用？',
  worktreeRemove: '移除所选工作树？Git 将检查未提交修改。',
  rebase: '执行变基？此操作会改写当前分支的提交历史。',
  abort: '中止当前 Git 操作，并恢复该操作开始前的状态？',
  skip: '跳过当前提交？本次集成不会应用此提交的修改。',
  saveFile: '用编辑器中的内容覆盖此工作区文件？',
  resolve: '用所选冲突版本替换工作区文件？请确认保留的是你需要的内容。',
  revertFile: '撤销所选历史提交对该文件的改动？将反向应用到工作区（合并提交相对首个父提交），不会自动暂存或提交；重命名会同时处理新旧路径。',
  writeCommitGraph: '生成 Git 原生提交图和路径查询索引？此操作会写入仓库的 Git 元数据，大型仓库可能需要较长时间。这不等同于 IDEA 专用索引。',
};
function actionSummary(action: GitAction) {
  return [
    action.ref && msgf('引用：{0}', action.ref), action.name && msgf('名称：{0}', action.name), action.mode && msgf('模式：{0}', action.mode),
    action.paths?.length && msgf('文件：{0}', action.paths.join('、')), action.path && msgf('路径：{0}', action.path),
  ].filter(Boolean).join('\n');
}
function trustedSender(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent, allowMini = false) {
  const target = event.sender === window?.webContents ? window : allowMini && event.sender === miniWindow?.webContents ? miniWindow : null;
  if (!target || event.senderFrame !== target.webContents.mainFrame) throw new Error('拒绝来自其他窗口的请求。');
  const url = event.senderFrame?.url || '';
  const valid = target === miniWindow
    ? (devUrl ? url === `${devUrl}/mini.html` : miniRendererUrlMatches(url))
    : (devUrl ? url.startsWith(`${devUrl}/`) : rendererUrlMatches(url));
  if (!valid) throw new Error('无效的应用页面。');
}
function handle(channel: string, fn: (...args: any[]) => unknown) {
  ipcMain.handle(channel, async (event, ...args) => {
    trustedSender(event, channel === 'gv:desktop:state' || channel === 'gv:desktop:command' || channel.startsWith('gv:mini:'));
    // 服务层与校验层都写中文原文；在这里统一翻译，渲染进程永远拿到当前语言的文本。
    try { return await fn(...args); }
    catch (error) { throw localized(error); }
  });
}
const sshWorkspaces = new SshWorkspaceService();
function installHandlers() {
  handle('gv:ssh:connect', config => withOperation(() => sshWorkspaces.connect(config)));
  handle('gv:ssh:list', () => sshWorkspaces.list());
  handle('gv:ssh:disconnect', id => sshWorkspaces.disconnect(id));
  handle('gv:ssh:snapshot', (id, limit) => withOperation(() => sshWorkspaces.snapshot(id, limit)));
  handle('gv:ssh:files', (id, hash) => withOperation(() => sshWorkspaces.commitFiles(id, hash)));
  handle('gv:ssh:diff', (id, request) => withOperation(() => sshWorkspaces.diff(id, request)));
  handle('gv:ssh:action', (id, request) => withOperation(() => sshWorkspaces.action(id, request)));
  handle('gv:resources', resourceUsage);
  handle('gv:resources:clear', clearRuntimeCache);
  ipcMain.on('gv:query:cancel', (event, requestKey) => {
    try {
      trustedSender(event, true);
      if (typeof requestKey !== 'string' || requestKey.length > 200) return;
      readRequests.get(`${event.sender === miniWindow?.webContents ? 'mini' : 'main'}:${requestKey}`)?.abort();
    } catch { /* Ignore messages from a window that is closing or untrusted. */ }
  });
  handle('gv:window:close-prompt', () => closePrompt);
  handle('gv:window:close-response', respondToWindowClose);
  const requireMiniRepo = (repo: unknown) => {
    requireRepo(repo);
    const current = settings.lastRepo;
    if (!current || (repoKey(repo) !== repoKey(current) && !workspaceRepositories.get(repoKey(current))?.some(entry => repoKey(entry.path) === repoKey(repo)))) throw new Error('仓库已切换，请重新打开迷你面板。');
  };
  handle('gv:mini:repositories', async context => {
    if (typeof context !== 'string' || !settings.lastRepo || repoKey(context) !== repoKey(settings.lastRepo)) throw new Error('仓库已切换，请重新打开迷你面板。');
    if (approvedWorkspaces.has(repoKey(context))) return (await approvedScan(context)).repositories;
    requireRepo(context);
    return [{ path: context, name: path.basename(context), lastOpened: '' }];
  });
  handle('gv:mini:query', async (repo, query, requestKey) => {
    requireMiniRepo(repo);
    if (!query || !['status', 'pushPreview', 'diff', 'commitFiles'].includes(query.type)) throw new Error('不支持的 Git 查询。');
    return readQuery('mini', repo, query, requestKey);
  });
  handle('gv:mini:action', async (repo, request) => {
    requireMiniRepo(repo);
    if (activeOperations || companion?.state().busy) throw new Error('Git 操作正在执行，请稍后重试。');
    let action: GitAction;
    if (request?.type === 'commit') {
      if (!Array.isArray(request.commitFiles) || !request.commitFiles.length) throw new Error('请选择文件。');
      if (request.commitFiles.length > 10_000 || request.commitFiles.some((file: unknown) => {
        const selected = file as Partial<CommitFileSelection> | null;
        return !selected || typeof selected.path !== 'string' || !selected.path || !['index', 'workingTree'].includes(selected.source || '');
      })) throw new Error('提交文件来源不正确。');
      if (typeof request.message !== 'string' || !request.message.trim() || request.message.length > 50_000 || request.message.includes('\0')) throw new Error('提交说明为空或格式不正确。');
      action = { type: 'commit', commitFiles: request.commitFiles.map((file: CommitFileSelection) => ({ path: file.path, source: file.source })), message: request.message };
    } else if (request?.type === 'push') {
      if (![request.expectedHead, request.expectedIndexTree].every(value => typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value)) || ![request.remote, request.ref, request.name].every(value => typeof value === 'string' && value.length > 0) || typeof request.commitStaged !== 'boolean') throw new Error('请先重新生成推送预览。');
      action = { type: 'push', expectedHead: request.expectedHead, expectedIndexTree: request.expectedIndexTree, remote: request.remote, ref: request.ref, name: request.name, commitStaged: request.commitStaged, message: request.message };
    } else throw new Error('无效的 Git 操作。');
    try {
      return await withOperation(async () => {
        if (action.type === 'commit') {
          const current = await git.query(repo, { type: 'status' }) as GitWorkingState;
          if (current.operation) throw new Error('请先完成当前仓库中的 Git 操作。');
          if (current.files.some(file => file.conflict)) throw new Error('仓库中仍有冲突，请先解决冲突。');
          if (action.commitFiles!.some(selected => !current.files.some(file => file.path === selected.path && (selected.source === 'index' ? file.staged : file.unstaged)))) throw new Error('待提交内容已变化，请重新审阅后提交。');
        }
        return git.action(repo, action);
      });
    }
    finally { void companion?.refresh(); window?.webContents.send('gv:repository:refresh'); }
  });
  handle('gv:desktop:state', () => companion?.state());
  handle('gv:desktop:command', (command: DesktopCommand) => companion?.command(command));
  handle('gv:directory', () => chooseDirectory(msg('选择克隆到的父目录')));
  handle('gv:credentials', async (repo, remote, value) => {
    requireRepo(repo);
    const credentials = value === null ? null : validateCredentials(value);
    const urls = (await git.credentialRemoteUrls(repo, remote)).map(credentialUrl);
    for (const url of urls) rememberCredentials(url, credentials);
  });
  handle('gv:settings', () => settings);
  handle('gv:theme', async theme => {
    if (!APP_THEMES.includes(theme)) throw new Error('不支持的主题。');
    await queueSettings(() => persist({ ...settings, theme }));
  });
  handle('gv:preferences', async value => {
    const preferences = validatePreferences(value);
    return queueSettings(async () => {
      const changingExecutable = preferences.gitPath !== settings.gitPath;
      if (changingExecutable && activeOperations > 0) throw new Error('Git 操作正在执行，请等待完成后再更换 Git 程序。');
      if (changingExecutable) executableChangeInProgress = true;
      try {
        if (changingExecutable) await git.testGitExecutable(preferences.gitPath);
        await persist({ ...settings, ...preferences });
        await git.configureGitExecutable(preferences.gitPath);
        return settings;
      } finally { if (changingExecutable) executableChangeInProgress = false; }
    });
  });
  handle('gv:git:browse', async () => {
    const result = await dialog.showOpenDialog(window!, {
      title: msg('选择 Git 程序'), properties: ['openFile'],
      ...(process.platform === 'win32' ? { filters: [{ name: msg('Git 程序（git.exe）'), extensions: ['exe'] }] } : {}),
    });
    return result.canceled ? null : result.filePaths[0] || null;
  });
  handle('gv:git:test', async value => git.testGitExecutable(value));
  handle('gv:identity:get', async repo => {
    requireRepo(repo);
    return git.getGitIdentity(repo);
  });
  handle('gv:identity:set', async (repo, value) => {
    requireRepo(repo);
    const identity = git.validateIdentityUpdate(value);
    if (identity.scope === 'global') {
      const result = await dialog.showMessageBox(window!, {
        type: 'warning',
        title: msg('修改 Git 全局提交身份'), message: msg('保存为当前 Windows 用户的 Git 全局提交身份？'),
        detail: msgf('此设置会影响所有未单独覆盖身份的仓库。\n姓名：{0}\n邮箱：{1}',
          identity.name || msg('清除全局姓名，继承其他 Git 配置'),
          identity.email || msg('清除全局邮箱，继承其他 Git 配置')),
        buttons: [msg('取消'), msg('保存全局身份')], defaultId: 0, cancelId: 0, noLink: true,
      });
      if (result.response !== 1) throw new Error('已取消修改全局提交身份。');
    }
    requireRepo(repo);
    return withOperation(() => git.setGitIdentity(repo, identity));
  });
  handle('gv:open', async (value, singleRepository) => {
    const target = typeof value === 'string' && value.trim() ? value : await chooseDirectory(msg('打开 Git 仓库'));
    if (!target) return null;
    if (singleRepository === true) { requireRepo(target); return registerRepo(target); }
    return withOperation(() => openLocation(target));
  });
  handle('gv:workspace:open', async value => {
    const target = typeof value === 'string' && value.trim() ? value : await chooseDirectory(msg('打开多仓库工作区'));
    return target ? registerWorkspace(target) : null;
  });
  handle('gv:workspace:overview', root => withOperation(() => workspaceOverview(root)));
  handle('gv:workspace:directory', (root, relative) => { requireWorkspace(root); return readWorkspaceDirectory(root, relative); });
  handle('gv:workspace:file', (root, relative) => { requireWorkspace(root); return readWorkspaceFile(root, relative); });
  handle('gv:workspace:preview', (root, repos, includeChanges) => withOperation(() => workspacePreview(root, repos, includeChanges)));
  handle('gv:workspace:batch', (root, request) => withOperation(() => workspaceBatch(root, request)));
  handle('gv:forget', async repo => {
    if (typeof repo !== 'string' || (!approvedRepos.has(repoKey(repo)) && !approvedWorkspaces.has(repoKey(repo)))) throw new Error('请先打开此多仓库工作区。');
    await queueSettings(async () => {
      const repos = settings.repos.filter(item => repoKey(item.path) !== repoKey(repo));
      const lastRepo = settings.lastRepo && repoKey(settings.lastRepo) === repoKey(repo) ? repos[0]?.path : settings.lastRepo;
      await persist({ ...settings, repos, lastRepo });
      approvedRepos.delete(repoKey(repo));
      approvedWorkspaces.delete(repoKey(repo)); workspaceRepositories.delete(repoKey(repo));
    });
    void companion?.refresh();
  });
  handle('gv:clone', async (url, parent, name, credentials) => {
    if (typeof url !== 'string' || !url.trim()) throw new Error('请输入远程仓库地址。');
    const destination = typeof parent === 'string' && parent ? parent : await chooseDirectory(msg('选择克隆到的父目录'));
    if (!destination) return null;
    const entry = await withOperation(() => git.cloneRepository(url, destination, name, credentials));
    if (credentials) rememberCredentials(url, credentials);
    return registerRepo(entry.path);
  });
  handle('gv:init', async value => {
    const target = typeof value === 'string' && value ? value : await chooseDirectory('选择要初始化的目录');
    if (!target) return null;
    const confirmation = await dialog.showMessageBox(window!, { type: 'question', title: msg('初始化 Git 仓库'), message: msg('在此目录创建 Git 仓库？'), detail: target, buttons: [msg('取消'), msg('初始化')], defaultId: 0, cancelId: 0 });
    if (confirmation.response !== 1) return null;
    const entry = await withOperation(() => git.initRepository(target));
    return registerRepo(entry.path);
  });
  handle('gv:query', async (repo, query, requestKey) => { requireRepo(repo); return readQuery('main', repo, query, requestKey); });
  handle('gv:action', async (repo, action: GitAction) => {
    requireRepo(repo);
    if (!action || typeof action.type !== 'string') throw new Error('无效的 Git 操作。');
    if (action.type === 'pull' && !action.mode && action.rebase === undefined) action = { ...action, mode: settings.pullStrategy };
    const prompt = action.type === 'push' && action.force ? '使用 force-with-lease 推送？远端历史可能被替换。' : action.type === 'commit' && action.amend ? '修改上一条提交？这会产生新的提交哈希。' : dangerousActions[action.type];
    if (prompt) {
      const confirmed = await dialog.showMessageBox(window!, { type: 'warning', title: msg('确认 Git 操作'), message: msg(prompt), detail: `${msg('仓库')}：${repo}\n${actionSummary(action)}`, buttons: [msg('取消'), msg('确认执行')], defaultId: 0, cancelId: 0, noLink: true });
      if (confirmed.response !== 1) throw new Error('已取消操作。');
    }
    try { return await withOperation(() => git.action(repo, action)); }
    finally { void companion?.refresh(); }
  });
  handle('gv:export', async (repo, ref) => {
    requireRepo(repo);
    const content = await git.exportPatch(repo, ref);
    const result = await dialog.showSaveDialog(window!, { title: msg('导出补丁'), defaultPath: path.join(app.getPath('documents'), `gitvista-${Date.now()}.patch`), filters: [{ name: msg('Git 补丁'), extensions: ['patch', 'diff'] }] });
    if (result.canceled || !result.filePath) return null;
    await fs.writeFile(result.filePath, content, 'utf8');
    return result.filePath;
  });
  handle('gv:reveal', async (repo, relative) => {
    requireRepo(repo);
    if (!relative) { const result = await shell.openPath(repo); if (result) throw new Error(result); return; }
    if (typeof relative !== 'string') throw new Error('无效文件路径。');
    const destination = path.resolve(repo, relative);
    const realRepo = await fs.realpath(repo);
    const realDestination = await fs.realpath(destination);
    const relation = path.relative(realRepo, realDestination);
    if (relation.startsWith('..') || path.isAbsolute(relation) || relation.split(path.sep).includes('.git')) throw new Error('只能打开仓库内部文件。');
    shell.showItemInFolder(realDestination);
  });
  ipcMain.on('gv:window', (event, action) => {
    trustedSender(event);
    if (action === 'minimize') window?.minimize();
    if (action === 'maximize') window?.isMaximized() ? window.unmaximize() : window?.maximize();
    if (action === 'close') window?.close();
  });
}
async function createWindow() {
  window = new BrowserWindow({
    width: 1560, height: 1000, minWidth: 1120, minHeight: 740,
    title: 'GitVista', backgroundColor: '#16181d', frame: false, icon: path.join(__dirname, '../assets/icon.png'),
    show: process.env.GITVISTA_TEST !== '1',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  window.on('close', event => {
    if (!quitting) { event.preventDefault(); void requestWindowClose(); return; }
    if (activeOperations === 0 && !executableChangeInProgress && pendingSettingsWrites === 0) return;
    event.preventDefault();
    quitting = false;
    showOperationCloseNotice();
  });
  window.on('closed', () => { window = null; });
  if (devUrl) await window.loadURL(devUrl); else await window.loadFile(rendererFile);
}
function createMiniWindow(): BrowserWindow {
  miniWindow = new BrowserWindow({
    width: COMPACT_WIDTH, height: HEIGHT, frame: false, transparent: true, backgroundColor: '#00000000',
    thickFrame: false, hasShadow: false, resizable: false, maximizable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, title: 'GitVista Mini',
    webPreferences: { preload: path.join(__dirname, 'mini-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false },
  });
  miniWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  miniWindow.webContents.on('will-navigate', event => event.preventDefault());
  miniWindow.on('close', event => { if (!quitting) { event.preventDefault(); companion?.hide(); } });
  miniWindow.on('closed', () => { miniWindow = null; });
  const loading = devUrl ? miniWindow.loadURL(`${devUrl}/mini.html`) : miniWindow.loadFile(miniRendererFile);
  void loading.catch(error => console.error('迷你窗口加载失败：', String(error)));
  return miniWindow;
}
if (process.env.GITVISTA_USER_DATA && !app.isPackaged) app.setPath('userData', path.resolve(process.env.GITVISTA_USER_DATA));
const hasLock = app.requestSingleInstanceLock();
if (!hasLock) app.quit();
else {
  app.on('second-instance', () => { companion?.restore(); });
  app.on('before-quit', event => {
    if (activeOperations || pendingSettingsWrites || executableChangeInProgress) {
      event.preventDefault(); quitting = false;
      showOperationCloseNotice();
      return;
    }
    quitting = true;
  });
  app.on('will-quit', () => { companion?.dispose(); clearCredentials(); clearInterval(resourceTimer); for (const controller of readRequests.values()) controller.abort(); readRequests.clear(); git.cancelReadQueries(); });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
    ]) : null);
    await maintainRuntimeCache().catch(error => console.warn('缓存维护已跳过：', String(error)));
    resourceTimer = setInterval(() => { pruneSessionMetadata(); void resourceUsage().catch(() => {}); }, 10 * 60_000);
    resourceTimer.unref();
    settingsPath = path.join(app.getPath('userData'), 'settings.json');
    try {
      const loaded = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
      settings = normalizeSettings(loaded);
    } catch { /* 首次运行使用默认设置。 */ }
    // 在读取设置之后立即同步语言，之后的对话框与错误信息才有正确的语言。
    applyLanguage(settings.language);
    setBundledGit(app.isPackaged ? path.join(process.resourcesPath, 'git') : path.join(__dirname, '../vendor/mingit'));
    // 开发态优先使用系统 Git，打包后优先使用内置 Git，避免本机已装的 Git 版本差异影响调试。
    setBundledGitPreferred(app.isPackaged);
    await git.configureGitExecutable(settings.gitPath);
    for (const repo of settings.repos) (repo.kind === 'workspace' ? approvedWorkspaces : approvedRepos).add(repoKey(repo.path));
    const repoArgument = process.argv.find(value => value.startsWith('--repo='));
    if (repoArgument) { try { await openLocation(repoArgument.slice(7)); } catch (error) { console.error('打开启动仓库失败：', (error as Error).message); } }
    else if (settings.lastRepo) { try { await openLocation(settings.lastRepo); } catch { /* Keep a missing recent location visible for the user to reopen. */ } }
    installHandlers();
    await createWindow();
    companion = new DesktopCompanion(window!, createMiniWindow, {
      settings: () => settings, busy: () => activeOperations > 0 || pendingSettingsWrites > 0 || executableChangeInProgress,
      log: async repo => {
        try {
          if (approvedWorkspaces.has(repoKey(repo))) {
            const entries = workspaceRepositories.get(repoKey(repo)) || (await approvedScan(repo)).repositories;
            const commits: GitLogResult['commits'] = [];
            for (let index = 0; index < entries.length; index += 4) {
              const results = await Promise.allSettled(entries.slice(index, index + 4).map(async entry => {
                const result = await git.query(entry.path, { type: 'log', log: { branch: 'HEAD', limit: 5 } }) as GitLogResult;
                return result.commits.map(commit => ({ ...commit, subject: `[${path.relative(repo, entry.path) || entry.name}] ${commit.subject}` }));
              }));
              for (const result of results) if (result.status === 'fulfilled') commits.push(...result.value);
            }
            return { commits: commits.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 5), hasMore: false, nextSkip: 5 };
          }
          requireRepo(repo); return await git.query(repo, { type: 'log', log: { branch: 'HEAD', limit: 5 } }) as GitLogResult;
        } catch (error) { throw localized(error); }
      },
      pull: async repo => {
        try {
          if (approvedWorkspaces.has(repoKey(repo))) return await withOperation(async () => {
            const scan = await approvedScan(repo);
            const results = await workspaceBatch(repo, { operation: 'pull', repos: scan.repositories.map(entry => entry.path) });
            const failed = results.filter(result => result.status === 'failed');
            if (failed.length) throw new Error(failed.map(result => `${path.basename(result.repo)}: ${result.output}`).join('\n'));
            return results;
          });
          requireRepo(repo); return await withOperation(() => git.action(repo, { type: 'pull', mode: settings.pullStrategy }));
        } catch (error) { throw localized(error); }
      },
      quit: () => app.quit(),
    });
    app.on('activate', () => { if (!window) void createWindow(); else companion?.restore(); });
  }).catch(error => { dialog.showErrorBox(msg('GitVista 无法启动'), String(error)); app.quit(); });
  app.on('window-all-closed', () => { app.quit(); });
}
