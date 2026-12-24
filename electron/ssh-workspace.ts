import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { parseBranches, parseCommits, parseNameChanges, parseStatus, COMMIT_FORMAT } from './git-parse';
import type { SshWorkspaceConfig, SshWorkspace, SshSnapshot, SshAction, SshDiffRequest, DiffResult, GitCommitFile } from '../shared/types';

const LIMIT = 8 * 1024 * 1024;
const MAX_QUEUED = 48;
const MAX_SESSIONS = 24;
type Runner = (argv: string[], input?: string, timeout?: number) => Promise<{ stdout: string; stderr: string; code: number }>;
const text = (value: unknown, label: string, max = 4096) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value)) throw new Error('Invalid ' + label);
  return value;
};
const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
const ref = (value: unknown) => {
  const v = text(value, 'Git reference', 512);
  if (v.startsWith('-') || /[:~^?*\[\\\s]/.test(v) || v.includes('..') || v.includes('@{')) throw new Error('Invalid Git reference');
  return v;
};
const file = (value: unknown) => {
  const v = text(value, 'file path');
  if (v.startsWith('/') || v.split('/').some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')) throw new Error('Invalid repository file path');
  return v;
};

export function validateSshConfig(value: unknown): SshWorkspaceConfig {
  if (!value || typeof value !== 'object') throw new Error('Invalid SSH workspace');
  const c = value as Record<string, unknown>;
  const host = text(c.host, 'SSH host', 255);
  // Native OpenSSH interprets a leading dash as an option and expands % tokens.
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(host)) throw new Error('Invalid SSH host or config alias');
  const user = c.user ? text(c.user, 'SSH user', 128) : '';
  if (user && !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(user)) throw new Error('Invalid SSH user');
  const port = c.port === undefined || c.port === null || c.port === '' ? undefined : Number(c.port);
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error('Invalid SSH port');
  const directory = text(c.directory, 'remote directory');
  if (!directory.startsWith('/') || directory.split('/').includes('..') || posix.normalize(directory) === '/') throw new Error('Use an absolute remote project directory, not / or a parent traversal');
  const identityFile = c.identityFile ? text(c.identityFile, 'identity file') : '';
  if (identityFile && /[%]/.test(identityFile)) throw new Error('SSH identity path may not contain interpolation tokens');
  return { host, user, port, directory: posix.normalize(directory), identityFile };
}

export function sshArguments(c: SshWorkspaceConfig, command: string): string[] {
  return ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=12',
    '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=2', '-o', 'ClearAllForwardings=yes',
    '-o', 'ForwardAgent=no', '-o', 'PermitLocalCommand=no', '-o', 'RequestTTY=no',
    ...(c.user ? ['-l', c.user] : []), ...(c.port ? ['-p', String(c.port)] : []),
    ...(c.identityFile ? ['-i', c.identityFile, '-o', 'IdentitiesOnly=yes'] : []), '--', c.host, command];
}

