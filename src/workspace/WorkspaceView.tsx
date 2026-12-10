import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, View, Text, Pressable, PanResponder, LayoutChangeEvent, useWindowDimensions, ActivityIndicator, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openHome } from './home/homeUi';
import { DotsThree, GitBranch, SidebarSimple, House, Bell, Plus, Folder, CheckCircle, ClockCounterClockwise, NotePencil } from '../components/icons';
import IdeBody from './IdeBody';
import AsyncStorage from '@react-native-async-storage/async-storage';
import PressableScale from '../components/ui/PressableScale';
import { IconButton, Button, EmptyState } from '../components/ui';
import { openAuto } from './auto/autoApi';
import { v2, tint } from '../theme/v2Tokens';
import { useWorkspaceShell } from '../contexts/WorkspaceShellContext';
import { useDrawer } from '../contexts/DrawerContext';
import { useResponsive } from '../hooks/useResponsive';
import * as T from './tiling';
import hostUpdating from './hostUpdating';
import appUpdate from '../services/appUpdate';
import type { TilingNode, Leaf } from './tiling';
import PaneView, { PaneCallbacks, PreviewHostLayer } from './PaneView';
import { paneAt, dropZone, getPaneRect, tabInsertAt, measureAll, setDragSrc, getTabScroller, DropZone } from './paneRegistry';
import daemonService from '../services/daemonService';
import notificationService from '../services/notificationService';
import type { WorkspaceMeta } from '../services/workspaceService';
import { openNotifPanel } from '../components/NotificationsPanel';
import { getIdeControl } from './uiControls';
import { collapseKeyAssist } from '../components/keyboard/KeyAssist';
import { LinkBreak } from '../components/icons';
import AddTerminalMenu from './AddTerminalMenu';
import AddSurfaceSheet from './AddSurfaceSheet';
import { openGit, gitTargetOf } from './git/gitUi';
import { MenuSheet, TextSheet, type MenuItem } from './git/GitSheets';
import QuickSheet from './start/QuickSheet';
import CrewStrip from './start/CrewStrip';
import { hostHasStart } from './start/startApi';
import { openVault } from './conv/convUi';
import PortsSheet from './PortsSheet';
import { getTermInsert } from './uiControls';
import DictateSheet from './DictateSheet';
import FloatTerminal from './FloatTerminal';
import NotesSheet, { hostHasNotes, type NotesTarget } from './notes/NotesSheet';
import { openJump, setJumpWorkspace } from './jump/jumpUi';
import { commandById, commandForCombo } from '../palette/commands';
import { bindings as shortcutBindings } from '../palette/shortcuts';
import { requestSettingsSection } from '../components/SettingsModal';
import * as i18n from '../i18n/index.ts';
import { openTasksDashboard, openNewTask } from './tasks/tasksUi';
import { openDispatch } from './dispatch/dispatchFlow';
import { useTasksVersion, findRunByTerminal } from './tasks/useTasks';
import { isTaskWorkspace } from '../services/taskService';
import { tx } from '../text';
import { TASKS_TEXT } from '../text/tasks';
import convService from '../services/convService';
import { findChat, newChatTab } from './conv/convTabs';

const TASKS_TX = tx(TASKS_TEXT);

const C = v2.colors;

// pane 헤더(탭바) 높이 — 탭바 드롭존 판정과 가장자리 존 계산에 사용(PC .pane-head 미러).
//  PaneView PaneHeader/SimpleHeader 높이(32, 설계 §0.8)와 반드시 같은 값.
const HEAD_H = 32;

// R1: 좁은 화면 임계 폭(dp) — 창 폭이 이 값 미만이면 통합 추가(smartAdd)가 분할 대신
//  터미널 pane 의 혼합 탭으로 편입한다(모바일 세로에서 상하/좌우 분할이 불편). 폰/태블릿
//  구분이 아니라 "실제 창 폭" 기준(태블릿 세로도 좁으면 탭, 가로로 넓어지면 분할).
const NARROW_W = 720;

interface DragMeta { srcId: string; label: string; tabIndex: number }
// 드롭 판정 결과 — zone 'tabbar' 는 터미널 탭 순서 재배치/삽입(인서트 라인 표시).
interface DropSpec { paneId: string; zone: DropZone | 'tabbar'; index?: number; lineX?: number }

// main-top 상단 컨트롤 버튼 = 공용 IconButton(36 시각 · 44 히트 · text2 아이콘, 설계 §0.8).

// (헤더의 작업 현황판 아이콘은 없앴다 — 진입은 사이드바 `내 PC ▸ 진행 현황` 하나로. PC 제목줄 아이콘 제거(2026-09-29
//  사용자 지시)와 같은 규칙: 같은 곳으로 가는 입구가 둘이면 어느 쪽이 정본인지 헷갈린다.)

// 작업 워크스페이스를 보고 있을 때 헤더의 `작업: {제목}` 배지 + [현황판](설계 §4). 제목은 봉인 task.list 에서만 온다.
function TaskWsBadge({ localPath }: { localPath: string }) {
  const C = v2.colors;
  useTasksVersion();
  const hit = findRunByTerminal(localPath, null);
  return (
    <PressableScale scaleTo={0.97} onPress={() => openTasksDashboard(hit ? { taskId: hit.task.id, runId: hit.runId, host: hit.host } : null)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, paddingHorizontal: 8, paddingVertical: 3, borderRadius: v2.radius.sm, backgroundColor: C.elevated2 }}>
        {hit ? <Text numberOfLines={1} style={{ color: C.text2, fontSize: v2.font.size.caption, maxWidth: 150 }}>{TASKS_TX.taskBadge(hit.task.title)}</Text> : null}
        <Text style={{ color: C.text, fontSize: v2.font.size.caption, fontWeight: '500' }}>{TASKS_TX.backToDashboard}</Text>
      </View>
    </PressableScale>
  );
}

// 빈 화면 — 열어둔 워크스페이스가 없을 때. 두 경우를 구분해야 한다:
//  · hasAny=false : 아직 등록한 워크스페이스가 없음 → 정식 생성 시트를 연다.
//  · hasAny=true  : 목록엔 있는데 선택만 안 된 상태 → 목록을 여는 버튼.
function EmptyWorkspace({ hasAny, onOpenList, onCreate }: { hasAny: boolean; onOpenList: () => void; onCreate: () => void }) {
  const title = hasAny ? i18n.t('열어둔 워크스페이스가 없어요') : i18n.t('아직 워크스페이스가 없어요');
  const desc = hasAny
    ? i18n.t('목록에서 워크스페이스를 고르면 터미널과 편집기가 열려요.')
    : i18n.t('PC에 있는 프로젝트 폴더를 선택해 워크스페이스를 만드세요.');
  // 빈 상태 단일 패턴(설계 §0.6) — 위쪽 1/3 · 제목 text2 · 설명 textDim · 버튼 1개.
  return (
    <EmptyState
      title={title}
      sub={desc}
      action={{ label: hasAny ? i18n.t('워크스페이스 목록 열기') : i18n.t('워크스페이스 추가'), onPress: () => (hasAny ? onOpenList() : onCreate()), variant: 'primary' }}
    />
  );
}

// ★ TUI ↔ Chat 토글은 **여기(main-top)에 없다.** 2026-07-27 오전에 사용자 요구("메인 영역 기준 우측
//  상단")를 앱 헤더로 잘못 읽어 전역 1개로 옮겼다가 같은 날 되돌렸다 — 원래 의도는 **터미널 pane 본문의
//  우측 상단**이고, 렌더 정본은 `PaneView`(pane 마다 자기 것) + `chat/ModeToggle`(절대배치 오버레이)다.
//  헤더로 올리면 pane 이 둘 이상일 때 "어느 터미널의 모드인가"가 화면에서 사라지고, 그 결함을 메우려고
//  대상 폴백·포커스 이동 규칙을 계속 덧붙여야 했다. 여기에 다시 만들지 말 것(uiControls 의 모드 채널도
//  같은 이유로 삭제했다 — pane 이 자기 setTabMode 를 직접 호출한다).

