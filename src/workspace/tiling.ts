import * as i18n from '../i18n/index.ts';
// tiling.ts — pane 분할 트리(순수 로직). PC codingpt_pc/src/js/tiling.js 1:1 이식.
//   렌더/영속화가 이 트리를 소비한다.
//
//   노드:
//    · leaf   = { id, kind:'terminal'|'preview'|'ide'|'emulator'|'chat', tabs?/url?/openPath?/threadId? }
//    · branch = { dir:'h'|'v', ratio:0..1, first:node, second:node }
//      - dir 'h' = 좌우 분할(가로로 나란히), 'v' = 상하 분할(세로로 쌓기)
//
//   cmux: ⌘D = 우측 분할('h'), ⌘⇧D = 하단 분할('v').

export type PaneKind = 'terminal' | 'preview' | 'ide' | 'emulator' | 'chat';

// pane 탭 — 기본은 터미널(tmux window)이지만, IDE/프리뷰도 같은 pane 의 탭으로 편입 가능(혼합 탭).
//  kind 미지정 = 'term'(하위호환 — 기존 영속 레이아웃의 탭은 전부 터미널).
export interface TerminalTab {
  win?: number | 'new';
  title?: string;
  // 실행 중 명령(pane_current_command) — 탭 라벨 부제("터미널 1 · claude"). 리컨실러가 동기화.
  cmd?: string;
  // 데몬이 terminal.list 에 additive 로 싣는 **정규화된 에이전트 신호**(Chat 토글 판정 2순위).
  //  이름 문자열('claude') | true | false(명시적 부정) | undefined(구 데몬 = 모름).
  //  ⚠ undefined 를 "에이전트 아님"으로 접으면 구 데몬에서 토글이 영구 소멸한다(agentPresence.ts 정본).
  agent?: string | boolean | null;
  // 데몬이 판별한 **에이전트 이름**('claude'|'codex'|'gemini'…). terminal.list 의 agentName 미러.
  //  ★ 채팅이 어느 대화 로그를 읽을지 정하는 근거다(chat.open 의 agent). 빠지면 데몬이 claude 로
  //   가정해서 codex 터미널에 claude 대화가 뜬다(2026-07-28 실사고). agent 와 같이 휘발 필드.
  agentName?: string | null;
  // Claude/Codex SessionStart 완료 여부. false/null 동안에는 프로젝트 신뢰 질문을 TUI에서 끝내야 한다.
  agentReady?: boolean | null;
  // 데몬이 와이어 state 까지 함께 싣는 경우(옵셔널) — 'gone' 만 명시적 부정으로 읽는다.
  agentState?: string | null;
  // 데몬이 terminal.list 에 실는 **표시 브랜드 키**(2026-12-11, 추가 전용) — 로컬 모델 실행(신정 claude)의
  //  로고를 모델 회사(qwen/openai/…)로 교정한다. agentBrand/agentModel 같이 휘발 필드(stripVolatile 에서 제거).
  agentBrand?: string | null;
  agentModel?: string | null;
  /** 사람이 읽는 모델 이름(데몬 카탈로그 name, 2026-12-12) — 탭 라벨의 "Claude Code" 대신 그린다. */
  agentModelName?: string | null;
  // 터미널 탭을 보는 방식 — 'tui'(xterm 그대로) | 'chat'(트랜스크립트 말풍선). 미지정 = 'tui'(하위호환).
  //  ★ 새 kind 가 아니라 term 탭의 하위 모드다: isTermTab 이 계속 true 라 탭 드래그/이동/리컨실/
  //   closeTab(=전 기기 삭제) 등 기존 로직이 전부 무수정으로 정확하다.
  //  ★ 기기 로컬 — layout 이 AsyncStorage(UI_KEY)에만 저장되고 세션 매니페스트 push 는 no-op 이라
  //   자동으로 이 기기에만 남는다(기기 간 모드 공유 금지 = 사용자 확정 규율).
  mode?: 'tui' | 'chat';
  // 채팅 컴포저 초안 — 모드 전환/앱 재시작에도 보존(터미널별). 4KB 상한은 저장 시점에 자른다.
  chatDraft?: string;
  // '+'(새 터미널)로 만든 탭 표시 — 풀 미배치 터미널 입양 없이 반드시 새로 생성한다.
  fresh?: boolean;
  // "터미널 추가 ▾ → Claude" — win 이 확정되는 순간 그 터미널에서 이 에이전트를 실행한다.
  //  ★ 실행 직후 반드시 지운다(fresh 와 같은 규율) — 영속 레이아웃에 남으면 앱을 켤 때마다
  //   에이전트가 저절로 실행된다. 소비 지점은 PaneView 의 applyWin 한 곳뿐이다.
  launchAgent?: string;
  // launchAgent 에 붙일 인자 — 채팅 → 터미널 이어가기의 `--resume <id>`(chat-v2-design.md §6.1·§4.4).
  //  실행 파일은 데몬의 카탈로그가 정한다(여기엔 인자만). launchAgent 없이는 뜻이 없고, 같이 소비되고 같이 지워진다.
  launchArgs?: string[];
  // 리컨실 유예 마킹(런타임 전용) — 목록 스냅샷 부재 1틱째. 스냅샷 레이스(목록 요청 중 생성된
  //  터미널이 스냅샷에 없음)로 방금 만든 탭이 오소거되는 것을 막는 2-strike 용.
  miss?: number;
  /** 이 기기에서 붙인 탭 이름(헤더 ⋯ → 이름 변경). 없으면 원래 이름. */
  label?: string;
  kind?: 'term' | 'ide' | 'preview' | 'emulator' | 'chat';
  // chat 탭 상태(채팅 v2, chat-v2-design.md §10.7) — 어느 대화를 보고 있나. 없으면 아직 첫 메시지를
  //  보내지 않은 새 대화다(기기 로컬 — 공유 표면에 등록하지 않는다). 제목은 `title`, 초안은 `chatDraft`.
  //  ★ 대화 본문은 여기 넣지 않는다 — 레이아웃은 글자마다 영속되는 작은 객체여야 한다.
  threadId?: string | null;
  /** 채팅 탭: 그 대화를 돌리는 에이전트(탭 아이콘 = 그 로고). 모르면 기본 에이전트(claude). */
  convAgent?: string;
  /** 채팅 탭: 그 대화의 **표시 브랜드**(2026-12-11) — 로컬 모델 스레드는 agent='claude' 라 convBrand 가
   *  모델 회사 로고를 교정한다(데몬 conv thread.brand 미러). 없으면 convAgent/기본값. */
  convBrand?: string;
  deviceId?: string | null;   // emulator 탭 상태 — 어느 기기를 보고 있나
  //  탭 제목에 쓰는 사람이 읽는 기기 이름(프리뷰의 metaTitle 과 같은 자리). 없으면 "모바일 화면".
  metaName?: string;
  url?: string | null;        // preview 탭 상태
  openPath?: string | null;   // ide 탭 상태(레거시 — 마지막 활성 파일)
  // ide 탭 에디터 그룹 레이아웃(분할 트리 + 그룹별 열린 파일) — IdeBody 가 직렬화해 저장.
  ideLayout?: unknown;
  // 혼합 탭 안정 키 — ide/preview 탭 생성 시 부여(리렌더/재배치에도 본문 상태 유지).
  tid?: string;
  /** 공유 표면 id(2026-09-20) — 기기 사이에 "같은 표면" 을 잇는 열쇠. pane↔탭 왕복·저장을 넘어 보존된다. */
  sid?: string;
}

