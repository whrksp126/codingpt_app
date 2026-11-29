// homeUi.ts — 폰 홈(하단 탭)의 열림·탭 상태(모듈 스토어). 여는 쪽이 헤더·뒤로 가기·딥링크로 흩어져 있다.
import { useSyncExternalStore } from 'react';
import { getChannels, openChannels, closeChannels } from '../channels/channelStore';
import { closeTasksDashboard } from '../tasks/tasksUi';
import { closeIssues } from '../issues/issuesUi';
import { collapseKeyAssist } from '../../components/keyboard/KeyAssist';

export type HomeTab = 'feed' | 'bots' | 'agents' | 'usage' | 'automations';
export const HOME_TAB_BAR_HEIGHT = 52;

//  앱을 켜면 홈부터(Orca 모바일과 같다). 워크스페이스로 들어가면 닫힌다. 태블릿은 HomeHost 가 그리지 않는다.
let S: { open: boolean; tab: HomeTab } = { open: true, tab: 'feed' };
const listeners = new Set<() => void>();
function set(p: Partial<typeof S>) { S = { ...S, ...p }; listeners.forEach((fn) => { try { fn(); } catch (_) { /* noop */ } }); }
const sub = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function getHome() { return S; }
export function useHome() { return useSyncExternalStore(sub, getHome); }

export function openHome(tab?: HomeTab): void {
  collapseKeyAssist();
  closeTasksDashboard(); closeIssues(); closeChannels();
  set({ open: true, tab: tab || S.tab });
}
export function closeHome(): void { if (S.open) set({ open: false }); }
/** 탭 고르기. 봇 탭은 봇 장소(ChannelsHost)를 그대로 쓴다 — 목록 위에 탭바가 남는다. */
export function selectHomeTab(tab: HomeTab): void {
  set({ open: true, tab });
  if (tab === 'bots') openChannels(); else if (getChannels().open) closeChannels();
}
/** 하드웨어 뒤로 — 워크스페이스 → 홈, 홈의 다른 탭 → 피드. 피드면 false(종료 확인으로). */
export function handleHomeBack(): boolean {
  if (!S.open) { openHome('feed'); return true; }
  if (S.tab !== 'feed') { set({ tab: 'feed' }); return true; }
  return false;
}