// WorkspaceView — PC workspace-view.js 미러.
//   main-top 헤더 + 타일 pane 그리드(재귀 split). P2: 분할선 드래그 없음(정적 ratio, P3 에서 추가).
export default function WorkspaceView() {
  const S = useWorkspaceShell();
  const { isWide } = useResponsive();
  const { open: drawerOpen, openDrawer, dockedOpen, toggleDocked } = useDrawer();
  const ws = S.activeWs();
  const rt = ws ? S.wsRuntime(ws.id) : null;
  // ── 워크스페이스 전환을 즉시로 (2026-08-15 사용자 지적: "새로 그리는 것 같다") ──────
  //  예전엔 pane 트리 하나만 `key={ws.id}` 로 그렸다 → 워크스페이스를 바꿀 때마다 그 안의
  //  **터미널 WebView 가 전부 언마운트/재생성**됐다(웹뷰 생성 + xterm 로드 + 스트림 재부착 +
  //  스크롤백 재생). 화면이 뜨기까지 눈에 보이는 공백이 생기는 원인이 이것이다.
  //  → 최근 본 워크스페이스의 트리를 **띄운 채로 겹쳐 둔다**. 전환은 맨 위로 올리는 일이 된다.
  //  ⚠ 숨기는 방법이 중요하다: display:none 은 레이아웃을 0 으로 만들어 터미널이 0열로 리사이즈된다.
  //   opacity:0 은 터치 계층을 재우지만 숨긴 트리는 어차피 pointerEvents="none" 이라 무해하다
  //   → **opacity 0 + pointerEvents none + zIndex**(아래 keptTrees 렌더 주석에 근거).
  //  ⚠ 렌더 배열 순서는 **고정**한다(2026-08-15 2차 지적 "여전히 새로 그리는 느낌"): MRU 순으로
  //   배열을 재정렬하면 React 가 네이티브 자식 View 를 뺐다 다시 꽂는 move 를 내보내고, WebView 는
  //   detach/attach 에서 서피스를 다시 만들어 깜빡인다. LRU 추적(keptRef)과 렌더 순서(orderRef)를
  //   분리해 겹침은 zIndex 로만 정한다.
  const KEEP = 3;
  const keptRef = useRef<string[]>([]);
  const orderRef = useRef<string[]>([]);
  if (ws && keptRef.current[0] !== ws.id) {
    keptRef.current = [ws.id, ...keptRef.current.filter((id) => id !== ws.id)].slice(0, KEEP);
    orderRef.current = [...orderRef.current.filter((id) => keptRef.current.includes(id)),
      ...(orderRef.current.includes(ws.id) ? [] : [ws.id])];
  }
  const keptTrees = orderRef.current
    .map((id) => ({ id, w: S.workspaces.find((x) => x.id === id), r: S.wsRuntime(id) }))
    .filter((t) => t.w && t.r) as { id: string; w: WorkspaceMeta; r: NonNullable<ReturnType<typeof S.wsRuntime>> }[];
  // 창 폭 — smartAdd 의 좁은 화면 판정(R1). 회전/멀티태스킹으로 바뀌면 다음 추가부터 반영.
  const { width: winW } = useWindowDimensions();

  const showOpen = !isWide || !dockedOpen;
  const unreadTotal = S.notifications.filter((n) => !n.read).length;

  const onOpenSidebar = () => (isWide ? toggleDocked() : openDrawer());
  // 팔레트 명령 표는 한 번만 만든다(useMemo) → 그때의 함수를 굳히지 않도록 ref 로 최신을 본다.
  //  smartAdd 는 아래에서 정의되므로 ref 가 정의 순서 문제도 함께 푼다.
  const onOpenSidebarRef = useRef(onOpenSidebar);
  onOpenSidebarRef.current = onOpenSidebar;
  const setTreeOpenRef = useRef<((fn: (v: boolean) => boolean) => void) | null>(null);
  const smartAddRef = useRef<((kind: T.PaneKind, launchAgent?: string, url?: string, launchArgs?: string[]) => void) | null>(null);
  // 채팅(채팅 v2) — 서버가 껐으면(킬스위치) 새 채팅 입구를 전부 감춘다. 모름(구 back)은 감추지 않는다.
  const convOff = useSyncExternalStore(convService.subscribeHostCaps, convService.serverDisabledConv);
  const convOffRef = useRef(convOff); convOffRef.current = convOff;
  // 활성 워크스페이스 호스트 오프라인 — 입력 차단 오버레이 + 전환 유도(명시 false 일 때만).
  const hostOffline = !!ws && S.isLocal(ws) && ws.hostOnline === false;
  // 앱 업데이트 스트립이 떠 있으면 PC 스트립을 그 위로 올린다(둘이 겹치지 않게).
  useSyncExternalStore(appUpdate.subscribe, appUpdate.getSnapshot);
  const appUpdateVisible = appUpdate.shouldPrompt();
  // "터미널 추가 ▾" 드롭다운 — [터미널] + 이 PC 에 설치된 에이전트.
  const [addMenu, setAddMenu] = useState(false);
  // 헤더 [+] 팝오버 — PC처럼 버튼 바로 아래에 표면 4종을 표시. 터미널·웹뷰는 여기서 곧바로 만들지 않고 **기존 메뉴**로
  //  넘긴다(에이전트 목록 / 열린 포트 목록). 그 두 시트가 정본이라 여기서 다시 구현하지 않는다.
  const [addSheet, setAddSheet] = useState(false);
  // 열린 포트 시트 — 헤더 [웹뷰] 버튼과 팔레트 `ws.ports` 가 같은 것을 연다.
  const [portsSheet, setPortsSheet] = useState(false);
  // 명령 팔레트(2026-08-04) — 워크스페이스 단위(사용자 확정): 기본 모드가 파일 열기라 워크스페이스가
  //  없으면 보여줄 것이 없고, `>` 명령도 대부분 이 워크스페이스의 터미널·탭에서 벌어진다.
  //  그래서 버튼도 여기(추가 버튼들 옆)에 있고 사이드바 토글 줄이 아니다.

  // ── pane/탭 드래그 상태 ── (그립 PanResponder 는 최초 cb 를 캡처하므로 콜백은 stable, 값은 ref/state)
  const dragMetaRef = useRef<DragMeta | null>(null);
  const [finger, setFinger] = useState<{ x: number; y: number } | null>(null);
  const fingerRef = useRef<{ x: number; y: number } | null>(null);
  // 드래그 중 탭바 끝단 자동 스크롤 타이머 — 일반 DnD 처럼 끝에 대면 가려진 탭이 나타난다.
  const autoScrollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopAutoScroll = () => {
    if (autoScrollTimerRef.current) { clearInterval(autoScrollTimerRef.current); autoScrollTimerRef.current = null; }
  };
  useEffect(() => () => stopAutoScroll(), []);
  const gridOriginRef = useRef({ x: 0, y: 0 });
  const gridRef = useRef<View>(null);
  // 드롭 판정/적용 콜백이 항상 최신 상태를 보도록 ref 경유(stale 클로저 방지).
  const rtRef = useRef(rt); rtRef.current = rt;
  const wsRef = useRef(ws); wsRef.current = ws;
  const SRef = useRef(S); SRef.current = S;
  const winWRef = useRef(winW); winWRef.current = winW;
  const claimingRef = useRef<Set<number>>(new Set());

  // 손가락 좌표 → 드롭 판정 — PC workspace-view.js update() 미러.
  //  · 터미널 탭 드래그 + 대상=터미널 pane + 탭바 밴드 안 = 'tabbar'(삽입 인덱스/인서트 라인)
  //  · 본문 = 가장자리 25% 방향 존 / 가운데 center. 헤더 밴드(비탭바)는 center.
  const computeDrop = useCallback((meta: DragMeta, x: number, y: number): DropSpec | null => {
    const layout = rtRef.current?.layout;
    if (!layout || !isFinite(x) || !isFinite(y)) return null;
    const target = paneAt(x, y, (id) => !!T.findLeaf(layout, id)); // 지금 워크스페이스의 pane 만
    if (!target) return null;
    const r = getPaneRect(target);
    if (!r) return null;
    const srcLeaf = T.findLeaf(layout, meta.srcId);
    const targetLeaf = T.findLeaf(layout, target);
    if (!srcLeaf || !targetLeaf) return null;
    const tabDrag = meta.tabIndex >= 0 && srcLeaf.kind === 'terminal';
    // IDE/프리뷰 pane 통째 드래그도 터미널 pane 탭바에선 "탭 편입"이므로 인서트 라인을 보여준다
    //  (PC canTabbar 미러 — 없으면 편입 위치를 예측할 수 없다).
    //  ⚠ 종류를 손으로 나열하지 않는다 — `emulator` 가 여기 빠져 있어서 모바일 화면 pane 을 탭바에
    //   끌어다 놔도 인서트 라인이 안 나왔다(= 편입될 자리를 예측할 수 없었다).
    const paneJoin = meta.tabIndex < 0 && T.canBeTab(srcLeaf.kind);
    if ((tabDrag || paneJoin) && targetLeaf.kind === 'terminal' && y >= r.y && y <= r.y + HEAD_H) {
      const ins = tabInsertAt(target, x, targetLeaf.tabs.length);
      return { paneId: target, zone: 'tabbar', index: ins.index, lineX: ins.lineX };
    }
    const zone: DropZone = y > r.y + HEAD_H ? dropZone(target, x, y) : 'center';
    return { paneId: target, zone };
  }, []);

  // 드롭 적용 — PC finish() 의 4 갈래 미러(reorderTab/moveTabToIndex/moveTab/moveTabToNewSplit/movePane).
  //  독립 세션 구조라 pane 간 탭 이동은 데몬 terminal.move(tmux move-window) 를 먼저 수행한 뒤 트리를 갱신.
  const applyDrop = useCallback(async (meta: DragMeta, drop: DropSpec) => {
    const S2 = SRef.current; const ws2 = wsRef.current; const rt2 = rtRef.current;
    if (!ws2 || !rt2) return;
    const layout = rt2.layout;
    const src = T.findLeaf(layout, meta.srcId);
    if (!src) return;
    const wholePane = src.kind !== 'terminal' || meta.tabIndex < 0;
    if (wholePane) {
      // IDE/프리뷰 pane 을 터미널 pane 의 탭바/가운데에 드롭 = 그 pane 의 "탭"으로 편입(혼합 탭).
      const dstLeaf = T.findLeaf(layout, drop.paneId);
      const tab = T.canBeTab(src.kind) ? T.leafToTab(src) : null;
      if (
        tab &&
        dstLeaf && dstLeaf.kind === 'terminal' && drop.paneId !== meta.srcId &&
        (drop.zone === 'tabbar' || drop.zone === 'center')
      ) {
        const at = drop.zone === 'tabbar'
          ? Math.max(0, Math.min(dstLeaf.tabs.length, drop.index ?? dstLeaf.tabs.length))
          : dstLeaf.tabs.length;
        const dstTabs = [...dstLeaf.tabs];
        dstTabs.splice(at, 0, tab);
        S2.setTerminalTabs(dstLeaf.id, dstTabs, at);
        S2.closePane(ws2.id, meta.srcId, { keepTerminals: true }); // 터미널 없는 pane — 풀 영향 없음
        S2.focusPane(dstLeaf.id);
        return;
      }
      // 그 외 = pane 통째 — 가운데=스왑, 가장자리=그 방향 분할 이동.
      if (drop.paneId !== meta.srcId) {
        const side = drop.zone === 'center' || drop.zone === 'tabbar' ? null : (drop.zone as T.Side);
        S2.movePane(meta.srcId, drop.paneId, side);
      }
      return;
    }
    const term = src as T.TerminalLeaf;
    const i = meta.tabIndex;
    if (i < 0 || i >= term.tabs.length) return;
    const tab = term.tabs[i];
    const cwd = ws2.localPath || '';

    // 같은 pane 탭바 = 순서 재배치(PC reorderTab — 활성 탭 유지).
    if (drop.zone === 'tabbar' && drop.paneId === meta.srcId) {
      let to = drop.index ?? term.tabs.length;
      to = to > i ? to - 1 : to;
      to = Math.max(0, Math.min(term.tabs.length - 1, to));
      if (to === i) return;
      const activeTab = term.tabs[term.active];
      const tabs = [...term.tabs];
      const [t] = tabs.splice(i, 1);
      tabs.splice(to, 0, t);
      S2.setTerminalTabs(term.id, tabs, Math.max(0, tabs.indexOf(activeTab)));
      return;
    }
    // 자기 pane 가운데 = 변화 없음.
    if (drop.zone === 'center' && drop.paneId === meta.srcId) return;

    // src 에서 탭 제거(+비면 pane 닫기). 공유 풀 모델: 탭 이동 = 링크 이동 — win(풀 인덱스)은 불변,
    //  src pane 뷰에서 unview(풀 터미널 보존), dst pane 뷰는 select(=view, 링크+선택)가 담당.
    const isTerm = T.isTermTab(tab);
    const removeFromSrc = () => {
      const tabs = term.tabs.filter((_, k) => k !== i);
      let act = term.active;
      if (i < act) act -= 1; else if (act >= tabs.length) act = Math.max(0, tabs.length - 1);
      if (isTerm && typeof tab.win === 'number') daemonService.unviewTerminal(cwd, tab.win, term.id, ws2.hostDeviceId ?? null).catch(() => {});
      if (!tabs.length) {
        S2.setTerminalTabs(term.id, [], 0);
        S2.closePane(ws2.id, term.id, { keepTerminals: true }); // 터미널은 dst 로 이동했음 — 풀 보존
      } else {
        S2.setTerminalTabs(term.id, tabs, act);
      }
    };

    if (drop.zone === 'tabbar' || drop.zone === 'center') {
      // 다른 터미널 pane 으로 탭 이동(PC moveTab/moveTabToIndex) — 터미널 탭은 링크만 이동(내용 그대로),
      //  IDE/프리뷰 탭은 탭 객체째 이동(tid 유지 → 본문 상태는 새 pane 에서 재생성).
      const dst = T.findLeaf(layout, drop.paneId);
      if (!dst || dst.kind !== 'terminal') return;
      if (isTerm && typeof tab.win !== 'number') return; // 풀 window 미확보 탭('new')은 이동 불가
      // dst 에 이미 같은 탭이 있으면(중복 방지) 그 탭 활성화로 대체.
      const exist = isTerm
        ? dst.tabs.findIndex((t) => T.isTermTab(t) && t.win === tab.win)
        : dst.tabs.findIndex((t) => !T.isTermTab(t) && !!tab.tid && t.tid === tab.tid);
      if (exist >= 0) {
        S2.setTerminalTabs(dst.id, dst.tabs, exist);
        removeFromSrc();
        S2.focusPane(dst.id);
        return;
      }
      const at = drop.zone === 'tabbar'
        ? Math.max(0, Math.min(dst.tabs.length, drop.index ?? dst.tabs.length))
        : dst.tabs.length;
      const dstTabs = [...dst.tabs];
      dstTabs.splice(at, 0, { ...tab });
      S2.setTerminalTabs(dst.id, dstTabs, at); // active 변경 → TerminalPane effect3 이 view(select) 수행
      removeFromSrc();
      S2.focusPane(dst.id);
      return;
    }

    // 가장자리 = 탭을 새 분할 pane 으로(PC moveTabToNewSplit).
    if (term.tabs.length <= 1) {
      // 탭 1개 = pane 통째 이동(뷰 세션이 pane 을 따라가므로 tmux 조작 불필요).
      if (drop.paneId !== meta.srcId) S2.movePane(meta.srcId, drop.paneId, drop.zone as T.Side);
      return;
    }
    //  표면 ID(tid) 승계는 tabToLeaf 가 한다 — 탭→pane 전환에도 WebView/기기 선택이 유지된다.
    let leafNode = T.tabToLeaf(tab, T.newPaneId());
    if (!leafNode) {
      if (typeof tab.win !== 'number') return;
      leafNode = { id: T.newPaneId(), kind: 'terminal', tabs: [{ win: tab.win, title: tab.title }], active: 0 };
    }
    S2.insertLeaf(drop.paneId, drop.zone as Exclude<T.Side, null>, leafNode); // 새 pane 스트림이 열리며 링크 생성
    removeFromSrc();
  }, []);

  // cb 는 렌더 간 identity 를 유지해야 한다(useMemo) — 매 렌더 새 객체면 PaneView 의
  //  생성/시작 effect 들이 포커스 변화 같은 무관한 리렌더마다 재구독돼 진행 중 작업이 출렁인다.
  //  deps 의 ws?.id/localPath 는 워크스페이스 전환 시에만 바뀌므로 identity 는 사실상 유지되고,
  //  onNotify 는 ws 를 직접 캡처해 알림 귀속을 고정한다(wsRef.current 는 전환 직후 도착한 알림을
  //  새 워크스페이스로 오귀속시키던 버그). 그 외 최신 상태는 ref(wsRef/rtRef/SRef) 경유로 읽는다.
  const onDragEndCb = useCallback((x: number, y: number) => {
    const meta = dragMetaRef.current; dragMetaRef.current = null; setFinger(null);
    fingerRef.current = null;
    stopAutoScroll();
    setDragSrc(null); // 탭바 스크롤 잠금 해제 + 원본 탭 흐리기 해제
    if (!meta) return;
    const drop = computeDrop(meta, x, y);
    if (!drop) return;
    void applyDrop(meta, drop);
  }, [computeDrop, applyDrop]);
  // 웹뷰가 잡은 단축키를 실행할 함수(정의는 아래) — memo 순서 때문에 ref 로 잇는다.
  const [moreItems, setMoreItems] = useState<MenuItem[] | null>(null);
  const [renameSpec, setRenameSpec] = useState<any>(null);
  const runComboRef = useRef<(combo: string) => void>(() => { /* 준비 전 입력은 무시 */ });

  const cb: PaneCallbacks = React.useMemo(() => ({
    onFocus: (id: string) => SRef.current.focusPane(id),
    onClosePane: (id: string) => { const ws2 = wsRef.current; if (ws2) SRef.current.closePane(ws2.id, id); },
    onTabsChange: (id, tabs, active) => SRef.current.setTerminalTabs(id, tabs, active),
    onDragStart: (srcId: string, label: string, tabIndex: number) => {
      dragMetaRef.current = { srcId, label, tabIndex };
      measureAll(); // pane/탭 rect 일괄 재측정(스테일 좌표 방지)
      setDragSrc({ paneId: srcId, tabIndex }); // 탭바 스크롤 잠금 + 원본 탭 흐리기
      // 탭바 끝단 자동 스크롤 — 손가락이 정지해도 계속 스크롤돼야 하므로 move 이벤트가 아닌 타이머.
      //  스크롤 후엔 탭 rect 가 밀리므로 재측정 + finger 클론으로 인서트 라인 재계산 리렌더.
      stopAutoScroll();
      autoScrollTimerRef.current = setInterval(() => {
        const meta2 = dragMetaRef.current; const f = fingerRef.current;
        if (!meta2 || !f) return;
        const lay = rtRef.current?.layout;
        const target = paneAt(f.x, f.y, (id) => !!lay && !!T.findLeaf(lay, id));
        if (!target) return;
        const r = getPaneRect(target);
        if (!r || f.y < r.y || f.y > r.y + HEAD_H) return; // 탭바 밴드 안에서만
        const EDGE = 56;
        const dir = f.x < r.x + EDGE ? -1 : f.x > r.x + r.w - EDGE ? 1 : 0;
        if (!dir) return;
        if (getTabScroller(target)?.scrollBy(dir * 16)) {
          measureAll();
          setFinger((p) => (p ? { ...p } : p));
        }
      }, 50);
    },
    onDragMove: (x: number, y: number) => { fingerRef.current = { x, y }; setFinger({ x, y }); },
    onDragEnd: onDragEndCb,
    onPatch: (id: string, patch: Record<string, unknown>) => SRef.current.patchLeaf(id, patch),
    // 풀의 미배치 터미널 입양 — 'new' 탭이 풀에 이미 있는 터미널을 놔두고 새로 만드는 것을 방지.
    //  claimingRef: 동시 다발 pane 들이 같은 window 를 이중 입양하지 않게 5초 예약.
    claimPoolWin: async () => {
      const ws2 = wsRef.current; const rt2 = rtRef.current;
      if (!ws2 || !rt2) return null;
      try {
        const wins = await daemonService.listTerminals(ws2.localPath || '', ws2.hostDeviceId ?? null);
        const used = new Set<number>();
        T.eachLeaf(rt2.layout, (l) => { if (l.kind === 'terminal') { for (const t of l.tabs) if (typeof t.win === 'number') used.add(t.win); } });
        for (const w of wins) {
          if (!used.has(w.index) && !claimingRef.current.has(w.index)) {
            claimingRef.current.add(w.index);
            setTimeout(() => claimingRef.current.delete(w.index), 5000);
            return { index: w.index, name: w.name || '' };
          }
        }
      } catch (_) { /* 오프라인 → 생성 폴백 */ }
      return null;
    },
    // 터미널 0개 상태의 빈 pane 에서 "새 터미널" — 그 pane 에 'new' 탭 추가(호스트 오프라인이면 무시).
    onEmptyAddTerminal: (paneId: string) => {
      const ws2 = wsRef.current; const rt2 = rtRef.current; const S2 = SRef.current;
      if (!ws2 || !rt2) return;
      if (S2.isLocal(ws2) && ws2.hostOnline === false) return;
      const leaf = T.findLeaf(rt2.layout, paneId);
      if (!leaf || leaf.kind !== 'terminal') return;
      const tabs: T.TerminalTab[] = [...leaf.tabs, { win: 'new', title: '', fresh: true }];
      S2.setTerminalTabs(paneId, tabs, tabs.length - 1);
      S2.focusPane(paneId);
    },
    // 같은 빈 pane 의 "새 채팅" — 채팅을 쓸 수 없으면(서버 킬스위치) 콜백 자체를 주지 않아 버튼이 안 그려진다.
    ...(convOff ? {} : {
      onEmptyAddChat: (paneId: string) => {
        const ws2 = wsRef.current; const rt2 = rtRef.current; const S2 = SRef.current;
        if (!ws2 || !rt2) return;
        if (S2.isLocal(ws2) && ws2.hostOnline === false) return;
        const leaf = T.findLeaf(rt2.layout, paneId);
        if (!leaf || leaf.kind !== 'terminal') return;
        const tabs: T.TerminalTab[] = [...leaf.tabs, newChatTab()];
        S2.setTerminalTabs(paneId, tabs, tabs.length - 1);
        S2.focusPane(paneId);
      },
    }),
    // 채팅 → 터미널 이어가기: 새 터미널 탭을 열고, win 이 잡히면 PaneView 가 그 에이전트를 인자와 함께 실행한다.
    onRunInTerminal: (agent: string, args: string[]) => { smartAddRef.current?.('terminal', agent, undefined, args); },
    // 그 대화가 이미 열려 있으면 그 탭으로 — 같은 대화를 탭 두 개로 열지 않는다. exceptKey = 부른 탭 자신.
    onFocusChat: (threadId: string, exceptKey?: string) => {
      const rt2 = rtRef.current; const S2 = SRef.current;
      if (!rt2 || !rt2.layout) return false;
      const hit = findChat(rt2.layout, threadId);
      if (!hit) return false;
      const leaf = T.findLeaf(rt2.layout, hit.leafId);
      if (!leaf) return false;
      const key = leaf.kind === 'terminal' ? leaf.tabs[hit.index]?.tid : leaf.kind === 'chat' ? (leaf.tid || leaf.id) : null;
      if (exceptKey && key === exceptKey) return false;
      if (leaf.kind === 'terminal' && hit.index >= 0) S2.setTerminalTabs(leaf.id, leaf.tabs, hit.index);
      S2.focusPane(leaf.id);
      return true;
    },
    onNotify: (_id: string, win: number | null, title: string, body: string) => {
      if (!ws) return;
      // 서버 동기화 알림 — POST 는 fire-and-forget, 목록 반영은 서버 echo(notif_event new)가 담당.
      SRef.current.reportNotification({
        source: 'osc',
        title: title || ws.name,
        body,
        workspaceId: ws.id,
        wsName: ws.name,
        cwd: ws.localPath,
        win: typeof win === 'number' ? win : undefined,
      });
    },
    onTerminalRead: (_id: string, win: number) => {
      // 사용자가 실제로 이 터미널을 봤다 → (cwd,win) 알림 읽음. ws.localPath 는 캡처(onNotify 와 동일 이유).
      if (ws?.localPath) SRef.current.markScopeRead(ws.localPath, win);
    },
    // 채팅 도구 카드 "열기 ›" — ui_command 'ideOpen' 핸들러와 같은 규칙:
    //  IDE 표면(독립 pane 또는 혼합 탭)이 있으면 그 인스턴스에 라이브로 열고, 없으면 우측 분할로 만든다.
    onOpenLink: (url: string) => {
      //  localhost = PC 안의 서버 — 폰 브라우저로는 안 열린다. 프리뷰(포트 포워딩)로 연다.
      const rt2 = rtRef.current; const S2 = SRef.current;
      const focusId = rt2 ? (rt2.focusId || T.firstLeafId(rt2.layout)) : null;
      if (focusId && /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?:[:/?#]|$)/i.test(url)) {
        S2.insertLeaf(focusId, 'right', { id: T.newPaneId(), kind: 'preview', url });
        return;
      }
      Linking.openURL(url).catch(() => {});
    },
    onOpenFileInIde: (relPath: string, line?: number) => {
      const rt2 = rtRef.current; const S2 = SRef.current;
      if (!rt2 || !relPath) return;
      let ideLeafId: string | null = null;
      let ideTabKey: string | null = null;
      T.eachLeaf(rt2.layout, (l) => {
        if (ideLeafId || ideTabKey) return;
        if (l.kind === 'ide') { ideLeafId = l.id; return; }
        if (l.kind === 'terminal') {
          const t = (l.tabs || []).find((x) => x.kind === 'ide');
          if (t) ideTabKey = t.tid || `ide:${t.openPath ?? ''}`;
        }
      });
      const key = ideLeafId || ideTabKey;
      if (key) {
        getIdeControl(key)?.openFile(relPath, line);
        if (ideLeafId) { S2.patchLeaf(ideLeafId, { openPath: relPath }); S2.focusPane(ideLeafId); }
        return;
      }
      const anchor = rt2.focusId || T.firstLeafId(rt2.layout);
      if (!anchor) return;
      S2.insertLeaf(anchor, 'right', { id: T.newPaneId(), kind: 'ide', openPath: relPath } as Leaf);
    },
    // 터미널·에디터 웹뷰가 잡은 하드웨어 키보드 ⌘ 조합(palette/webviewKeys.ts 규칙).
    //  실행 함수는 아래에서 정의되므로 ref 로 받는다 — 이 memo 는 그보다 먼저 만들어진다.
    onAppKey: (combo: string) => { runComboRef.current(combo); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [onDragEndCb, ws?.id, ws?.localPath, convOff]);

  // ── 통합 추가(터미널/IDE/웹뷰) — 활성 pane 의 크기·비율로 배치를 자동 결정 + 새 요소 자동 포커스.
  //  · 절반이 최소 크기 이상인 축을 분할(둘 다 되면 긴 축): 가로=우측, 세로=아래.
  //  · 둘 다 부족하고 활성 pane 이 터미널 pane 이면 같은 영역에 탭으로 추가(혼합 탭 — IDE/웹뷰 포함).
  //  launchAgent: 'claude'|'codex'… — 터미널을 만든 뒤 그 에이전트를 실행(win 확정 시 PaneView 가 수행).
  // ── 명령 팔레트가 쓰는 것들 ──────────────────────────────────────────────
  // 팔레트는 화면 조립을 모른다. "이 파일을 열어라 / 이 탭으로 가라 / 이 명령을 실행하라"만 말하고
  //  **어디에 어떻게**는 여기가 정한다 — 탭 탭하기·드래그·채팅의 "열기"와 같은 길을 타야
  //  한 곳만 고쳐도 전부 맞는다.

  /** 명령 실행 — 헤더 버튼·시트와 **같은 함수**를 부른다(코드를 한 벌 더 쓰지 않는다). */
  const setNotesRef = useRef<((t: NotesTarget | null) => void) | null>(null);
  const paletteCommands = useMemo<Record<string, () => void>>(() => ({
    // smartAdd 는 아래에서 정의된다 → ref 로 부른다(정의 순서에 묶이지 않게).
    'ws.addTerminal': () => smartAddRef.current?.('terminal'),
    'ws.addIde': () => setTreeOpenRef.current?.((v: boolean) => !v),   // IDE 해체 — 파일 트리 토글
    'ws.addPreview': () => smartAddRef.current?.('preview'),
    'ws.addEmulator': () => smartAddRef.current?.('emulator'),
    'ws.addChat': () => smartAddRef.current?.('chat'),
    'ws.ports': () => setPortsSheet(true),
    'git.changes': () => { const w = SRef.current.activeWs(); const g = gitTargetOf(w, w ? SRef.current.wsDisplayName(w) : ''); if (g) openGit(g); },
    'conv.vault': () => { const w = SRef.current.activeWs(); const g = gitTargetOf(w, w ? SRef.current.wsDisplayName(w) : ''); if (g) openVault(g); },
    'ws.notes': () => { const w = SRef.current.activeWs(); if (w && hostHasNotes(w.hostDeviceId ?? null) !== false) setNotesRef.current?.({ wsId: w.id, cwd: w.localPath || '', host: w.hostDeviceId ?? null }); },
    'git.checks': () => { const w = SRef.current.activeWs(); const g = gitTargetOf(w, w ? SRef.current.wsDisplayName(w) : ''); if (g) openGit(g, 'pr'); },
    'pane.close': () => SRef.current.closeFocused(),
    'sidebar.toggle': () => onOpenSidebarRef.current?.(),
    'notif.panel': () => openNotifPanel(),
    // 폰에는 "최근 알림으로 점프"가 따로 없다 — 알림 패널이 그 목록이다(같은 곳으로 보낸다).
    'notif.latestUnread': () => openNotifPanel(),
    'app.settings': () => SRef.current.openSettings(),
    'settings.shortcuts': () => { requestSettingsSection('shortcuts'); SRef.current.openSettings(); },
    // Agent Tasks — 앱 팔레트 이름은 `tasks.open`(설계 §9). PC 표의 `tasks.dashboard`/`tasks.new` 도 같은
    //  행동으로 받는다(표가 PC 와 합쳐지면 어느 id 로 와도 동작한다).
    'tasks.open': () => openTasksDashboard(),
    'tasks.dashboard': () => openTasksDashboard(),
    // 자동화 번들(automation-design.md §5.9) — 장소 열기 / 한 줄 지시 시트.
    'automations.open': () => { const h = Number(S.resolvedDeviceId()); if (h > 0) openAuto(h, null, { list: true }); },
    'dispatch.open': () => openDispatch(),
    'tasks.new': () => {
      const cur = SRef.current.activeWs();
      openNewTask(cur && !isTaskWorkspace(cur) ? { host: cur.hostDeviceId ?? null, workspaceId: cur.id } : null);
    },
    // ★ 작업 worktree 워크스페이스는 번호 선택에서 빠진다 — 기본 셀렉터(sortedWorkspaces)를 탄다(설계 §4).
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [
      `ws.select${n}`,
      () => { const w = SRef.current.sortedWorkspaces()[n - 1]; if (w) SRef.current.setActive(w.id); },
    ])),
  }), []);

  /** 지금 쓸 수 있나 — 범위(scope)와 화면 상태를 함께 본다. 못 쓰는 행은 흐리게 보인다. */
  const isCommandAvailable = useCallback((id: string) => {
    const c = commandById(id);
    if (!c || !c.app || !paletteCommands[id]) return false;
    // 채팅 — 서버가 껐거나(킬스위치) 이 PC 가 아직 못 하면 흐리게(자동화 번들과 같은 게이팅: caps 교집합).
    if (id === 'ws.addChat' && (convOffRef.current || convService.hostSupportsConv(wsRef.current?.hostDeviceId ?? null) === false)) return false;
    if (c.scope === 'global') return true;
    const ws2 = wsRef.current; const rt2 = rtRef.current;
    if (!ws2 || !rt2) return false;
    // 호스트가 꺼져 있으면 추가·실행 계열은 갈 곳이 없다(smartAdd 가 이미 막는 그 조건).
    if (SRef.current.isLocal(ws2) && ws2.hostOnline === false) return false;
    if (c.scope === 'pane' && !rt2.layout) return false;
    return true;
  }, [paletteCommands]);

  const runPaletteCommand = useCallback((id: string) => {
    if (!isCommandAvailable(id)) return;
    try { paletteCommands[id](); } catch (_) { /* 각 동작이 자기 방식으로 알린다 */ }
  }, [isCommandAvailable, paletteCommands]);

  /**
   * 하드웨어 키보드 조합 → 명령. 웹뷰는 "표에 있는 ⌘ 조합"까지만 걸러 주고, **무엇을 실행할지는
   *  여기서** 정한다(팔레트에서 고른 것과 완전히 같은 경로 — 가용성 판정도 그대로 탄다).
   *  못 쓰는 상황이면 조용히 아무 일도 안 한다: 터미널로 흘려보낼 수는 없다(웹뷰가 이미 삼켰다).
   */
  const openFileRef = useRef<((rel: string) => void) | null>(null);
  const runShortcutCombo = useCallback((combo: string) => {
    const id = commandForCombo(shortcutBindings(), combo);
    if (id === 'palette.open') { openJump(); return; }
    if (id) runPaletteCommand(id);
  }, [runPaletteCommand]);
  runComboRef.current = runShortcutCombo;
  openFileRef.current = (rel) => cb.onOpenFileInIde?.(rel);
  // 어디든 이동(JumpHost)에 파일 열기·명령 실행을 빌려준다.
  useEffect(() => {
    setJumpWorkspace({ openFile: (rel) => openFileRef.current?.(rel), run: runPaletteCommand, available: isCommandAvailable });
    return () => setJumpWorkspace(null);
  }, [runPaletteCommand, isCommandAvailable]);

  //  url: 프리뷰를 **처음부터 그 주소로** 연다(열린 포트 목록에서 고른 경우). 없으면 빈 웹뷰.
  //  url 자리는 종류마다 뜻이 다르다: preview=주소, emulator=미리 고른 기기 id.
  const smartAdd = useCallback((kind: T.PaneKind, launchAgent?: string, url?: string, launchArgs?: string[]) => {
    collapseKeyAssist(); // 추가 버튼 = 키보드/특수키 패널 내림(사용자 확정 스펙)
    const ws2 = wsRef.current; const rt2 = rtRef.current; const S2 = SRef.current;
    if (!ws2 || !rt2) return;
    // 호스트 오프라인 = 추가 금지(터미널은 데몬 RPC 실패로 고아 탭, IDE/프리뷰도 무의미).
    if (S2.isLocal(ws2) && ws2.hostOnline === false) return;
    const focusId = rt2.focusId || T.firstLeafId(rt2.layout);
    if (!focusId) return;
    const focusLeaf = T.findLeaf(rt2.layout, focusId);
    // kind → 새 혼합 탭 콘텐츠(터미널='new' / IDE / 프리뷰) — 아래 여러 경로 공용.
    const mkTab = (): T.TerminalTab => kind === 'terminal'
      ? { win: 'new', title: '', fresh: true, ...launchOf(launchAgent, launchArgs) }
      : kind === 'ide'
        ? { kind: 'ide', openPath: url || null, tid: T.newPaneId() }   // 파일 pane — url 자리에 파일 경로
        : kind === 'emulator'
          ? { kind: 'emulator', deviceId: url || null, tid: T.newPaneId() }
          // 새 채팅 = threadId 없는 탭(기기 로컬). 첫 메시지를 보내면 대화가 만들어지고 그때 공유 표면이 된다.
          : kind === 'chat'
            ? newChatTab()
            : { kind: 'preview', url: url || '', tid: T.newPaneId() };
    // 터미널 pane(혼합 탭 host)에 탭으로 편입 + 그 탭 활성화 + pane 포커스.
    const addAsTab = (host: T.TerminalLeaf) => {
      const tabs: T.TerminalTab[] = [...host.tabs, mkTab()];
      S2.setTerminalTabs(host.id, tabs, tabs.length - 1);
      S2.focusPane(host.id);
    };
    // 빈 자리 pane(터미널 0개 상태)이 활성이면 분할 대신 그 자리를 채운다.
    if (focusLeaf?.kind === 'terminal' && !focusLeaf.tabs.length) {
      S2.setTerminalTabs(focusId, [mkTab()], 0);
      S2.focusPane(focusId);
      return;
    }
    // R1: 좁은 화면(창 폭 < NARROW_W)에선 분할하지 않고 터미널 pane 의 혼합 탭으로 편입한다.
    //  host = 활성 pane 이 터미널이면 그 pane, 아니면 레이아웃의 첫 터미널 leaf. 터미널 pane 이
    //  하나도 없으면(모두 독립 IDE/프리뷰) 편입할 곳이 없으므로 아래 분할 폴백으로 넘어간다.
    if (winWRef.current < NARROW_W) {
      let host: T.TerminalLeaf | null = focusLeaf?.kind === 'terminal' ? focusLeaf : null;
      if (!host) T.eachLeaf(rt2.layout, (l) => { if (!host && l.kind === 'terminal') host = l as T.TerminalLeaf; });
      if (host) { addAsTab(host); return; }
    }
    const r = getPaneRect(focusId);
    const MIN_W = 300, MIN_H = 220;
    const canH = !!r && r.w / 2 >= MIN_W;
    const canV = !!r && (r.h - HEAD_H) / 2 >= MIN_H;
    let side: 'right' | 'bottom' | null = null;
    if (canH && canV) side = r!.w >= r!.h ? 'right' : 'bottom';
    else if (canH) side = 'right';
    else if (canV) side = 'bottom';
    if (!side && focusLeaf?.kind === 'terminal') {
      addAsTab(focusLeaf);
      return;
    }
    const node: T.Leaf = kind === 'terminal'
      ? { id: T.newPaneId(), kind: 'terminal', tabs: [{ win: 'new', title: '', fresh: true, ...launchOf(launchAgent, launchArgs) }], active: 0 }
      : T.leaf(kind, kind === 'preview' ? { url: '' } : kind === 'emulator' ? { deviceId: url || null } : kind === 'ide' ? { openPath: url || null } : {});
    // insertLeaf 가 새 leaf 를 focusId 로 지정 → 자동 포커스.
    S2.insertLeaf(focusId, side || (r && r.h > r.w ? 'bottom' : 'right'), node);
  }, []);
  smartAddRef.current = smartAdd;   // 팔레트 명령이 부르는 통로(정의 순서와 무관하게 최신을 본다)

  // ── 파일 트리 패널(헤더 [목록]) — IDE 해체(2026-10, PC workspace-view 미러) ──
  //  파일을 누르면 다른 pane 과 같은 등급의 파일 pane 으로 연다. 이미 열려 있으면 그 pane/탭으로 포커스만.
  const [treeOpen, setTreeOpen] = useState(false);
  // 파일 트리 폭 — 우측 테두리를 잡고 조절(사이드바와 같은 방식), 기기 로컬 영속.
  const [treeW, setTreeW] = useState(260);
  const treeWRef = useRef(260); treeWRef.current = treeW;
  useEffect(() => { void AsyncStorage.getItem('app:treeW').then((v) => { const n = parseInt(v || '', 10); if (n) setTreeW(Math.max(180, Math.min(480, n))); }).catch(() => {}); }, []);
  const treeResize = useMemo(() => {
    let start = 260;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => { start = treeWRef.current; },
      onPanResponderMove: (_e, g) => setTreeW(Math.max(180, Math.min(480, Math.round(start + g.dx)))),
      onPanResponderRelease: () => { void AsyncStorage.setItem('app:treeW', String(treeWRef.current)).catch(() => {}); },
    });
  }, []);
  setTreeOpenRef.current = setTreeOpen;
  // IDE 해체 1회 정리 — 예전 IDE pane(트리+에디터 묶음)은 닫는다(사용자 확정 "그냥 닫기"). 일반 닫기 경로로.
  useEffect(() => {
    const t = setTimeout(() => {
      void AsyncStorage.getItem('cpt.ideDissolved').then((v) => {
        if (v === '1') return;
        void AsyncStorage.setItem('cpt.ideDissolved', '1');
        const S2 = SRef.current;
        for (const w of S2.workspaces) {
          const r = S2.wsRuntime(w.id);
          const ids: string[] = [];
          T.eachLeaf(r?.layout || null, (l) => { if (l.kind === 'ide') ids.push(l.id); });
          for (const id of ids) S2.closePane(w.id, id);
        }
      }).catch(() => {});
    }, 4000);
    return () => clearTimeout(t);
  }, []);
  const openFileAsPane = useCallback((rel: string) => {
    const rt2 = rtRef.current; const S2 = SRef.current;
    if (!rt2 || !rel) return;
    let hit: { id: string; tabs?: T.TerminalTab[]; index?: number } | null = null;
    T.eachLeaf(rt2.layout, (l) => {
      if (hit) return;
      if (l.kind === 'ide' && l.openPath === rel) hit = { id: l.id };
      else if (l.kind === 'terminal') {
        const i = l.tabs.findIndex((t) => t.kind === 'ide' && t.openPath === rel);
        if (i >= 0) hit = { id: l.id, tabs: l.tabs, index: i };
      }
    });
    const h = hit as { id: string; tabs?: T.TerminalTab[]; index?: number } | null;
    if (h) {
      if (h.tabs && typeof h.index === 'number') S2.setTerminalTabs(h.id, h.tabs, h.index);
      S2.focusPane(h.id);
    } else smartAdd('ide', undefined, rel);
    if (!isWide) setTreeOpen(false);   // 폰 = 덮는 서랍 — 고르면 닫혀 파일이 보인다
  }, [smartAdd, isWide]);


  const onGridLayout = useCallback(() => {
    // measure 의 pageX/pageY = 터치와 같은 좌표계 — 고스트/하이라이트의 그리드 로컬 변환용.
    gridRef.current?.measure((_x, _y, _w, _h, px, py) => { gridOriginRef.current = { x: px, y: py }; });
  }, []);

  // 드래그 중 존 하이라이트/인서트 라인/고스트 계산(화면좌표 → 그리드 로컬) — PC drop-zone/tab-insert 미러.
  const meta = dragMetaRef.current;
  let hl: { left: number; top: number; width: number; height: number } | null = null;
  let ins: { left: number; top: number } | null = null;
  let ghost: { left: number; top: number } | null = null;
  if (finger && meta) {
    const go = gridOriginRef.current;
    ghost = { left: finger.x - go.x, top: finger.y - go.y };
    const drop = computeDrop(meta, finger.x, finger.y);
    const r = drop ? getPaneRect(drop.paneId) : undefined;
    const layout = rt?.layout || null;
    const srcLeaf = layout ? T.findLeaf(layout, meta.srcId) : null;
    const dstLeaf = drop && layout ? T.findLeaf(layout, drop.paneId) : null;
    if (drop && r && srcLeaf && dstLeaf) {
      // 표시는 "실제 드랍 결과" 기준으로 보정(applyDrop 의 분기 미러 — 적용 로직은 그대로):
      //  · no-op 드랍(자기 pane 통째/단일 탭, 비터미널 pane 가운데로 탭 이동)은 숨김/제자리 표시
      //  · src pane 이 사라지는 드랍은 형제 확장 후(rectAfterRemoval)의 rect 로 존을 그린다.
      const wholePane = srcLeaf.kind !== 'terminal' || meta.tabIndex < 0;
      const self = drop.paneId === meta.srcId;
      const singleTab = srcLeaf.kind === 'terminal' && srcLeaf.tabs.length <= 1;
      let zone = drop.zone;
      let removed = false; // 이 드랍으로 src pane 이 사라지는가
      let valid = true;
      if (self) {
        // 자기 자신: 통째/단일 탭은 어디 놓아도 no-op → 제자리(pane 전체) 표시.
        //  다중 탭 pane 의 가장자리 분할·탭바 재배치는 실제 동작이므로 그대로.
        if (zone !== 'tabbar' && (wholePane || singleTab)) zone = 'center';
      } else if (wholePane) {
        // 탭이 될 수 있는 pane → 터미널 pane 탭바/가운데 = 탭 편입(src 제거), 그 외 가운데 = 스왑(유지),
        //  가장자리 = movePane(src 제거 후 분할).
        //  ★ 종류 나열 금지(2026-08-06) — `emulator` 가 빠져 있어서 모바일 화면 pane 만 **드롭
        //   미리보기**가 틀렸다(실제 편입은 되는데 "src 가 사라진다" 를 안 그려서 결과가 예측 불가).
        const join = T.canBeTab(srcLeaf.kind) && dstLeaf.kind === 'terminal' && (zone === 'tabbar' || zone === 'center');
        removed = join || (zone !== 'tabbar' && zone !== 'center');
      } else {
        // 터미널 pane 의 탭 드래그: 비터미널 pane 가운데는 이동 불가(no-op) → 숨김.
        if (zone === 'center' && dstLeaf.kind !== 'terminal') valid = false;
        removed = singleTab && zone !== 'tabbar'; // 마지막 탭 이동 = src pane 닫힘
      }
      if (valid) {
        if (zone === 'tabbar' && typeof drop.lineX === 'number') {
          ins = { left: drop.lineX - go.x - 1, top: r.y - go.y + 4 };
        } else {
          const base = (removed && layout ? T.rectAfterRemoval(layout, meta.srcId, drop.paneId, getPaneRect) : null) || r;
          let lx = base.x - go.x, ly = base.y - go.y, lw = base.w, lh = base.h;
          if (zone === 'left') lw = base.w / 2;
          else if (zone === 'right') { lx += base.w / 2; lw = base.w / 2; }
          else if (zone === 'top') lh = base.h / 2;
          else if (zone === 'bottom') { ly += base.h / 2; lh = base.h / 2; }
          hl = { left: lx, top: ly, width: lw, height: lh };
        }
      }
    }
  }

  // ── 헤더 ⋯ (참고 앱 MobileSessionHeaderMoreMenu + 탭 시트) — 파일·변경·체크·보관함·포트 + 지금 탭 ──
  const [notes, setNotes] = useState<NotesTarget | null>(null);
  setNotesRef.current = setNotes;
  const [dictate, setDictate] = useState<string | null>(null);
  const [floatHost, setFloatHost] = useState<number | null | undefined>(undefined);
  const [quick, setQuick] = useState<{ tid: number | null } | null>(null);
  const crewLeaf: any = rt?.focusId ? T.findLeaf(rt.layout, rt.focusId) : null;
  const crewTab: any = crewLeaf && crewLeaf.kind === 'terminal' ? crewLeaf.tabs[crewLeaf.active] : null;
  // 오른쪽 도구 줄(PC workspace-view.js tools 미러). 폭 실측: 헤더 - 왼쪽 컨트롤 - 이름 최소폭 - [⋯].
  const [hdrW, setHdrW] = useState(0);
  const [leftW, setLeftW] = useState(0);
  const toolGit = ws && rt ? gitTargetOf(ws, S.wsDisplayName(ws)) : null;
  const tools: { id: string; label: string; icon: any; on?: boolean; run: () => void }[] = ws && rt ? [
    { id: 'add', label: i18n.t('추가'), icon: Plus, run: () => setAddSheet(true) },
    { id: 'tree', label: i18n.t('파일 트리'), icon: Folder, on: treeOpen, run: () => { collapseKeyAssist(); setTreeOpen((v) => !v); } },
    ...(toolGit ? [
      { id: 'changes', label: i18n.t('변경'), icon: GitBranch, run: () => openGit(toolGit) },
      { id: 'checks', label: i18n.t('체크와 리뷰'), icon: CheckCircle, run: () => openGit(toolGit, 'pr') },
      { id: 'vault', label: i18n.t('세션 보관함'), icon: ClockCounterClockwise, run: () => openVault(toolGit) },
    ] : []),
    ...(hostHasNotes(ws.hostDeviceId ?? null) ? [{ id: 'notes', label: i18n.t('메모'), icon: NotePencil, run: () => setNotes({ wsId: ws.id, cwd: ws.localPath || '', host: ws.hostDeviceId ?? null }) }] : []),
  ] : [];
  const TOOL_STEP = 38;   // IconButton 36 + gap 2
  const toolFit = hdrW ? Math.max(0, Math.min(tools.length, Math.floor((hdrW - 16 - (showOpen ? leftW + 8 : 0) - 96 - 8 - TOOL_STEP) / TOOL_STEP))) : 0;

  const openMore = () => {
    const w = wsRef.current; const r = rtRef.current;
    if (!w || !r) return;
    collapseKeyAssist();
    const leaf: any = r.focusId ? T.findLeaf(r.layout, r.focusId) : null;
    const tabs: T.TerminalTab[] | null = leaf && leaf.kind === 'terminal' ? leaf.tabs : null;
    const tab = tabs ? tabs[leaf.active] : null;
    const closeOthers = () => {
      const terms = tabs!.filter((x, i) => i !== leaf.active && (!x.kind || x.kind === 'term'));
      const run = () => {
        for (const x of terms) if (typeof x.win === 'number') daemonService.closeTerminal(w.localPath || '', x.win, w.hostDeviceId ?? null).catch(() => { /* 리컨실이 맞춘다 */ });
        S.setTerminalTabs(leaf.id, [tab!], 0);
      };
      if (!terms.length) { run(); return; }
      Alert.alert(i18n.t('다른 탭 닫기'), i18n.t('터미널 {n}개가 모든 기기에서 끝납니다. 돌고 있는 작업도 멈춰요.', { n: terms.length }), [{ text: i18n.t('취소'), style: 'cancel' }, { text: i18n.t('닫기'), style: 'destructive', onPress: run }]);
    };
    setMoreItems([
      // 헤더 도구 줄에서 폭이 모자라 숨은 것만(PC [⋯] 와 같은 규칙) — 보이는 도구는 중복하지 않는다.
      ...tools.slice(0, tools.length - toolFit).map((tl) => ({ label: tl.label + (tl.on ? ' · ' + i18n.t('열림') : ''), run: tl.run })),
      { label: i18n.t('열린 포트'), run: () => setPortsSheet(true) },
      ...(hostHasStart(w.hostDeviceId ?? null) ? [{ label: i18n.t('빠른 명령'), hint: i18n.t('저장한 명령·프롬프트 실행'), run: () => setQuick({ tid: tab && (!tab.kind || tab.kind === 'term') && typeof tab.win === 'number' ? tab.win : null }) }] : []),
      { label: i18n.t('플로팅 터미널'), hint: i18n.t('그 PC 의 홈 폴더 터미널'), run: () => setFloatHost(w.hostDeviceId ?? null) },
      ...(tab && tabs ? [
        null,
        { head: i18n.t('지금 탭') },
        ...((!tab.kind || tab.kind === 'term') && tab.mode !== 'chat' ? [
          { label: i18n.t('터미널 검색'), hint: i18n.t('지난 출력까지 찾기'), run: () => getTermInsert(leaf.id)?.openFind?.() },
          { label: i18n.t('붙여넣기'), run: () => getTermInsert(leaf.id)?.pasteClipboard?.() },
          { label: i18n.t('받아쓰기'), hint: i18n.t('말한 글을 보고 넣기'), run: () => setDictate(leaf.id) },
          { label: i18n.t('화면 지우기'), run: () => getTermInsert(leaf.id)?.clearScreen?.() },
        ] : []),
        { label: i18n.t('이름 변경'), run: () => setRenameSpec({ title: i18n.t('탭 이름'), value: tab.label || '', ok: i18n.t('저장'), onSubmit: (v: string) => S.setTerminalTabs(leaf.id, tabs.map((x, i) => (i === leaf.active ? { ...x, label: v.slice(0, 60) } : x)), leaf.active) }) },
        ...(tab.label ? [{ label: i18n.t('원래 이름으로'), run: () => S.setTerminalTabs(leaf.id, tabs.map((x, i) => (i === leaf.active ? { ...x, label: undefined } : x)), leaf.active) }] : []),
        ...(tabs.length > 1 ? [{ label: i18n.t('다른 탭 닫기'), danger: true, run: closeOthers }] : []),
      ] : []),
    ] as MenuItem[]);
  };

  return (
    // 상단 세이프에어리어 인셋을 헤더와 같은 surface 로(사이드바 인셋과 색 통일)
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.surface }}>
      <NotesSheet target={notes} onClose={() => setNotes(null)} />
      <DictateSheet open={!!dictate} onClose={() => setDictate(null)} onInsert={(s) => { if (dictate) getTermInsert(dictate)?.insert(s.replace(/\s*\n\s*/g, ' ')); }} />
      <FloatTerminal host={floatHost} onClose={() => setFloatHost(undefined)} />
      {/* main-top — 사이드바 접힘 시 PC 처럼 상단 컨트롤(토글·벨·+)+구분선이 여기로 붙는다(아이콘 유지). */}
      <View onLayout={(e) => setHdrW(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 8, backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.border }}>
        {showOpen ? (
          <View onLayout={(e) => setLeftW(e.nativeEvent.layout.width)} style={{ flexDirection: 'row' }}>
          {/* 접힘 시 축약 컨트롤(토글·알림) — 워크스페이스 추가(+)는 사이드바를 열어야 보인다. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            {/* 채움 유무로 열림/닫힘 표현(색 아님) */}
            <IconButton icon={SidebarSimple} weight={(isWide ? dockedOpen : drawerOpen) ? 'fill' : 'regular'} accessibilityLabel={i18n.t('워크스페이스 목록')} onPress={onOpenSidebar} />
            {!isWide ? <IconButton icon={House} accessibilityLabel={i18n.t('홈')} onPress={() => openHome()} /> : null}
            {/* 벨 = 알림 패널 직접 오픈(사이드바가 열리던 버그 수정 — 패널은 셸 레벨 마운트) */}
            <View>
              <IconButton icon={Bell} accessibilityLabel={i18n.t('알림')} onPress={openNotifPanel} />
              {unreadTotal > 0 ? (
                // 무채색 카운트 배지(§0.6) — elevated2 · text 11/600 · r-xs
                <View pointerEvents="none" style={{ position: 'absolute', top: 2, right: 0, minWidth: 16, height: 16, paddingHorizontal: 4, borderRadius: v2.radius.xs, backgroundColor: C.elevated2, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: C.text, fontSize: 11, fontWeight: '600' }}>{unreadTotal > 9 ? '9+' : unreadTotal}</Text>
                </View>
              ) : null}
            </View>
            <View style={{ width: 1, height: 20, backgroundColor: C.border, marginLeft: 4 }} />
          </View>
          </View>
        ) : null}
        {/* 파일 트리 토글은 오른쪽 도구 줄로 옮겼다(PC workspace-view.js 2026-12-02 미러 — 제목 왼쪽엔 이름만). */}
        {/* 제목 + 요약 한 줄(참고 앱 MobileSessionTitleBlock) — 어느 PC 의 무엇이 열려 있는지. */}
        <View style={{ flexShrink: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: C.text, fontSize: ws ? v2.font.size.body : v2.font.size.h2, fontWeight: '600', fontFamily: v2.font.sans }}>
            {ws ? S.wsDisplayName(ws) : i18n.t('워크스페이스')}
          </Text>
          {ws && rt ? <Text numberOfLines={1} style={{ color: C.textDim, fontSize: v2.font.size.caption, fontFamily: v2.font.sans }}>{sessionMeta(ws, rt, S.devices, hostOffline)}</Text> : null}
        </View>
        {ws && isTaskWorkspace(ws) && ws.localPath ? <TaskWsBadge localPath={ws.localPath} /> : null}
        <View style={{ flex: 1 }} />
        {/* 헤더 우측 = [+] (검색은 홈·호스트 화면으로 옮겼다 2026-11-30 — 단축키는 그대로 · PC workspace-view.js 미러).
            예전엔 터미널·IDE·웹뷰·모바일화면 4개가 나란히 있었다. 아이콘 4개는 "무엇을 여는지"를
            모양만으로 구분해야 했고 종류가 늘 때마다 헤더가 길어졌다 → 추가는 [+] 하나로 모으고
            무엇을 추가할지는 버튼 아래 팝오버가 **이름으로** 말한다. 호스트 오프라인이면 비활성(smartAdd 가드). */}
        {ws && rt ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, opacity: hostOffline ? 0.34 : 1 }}>
            {/* PC 미러: [⋯][+][파일 트리][변경][체크][보관함][메모] — 폭이 모자라면 왼쪽 것부터 [⋯] 안으로.
                [⋯] 는 숨은 도구 + 기존 더보기 항목을 함께 담으므로 항상 보인다. */}
            <IconButton icon={DotsThree} accessibilityLabel={i18n.t('더 보기')} onPress={openMore} />
            {tools.slice(tools.length - toolFit).map((tl) => (
              <IconButton key={tl.id} icon={tl.icon} selected={tl.on} accessibilityLabel={tl.label} onPress={tl.run} />
            ))}
          </View>
        ) : null}
      </View>

      {ws && rt ? <CrewStrip host={ws.hostDeviceId ?? null} cwd={ws.localPath || ''} tid={crewTab && typeof crewTab.win === 'number' ? crewTab.win : null} /> : null}
      {ws && quick && ws.hostDeviceId != null ? <QuickSheet visible host={Number(ws.hostDeviceId)} cwd={ws.localPath || ''} tid={quick.tid} onClose={() => setQuick(null)} onOpened={(win) => S.focusTerminal(ws.id, win)} /> : null}
      {/* pane 그리드 — onTouchStart: 사용자 조작 신호(ui_activity, strong=1s 스로틀 → executor 즉시 이 기기로) */}
      <View style={{ flex: 1, flexDirection: 'row' }}>
      {ws && rt && treeOpen && isWide ? (
        <View style={{ width: treeW, borderRightWidth: 1, borderRightColor: C.border, backgroundColor: C.surface }}>
          <IdeBody key={ws.id} root={ws.localPath || ''} host={ws.hostDeviceId ?? null} treeVisible treeOnly onOpenFile={(rel, o) => (o?.split ? smartAdd('ide', undefined, rel) : openFileAsPane(rel))} />
          {/* 우측 테두리 핸들 — 잡고 좌우로 끌어 폭 조절 */}
          <View {...treeResize.panHandlers} hitSlop={{ left: 6, right: 6 }} style={{ position: 'absolute', top: 0, bottom: 0, right: -6, width: 14, zIndex: 30 }} />
        </View>
      ) : null}
      <View ref={gridRef} onLayout={onGridLayout} onTouchStart={() => notificationService.sendUiActivity(true)} style={{ flex: 1, backgroundColor: C.base }}>
        {!ws || !rt ? (
          <EmptyWorkspace
            hasAny={S.workspaces.length > 0}
            onOpenList={isWide ? toggleDocked : openDrawer}
            onCreate={S.openNewWs}
          />
        ) : (
          keptTrees.map((t) => {
            const isActive = t.id === ws.id;
            return (
              <View
                key={t.id}
                // 비활성 트리는 화면 밖이 아니라 **아래에 깔린다** — 레이아웃(=터미널 열 수)이 그대로라
                // 다시 올라올 때 리사이즈·리페인트가 없다.
                //
                // opacity 0 = 안 보이는 트리는 레이어째 지운다. "불투명한 형제로 덮으면 가려진다" 는
                //  WebView 앞에서 보장되지 않으므로(자기 콘텐츠를 별도 레이어로 합성한다) 가시성은
                //  opacity 로 못 박는다. 마운트는 유지 — 전환 시 리사이즈·리페인트가 없다는 이점 그대로.
                pointerEvents={isActive ? 'auto' : 'none'}
                style={{
                  position: 'absolute', left: 0, top: 0, right: 0, bottom: 0,
                  zIndex: isActive ? 2 : 0, backgroundColor: C.base,
                  opacity: isActive ? 1 : 0,
                }}
              >
                {/* 포커스는 활성 트리만 갖는다 — 안 그러면 가려진 터미널이 키보드를 가져간다. */}
                <SplitNode
                  node={t.r.layout} ws={t.w} focusId={isActive ? t.r.focusId : ''}
                  cb={cb} path={[]} onSetRatio={S.setRatio} hidden={!isActive}
                />
              </View>
            );
          })
        )}

        {/* 프리뷰 승격 레이어 — WebView 를 pane 트리 밖에 상주시켜 탭 재배치/분할 이동에도
            인스턴스(페이지·테마·개발자도구)가 유지된다. 드래그 오버레이보다 아래. */}
        {ws && rt ? <PreviewHostLayer /> : null}

        {/* 드래그 오버레이(존 하이라이트 + 탭 인서트 라인 + 고스트) — PC drop-zone/tab-insert/tab-ghost 미러.
            zIndex 4 = 활성 트리(2)·프리뷰 승격 레이어(3)보다 위(드래그 표시는 항상 최상단). */}
        {finger && meta ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 4, elevation: 4 }}>
            {hl ? (
              <View style={{ position: 'absolute', left: hl.left, top: hl.top, width: hl.width, height: hl.height, backgroundColor: C.hover, borderWidth: 2, borderColor: C.text3, borderRadius: 4 }} />
            ) : null}
            {ins ? (
              <View style={{ position: 'absolute', left: ins.left, top: ins.top, width: 2, height: HEAD_H - 8, backgroundColor: C.text3, borderRadius: 2 }} />
            ) : null}
            {ghost ? (
              <View style={{ position: 'absolute', left: ghost.left + 12, top: ghost.top + 12, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: C.elevated2, borderRadius: v2.radius.sm, borderWidth: 1, borderColor: C.border }}>
                <Text style={{ color: C.text, fontSize: v2.font.size.caption }} numberOfLines={1}>{meta.label}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* 호스트 오프라인 차단 오버레이 — 터미널/IDE/프리뷰 위를 완전히 덮어 입력을 차단하고
            (재접속 스팸도 가림) 다른 워크스페이스 전환을 유도한다. 복구되면 자동 소멸. */}
        {hostOffline && ws ? <OfflineOverlay ws={ws} onOpenSidebar={onOpenSidebar} /> : null}
        {/* 이 앱 자체가 낡았으면 **기능이 막히기 전에** 먼저 알린다 — 예전엔 터미널을 여는 순간
            데몬이 빨간 글씨로 거절할 때가 첫 안내였다(2026-09-07 사용자 보고). */}
        <AppUpdateStrip />
        {/* PC 가 받아 둔 업데이트가 있으면 여기서 원격으로 적용한다 — 사용자는 PC 앞에 없을 수 있다. */}
        {!hostOffline && ws && S.isLocal(ws) ? <PcUpdateStrip ws={ws} raised={appUpdateVisible} /> : null}
      
        {/* 파일 트리 패널 — 넓은 화면=왼쪽 고정, 폰=그리드 위를 덮는 서랍(바깥 누르면 닫힘) */}
        {ws && rt && treeOpen && !isWide ? (
          <>
            {!isWide ? <Pressable onPress={() => setTreeOpen(false)} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: C.scrim, zIndex: 40 }} /> : null}
            <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: '82%', maxWidth: 340, zIndex: 41, elevation: 41, borderRightWidth: 1, borderRightColor: C.border, backgroundColor: C.surface }}>
              <IdeBody key={ws.id} root={ws.localPath || ''} host={ws.hostDeviceId ?? null} treeVisible treeOnly onOpenFile={(rel, o) => (o?.split ? smartAdd('ide', undefined, rel) : openFileAsPane(rel))} />
            </View>
          </>
        ) : null}
      </View>
      </View>
      <MenuSheet title={ws ? S.wsDisplayName(ws) : ''} items={moreItems} onClose={() => setMoreItems(null)} />
      <TextSheet spec={renameSpec} onClose={() => setRenameSpec(null)} />
      <AddSurfaceSheet
        visible={addSheet}
        hideChat={convOff}
        onClose={() => setAddSheet(false)}
        onPick={(kind) => {
          setAddSheet(false);
          if (kind === 'terminal') { setAddMenu(true); return; }   // › 설치된 에이전트 목록
          if (kind === 'preview') { setPortsSheet(true); return; } // › 열린 포트 목록
          smartAdd(kind);
        }}
      />
      <AddTerminalMenu
        visible={addMenu}
        host={ws && S.isLocal(ws) ? ws.hostDeviceId ?? null : null}
        onClose={() => setAddMenu(false)}
        onPick={(agentId, args) => smartAdd('terminal', agentId || undefined, undefined, args)}
      />
      {ws ? (
        <>
          <PortsSheet
            visible={portsSheet}
            cwd={ws.localPath || ''}
            host={ws.hostDeviceId ?? null}
            onClose={() => setPortsSheet(false)}
            onBlank={() => smartAdd('preview')}
            onPick={(port) => { setPortsSheet(false); smartAdd('preview', undefined, `http://localhost:${port}`); }}
          />
        </>
      ) : null}
    </SafeAreaView>
  );
}