function nativeRunner(argv: string[], input?: string, timeout = 45_000): ReturnType<Runner> {
  return new Promise((resolve, reject) => {
    const child = spawn('ssh', argv, { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [], err: Buffer[] = [];
    let size = 0, failure: Error | undefined;
    const stop = (message: string) => { if (!failure) { failure = new Error(message); child.kill(); } };
    const timer = setTimeout(() => stop('SSH timed out. The remote operation may still be running; reconnect and inspect before retrying.'), timeout);
    const collect = (target: Buffer[]) => (chunk: Buffer) => {
      size += chunk.length;
      if (size > LIMIT) stop('SSH output exceeded the safety limit. Narrow the query.');
      else if (!failure) target.push(chunk);
    };
    child.stdout.on('data', collect(out)); child.stderr.on('data', collect(err));
    child.stdin.on('error', () => {});
    child.on('error', error => { clearTimeout(timer); reject(new Error('Cannot start OpenSSH: ' + error.message)); });
    child.on('close', code => {
      clearTimeout(timer);
      if (failure) reject(failure);
      else resolve({ stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), code: code ?? -1 });
    });
    child.stdin.end(input);
  });
}

const GLOBAL = ['--no-pager', '--literal-pathspecs', '-c', 'color.ui=false', '-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', '-c', 'credential.interactive=false'];
const env = 'LC_ALL=C LANG=C GIT_TERMINAL_PROMPT=0 GIT_OPTIONAL_LOCKS=0 GCM_INTERACTIVE=Never GIT_EDITOR=true GIT_SEQUENCE_EDITOR=true GIT_SSH_COMMAND="ssh -o BatchMode=yes"';
const redact = (s: string) => s.replace(/(https?:\/\/)[^\s/@]+@/gi, '$1***@');
const safeError = (s: string) => redact(s).replace(/\x1b\[[0-9;]*m/g, '').trim().slice(0, 6000);

// All renderer operations are typed, allowlisted, and scoped to a session opened by the main process.
// No arbitrary remote command is exposed through IPC.
export class SshWorkspaceService {
  private sessions = new Map<string, SshWorkspace>();
  private queues = new Map<string, Promise<unknown>>();
  private opening = 0;
  private queued = 0;
  constructor(private runner: Runner = nativeRunner) {}
  private get(id: unknown): SshWorkspace {
    if (typeof id !== 'string' || !this.sessions.has(id)) throw new Error('SSH workspace is not connected');
    return this.sessions.get(id)!;
  }
  private async exec(c: SshWorkspaceConfig, command: string, allow: number[] = [], timeout?: number) {
    const result = await this.runner(sshArguments(c, command), undefined, timeout);
    if (result.code !== 0 && !allow.includes(result.code)) {
      const detail = safeError(result.stderr || result.stdout);
      if (result.code === 255) throw new Error('SSH connection failed. Verify the host key in your terminal, credentials, and network. ' + detail);
      throw new Error('Remote Git failed (' + result.code + '): ' + detail);
    }
    return { ...result, stderr: redact(result.stderr) };
  }
  private git(c: SshWorkspaceConfig, args: string[], allow: number[] = [], timeout?: number) {
    return this.exec(c, 'cd ' + quote(c.directory) + ' && ' + env + ' git ' + [...GLOBAL, ...args].map(quote).join(' '), allow, timeout);
  }
  private serialize<T>(id: string, work: (c: SshWorkspaceConfig) => Promise<T>): Promise<T> {
    const session = this.get(id);
    if (this.queued >= MAX_QUEUED) return Promise.reject(new Error('Too many pending SSH operations'));
    this.queued++;
    const key = JSON.stringify(session.config);
    const previous = this.queues.get(key) || Promise.resolve();
    const next = previous.then(async () => {
      if (!this.sessions.has(id)) throw new Error('SSH workspace is disconnected');
      const currentRoot = (await this.git(session.config, ['rev-parse', '--show-toplevel'])).stdout.trimEnd();
      if (currentRoot !== session.config.directory) throw new Error('Remote repository root changed. Reconnect before continuing.');
      return work(session.config);
    }).finally(() => { this.queued--; });
    const tail = next.catch(() => {});
    this.queues.set(key, tail);
    void tail.finally(() => { if (this.queues.get(key) === tail) this.queues.delete(key); });
    return next;
  }
  async connect(value: unknown): Promise<SshWorkspace> {
    if (this.sessions.size + this.opening >= MAX_SESSIONS) throw new Error('Too many SSH workspaces; disconnect one first.');
    this.opening++;
    try {
      const config = validateSshConfig(value);
      const root = (await this.git(config, ['rev-parse', '--show-toplevel'])).stdout.trimEnd();
      if (!root.startsWith('/') || root === '/' || /[\x00-\x1f\x7f]/.test(root)) throw new Error('Remote path is not a valid Git working tree');
      config.directory = posix.normalize(root);
      const existing = [...this.sessions.values()].find(s => JSON.stringify(s.config) === JSON.stringify(config));
      if (existing) return existing;
      const session = { id: randomUUID(), config, name: posix.basename(root) };
      this.sessions.set(session.id, session);
      return session;
    } finally { this.opening--; }
  }
  list(): SshWorkspace[] { return [...this.sessions.values()]; }
  disconnect(id: unknown): void { const session = this.get(id); this.sessions.delete(session.id); }
  private async operation(c: SshWorkspaceConfig): Promise<string> {
    const markers = [['rebase-merge', 'rebase'], ['rebase-apply', 'rebase'], ['MERGE_HEAD', 'merge'], ['CHERRY_PICK_HEAD', 'cherry-pick'], ['REVERT_HEAD', 'revert']];
    const command = 'cd ' + quote(c.directory) + ' || exit $?; ' + markers.map(([marker, op]) =>
      'if test -e "$(git rev-parse --git-path ' + quote(marker) + ')"; then printf %s ' + quote(op) + '; exit 0; fi').join('; ');
    return (await this.exec(c, command)).stdout.trim();
  }
  snapshot(id: string, limit = 100): Promise<SshSnapshot> {
    return this.serialize(id, async c => {
      const max = Math.max(1, Math.min(500, Number.isFinite(limit) ? Math.floor(limit) : 100));
      const status = parseStatus((await this.git(c, ['status', '--porcelain=v1', '-z', '--branch', '--untracked-files=all'])).stdout);
      const branches = parseBranches((await this.git(c, ['for-each-ref', '--format=%(refname)%00%(HEAD)%00%(upstream:short)%00%(objectname)%00%(subject)%00%(symref)', 'refs/heads', 'refs/remotes'])).stdout);
      const hasHead = (await this.git(c, ['rev-parse', '--verify', '--quiet', 'HEAD'], [1, 128])).code === 0;
      const commits = parseCommits((await this.git(c, ['log', '--topo-order', '--all', ...(hasHead ? ['HEAD'] : []), '--max-count=' + (max + 1), '--format=' + COMMIT_FORMAT, '--'])).stdout);
      const remotes = (await this.git(c, ['remote'])).stdout.split('\n').filter(Boolean);
      const operation = await this.operation(c);
      const head = hasHead ? await this.commitRef(c, 'HEAD') : '';
      const index = status.files.some(f => f.conflict) ? undefined : (await this.git(c, ['write-tree'])).stdout.trim();
      return { ...status, branches, commits: commits.slice(0, max), hasMore: commits.length > max, remotes, operation, head, index };
    });
  }
  commitFiles(id: string, hash: string): Promise<GitCommitFile[]> {
    return this.serialize(id, async c => {
      const commit = await this.commitRef(c, hash);
      const raw = await this.git(c, ['diff-tree', '--root', '--first-parent', '-m', '--no-commit-id', '-r', '-M', '--name-status', '-z', commit]);
      return parseNameChanges(raw.stdout);
    });
  }
  diff(id: string, request: SshDiffRequest): Promise<DiffResult> {
    return this.serialize(id, async c => {
      if (!request || !['working', 'staged', 'commit'].includes(request.kind)) throw new Error('Invalid diff request');
      const p = file(request.path);
      const paths = [p, ...(request.oldPath ? [file(request.oldPath)] : [])];
      let result;
      const flags = ['--no-ext-diff', '--no-textconv', '--binary'];
      if (request.kind === 'commit') result = await this.git(c, ['show', '--format=', '--first-parent', '--diff-merges=first-parent', ...flags, await this.commitRef(c, request.hash), '--', ...paths]);
      else if (request.kind === 'staged') result = await this.git(c, ['diff', '--cached', ...flags, '--', ...paths]);
      else {
        const status = parseStatus((await this.git(c, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', p])).stdout);
        result = status.files.some(f => f.index === '?' && f.path === p) ? await this.git(c, ['diff', '--no-index', ...flags, '--', '/dev/null', p], [1]) : await this.git(c, ['diff', ...flags, '--', ...paths]);
      }
      const binary = /Binary files .* differ|GIT binary patch/.test(result.stdout);
      const truncated = Buffer.byteLength(result.stdout) > 2 * 1024 * 1024;
      return { text: truncated ? result.stdout.slice(0, 1024 * 1024) + '\n[Diff truncated]' : result.stdout, binary, truncated };
    });
  }
  private async commitRef(c: SshWorkspaceConfig, value: unknown) {
    const r = text(value, 'revision', 512);
    if (r.startsWith('-') || r.includes(':')) throw new Error('Invalid revision');
    const hash = (await this.git(c, ['rev-parse', '--verify', '--end-of-options', r + '^{commit}'])).stdout.trim();
    if (!/^[0-9a-f]{40,64}$/.test(hash)) throw new Error('Invalid resolved commit');
    return hash;
  }
  private async branch(c: SshWorkspaceConfig, value: unknown) {
    const name = ref(value);
    await this.git(c, ['check-ref-format', '--branch', name]);
    return name;
  }
  action(id: string, request: SshAction): Promise<{ output: string }> {
    return this.serialize(id, async c => {
      if (!request || typeof request !== 'object') throw new Error('Invalid SSH operation');
      const op = request.type;
      const paths = () => {
        if (!Array.isArray(request.paths) || !request.paths.length || request.paths.length > 100) throw new Error('Select 1–100 repository files');
        return [...new Set(request.paths.map(file))];
      };
      const revision = () => this.commitRef(c, request.ref);
      let args: string[];
      switch (op) {
        case 'stage': {
          const selected = paths();
          const status = parseStatus((await this.git(c, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])).stdout);
          const allowed = new Set(status.files.filter(f => f.unstaged && !f.conflict).flatMap(f => [f.path, ...(f.oldPath ? [f.oldPath] : [])]));
          if (selected.some(p => !allowed.has(p))) throw new Error('Select only current unstaged file paths');
          args = ['add', '--all', '--', ...selected]; break;
        }
        case 'unstage': {
          const selected = paths();
          const status = parseStatus((await this.git(c, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])).stdout);
          const allowed = new Set(status.files.filter(f => f.staged && !f.conflict).flatMap(f => [f.path, ...(f.oldPath ? [f.oldPath] : [])]));
          if (selected.some(p => !allowed.has(p))) throw new Error('Select only current staged file paths');
          const hasHead = (await this.git(c, ['rev-parse', '--verify', '--quiet', 'HEAD'], [1, 128])).code === 0;
          args = hasHead ? ['restore', '--staged', '--', ...selected] : ['rm', '--cached', '--force', '--ignore-unmatch', '--', ...selected]; break;
        }
        case 'discard': {
          const selected = paths();
          const status = parseStatus((await this.git(c, ['status', '--porcelain=v1', '-z', '--untracked-files=all'])).stdout);
          if (selected.some(p => !status.files.some(f => f.path === p && f.index !== '?' && f.unstaged && !f.conflict))) throw new Error('Select only tracked, unstaged files');
          args = ['restore', '--worktree', '--', ...selected]; break;
        }
        case 'commit': {
          if (typeof request.message !== 'string' || !request.message.trim() || request.message.length > 50_000 || request.message.includes('\0')) throw new Error('Enter a commit message');
          // The user deliberately commits the entire reviewed index; never stage other files implicitly.
          const head = (await this.git(c, ['rev-parse', '--verify', '--quiet', 'HEAD'], [1, 128])).stdout.trim();
          const index = (await this.git(c, ['write-tree'])).stdout.trim();
          if (!/^[a-f0-9]{40,64}$/.test(index)) throw new Error('Invalid index tree');
          if (request.expectedHead !== head || request.expectedIndex !== index) throw new Error('HEAD or the staged content changed. Refresh and review before committing.');
          args = ['commit', '-m', request.message]; break;
        }
        case 'switch': args = ['switch', '--', await this.branch(c, request.ref)]; break;
        case 'branchCreate': args = ['branch', await this.branch(c, request.name), ...(request.ref ? [await revision()] : [])]; break;
        case 'branchRename': args = ['branch', '-m', await this.branch(c, request.ref), await this.branch(c, request.name)]; break;
        case 'branchDelete': args = ['branch', '-d', await this.branch(c, request.ref)]; break;
        case 'fetch': args = ['fetch', '--all']; break;
        case 'pull': args = ['pull', '--ff-only']; break;
        case 'push': {
          const branch = (await this.git(c, ['symbolic-ref', '--quiet', '--short', 'HEAD'])).stdout.trim();
          await this.branch(c, branch);
          const remote = ref(request.name || 'origin');
          const names = (await this.git(c, ['remote'])).stdout.split('\n');
          if (!names.includes(remote)) throw new Error('Unknown Git remote');
          const hash = await this.commitRef(c, 'HEAD');
          if (request.expectedHead !== hash || request.ref !== branch) throw new Error('HEAD changed; refresh and review before pushing.');
          args = ['push', '--', remote, hash + ':refs/heads/' + branch]; break;
        }
        case 'merge': args = ['merge', '--no-edit', await revision()]; break;
        case 'rebase': args = ['rebase', await revision()]; break;
        case 'cherryPick': args = ['cherry-pick', await revision()]; break;
        case 'reset': {
          if (!['soft', 'mixed', 'hard'].includes(request.mode || '')) throw new Error('Invalid reset mode');
          args = ['reset', '--' + request.mode, await revision()]; break;
        }
        case 'resolve': {
          const selected = paths();
          const conflicts = parseStatus((await this.git(c, ['status', '--porcelain=v1', '-z'])).stdout).files.filter(f => f.conflict);
          if (selected.some(p => !conflicts.some(f => f.path === p))) throw new Error('Select currently conflicted files');
          if (request.mode === 'ours' || request.mode === 'theirs') {
            const stage = request.mode === 'ours' ? '2' : '3';
            const entries = (await this.git(c, ['ls-files', '--unmerged', '-z'])).stdout.split('\0');
            const available = new Set(entries.filter(e => e.slice(0, e.indexOf('\t')).endsWith(' ' + stage)).map(e => e.slice(e.indexOf('\t') + 1)));
            for (const p of selected) {
              if (available.has(p)) { await this.git(c, ['restore', '--worktree', '--' + request.mode, '--', p]); await this.git(c, ['add', '--all', '--', p]); }
              else await this.git(c, ['rm', '--force', '--', p]);
            }
            return { output: 'Resolved selected conflicts' };
          }
          if (request.mode !== 'mark') throw new Error('Invalid conflict resolution mode');
          args = ['add', '--all', '--', ...selected]; break;
        }
        case 'continue': case 'abort': case 'skip': {
          const operation = await this.operation(c);
          if (!['merge', 'rebase', 'cherry-pick', 'revert'].includes(operation) || (op === 'skip' && operation === 'merge')) throw new Error('No compatible operation in progress');
          args = [operation, '--' + op]; break;
        }
        default: throw new Error('Unsupported SSH operation');
      }
      const result = await this.git(c, args, [], 300_000);
      return { output: redact(result.stdout + result.stderr) };
    });
  }
}
