import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from './AuthContext';
import workspaceService, { WorkspaceMeta } from '../services/workspaceService';
import daemonService, { AccountDevice } from '../services/daemonService';
import portForwarder from '../services/portForwarder';
import lanLink from '../services/lanLink';
import notificationService, { NotifRow, CreateNotifPayload } from '../services/notificationService';
import agentStateStore from '../services/agentStateStore';
import pushService from '../services/pushService';
import approvalSvc, { ApprovalError, type ApprovalRow } from '../services/approvalService';
import e2eeSvc, { type E2eeStatus, type PendingDevice } from '../services/e2ee';
import hostLock from '../services/e2ee/hostLock';
import hostUpdating from '../workspace/hostUpdating';
import { showAppAlert } from '../components/AppAlert';
import { openApprovalCard } from '../components/approval/approvalUi';
import { playNotifSound } from '../services/notifSound';
import { haptic } from '../animations/haptics';
import * as T from '../workspace/tiling';
import type { TilingNode, Leaf } from '../workspace/tiling';
import * as i18n from '../i18n/index.ts';
import { isTaskWorkspace as isTaskWorkspaceMeta } from '../services/taskService';
import { openTasksDashboard } from '../workspace/tasks/tasksUi';
import { onHostOnline as onTaskHostOnline, refreshAllTasks, resetTasksStore, setTaskHostProvider } from '../workspace/tasks/useTasks';
import { refreshAllOrch, refreshOrchHost, resetOrchStore, setOrchHostProvider } from '../workspace/orch/useOrch';
import { setIssueCwdsProvider, resetIssues } from '../workspace/issues/useIssues';
import { useTaskDeepLink } from '../hooks/useTaskDeepLink';
import { useAutoDeepLink } from '../hooks/useAutoDeepLink';
import { setHostAwake } from '../services/powerService';
import taskCapsService from '../services/taskService';
import { tx } from '../text';
import { TASKS_TEXT } from '../text/tasks';
import { chatSid, openChat, findChat, CHAT_SID_PREFIX } from '../workspace/conv/convTabs';
import convCache from '../services/convCache';

/**
 * 작업(Agent Tasks) worktree 워크스페이스인가 — 설계 §4 의 **공통 술어**(PC state.js 와 같은 규칙).
 *  데몬이 run 마다 `localPath=.codingpt/worktrees/...` 로 등록한다. 기본 셀렉터(sortedWorkspaces →
 *  사이드바·팔레트·PC 전환 자동 선택)에서 거르고, 활성화는 현황판 카드에서만 한다.
 */
export const isTaskWorkspace = isTaskWorkspaceMeta;
const TASKS_TX = tx(TASKS_TEXT);

// WorkspaceShellContext — PC codingpt_pc/src/js/state.js 의 모바일 대응.
//   워크스페이스 = 단일 pane 레이아웃(터미널=tmux window). 세션 트리 없음.
//   · wsPrefs(순서/고정/색/이름) = 기기 로컬(AsyncStorage)
//   · 레이아웃(surfaces/layout) = 백엔드 ws_session 으로 PC 와 공유(이어받기)

// ── 타입 ──
export interface WsRuntime {
  layout: TilingNode;
  focusId: string | null;
  ports: number[];
  branch?: string | null;
}

// 알림 항목 — 서버 행(NotifRow) 미러 + 로컬 폴백(서버 미가용 시 id 는 임시 문자열).
export interface NotifItem {
  id: number | string;
  source?: string;
  kind?: string | null;
  title: string;
  subtitle?: string | null;
  body?: string | null;
  workspaceId?: string | null;
  wsName?: string | null;
  cwd?: string | null;
  win?: number | null;
  //  기기 승인 알림(kind='device_approval')의 enrollmentId — 알림 행에서 **바로 승인**하려면(개정 6)
  //   그 행이 어느 요청인지 알아야 한다(back announce 가 sessionId 에 담아 보낸다).
  sessionId?: string | null;
  //  채팅(채팅 v2) 알림 — 어느 대화의 알림인가. 있으면 목적지는 터미널이 아니라 **그 채팅 탭**이다.
  threadId?: string | null;
  hostDeviceId?: number | null;
  ts: number;
  read: boolean;
}

export interface WsPrefs {
  order: string[];
  pinned: string[];
  color: Record<string, string>;
  rename: Record<string, string>;
  // 이 기기에서 "최초 1회 터미널 자동 시드"를 이미 수행한 워크스페이스 — 이후엔 터미널 0개 상태를
  //  존중한다(자동 재생성 금지: 닫힘/추가는 전 기기 공통 의사).
  seeded: string[];
}

// ui_command status.changed 로 수신한 워크스페이스별 작업 상태(에이전트 진행 표시 등) — 휘발성.
export interface WsStatusInfo {
  status: string[];
  progress: number | null;
  logTail: string | null;
}

interface ShellValue {
  // 상태
  workspaces: WorkspaceMeta[];
  wsError: string | null;
  activeWsId: string | null;
  runtimes: Record<string, WsRuntime>;
  notifications: NotifItem[];
  me: any | null;
  devices: AccountDevice[];
  currentDeviceId: number | string | null;
  creatingWs: boolean;
  wsPrefs: WsPrefs;
  loading: boolean;
  newWsOpen: boolean;        // '+' 새 워크스페이스 생성 시트(방식 선택) 열림 여부
  settingsOpen: boolean;     // 내 정보 = PC 미러 설정 모달(일반/계정/정보) 열림 여부
  wsStatus: Record<string, WsStatusInfo>; // ui_command status.changed 수신 상태(wsId 키)
  // 원격 승인 인박스(기능1) — 대기 중 요청. push(approval_event)가 힌트, pull(GET)이 정본.
  approvals: ApprovalRow[];
  // 종단간 암호화(기능2) — 이 기기의 열쇠 상태 + 승인 대기 중인 다른 기기들.
  //  ★ 승인 전에도 위의 모든 상태(워크스페이스·기기·터미널·알림)는 그대로 동작한다(무마찰 불변식).
  e2ee: E2eeStatus;
  trustRequests: PendingDevice[];

  // 워크스페이스 조회/정렬
  activeWs: () => WorkspaceMeta | null;
  wsRuntime: (id: string) => WsRuntime | null;
  isLocal: (w?: WorkspaceMeta | null) => boolean;
  sortedWorkspaces: () => WorkspaceMeta[];
  // 기기 우선 사이드바(2026-08-14) — PC state.js 와 같은 규칙.
  pcDevices: () => AccountDevice[];
  resolvedDeviceId: () => number | string | null;
  setActiveDevice: (id: number | string) => void;
  workspacesForDevice: (id: number | string | null) => WorkspaceMeta[];
  wsDisplayName: (w: WorkspaceMeta) => string;
  wsColor: (id: string) => string | null;
  wsPinned: (id: string) => boolean;

  // 액션
  loadWorkspaces: () => Promise<void>;
  /** allowTask = 작업 워크스페이스를 명시적으로 연다(현황판 카드). 없으면 작업 워크스페이스는 현황판으로 돌린다. */
  setActive: (id: string | null, opts?: { allowTask?: boolean }) => void;
  /** 그 워크스페이스의 그 터미널(tid)을 활성 탭 + 포커스로(미읽음과 무관 — 작업 카드 [터미널 열기]). */
  focusTerminal: (wsId: string, win: number) => void;
  /** 그 워크스페이스에서 그 대화(채팅 v2)를 연다 — 이미 열려 있으면 그 탭을 앞으로, 없으면 채팅 탭을 새로 들인다. */
  openChatThread: (wsId: string, threadId: string, title?: string) => void;
  openNewWs: () => void;     // '+' 생성 방식 선택 시트 열기
  closeNewWs: () => void;
  openSettings: () => void;  // 내 정보(PC 미러 설정 모달) 열기
  closeSettings: () => void;
  applyWsVisualOrder: (ids: string[]) => void;
  moveWs: (id: string, dir: 'up' | 'down' | 'top') => void;
  togglePinWs: (id: string) => void;
  setWsColor: (id: string, color: string) => void;
  renameWs: (id: string, name: string) => void;

  // pane
  splitPane: (paneId: string, dir: 'h' | 'v', kind: T.PaneKind, opts?: T.LeafOpts) => void;
  splitFocused: (dir: 'h' | 'v', kind: T.PaneKind, opts?: T.LeafOpts) => void;
  closePane: (wsId: string, paneId: string, opts?: { keepTerminals?: boolean }) => void;
  closeFocused: () => void;
  focusPane: (paneId: string) => void;
  setRatio: (branchPath: Array<'first' | 'second'>, ratio: number) => void;
  replaceLayout: (wsId: string, layout: TilingNode, focusId?: string | null) => void;
  setTerminalTabs: (paneId: string, tabs: T.TerminalTab[], active: number) => void;
  movePane: (srcId: string, targetId: string, side: T.Side) => void;
  insertLeaf: (targetId: string, side: Exclude<T.Side, null>, leafNode: T.Leaf) => void;
  patchLeaf: (paneId: string, patch: Record<string, unknown>) => void;

  // ui_command 브리지용
  reconcilePoolNow: () => void; // 활성 워크스페이스 풀 리컨실 즉시 트리거(pool.changed)
  setWsStatusInfo: (wsId: string, info: WsStatusInfo | null) => void; // status.changed 반영(null=해제)

  // 알림 — 서버 동기화(/api/notifications + notif_event 실시간).
  reportNotification: (payload: CreateNotifPayload) => void;
  markNotifRead: (ids: Array<number | string>) => void;
  markAllRead: () => void;
  unreadForWs: (wsId: string) => number;
  markScopeRead: (cwd: string | null | undefined, win: number | null) => void; // (cwd,win) 스코프 읽음 — 사용자가 실제 터미널을 볼 때 호출
  activateNotifTerminal: (wsId: string, preferredWin?: number | null) => void; // 미읽음 알림 터미널을 활성 탭/포커스로(읽음 X)

  // 승인 — 응답(성공/409 모두 카드 회수까지 여기서 처리) / 수동 닫기.
  respondApproval: (id: string, decision: 'allow' | 'deny' | 'answer', opts?: {
    message?: string;
    /** "허용 + 다음부터 묻지 않기" — allow 일 때만 의미. 규칙은 데몬이 claude 제안 그대로 적용한다. */
    always?: boolean;
    answer?: { questionIndex: number; labels: string[]; text?: string | null };
    /** AskUserQuestion 은 질문이 여러 개일 수 있다 — 전부 모아 한 번에 보낸다. */
    answers?: Array<{ questionIndex: number; labels: string[]; text?: string | null }>;
  }) => Promise<void>;
  dismissApproval: (id: string) => void;
  reloadApprovals: () => void;

  // 기기 신뢰(기능2) — 원탭 승인/거절 + 상태 재확인. 실패는 throw(카드가 사유를 표시).
  approveDeviceTrust: (enrollmentId: string, ikX: string) => Promise<void>;
  denyDeviceTrust: (enrollmentId: string) => Promise<void>;
  reloadDeviceTrust: () => Promise<void>;
  refreshE2ee: () => Promise<void>;

  // 계정/기기
  loadMe: () => Promise<void>;
  loadDevices: () => Promise<void>;

  // 세션 이어받기
  pullSession: (wsId: string) => Promise<void>;
}

const Ctx = createContext<ShellValue | undefined>(undefined);

const UI_KEY = 'cpt.pcui';
// 마지막으로 고른 PC — 기기 우선 사이드바(2026-08-14). 키 이름은 PC localStorage 와 같다.
const ACTIVE_DEVICE_KEY = 'cpt.activeDeviceId.v1';
// PC 마다 **마지막으로 보던 워크스페이스** — PC 를 오갈 때 그 PC 에서 하던 자리로 돌아온다.
//  키 이름·의미는 PC state.js 와 같아야 한다(사용자가 두 기기를 같은 것으로 이해한다).
const LAST_WS_KEY = 'cpt.lastWsByDevice.v1';

// 풀 리컨실러 — tmux 공유 풀(전 기기 내역의 원천)과 이 기기 레이아웃을 동기화.
//  · 풀에 없는 탭 제거(다른 기기에서 터미널 삭제됨). 빈 터미널 pane 은 leaf 제거(형제 승격).
//  · 레이아웃에 없는 풀 터미널은 포커스(없으면 첫) 터미널 pane 탭으로 편입(다른 기기가 생성).
//  · 탭 제목 = 풀 window 이름("터미널 N") 동기화. 변경 없으면 rt 동일 참조 반환(리렌더 방지).
//  · 데몬이 additive 로 싣는 정규화된 에이전트 신호(agent/agentState)도 탭에 싱크 — Chat 토글 판정의
//    2순위 폴백(agentPresence.ts). 구 데몬은 이 필드를 안 보내므로 undefined 가 그대로 유지된다(=모름).
// ── 공유 표면(프리뷰·IDE·모바일 화면) — 어느 기기에서 열면 전부에, 어디서 닫으면 전부에서(사용자 결정 2026-09-20) ──
//  정본은 데몬 surfaces.json. 터미널 풀과 같은 규율: 목록에 없는 건 2틱 유예 뒤 닫고(등록 중인 건 보호), 목록에만
//  있는 건 포커스(없으면 첫) 터미널 pane 의 탭으로 들인다. 배치는 기기 로컬, 속성(주소·파일)은 열 때 한 번.
//  채팅(채팅 v2)도 공유 표면이다(chat-v2-design.md §10.7) — 속성은 threadId·title. 단 **아직 대화가 없는 새 채팅 탭**
//   (threadId 없음)은 표면이 아니다: 첫 메시지를 보내 대화가 만들어진 순간부터 등록한다(isSurface 가 그 판정).
const SURFACE_KINDS = new Set(['preview', 'ide', 'emulator', 'chat']);
type SurfaceKind = 'preview' | 'ide' | 'emulator' | 'chat';
type SurfaceEntry = { sid: string; kind: SurfaceKind; url?: string | null; openPath?: string | null; deviceId?: string | null; threadId?: string | null; title: string };
/** 이 탭/pane 이 공유 표면인가 — 종류가 표면 종류이고, 채팅이면 대화(threadId)가 있어야 한다. */
const isSurface = (x: { kind?: string; threadId?: string | null } | null | undefined): boolean =>
  !!x && !!x.kind && SURFACE_KINDS.has(x.kind) && (x.kind !== 'chat' || !!x.threadId);
/** wsId → sid → 등록된 속성 키(이 기기가 데몬에 알린 것). 없으면 아직 등록 전 — 리컨실러가 닫지 않는다. */
const surfaceKnown = new Map<string, Map<string, string>>();
const surfacePending = new Set<string>();
const knownOf = (wsId: string) => { let m = surfaceKnown.get(wsId); if (!m) { m = new Map(); surfaceKnown.set(wsId, m); } return m; };
//  threadId 는 있을 때만 키에 든다(undefined 는 직렬화에서 빠진다) — 기존 종류의 키는 한 글자도 바뀌지 않는다
//   (바뀌면 저장본에서 되살린 known 과 어긋나 전 표면에 update 가 한 번씩 나간다).
const surfaceKey = (e: { url?: string | null; openPath?: string | null; deviceId?: string | null; threadId?: string | null; title?: string }) =>
  JSON.stringify({ url: e.url ?? undefined, openPath: e.openPath ?? null, deviceId: e.deviceId ?? null, title: e.title || undefined, threadId: e.threadId || undefined });