/** 헤더 둘째 줄 — "PC 이름 · 에이전트 n · 탭 n" (꺼져 있으면 그 말이 먼저). */
function sessionMeta(ws: any, rt: any, devices: any[], offline: boolean): string {
  let tabs = 0; let agents = 0;
  const walk = (n: any) => {
    if (!n) return;
    if (n.first) { walk(n.first); walk(n.second); return; }
    if (n.kind !== 'terminal') { tabs += 1; if (n.kind === 'chat') agents += 1; return; }
    for (const t of n.tabs || []) { tabs += 1; if (t.kind === 'chat' || t.agent === true) agents += 1; }
  };
  walk(rt.layout);
  const pc = (devices || []).find((d: any) => Number(d.id) === Number(ws.hostDeviceId));
  return [offline ? i18n.t('PC 연결 끊김') : '', pc?.name || pc?.deviceName || '', agents ? i18n.t('에이전트 {n}', { n: agents }) : '', i18n.t('탭 {n}', { n: tabs })].filter(Boolean).join(' · ');
}

/** 새 터미널 탭에 실을 실행 지시 — 인자는 에이전트가 있을 때만 뜻이 있다. */
function launchOf(agent?: string, args?: string[]): Pick<T.TerminalTab, 'launchAgent' | 'launchArgs'> {
  if (!agent) return {};
  return { launchAgent: agent, ...(Array.isArray(args) && args.length ? { launchArgs: args } : {}) };
}

