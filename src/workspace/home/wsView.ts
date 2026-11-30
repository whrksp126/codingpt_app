// 워크스페이스 목록 보기 설정 — 판정만(순수). Orca WorkspaceOptions 의 정렬·필터·카드 모양을 우리 목록에 맞춘 것.
// ⚠ PC(codingpt_pc/src/js/sidebar-view.js)에 같은 구현이 있고 대조 테스트(test/sidebar-view.mjs)가 비교한다.
export type WsSort = 'manual' | 'activity' | 'recent' | 'name';
export type WsView = { sort: WsSort; hideOffline: boolean; hideIdle: boolean; unreadOnly: boolean; compact: boolean };
export type WsViewItem = { id: string; name: string; pinned?: boolean; at?: number; attention?: boolean; unread?: boolean; online?: boolean; live?: boolean; active?: boolean };

export const SORTS: WsSort[] = ['manual', 'activity', 'recent', 'name'];
export const DEFAULT_VIEW: WsView = { sort: 'manual', hideOffline: false, hideIdle: false, unreadOnly: false, compact: false };

export function normView(v: unknown): WsView {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<WsView>;
  return {
    sort: SORTS.includes(o.sort as WsSort) ? (o.sort as WsSort) : 'manual',
    hideOffline: !!o.hideOffline, hideIdle: !!o.hideIdle, unreadOnly: !!o.unreadOnly, compact: !!o.compact,
  };
}
export function activeFilters(view: WsView): number {
  return (view.hideOffline ? 1 : 0) + (view.hideIdle ? 1 : 0) + (view.unreadOnly ? 1 : 0);
}
/** 거르고 줄 세운다. 지금 보고 있는 것은 거르지 않는다(눈앞의 것이 목록에서 사라지면 길을 잃는다). 고정은 늘 위. */
export function viewList<I extends WsViewItem>(items: I[], view: WsView): I[] {
  type R = { x: I; i: number };
  const kept: R[] = (items || []).map((x, i) => ({ x, i })).filter(({ x }) => x.active || (
    !(view.hideOffline && x.online === false) && !(view.hideIdle && !x.live) && !(view.unreadOnly && !x.unread && !x.attention)));
  const pin = (r: R) => (r.x.pinned ? 0 : 1);
  const name = (r: R) => String(r.x.name || '').toLowerCase();
  const rank = (r: R) => (r.x.attention ? 0 : r.x.unread ? 1 : r.x.live ? 2 : 3);
  kept.sort((a, b) => {
    const p = pin(a) - pin(b);
    if (p) return p;
    if (view.sort === 'name') return name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : a.i - b.i;
    if (view.sort === 'recent') return ((b.x.at || 0) - (a.x.at || 0)) || (a.i - b.i);
    if (view.sort === 'activity') return (rank(a) - rank(b)) || ((b.x.at || 0) - (a.x.at || 0)) || (a.i - b.i);
    return a.i - b.i;
  });
  return kept.map((r) => r.x);
}