/** 레이아웃의 표면 전부(leaf·혼합 탭). sid 가 없는 항목은 sid:'' 로 돌려준다 — 부르는 쪽이 withSurfaceIds 로 먼저 붙인다. */
function surfacesOf(layout: TilingNode | null): SurfaceEntry[] {
  const out: SurfaceEntry[] = [];
  T.eachLeaf(layout, (l) => {
    if (l.kind === 'terminal') {
      for (const t of l.tabs) {
        if (!isSurface(t)) continue;
        out.push(t.kind === 'chat'
          ? { sid: t.sid || '', kind: 'chat', threadId: t.threadId, title: t.title || '' }
          : { sid: t.sid || '', kind: t.kind as SurfaceEntry['kind'], url: t.url, openPath: t.openPath, deviceId: t.deviceId, title: t.metaName || '' });
      }
    } else if (isSurface(l as any)) {
      const a = l as any;
      out.push(l.kind === 'chat'
        ? { sid: a.sid || '', kind: 'chat', threadId: a.threadId, title: a.title || '' }
        : { sid: a.sid || '', kind: l.kind as SurfaceEntry['kind'], url: a.url, openPath: a.openPath, deviceId: a.deviceId, title: a.metaName || '' });
    }
  });
  return out;
}
/**
 * 채팅 표면의 sid — **대화마다 하나**(`c-<threadId>`). 기기마다 임의 id 를 만들면 같은 대화가 표면 두 개로 등록돼
 *  모든 기기에 탭이 두 개씩 생긴다. 이미 다른 id 로 등록된 표면을 받아들인 경우는 그대로 둔다.
 *  `c-` 꼴인데 지금 대화와 다르면 = 이 탭이 다른 대화로 바뀐 것 → 새 id 로 갈아 끼운다(옛 표면은 동기화가 걷는다).
 */
function chatSidFor(x: { sid?: string; threadId?: string | null }): string {
  const want = chatSid(String(x.threadId || ''));
  if (!x.sid) return want;
  if (x.sid.startsWith(CHAT_SID_PREFIX) && x.sid !== want) return want;
  return x.sid;
}
/** sid 없는 표면에 sid 를 붙인 새 트리(없으면 같은 참조). 프리뷰는 tid 가 WebView 키라 그대로 쓴다. */
function withSurfaceIds(node: TilingNode): TilingNode {
  if (T.isLeaf(node)) {
    if (node.kind === 'terminal') {
      let changed = false;
      const tabs = node.tabs.map((t) => {
        if (!isSurface(t)) return t;
        if (t.kind === 'chat') { const want = chatSidFor(t); return want === t.sid ? t : (changed = true, { ...t, sid: want }); }
        return !t.sid ? (changed = true, { ...t, sid: t.tid || T.newPaneId() }) : t;
      });
      return changed ? { ...node, tabs } : node;
    }
    if (!isSurface(node as any)) return node;
    if (node.kind === 'chat') { const want = chatSidFor(node); return want === node.sid ? node : ({ ...node, sid: want } as Leaf); }
    if (!(node as any).sid) return { ...(node as any), sid: (node as any).tid || node.id } as Leaf;
    return node;
  }
  const first = withSurfaceIds(node.first); const second = withSurfaceIds(node.second);
  return first === node.first && second === node.second ? node : { ...node, first, second };
}
/** sid 를 갈아 끼운 새 트리(에이전트 PC 흡수). */
function renameSid(node: TilingNode, from: string, to: string): TilingNode {
  if (T.isLeaf(node)) {
    if (node.kind === 'terminal') {
      if (!node.tabs.some((t) => t.sid === from)) return node;
      return { ...node, tabs: node.tabs.map((t) => (t.sid === from ? { ...t, sid: to } : t)) };
    }
    return (node as any).sid === from ? ({ ...(node as any), sid: to } as Leaf) : node;
  }
  const first = renameSid(node.first, from, to); const second = renameSid(node.second, from, to);
  return first === node.first && second === node.second ? node : { ...node, first, second };
}
/** 파일 표면의 경로 — 공유 기록은 홈 기준(PC 표기), 폰 레이아웃은 작업 폴더 기준이다. */
export function ideRelIn(root: string | null | undefined, p: string | null | undefined): string | null {
  const r = String(root || '').replace(/^\/+|\/+$/g, '');
  const v = String(p || '');
  if (!v) return null;
  return r && v.startsWith(`${r}/`) ? v.slice(r.length + 1) : v;
}
export function ideHomePath(root: string | null | undefined, p: string | null | undefined): string | null {
  const r = String(root || '').replace(/^\/+|\/+$/g, '');
  const v = String(p || '');
  if (!v) return null;
  return !r || v.startsWith('/') || v.startsWith(`${r}/`) ? v : `${r}/${v}`;
}
function tabForSurface(s: { id: string; kind: SurfaceKind; url?: string; openPath?: string | null; deviceId?: string | null; threadId?: string | null; title?: string }): T.TerminalTab {
  const base = { kind: s.kind, tid: T.newPaneId(), sid: s.id } as T.TerminalTab;
  if (s.kind === 'chat') return { ...base, threadId: s.threadId || null, title: s.title || '' };
  if (s.kind === 'preview') return { ...base, url: s.url || '' };
  if (s.kind === 'ide') return { ...base, openPath: s.openPath || null };
  return { ...base, deviceId: s.deviceId || null, metaName: s.title || '' };
}
/** 밖→안. 데몬 표면 목록과 레이아웃을 맞춘다(변경 없으면 같은 rt). */
function reconcileSurfaces(wsId: string, rt0: WsRuntime, items: { id: string; kind: string; url?: string; openPath?: string | null; deviceId?: string | null; threadId?: string | null; title?: string }[], root?: string | null): WsRuntime {
  if (!rt0.layout) return rt0;
  if (root) {
    items = items.map((s) => (s.kind === 'ide' && s.openPath ? { ...s, openPath: ideRelIn(root, s.openPath) } : s));
    //  고치기 전에 홈 기준으로 저장된 탭을 바로잡는다.
    let layout0 = rt0.layout;
    T.eachLeaf(rt0.layout, (l) => {
      const bad = (x: any) => x.kind === 'ide' && x.openPath && ideRelIn(root, x.openPath) !== x.openPath;
      if (bad(l)) layout0 = T.mapLeaf(layout0, l.id, (x) => ({ ...(x as any), openPath: ideRelIn(root, (x as any).openPath) }));
      else if (l.kind === 'terminal' && l.tabs.some(bad)) {
        layout0 = T.mapLeaf(layout0, l.id, (x) => (x.kind === 'terminal'
          ? { ...x, tabs: x.tabs.map((t) => (bad(t) ? { ...t, openPath: ideRelIn(root, t.openPath) } : t)) } : x));
      }
    });
    if (layout0 !== rt0.layout) rt0 = { ...rt0, layout: layout0 };
  }
  //  대화 없는 채팅 표면은 표면이 아니다(열 것이 없다) — 목록에서 뺀다.
  const remote = new Map(items.filter((s) => SURFACE_KINDS.has(s.kind) && (s.kind !== 'chat' || !!s.threadId)).map((s) => [s.id, s] as const));
  const known = knownOf(wsId);
  const seen = new Set<string>();
  let changed = false;
  // ── 채팅: 같은 대화는 표면 id 가 달라도 **같은 표면**이다 ──
  //  다른 구현(PC)이 다른 id 로 등록했을 수 있다. 이 기기에 그 대화의 탭이 이미 있으면(아직 등록 전이든 내 id 로든)
  //  새 탭을 하나 더 들이지 않고 그 탭이 원격 표면의 id 를 물려받는다.
  let rt = rt0;
  {
    const byThread = new Map<string, string>();
    for (const s of remote.values()) if (s.kind === 'chat' && s.threadId && !byThread.has(s.threadId)) byThread.set(s.threadId, s.id);
    if (byThread.size) {
      const renames: [string | undefined, string, string][] = [];
      T.eachLeaf(rt.layout, (l) => {
        const each = (x: { kind?: string; sid?: string; threadId?: string | null }) => {
          if (x.kind !== 'chat' || !x.threadId) return;
          const rid = byThread.get(x.threadId);
          if (!rid || x.sid === rid || (x.sid && remote.has(x.sid))) return;
          renames.push([x.sid, rid, x.threadId]);
        };
        if (l.kind === 'terminal') l.tabs.forEach(each); else each(l as any);
      });
      for (const [from, to, threadId] of renames) {
        const s = remote.get(to)!;
        rt = { ...rt, layout: adoptChatSid(rt.layout, threadId, to) };
        if (from) known.delete(from);
        known.set(to, surfaceKey(s));
        changed = true;
      }
    }
  }
  const localThreads = new Set<string>();
  T.eachLeaf(rt.layout, (l) => {
    if (l.kind === 'terminal') { for (const t of l.tabs) if (t.kind === 'chat' && t.threadId) localThreads.add(t.threadId); }
    else if (l.kind === 'chat' && l.threadId) localThreads.add(l.threadId);
  });
  //  "닫을까" 판정 — 목록에 없고, 이 기기가 등록을 마친 것만(등록 전·등록 중은 보호). 1틱 유예(miss) 뒤 2틱째 닫는다.
  //  더블링 방지 — 같은 sid(흡수로 겹친 경우) 둘째는 즉시 닫는다(먼저 만난 것만).
  const judge = <X extends { sid?: string; miss?: number; kind?: string; deviceId?: string | null }>(x: X): 'keep' | 'mark' | 'drop' => {
    if (!x.sid) return 'keep';
    if (seen.has(x.sid)) return 'drop';
    if (remote.has(x.sid)) { seen.add(x.sid); return x.miss ? 'mark' : 'keep'; }   // mark = miss 해제
    if (surfacePending.has(x.sid) || !known.has(x.sid)) return 'keep';
    return x.miss ? 'drop' : 'mark';
  };
  const rec = (node: TilingNode): TilingNode | null => {
    if (T.isLeaf(node)) {
      if (node.kind === 'terminal') {
        const tabs: T.TerminalTab[] = []; let act = node.active; let touched = false;
        node.tabs.forEach((t, i) => {
          if (!isSurface(t)) { tabs.push(t); return; }
          const j = judge(t);
          if (j === 'keep') { tabs.push(t); return; }
          touched = true;
          if (j === 'mark') { tabs.push(remote.has(t.sid!) ? { ...t, miss: undefined } : { ...t, miss: 1 }); return; }
          if (!seen.has(t.sid!)) known.delete(t.sid!); if (i < node.active) act -= 1;   // drop(중복이면 원본의 등록은 남긴다)
        });
        if (!touched) return node;
        changed = true;
        if (!tabs.length) return node.tabs.length ? null : node;
        act = Math.max(0, Math.min(tabs.length - 1, act));
        return { ...node, tabs, active: act };
      }
      if (!isSurface(node as any)) return node;
      const j = judge(node as any);
      if (j === 'keep') return node;
      changed = true;
      if (j === 'mark') return remote.has((node as any).sid) ? { ...(node as any), miss: undefined } : { ...(node as any), miss: 1 };
      if (!seen.has((node as any).sid)) known.delete((node as any).sid); return null;
    }
    const first = rec(node.first); const second = rec(node.second);
    if (first === node.first && second === node.second) return node;
    if (!first && !second) return null;
    if (!first) return second;
    if (!second) return first;
    return { ...node, first, second };
  };
  let layout = rec(rt.layout);
  //  같은 대화가 표면 두 개로 등록돼 있어도(두 기기가 동시에 열었다) 탭은 하나만 둔다.
  const missing = [...remote.values()].filter((s) => {
    if (seen.has(s.id)) return false;
    if (s.kind !== 'chat' || !s.threadId) return true;
    if (localThreads.has(s.threadId)) return false;
    localThreads.add(s.threadId);      // 이번에 들이는 것끼리도 겹치지 않게
    return true;
  });
  if (missing.length) {
    changed = true;
    const tabsToAdd = missing.map((s) => tabForSurface(s as any));
    for (const s of missing) known.set(s.id, surfaceKey(s));
    if (!layout) {
      layout = { id: T.newPaneId(), kind: 'terminal', tabs: tabsToAdd, active: 0 } as Leaf;
    } else {
      let targetId: string | null = null;
      const focusLeaf = rt.focusId ? T.findLeaf(layout, rt.focusId) : null;
      if (focusLeaf && focusLeaf.kind === 'terminal') targetId = focusLeaf.id;
      if (!targetId) T.eachLeaf(layout, (l) => { if (!targetId && l.kind === 'terminal') targetId = l.id; });
      if (targetId) layout = T.mapLeaf(layout, targetId, (l) => (l.kind === 'terminal' ? { ...l, tabs: [...l.tabs, ...tabsToAdd] } : l));
      else {
        const anchor = T.firstLeafId(layout);
        const leafNode: Leaf = { id: T.newPaneId(), kind: 'terminal', tabs: tabsToAdd, active: 0 };
        if (anchor) layout = T.split(layout, anchor, 'h', leafNode).tree;
      }
    }
  }
  if (!changed) return rt0;
  if (!layout) {
    const leafNode: Leaf = { id: T.newPaneId(), kind: 'terminal', tabs: [], active: 0 };
    return { ...rt, layout: leafNode, focusId: leafNode.id };
  }
  const focusId = rt.focusId && T.findLeaf(layout, rt.focusId) ? rt.focusId : T.firstLeafId(layout);
  return { ...rt, layout, focusId };
}
/** 그 대화를 보는 채팅 탭/pane 의 sid 를 바꾼 새 트리(원격 표면의 id 를 물려받는다). */
function adoptChatSid(node: TilingNode, threadId: string, sid: string): TilingNode {
  if (T.isLeaf(node)) {
    if (node.kind === 'terminal') {
      if (!node.tabs.some((t) => t.kind === 'chat' && t.threadId === threadId && t.sid !== sid)) return node;
      let done = false;
      return { ...node, tabs: node.tabs.map((t) => (!done && t.kind === 'chat' && t.threadId === threadId && t.sid !== sid ? (done = true, { ...t, sid }) : t)) };
    }
    return node.kind === 'chat' && node.threadId === threadId && node.sid !== sid ? ({ ...node, sid } as Leaf) : node;
  }
  const first = adoptChatSid(node.first, threadId, sid); const second = adoptChatSid(node.second, threadId, sid);
  return first === node.first && second === node.second ? node : { ...node, first, second };
}

/** 테스트 전용 — 공유 표면 규칙(순수 함수들). 화면 코드는 쓰지 않는다. */
export const _surfaceInternals = { surfacesOf, withSurfaceIds, reconcileSurfaces, surfaceKey, knownOf, isSurface };

