// gitApi.ts — Git 화면의 전송(데몬 git.repo.* · git.note.*). PC git-api.js 와 같은 규칙:
//  변이는 op 이고 running 이면 git.repo.op 로 끝까지 기다린다 · 결과 불명이면 같은 opId 로 묻는다(다시 실행하지 않는다).
import { taskRpc, newOpId, hostCaps } from '../../services/taskService';

export type GitCtx = { cwd: string; host: number };
export type GitEntry = { path: string; oldPath?: string; area: 'staged' | 'unstaged' | 'untracked' | 'conflict' | 'branch'; status: string; additions: number; deletions: number; binary?: boolean; conflict?: string; submodule?: boolean };
export type GitState = {
  repo: boolean; top: string; name: string; subdir: string; branch: string | null; detached: boolean; head: string | null; upstream: string | null; upstreamGone: boolean;
  ahead: number; behind: number; leasePush: boolean; base: string | null; baseAhead: number | null; baseBehind: number | null; remotes: string[]; remoteUrl: string | null;
  operation: { kind: string; step?: number; total?: number; message?: string } | null; stashes: number; lastCommit: { sha: string; subject: string; author: string; at: number; body: string } | null; lastPushed: boolean;
  entries: GitEntry[]; total: number; truncated: boolean; rev: string;
};
export type GitNote = { id: string; path: string; side: 'old' | 'new'; startLine: number; line: number; scope: string; sha?: string; quote: string; body: string; updatedAt: number };
export type GitFile = { path: string; oldPath?: string; status: string; additions: number; deletions: number; binary?: boolean; diffText?: string; omitted?: boolean; truncated?: boolean };
export class GitError extends Error {
  code: string; detail: any;
  constructor(message: string, code: string, detail?: any) { super(message); this.code = code; this.detail = detail || {}; }
}
const toErr = (method: string, e: any): GitError => {
  let code = String(e?.code || '');
  // 구 데몬은 모르는 git.* 를 BAD_PARAMS 로, 구 서버는 400 으로 거절한다.
  if (method === 'git.repo.state' && (code === 'BAD_PARAMS' || e?.status === 400)) code = e?.status === 400 ? 'SERVER_NEEDS_UPDATE' : 'GIT_UNSUPPORTED';
  return new GitError(String(e?.message || ''), code, e?.detail);
};
export function gitCall<T = any>(ctx: GitCtx, method: string, params: Record<string, unknown> = {}): Promise<T> {
  return taskRpc<T>(method, { cwd: ctx.cwd, ...params }, ctx.host).catch((e: any) => { throw toErr(method, e); });
}
const UNKNOWN = new Set(['TIMEOUT', '', 'UNKNOWN', 'E2EE_RELAY_FAILED', 'NETWORK_ERROR', 'GH_ERROR']);
const sleep = (ms: number) => new Promise<void>((r) => { setTimeout(() => r(), ms); });
export async function gitOp<T = any>(ctx: GitCtx, method: string, params: Record<string, unknown> = {}, onOp?: (id: string) => void): Promise<T> {
  const opId = newOpId();
  onOp?.(opId);
  let op: any;
  try { op = await gitCall(ctx, method, { ...params, opId }); } catch (e: any) {
    if (!UNKNOWN.has(e.code)) throw e;
    op = { state: 'running' };
  }
  let misses = 0;
  const until = Date.now() + 11 * 60 * 1000;
  while (op.state === 'running' && Date.now() < until) {
    try { op = await gitCall(ctx, 'git.repo.op', { opId, waitMs: 8000 }); misses = 0; } catch (e: any) {
      if (e.code === 'OP_NOT_FOUND' || ++misses > 4) throw e;
      await sleep(1500);
    }
  }
  if (op.state === 'done') return (op.result || {}) as T;
  if (op.state === 'running') throw new GitError('', 'TIMEOUT');
  throw new GitError(String(op.message || ''), String(op.code || 'GIT_FAILED'), op.detail);
}
export const gitCancel = (ctx: GitCtx, opId: string) => gitCall(ctx, 'git.repo.op', { opId, cancel: true }).catch(() => {});
export { newOpId };
export const hostHasGit = (host: number): boolean | null => { const c = hostCaps(host); return c == null ? null : c.includes('git.v1'); };