// 탭이 터미널(tmux window) 탭인지 — kind 미지정 하위호환 포함.
export function isTermTab(t: TerminalTab | undefined | null): boolean {
  return !!t && (!t.kind || t.kind === 'term');
}

export interface TerminalLeaf {
  id: string;
  kind: 'terminal';
  tabs: TerminalTab[];
  active: number;
}

export interface PreviewLeaf {
  id: string;
  kind: 'preview';
  url: string | null;
  /** 프리뷰 표면 ID — 혼합 탭 ↔ 독립 pane 전환에도 승계돼 WebView 인스턴스가 유지된다(없으면 id 사용). */
  tid?: string;
  sid?: string;
  miss?: number;
}

/** 모바일 화면(에뮬레이터·시뮬레이터·붙어 있는 실기기) — 프레임을 당겨 그리고 탭을 되돌려보낸다. */
export interface EmulatorLeaf {
  id: string;
  kind: 'emulator';
  /** `android:<serial>` · `avd:<이름>` · `ios:<udid>`. null = 아직 안 고름(목록을 보여 준다). */
  deviceId?: string | null;
  /** 탭 제목에 쓰는 **사람이 읽는 기기 이름**(프리뷰의 metaTitle 과 같은 자리). */
  metaName?: string;
  tid?: string;
  sid?: string;
  miss?: number;
}

