// useGit.ts — 열려 있는 Git 화면의 저장소 상태(보이는 동안만 묻는다). 변이·확인·되돌리기까지 한곳에 둔다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Clipboard } from 'react-native';
import { showAppAlert } from '../../components/AppAlert';
import { haptic } from '../../animations/haptics';
import * as i18n from '../../i18n/index.ts';
import { gitCall, gitOp, GitError, type GitCtx, type GitEntry, type GitNote, type GitState } from './gitApi';
import { M } from './gitM';

export const t = (s: string, v?: any): string => i18n.t(s, v || undefined);
export type Toast = { text: string; action?: { label: string; run: () => void } } | null;
export type OpErr = { kind: string; code: string; message: string; detail: any; committed?: boolean } | null;

/** 예/아니오 — spec 은 gitModel 의 확인 문구(원문). */
export function ask(spec: { title: string; text: string; ok: string; vars?: any }, vars?: any, danger = true): Promise<boolean> {
  const v = { ...(spec.vars || {}), ...(vars || {}) };
  return new Promise((resolve) => showAppAlert({ title: t(spec.title, v), message: t(spec.text, v), buttons: [
    { text: t(spec.ok, v), style: danger ? 'destructive' : 'primary', onPress: () => resolve(true) }, { text: t('취소'), style: 'cancel', onPress: () => resolve(false) }] }));
}
export function copyText(s: string) { try { Clipboard.setString(s); return true; } catch (_) { return false; } }

