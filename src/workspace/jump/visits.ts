// visits.ts — 이 기기에서 마지막으로 본 시각(워크스페이스·탭). "최근" 과 호스트 화면 정렬이 쓴다(PC visits.js 와 같은 열쇠).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteVisit } from '../../palette/jump';
import * as T from '../tiling';

const KEY = 'cpt.visits.v1';
let map: Record<string, number> = {};
let loaded: Promise<void> | null = null;
let last = '';
let timer: ReturnType<typeof setTimeout> | null = null;
export function loadVisits(): Promise<void> {
  if (!loaded) loaded = AsyncStorage.getItem(KEY).then((raw) => { const v = raw ? JSON.parse(raw) : null; if (v && typeof v === 'object') map = { ...v, ...map }; }).catch(() => {});
  return loaded;
}
export function visitedAt(key: string): number { return map[key] || 0; }
export function tabKey(wsId: string, leaf: any, tab: any | null): string {
  const h = tab || leaf;
  if (tab && typeof tab.win === 'number') return `${wsId}|t:${tab.win}`;
  if (h.kind === 'chat' && h.threadId) return `${wsId}|c:${h.threadId}`;
  return `${wsId}|p:${(tab && tab.tid) || leaf.id}`;
}
/** 지금 보이는 탭의 열쇠. */
export function currentTabKey(wsId: string | null, rt: { layout: any; focusId: string | null } | null): string | null {
  if (!wsId || !rt || !rt.layout) return null;
  const leaf: any = T.findLeaf(rt.layout, rt.focusId || T.firstLeafId(rt.layout) || '');
  if (!leaf) return null;
  if (leaf.kind === 'terminal') { const t = (leaf.tabs || [])[leaf.active]; return t ? tabKey(wsId, leaf, t) : null; }
  return tabKey(wsId, leaf, null);
}
export function noteCurrent(wsId: string | null, key: string | null): void {
  if (!wsId) return;
  const sig = `${wsId}\n${key}`;
  if (sig === last) return;
  last = sig;
  const now = Date.now();
  map = noteVisit(map, wsId, now, 300);
  if (key) map = noteVisit(map, key, now, 300);
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void loadVisits().then(() => AsyncStorage.setItem(KEY, JSON.stringify(map)).catch(() => {})); }, 800);
}