export interface IdeLeaf {
  id: string;
  kind: 'ide';
  url?: string | null;
  openPath?: string | null;
  // 에디터 그룹 레이아웃(분할 트리 + 그룹별 열린 파일) — IdeBody 가 직렬화해 저장.
  ideLayout?: unknown;
  sid?: string;
  miss?: number;
}

/** 채팅(채팅 v2) — 에이전트와의 구조화 대화. 본문은 데몬이 정본이고 여기엔 가리키는 값만 둔다. */
export interface ChatLeaf {
  id: string;
  kind: 'chat';
  /** 대화 id(= 에이전트 세션 id). null = 아직 첫 메시지를 보내지 않은 새 대화. */
  threadId?: string | null;
  /** 채팅 탭: 그 대화를 돌리는 에이전트(탭 아이콘 = 그 로고). 모르면 기본 에이전트(claude). */
  convAgent?: string;
  /** 그 대화의 표시 브랜드(2026-12-11) — TerminalTab.convBrand 와 같은 값(로컬 모델 로고 교정). */
  convBrand?: string;
  title?: string;
  /** 컴포저 초안(4KB 상한은 저장 시점에 자른다) — 탭 ↔ pane 왕복에도 남는다. */
  chatDraft?: string;
  /** 본문 마운트 키 — pane ↔ 탭 전환에도 같은 화면(스크롤·받아 둔 대화)을 유지한다. */
  tid?: string;
  sid?: string;
  miss?: number;
}

export type Leaf = TerminalLeaf | PreviewLeaf | IdeLeaf | EmulatorLeaf | ChatLeaf;

export interface Branch {
  dir: 'h' | 'v';
  ratio: number;
  first: TilingNode;
  second: TilingNode;
}

export type TilingNode = Leaf | Branch;

export interface LeafOpts {
  win?: number | 'new';
  title?: string;
  url?: string | null;
  openPath?: string | null;
  deviceId?: string | null;
  metaName?: string;
  threadId?: string | null;
  /** 채팅 탭: 그 대화를 돌리는 에이전트(탭 아이콘 = 그 로고). 모르면 기본 에이전트(claude). */
  convAgent?: string;
  /** 그 대화의 표시 브랜드(2026-12-11) — 로컬 모델 로고 교정. */
  convBrand?: string;
  sid?: string;
}

let _seq = 1;

export function newPaneId(): string {
  // RN 에는 performance.now 가 없을 수 있어 Date.now 로 대체(충돌 방지용 suffix).
  return 'p' + _seq++ + '-' + Math.floor(Date.now()).toString(36);
}

// 영속화 복원 시 seq 를 밀어 충돌 방지.
export function bumpSeq(fromIds?: string[]): void {
  for (const id of fromIds || []) {
    const m = /^p(\d+)-/.exec(id || '');
    if (m) _seq = Math.max(_seq, parseInt(m[1], 10) + 1);
  }
}