// 앱 업데이트 스트립 — 이 기기의 앱이 스토어 최신보다 낮을 때 뜬다.
//  왜 필요한가: 버전 스큐는 "기능이 조용히 안 되는" 형태로 나타나서 버그처럼 보인다. 실제로
//  구버전 앱이 터미널을 열면 데몬이 거절하는데, 그 빨간 글씨가 사용자가 받는 **첫 안내**였다.
//  그 전에 여기서 알린다. 필수(minVersion 미달)면 접을 수 없다.
function AppUpdateStrip() {
  useSyncExternalStore(appUpdate.subscribe, appUpdate.getSnapshot);
  if (!appUpdate.shouldPrompt()) return null;
  const u = appUpdate.getSnapshot();
  return (
    <View style={{ position: 'absolute', left: 12, right: 12, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10,
      backgroundColor: C.elevated, borderWidth: 1, borderColor: C.border, borderRadius: v2.radius.lg, paddingVertical: 8, paddingLeft: 12, paddingRight: 8 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontSize: v2.font.size.small, fontWeight: '600' }}>
          {u.required ? i18n.t('업데이트가 필요해요') : i18n.t('새 버전이 있어요')}{u.latest ? ` · ${u.latest}` : ''}
        </Text>
        <Text style={{ color: C.textDim, fontSize: v2.font.size.caption, marginTop: 2 }}>
          {u.required
            ? i18n.t('이 버전으로는 PC 연결이 막혀요 · 지금 업데이트해 주세요')
            : i18n.t('버전이 다르면 터미널이 열리지 않을 수 있어요 · 작업은 유지돼요')}
        </Text>
      </View>
      {u.required ? null : (
        <Button label={i18n.t('나중에')} variant="ghost" size="sm" onPress={() => appUpdate.dismiss()} />
      )}
      <Button label={i18n.t('업데이트')} variant="primary" size="sm" onPress={() => appUpdate.openStore()} />
    </View>
  );
}