function reconcilePool(rt: WsRuntime, wins: { index: number; name: string; command?: string; agent?: string | boolean | null; agentName?: string | null; agentReady?: boolean | null; agentState?: string | null; agentBrand?: string | null; agentModel?: string | null; agentModelName?: string | null }[]): WsRuntime {
  if (!rt.layout) return rt;
  // 빈 목록도 신뢰한다(터미널 0개 = 정식 상태) — 다른 기기가 전부 닫았으면 여기서도 탭을 정리한다.
  //  전송/데몬 오류는 listTerminals 가 throw 해 호출측 catch 가 이번 틱을 스킵하므로 오판 없음.
  // 'new'(풀 window 확보 진행 중) 탭이 있으면 이번 틱 스킵 — 방금 만든 터미널의 중복 편입 방지.
  let pending = false;
  T.eachLeaf(rt.layout, (l) => { if (l.kind === 'terminal') { for (const t of l.tabs) if (t.win === 'new') pending = true; } });
  if (pending) return rt;
  const pool = new Map(wins.map((w) => [w.index, w] as const));
  const seen = new Set<number>();
  let changed = false;
  const rec = (node: TilingNode): TilingNode | null => {
    if (T.isLeaf(node)) {
      if (node.kind !== 'terminal') return node;
      const tabs: T.TerminalTab[] = [];
      let act = node.active;
      node.tabs.forEach((t, i) => {
        if (typeof t.win !== 'number') { tabs.push(t); return; }
        const w = pool.get(t.win);
        if (!w) {
          // 2-strike: 목록 스냅샷은 요청 "시작 시점" 기준이라, 요청 중에 생성돼 win 이 확정된
          //  새 탭이 스냅샷에 없을 수 있다(add 직후 탭 오소거 사고의 근원). 1틱 유예 후
          //  다음 틱에도 없을 때만 진짜 삭제(타 기기 close)로 확정한다.
          if (!t.miss) { changed = true; tabs.push({ ...t, miss: 1 }); return; }
          changed = true; if (i < node.active) act -= 1; return;
        }
        // 같은 터미널이 이미 앞의 pane 에 있으면 이 사본은 걷는다 — 한 터미널은 한 자리에만 보인다
        //  (드래그 재배치 레이스로 두 pane 에 나타난 사본을 다음 틱에 자가치유. 닫기는 closePane 이 풀을 보호).
        if (seen.has(t.win)) { changed = true; if (i < node.active) act -= 1; return; }
        seen.add(t.win);
        // 이름 + 실행 중 명령(pane_current_command) 동기화 — 탭 라벨 부제("터미널 1 · claude")용.
        const cmd = (w.command || '').trim();
        // 데몬 정규화 에이전트 신호 — 필드가 없으면 undefined 그대로 둔다(구 데몬 = "모름". false 로
        //  접으면 Chat 토글이 영구 소멸한다 — agentPresence.ts 정본). 값이 같으면 새 탭 객체를 만들지
        //  않아 불필요한 리렌더가 없다.
        const agent = w.agent === undefined ? undefined : w.agent;
        // agentName = 채팅이 읽을 대화 로그의 포맷을 정하는 근거(claude/codex). 이름이 바뀌면(터미널에서
        //  claude 를 끄고 codex 를 켬) 즉시 따라가야 채팅이 엉뚱한 로그를 보지 않는다.
        const agentName = typeof w.agentName === 'string' ? w.agentName : undefined;
        const agentReady = typeof w.agentReady === 'boolean' ? w.agentReady : undefined;
        const agentState = typeof w.agentState === 'string' ? w.agentState : undefined;
        // 로컬 모델 표시 정체성(2026-12-11, 추가 전용) — 로고/라벨 교정 근거. 필드 없음 = 모름(구 데몬).
        const agentBrand = typeof w.agentBrand === 'string' ? w.agentBrand : undefined;
        const agentModel = typeof w.agentModel === 'string' ? w.agentModel : undefined;
        const agentModelName = typeof w.agentModelName === 'string' ? w.agentModelName : undefined;
        if (t.miss || (w.name && t.title !== w.name) || (t.cmd || '') !== cmd
            || t.agent !== agent || (t.agentName ?? undefined) !== agentName
            || (t.agentReady ?? undefined) !== agentReady
            || (t.agentState ?? undefined) !== agentState
            || (t.agentBrand ?? undefined) !== agentBrand
            || (t.agentModel ?? undefined) !== agentModel
            || (t.agentModelName ?? undefined) !== agentModelName) {
          changed = true;
          tabs.push({ ...t, miss: undefined, title: w.name || t.title, cmd, agent, agentName, agentReady, agentState, agentBrand, agentModel, agentModelName });
          return;
        }
        tabs.push(t);
      });
      // 원래부터 빈 자리 pane(터미널 0개 상태)은 보존 — "탭이 있었다가 전부 사라진" leaf 만 제거.
      if (!tabs.length) { if (!node.tabs.length) return node; changed = true; return null; }
      act = Math.max(0, Math.min(tabs.length - 1, act));
      if (tabs.length === node.tabs.length && act === node.active && tabs.every((t, i) => t === node.tabs[i])) return node;
      return { ...node, tabs, active: act };
    }
    const first = rec(node.first);
    const second = rec(node.second);
    if (first === node.first && second === node.second) return node;
    if (!first && !second) return null;
    if (!first) return second;
    if (!second) return first;
    return { ...node, first, second };
  };
  let layout = rec(rt.layout);
  const missing = wins.filter((w) => !seen.has(w.index));
  if (missing.length) {
    changed = true;
    // 편입되는 탭도 목록이 준 신호를 처음부터 갖게 한다 — 안 넣으면 다른 기기가 만든(=이미 claude 가
    //  돌고 있는) 터미널이 이 기기에 나타난 뒤 다음 틱까지 Chat 토글 판정 근거가 비게 된다.
    const tabsToAdd: T.TerminalTab[] = missing.map((w) => ({
      win: w.index,
      title: w.name || '',
      cmd: (w.command || '').trim(),
      agent: w.agent === undefined ? undefined : w.agent,
      agentName: typeof w.agentName === 'string' ? w.agentName : undefined,
      agentReady: typeof w.agentReady === 'boolean' ? w.agentReady : undefined,
      agentState: typeof w.agentState === 'string' ? w.agentState : undefined,
      agentBrand: typeof w.agentBrand === 'string' ? w.agentBrand : undefined,
      agentModel: typeof w.agentModel === 'string' ? w.agentModel : undefined,
      agentModelName: typeof w.agentModelName === 'string' ? w.agentModelName : undefined,
    }));
    if (!layout) {
      layout = { id: T.newPaneId(), kind: 'terminal', tabs: tabsToAdd, active: 0 } as Leaf;
    } else {
      let targetId: string | null = null;
      const focusLeaf = rt.focusId ? T.findLeaf(layout, rt.focusId) : null;
      if (focusLeaf && focusLeaf.kind === 'terminal') targetId = focusLeaf.id;
      if (!targetId) T.eachLeaf(layout, (l) => { if (!targetId && l.kind === 'terminal') targetId = l.id; });
      if (targetId) {
        layout = T.mapLeaf(layout, targetId, (l) => (l.kind === 'terminal' ? { ...l, tabs: [...l.tabs, ...tabsToAdd] } : l));
      } else {
        // 터미널 pane 이 하나도 없으면(전부 IDE/프리뷰) 첫 leaf 우측 분할로 편입.
        const anchor = T.firstLeafId(layout);
        const leafNode: Leaf = { id: T.newPaneId(), kind: 'terminal', tabs: tabsToAdd, active: 0 };
        if (anchor) layout = T.split(layout, anchor, 'h', leafNode).tree;
      }
    }
  }
  if (!changed) return rt;
  if (!layout) {
    // 터미널 0개 — 빈 자리 pane 유지(자동 재생성 금지: 삭제는 전 기기 공통 의사).
    const leafNode: Leaf = { id: T.newPaneId(), kind: 'terminal', tabs: [], active: 0 };
    return { ...rt, layout: leafNode, focusId: leafNode.id };
  }
  const focusId = rt.focusId && T.findLeaf(layout, rt.focusId) ? rt.focusId : T.firstLeafId(layout);
  return { ...rt, layout, focusId };
}

// 서버 알림 행 → 로컬 항목 변환.
//  body 가 "cptenc:1:…" 접두사면 봉인된 상세(기능2) → 이 기기 열쇠로 복호. 열쇠가 없으면
//  "🔒 암호화된 내용" 으로 대체한다(잠금화면 도달 알림 자체는 subtitle 평문이라 그대로 살아 있다).
function rowToItem(row: NotifRow): NotifItem {
  return {
    id: row.id,
    source: row.source,
    kind: row.kind ?? null,
    title: row.title || '',
    subtitle: row.subtitle ?? null,
    body: e2eeSvc.openText(row.body ?? null).text,
    workspaceId: row.workspaceId ?? null,
    wsName: row.wsName ?? null,
    cwd: row.cwd ?? null,
    win: typeof row.win === 'number' ? row.win : null,
    sessionId: (row as { sessionId?: string | null }).sessionId ?? null,
    threadId: row.threadId ?? null,
    hostDeviceId: typeof row.hostDeviceId === 'number' ? row.hostDeviceId : null,
    ts: row.createdAt ? (Date.parse(row.createdAt) || Date.now()) : Date.now(),
    read: !!row.readAt,
  };
}

// leaf.win 단일 → tabs[] 마이그레이션은 tiling.migrateTree 가 정본이다(종류를 세지 않는다 — 순수 함수라 테스트가 붙는다).
const migrateTree = T.migrateTree;

// 트리 → 기기 무관 surfaces[](모바일/PC 이어받기 매니페스트).
function leafSurfaces(node: TilingNode | null, acc: any[] = []): any[] {
  if (!node) return acc;
  if (T.isLeaf(node)) {
    if (node.kind === 'terminal') {
      for (const t of node.tabs || []) {
        if (typeof t.win === 'number') acc.push({ id: `${node.id}:${t.win}`, kind: 'terminal', win: t.win, title: t.title || '' });
      }
    } else if (node.kind === 'ide') {
      acc.push({ id: node.id, kind: 'ide', path: (node as any).openPath || null });
    } else if (node.kind === 'preview') {
      acc.push({ id: node.id, kind: 'preview', url: (node as any).url || '' });
    } else if (node.kind === 'chat' && node.threadId) {
      acc.push({ id: node.id, kind: 'chat', threadId: node.threadId, title: node.title || '' });
    }
    return acc;
  }
  leafSurfaces(node.first, acc);
  leafSurfaces(node.second, acc);
  return acc;
}

function buildSessionManifest(rt: WsRuntime | undefined, device?: string): any {
  if (!rt || !rt.layout) return null;
  // device = 발신 기기 키. pull 하는 쪽이 "내가 푸시한 것"인지 판단해 win 재사용/리셋을 가른다.
  return { version: 1, device: device || '', surfaces: leafSurfaces(rt.layout), layout: rt.layout, focusId: rt.focusId || null };
}