/**
 * pane ↔ 혼합 탭 변환 — **여기 한 곳에만** 둔다(PC tiling.js 와 같은 규율).
 *
 * 왜(2026-08-05 실사고): 종류별 분기가 드롭 판정·탭 편입·탭→pane 승격에 흩어져 있었고, 새로 들어온
 *  `emulator` 가 그중 **한 곳도 빠짐없이 누락**돼 있었다. 그래서 모바일 화면 pane 은 잡아서 끌 수는
 *  있는데 다른 pane 안으로 들어가지지가 않았다(조용히 스왑/분할로 처리됐다).
 *  종류를 늘릴 때 고쳐야 할 자리를 하나로 만든다 — 빠뜨릴 자리가 없으면 빠뜨릴 수 없다.
 */
export const TAB_KINDS: PaneKind[] = ['ide', 'preview', 'emulator', 'chat'];

export function canBeTab(kind: PaneKind | undefined): boolean {
  return !!kind && TAB_KINDS.includes(kind);
}

/** 독립 pane(leaf) → 혼합 탭 한 칸. 터미널은 이 경로로 오지 않는다(탭 배열을 이미 갖는다). */
export function leafToTab(leaf: Leaf): TerminalTab | null {
  if (!leaf) return null;
  const sid = leaf.kind !== 'terminal' && leaf.sid ? { sid: leaf.sid } : {};
  if (leaf.kind === 'ide') {
    return { kind: 'ide', openPath: leaf.openPath || null, ideLayout: leaf.ideLayout, tid: newPaneId(), ...sid };
  }
  if (leaf.kind === 'preview') {
    //  표면 ID 승계: pane→탭 전환에도 WebView 인스턴스가 유지된다(승격 레이어 키가 같다).
    return { kind: 'preview', url: leaf.url || null, tid: leaf.tid || leaf.id, ...sid };
  }
  if (leaf.kind === 'emulator') {
    //  metaName 도 같이 넘긴다 — 안 넘기면 다른 pane 으로 옮기는 순간 제목이 "모바일 화면" 으로
    //   되돌아간다(프리뷰의 metaTitle 과 같은 이유로 왕복 보존).
    return { kind: 'emulator', deviceId: leaf.deviceId || null, metaName: leaf.metaName || '', tid: leaf.tid || newPaneId(), ...sid };
  }
  if (leaf.kind === 'chat') {
    //  tid 승계 = 본문 인스턴스 유지(받아 둔 대화·스크롤 위치). 초안도 같이 넘긴다 — 옮겼다고 쓰던 글이 사라지면 안 된다.
    return {
      kind: 'chat', threadId: leaf.threadId || null, title: leaf.title || '', tid: leaf.tid || leaf.id,
      ...(leaf.chatDraft ? { chatDraft: leaf.chatDraft } : {}), ...sid,
    };
  }
  return null;
}

/** 혼합 탭 한 칸 → 독립 pane(leaf). 위와 정확히 짝이어야 한다(왕복해도 잃는 것이 없게). */
export function tabToLeaf(tab: TerminalTab, id?: string): Leaf | null {
  if (!tab) return null;
  const paneId = id || newPaneId();
  const sid = tab.sid ? { sid: tab.sid } : {};
  if (tab.kind === 'ide') return { id: paneId, kind: 'ide', openPath: tab.openPath || null, ideLayout: tab.ideLayout, ...sid };
  if (tab.kind === 'preview') return { id: paneId, kind: 'preview', url: tab.url || null, tid: tab.tid, ...sid };
  if (tab.kind === 'emulator') return { id: paneId, kind: 'emulator', deviceId: tab.deviceId || null, metaName: tab.metaName || '', tid: tab.tid, ...sid };
  if (tab.kind === 'chat') {
    return {
      id: paneId, kind: 'chat', threadId: tab.threadId || null, title: tab.title || '', tid: tab.tid,
      ...(tab.chatDraft ? { chatDraft: tab.chatDraft } : {}), ...sid,
    };
  }
  return null;
}

