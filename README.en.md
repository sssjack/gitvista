<div align="center">

# GitVista

[简体中文](README.zh.md) · **English** · [日本語](README.ja.md)

**See every change clearly before you commit with confidence.**

A Git desktop workbench for Windows and macOS. Review changes, explore history and manage multiple repositories. When you're busy, it can shrink into a small bar at the edge of your desktop.

**Git included on Windows · Multi-repository workspace · Preview before pushing · Mini bar for quick commits · Chinese / English UI · 12 themes**

[🌐 Official website](https://sssjack.github.io/gitvista/) · [⬇️ Download](https://github.com/sssjack/gitvista/releases/latest) · [Why GitVista?](#why-gitvista) · [Getting started](#getting-started) · [Scope and limitations](#scope-and-limitations)

[![Release](https://img.shields.io/github/v/release/sssjack/gitvista?label=release&color=3f5fd4)](https://github.com/sssjack/gitvista/releases/latest)
[![License](https://img.shields.io/badge/license-MIT-3f5fd4)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-3f5fd4)](#scope-and-limitations)

</div>

![GitVista workbench: local changes, history and side-by-side diffs](docs/images/workbench-084.png)

*Example workbench. Screenshots use demonstration data; the actual interface evolves with each release.*

---

## GitVista in 30 seconds

**What problem does it solve?** You've probably been there: several projects changed, eight terminals open, and no idea which repository you actually pushed. GitVista is designed for these busy, context-switching days.

**Is installation complicated?** The Windows packages include Git; macOS uses the installed command-line tools or Homebrew Git. Neither requires Node.js or an account.

**Does it cost anything?** No. It's open source under the MIT license.

**What makes it different?** Three things that other clients either don't offer or don't handle as well:

| A frustration you may recognize | How GitVista addresses it |
| --- | --- |
| Switching windows to check Git status across projects | **Open a parent folder and discover its repositories automatically.** See status and history together, pull in batches, and get a separate result for each repository. |
| Pushing too quickly and discovering the wrong changes went out | **Review a checklist before pushing.** See commits to push, staged content and the destination. If anything changes after your review, you'll be asked to review it again. |
| Opening a large window just to make a commit | **A small bar at the edge of your desktop is enough.** It supports quick commits, pulling and push previews, and snaps closed when not in use. |

## Compare with common Git clients

This table draws on publicly available product information and compares public, verifiable capabilities only. GitVista has a clear focus: **make local Git operations easy, without integrating with hosting platforms.**

| Capability | **GitVista** | GitHub Desktop | Sourcetree | GitKraken | Fork | TortoiseGit |
| --- | --- | --- | --- | --- | --- | --- |
| Price / license | ✅ **Free · MIT open source** | Free | Free | Free tier + paid plans | Paid, with trial | Free and open source |
| Git ready to use | ✅ **MinGit 2.47.1 bundled on Windows; system Git on macOS** | Bundled, but hidden | Often requires selecting external Git manually | Favors system Git | Uses system Git | Requires Git for Windows |
| Unified multi-repository workspace | ✅ **Automatic discovery from parent folder; individual results** | ✗ | ✗ | ◐ Partial | ✗ | ✗ |
| Itemized preview before pushing | ✅ **Lists commits and staged content; reconfirmation if changes occur** | ◐ | ✗ | ◐ | ◐ | ✗ |
| Desktop mini bar | ✅ **Quick commit / pull / push preview; snaps closed at screen edge** | ✗ | ✗ | ✗ | ✗ | ✗ |
| No registration or sign-in | ✅ **No account required; ready to use** | GitHub account required | ✅ | Account required | ✅ | ✅ |
| UI languages / themes | ✅ **Chinese / English; 12 themes; 4 UI font sizes** | System preference | System preference | Multiple themes | Multiple themes | System preference |
| Large repository pagination and memory budgets | ✅ **Pagination + viewport rendering + cancellation of stale reads** | ◐ | ◐ | ◐ | ◐ | ✗ |
| Public resource usage report | ✅ **Test hardware, scenarios, sampling methods and limitations** | ✗ | ✗ | ✗ | ✗ | ✗ |
| Code review / PR / Issue integration | ✗ Focused on local Git | ✅ | ◐ | ✅ | ◐ | ✗ |
| Linux / macOS | ◐ macOS on Apple Silicon / Intel; no Linux release yet | ✅ | ✅ | ✅ | ✅ | ✗ |

✅ Supported · ◐ Partial support or additional requirements · ✗ Not supported

> Competitor information comes from their public documentation. Features and pricing may change; please refer to each product's official information.

## Why GitVista?

- **Many repositories, one parent folder.** Automatically discover child repositories and review status and history in one place. Pull in batches and preview before pushing, with separate results for every repository. See what succeeded and what is stuck without relying on memory.
- **Know exactly what you're committing.** Working-tree and staged changes are shown separately; choose files and inspect each diff. Verify commits, files and destination before pushing. Changes after the preview trigger reconfirmation, so what you reviewed is what you submit.
- **Explore history without jumping between windows.** The commit graph, file tree, changes and full historical source are linked. Follow a file's history to see how it reached its current state.
- **A large main window, a small desktop entry point.** The mini bar supports pulling, viewing recent commits, quick commits and push previews. It can snap closed at the screen edge. It's available when needed without taking over your desktop.
- **Skip the Git setup ritual.** The Windows package includes MinGit, so you can open a local repository immediately. You can also select a full system Git installation for special configurations.
- **Make it comfortable for your eyes and workflow.** Five light themes and seven dark themes; Chinese and English UI, four interface font sizes, an independent code font size, word wrapping, and unified / split diffs. Resize panels and history columns as you like.
- **Resource usage is bounded and documented.** History loads in pages; logs and graphs render only their visible areas. Large files are parsed page by page. Stale queries are canceled, and automatic refresh pauses in the tray. Settings show memory and cache usage and allow cleanup of rebuildable data. Cache growth should never go unmanaged.

GitVista invokes Git directly, without a database or separately deployed backend. Code reading and repository analysis for local repositories happen locally; pulls and pushes use your configured remotes and authentication methods.

## Download and install

**Latest version: [GitVista 0.9.9](https://github.com/sssjack/gitvista/releases/latest)**

| Download | Size | Best for |
| --- | ---: | --- |
| [**Installer** `GitVista-0.9.9-Setup-x64.exe`](https://github.com/sssjack/gitvista/releases/download/v0.9.9/GitVista-0.9.9-Setup-x64.exe) | 121.11 MiB | **Recommended.** Installation wizard, selectable install directory, automatic desktop shortcut |
| [**Portable** `GitVista-0.9.9-Windows-x64.exe`](https://github.com/sssjack/gitvista/releases/download/v0.9.9/GitVista-0.9.9-Windows-x64.exe) | 120.91 MiB | Carry on a USB drive or avoid modifying the registry |
| [**Mac · Apple Silicon** `GitVista-0.9.9-macOS-arm64.dmg`](https://github.com/sssjack/gitvista/releases/download/v0.9.9/GitVista-0.9.9-macOS-arm64.dmg) | 122.09 MiB | M-series chips, macOS 13 or later |
| [**Mac · Intel** `GitVista-0.9.9-macOS-x64.dmg`](https://github.com/sssjack/gitvista/releases/download/v0.9.9/GitVista-0.9.9-macOS-x64.dmg) | 127.35 MiB | Intel chips, macOS 13 or later |

[All releases](https://github.com/sssjack/gitvista/releases) · [Official website](https://sssjack.github.io/gitvista/)

> Both Windows packages include Git. **Start using the app immediately, without installing Git for Windows first.**
>
> The portable package extracts files at launch. For frequent daily use, we recommend the installer: portable doesn't mean zero disk usage, just one fewer installation step.

### Want to see it first?

The [official website](https://sssjack.github.io/gitvista/) includes a full feature overview, measured resource usage and tutorials. Switch between light and dark themes in the upper-right corner.

## Getting started

### Option 1: Download directly (recommended)

**Windows:** Download the installer from [Download and install](#download-and-install), double-click it, select the directory and follow the wizard. The recommended default path is `D:\LenovoSoftstore\GitVista`. Installation creates a **GitVista** desktop shortcut.

**macOS:** Check your chip using About This Mac, then choose the Apple Silicon (M-series) or Intel package. Open the DMG, drag **GitVista.app** into **Applications**, and launch it from Applications. ZIP packages are also available on the release page.

Git is required on macOS. Run `git --version` in Terminal first. If Git is not installed, run `xcode-select --install` and complete the system installation, or use your existing Homebrew installation with `brew install git`. The app looks for system Git, `/opt/homebrew/bin/git` and `/usr/local/bin/git`; you can also specify a path in settings.

If macOS says the developer cannot be verified when you first open GitVista, confirm that the package came from this repository and select Open Anyway in System Settings → Privacy & Security. This release uses ad-hoc signing only and has not been notarized by Apple. See [Apple's instructions for opening apps](https://support.apple.com/zh-cn/102445).

### Option 2: Build from source

On Windows, with a compatible environment running Node.js 22 or later:

```powershell
git clone https://github.com/sssjack/gitvista.git
cd gitvista
npm ci
npm run package
```

After a successful build, `release/` contains the installer, portable package and runnable `win-unpacked/` directory.

For local installation only, take a shorter route:

```powershell
npm run package:dir
npm run install:local
```

The local installation script uses `D:\LenovoSoftstore\GitVista\<version>` by default. It first copies and verifies files in a temporary installation directory, then updates the final directory and fixed desktop entry point. After successful installation, it removes old app-owned versions that are safe to delete. Running versions or directories containing additional user files are retained, and the reason is recorded.

**Use one installation method consistently on the same machine.** The installer and local installation script serve different use cases; avoid alternating them over the same directory. Before launching the new version, quit the old version from the tray to prevent the single-instance mechanism from restoring the previous window.

Building on Mac requires macOS 13+, Node.js 22.12+ and command-line tools:

```sh
npm ci
npm run package:mac              # Apple Silicon + Intel, DMG and ZIP
npm run package:mac -- --arm64   # Apple Silicon only; use --x64 for Intel
```

Successful builds are saved under `release/macos-<version>-<build-id>/`, with each build retained separately. The GitHub Actions [macOS packages](https://github.com/sssjack/gitvista/actions/workflows/macos.yml) workflow builds and verifies launch on native macOS environments for both architectures. Windows installation and cleanup scripts are Windows-only.

## Everyday workflow

### 1. Open a repository or an entire workspace

- Open a directory containing `.git` to enter the single-repository workbench.
- Open a parent directory containing multiple projects to enter the multi-repository workspace.
- You can also clone a remote repository into a specified parent directory and open it automatically when cloning completes.
- Up to 30 recently opened locations are saved locally.

Multi-repository batch operations report success, failure and skipped status for each repository. They are not cross-repository transactions: a failure in one repository won't undo commits or pushes already completed in another.

### SSH remote workspace (new in 0.9.9 · experimental)

Connect to an existing Linux Git project from the repository selection menu. Git runs remotely, without cloning the repository locally or using SMB/SSHFS. Supports keys, SSH agent or host aliases in `~/.ssh/config`, and status, history, diffs, staging and committing, branches, and common synchronization and integration operations. The existing local workspace and mini bar remain available. See the [SSH remote workspace guide](docs/remote-ssh-workspace.md).

### 2. Review changes, then commit

Select a file on the left and view its diff on the right. **Diff / Full Code** switches between changes and complete source; **Unified / Split** switches between unified and side-by-side diffs.

Checking a file selects it; it does not automatically stage it. You can stage and unstage files in batches, commit or amend the previous commit. The mini bar's **Quick commit** displays files and their sources, then creates a local commit using your message. **A successful local commit does not mean it has been pushed to the remote.**

The push preview lists commits to push and staged content. It rechecks HEAD, the branch, the remote and the index before executing. If anything changes, refresh the preview first. Later unstaged changes won't silently slip into the reviewed staged commit.

### 3. Explore history without loading the entire repository into memory

History supports filtering by text, hash, regular expression, branch, author, date and path. Filters query Git history, not just the current page.

- Commit history displays up to 250 entries per page; file history up to 100, with previous and next page navigation.
- Commit graphs and lists render only the visible area; multi-repository history uses bounded prefetching and cursor-based merging.
- Large files and diffs are paginated into windows of up to 400 lines or approximately 128 KiB of text, while keeping the complete contents accessible through pagination.
- Syntax highlighting may be simplified at page boundaries. Diff color statistics for large diffs refer to the current page; original additions, deletions and line numbers are preserved.

Drag panel and column separators to adjust the layout. Click graph nodes or lines to locate related commits. A disconnected parent node is outside the current result set, not a lost commit.

### 4. Fetch, pull and push each have a different role

| Action | What it means |
| --- | --- |
| Fetch | See what's new on the remote and update remote references |
| Pull | Integrate remote changes into the current branch; defaults to fast-forward only and stops on divergence |
| Commit | Create a traceable local version of your changes |
| Push | Send local commits to the configured remote |

The toolbox also provides branches, tags, stash, merge, ordinary rebase, cherry-pick, revert, reset, worktrees, patches and submodule operations. Destructive actions require confirmation; force push uses `--force-with-lease`.

For conflicts, select ours / theirs or manually edit and mark the conflict as resolved, then continue the current Git operation. Buttons don't eliminate Git's complex situations, but they can show you the current state clearly.

### 5. Expand when needed, collapse when busy

- Title bar **—**: minimize to the Windows taskbar or macOS Dock.
- Title bar **×**: by default, asks whether to quit or hide in the system tray (menu bar on macOS), and can remember your choice.
- **Settings → General**: change the close behavior at any time.
- **Mini bar**: created on first use, expands on hover, snaps closed near the screen edge.
- **Tray-only mode**: automatic history refresh pauses; data is reloaded when the window is restored. When the single-repository workbench is hidden for a long time, loaded history, diff and source data are released, while filter positions and commit drafts are preserved.

![Mini bar example](docs/images/mini-bar-084.png)

The app prevents immediate exit while Git writes or settings saves are in progress, so you don't accidentally close it in the middle of an operation.

## Size and memory: actual numbers

**Source size, development directory size and installed size are three separate measurements.** `node_modules`, historical packages and test browser directories cannot all be counted as storage required to run the app.

Measurements for **0.9.8** on the test machine: source and documentation approximately **4.85 MiB**, installer **121.09 MiB**, unpacked application **478.93 MiB**. Average private memory was approximately **276 MiB** with the main window in the foreground and **205 MiB** in the tray scenario. This is a short local sample; repository size and usage affect the results.

See the [measured resource usage report](docs/resource-report-0.9.8.md) for the complete comparison between versions and measurement methodology. The report lists test hardware, scenarios, sampling methods and limitations; a single reading immediately after launch is not presented as an all-day average.

GitVista is based on Electron and includes a browser runtime. It requires no separate deployment and little configuration, but it is not a native utility of just a few megabytes. We'd rather present the actual numbers than dress them up as "lightweight."

**Settings → General → Storage and performance** displays the app's current process memory and cache usage. The HTTP cache budget is 32 MiB; if all rebuildable caches exceed 128 MiB, maintenance is scheduled for the next launch. Manual cleanup handles HTTP and code caches first; native caches such as GPU caches are safely processed at the next launch. Repositories, commit drafts and settings are not removed by this cleanup.

### What is automatically maintained as usage grows?

| Data | How it is handled |
| --- | --- |
| Temporary Git indexes and preview objects | Isolated transaction directories, reclaimed on successful completion; safe leftovers with ownership markers can be recovered and processed |
| Read tasks | Identical queries are merged and stale reads canceled; global processes, per-repository reads and output buffers have limits |
| History and source display | Bounded pagination, viewport rendering and current-page parsing, rather than appending UI content indefinitely |
| Old installations and build outputs | Cleaned according to the ownership manifest after successful verification; running versions and extra user files are retained |
| Local validation artifacts | Consistently marked directories, maintained according to retention rules, age and budget |
| User repositories' `.git` history | User data; not aggressively deleted merely to reduce storage |
| Global npm / Electron / Playwright caches | Shared build-machine caches, never arbitrarily cleared by the app on launch |

Directories whose ownership cannot be established and indexes that may help recover commits are conservatively retained. Automatic cleanup should remove the application's own waste, not decide for you which files seem unnecessary.

## Development

```powershell
git clone https://github.com/sssjack/gitvista.git
cd gitvista
npm ci
npm run dev
```

The development server listens only on `127.0.0.1:5179`. Rebuild and restart after changing the main process or preload scripts.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development environment |
| `npm run typecheck` | Check TypeScript types |
| `npm run build` | Build the frontend and Electron main process |
| `npm run package:dir` | Generate the runnable unpacked application |
| `npm run package` | Generate Windows installer and portable packages; on Mac generate both architectures' DMG / ZIP packages |
| `npm run package:mac -- --arm64` | Generate the Apple Silicon package on Mac (use `--x64` for Intel) |
| `npm run install:local` | Install locally and update the desktop shortcut |
| `npm run clean:artifacts` | Safely clean project build and validation artifacts |
| `npm run validation:run -- <group> node <local-script>` | Run local validation in a directory marked with ownership metadata |

Preview the cleanup plan:

```powershell
npm run clean:artifacts -- -WhatIf
```

The installation script supports `-KeepOldVersions` and `-SkipArtifactCleanup`; the cleanup script supports adjusting how many artifacts are retained. Local-only test scripts and test directories are not committed to Git. New validation scripts should put temporary repositories, screenshots and browser profiles under `GITVISTA_VALIDATION_DIR`.

Windows packaging fetches and verifies MinGit 2.47.1; macOS does not include Windows Git and uses system Git. Existing valid versions are reused, and failed downloads or builds won't replace the previous successful output. Release packages contain only the built application and files needed at runtime, not the complete development `node_modules` tree.

### Where the code lives

| Directory | Responsibility |
| --- | --- |
| `electron/` | Windows, Git invocation, task scheduling, transactions and cache maintenance |
| `src/` | React workbench, diff/history viewing and mini panel |
| `shared/` | Types, settings conventions, Chinese and English UI copy |
| `scripts/` | Build, installation and artifact cleanup |
| `docs/` | Guides, screenshots and measured resource usage report |

## Scope and limitations

A few clear boundaries so you know what to expect before downloading.

- Supports **Windows x64** and **macOS 13+ (Apple Silicon / Intel)**; no Linux distribution yet.
- macOS packages use ad-hoc signing and have not received Apple Developer ID signing or notarization. On initial launch, you may need to allow the app in System Settings → Privacy & Security.
- This is a Git workbench, **not an IDE** or a full code editor.
- Full historical source is primarily for reading; actual editing centers on conflict resolution.
- Single-file text reads are limited to 4 MiB. Large diffs are truncated with a notice; pagination does not remove safety limits.
- Binary and invalid UTF-8 files are not saved as ordinary text. Missing Git objects produce errors; user repositories are not automatically reset.
- Bundled MinGit does not include the complete Git Bash or Perl extension environment. For special hooks or workflows, select system Git in settings.
- HTTPS tokens and passwords are kept in memory only for the current app session; system credential helpers, SSH and Git hooks continue to follow the machine's configuration.
- Multi-repository batch operations have no cross-repository rollback; a failed push does not undo completed local commits.
- Without long-term endurance testing, we do not claim zero memory leaks. The resource report describes the measured scope.

## Security and data

The renderer uses sandboxing and context isolation, with Node integration disabled. The main process validates the origin, paths and parameters of calls. Git commands use argument arrays, writes in the same repository are serialized, and query cancellation does not arbitrarily interrupt commits or pushes.

Cleanup only handles files whose ownership the app can verify. It preserves configuration and user repositories, and retains directory junctions, unknown extra files or recovery data with an explanation when in doubt. Git subprocesses and user hooks are not turned into sandboxed containers by the app.

## Contributing

If something feels awkward, you find a bug or would like a feature, open an [Issue](https://github.com/sssjack/gitvista/issues). If you like the project, give it a ⭐ to help others discover it.

## Star history

Follow GitVista’s recorded GitHub star counts over time. The chart checks GitHub daily and updates when the count changes.

<a href="https://github.com/sssjack/gitvista/blob/main/docs/star-history/history.json">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/star-history/chart-dark.svg">
    <img alt="GitVista GitHub star history chart" src="docs/star-history/chart-light.svg" width="800">
  </picture>
</a>

The initial history is reconstructed from existing stars; subsequent points record observed total counts. Removed stars may not appear in the initial history. [View history data](docs/star-history/history.json) · [Star on GitHub](https://github.com/sssjack/gitvista)

## License

This project is licensed under the **MIT license**; see [LICENSE](LICENSE). You may freely use, modify and distribute it, including commercially, as long as you retain the copyright notice and original license text. Third-party dependencies follow their respective licenses.
