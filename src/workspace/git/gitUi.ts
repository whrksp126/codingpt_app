// gitUi.ts — Git 화면(변경·PR)의 열림 상태(모듈 스토어). 여는 곳 = 워크스페이스 헤더 · 호스트 화면 메뉴 · 작업 상세 · 팔레트.
import { useSyncExternalStore } from 'react';
import { collapseKeyAssist } from '../../components/keyboard/KeyAssist';

export type GitTab = 'changes' | 'pr';
export type GitTarget = { wsId: string; name: string; cwd: string; host: number };
let state: { target: GitTarget | null; tab: GitTab; gen: number } = { target: null, tab: 'changes', gen: 0 };
const listeners = new Set<() => void>();
const set = (p: Partial<typeof state>) => { state = { ...state, ...p }; listeners.forEach((f) => { try { f(); } catch (_) { /* noop */ } }); };
const sub = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useGitUi = () => useSyncExternalStore(sub, () => state);
export function openGit(target: GitTarget, tab: GitTab = 'changes'): void { collapseKeyAssist(); set({ target, tab, gen: state.gen + 1 }); }
export function closeGit(): void { if (state.target) set({ target: null }); }
export function setGitTab(tab: GitTab): void { set({ tab }); }
let backFn: (() => boolean) | null = null;
export function setGitBackHandler(fn: (() => boolean) | null): void { backFn = fn; }
/** 하드웨어 뒤로 — 시트 → 상세 → 허브 → 닫기. */
export function handleGitBack(): boolean { return state.target && backFn ? backFn() : false; }
/** 워크스페이스 메타 → 대상. 폴더·PC 가 없으면 null. */
export function gitTargetOf(w: any, name?: string): GitTarget | null {
  if (!w || w.localPath == null || w.hostDeviceId == null) return null;
  return { wsId: w.id, name: name || w.name || '', cwd: String(w.localPath), host: Number(w.hostDeviceId) };
}