// leaf: 터미널 pane 은 탭 배열(각 탭=tmux window). 프리뷰/IDE 는 url/openPath.
export function leaf(kind: PaneKind, opts: LeafOpts = {}): Leaf {
  const sid = opts.sid ? { sid: opts.sid } : {};
  if (kind === 'preview') {
    return { id: newPaneId(), kind: 'preview', url: opts.url || null, ...sid };
  }
  if (kind === 'ide') {
    return { id: newPaneId(), kind: 'ide', url: opts.url || null, openPath: opts.openPath || null, ...sid };
  }
  if (kind === 'emulator') {
    return { id: newPaneId(), kind: 'emulator', deviceId: opts.deviceId || null, metaName: opts.metaName || '', ...sid };
  }
  if (kind === 'chat') {
    const id = newPaneId();
    return { id, kind: 'chat', threadId: opts.threadId || null, title: opts.title || '', tid: id, ...sid };
  }
  return {
    id: newPaneId(),
    kind: 'terminal',
    tabs: [{ win: opts.win ?? 0, title: opts.title || '' }],
    active: 0,
  };
}

/**
 * 구버전 저장본 호환 — `leaf.win` 단일 값을 `tabs[]` 로 바꾼다(제자리 수정: 방금 parse 한 객체에만 쓴다).
 *
 * ★ "탭 배열이 없는 leaf = 옛 터미널" 이라는 판정에서 **독립 pane 이 될 수 있는 종류는 전부 빼야** 한다.
 *  예전엔 `preview`·`ide` 두 개를 손으로 적어 두었고, 뒤에 들어온 `emulator` 가 빠져 있었다 —
 *  모바일 화면을 독립 pane 으로 둔 채 앱을 다시 켜면 그 자리가 **터미널로 바뀌었다**(채팅도 같은 길을
 *  밟을 뻔했다). 종류를 세지 않고 `canBeTab` 에 묻는다: 새 종류를 더할 때 고칠 곳이 여기엔 없다.
 */
export function migrateTree(node: any): TilingNode {
  if (!node) return node;
  if (!node.dir) {
    if (!canBeTab(node.kind) && !Array.isArray(node.tabs)) {
      node.kind = 'terminal';
      node.tabs = [{ win: typeof node.win === 'number' ? node.win : 0, title: '' }];
      node.active = 0;
      delete node.win;
    }
    return node;
  }
  migrateTree(node.first);
  migrateTree(node.second);
  return node;
}

export function isLeaf(n: TilingNode | null | undefined): n is Leaf {
  return !!n && !(n as Branch).dir;
}

export function isBranch(n: TilingNode | null | undefined): n is Branch {
  return !!n && !!(n as Branch).dir;
}

// 트리에서 leaf 를 찾아 반환.
export function findLeaf(node: TilingNode | null, id: string): Leaf | null {
  if (!node) return null;
  if (isLeaf(node)) return node.id === id ? node : null;
  return findLeaf(node.first, id) || findLeaf(node.second, id);
}

// 모든 leaf 순회.
export function eachLeaf(node: TilingNode | null, cb: (l: Leaf) => void): void {
  if (!node) return;
  if (isLeaf(node)) {
    cb(node);
    return;
  }
  eachLeaf(node.first, cb);
  eachLeaf(node.second, cb);
}

