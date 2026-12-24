# SSH 远程工作区 / Remote SSH workspace

Implements the core workflow requested in [issue #1](https://github.com/sssjack/gitvista/issues/1): Git runs on the existing Linux worktree, without a local checkout or a mounted filesystem.

## 使用方法

1. 在 Windows 11 安装或启用系统 OpenSSH Client，确认 `ssh -V` 可以执行。
2. 在系统终端使用 `ssh developer@server`（或 `ssh dev-server`）验证服务器指纹，并配置密钥或 SSH agent。GitVista 严格校验主机密钥，不会自动接受未知或变更的密钥。
3. 在 GitVista 的仓库选择菜单选择「打开 SSH 远程工作区…」。填入主机/IP 或 `~/.ssh/config` 中已配置的 Host 别名、可选用户名和端口、远端 Git 项目的绝对路径、可选本地私钥文件路径。
4. 连接后可以同时管理多个项目，切换项目或保存最近的连接信息。可以手动刷新远端状态，也可在当前项目中查看真实提交分支图、文件差异、暂存状态，并执行 Git 操作。

远端 Git 使用 Linux 用户已有的提交身份、Git 配置和 GitHub 授权。不会把 Windows 端 SSH agent 转发给服务器。连接信息仅保存主机/目录等非密码字段，应用不会保存密码或私钥内容。

## Scope

- Working/staged and historical file diffs; recent history (up to 500 commits); local/remote branch names and upstream information.
- Explicit file staging, unstaging, discard (tracked unstaged content only), and committing a reviewed index.
- Create, switch, rename, safely delete merged local branches; fetch, fast-forward-only pull, non-forced push of the reviewed HEAD to the chosen remote branch of the same name.
- Merge, rebase, cherry-pick and soft/mixed/hard reset; resolve conflicts by taking ours/theirs or mark after editing in the remote IDE; continue, abort and skip compatible operations.
- Remote project sessions are independent of the local repository workbench. No mount, clone, or local file-manager actions on remote paths.
- Native OpenSSH reads standard host aliases and local key/agent configuration. Initial host-key enrollment, interactive password/MFA authentication and passphrase prompting must be done outside GitVista; this first implementation does not include an in-app password prompt. Use key or agent authentication for noninteractive sessions.
- Not yet integrated with the local mini-bar, batch workspace, direct conflict text editor, force push, or push-to-differently-named-upstream workflows. Git operations can race with an external IDE: commit and push check the reviewed HEAD/index before execution, but external processes coordinate through Git itself, not GitVista's queue.
- Each operation is scoped and serialized per configured workspace, output/time are bounded, and remote errors are not treated as a clean worktree. After a timed-out write, inspect the remote before retrying.

## Validation

On Linux/macOS with Git and a POSIX shell:

```sh
npm ci
npm run test:ssh
npm run build
```

The test exercises a disposable real Git worktree through the service's remote command boundary, including quote handling, untrusted input, historical diff, index guard, push, fetch and pull, conflict resolution, reset and disconnect. It does not change existing repositories or connect to external servers.

For a native Windows release, verify the desktop UI with Windows OpenSSH against a disposable Linux repository, separately test an SSH alias, identity file, changed/unknown host keys, network loss, external IDE changes, and multiple projects before treating SSH as a fully supported stable feature. The initial 0.9.9 release keeps SSH explicitly experimental. The service does not bypass host-key verification.