export const WorkspaceShellProvider = ({ children }: { children: ReactNode }) => {
  const { isLoggedIn, loading: authLoading, logout } = useAuth();

  const [workspaces, setWorkspaces] = useState<WorkspaceMeta[]>([]);
  const [wsError, setWsError] = useState<string | null>(null);
  const [activeWsId, setActiveWsId] = useState<string | null>(null);
  const [runtimes, setRuntimes] = useState<Record<string, WsRuntime>>({});
  const [notifications, setNotifications] = useState<NotifItem[]>([]);
  const [me, setMe] = useState<any | null>(null);
  const [devices, setDevices] = useState<AccountDevice[]>([]);
  const [currentDeviceId, setCurrentDeviceId] = useState<number | string | null>(null);
  const [creatingWs, setCreatingWs] = useState(false);
  const [newWsOpen, setNewWsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [wsPrefs, setWsPrefs] = useState<WsPrefs>({ order: [], pinned: [], color: {}, rename: {}, seeded: [] });
  const [loading, setLoading] = useState(true);
  const [wsStatus, setWsStatus] = useState<Record<string, WsStatusInfo>>({});
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  // 기능2 — 이 기기의 암호화 상태(구독) + 승인 대기 중인 다른 기기 목록.
  const [e2ee, setE2ee] = useState<E2eeStatus>(() => e2eeSvc.getStatus());
  const [trustRequests, setTrustRequests] = useState<PendingDevice[]>([]);

  // 콜백에서 최신 상태 참조(stale 클로저 방지).
  const runtimesRef = useRef(runtimes); runtimesRef.current = runtimes;
  const activeWsIdRef = useRef(activeWsId); activeWsIdRef.current = activeWsId;
  const wsPrefsRef = useRef(wsPrefs); wsPrefsRef.current = wsPrefs;
  const workspacesRef = useRef(workspaces); workspacesRef.current = workspaces;
  const notificationsRef = useRef(notifications); notificationsRef.current = notifications;
  // 기기 우선 사이드바 — 콜백들이 최신 값을 동기로 읽어야 한다(렌더 사이 setState 지연 회피).
  const devicesRef = useRef(devices); devicesRef.current = devices;
  const currentDeviceIdRef = useRef(currentDeviceId); currentDeviceIdRef.current = currentDeviceId;

  // 영속화(pc-ui.json 대응) 디바운스.
  const uiSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoredRef = useRef(false);
  // 복원 완료를 기다리는 Promise — 예전엔 loadWorkspaces 가 20ms 폴링으로 최대 3초를 기다렸다
  //  (콜드스타트 스플래시 체류가 그만큼 늘어남). resolve 는 복원 세터(restoredRef=true 지점)가 호출.
  const restoredResolveRef = useRef<(() => void) | null>(null);
  const restoredPromiseRef = useRef<Promise<void>>(new Promise((res) => { restoredResolveRef.current = res; }));
  // 복원된 활성 워크스페이스 id — setActiveWsId 는 비동기(다음 렌더에 ref 반영)라, 복원 직후
  //  loadWorkspaces 가 이 값을 동기로 읽어 "이미 복원된 활성 ws"를 알 수 있게 한다(복제 경주 차단).
  const restoredActiveRef = useRef<string | null>(null);
  const schedulePersistUi = useCallback(() => {
    if (uiSaveTimer.current) clearTimeout(uiSaveTimer.current);
    uiSaveTimer.current = setTimeout(() => {
      const ws: Record<string, any> = {};
      // ★ 휘발 판정 신호(agent·agentState)는 저장하지 않는다 — PC `state.js serialize()` 의
      //  stripVolatile 미러. 저장하면 다음 실행 첫 5~9초(호스트 오프라인이면 무기한)를 지난 세션의
      //  `agent:false` 가 지배해 claude 가 도는데도 Chat 토글이 사라진다(T.stripVolatile 주석 참조).
      for (const [id, rt] of Object.entries(runtimesRef.current)) ws[id] = { layout: T.stripVolatile(rt.layout), focusId: rt.focusId };
      // v: 3 = 공유 풀 아키텍처 이후 저장본(win=풀 인덱스, 복원 시 재사용 가능 표식).
      const payload = { v: 3, activeWsId: activeWsIdRef.current, ws, wsPrefs: wsPrefsRef.current };
      AsyncStorage.setItem(UI_KEY, JSON.stringify(payload)).catch(() => {});
    }, 600);
  }, []);

  // 이 기기의 세션/매니페스트 키 — 최초 1회 로드(ms 단위, 이후 ref 로 동기 참조).
  const clientKeyRef = useRef('');
  useEffect(() => { daemonService.getClientKey().then((k) => { clientKeyRef.current = k; }).catch(() => {}); }, []);

  // 세션 매니페스트 동기화 폐지(공유 풀 모델) — 배치는 기기별(로컬 영속만), 터미널 내역은
  //  tmux 풀이 원천이라 리컨실러가 실시간 동기화한다. (레이아웃 원격 push/pull 은 pane 을
  //  갈아치우며 스트림 킥/복제 혼란을 만들던 주범이라 제거.)
  const scheduleSessionPush = useCallback(() => { /* no-op */ }, []);

  // 상태 변경 후 공통 후처리(영속화 + 세션 푸시).
  const afterChange = useCallback(() => { schedulePersistUi(); scheduleSessionPush(); }, [schedulePersistUi, scheduleSessionPush]);

  // ── 조회 헬퍼 ──
  const isLocal = useCallback((w?: WorkspaceMeta | null) => !!w && (w.compute === 'local' || (!w.compute && !!w.localPath)), []);
  const activeWs = useCallback(() => workspacesRef.current.find((w) => w.id === activeWsIdRef.current) || null, []);
  const wsRuntime = useCallback((id: string) => runtimesRef.current[id] || null, []);
  const wsDisplayName = useCallback((w: WorkspaceMeta) => (w && (wsPrefsRef.current.rename[w.id] || w.name)) || i18n.t('워크스페이스'), []);
  const wsColor = useCallback((id: string) => wsPrefsRef.current.color[id] || null, []);
  const wsPinned = useCallback((id: string) => wsPrefsRef.current.pinned.includes(id), []);

  const ensureWsOrder = useCallback((prefs: WsPrefs, list: WorkspaceMeta[]): WsPrefs => {
    const order = prefs.order.slice();
    for (const w of list) if (!order.includes(w.id)) order.push(w.id);
    return {
      ...prefs,
      order: order.filter((id) => list.some((w) => w.id === id)),
      pinned: prefs.pinned.filter((id) => list.some((w) => w.id === id)),
    };
  }, []);

  const sortedWorkspaces = useCallback((): WorkspaceMeta[] => {
    const prefs = wsPrefsRef.current;
    // ★ 작업 worktree 워크스페이스는 **기본 셀렉터에서** 거른다(설계 §4) — 사이드바·PC 전환 자동 선택·
    //  ws.selectN 이 전부 이 함수를 탄다. 개별 뷰마다 거르면 새 소비자가 생길 때마다 샌다.
    const list = workspacesRef.current.filter((w) => !isTaskWorkspaceMeta(w));
    const idx = (id: string) => { const i = prefs.order.indexOf(id); return i === -1 ? 1e9 : i; };
    return list.slice().sort((a, b) => {
      const pa = prefs.pinned.includes(a.id) ? 0 : 1, pb = prefs.pinned.includes(b.id) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return idx(a.id) - idx(b.id);
    });
  }, []);

  // ── 기기 우선 사이드바 (2026-08-14 사용자 확정 · PC state.js 미러) ─────────────
  // 옛 구조: 프로젝트(projectId) 묶음 ⊃ 기기별 사본. 새 구조: **PC 를 먼저 고르고 그 PC 의
  //  워크스페이스만 본다.** 워크스페이스는 원래 그 PC 의 로컬 폴더라 이쪽이 실제 소유 관계와 같다.
  //  ⚠ 판정 규칙은 PC `pcDevices/activeDeviceId/workspacesForDevice` 와 글자까지 같아야 한다.
  const [activeDeviceId, setActiveDeviceIdState] = useState<number | string | null>(null);
  const activeDeviceIdRef = useRef(activeDeviceId); activeDeviceIdRef.current = activeDeviceId;

  /** 사이드바에 그릴 기기 = **PC 뿐**. 모바일(controller)·클라우드 러너는 대상이 아니다. */
  const pcDevices = useCallback((): AccountDevice[] => (
    (devicesRef.current || []).filter((d) => d && (d as any).role !== 'controller' && (d as any).runnerKind !== 'cloud')
  ), []);

  /** 지금 선택된 PC — 저장값이 사라진 기기를 가리키면 이 기기(폰이면 첫 PC)로 떨어진다. */
  const resolvedDeviceId = useCallback((): number | string | null => {
    const list = pcDevices();
    if (!list.length) return null;
    const has = (id: any) => id != null && list.some((d) => String(d.id) === String(id));
    if (has(activeDeviceIdRef.current)) return activeDeviceIdRef.current;
    const mine = list.find((d) => (d as any).isCurrent) || list.find((d) => String(d.id) === String(currentDeviceIdRef.current));
    return (mine || list[0]).id;
  }, [pcDevices]);

  // PC 별 마지막 워크스페이스(메모리 정본 + AsyncStorage 반영). AsyncStorage 는 비동기라 읽기를
  //  기다릴 수 없다 — 부팅 시 1회 하이드레이트하고 그 뒤로는 ref 가 정본이다.
  const lastWsByDeviceRef = useRef<Record<string, string>>({});
  const rememberLastWs = useCallback((deviceId: number | string | null | undefined, wsId: string) => {
    if (deviceId == null || !wsId) return;
    if (lastWsByDeviceRef.current[String(deviceId)] === wsId) return;
    lastWsByDeviceRef.current = { ...lastWsByDeviceRef.current, [String(deviceId)]: wsId };
    AsyncStorage.setItem(LAST_WS_KEY, JSON.stringify(lastWsByDeviceRef.current)).catch(() => {});
  }, []);

  /** 그 PC 에 등록된 워크스페이스만(표시 순서는 기존 정렬 규칙 그대로). */
  const workspacesForDevice = useCallback((id: number | string | null): WorkspaceMeta[] => {
    const list = sortedWorkspaces().filter((w) => isLocal(w));
    if (id == null) return list;
    const isMine = pcDevices().some((d) => String(d.id) === String(id)
      && ((d as any).isCurrent || String(d.id) === String(currentDeviceIdRef.current)));
    const onlyOnePc = pcDevices().length === 1;
    return list.filter((w) => {
      // 귀속(hostDeviceId)이 없는 항목 —
      //  ★ 2026-09-07 실사고: 서버가 귀속을 안 심은 워크스페이스가 **폰 사이드바에서 통째로
      //   사라졌다**(PC 에선 보였다). isMine 은 "이 기기가 그 PC 다" 라는 뜻이라, 폰에서 PC 를
      //   고르면 언제나 false 이기 때문. PC 가 하나뿐이면 답이 하나뿐이므로 그 PC 것으로 본다.
      //   (서버도 같은 규칙으로 자동 복구·저장하므로 이 폴백은 그 사이의 공백만 메운다.)
      if (w.hostDeviceId == null) return isMine || onlyOnePc;
      return String(w.hostDeviceId) === String(id);
    });
  }, [sortedWorkspaces, isLocal, pcDevices]);

  // setActive 는 아래에서 정의된다(런타임/세션 보장에 얽혀 있다) — PC 전환이 그걸 호출해야 해서
  //  ref 로 건너뛴다. 순서를 바꾸는 것보다 이 한 줄이 덜 위험하다.
  const setActiveRef = useRef<(id: string | null) => void>(() => {});

  const setActiveDevice = useCallback((id: number | string) => {
    setActiveDeviceIdState(id);
    activeDeviceIdRef.current = id;
    AsyncStorage.setItem(ACTIVE_DEVICE_KEY, String(id)).catch(() => {});
    // ★ 그 PC 에서 마지막에 보던 워크스페이스로 곧장 들어간다(2026-08-14 사용자 확정) — PC 만 바뀌고
    //   본문은 옛 PC 의 워크스페이스가 그대로 남아 있으면 "어느 PC 를 보는 중인지"를 잃는다.
    const list = workspacesForDevice(id);
    const wanted = lastWsByDeviceRef.current[String(id)];
    const next = (wanted && list.find((w) => w.id === wanted)) || list[0] || null;
    setActiveRef.current(next ? next.id : null);
  }, [workspacesForDevice]);

  // ── 런타임 보장 ──
  //  최초 진입(기기별 1회)에만 'new' 터미널 시드(기존 입양 우선·없으면 생성). 이미 시드한 적 있으면
  //  빈 pane 으로 시작해 리컨실러가 실제 터미널 목록을 그대로 반영한다 — 터미널 0개 상태 존중.
  const ensureRuntime = useCallback((id: string) => {
    setRuntimes((prev) => {
      if (prev[id]) return prev;
      const seeded = wsPrefsRef.current.seeded.includes(id);
      const layout = seeded
        ? ({ id: T.newPaneId(), kind: 'terminal', tabs: [], active: 0 } as Leaf)
        : T.leaf('terminal', { win: 'new' });
      return { ...prev, [id]: { layout, focusId: T.firstLeafId(layout), ports: [] } };
    });
    setWsPrefs((p) => (p.seeded.includes(id) ? p : { ...p, seeded: [...p.seeded, id] }));
  }, []);

  // ── wsPrefs 액션 ──
  const applyWsVisualOrder = useCallback((ids: string[]) => {
    setWsPrefs((p) => ({ ...p, order: ids.slice() }));
    afterChange();
  }, [afterChange]);

  const moveWs = useCallback((id: string, dir: 'up' | 'down' | 'top') => {
    const ids = sortedWorkspaces().map((w) => w.id);
    const i = ids.indexOf(id);
    if (i < 0) return;
    const j = dir === 'top' ? 0 : dir === 'up' ? i - 1 : i + 1;
    if (dir !== 'top' && (j < 0 || j >= ids.length)) return;
    ids.splice(i, 1);
    ids.splice(dir === 'top' ? 0 : j, 0, id);
    applyWsVisualOrder(ids);
  }, [sortedWorkspaces, applyWsVisualOrder]);

  const togglePinWs = useCallback((id: string) => {
    setWsPrefs((p) => ({ ...p, pinned: p.pinned.includes(id) ? p.pinned.filter((x) => x !== id) : [...p.pinned, id] }));
    afterChange();
  }, [afterChange]);

  const setWsColor = useCallback((id: string, color: string) => {
    setWsPrefs((p) => {
      const next = { ...p.color };
      if (color) next[id] = color; else delete next[id];
      return { ...p, color: next };
    });
    afterChange();
  }, [afterChange]);

  const renameWs = useCallback((id: string, name: string) => {
    const v = String(name || '').trim();
    setWsPrefs((p) => {
      const next = { ...p.rename };
      if (v) next[id] = v.slice(0, 80); else delete next[id];
      return { ...p, rename: next };
    });
    afterChange();
  }, [afterChange]);

  // ── pane 조작 ──
  const updateRuntime = useCallback((wsId: string, fn: (rt: WsRuntime) => WsRuntime) => {
    setRuntimes((prev) => {
      const cur = prev[wsId];
      if (!cur) return prev;
      return { ...prev, [wsId]: fn(cur) };
    });
    afterChange();
  }, [afterChange]);

  const splitPane = useCallback((paneId: string, dir: 'h' | 'v', kind: T.PaneKind, opts?: T.LeafOpts) => {
    const wsId = activeWsIdRef.current;
    if (!wsId || !paneId) return;
    updateRuntime(wsId, (rt) => {
      // 새 터미널 pane = 풀에 새 터미널('new' → terminal.new 가 생성, 전 기기에 나타남).
      const node: Leaf = kind === 'preview' || kind === 'ide' ? T.leaf(kind, opts) : T.leaf('terminal', { win: 'new' });
      const r = T.split(rt.layout, paneId, dir, node);
      return { ...rt, layout: r.tree, focusId: r.added.id };
    });
  }, [updateRuntime]);

  const splitFocused = useCallback((dir: 'h' | 'v', kind: T.PaneKind, opts?: T.LeafOpts) => {
    const wsId = activeWsIdRef.current;
    const rt = wsId ? runtimesRef.current[wsId] : null;
    if (rt && rt.focusId) splitPane(rt.focusId, dir, kind, opts);
  }, [splitPane]);

  const closePane = useCallback((wsId: string, paneId: string, opts?: { keepTerminals?: boolean }) => {
    if (!wsId || !paneId) return;
    const rt = runtimesRef.current[wsId];
    const ws = workspacesRef.current.find((x) => x.id === wsId);
    if (rt && !opts?.keepTerminals) {
      const leaf = T.findLeaf(rt.layout, paneId);
      // 터미널 pane 닫기 = 그 탭들의 터미널을 풀에서 완전 삭제(전 기기 공통. 마지막 링크였던 뷰 세션은 자동 소멸).
      //  keepTerminals: 드래그로 탭을 옮긴 뒤의 빈 pane 정리 등 — 풀 터미널은 살린다.
      if (leaf && leaf.kind === 'terminal' && ws) {
        //  ★ 다른 pane 이 아직 같은 터미널(win)을 보여 주고 있으면 풀에서 지우지 않는다 — 드래그 재배치 중에 한 터미널이
        //   두 pane 으로 나타난 일이 있었고(2026-10 QA), 그중 하나를 닫자 **둘 다 실제로 사라졌다**. 닫는 것은 그 pane 의
        //   자리뿐이고, 터미널은 마지막 보는 곳이 닫힐 때 지운다.
        const stillShown = new Set<number>();
        T.eachLeaf(rt.layout, (l) => {
          if (l.id === paneId || l.kind !== 'terminal') return;
          for (const t of l.tabs || []) if (T.isTermTab(t) && typeof t.win === 'number') stillShown.add(t.win);
        });
        for (const t of leaf.tabs || []) {
          if (typeof t.win === 'number' && !stillShown.has(t.win)) daemonService.closeTerminal(ws.localPath || '', t.win, ws.hostDeviceId ?? null).catch(() => {});
        }
      }
    }
    updateRuntime(wsId, (cur) => {
      const r = T.closeLeaf(cur.layout, paneId);
      let layout = r.tree;
      let focusId = r.focusId || (layout ? T.firstLeafId(layout) : null);
      if (!layout) {
        // 마지막 pane 닫힘 = 터미널 0개 상태 유지(자동 재생성 금지) — 빈 자리 pane 에서 + 로 추가.
        const empty = { id: T.newPaneId(), kind: 'terminal', tabs: [], active: 0 } as Leaf;
        layout = empty; focusId = empty.id;
      }
      return { ...cur, layout, focusId };
    });
  }, [updateRuntime]);

  const closeFocused = useCallback(() => {
    const wsId = activeWsIdRef.current;
    const rt = wsId ? runtimesRef.current[wsId] : null;
    if (wsId && rt?.focusId) closePane(wsId, rt.focusId);
  }, [closePane]);

  // (cwd,win) 스코프 읽음 — 로컬 캐시에 해당 미읽음이 있을 때만 서버 호출(낙관적 즉시 반영).
  //  win=null 은 ws-수준(해당 cwd 의 pane 미지정 알림) 읽음.
  const maybeMarkScopeRead = useCallback((cwd: string | null | undefined, win: number | null) => {
    if (!cwd) return;
    const hit = notificationsRef.current.filter((n) => !n.read && n.cwd === cwd && (win === null ? n.win == null : n.win === win));
    if (!hit.length) return;
    const ids = new Set(hit.map((n) => n.id));
    setNotifications((prev) => prev.map((n) => (ids.has(n.id) ? { ...n, read: true } : n)));
    notificationService.markRead({ scope: { cwd, win } }).catch(() => { /* 서버 미가용 — 로컬 반영 유지 */ });
  }, []);

  // 미읽음 알림이 귀속된 터미널(win)을 그 pane 의 활성 탭 + 포커스로 올린다(읽음 처리는 안 함).
  //  워크스페이스 클릭/딥링크 진입 시 "알림 온 터미널을 잘 보이게" 하는 용도.
  const activateNotifTerminal = useCallback((wsId: string, preferredWin?: number | null) => {
    const ws = workspacesRef.current.find((w) => w.id === wsId);
    const rt = runtimesRef.current[wsId];
    if (!ws?.localPath || !rt) return;
    const unreadWins = new Set(
      notificationsRef.current
        .filter((n) => !n.read && n.cwd === ws.localPath && typeof n.win === 'number')
        .map((n) => n.win as number),
    );
    if (!unreadWins.size) return;
    const target = (typeof preferredWin === 'number' && unreadWins.has(preferredWin)) ? preferredWin : null;
    let hitLeaf: string | null = null;
    let hitTab = -1;
    T.eachLeaf(rt.layout, (l) => {
      if (hitLeaf || l.kind !== 'terminal') return;
      const idx = l.tabs.findIndex((t) => T.isTermTab(t) && typeof t.win === 'number' && (target != null ? t.win === target : unreadWins.has(t.win as number)));
      if (idx >= 0) { hitLeaf = l.id; hitTab = idx; }
    });
    if (!hitLeaf) return;
    updateRuntime(wsId, (rt2) => ({
      ...rt2,
      focusId: hitLeaf!,
      layout: T.mapLeaf(rt2.layout, hitLeaf!, (l) => (l.kind === 'terminal' ? { ...l, active: hitTab } : l)),
    }));
  }, [updateRuntime]);

  // 작업 카드 [터미널 열기] — 그 tid 를 가진 터미널 탭을 활성+포커스. 새로 등록된 worktree 워크스페이스는
  //  런타임·리컨실이 한 박자 늦게 생기므로 짧게 재시도한다(최대 ~3초). 못 찾으면 워크스페이스 활성화만 남는다.
  const focusTerminal = useCallback((wsId: string, win: number) => {
    let tries = 0;
    const attempt = () => {
      tries += 1;
      const rt = runtimesRef.current[wsId];
      let hitLeaf: string | null = null;
      let hitTab = -1;
      if (rt) {
        T.eachLeaf(rt.layout, (l) => {
          if (hitLeaf || l.kind !== 'terminal') return;
          const idx = l.tabs.findIndex((t) => T.isTermTab(t) && t.win === win);
          if (idx >= 0) { hitLeaf = l.id; hitTab = idx; }
        });
      }
      if (hitLeaf) {
        updateRuntime(wsId, (rt2) => ({
          ...rt2,
          focusId: hitLeaf!,
          layout: T.mapLeaf(rt2.layout, hitLeaf!, (l) => (l.kind === 'terminal' ? { ...l, active: hitTab } : l)),
        }));
        return;
      }
      if (tries < 12) setTimeout(attempt, 250);
    };
    setTimeout(attempt, 200);
  }, [updateRuntime]);

  // 채팅 알림·딥링크의 목적지 — 그 대화의 탭. 런타임(레이아웃)이 아직 없으면(콜드스타트) 잠깐 기다렸다 다시 본다.
  const openChatThread = useCallback((wsId: string, threadId: string, title?: string) => {
    if (!wsId || !threadId) return;
    require('../workspace/home/homeUi').closeHome();
    let tries = 0;
    const attempt = () => {
      tries += 1;
      if (runtimesRef.current[wsId]) { updateRuntime(wsId, (rt) => openChat(rt, threadId, title)); return; }
      if (tries < 12) setTimeout(attempt, 250);
    };
    attempt();
  }, [updateRuntime]);

  const focusPane = useCallback((paneId: string) => {
    const wsId = activeWsIdRef.current;
    if (!wsId) return;
    // pane 포커스는 읽음 트리거가 아니다 — 프로그램적 포커스(워크스페이스/딥링크 활성화)로 알림이
    //  잘못 읽히지 않도록. 읽음은 사용자가 실제로 터미널을 터치(onInteract)하거나 탭을 클릭할 때만.
    // 이미 포커스된 pane 이면 무시 — 불필요한 setRuntimes/persist/session-push 리렌더가
    // 터미널 WebView 를 blur 시켜 키보드가 즉시 내려가 입력이 안 되는 문제를 유발했다.
    if (runtimesRef.current[wsId]?.focusId === paneId) return;
    updateRuntime(wsId, (rt) => ({ ...rt, focusId: paneId }));
  }, [updateRuntime]);

  const setRatio = useCallback((branchPath: Array<'first' | 'second'>, ratio: number) => {
    const wsId = activeWsIdRef.current;
    if (wsId) updateRuntime(wsId, (rt) => ({ ...rt, layout: T.setRatio(rt.layout, branchPath, ratio) }));
  }, [updateRuntime]);

  const setTerminalTabs = useCallback((paneId: string, tabs: T.TerminalTab[], active: number) => {
    const wsId = activeWsIdRef.current;
    if (!wsId) return;
    updateRuntime(wsId, (rt) => ({
      ...rt,
      layout: T.mapLeaf(rt.layout, paneId, (l) => (l.kind === 'terminal' ? { ...l, tabs, active } : l)),
    }));
    // 탭 전환 자체는 읽음이 아니다(프로그램적 활성화 포함). 읽음은 사용자가 터미널을 실제로
    //  터치(onInteract)하거나 탭을 직접 클릭할 때 markScopeRead 로 별도 처리한다.
  }, [updateRuntime]);

  const replaceLayout = useCallback((wsId: string, layout: TilingNode, focusId?: string | null) => {
    setRuntimes((prev) => ({ ...prev, [wsId]: { layout, focusId: focusId ?? T.firstLeafId(layout), ports: prev[wsId]?.ports || [] } }));
    afterChange();
  }, [afterChange]);

  // leaf 필드 패치(프리뷰 url, IDE openPath 등) — mapLeaf 불변 갱신.
  const patchLeaf = useCallback((paneId: string, patch: Record<string, unknown>) => {
    const wsId = activeWsIdRef.current;
    if (!wsId) return;
    updateRuntime(wsId, (rt) => ({
      ...rt,
      layout: T.mapLeaf(rt.layout, paneId, (l) => ({ ...l, ...patch } as typeof l)),
    }));
  }, [updateRuntime]);

  // pane 통째 이동(드래그): side=null 스왑, 방향=그쪽으로 분할 삽입(노드 identity 보존 → 상태 유지).
  const movePane = useCallback((srcId: string, targetId: string, side: T.Side) => {
    const wsId = activeWsIdRef.current;
    if (!wsId || srcId === targetId) return;
    updateRuntime(wsId, (rt) => {
      const r = T.moveLeaf(rt.layout, srcId, targetId, side);
      if (!r.movedId) return rt;
      return { ...rt, layout: r.tree, focusId: r.movedId };
    });
  }, [updateRuntime]);

  // 준비된 leaf 를 target 의 방향 분할로 삽입(탭 드래그 → 새 분할 pane. win 이 이미 확정된 leaf 를 넣는다).
  const insertLeaf = useCallback((targetId: string, side: Exclude<T.Side, null>, leafNode: T.Leaf) => {
    const wsId = activeWsIdRef.current;
    if (!wsId || !targetId) return;
    updateRuntime(wsId, (rt) => {
      const dir: 'h' | 'v' = side === 'left' || side === 'right' ? 'h' : 'v';
      const before = side === 'left' || side === 'top';
      const r = T.split(rt.layout, targetId, dir, leafNode, before);
      return { ...rt, layout: r.tree, focusId: leafNode.id };
    });
  }, [updateRuntime]);

  // ── 세션 이어받기 폐지(공유 풀 모델) — 배치는 기기별. 터미널 내역은 풀 리컨실러가 동기화. ──
  const pullSession = useCallback(async (_wsId: string) => { /* no-op */ }, []);

  // ── 호스트(데몬) 온/오프라인 라이브 반영 ──
  //  근원 2개: ① back runner_status 팬아웃(접속/종료 즉시) ② 풀 리컨실러의 RPC 실패/성공(폴백 자가치유).
  //  알림 UI 는 pane 그리드의 차단 오버레이 하나로 통일(중복 알럿 금지 — 사용자 확정 스펙).
  const applyHostOnline = useCallback((deviceId: number | null, wsIdHint: string | null, online: boolean, _deviceName?: string) => {
    const match = (w: WorkspaceMeta) => (deviceId != null ? w.hostDeviceId === deviceId : w.id === wsIdHint);
    if (!workspacesRef.current.some((w) => match(w) && (w.hostOnline ?? true) !== online)) return;
    setWorkspaces((cur) => cur.map((w) => (match(w) && (w.hostOnline ?? true) !== online ? { ...w, hostOnline: online } : w)));
  }, []);

  // ── ui_command 브리지 지원 ──
  // status.changed 수신 상태 반영(휘발성 — 영속화 없음). null = 상태 해제.
  const setWsStatusInfo = useCallback((wsId: string, info: WsStatusInfo | null) => {
    setWsStatus((prev) => {
      if (!info) {
        if (!prev[wsId]) return prev;
        const next = { ...prev }; delete next[wsId]; return next;
      }
      return { ...prev, [wsId]: info };
    });
  }, []);
  // 풀 리컨실 즉시 트리거(pool.changed) — 주기 폴링 effect 의 tick 을 ref 로 노출해 호출.
  const poolTickRef = useRef<(() => void) | null>(null);
  const cloudWakeAtRef = useRef(new Map<string, number>()); // 클라우드 웨이크 쿨다운(ws별)
  const reconcilePoolNow = useCallback(() => { poolTickRef.current?.(); }, []);

  // 워크스페이스 진입 시 러너 확보 — 로컬은 활성 전환, 클라우드는 동면 러너 자동 웨이크(멱등).
  //  setActive(수동 선택)와 최초 자동 진입(loadWorkspaces) 양쪽에서 호출해 "열면 곧 붙는다"를 보장.
  const ensureRunnerFor = useCallback((id: string) => {
    const w = workspacesRef.current.find((x) => x.id === id);
    if (!w) return;
    // 멀티 PC: 로컬 러너는 활성 전환만(터미널/fs/프리뷰는 호출마다 hostDeviceId 직결).
    if (w.compute === 'local' && w.hostDeviceId != null) {
      daemonService.getStatus().then((st) => {
        const target = (st.runners || []).find((r) => r.deviceId === w.hostDeviceId);
        if (target && !target.active) return daemonService.activateRunner(w.hostDeviceId as number).then(() => undefined);
        return undefined;
      }).catch(() => { /* 호스트 미연결 — 오프라인 사본 그대로 표시 */ });
      return;
    }
    if (w.compute === 'cloud') {
      // 클라우드 자동 웨이크 — 동면(컨테이너 제거)된 러너는 열기만으로는 안 깨어난다(웨이크 호출처가
      //  핸드오프 훅뿐이던 공백). ensure 로 기동을 보장하고, 릴레이에 붙는 대로 활성 러너로 전환 후
      //  풀 리컨실을 즉시 당긴다. 60s 쿨다운으로 재진입 중복 호출 방지.
      const now = Date.now();
      if (now - (cloudWakeAtRef.current.get(id) || 0) <= 60_000) return;
      cloudWakeAtRef.current.set(id, now);
      daemonService.ensureCloudRunner(id).then(() => {
        const tryActivate = (left: number) => {
          daemonService.getStatus().then((st) => {
            const cloud = (st.runners || []).find((r) => r.kind === 'cloud');
            if (cloud) {
              if (!cloud.active) void daemonService.activateRunner(cloud.deviceId).catch(() => {});
              reconcilePoolNow();
              return;
            }
            if (left > 0) setTimeout(() => tryActivate(left - 1), 2000);
          }).catch(() => { if (left > 0) setTimeout(() => tryActivate(left - 1), 2000); });
        };
        tryActivate(20);
      }).catch(() => { /* 게이팅 OFF/쿼터 초과 등 — 기존 오프라인 UX 폴백 */ });
    }
  }, [reconcilePoolNow]);

  const setActive = useCallback((id: string | null, opts?: { allowTask?: boolean }) => {
    if (id && !opts?.allowTask) {
      // 작업 워크스페이스를 옛 경로(알림 점프·팔레트·원격 wsSelect)로 여는 것은 현황판으로 돌린다 —
      //  사이드바에 없는 워크스페이스가 본문에 뜨면 "어디서 왔는지" 를 잃는다(설계 §4).
      const m = workspacesRef.current.find((w) => w.id === id);
      if (m && isTaskWorkspaceMeta(m)) { openTasksDashboard({ cwd: m.localPath || null }); return; }
    }
    setActiveWsId(id);
    if (id) {
      // 사이드바 선택 PC 를 이 워크스페이스의 호스트로 맞춘다 — 팔레트·알림 점프로 다른 PC 의
      //  워크스페이스가 열렸는데 목록은 옛 PC 를 보여 주면 지금 어느 PC 를 보는지 잃는다(PC 미러).
      const meta = workspacesRef.current.find((w) => w.id === id);
      if (meta && meta.hostDeviceId != null && String(meta.hostDeviceId) !== String(activeDeviceIdRef.current)) {
        setActiveDeviceIdState(meta.hostDeviceId);
        activeDeviceIdRef.current = meta.hostDeviceId;
        AsyncStorage.setItem(ACTIVE_DEVICE_KEY, String(meta.hostDeviceId)).catch(() => {});
      }
      rememberLastWs(meta?.hostDeviceId ?? activeDeviceIdRef.current, id);
      ensureRunnerFor(id);
      ensureRuntime(id); void pullSession(id);
      // 워크스페이스 진입은 읽음 처리하지 않는다 — 사용자가 실제 그 터미널을 볼 때까지 알림을 유지.
      //  대신 진입 시 미읽음 알림이 있으면 그 터미널을 활성 탭/포커스로 올려 눈에 띄게 한다(activateNotifTerminal).
    }
    afterChange();
  }, [ensureRunnerFor, ensureRuntime, pullSession, afterChange, rememberLastWs]);
  setActiveRef.current = setActive;

  // 호스트별 LAN 주소 세대(휘발성) — runner_status.lanEpoch 변화 감지용. 값 자체는 UI 에 안 쓴다.
  const lanEpochRef = useRef(new Map<number, number>());

  // runner_status(호스트 데몬 온/오프라인) 실시간 구독 — notif WSS/SSE 채널 동승 프레임.
  useEffect(() => {
    if (!isLoggedIn) return;
    notificationService.setRunnerStatusListener((e) => {
      applyHostOnline(e.deviceId, null, e.online, e.deviceName);
      // 업데이트 재시작 표식 — 끊김의 **이유**를 화면에 남긴다(고장으로 오해하지 않게).
      //  · online && updating = 곧 내려간다는 예고(PC 가 적용 직전에 보냄)
      //  · !online && reason==='updating' = 방금 그 이유로 내려갔다
      //  · 그 외의 online = 돌아왔다 → 표식 소멸
      if (e.updating || (!e.online && e.reason === 'updating')) hostUpdating.markHostUpdating(e.deviceId, e.toVersion);
      else if (e.online) hostUpdating.clearHostUpdating(e.deviceId);
      // "적용만 남은 업데이트" — 폰에서 원격으로 적용을 걸 수 있는 근거. online 프레임에만 실린다
      //  (오프라인 호스트에 버튼을 띄우면 눌러도 아무 일이 없다). 리플레이에도 실려 나중 접속도 안다.
      if (e.online) hostUpdating.setHostUpdateReady(e.deviceId, e.updateReady ? (e.toVersion || 'new') : '');
      // 그 호스트의 열쇠 세대(0=없음) 보관 — 설정의 **정직한 자물쇠** 표시 근거(hostLock.ts).
      //  오프라인이면 항목 삭제(null): 마지막 값은 근거가 사라진 사진이다.
      hostLock.setHostE2eeEpoch(e.deviceId, e.online ? (e.e2eeEpoch ?? 0) : null);
      // 그 호스트가 죽으면 마지막 agent_state push 는 근거가 사라진 사진일 뿐 → 폐기해 폴백으로 되돌린다
      //  (계약 §1.5 (b)). 반대로 남겨두면 "끝난 에이전트에 Chat 토글 영구 고착"이 된다.
      if (!e.online) agentStateStore.dropHost(e.deviceId);
      // 작업(Agent Tasks) — online 전이마다 caps 재조회 + 그 PC 의 task.list(설계 §2.3/§3.4).
      //  caps 는 runner_status 프레임에 없다 → GET /status 가 유일한 출처다.
      else {
        onTaskHostOnline(e.deviceId);
        setTimeout(() => { void refreshOrchHost(Number(e.deviceId)); }, 1500); // caps 재조회가 끝난 뒤
        // 자동화(auto.v1) — caps 를 새로 받은 뒤 그 PC 의 auto.list(사이드바 배지·열린 장소). refreshHostCaps 는 겹치면 공유한다.
        void taskCapsService.refreshHostCaps();
      }
      // PC 깨어 있기(power.v1) — runner_status.awake 불리언(§6.6 상태 표시). 구 back 은 필드가 없다 → 표시 안 함.
      setHostAwake(e.deviceId, e.online, (e as any).awake);
      // LAN 주소 세대가 바뀌면(호스트가 Wi-Fi 를 옮겼다) 기존 직결 링크는 죽은 주소를 물고 있다 →
      //  링크를 버리고 즉시 재승격 시도(설계 §6 revival trigger). 경로 상태와 호스트 온라인 상태는
      //  **완전히 분리된 두 값**이므로 이 호출이 오프라인 판정에 영향을 주지 않는다.
      if (e.online && lanEpochRef.current.get(e.deviceId) !== e.lanEpoch) {
        const prev = lanEpochRef.current.get(e.deviceId);
        lanEpochRef.current.set(e.deviceId, e.lanEpoch ?? 0);
        if (prev !== undefined) lanLink.onHostLanChanged(e.deviceId);
      }
    });
    return () => notificationService.setRunnerStatusListener(null);
  }, [isLoggedIn, applyHostOnline]);

  // agent_state(기능3) 실시간 구독 — 알림 WSS/SSE 채널 동승 프레임을 모듈 스토어로 흘린다.
  //  · 상태는 Context state 로 올리지 않는다: pane 렌더만 쓰는 값이라 셸 전체를 리렌더시킬 이유가 없고,
  //    PaneView 가 useSyncExternalStore 로 해당 (host,cwd,win) 만 구독한다(PC state.js agentStates 미러).
  //  · 채널 재연결/포그라운드 복귀 = 놓친 구간이 있다 → 전량 폐기해 **폴백으로** 내려간다(계약 §1.5).
  useEffect(() => {
    if (!isLoggedIn) { agentStateStore.resetAgentStates(); hostLock.resetHostLocks(); return; }
    notificationService.setAgentStateListener((e) => { agentStateStore.applyAgentState(e); });
    // ★ hostLock(자물쇠 배지)도 agent_state 와 **같은 폐기 규율**을 따른다(계약 §2.7). 끊긴 사이 그 PC 가
    //  신뢰 해제되었거나 세대를 회전했을 수 있고, 그러면 보유 중인 e2eeEpoch 는 근거가 사라진 사진이라
    //  '암호화됨' 을 유지하는 **거짓 자물쇠**가 된다. 재접속 직후 back 이 ui_hello 에 대해
    //  replayRunnerStatus 로 붙어 있는 러너 전부를(열쇠 없는 호스트도 e2eeEpoch:0 으로) 되보내므로
    //  폐기해도 '확인 중' 고착이 남지 않는다 — 리플레이가 생긴 뒤에만 허용되는 순서다.
    notificationService.setChannelResetListener(() => {
      agentStateStore.resetAgentStates();
      hostLock.resetHostLocks();
      // 끊긴 사이 tasks.changed 를 놓쳤을 수 있다 → 작업 목록도 다시(설계 §3.4 "WSS 재연결 시 즉시").
      void refreshAllTasks().then(() => refreshAllOrch());
    });
    const sub = AppState.addEventListener('change', (st) => {
      // 백그라운드 동안 소켓이 죽어 있었을 수 있다(RN 은 보장하지 않는다) → 보유 push 는 근거 없음.
      if (st !== 'active') return;
      agentStateStore.resetAgentStates();
      // hostLock 은 **리셋과 재시드를 붙여서** 한다. 포그라운드 복귀에 소켓이 살아 있으면 ui_hello 가
      //  다시 나가지 않아 replayRunnerStatus 도 오지 않는다 → 리셋만 하면 배지가 '확인 중' 에 고착한다
      //  (계약 §2.7 "리플레이/시드가 생긴 뒤에만" 순서 불변식). getStatus 가 runners[].e2eeEpoch 로 시드한다.
      hostLock.resetHostLocks();
      void daemonService.getStatus().catch(() => { /* 오프라인이면 '확인 중' 이 정직한 표시다 */ });
    });
    return () => {
      notificationService.setAgentStateListener(null);
      notificationService.setChannelResetListener(null);
      sub.remove();
      agentStateStore.resetAgentStates();
      hostLock.resetHostLocks();
    };
  }, [isLoggedIn]);

  // account_deleted(다른 기기에서 회원 탈퇴) — 이 기기도 즉시 로컬 로그아웃 → 로그인 화면.
  const logoutRef = useRef(logout); logoutRef.current = logout;
  useEffect(() => {
    if (!isLoggedIn) return;
    notificationService.setAccountDeletedListener(() => { void logoutRef.current(); });
    return () => notificationService.setAccountDeletedListener(null);
  }, [isLoggedIn]);

  // ── 알림(서버 동기화) ──
  // 새 알림을 서버에 적재(fire-and-forget) — 목록 반영은 서버 echo(notif_event new)가 담당하지만,
  //  echo 유실 대비 성공 응답으로도 dedupe 삽입. 실패(오프라인) 시 로컬 임시 항목 폴백.
  const reportNotification = useCallback((payload: CreateNotifPayload) => {
    notificationService.createNotification(payload)
      .then((row) => {
        const item = rowToItem(row);
        setNotifications((prev) => (prev.some((n) => n.id === item.id) ? prev : [item, ...prev].slice(0, 100)));
      })
      .catch(() => {
        const item: NotifItem = {
          id: 'local-' + Date.now() + Math.random().toString(36).slice(2, 6),
          ts: Date.now(), read: false,
          source: payload.source, kind: payload.kind ?? null,
          title: payload.title, subtitle: payload.subtitle ?? null, body: payload.body ?? null,
          workspaceId: payload.workspaceId ?? null, wsName: payload.wsName ?? null,
          cwd: payload.cwd ?? null, win: typeof payload.win === 'number' ? payload.win : null,
        };
        setNotifications((prev) => [item, ...prev].slice(0, 100));
      });
  }, []);

  // 지정 알림 읽음(알림 클릭 등) — 낙관적 즉시 반영 + 서버 반영(로컬 임시 id 는 서버 스킵).
  const markNotifRead = useCallback((ids: Array<number | string>) => {
    if (!ids.length) return;
    const set = new Set(ids);
    setNotifications((prev) => prev.map((n) => (set.has(n.id) && !n.read ? { ...n, read: true } : n)));
    const numeric = ids.filter((x): x is number => typeof x === 'number');
    if (numeric.length) notificationService.markRead({ ids: numeric }).catch(() => { /* 서버 미가용 — 로컬 반영 유지 */ });
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => (n.read ? n : { ...n, read: true })));
    notificationService.markAllRead().catch(() => { /* 서버 미가용 — 로컬 반영 유지 */ });
  }, []);

  // 워크스페이스별 미읽음 — workspaceId 일치 또는 cwd=localPath 매칭(터미널 OSC 알림).
  const unreadForWs = useCallback((wsId: string) => {
    const w = workspacesRef.current.find((x) => x.id === wsId);
    if (!w) return 0;
    return notifications.filter((n) => !n.read && (n.workspaceId === w.id || (!!w.localPath && n.cwd === w.localPath))).length;
  }, [notifications]);

  // 서버 알림 로드(로그인/포그라운드 복귀) — 실패 시 기존(로컬) 목록 유지.
  const loadNotifications = useCallback(async () => {
    try {
      const r = await notificationService.listNotifications({ limit: 50 });
      setNotifications(r.notifications.map(rowToItem));
      // 유령 배너 청소 — dismiss 푸시를 놓친 트레이 배너를 인박스(미읽음)와 대조해 회수한다.
      pushService.reconcileTray(r.notifications.filter((n) => !n.readAt).map((n) => n.id));
    } catch (_) { /* 서버 미가용 */ }
  }, []);

  // 초기 로드 + notif_event 실시간 구독(new→prepend dedupe, read→읽음 반영) + active 복귀 재로드.
  useEffect(() => {
    if (!isLoggedIn) { setNotifications([]); return; }
    void loadNotifications();
    const unsub = notificationService.subscribeNotifEvents((ev) => {
      if (ev.kind === 'new') {
        const item = rowToItem(ev.notification);
        setNotifications((prev) => {
          const exists = prev.some((n) => n.id === item.id);
          // 소리/햅틱은 "지금 보고 있는 present 기기"(서버가 alertClientKey 로 지정)에서만 — 나머지는 뱃지만.
          if (!exists && !item.read && ev.alertForMe && AppState.currentState === 'active') {
            try { playNotifSound(); } catch { /* noop */ }
            try { haptic.success(); } catch { /* noop */ }
          }
          return [item, ...prev.filter((n) => n.id !== item.id)].slice(0, 100);
        });
      } else if (ev.kind === 'read') {
        const ids = new Set<number>(ev.ids);
        setNotifications((prev) => prev.map((n) => (typeof n.id === 'number' && ids.has(n.id) && !n.read ? { ...n, read: true } : n)));
      }
      // ui_command 프레임은 같은 WSS 로 동승 — UiCommandBridge 가 등록한 리스너로 전달.
    }, undefined, notificationService.dispatchUiCommand);
    const sub = AppState.addEventListener('change', (st) => {
      // present 신호 — 포그라운드 복귀 시 알림 재로드 + 이 기기를 present 로, 백그라운드 전환 시 not-present 로.
      notificationService.sendPresence(st === 'active');
      if (st === 'active') void loadNotifications();
    });
    return () => { unsub(); sub.remove(); };
  }, [isLoggedIn, loadNotifications]);

  // ── 원격 승인 인박스(기능1) ────────────────────────────────────────
  //  · 목록(pull)이 정본: 로그인·포그라운드 복귀·주기(45s)마다 다시 부른다. push 는 즉시성 힌트.
  //  · 만료분은 로컬에서도 걷어낸다(서버 스위퍼가 30s 주기라 그 사이 유령 카드가 남는다).
  const loadApprovals = useCallback(async () => {
    try {
      const rows = await approvalSvc.listApprovals();
      // ★ 마감이 지난 카드는 서버 목록에서 빠지지만 **화면에서 조용히 지우지는 않는다**(사용자 확정
      //  2026-07-28: "app 내부에서는 사라지면 안 된다"). 대신 만료 상태로 남겨 도크가 'PC 터미널로
      //  넘어갔다' 고 말하게 하고, 사라지는 시점은 사용자가 ✕ 를 누를 때다.
      //  이미 응답된 건은 resolved 이벤트가 id 로 걷어가므로 여기 남지 않는다.
      setApprovals((prev) => {
        const keep = prev.filter((p) => p.expired && !rows.some((r) => r.id === p.id));
        return keep.length ? [...rows, ...keep] : rows;
      });
    } catch (_) { /* 서버 미가용 — 기존 목록 유지(다음 틱에 복구) */ }
  }, []);

  useEffect(() => {
    if (!isLoggedIn) { setApprovals([]); return; }
    void loadApprovals();
    const off = approvalSvc.addApprovalEventListener((ev) => {
      if (ev.kind === 'pending') {
        setApprovals((prev) => {
          const i = prev.findIndex((a) => a.id === ev.approval.id);
          // 멱등 재광고(데몬 resync)면 교체 — 마감이 갱신된다.
          if (i >= 0) { const next = prev.slice(); next[i] = ev.approval; return next; }
          return [...prev, ev.approval];
        });
        // 알림 사운드/햅틱은 notif_event(alertForMe) 경로가 이미 담당한다 — 여기서 중복 발사 금지.
      } else if (ev.kind === 'resolved') {
        // 다른 기기·PC 터미널·만료 어느 경로든 카드는 즉시 회수한다(전 기기 동일 동작).
        setApprovals((prev) => prev.filter((a) => a.id !== ev.id));
      }
    });
    const iv = setInterval(() => { void loadApprovals(); }, 45000);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void loadApprovals(); });
    // 만료 **표시**(로컬) — 예전엔 여기서 목록에서 뺐는데, 보고 있는 카드가 예고 없이 사라졌다.
    //  이제는 표시만 바꾼다: 응답 버튼은 닫히고(410 이 될 요청을 누르게 두지 않는다) 카드는 남아
    //  'PC 터미널에서 답해주세요' 라고 말한다. 치우는 건 사용자의 ✕.
    const sweep = setInterval(() => {
      const now = Date.now();
      setApprovals((prev) => (prev.some((a) => !a.expired && a.deadlineAt <= now)
        ? prev.map((a) => (!a.expired && a.deadlineAt <= now ? { ...a, expired: true } : a))
        : prev));
    }, 5000);
    return () => { off(); clearInterval(iv); clearInterval(sweep); sub.remove(); };
  }, [isLoggedIn, loadApprovals]);

  const respondApproval = useCallback(async (
    id: string,
    decision: 'allow' | 'deny' | 'answer',
    opts?: { message?: string; always?: boolean; answer?: { questionIndex: number; labels: string[]; text?: string | null }; answers?: Array<{ questionIndex: number; labels: string[]; text?: string | null }> },
  ) => {
    // 낙관적 클레임 — 같은 카드를 두 번 누르는 것을 UI 에서도 막는다(서버 CAS 와 이중 방어).
    setApprovals((prev) => prev.map((a) => (a.id === id ? { ...a, claimed: true } : a)));
    try {
      await approvalSvc.respondApproval(id, decision, opts);
      // 성공 시 서버가 resolved 를 팬아웃하지만, 그 프레임을 기다리지 않고 즉시 걷는다(체감 반응성).
      setApprovals((prev) => prev.filter((a) => a.id !== id));
    } catch (e) {
      const err = e as ApprovalError;
      const code = err?.code || '';
      if (code === 'ALREADY_RESOLVED' || code === 'NOT_FOUND' || code === 'EXPIRED') {
        // 이미 PC 터미널/다른 기기가 답했거나 마감됐다 → 카드 즉시 철수 + 사유 안내.
        setApprovals((prev) => prev.filter((a) => a.id !== id));
        const who = err?.resolvedBy?.deviceName;
        showAppAlert({
          title: i18n.t('이미 처리됐어요'),
          message: code === 'EXPIRED'
            ? i18n.t('승인 시간이 지났어요. PC 터미널에서 답해주세요.')
            : who ? i18n.t('{who} 에서 먼저 응답했어요.', { who }) : i18n.t('PC 터미널에서 먼저 응답했어요.'),
        });
        return;
      }
      // 실패(호스트 오프라인/릴레이 실패/레이트 리밋) — 클레임을 되돌려 다시 누를 수 있게 한다.
      setApprovals((prev) => prev.map((a) => (a.id === id ? { ...a, claimed: false } : a)));
      showAppAlert({
        title: i18n.t('응답 실패'),
        message: code === 'HOST_OFFLINE' ? i18n.t('PC 가 연결돼 있지 않습니다.') : String(err?.message || e),
      });
    }
  }, []);

  const dismissApproval = useCallback((id: string) => {
    // 로컬에서만 숨긴다(서버 pending 은 그대로 — 훅은 계속 대기하고 PC 에서 답할 수 있다).
    setApprovals((prev) => prev.filter((a) => a.id !== id));
  }, []);
  const reloadApprovals = useCallback(() => { void loadApprovals(); }, [loadApprovals]);

  // ── 종단간 암호화 / 기기 신뢰(기능2) ──────────────────────────────
  //  ★ 무마찰 불변식: 여기서 무엇이 실패하든 위의 워크스페이스·기기·터미널·알림은 그대로 돈다.
  //    e2ee.init 은 실패를 내부에서 삼키고 state 만 내린다(평문 폴백).
  //  · 열쇠 상태는 서비스 모듈이 정본 → subscribe 로 미러만 한다(셸이 상태를 소유하지 않는다).
  //  · 승인 대기 목록은 pull(GET /e2ee/pending)이 정본, push(device_approval_event)가 즉시성 힌트.
  const loadTrustRequests = useCallback(async () => {
    try {
      const rows = await e2eeSvc.listPending();
      setTrustRequests(rows);
    } catch (_) { /* 서버 미가용/미지원 — 빈 목록 유지(기능만 비노출) */ }
  }, []);

  useEffect(() => {
    // ⚠ authLoading 동안은 판정을 유보한다 — 부팅 순간 isLoggedIn 은 false 이고, 그때 reset() 을
    //   부르면 **앱을 켤 때마다 열쇠가 지워져** 매번 다른 기기의 재승인을 요구하게 된다.
    if (authLoading) return;
    if (!isLoggedIn) {
      setTrustRequests([]);
      void e2eeSvc.reset(); // 로그아웃 = 클린 슬레이트(다른 계정에 이 기기의 열쇠가 남지 않게)
      return;
    }
    const off = e2eeSvc.subscribe(() => setE2ee(e2eeSvc.getStatus()));
    // userId 는 넘기지 않는다 — 확인 숫자 파생 기준(userRef)은 서버 응답에서 받아 양 기기가 일치시킨다.
    void e2eeSvc.init(null);
    void loadTrustRequests();
    const offEv = e2eeSvc.addDeviceApprovalListener((ev) => {
      if (ev.kind === 'request') {
        const row = e2eeSvc.pendingFromEvent(ev);
        if (!row) { void loadTrustRequests(); return; }
        setTrustRequests((prev) => {
          const i = prev.findIndex((p) => p.enrollmentId === row.enrollmentId);
          if (i >= 0) { const next = prev.slice(); next[i] = row; return next; }
          return [...prev, row];
        });
        // 보안 프롬프트라 포그라운드면 즉시 시트를 띄운다(알림 배너는 잠금화면 도달용으로 병행).
      } else if (ev.kind === 'resolved') {
        // 다른 기기가 먼저 처리 → 이 기기 카드는 즉시 회수(크로스기기 dismiss 와 같은 타이밍).
        setTrustRequests((prev) => prev.filter((p) => p.enrollmentId !== ev.enrollmentId));
      }
    });
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      void loadTrustRequests();
      void e2eeSvc.refresh();
    });
    setE2ee(e2eeSvc.getStatus());
    return () => { off(); offEv(); sub.remove(); };
  }, [isLoggedIn, authLoading, loadTrustRequests]);

  const approveDeviceTrust = useCallback(async (enrollmentId: string, ikX: string) => {
    await e2eeSvc.approveDevice(enrollmentId, ikX);
    setTrustRequests((prev) => prev.filter((p) => p.enrollmentId !== enrollmentId));
    // 서버가 resolved 팬아웃 + 알림 읽음(다른 기기 배너 회수)을 처리한다 — 여기서는 목록만 정리.
  }, []);
  const denyDeviceTrust = useCallback(async (enrollmentId: string) => {
    await e2eeSvc.denyDevice(enrollmentId);
    setTrustRequests((prev) => prev.filter((p) => p.enrollmentId !== enrollmentId));
  }, []);
  const reloadDeviceTrust = useCallback(async () => { await loadTrustRequests(); }, [loadTrustRequests]);
  const refreshE2ee = useCallback(async () => { await e2eeSvc.refresh(); }, []);

  // ── 알림 푸시 딥링크(codingpt://notif/<id>?ws=&cwd=&win=) 소비 — 앱 종료/백그라운드에서 푸시 탭 시
  //  해당 워크스페이스를 열고 그 터미널(win)을 활성/포커스한다. 워크스페이스 목록이 아직이면 보관 후 로드되면 반영.
  const pendingNotifNavRef = useRef<{ ws: string | null; cwd: string | null; win: number | null; threadId?: string | null; host?: number | null } | null>(null);
  const applyNotifNav = useCallback((p: { ws: string | null; cwd: string | null; win: number | null; threadId?: string | null; host?: number | null }) => {
    // 멀티 PC — 같은 폴더 경로가 PC 마다 있을 수 있다. host 를 아는 알림(채팅)은 그 PC 의 워크스페이스를 먼저 찾는다.
    const list = workspacesRef.current;
    const match = (x: WorkspaceMeta) => x.id === p.ws || (!!p.cwd && x.localPath === p.cwd);
    let w = (p.host != null ? list.find((x) => match(x) && x.hostDeviceId === p.host) : undefined) || list.find(match);
    // 채팅 알림인데 워크스페이스를 못 짚었다(경로가 안 실렸다) — 그 대화가 이미 열려 있는 워크스페이스를 찾는다.
    if (!w && p.threadId) {
      const hit = Object.keys(runtimesRef.current).find((id) => !!findChat(runtimesRef.current[id]?.layout || null, p.threadId!));
      if (hit) w = list.find((x) => x.id === hit);
    }
    if (!w) { pendingNotifNavRef.current = p; return false; }
    const wsId = w.id;
    pendingNotifNavRef.current = null;
    // 채팅(채팅 v2) 알림 — 목적지는 터미널이 아니라 그 대화의 탭이다(chat-v2-design.md §7).
    if (p.threadId) {
      setActive(wsId);
      openChatThread(wsId, p.threadId);
      return true;
    }
    // 작업 run 터미널의 알림(승인 요청 등) — 목적지는 현황판의 그 run 이다(설계 §4).
    if (isTaskWorkspaceMeta(w)) { openTasksDashboard({ cwd: w.localPath || null, win: p.win }); return true; }
    require('../workspace/home/homeUi').closeHome();
    setActive(wsId);
    // 레이아웃 준비 후 그 win 터미널을 활성 탭+포커스(읽음은 사용자가 실제 터치할 때).
    setTimeout(() => activateNotifTerminal(wsId, typeof p.win === 'number' ? p.win : null), 500);
    return true;
  }, [setActive, activateNotifTerminal, openChatThread]);
  useEffect(() => {
    if (!isLoggedIn) return;
    const handle = (link: string) => {
      // 승인 딥링크(codingpt://approval/<id>) — 워크스페이스/터미널로 이동 + 그 승인 카드를 펼친다.
      //  목록을 다시 부르는 이유: 콜드스타트면 아직 approvals 가 비어 있고, 배너가 그릴 근거가 없다.
      const ap = approvalSvc.parseApprovalDeeplink(link);
      if (ap) {
        void loadApprovals();
        // 작업 run 터미널(worktree)의 승인 — 현황판(전체화면 Modal)을 **함께** 열지 않는다. 같은 틱에 형제 모달 둘을
        //  present 하면 iOS 는 뒤의 것을 거부한다(승인 카드가 안 뜸 — 이 알림의 목적 자체). 판정은 cwd 접두로만
        //  (콜드스타트면 워크스페이스 목록이 아직 없다 — pending 으로 남기면 나중에 현황판이 카드 위로 뜬다).
        //  현황판이 이미 열려 있으면 승인 카드는 그 안에서 뜬다(modalLayer).
        const taskWs = isTaskWorkspaceMeta({ localPath: ap.cwd || null });
        if (!taskWs) applyNotifNav({ ws: ap.ws, cwd: ap.cwd, win: ap.win });
        openApprovalCard(ap.id);
        return;
      }
      // 채팅(채팅 v2) — 데몬이 실은 딥링크(codingpt://conv/<threadId>?cwd=&host=). 목적지는 그 대화의 탭.
      // 알림 채널(codingpt://channel/<id>) — 목적지는 그 채널 방(워크스페이스와 무관한 장소).
      const chl = pushService.parseChannelDeeplink(link);
      if (chl) { require('../workspace/channels/channelStore').openChannels(chl.channelId); return; }
      const cv = pushService.parseConvDeeplink(link);
      if (cv) { applyNotifNav({ ws: null, cwd: cv.cwd, win: null, threadId: cv.threadId, host: cv.host }); return; }
      const p = pushService.parseNotifDeeplink(link);
      if (p) applyNotifNav(p);
    };
    // 콜드스타트 보관분 — 알림/승인 두 종류를 각각 확인(같은 pending 을 서로 뺏지 않게 kind 지정).
    const pendNotif = pushService.takePendingPushDeeplink('notif');
    if (pendNotif) handle(pendNotif);
    const pendApproval = pushService.takePendingPushDeeplink('approval');
    if (pendApproval) handle(pendApproval);
    const pendConv = pushService.takePendingPushDeeplink('conv');
    if (pendConv) handle(pendConv);
    const pendChannel = pushService.takePendingPushDeeplink('channel');
    if (pendChannel) handle(pendChannel);
    return pushService.addPushDeeplinkListener(handle);
  }, [isLoggedIn, applyNotifNav, loadApprovals]);
  // 워크스페이스 목록이 로드되면 보관해 둔 알림 내비게이션을 재시도(콜드스타트 타이밍).
  useEffect(() => {
    if (pendingNotifNavRef.current && workspaces.length) applyNotifNav(pendingNotifNavRef.current);
  }, [workspaces, applyNotifNav]);

  // ── 백엔드 로드 ──
  const loadWorkspaces = useCallback(async () => {
    try {
      const r = await workspaceService.listWorkspaces();
      // 채팅 전용 ws 제외(코딩 워크스페이스만).
      const list = (r.workspaces || []).filter((w) => w.kind !== 'chat');
      // 보고 있던 작업 워크스페이스가 정리로 사라졌는가(설계 §4) — 새 목록을 넣기 **전의** 목록으로 판정.
      const prevActiveId = activeWsIdRef.current;
      const prevActiveMeta = prevActiveId ? workspacesRef.current.find((w) => w.id === prevActiveId) : null;
      const removedTaskWs = !!prevActiveMeta && isTaskWorkspaceMeta(prevActiveMeta) && !list.some((w) => w.id === prevActiveId);
      setWorkspaces(list);
      setWsError(null);
      setWsPrefs((p) => ensureWsOrder(p, list));
      // 로컬 복원(AsyncStorage)이 끝나기 전에 자동 활성화하면 ensureRuntime 이 'new' 터미널을
      //  만들어 풀에 이미 있는 터미널과 중복된다(재실행/메트로 새로고침 시 "새" 복제되던 근원).
      //  복원 완료까지 대기(최대 ~3s) 후 복원된 활성 ws 를 우선 사용한다.
      if (!restoredRef.current) {
        // 복원 완료 즉시 진행(폴링 아님) — 3초 타임아웃은 복원 실패(저장소 오류 등) 대비 안전망.
        await Promise.race([restoredPromiseRef.current, new Promise((r) => setTimeout(r, 3000))]);
      }
      // 활성 워크스페이스 정합화. 복원 activeWsId 는 setActiveWsId 반영 전이라 restoredActiveRef 로도 확인.
      // 최초 연동 직후에는 게이트가 활성 PC 를 먼저 정하고 목록은 뒤늦게 도착할 수 있다. 이때 계정
      // 전체의 첫 워크스페이스를 고르면 방금 연동한 PC 가 아닌 다른/오프라인 PC 화면으로 들어간다.
      // API 목록은 updatedAt 최신순이므로, 선택 PC 의 저장된 마지막 ws → 그 PC 의 최신 ws 순으로 고른다.
      const curActive = activeWsIdRef.current || restoredActiveRef.current;
      const targetDeviceId = resolvedDeviceId();
      const targetDevice = pcDevices().find((d) => String(d.id) === String(targetDeviceId));
      const targetIsMine = !!targetDevice && ((targetDevice as any).isCurrent
        || String(targetDevice.id) === String(currentDeviceIdRef.current));
      const targetList = list.filter((w) => {
        if (!isLocal(w) || isTaskWorkspaceMeta(w)) return false;
        if (targetDeviceId == null) return true;
        if (w.hostDeviceId == null) return targetIsMine;
        return String(w.hostDeviceId) === String(targetDeviceId);
      });
      const curMeta = curActive ? list.find((w) => w.id === curActive) : null;
      const curMatchesTarget = !!curMeta && (targetDeviceId == null
        || (curMeta.hostDeviceId == null ? targetIsMine : String(curMeta.hostDeviceId) === String(targetDeviceId)));
      if (curActive && !curMeta) setActiveWsId(null);
      if (removedTaskWs) openTasksDashboard(null, { toast: TASKS_TX.wsRemoved });
      if (!curMeta || (targetList.length > 0 && !curMatchesTarget)) {
        const wanted = targetDeviceId == null ? null : lastWsByDeviceRef.current[String(targetDeviceId)];
        const first = (wanted && targetList.find((w) => w.id === wanted))
          || targetList[0]
          || list.find((w) => isLocal(w) && !isTaskWorkspaceMeta(w))
          || list.find((w) => !isTaskWorkspaceMeta(w));
        if (first) {
          setActiveWsId(first.id);
          rememberLastWs(first.hostDeviceId ?? targetDeviceId, first.id);
          ensureRunnerFor(first.id); ensureRuntime(first.id); void pullSession(first.id);
        }
      } else {
        ensureRunnerFor(curMeta.id); void pullSession(curMeta.id);
      }
    } catch (e) {
      setWsError(String(e));
    }
  }, [ensureWsOrder, isLocal, ensureRunnerFor, ensureRuntime, pullSession, resolvedDeviceId, pcDevices, rememberLastWs]);

  const loadMe = useCallback(async () => {
    try {
      const dev = await daemonService.listDevices();
      // me 프로필은 별도 소스가 없으므로 devices 로드 시 currentDevice 로 대체 표시(설정에서 확장).
      setDevices(dev.devices);
      setCurrentDeviceId(dev.currentDeviceId);
    } catch (_) { /* noop */ }
  }, []);
  const loadDevices = loadMe;
  useEffect(() => {
    notificationService.setDeviceUpdatedListener(() => { void loadDevices(); });
    return () => notificationService.setDeviceUpdatedListener(null);
  }, [loadDevices]);

  // ── 실행 중 포트 폴링(활성 로컬 워크스페이스) ──
  //  PC 사이드바처럼 "그 워크스페이스 폴더 안에서 실제로 도는 dev 서버 포트"만 감지해 표시.
  //  ports 는 휘발성 → setRuntimes 직접 갱신(영속화/세션푸시 없음). 15초 주기 + 활성 전환 시 즉시.
  useEffect(() => {
    if (!isLoggedIn) return;
    let alive = true;
    const tick = async () => {
      const wsId = activeWsIdRef.current;
      if (!wsId) return;
      const ws = workspacesRef.current.find((w) => w.id === wsId);
      if (!ws || !isLocal(ws)) return;
      try {
        const ports = await daemonService.previewPorts(ws.localPath || '', ws.hostDeviceId ?? null);
        if (!alive) return;
        setRuntimes((prev) => {
          const cur = prev[wsId];
          if (!cur) return prev;
          if ((cur.ports || []).join(',') === ports.join(',')) return prev; // 변화 없음
          return { ...prev, [wsId]: { ...cur, ports } };
        });
      } catch (_) { /* 오프라인 */ }
    };
    void tick();
    const iv = setInterval(tick, 15000);
    return () => { alive = false; clearInterval(iv); };
  }, [isLoggedIn, isLocal, activeWsId]);

  // ── 감지 포트 프리포워딩 — 프리뷰가 열려 있는 동안 감지 포트 전부에 폰 로컬 리스너를 미리 세운다 ──
  //  페이지의 절대주소(예: fetch('http://localhost:5300/api'))가 프리뷰 포트가 아닌 다른 감지
  //  포트를 찔러도 통하게. 포트 목록은 위 15초 폴링이 runtimes[wsId].ports 로 갱신 → 이 effect 가
  //  변화(신규 포트/프리뷰 pane 등장)에 반응한다. 프리뷰 pane/탭이 하나도 없으면 리스너를 만들지
  //  않는다(원칙). bind 실패·포워딩 미지원(구 back)은 조용히 무시 — 프리뷰 로드 쪽 프록시 폴백이 커버.
  useEffect(() => {
    // 로그아웃/계정 전환 = 클린 슬레이트(다른 계정의 grant/링크가 남지 않게 — e2ee reset 규율 미러).
    if (!isLoggedIn) { portForwarder.stopAll(); lanLink.reset(); return; }
    if (!activeWsId) return;
    const ws = workspaces.find((w) => w.id === activeWsId);
    const rt = runtimes[activeWsId];
    if (!ws || !rt || !isLocal(ws) || !(rt.ports || []).length) return;
    let hasPreview = false;
    T.eachLeaf(rt.layout, (l) => {
      if (l.kind === 'preview') hasPreview = true;
      else if (l.kind === 'terminal') { for (const t of l.tabs || []) if (t.kind === 'preview') hasPreview = true; }
    });
    if (!hasPreview) return;
    for (const p of rt.ports) void portForwarder.ensureForward(ws.hostDeviceId ?? null, p).catch(() => { /* 프록시 폴백 */ });
  }, [isLoggedIn, activeWsId, workspaces, runtimes, isLocal]);

  // ── 채팅 캐시 — 로그아웃하면 전부 지운다(다른 계정이 이전 계정의 대화를 보면 안 된다, chat-v2-design.md §10.9) ──
  //  로그인 상태를 아직 모르는 동안(authLoading)은 지우지 않는다 — 앱을 켤 때마다 캐시가 날아가면 캐시가 아니다.
  useEffect(() => {
    if (authLoading || isLoggedIn) return;
    void convCache.clearAll();
  }, [authLoading, isLoggedIn]);

  // ── 표면 동기화(안→밖) — 레이아웃이 바뀌면 이 기기의 프리뷰·IDE·모바일 화면을 데몬 기록과 맞춘다 ──
  //  새로 생긴 건 add(등록 전엔 sid 부터 붙인다), 사라진 건 remove, 주소·파일이 바뀐 건 update. 실패는 다음 변경 때 다시.
  const activeLayout = activeWsId ? runtimes[activeWsId]?.layout : null;
  const surfaceSyncRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!isLoggedIn || !activeWsId || !activeLayout) return;
    const wsId = activeWsId;
    const ws = workspacesRef.current.find((w) => w.id === wsId);
    if (!ws || !isLocal(ws) || (ws.hostOnline ?? true) === false) return;
    //  sid 가 없는 표면이 있으면 먼저 붙인다(새 트리 → 이 효과가 다시 돈다).
    const withIds = withSurfaceIds(activeLayout);
    if (withIds !== activeLayout) { updateRuntime(wsId, (rt) => (rt.layout === activeLayout ? { ...rt, layout: withIds } : rt)); return; }
    let alive = true;
    const run = async () => {
      const host = ws.hostDeviceId ?? null; const cwd = ws.localPath || '';
      const known = knownOf(wsId);
      const cur = surfacesOf(activeLayout).filter((e) => e.sid);
      const curIds = new Set(cur.map((e) => e.sid));
      for (const e of cur) {
        if (!alive) return;
        const k = surfaceKey(e); const had = known.get(e.sid);
        if (had === k) continue;
        const params = { cwd, id: e.sid, kind: e.kind, url: e.url ?? undefined, openPath: e.kind === 'ide' ? ideHomePath(cwd, e.openPath) : e.openPath ?? null, deviceId: e.deviceId ?? null, title: e.title || undefined, ...(e.kind === 'chat' ? { threadId: e.threadId } : {}) };
        if (had === undefined) {
          surfacePending.add(e.sid);
          try {
            const r = await daemonService.surfaceRpc('surface.add', params, host);
            const got = r && r.item;
            if (got && got.id !== e.sid) {
              //  에이전트 PC 흡수 — 데몬이 이미 있는 표면을 돌려줬다. 로컬 sid 를 갈아 끼운다.
              known.set(got.id, surfaceKey(got));
              updateRuntime(wsId, (rt) => ({ ...rt, layout: renameSid(rt.layout, e.sid, got.id) }));
            } else known.set(e.sid, k);
          } catch (_) { /* 구 데몬/오프라인 — 다음 변경 때 */ } finally { surfacePending.delete(e.sid); }
        } else {
          try { await daemonService.surfaceRpc('surface.update', params, host); known.set(e.sid, k); } catch (_) { /* 다음에 */ }
        }
      }
      for (const sid of [...known.keys()]) {
        if (curIds.has(sid) || !alive) continue;
        known.delete(sid);
        try { await daemonService.surfaceRpc('surface.remove', { cwd, id: sid }, host); } catch (_) { /* 다음에 */ }
      }
    };
    const t = setTimeout(() => { void run(); }, 400);
    //  리컨실 틱이 "아직 등록 안 된 표면이 있다" 고 보면 다시 부른다(호스트가 늦게 켜져 첫 등록이 실패한 경우).
    surfaceSyncRef.current = () => { void run(); };
    return () => { alive = false; clearTimeout(t); surfaceSyncRef.current = null; };
  }, [isLoggedIn, activeWsId, activeLayout, isLocal, updateRuntime]);

  // ── 풀 리컨실러 — 활성 로컬 워크스페이스의 공유 터미널 풀을 주기 폴링해 레이아웃과 동기화 ──
  //  다른 기기에서 만든/삭제한 터미널이 내 화면에 자동 반영(내역 공유). 배치는 내 기기 로컬.
  useEffect(() => {
    if (!isLoggedIn || !activeWsId) return;
    const wsId = activeWsId;
    let alive = true;
    const tick = async () => {
      const ws = workspacesRef.current.find((w) => w.id === wsId);
      if (!ws || !isLocal(ws)) return;
      try {
        const mut0 = daemonService.poolMutationCount();
        const { windows: wins, surfaces } = await daemonService.listPool(ws.localPath || '', ws.hostDeviceId ?? null);
        if (!alive) return;
        // RPC 성공 = 호스트 살아있음 — runner_status 를 놓쳤어도 폴링이 온라인 복구를 자가치유.
        if ((ws.hostOnline ?? true) === false) applyHostOnline(ws.hostDeviceId ?? null, ws.id, true);
        // 조회 중 이 기기가 풀을 변이(생성/삭제)했으면 이 스냅샷은 스테일 — 방금 만든 탭을
        //  "풀에 없음"으로 오판해 지우는 레이스를 차단. 다음 틱이 최신 상태로 동기화한다.
        if (daemonService.poolMutationCount() !== mut0) return;
        const cur = runtimesRef.current[wsId];
        if (!cur) return;
        let next = reconcilePool(cur, wins);
        //  공유 표면 — 같은 응답에 실려 온다(구 데몬은 undefined = 모름 → 손대지 않는다).
        if (Array.isArray(surfaces)) {
          next = reconcileSurfaces(wsId, next, surfaces, workspacesRef.current.find((w) => w.id === wsId)?.localPath);
          //  이 기기 표면 중 아직 데몬에 못 알린 것이 있으면 안→밖을 다시(첫 등록이 실패했던 경우).
          const known = knownOf(wsId);
          if (surfacesOf(next.layout).some((e) => e.sid && !known.has(e.sid) && !surfacePending.has(e.sid))) surfaceSyncRef.current?.();
        }
        //  ★ 함수형 적용 — 조회(await) 사이에 사용자가 pane 을 옮겼으면(드래그 드롭) cur 는 옮기기 전 배치다.
        //   그대로 덮으면 드롭이 되돌려지거나 반쯤 섞인다(2026-10 QA: 안드로이드에서 터미널 pane 재배치 후 증식).
        if (next !== cur) updateRuntime(wsId, (latest) => {
          if (latest === cur) return next;
          let n = reconcilePool(latest, wins);
          if (Array.isArray(surfaces)) n = reconcileSurfaces(wsId, n, surfaces, workspacesRef.current.find((w) => w.id === wsId)?.localPath);
          return n;
        });
      } catch (e) {
        // 데몬 오프라인(409 통일 메시지) 감지 — runner_status 팬아웃을 못 받은 경우의 폴백.
        if (alive && /데몬이 연결|DAEMON_OFFLINE/.test(String((e as Error)?.message || e))) {
          applyHostOnline(ws.hostDeviceId ?? null, ws.id, false, ws.hostName || undefined);
        }
      }
    };
    const t0 = setTimeout(tick, 1500); // 초기 pane 마운트('new' 확보) 뒤에 첫 동기화
    const iv = setInterval(tick, 5000);
    poolTickRef.current = () => { void tick(); }; // ui_command pool.changed → 즉시 리컨실
    return () => {
      alive = false; clearTimeout(t0); clearInterval(iv);
      poolTickRef.current = null;
    };
  }, [isLoggedIn, isLocal, activeWsId, updateRuntime, applyHostOnline]);

  // ── 복원(AsyncStorage) ──
  useEffect(() => {
    (async () => {
      // 마지막으로 고른 PC(기기 우선 사이드바) — 목록이 오기 전에 복원해 둔다. 그 기기가 사라졌으면
      //  resolvedDeviceId 가 이 기기/첫 기기로 알아서 떨어진다(여기서 검증하지 않는다).
      try {
        const dev = await AsyncStorage.getItem(ACTIVE_DEVICE_KEY);
        if (dev) { setActiveDeviceIdState(dev); activeDeviceIdRef.current = dev; }
      } catch (_) { /* 없으면 기본값 */ }
      try {
        const raw = await AsyncStorage.getItem(LAST_WS_KEY);
        const m = raw ? JSON.parse(raw) : null;
        if (m && typeof m === 'object') lastWsByDeviceRef.current = m;
      } catch (_) { /* 깨졌으면 빈 맵 — 첫 워크스페이스로 떨어진다 */ }
      try {
        const raw = await AsyncStorage.getItem(UI_KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          // v3 이전 저장본 — win 이 공유 풀 인덱스가 아니라 무효. 레이아웃 복원을 건너뛰고(1회 초기화)
          //  풀 리컨실러가 실제 터미널들을 새 레이아웃에 편입하게 한다.
          const restoredIds: string[] = [];
          if (saved.v === 3 && saved.ws && typeof saved.ws === 'object') {
            const rts: Record<string, WsRuntime> = {};
            const allIds: string[] = [];
            for (const [id, w] of Object.entries<any>(saved.ws)) {
              if (w && w.layout) {
                const layout = migrateTree(w.layout);
                // 영속된 'new'(미완 add 잔재 — pending 가드가 리컨실을 영구 정지시킴)와
                //  miss(리컨실 유예 마킹, 런타임 전용)는 복원 시점에 걷어낸다.
                //  방금 parse 한 로컬 객체라 in-place 수정 안전(state 반영 전).
                // ★ agent·agentState(휘발 판정 신호)도 함께 걷어낸다 — 저장 경로는 이제 stripVolatile 로
                //  막았지만 **이미 배포된 앱이 써 둔 저장본**에는 스테일 `agent:false` 가 들어 있고, 그게
                //  업데이트 직후 첫 목록 도착까지(호스트 오프라인이면 무기한) 사다리를 지배한다.
                T.eachLeaf(layout, (l) => {
                  if (l.kind !== 'terminal' || !Array.isArray(l.tabs)) return;
                  for (const t of l.tabs) if (t.miss) delete t.miss;
                  for (const t of l.tabs) { if ('agent' in t) delete t.agent; if ('agentName' in t) delete t.agentName; if ('agentReady' in t) delete t.agentReady; if ('agentState' in t) delete t.agentState; }
                  if (!l.tabs.some((t: T.TerminalTab) => t.win === 'new')) return;
                  l.tabs = l.tabs.filter((t: T.TerminalTab) => t.win !== 'new');
                  l.active = Math.max(0, Math.min(l.tabs.length - 1, l.active || 0));
                });
                rts[id] = { layout, focusId: w.focusId || T.firstLeafId(layout), ports: [] };
                // ★ 복원된 공유 표면은 **이미 등록을 마친 것** — known 에 시드한다. 안 하면
                //  reconcileSurfaces 의 `!known.has → keep` 가드(등록 전 보호용)가 복원 탭에도 물려,
                //  다른 기기(PC)가 닫은 공유 pane 이 여기 영영 안 닫힌다(2026-09-21 에이전트 PC 실사고:
                //  PC 에서 에이전트 PC pane 을 다 닫아도 재시작한 폰에 그대로 남던 진범).
                { const km = knownOf(id); for (const e of surfacesOf(layout)) if (e.sid) km.set(e.sid, surfaceKey(e)); }
                allIds.push(...T.leafIds(layout));
                restoredIds.push(id);
              }
            }
            T.bumpSeq(allIds);
            setRuntimes(rts);
          }
          if (saved.wsPrefs && typeof saved.wsPrefs === 'object') {
            // seeded 구 저장본 마이그레이션 — 레이아웃이 복원된 ws 는 이미 시드된 것으로 간주.
            const seeded = new Set<string>(Array.isArray(saved.wsPrefs.seeded) ? saved.wsPrefs.seeded : []);
            for (const id of restoredIds) seeded.add(id);
            setWsPrefs({
              order: Array.isArray(saved.wsPrefs.order) ? saved.wsPrefs.order : [],
              pinned: Array.isArray(saved.wsPrefs.pinned) ? saved.wsPrefs.pinned : [],
              color: saved.wsPrefs.color && typeof saved.wsPrefs.color === 'object' ? saved.wsPrefs.color : {},
              rename: saved.wsPrefs.rename && typeof saved.wsPrefs.rename === 'object' ? saved.wsPrefs.rename : {},
              seeded: [...seeded],
            });
          }
          if (saved.activeWsId) { restoredActiveRef.current = saved.activeWsId; setActiveWsId(saved.activeWsId); ensureRuntime(saved.activeWsId); }
        }
      } catch (_) { /* 복원 실패 무시 */ }
      restoredRef.current = true;
      restoredResolveRef.current?.(); // loadWorkspaces 의 대기 해제(폴링 폐지)
    })();
  }, []);

  // 로그인되면 로드.
  useEffect(() => {
    if (authLoading) return;
    if (isLoggedIn) {
      setLoading(true);
      Promise.all([loadWorkspaces(), loadMe()]).finally(() => setLoading(false));
    } else {
      setWorkspaces([]); setRuntimes({}); setActiveWsId(null); setDevices([]); setLoading(false);
      resetTasksStore();
      resetOrchStore(); resetIssues();
    }
  }, [authLoading, isLoggedIn, loadWorkspaces, loadMe]);

  // 작업 스토어(React 밖)가 조회할 PC 후보 = 이 계정의 PC 목록. 첫 목록이 들어오면 1회 전체 조회해
  //  사이드바 `작업 [n]` 배지가 현황판을 열기 전에도 맞게 한다.
  useEffect(() => {
    setTaskHostProvider(() => pcDevices().map((d) => Number(d.id)).filter((n) => Number.isFinite(n)));
    setOrchHostProvider(() => pcDevices().map((d) => Number(d.id)).filter((n) => Number.isFinite(n)));
  }, [pcDevices]);
  //  이슈 — 외부 이슈를 읽을 저장소 = 그 PC 의 워크스페이스 폴더들.
  useEffect(() => {
    setIssueCwdsProvider((h) => workspacesForDevice(String(h)).map((w) => String(w.localPath || '')).filter(Boolean));
  }, [workspacesForDevice]);
  const tasksPrimedRef = useRef(false);
  useEffect(() => {
    if (!isLoggedIn) { tasksPrimedRef.current = false; return; }
    if (tasksPrimedRef.current || !devices.length) return;
    tasksPrimedRef.current = true;
    // 오케스트레이션 사본은 caps 를 받은 뒤에(refreshAllTasks 가 caps 를 새로 받는다).
    void refreshAllTasks().then(() => refreshAllOrch());
  }, [isLoggedIn, devices]);

  // 작업 딥링크(codingpt://task/…) — OS Linking + 푸시 탭(설계 §6.9).
  useTaskDeepLink(isLoggedIn);
  // 자동화·진행 현황 딥링크(codingpt://auto/… · codingpt://tasks?host=) — automation-design.md §5.8/§6.5.
  useAutoDeepLink(isLoggedIn, setActiveDevice);

  const openNewWs = useCallback(() => setNewWsOpen(true), []);
  const closeNewWs = useCallback(() => setNewWsOpen(false), []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const value: ShellValue = useMemo(() => ({
    workspaces, wsError, activeWsId, runtimes, notifications, me, devices, currentDeviceId, creatingWs, wsPrefs, loading, newWsOpen, settingsOpen, wsStatus, approvals,
    respondApproval, dismissApproval, reloadApprovals,
    e2ee, trustRequests, approveDeviceTrust, denyDeviceTrust, reloadDeviceTrust, refreshE2ee,
    activeWs, wsRuntime, isLocal, sortedWorkspaces, wsDisplayName, wsColor, wsPinned,
    pcDevices, resolvedDeviceId, setActiveDevice, workspacesForDevice,
    loadWorkspaces, setActive, focusTerminal, openChatThread, openNewWs, closeNewWs, openSettings, closeSettings, applyWsVisualOrder, moveWs, togglePinWs, setWsColor, renameWs,
    splitPane, splitFocused, closePane, closeFocused, focusPane, setRatio, replaceLayout, setTerminalTabs, movePane, insertLeaf, patchLeaf,
    reconcilePoolNow, setWsStatusInfo,
    reportNotification, markNotifRead, markAllRead, unreadForWs, markScopeRead: maybeMarkScopeRead, activateNotifTerminal, loadMe, loadDevices, pullSession,
  }), [
    workspaces, wsError, activeWsId, runtimes, notifications, me, devices, currentDeviceId, creatingWs, wsPrefs, loading, newWsOpen, settingsOpen, wsStatus, approvals,
    respondApproval, dismissApproval, reloadApprovals,
    e2ee, trustRequests, approveDeviceTrust, denyDeviceTrust, reloadDeviceTrust, refreshE2ee,
    activeWs, wsRuntime, isLocal, sortedWorkspaces, wsDisplayName, wsColor, wsPinned,
    activeDeviceId, pcDevices, resolvedDeviceId, setActiveDevice, workspacesForDevice,
    loadWorkspaces, setActive, focusTerminal, openChatThread, openNewWs, closeNewWs, openSettings, closeSettings, applyWsVisualOrder, moveWs, togglePinWs, setWsColor, renameWs,
    splitPane, splitFocused, closePane, closeFocused, focusPane, setRatio, replaceLayout, setTerminalTabs, movePane, insertLeaf, patchLeaf,
    reconcilePoolNow, setWsStatusInfo,
    reportNotification, markNotifRead, markAllRead, unreadForWs, maybeMarkScopeRead, activateNotifTerminal, loadMe, loadDevices, pullSession,
  ]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export const useWorkspaceShell = (): ShellValue => {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useWorkspaceShell must be used within WorkspaceShellProvider');
  return ctx;
};