/**
 * 영속화(AsyncStorage) 직전 정리 — **리컨실러가 매 틱 다시 채우는 휘발 판정 신호는 저장하지 않는다.**
 *  PC `codingpt_pc/src/js/state.js stripVolatile` 의 미러(같은 이유로 같은 필드를 뺀다).
 *
 * 왜: 저장하면 다음 실행 첫 몇 초를 **지난 세션의 판정**이 지배한다. 데몬이 `agent:false` 를 싣던
 *  순간에 저장됐다면 앱을 켠 직후 claude 가 멀쩡히 도는데도 첫 목록 도착(5~9초 + 네트워크)까지
 *  그 값이 사다리에 먹히고, 호스트가 오프라인이면 목록이 아예 안 와서 무기한 남는다 — 이 라운드가
 *  없애려던 "토글이 잠깐/한참 사라진다" 증상의 축소판이다. 탭 이름/cmd/mode 는 라벨·모드 복원에
 *  쓰므로 유지한다(cmd 는 라벨 부제용이고 사다리에서는 셸 확정에만 쓰이는데, 셸 확정은 지워지는
 *  쪽이 아니라 켜지는 쪽으로만 틀릴 수 있어 안전하다 — agentPresence.ts ★★ 항).
 */
export function stripVolatile(node: TilingNode | null): TilingNode | null {
  if (!node) return node;
  if (isLeaf(node)) {
    const tabs = (node as TerminalLeaf).tabs;
    if (!Array.isArray(tabs)) return node;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const clean = tabs.map(({ agent, agentName, agentReady, agentState, agentBrand, agentModel, agentModelName, miss, ...rest }: TerminalTab) => rest);
    return { ...(node as TerminalLeaf), tabs: clean };
  }
  return {
    ...node,
    first: stripVolatile(node.first) as TilingNode,
    second: stripVolatile(node.second) as TilingNode,
  };
}

export function leafIds(node: TilingNode | null): string[] {
  const ids: string[] = [];
  eachLeaf(node, (l) => ids.push(l.id));
  return ids;
}

// 다음 터미널 표시명("터미널 N") — 생성 시 고정 부여(pane 간 이동/새 분할에도 유지).
//  win(tmux window index)에서 파생하던 라벨은 독립 세션 구조에서 이동 시 번호가 재부여돼 이름이
//  바뀌어 보였다 → 사용중 번호(제목 "터미널 N" + 무제목 탭의 win 레거시 라벨) 최대값 +1. PC 와 동일 규칙.
export function nextTerminalTitle(root: TilingNode | null): string {
  let max = 0;
  eachLeaf(root, (l) => {
    if (l.kind !== 'terminal') return;
    for (const t of l.tabs || []) {
      const m = /^터미널 (\d+)$/.exec(t.title || '');
      if (m) max = Math.max(max, parseInt(m[1], 10));
      else if (!t.title && typeof t.win === 'number') max = Math.max(max, t.win);
    }
  });
  return i18n.t('터미널 ') + (max + 1);
}

export function firstLeafId(node: TilingNode | null): string | null {
  let id: string | null = null;
  eachLeaf(node, (l) => {
    if (id == null) id = l.id;
  });
  return id;
}

// leaf 를 branch 로 치환(분할). before=true 면 newLeaf 를 first(좌/상)에 둔다.
//  반환: { tree, added } (새 트리 루트 + 추가된 leaf).
export function split(
  root: TilingNode,
  targetId: string,
  dir: 'h' | 'v',
  newLeafNode?: Leaf,
  before?: boolean,
): { tree: TilingNode; added: Leaf } {
  const added: Leaf = newLeafNode || leaf('terminal');
  function rec(node: TilingNode): TilingNode {
    if (isLeaf(node)) {
      if (node.id !== targetId) return node;
      return before
        ? { dir, ratio: 0.5, first: added, second: node }
        : { dir, ratio: 0.5, first: node, second: added };
    }
    return { ...node, first: rec(node.first), second: rec(node.second) };
  }
  return { tree: rec(root), added };
}