// PC 업데이트 스트립 — "PC 가 업데이트를 받아 뒀고 적용만 남음" 일 때만 뜬다.
//  왜 폰에 있어야 하나: 사용자는 PC 앞에 없는 채로 원격 작업을 한다. 그 상태에서 "PC 를
//  업데이트하세요" 안내만 주면 PC 앞에 갈 때까지 아무것도 못 해 안내가 무의미해진다.
//  누르면 PC 가 적용하고 20~30초 재시작한 뒤 자동으로 다시 연결된다(터미널 작업은 tmux 가 들고 있어 유지).
function PcUpdateStrip({ ws, raised }: { ws: WorkspaceMeta; raised?: boolean }) {
  useSyncExternalStore(hostUpdating.subscribeHostUpdating, hostUpdating.getHostUpdatingVersion);
  const host = ws.hostDeviceId ?? null;
  const ready = hostUpdating.hostUpdateReady(host);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // 업데이트가 시작되면 오버레이가 대신 설명하므로 스트립은 사라진다.
  if (!ready || host == null || hostUpdating.isHostUpdating(host)) return null;
  const onPress = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await daemonService.pcUpdateNow(host);
      if (r !== 'sent') { setErr(r === 'not_ready' ? i18n.t('업데이트가 준비되지 않았어요') : i18n.t('PC에 연결할 수 없어요')); setBusy(false); }
      // 'sent' 면 곧 runner_status(업데이트 중)가 와서 오버레이가 뜬다 — busy 를 유지해 중복 탭 방지.
    } catch (_) { setErr(i18n.t('요청에 실패했어요')); setBusy(false); }
  };
  return (
    <View style={{ position: 'absolute', left: 12, right: 12, bottom: raised ? 76 : 12, flexDirection: 'row', alignItems: 'center', gap: 10,
      backgroundColor: C.elevated, borderWidth: 1, borderColor: C.border, borderRadius: v2.radius.lg, paddingVertical: 8, paddingLeft: 12, paddingRight: 8 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontSize: v2.font.size.small, fontWeight: '600' }}>
          {ws.hostName || 'PC'}  {i18n.t('업데이트 준비됨')}{ready !== 'new' ? ` · ${ready}` : ''}
        </Text>
        <Text style={{ color: C.textDim, fontSize: v2.font.size.caption, marginTop: 2 }}>
          {err || i18n.t('약 20초 끊긴 뒤 자동 재연결 · 작업은 유지돼요')}
        </Text>
      </View>
      <Button label={busy ? i18n.t('적용 중…') : i18n.t('지금 업데이트')} variant="primary" size="sm" onPress={onPress} disabled={busy} />
    </View>
  );
}

