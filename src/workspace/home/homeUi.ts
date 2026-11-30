// homeUi.ts — 폰 홈(하단 탭)·호스트 화면의 열림 상태(모듈 스토어). 여는 쪽이 헤더·뒤로 가기·딥링크로 흩어져 있다.
import { useSyncExternalStore } from 'react';
import { getChannels, openChannels, closeChannels } from '../channels/channelStore';
import { closeTasksDashboard } from '../tasks/tasksUi';
import { closeIssues } from '../issues/issuesUi';
import { collapseKeyAssist } from '../../components/keyboard/KeyAssist';

export type HomeTab = 'feed' | 'bots' | 'agents' | 'usage' | 'automations';
export const HOME_TAB_BAR_HEIGHT = 52;

//  앱을 켜면 홈부터(Orca 모바일과 같다). 워크스페이스로 들어가면 닫힌다. 태블릿은 HomeHost 가 그리지 않는다.
//  host = 호스트 화면(그 PC 의 워크스페이스 목록). 홈 위에 겹치고, 뒤로 가면 홈이다.
let S: { open: boolean; tab: HomeTab; host: string | null } = { open: true, tab: 'feed', host: null };
//  호스트 화면에서 워크스페이스로 들어갔으면, 뒤로는 그 호스트 화면으로(Orca: session → /h/[hostId]).
let backHost: string | null = null;
const listeners = new Set<() => void>();
function set(p: Partial<typeof S>) { S = { ...S, ...p }; listeners.forEach((fn) => { try { fn(); } catch (_) { /* noop */ } }); }
const sub = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function getHome() { return S; }
export function useHome() { return useSyncExternalStore(sub, getHome); }

export function openHome(tab?: HomeTab): void {
  collapseKeyAssist();
  closeTasksDashboard(); closeIssues(); closeChannels();
  backHost = null;
  set({ open: true, tab: tab || S.tab, host: null });
}
export function openHostScreen(id: string): void {
  collapseKeyAssist();
  closeTasksDashboard(); closeIssues(); closeChannels();
  set({ open: true, host: String(id) });
}
export function closeHostScreen(): void { if (S.host) set({ host: null }); }
export function closeHome(): void { if (S.open) { backHost = S.host; set({ open: false, host: null }); } }
/** 탭 고르기. 봇 탭은 봇 장소(ChannelsHost)를 그대로 쓴다 — 목록 위에 탭바가 남는다. */
export function selectHomeTab(tab: HomeTab): void {
  set({ open: true, tab, host: null });
  if (tab === 'bots') openChannels(); else if (getChannels().open) closeChannels();
}
/** 하드웨어 뒤로 — 워크스페이스 → (왔던 호스트 화면) → 홈, 홈의 다른 탭 → 피드. 피드면 false(종료 확인으로). */
export function handleHomeBack(): boolean {
  if (!S.open) { const h = backHost; backHost = null; if (h) openHostScreen(h); else openHome('feed'); return true; }
  if (S.host) { set({ host: null }); return true; }
  if (S.tab !== 'feed') { set({ tab: 'feed' }); return true; }
  return false;
}
