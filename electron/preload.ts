import { contextBridge, ipcRenderer } from 'electron';
import type { GitVistaApi } from '../shared/types';
const api: GitVistaApi = {
  sshConnect: config => ipcRenderer.invoke('gv:ssh:connect', config),
  sshList: () => ipcRenderer.invoke('gv:ssh:list'),
  sshDisconnect: id => ipcRenderer.invoke('gv:ssh:disconnect', id),
  sshSnapshot: (id, limit) => ipcRenderer.invoke('gv:ssh:snapshot', id, limit),
  sshCommitFiles: (id, hash) => ipcRenderer.invoke('gv:ssh:files', id, hash),
  sshDiff: (id, request) => ipcRenderer.invoke('gv:ssh:diff', id, request),
  sshAction: (id, request) => ipcRenderer.invoke('gv:ssh:action', id, request),
  resourceUsage: () => ipcRenderer.invoke('gv:resources'),
  clearRuntimeCache: () => ipcRenderer.invoke('gv:resources:clear'),
  settings: () => ipcRenderer.invoke('gv:settings'),
  setTheme: theme => ipcRenderer.invoke('gv:theme', theme),
  updatePreferences: preferences => ipcRenderer.invoke('gv:preferences', preferences),
  windowClosePrompt: () => ipcRenderer.invoke('gv:window:close-prompt'),
  respondToWindowClose: response => ipcRenderer.invoke('gv:window:close-response', response),
  onWindowClosePrompt: listener => {
    const handler = (_event: Electron.IpcRendererEvent, prompt: Parameters<typeof listener>[0]) => listener(prompt);
    ipcRenderer.on('gv:window:close-prompt', handler);
    return () => ipcRenderer.removeListener('gv:window:close-prompt', handler);
  },
  onPreferencesChanged: listener => {
    const handler = (_event: Electron.IpcRendererEvent, preferences: Parameters<typeof listener>[0]) => listener(preferences);
    ipcRenderer.on('gv:preferences:changed', handler);
    return () => ipcRenderer.removeListener('gv:preferences:changed', handler);
  },
  browseGitPath: () => ipcRenderer.invoke('gv:git:browse'),
  testGitPath: gitPath => ipcRenderer.invoke('gv:git:test', gitPath),
  getGitIdentity: repo => ipcRenderer.invoke('gv:identity:get', repo),
  setGitIdentity: (repo, identity) => ipcRenderer.invoke('gv:identity:set', repo, identity),
  openRepository: (path, singleRepository) => ipcRenderer.invoke('gv:open', path, singleRepository),
  openWorkspace: path => ipcRenderer.invoke('gv:workspace:open', path),
  workspaceOverview: root => ipcRenderer.invoke('gv:workspace:overview', root),
  workspaceDirectory: (root, relative) => ipcRenderer.invoke('gv:workspace:directory', root, relative),
  workspaceFile: (root, relative) => ipcRenderer.invoke('gv:workspace:file', root, relative),
  workspacePushPreview: (root, repos, includeChanges) => ipcRenderer.invoke('gv:workspace:preview', root, repos, includeChanges),
  workspaceBatch: (root, request) => ipcRenderer.invoke('gv:workspace:batch', root, request),
  onWorkspaceProgress: listener => { const handler = (_event: Electron.IpcRendererEvent, progress: Parameters<typeof listener>[0]) => listener(progress); ipcRenderer.on('gv:workspace:progress', handler); return () => ipcRenderer.removeListener('gv:workspace:progress', handler); },
  forgetRepository: path => ipcRenderer.invoke('gv:forget', path),
  cloneRepository: (url, parent, name, credentials) => ipcRenderer.invoke('gv:clone', url, parent, name, credentials),
  chooseDirectory: () => ipcRenderer.invoke('gv:directory'),
  setRepositoryCredentials: (repo, remote, credentials) => ipcRenderer.invoke('gv:credentials', repo, remote, credentials),
  desktopState: () => ipcRenderer.invoke('gv:desktop:state'),
  desktopCommand: command => ipcRenderer.invoke('gv:desktop:command', command),
  onDesktopState: listener => { const handler = (_event: Electron.IpcRendererEvent, state: Parameters<typeof listener>[0]) => listener(state); ipcRenderer.on('gv:desktop:state', handler); return () => ipcRenderer.removeListener('gv:desktop:state', handler); },
  onRepositoryRefresh: listener => { const handler = () => listener(); ipcRenderer.on('gv:repository:refresh', handler); return () => ipcRenderer.removeListener('gv:repository:refresh', handler); },
  initRepository: path => ipcRenderer.invoke('gv:init', path),
  query: (repo, query, requestKey) => ipcRenderer.invoke('gv:query', repo, query, requestKey),
  cancelQuery: requestKey => ipcRenderer.send('gv:query:cancel', requestKey),
  action: (repo, action) => ipcRenderer.invoke('gv:action', repo, action),
  exportPatch: (repo, ref) => ipcRenderer.invoke('gv:export', repo, ref),
  revealPath: (repo, relative) => ipcRenderer.invoke('gv:reveal', repo, relative),
  windowControl: action => ipcRenderer.send('gv:window', action),
};
contextBridge.exposeInMainWorld('gitvista', api);