export function useGit(ctx: GitCtx | null) {
  const key = ctx ? `${ctx.host}|${ctx.cwd}` : '';
  const [st, setSt] = useState<GitState | null>(null);
  const [err, setErr] = useState<GitError | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [opErr, setOpErr] = useState<OpErr>(null);
  const [notes, setNotes] = useState<GitNote[]>([]);
  const [msg, setMsg] = useState('');
  const [gen, setGen] = useState<{ opId: string | null } | null>(null);
  const [genErr, setGenErr] = useState('');
  const [toast, setToast] = useState<Toast>(null);
  const [pr, setPr] = useState<any>(null);       // git.repo.pr 응답 전체
  const [prErr, setPrErr] = useState<GitError | null>(null);
  const [prLoading, setPrLoading] = useState(false);
  const [branchDiff, setBranchDiff] = useState<any>(null);
  const [base, setBase] = useState<string | null>(null);
  const R = useRef<any>({}); R.current = { ctx, st, busy, msg, base, pr, branchDiff };
  const alive = useRef(0);
  const toastT = useRef<any>(null);
  const say = useCallback((text: string, action?: { label: string; run: () => void }) => {
    clearTimeout(toastT.current); setToast({ text, action });
    toastT.current = setTimeout(() => setToast(null), action ? 10000 : 2600);
  }, []);

  const loading = useRef(false); const again = useRef(false);
  const refresh = useCallback(async (force?: boolean) => {
    const c = R.current.ctx as GitCtx | null; const g = alive.current;
    if (!c) return;
    if (loading.current) { again.current = true; return; }
    loading.current = true;
    try {
      const cur = R.current.st as GitState | null;
      const r: any = await gitCall(c, 'git.repo.state', { ...(cur?.rev && !force ? { rev: cur.rev } : {}), ...(R.current.base ? { base: R.current.base } : {}) });
      if (g !== alive.current) return;
      if (!r.unchanged) setSt(r);
      setErr(null);
      if (r.repo || r.unchanged) gitCall(c, 'git.note.list').then((n: any) => { if (g === alive.current) setNotes(n.items || []); }).catch(() => {});
    } catch (e: any) { if (g === alive.current) setErr(e); }
    loading.current = false;
    if (again.current) { again.current = false; void refresh(); }
  }, []);
  const loadPr = useCallback(async () => {
    const c = R.current.ctx as GitCtx | null; const g = alive.current;
    if (!c) return;
    setPrLoading(true);
    try { const d = await gitCall(c, 'git.repo.pr'); if (g === alive.current) { setPr(d); setPrErr(null); } } catch (e: any) { if (g === alive.current) setPrErr(e); }
    if (g === alive.current) setPrLoading(false);
  }, []);
  // 대상이 바뀌면 처음부터.
  useEffect(() => {
    alive.current += 1; loading.current = false;
    setSt(null); setErr(null); setBusy(null); setOpErr(null); setNotes([]); setMsg(''); setGen(null); setGenErr(''); setPr(null); setPrErr(null); setBranchDiff(null); setBase(null); setToast(null);
    if (!key) return undefined;
    const t0 = setTimeout(() => { void refresh(true); void loadPr(); }, 0);
    const timer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 8000);
    const s = AppState.addEventListener('change', (x) => { if (x === 'active') void refresh(); });
    return () => { clearTimeout(t0); clearInterval(timer); s.remove(); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (key && base) void refresh(true); }, [base]); // eslint-disable-line react-hooks/exhaustive-deps
  // 브랜치가 바뀌면 PR 도 다시.
  const branch = st?.branch ?? null;
  const seenBranch = useRef<string | null>(null);
  useEffect(() => { if (branch !== seenBranch.current) { const had = seenBranch.current; seenBranch.current = branch; if (had && branch) { setPr(null); void loadPr(); } } }, [branch, loadPr]);
  // 이 브랜치에서 커밋한 파일.
  const bkey = st?.repo && st.base && st.head && (st.baseAhead || 0) > 0 ? `${st.base}|${st.head}` : '';
  useEffect(() => {
    const c = R.current.ctx; if (!c || !bkey) { setBranchDiff(null); return; }
    const g = alive.current;
    gitCall(c, 'git.repo.diff', { scope: 'branch', base: st!.base, summary: true }).then((r: any) => { if (g === alive.current) setBranchDiff(r); }).catch(() => { if (g === alive.current) setBranchDiff({ files: [], error: true }); });
  }, [bkey]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = useCallback(async (kind: string, method: string, params: any = {}, quiet = false): Promise<any> => {
    const c = R.current.ctx as GitCtx | null; const g = alive.current;
    if (!c || R.current.busy) return null;
    setBusy(kind); R.current.busy = kind; setOpErr(null);
    try { return await gitOp(c, method, params); } catch (e: any) {
      if (quiet) throw e;
      if (g === alive.current) { haptic.warning(); setOpErr({ kind, code: e.code, message: M.errorText(e), detail: e.detail || {} }); }
      return null;
    } finally {
      if (g === alive.current) { setBusy(null); R.current.busy = null; void refresh(true); }
    }
  }, [refresh]);

  const undoDiscard = useCallback(async (backupId: string) => {
    const r = await act('discard', 'git.repo.discard.undo', { backupId });
    if (r) say(r.skipped?.length ? t('{n}개를 되돌렸고, 그 사이 바뀐 {m}개는 그대로 뒀습니다', { n: r.restored, m: r.skipped.length }) : t('되돌렸습니다'));
  }, [act, say]);
  const discard = useCallback(async (items: GitEntry[]) => {
    const list = items.filter((e) => !e.submodule && (e.area === 'staged' || e.area === 'unstaged' || e.area === 'untracked'));
    if (!list.length || !await ask(M.discardDialog(list))) return false;
    const r = await act('discard', 'git.repo.discard', { items: list.map((e) => ({ path: e.path, area: e.area })), confirm: true });
    if (r) say(t('변경 {n}개를 버렸습니다', { n: r.count }), { label: t('되돌리기'), run: () => { void undoDiscard(r.backupId); } });
    return !!r;
  }, [act, say, undoDiscard]);
  const stage = useCallback((paths: string[]) => act('stage', 'git.repo.stage', { paths }), [act]);
  const unstage = useCallback((paths: string[]) => act('stage', 'git.repo.unstage', { paths }), [act]);
  const resolve = useCallback(async (e: GitEntry, side: 'ours' | 'theirs' | 'mark') => {
    try {
      const r = await act('resolve', 'git.repo.resolve', { paths: [e.path], side }, true);
      if (r?.backupId) say(t('해결했습니다'), { label: t('되돌리기'), run: () => { void undoDiscard(r.backupId); } });
    } catch (er: any) {
      if (er.code === 'MARKERS_LEFT') { if (await ask(M.CONFIRM.markers)) await act('resolve', 'git.repo.resolve', { paths: [e.path], side, confirm: true }); } else say(t(M.errorText(er)));
    }
  }, [act, say, undoDiscard]);

  const canPr = !!(pr && pr.github && !pr.onBase && st?.branch);
  const prOne = pr ? pr.pr || null : prErr ? null : undefined;
  const primary = M.primaryAction(st, { message: msg, busy, pr: prOne, canPr });
  const menu = M.actionMenu(st, { message: msg, busy, pr: prOne, canPr });

  /** 주 버튼·메뉴 실행. 화면 전환이 필요한 것(create_pr·stash 목록)은 nav 가 받는다. */
  const run = useCallback(async (id: string, nav?: (to: string) => void): Promise<void> => {
    const s = R.current.st as GitState | null;
    if (!s || R.current.busy) return;
    const isBase = M.shortBase(s.base).replace(/^[^/]+\//, '') === s.branch;
    const forceOk = () => ask(isBase ? M.CONFIRM.force_push_base : M.CONFIRM.force_push, { branch: s.upstream || s.branch });
    const commit = async (then: string | null) => {
      const r = await act('commit', 'git.repo.commit', { message: R.current.msg, ...(then ? { then } : {}) });
      if (!r) return false;
      setMsg(''); haptic.success?.();
      if (r.pushError) { setOpErr({ kind: 'push', code: r.pushError.code, message: r.pushError.message, detail: {}, committed: true }); return false; }
      return true;
    };
    switch (id) {
      case 'commit': await commit(null); return;
      case 'commit_push': if (!s.leasePush) { await commit('push'); return; } if (await forceOk() && await commit(null)) await act('push', 'git.repo.push', { force: true, confirm: true }); return;
      case 'commit_sync': await commit('sync'); return;
      case 'stage': await act('stage', 'git.repo.stage', { all: true }); return;
      case 'unstage_all': await act('stage', 'git.repo.unstage', { all: true }); return;
      case 'publish': case 'push': await act('push', 'git.repo.push'); void loadPr(); return;
      case 'force_push': if (await forceOk()) await act('push', 'git.repo.push', { force: true, confirm: true }); return;
      case 'pull': await act('pull', 'git.repo.pull', { mode: 'ff' }); return;
      case 'pull_merge': await act('pull', 'git.repo.pull', { mode: 'merge' }); return;
      case 'pull_rebase': await act('pull', 'git.repo.pull', { mode: 'rebase' }); return;
      case 'sync': await act('sync', 'git.repo.sync', { mode: 'ff' }); return;
      case 'sync_merge': await act('sync', 'git.repo.sync', { mode: 'merge' }); return;
      case 'sync_rebase': await act('sync', 'git.repo.sync', { mode: 'rebase' }); return;
      case 'fetch': if (await act('fetch', 'git.repo.fetch')) say(t('원격 상태를 확인했습니다')); return;
      case 'rebase_base': await act('rebase', 'git.repo.merge', { ref: s.base, how: 'rebase' }); return;
      case 'merge_base': await act('merge', 'git.repo.merge', { ref: s.base }); return;
      case 'stash': if (await act('stash', 'git.repo.stash', { action: 'push' })) say(t('변경을 임시 보관했습니다'), { label: t('목록 보기'), run: () => nav?.('stashes') }); return;
      case 'create_pr': nav?.('create_pr'); return;
      case 'amend': {
        const m = String(R.current.msg).trim() || [s.lastCommit?.subject, s.lastCommit?.body].filter(Boolean).join('\n\n');
        if (s.lastPushed && !await ask(M.CONFIRM.amend_pushed)) return;
        if (await act('commit', 'git.repo.commit', { message: m, amend: true, confirm: true })) setMsg('');
        return;
      }
      case 'undo_commit': {
        if (s.lastPushed && !await ask(M.CONFIRM.undo_pushed)) return;
        const r = await act('commit', 'git.repo.commit.undo', { confirm: true });
        if (r && !String(R.current.msg).trim()) setMsg(r.message || '');
        return;
      }
      case 'op_continue': await act('operation', 'git.repo.operation', { action: 'continue' }); return;
      case 'op_abort': if (await ask(M.CONFIRM.abort)) await act('operation', 'git.repo.operation', { action: 'abort', confirm: true }); return;
      case 'op_skip': if (await ask(M.CONFIRM.skip)) await act('operation', 'git.repo.operation', { action: 'skip', confirm: true }); return;
      default:
    }
  }, [act, say, loadPr]);

  return { ctx, st, err, busy, opErr, setOpErr, notes, setNotes, msg, setMsg, gen, setGen, genErr, setGenErr, toast, setToast, say, pr, prErr, prLoading, loadPr, branchDiff, base, setBase, refresh, act, discard, undoDiscard, stage, unstage, resolve, canPr, primary, menu, run };
}
export type Git = ReturnType<typeof useGit>;