// 호스트 오프라인 오버레이 — 입력 차단 + 전환 유도. 텍스트 최소(아이콘 중심, 사용자 확정 스펙).
function OfflineOverlay({ ws, onOpenSidebar }: { ws: WorkspaceMeta; onOpenSidebar: () => void }) {
  const S = useWorkspaceShell();
  // 등장 시 키보드/특수키 패널 내림(아래 입력은 이미 무효).
  useEffect(() => { collapseKeyAssist(); }, []);
  // 같은 프로젝트의 온라인 사본 — 원탭 전환(사이드바 폴백과 동일 규칙).
  const key = ws.projectId || ws.id;
  const alt = S.workspaces.find((x) => x.id !== ws.id && !isTaskWorkspace(x) && (x.projectId || x.id) === key
    && (S.isLocal(x) ? x.hostOnline !== false : true));
  // 업데이트 재시작으로 내려간 것이면 **고장이 아니라고** 말해 준다 — 같은 끊김이라도 이유를 알면
  //  사람은 기다린다. 20~30초 뒤 자동 복귀하며 하던 터미널 작업도 그대로 남는다(tmux 가 들고 있음).
  useSyncExternalStore(hostUpdating.subscribeHostUpdating, hostUpdating.getHostUpdatingVersion);
  const updating = hostUpdating.isHostUpdating(ws.hostDeviceId ?? null);
  if (updating) {
    return (
      <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: tint(C.base, 0.86), alignItems: 'center', justifyContent: 'center', padding: 28 }}>
        <ActivityIndicator size="large" color={C.text} />
        <Text style={{ color: C.text, fontSize: v2.font.size.h2, fontWeight: '600', marginTop: 16 }}>
          {ws.hostName || 'PC'}  {i18n.t('업데이트 중')}
        </Text>
        <Text style={{ color: C.text2, fontSize: v2.font.size.small, marginTop: 5, textAlign: 'center' }}>
          {i18n.t('곧 다시 연결돼요 · 하던 작업은 그대로 있어요')}
        </Text>
      </View>
    );
  }
  return (
    <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: tint(C.base, 0.86), alignItems: 'center', justifyContent: 'center', padding: 28 }}>
      <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: C.elevated, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' }}>
        <LinkBreak size={36} color={C.error} />
      </View>
      <Text style={{ color: C.text, fontSize: v2.font.size.h2, fontWeight: '600', marginTop: 14 }}>
        {ws.hostName || 'PC'}  {i18n.t('연결 끊김')}
      </Text>
      <Text style={{ color: C.text2, fontSize: v2.font.size.small, marginTop: 5 }}>{i18n.t('PC에서 CodingPT를 켜면 자동 복구')}</Text>
      <View style={{ marginTop: 18, gap: 8, width: 220 }}>
        {alt ? (
          <Button
            variant="primary"
            label={`${S.isLocal(alt) ? (alt.hostName || i18n.t('다른 PC')) : i18n.t('클라우드')}${i18n.t('로 전환')}`}
            onPress={() => S.setActive(alt.id)}
          />
        ) : null}
        <Button variant="secondary" label={i18n.t('워크스페이스 목록')} onPress={onOpenSidebar} />
      </View>
    </View>
  );
}