// leaf 닫기: 형제를 부모 자리로 승격. 마지막 하나면 null(빈 워크스페이스).
//  반환: { tree, focusId } (닫은 뒤 포커스 후보).
export function closeLeaf(
  root: TilingNode,
  targetId: string,
): { tree: TilingNode | null; focusId: string | null } {
  if (isLeaf(root)) return { tree: root.id === targetId ? null : root, focusId: null };
  interface RecResult {
    node: TilingNode;
    hit: boolean;
    focusId?: string | null;
  }
  function rec(node: TilingNode): RecResult {
    if (isLeaf(node)) return { node, hit: false };
    // 직속 자식이 타겟 leaf 면 형제 승격.
    if (isLeaf(node.first) && node.first.id === targetId) {
      return { node: node.second, hit: true, focusId: firstLeafId(node.second) };
    }
    if (isLeaf(node.second) && node.second.id === targetId) {
      return { node: node.first, hit: true, focusId: firstLeafId(node.first) };
    }
    const a = rec(node.first);
    if (a.hit) return { node: { ...node, first: a.node }, hit: true, focusId: a.focusId };
    const b = rec(node.second);
    if (b.hit) return { node: { ...node, second: b.node }, hit: true, focusId: b.focusId };
    return { node, hit: false };
  }
  const r = rec(root);
  return { tree: r.node, focusId: r.focusId || null };
}

// 두 leaf 의 트리 내 위치를 맞바꾼다(불변). 노드 객체 identity 는 유지.
export function swapLeaves(root: TilingNode, idA: string, idB: string): TilingNode {
  const a = findLeaf(root, idA);
  const b = findLeaf(root, idB);
  if (!a || !b) return root;
  function rec(node: TilingNode): TilingNode {
    if (isLeaf(node)) {
      if (node.id === idA) return b as Leaf;
      if (node.id === idB) return a as Leaf;
      return node;
    }
    return { ...node, first: rec(node.first), second: rec(node.second) };
  }
  return rec(root);
}

// leaf 통째로 이동. side=null → target 과 스왑, side=방향 → target 을 그 방향으로 분할해 삽입.
//  기존 leaf 객체를 재사용하므로 PaneView(터미널/에디터 상태)가 보존된다.
//  반환: { tree, movedId }.
export type Side = 'left' | 'right' | 'top' | 'bottom' | null;
export function moveLeaf(
  root: TilingNode,
  srcId: string,
  targetId: string,
  side: Side,
): { tree: TilingNode; movedId: string | null } {
  if (srcId === targetId) return { tree: root, movedId: null };
  const src = findLeaf(root, srcId);
  if (!src) return { tree: root, movedId: null };
  if (!side) return { tree: swapLeaves(root, srcId, targetId), movedId: srcId };
  const removed = closeLeaf(root, srcId).tree;
  if (!removed) return { tree: root, movedId: null };
  const dir: 'h' | 'v' = side === 'left' || side === 'right' ? 'h' : 'v';
  const before = side === 'left' || side === 'top';
  const r = split(removed, targetId, dir, src, before);
  return { tree: r.tree, movedId: src.id };
}

// 특정 leaf 를 fn 결과로 치환(불변). 나머지 노드는 identity 유지.
export function mapLeaf(root: TilingNode, id: string, fn: (l: Leaf) => Leaf): TilingNode {
  function rec(node: TilingNode): TilingNode {
    if (isLeaf(node)) return node.id === id ? fn(node) : node;
    const first = rec(node.first);
    const second = rec(node.second);
    if (first === node.first && second === node.second) return node;
    return { ...node, first, second };
  }
  return rec(root);
}

