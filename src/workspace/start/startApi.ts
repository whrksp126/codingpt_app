// startApi — 일 시작(묶음 D)의 전송. 데몬 start-work.js·linear.js. 구 데몬(start.v1 없음)이면 화면이 입구를 감춘다.
import { taskRpc, hostHasCap } from '../../services/taskService';

export const hostHasStart = (host: number | null | undefined): boolean | null => hostHasCap(host, 'start.v1');
export type SourceKind = 'none' | 'issue' | 'pr' | 'branch';
export type SourceItem = { id?: string; key?: string; title?: string; provider?: string; url?: string | null; linked?: boolean; number?: number; head?: string; base?: string; cross?: boolean; draft?: boolean; author?: string; name?: string; remote?: boolean };
export type SourceResult = { items: SourceItem[]; sources?: { provider: string; ok: boolean; error: string | null }[] };
export type SetupInfo = { script: string; policy: 'run' | 'skip'; wait: boolean; shared: { file: string; script: string; hash: string; trusted: boolean } | null };
export type QuickCommand = { id?: string; label: string; action: 'terminal-command' | 'agent-prompt'; command?: string; appendEnter?: boolean; agent?: string; prompt?: string; scope: { type: 'global' } | { type: 'repo'; cwd: string } };
export type LinearDetail = { id: string; state: { id: string; name: string } | null; assigneeId: string | null; states: { id: string; name: string }[]; members: { id: string; name: string }[]; comments: { id: string; body: string; by: string; at: number | null }[] };
export type RunLog = { text: string; truncated: boolean; script: { text: string; hash: string; origin: string } | null };

const call = <T,>(host: number, m: string, p: Record<string, unknown>) => taskRpc<T>(m, p, host);
export const searchSources = (host: number, repo: string, kind: SourceKind, q: string) => call<SourceResult>(host, 'task.sources', { repo, kind, q });
export const issueStartInfo = (host: number, repo: string, id: string) => call<{ item: { prompt: string; title: string } }>(host, 'task.sources', { repo, kind: 'issue', id });
export const getSetup = (host: number, repo: string) => call<SetupInfo>(host, 'task.setup.get', { repo });
export const saveSetup = (host: number, repo: string, p: { script?: string; policy?: 'run' | 'skip'; wait?: boolean; trust?: string }) => call<SetupInfo>(host, 'task.setup.save', { repo, ...p });
export const runLog = (host: number, taskId: string, runId: string) => call<RunLog>(host, 'task.run.log', { taskId, runId });
export const runSetup = (host: number, taskId: string, runId: string, action: 'retry' | 'trust' | 'skip' | 'stop', hash?: string) => call(host, 'task.run.setup', { taskId, runId, action, ...(hash ? { hash } : {}) });
export const quickList = (host: number, cwd: string) => call<{ items: QuickCommand[]; repo: string }>(host, 'task.quick.list', { cwd });
export const quickSave = (host: number, command: QuickCommand) => call(host, 'task.quick.save', { command });
export const quickRemove = (host: number, id: string) => call(host, 'task.quick.remove', { id });
export const quickRun = (host: number, id: string, cwd: string, tid: number | null) => call<{ tid: number; created: boolean }>(host, 'task.quick.run', { id, cwd, ...(tid != null ? { tid } : {}) });
export const linearStatus = (host: number) => call<{ connected: boolean; workspace: string | null; user: string | null; scope: 'all' | 'mine' }>(host, 'task.linear.status', {});
export const linearScope = (host: number, scope: 'all' | 'mine') => call(host, 'task.linear.scope', { scope });
export const linearDetail = (host: number, linId: string) => call<LinearDetail>(host, 'task.linear.detail', { linId });
export const linearUpdate = (host: number, linId: string, p: { stateId?: string; assigneeId?: string | null }) => call(host, 'task.linear.update', { linId, ...p });
export const linearComment = (host: number, linId: string, body: string) => call(host, 'task.linear.comment', { linId, body });