// 재귀 분할 렌더 — branch=flex row/column + 드래그 리사이즈 분할선, leaf=PaneView.
function SplitNode({
  node, ws, focusId, cb, path, onSetRatio, hidden,
}: {
  node: TilingNode;
  ws: WorkspaceMeta;
  focusId: string | null;
  cb: PaneCallbacks;
  path: Array<'first' | 'second'>;
  onSetRatio: (branchPath: Array<'first' | 'second'>, ratio: number) => void;
  // 가려진(캐시된) 워크스페이스 트리인가 — 프리뷰·모바일화면은 pane **밖 레이어**에 그려지므로
  //  이 표시가 없으면 가려진 워크스페이스의 웹뷰가 활성 화면 위로 올라온다.
  hidden?: boolean;
}) {
  if (T.isLeaf(node)) {
    return <PaneView key={node.id} node={node as Leaf} ws={ws} focused={node.id === focusId} cb={cb} hidden={hidden} />;
  }
  return <SplitBranch node={node} ws={ws} focusId={focusId} cb={cb} path={path} onSetRatio={onSetRatio} hidden={hidden} />;
}

function SplitBranch({
  node, ws, focusId, cb, path, onSetRatio, hidden,
}: {
  node: Extract<TilingNode, { dir: 'h' | 'v' }>;
  ws: WorkspaceMeta;
  focusId: string | null;
  cb: PaneCallbacks;
  path: Array<'first' | 'second'>;
  onSetRatio: (branchPath: Array<'first' | 'second'>, ratio: number) => void;
  hidden?: boolean;
}) {
  const isRow = node.dir === 'h';
  const sizeRef = useRef(0);            // 컨테이너 주축 길이(px)
  const startRatioRef = useRef(node.ratio);
  const [dragging, setDragging] = useState(false);
  // 드래그 중 즉시 반영용 로컬 ratio(놓을 때 setRatio 로 확정 영속).
  const [liveRatio, setLiveRatio] = useState<number | null>(null);
  const ratio = liveRatio ?? node.ratio;

  // PanResponder 는 최초 1회 생성 → 최신 값(ratio/path/콜백)을 ref 로 참조(stale 클로저 방지).
  const ratioRef = useRef(node.ratio); ratioRef.current = node.ratio;
  const pathRef = useRef(path); pathRef.current = path;
  const setRatioRef = useRef(onSetRatio); setRatioRef.current = onSetRatio;
  const isRowRef = useRef(isRow); isRowRef.current = isRow;

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    sizeRef.current = isRow ? e.nativeEvent.layout.width : e.nativeEvent.layout.height;
  }, [isRow]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(isRowRef.current ? g.dx : g.dy) > 2,
      onPanResponderGrant: () => { startRatioRef.current = ratioRef.current; setDragging(true); },
      onPanResponderMove: (_e, g) => {
        const size = sizeRef.current || 1;
        const delta = (isRowRef.current ? g.dx : g.dy) / size;
        setLiveRatio(Math.max(0.1, Math.min(0.9, startRatioRef.current + delta)));
      },
      onPanResponderRelease: (_e, g) => {
        const size = sizeRef.current || 1;
        const delta = (isRowRef.current ? g.dx : g.dy) / size;
        const r = Math.max(0.1, Math.min(0.9, startRatioRef.current + delta));
        setRatioRef.current(pathRef.current, r);
        setLiveRatio(null);
        setDragging(false);
      },
      onPanResponderTerminate: () => { setLiveRatio(null); setDragging(false); },
    }),
  ).current;

  // 분할선 — 평소엔 PC 처럼 1px 헤어라인만(여백 없음), 잡았을 때만 사이드바 리사이저처럼 액센트 밴드.
  //  히트존(HIT)은 음수 마진으로 양쪽 pane 위에 겹친다: 콘텐츠 쪽(first)으로 넓게, 다음 pane 의
  //  탭바 쪽(second)으로는 4dp 만 — 탭 터치를 최대한 안 가리면서 잡기는 쉽게.
  //  레이아웃 순소비 = HIT - FAR - NEAR = 1px(헤어라인 자리).
  const HIT = 16;
  const FAR = 11;  // first(콘텐츠) 쪽 겹침
  const NEAR = 4;  // second(탭바) 쪽 겹침
  return (
    <View style={{ flex: 1, flexDirection: isRow ? 'row' : 'column' }} onLayout={onLayout}>
      <View style={{ flex: ratio }}>
        <SplitNode node={node.first} ws={ws} focusId={focusId} cb={cb} path={[...path, 'first']} onSetRatio={onSetRatio} hidden={hidden} />
      </View>
      <View
        {...pan.panHandlers}
        style={{
          width: isRow ? HIT : undefined,
          height: isRow ? undefined : HIT,
          marginLeft: isRow ? -FAR : 0,
          marginRight: isRow ? -NEAR : 0,
          marginTop: isRow ? 0 : -FAR,
          marginBottom: isRow ? 0 : -NEAR,
          zIndex: 10,
        }}
      >
        {/* 경계선(pane 사이 1px) — 히트존 내 FAR 위치가 실제 경계 */}
        <View style={{
          position: 'absolute',
          left: isRow ? FAR : 0,
          right: isRow ? undefined : 0,
          top: isRow ? 0 : FAR,
          bottom: isRow ? 0 : undefined,
          width: isRow ? 1 : undefined,
          height: isRow ? undefined : 1,
          backgroundColor: C.border,
        }} />
        {dragging ? (
          <View style={{
            position: 'absolute',
            left: isRow ? FAR - 1 : 0,
            right: isRow ? undefined : 0,
            top: isRow ? 0 : FAR - 1,
            bottom: isRow ? 0 : undefined,
            width: isRow ? 3 : undefined,
            height: isRow ? undefined : 3,
            backgroundColor: C.borderControl, // 잡았을 때 = 중립 테두리색(액센트 아님)으로 굵게만
          }} />
        ) : null}
      </View>
      <View style={{ flex: 1 - ratio }}>
        <SplitNode node={node.second} ws={ws} focusId={focusId} cb={cb} path={[...path, 'second']} onSetRatio={onSetRatio} hidden={hidden} />
      </View>
    </View>
  );
}