// branch 의 ratio 갱신(드래그 리사이즈). 불변 갱신.
//  branchPath: 루트부터 'first'|'second' 배열.
export function setRatio(root: TilingNode, branchPath: Array<'first' | 'second'>, ratio: number): TilingNode {
  function rec(node: TilingNode, i: number): TilingNode {
    if (isLeaf(node)) return node;
    if (i === branchPath.length) return { ...node, ratio: clamp(ratio, 0.1, 0.9) };
    const key = branchPath[i];
    return { ...node, [key]: rec(node[key], i + 1) };
  }
  return rec(root, 0);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// src leaf 제거(형제 승격) 후 dst leaf 가 차지할 rect 예측 — 드래그 "예상 위치" 표시용.
//  드랍이 src pane 을 없애는 경우(단일 탭 이동, pane 통째 이동/편입) 예상 존을 제거 전 rect 로
//  그리면 실제 결과(형제가 src 자리까지 확장)와 어긋난다. 측정된 현재 rect 만으로 계산:
//  형제 서브트리가 부모 branch 영역 전체(형제 ∪ src)로 늘어난다고 보고 dst rect 를 아핀 스케일.
//  dst 가 형제 서브트리 밖이면 변화 없음.
export function rectAfterRemoval(
  root: TilingNode | null,
  srcId: string,
  dstId: string,
  rectOf: (id: string) => Rect | undefined | null,
): Rect | null {
  const dst = rectOf(dstId) || null;
  if (!root || !dst || srcId === dstId) return dst;
  let sibling: TilingNode | null = null;
  (function walk(node: TilingNode): void {
    if (sibling || isLeaf(node)) return;
    if (isLeaf(node.first) && node.first.id === srcId) { sibling = node.second; return; }
    if (isLeaf(node.second) && node.second.id === srcId) { sibling = node.first; return; }
    walk(node.first);
    walk(node.second);
  })(root);
  if (!sibling) return dst; // src 가 루트(마지막 pane)거나 트리에 없음
  const sibIds = leafIds(sibling);
  if (!sibIds.includes(dstId)) return dst;
  const union = (ids: string[]): { x: number; y: number; x2: number; y2: number } | null => {
    let u: { x: number; y: number; x2: number; y2: number } | null = null;
    for (const id of ids) {
      const q = rectOf(id);
      if (!q || q.w <= 0 || q.h <= 0) continue;
      u = u
        ? { x: Math.min(u.x, q.x), y: Math.min(u.y, q.y), x2: Math.max(u.x2, q.x + q.w), y2: Math.max(u.y2, q.y + q.h) }
        : { x: q.x, y: q.y, x2: q.x + q.w, y2: q.y + q.h };
    }
    return u;
  };
  const sib = union(sibIds);
  const par = union([...sibIds, srcId]); // 부모 영역 = 형제 ∪ src
  if (!sib || !par || sib.x2 - sib.x <= 0 || sib.y2 - sib.y <= 0) return dst;
  const sx = (par.x2 - par.x) / (sib.x2 - sib.x);
  const sy = (par.y2 - par.y) / (sib.y2 - sib.y);
  return {
    x: par.x + (dst.x - sib.x) * sx,
    y: par.y + (dst.y - sib.y) * sy,
    w: dst.w * sx,
    h: dst.h * sy,
  };
}

// 방향 이동(⌥⌘화살표) — 렌더된 rect 를 받아 가장 가까운 leaf 로 포커스.
//  dir: 'left'|'right'|'up'|'down'. rects: { id: {x,y,w,h} }.
export function neighbor(
  rects: Record<string, Rect>,
  fromId: string,
  dir: 'left' | 'right' | 'up' | 'down',
): string | null {
  const from = rects[fromId];
  if (!from) return null;
  const fcx = from.x + from.w / 2;
  const fcy = from.y + from.h / 2;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const [id, r] of Object.entries(rects)) {
    if (id === fromId) continue;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const dx = cx - fcx;
    const dy = cy - fcy;
    let ok = false;
    if (dir === 'left') ok = dx < -1 && Math.abs(dy) <= Math.max(from.h, r.h);
    else if (dir === 'right') ok = dx > 1 && Math.abs(dy) <= Math.max(from.h, r.h);
    else if (dir === 'up') ok = dy < -1 && Math.abs(dx) <= Math.max(from.w, r.w);
    else if (dir === 'down') ok = dy > 1 && Math.abs(dx) <= Math.max(from.w, r.w);
    if (!ok) continue;
    const score = Math.abs(dx) + Math.abs(dy);
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}
