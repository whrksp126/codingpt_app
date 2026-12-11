import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { subscribeOrch, tabSession } from './orch/useOrch';
import AgentGlyph from './orch/AgentGlyph';
import { ORCH_TEXT } from '../text/orch';
import { tx as orchTx } from '../text';
const ORCH_TAB_TX = orchTx(ORCH_TEXT);
import { View, Text, Pressable, ScrollView, ActivityIndicator, PanResponder, Modal, AppState, Image, Linking, useWindowDimensions, Animated, Platform, Keyboard } from 'react-native';
import { WebView } from 'react-native-webview';
import {
  TerminalWindow, X, Code, Globe, SidebarSimple,
  ArrowClockwise, DotsThreeVertical, DownloadSimple,
  CaretLeft, CaretRight, MagnifyingGlass, DeviceMobile,
  ChatCircle,
  Crosshair, Wrench, ArrowSquareOut, UploadSimple, Palette, Desktop, Sun, Moon,
} from '../components/icons';
import { v2, tint } from '../theme/v2Tokens';
import { IconButton, Button, buttonLabelColor, PressableRow, Seg, Toggle } from '../components/ui';
import { useTheme, type ThemePreference } from '../contexts/ThemeContext';
import TerminalWebView, { TerminalHandle } from '../components/module/ide/TerminalWebView';
import { setKeyTarget, blurKeyTarget, releaseKeyTarget, consumeKeyMods, termSeqFor, collapseKeyAssist, type KeyTarget } from '../components/keyboard/KeyAssist';
import KeyTextInput from '../components/keyboard/KeyTextInput';
import IdeBody from './IdeBody';
import { FileTypeIcon } from './fileIcons';
import EmulatorBody from './EmulatorBody';
import PortsSheet from './PortsSheet';
import appUpdate from '../services/appUpdate';
import daemonService from '../services/daemonService';
import portForwarder from '../services/portForwarder';
import { subscribeAgentState, agentSnapOf } from '../services/agentStateStore';
import { resolveAgentPresence, resolveToggleVisible, resolveChatReady, agentSigOf, tabModeOf, resolveAgentBrand, resolveDisplayBrand } from './agentPresence';
import chatBeta from '../services/chatBeta';
import AgentLogo, { AGENT_LOGO_BRANDS } from './AgentLogo';
import { setPaneRect, removePaneRect, setTabRect, removeTabRect, registerMeasurer, unregisterMeasurer, getDragSrc, subscribeDragSrc, registerTabScroller, unregisterTabScroller, getTabScroller, getDropTarget, subscribeDropTarget, type DragSrc } from './paneRegistry';
import { FindBar, NotesTray, NoteSheet, HistorySheet, MarkupModal, noteWords, type BrowserNote } from './browser/BrowserExtras';
import { notesText, NOTE_MAX, zoomStep } from './browser/browserModel';
import { SendSheet, type SendSpec } from './git/GitSheets';
import TermSearchBar, { type TermFind } from './TermSearchBar';
import { registerPreviewControl, registerTermInsert, noteTermInsertFocus, pickTermInsert, chatAttachKey, insertAttachment, shq } from './uiControls';
import { registerAutomation, getAutomation, isAutomationAllowedOrigin, AUTOMATION_MUTATING } from '../services/previewAutomation';
import { uploadAttachmentBase64 } from '../services/attachmentUpload';
import { PAGE_AGENT_JS } from './pageAgent';
import { getNativeCookies, setNativeCookies, proxyUrlToLogicalPath, storageInjectJs, STORAGE_CAPTURE_JS, type PreviewManifest } from '../services/previewSession';
import { showAppAlert } from '../components/AppAlert';
import { saveSnapshotAction, listSnapshotsAction, applySnapshotAction } from './handoffActions';
import { isTermTab } from './tiling';
import { localModelShort } from './manage/localLlmModel';
import TerminalSizeCover from './TerminalSizeCover';
import ChatBody from './chat/ChatBody';
import ChatSurface from './conv/ChatSurface';
import ModeToggle from './chat/ModeToggle';
import convService, { toConvError } from '../services/convService';
import { errorText as convErrorText } from './conv/convModel';
import { usePaneApprovals } from '../components/approval/paneApproval';
import { useWorkspaceShell } from '../contexts/WorkspaceShellContext';
import { useUser } from '../contexts/UserContext';
import { recordVisit, queryHistory, googleSuggest, type PreviewHistEntry } from '../services/previewHistoryService';
import { useIdeTreeVisible, setIdeTreeVisible } from '../utils/ideTreeVisibleSetting';
import type { Leaf, TerminalLeaf, TerminalTab, PreviewLeaf, IdeLeaf, EmulatorLeaf, ChatLeaf } from './tiling';
import type { WorkspaceMeta } from '../services/workspaceService';
import { haptic } from '../animations/haptics';
import * as i18n from '../i18n/index.ts';

const C = v2.colors;
// 재연결 하드캡 — 토큰 재발급 복구가 이만큼 연속 실패하면(건강한 연결 0회) 무한 재시도를 멈추고
//  명시적 "다시 열기" UI 로 전환한다. 무한루프/스팸을 원인 불문 구조적으로 차단하는 최종 방어선.
const RECONNECT_MAX = 5;

// 혼합 탭 식별 키 — tid 우선(없으면 kind+경로/URL 파생). 본문 마운트/메타 키 공용.
const keyOf = (t: TerminalTab) => t.tid || `${t.kind}:${t.openPath ?? t.url ?? ''}`;

// 에이전트가 붙은 터미널인지 — Chat 토글 노출 판정(설계서 §2.3 / 배관계약 §1.6 우선순위).
//  판정 사다리 정본은 `agentPresence.ts` 로 뽑아냈다(렌더 없이 테스트하려면 순수 함수여야 한다):
//   ① 데몬 agent_state push(agentStateStore) → ② 데몬 정규화 신호(terminal.list agent) →
//   ③ tab.cmd 구 CLI 패턴 → ③' tab.title 글리프 → ④ 신호 없음이면 켠다(셸만 유일한 예외).
//  왜 ③ 만으로는 안 되는가: 최신 claude 의 pane_current_command 는 `2.1.219` 같은 버전 문자열이라
//  기존 정규식이 절대 매치되지 않았고, push 가 비는 모든 순간에 토글이 사라졌다(사용자 신고 증상).
// 신호 추출(agentSigOf)·표시 모드(tabModeOf)는 `agentPresence.ts` 가 정본이다 — 헤더(main-top)의
//  토글도 같은 함수로 같은 재료를 읽어야 pane 본문과 노출/모드가 갈리지 않는다.

// 터미널 탭 라벨 = window name 그대로(cmux 와 동일).
//  자동 개명이 대기=폴더명 / 실행=앱 OSC 타이틀(claude 상태 등) or 명령을 이미 담으므로
//  `· 명령` 부제는 노이즈("… · 2.1.211")라 제거 — 수동 이름 창도 이름만 표시.
// ★ 에이전트 상태 글리프(`✳ `/`⠹ `/`✦ ` 등)는 **라벨에서 걷어낸다**(사용자 확정 2026-07-27):
//  같은 정보를 탭 좌측 브랜드 로고가 더 정확하게 나타내므로 글자로 또 붙으면 중복이고 제목 앞자리를 먹는다.
//  우리가 넣은 것이 아니라 claude 가 pane_title 에 직접 쓰는 접두사다. 판정(agentTitleStatus)은 원본을 본다.
//  PC 미러: `codingpt_pc/src/js/pane.js` 의 `stripAgentGlyph` — 정규식까지 같아야 한다.
//  ⚠ "글리프+공백" 이 여러 번 반복될 수 있다(실측 `✳ ✳ Claude Code`) → 그룹 자체를 반복시킨다.
export const AGENT_TITLE_GLYPH_RE = /^(?:[\s]*(?:[✳✦✧◇◆✋⏲⏳]|[\u2800-\u28ff])+)+[\s]*/;
export function stripAgentGlyph(name?: string | null): string {
  const s = String(name == null ? '' : name);
  const out = s.replace(AGENT_TITLE_GLYPH_RE, '');
  return out.trim() || s.trim();   // 글리프만 있는 제목이면 원본을 남긴다(빈 라벨 금지)
}
function termTabLabel(t: TerminalTab): string {
  // win 은 안정 터미널 ID(큰 숫자)라 라벨엔 안 쓴다 — 이름은 리컨실러가 곧 채운다.
  const base = stripAgentGlyph(t.title) || i18n.t('터미널');
  // 로컬 모델로 켠 claude 의 pane_title 은 CLI 가 쓰는 OSC 타이틀("Claude Code")이라 라벨도 Claude 가 된다 —
  //  데몬이 실는 표시 정체성(brand/model)이 있으면 그 모델 이름으로 대체한다(2026-12-12 사용자 신고).
  //  ⚠ 사용자 붙인 이름(t.label)은 호출부에서 먼저 소비되므로 여기 도달하지 않는다(우선).
  if (t.agentModel) return t.agentModelName || localModelShort(t.agentModel) || base;
  return base;
}

// ── 프리뷰 페이지 메타(제목/파비콘) — 탭/헤더 라벨용 모듈 스토어(레이아웃 영속과 분리) ──
//  key = 혼합 탭 키(keyOf) 또는 독립 pane id. cmux 처럼 탭이 "열린 페이지"를 표현한다.
const previewMeta = new Map<string, { title?: string; favicon?: string }>();
const previewMetaListeners = new Set<() => void>();
function setPreviewMetaFor(key: string, m: { title?: string; favicon?: string }) {
  const cur = previewMeta.get(key) || {};
  if (cur.title === m.title && cur.favicon === m.favicon) return;
  previewMeta.set(key, m);
  previewMetaListeners.forEach((l) => l());
}
// 버전 구독 — 컴포넌트는 이 훅으로 리렌더만 트리거하고 previewMeta 를 직접 읽는다.
function usePreviewMetaVersion() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((v) => v + 1);
    previewMetaListeners.add(l);
    return () => { previewMetaListeners.delete(l); };
  }, []);
}

// ── 프리뷰 승격 레이어 — WebView 를 pane 트리 밖(그리드 절대배치 레이어)에 상주시킨다 ──
//  pane 안에는 위치만 재는 빈 슬롯(PreviewSlot)을 두고, 실제 PreviewBody 는 PreviewHostLayer 가
//  슬롯 rect 위에 띄운다(PC 네이티브 webview sync 미러). 탭 재배치/분할 이동 = 슬롯만 옮겨져
//  WebView 인스턴스(페이지·테마·개발자도구)가 그대로 유지된다. 키 = 표면 ID(tid, pane↔탭 승계).
interface PvEntry {
  ref: React.RefObject<View | null>;
  props: { cwd: string; host: number | null; url: string; onUrlChange: (u: string) => void; onFocus: () => void };
  active: boolean;
  orphanAt: number | null; // 슬롯 언마운트 시각 — 드래그 이동 중 잠깐 사라지므로 유예 후 파기
}
const pvEntries = new Map<string, PvEntry>();
const pvListeners = new Set<() => void>();
const pvNotify = () => pvListeners.forEach((l) => l());

export function PreviewSlot({ k, cwd, host = null, url, active, onUrlChange, onFocus }: {
  k: string; cwd: string; host?: number | null; url: string; active: boolean; onUrlChange: (u: string) => void;
  // R4: 프리뷰 내부 터치 시 이 슬롯이 속한 pane/탭을 포커스(승격 레이어의 WebView 는 pane 트리 밖이라
  //  콜백을 슬롯 → 엔트리로 넘겨야 어느 pane 인지 안다). 없으면 no-op.
  onFocus?: () => void;
}) {
  const ref = useRef<View>(null);
  const onUrlRef = useRef(onUrlChange); onUrlRef.current = onUrlChange;
  const onFocusRef = useRef(onFocus); onFocusRef.current = onFocus;
  useEffect(() => {
    const cur = pvEntries.get(k);
    const entry: PvEntry = cur || {
      ref,
      props: { cwd, host, url, onUrlChange: (u: string) => onUrlRef.current(u), onFocus: () => onFocusRef.current?.() },
      active,
      orphanAt: null,
    };
    entry.ref = ref;
    entry.props.cwd = cwd;
    entry.props.host = host;
    entry.props.onUrlChange = (u: string) => onUrlRef.current(u);
    entry.props.onFocus = () => onFocusRef.current?.();
    entry.active = active;
    entry.orphanAt = null; // 재마운트 = 유예 해제(같은 표면 재사용)
    pvEntries.set(k, entry);
    pvNotify();
    return () => {
      const e = pvEntries.get(k);
      if (e && e.ref === ref) { e.orphanAt = Date.now(); pvNotify(); }
    };
  }, [k, cwd, url, active]);
  return <View ref={ref} collapsable={false} style={{ flex: 1 }} />;
}

export function PreviewHostLayer() {
  const [, force] = useState(0);
  const layerRef = useRef<View>(null);
  const rectsRef = useRef<Record<string, { x: number; y: number; w: number; h: number }>>({});
  useEffect(() => {
    const l = () => force((v) => v + 1);
    pvListeners.add(l);
    const tick = setInterval(() => {
      // 프리뷰가 하나도 없으면 이 틱은 공회전이다 — 워크스페이스가 열려 있는 내내 6.6Hz 로
      //  measureInWindow 브리지를 태우지 않는다(2026-08-15 성능 라운드). 엔트리 등록은 pvNotify
      //  → force 리렌더를 타므로 다음 틱부터 자연히 재개된다.
      if (pvEntries.size === 0) return;
      // 고아 파기(탭/pane 이 정말 닫힘) — 이동 재마운트는 수 ms 라 1.2s 유예면 충분.
      let changed = false;
      pvEntries.forEach((e, key) => {
        if (e.orphanAt && Date.now() - e.orphanAt > 1200) { pvEntries.delete(key); delete rectsRef.current[key]; changed = true; }
      });
      if (changed) pvNotify();
      // 슬롯 위치 추적(레이어 로컬 좌표) — 분할선 드래그/리사이즈를 따라간다.
      layerRef.current?.measureInWindow((lx, ly) => {
        if (!Number.isFinite(lx) || !Number.isFinite(ly)) return; // 미부착 측정 = NaN 방지
        pvEntries.forEach((e, key) => {
          if (e.orphanAt || !e.active) return;
          e.ref.current?.measureInWindow((x, y, w, h) => {
            if (![x, y, w, h].every(Number.isFinite)) return;
            const nr = { x: Math.round(x - lx), y: Math.round(y - ly), w: Math.round(w), h: Math.round(h) };
            const r = rectsRef.current[key];
            if (!r || Math.abs(r.x - nr.x) > 1 || Math.abs(r.y - nr.y) > 1 || Math.abs(r.w - nr.w) > 1 || Math.abs(r.h - nr.h) > 1) {
              rectsRef.current[key] = nr;
              force((v) => v + 1);
            }
          });
        });
      });
    }, 150);
    return () => { pvListeners.delete(l); clearInterval(tick); };
  }, []);
  // ★ zIndex 3 필수 — 활성 워크스페이스 트리 View 가 zIndex:2 + 불투명 배경(C.base)이라(WorkspaceView),
  //   이 승격 레이어(트리 밖)가 기본 zIndex 0 이면 트리가 프리뷰를 흰색으로 덮는다(2026-09-22 실사고:
  //   프리뷰 탭인데 빈 흰 화면 — 에뮬레이터는 트리 안 inline 이라 무사, 프리뷰만 이 레이어라 가려졌다).
  //   드래그 오버레이(zIndex 4)는 이보다 위.
  return (
    <View ref={layerRef} pointerEvents="box-none" collapsable={false} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 3, elevation: 3 }}>
      {[...pvEntries.entries()].map(([key, e]) => {
        const r = rectsRef.current[key];
        const show = !!r && e.active && !e.orphanAt && r.w > 2 && r.h > 2;
        return (
          <View
            key={key}
            pointerEvents={show ? 'auto' : 'none'}
            // 숨김/이동 중엔 화면 밖으로 옮겨 인스턴스 유지(unmount 금지 — WebView 상태 보존).
            style={show
              ? { position: 'absolute', left: r.x, top: r.y, width: r.w, height: r.h, backgroundColor: C.base }
              : { position: 'absolute', left: -20000, top: 0, width: 500, height: 500, opacity: 0 }}
          >
            <PreviewBody cwd={e.props.cwd} host={e.props.host} url={e.props.url} metaKey={key} onUrlChange={(u) => e.props.onUrlChange(u)} onFocus={() => e.props.onFocus()} />
          </View>
        );
      })}
    </View>
  );
}

// 프리뷰 탭 아이콘 — 페이지 파비콘(로드 실패/부재 시 지구본 폴백).
function TabFavicon({ uri, active }: { uri?: string; active: boolean }) {
  const [err, setErr] = useState(false);
  useEffect(() => { setErr(false); }, [uri]);
  if (!uri || err) return <Globe size={13} color={active ? C.text2 : C.textDim} />;
  return <Image source={{ uri }} onError={() => setErr(true)} style={{ width: 13, height: 13, borderRadius: 3 }} />;
}

// 드래그 원본 구독 — 드래그 중 탭바 스크롤 잠금 + 원본 탭 흐리기(전역 스토어 paneRegistry).
function useDragSrc(): DragSrc | null {
  return useSyncExternalStore(subscribeDragSrc, getDragSrc);
}

// 롱프레스-활성 드래그 핸들 — PC pointerdown 드래그의 터치 대체.
//  핵심: RN 응답자 협상에서 자식 Pressable(탭 본체/닫기 버튼)이 터치 시작 시 responder 를 선점하므로,
//  bubble 단계 onStartShouldSetPanResponder 는 아예 호출되지 않는다(이전 구현이 드래그가 전혀 시작
//  안 되던 원인). 반드시 "capture 단계" 콜백으로 롱프레스 타이머를 돌리고, armed 후 move(capture)에서
//  responder 를 탈취해야 한다(자식 Pressable 은 terminate 되어 탭 전환 오발도 없음).
//  · 터치 시작(capture): 타이머(220ms) 시작 + 좌표 기록. false 반환 → 자식 탭/버튼 정상 동작.
//  · 220ms 유지 → armed + 햅틱 + 즉시 onDragStart(고스트/드롭존 표시 — 손 안 떼고 바로 끈다).
//  · armed 전 큰 이동 = 스와이프 의도 → 픽업 취소. armed 후 릴리스 = 드롭 적용.
function useDragHandle(id: string, label: string, tabIndex: number, cb: PaneCallbacks) {
  const cbRef = useRef(cb); cbRef.current = cb;
  const idRef = useRef(id); idRef.current = id;
  const labelRef = useRef(label); labelRef.current = label;
  const tabIndexRef = useRef(tabIndex); tabIndexRef.current = tabIndex;
  const armed = useRef(false);
  const granted = useRef(false);
  const started = useRef(false); // onDragStart 발화 여부(취소 정리 필요 판단)
  const startXY = useRef({ x: 0, y: 0 });
  const lastXY = useRef({ x: 0, y: 0 });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  // 탭바(가로 ScrollView) 네이티브 스크롤 잠금 — ★scrollEnabled={!dragSrc} 만으로는 늦는다(2026-12-07 실측).
  //  픽업 직후 JS 스레드가 드래그 시작 렌더(측정·오버레이)로 바쁜 동안 scrollEnabled=false 가 네이티브에
  //  닿기 전에 손가락이 움직이면, Android HorizontalScrollView 는 **가로 성분이 slop 만 넘어도**(세로 우세여도)
  //  터치를 가로채 JS 드래그를 cancel 시켰다 → 터미널/채팅 탭을 아래로 끌어 분할하면 grant 직후 terminate.
  //  (프리뷰 pane 헤더는 ScrollView 밖이라 멀쩡했다.) 그래서 픽업 타이머 안에서 렌더보다 먼저 직접 잠근다.
  const lockScroll = (on: boolean) => { if (tabIndexRef.current >= 0) getTabScroller(idRef.current)?.lock?.(on); };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: (e) => {
        armed.current = false; granted.current = false; started.current = false; clear();
        startXY.current = lastXY.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        timer.current = setTimeout(() => {
          armed.current = true; started.current = true;
          lockScroll(true); // 렌더보다 먼저 — 위 주석
          haptic.select();
          // 롱프레스 성립 즉시 드래그 시작 표시(정지 상태에서도 고스트/존이 떠서 "잡혔다"가 보인다).
          cbRef.current.onDragStart(idRef.current, labelRef.current, tabIndexRef.current);
          cbRef.current.onDragMove(lastXY.current.x, lastXY.current.y);
        }, 220);
        return false; // 시작 시엔 안 잡음 — 자식 Pressable(탭 전환·닫기)이 정상 동작.
      },
      onMoveShouldSetPanResponderCapture: (e) => {
        lastXY.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        if (armed.current) return true; // 롱프레스됨 → 자식에게서 제스처 탈취(드래그 시작)
        const dx = lastXY.current.x - startXY.current.x;
        const dy = lastXY.current.y - startXY.current.y;
        if (Math.abs(dx) > 12 || Math.abs(dy) > 12) clear(); // 뚜렷한 스와이프 → 픽업 취소
        return false;
      },
      // 자식이 responder 를 안 잡는 표면(헤더 여백)용 bubble 폴백.
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: () => armed.current,
      onPanResponderTerminationRequest: () => false, // 드래그 중 다른 뷰(분할선 등)가 못 뺏게
      onPanResponderGrant: (e) => {
        granted.current = true;
        cbRef.current.onDragMove(e.nativeEvent.pageX, e.nativeEvent.pageY);
      },
      onPanResponderMove: (e) => cbRef.current.onDragMove(e.nativeEvent.pageX, e.nativeEvent.pageY),
      onPanResponderRelease: (e) => {
        clear(); lockScroll(false); armed.current = false; granted.current = false; started.current = false;
        cbRef.current.onDragEnd(e.nativeEvent.pageX, e.nativeEvent.pageY);
      },
      onPanResponderTerminate: () => {
        clear(); lockScroll(false); armed.current = false; granted.current = false;
        if (started.current) { started.current = false; cbRef.current.onDragEnd(NaN, NaN); } // 취소 정리
      },
    }),
  ).current;
  // 롱프레스 전에 손을 뗀 탭(=클릭)이면 타이머 취소. armed 됐지만 responder 미획득으로 뗐으면
  //  드래그 취소(NaN 좌표는 어느 pane 에도 안 맞아 고스트/존 정리만 된다).
  const onTouchEnd = () => {
    clear();
    if (armed.current || started.current) lockScroll(false);
    if (started.current && !granted.current) {
      started.current = false; armed.current = false;
      cbRef.current.onDragEnd(NaN, NaN);
    }
    armed.current = false;
  };
  return { panHandlers: pan.panHandlers, onTouchEnd };
}

export interface PaneCallbacks {
  onFocus: (paneId: string) => void;
  onClosePane: (paneId: string) => void;
  // 터미널 탭(window) 변경을 상위(런타임)에 반영.
  onTabsChange: (paneId: string, tabs: TerminalTab[], active: number) => void;
  // pane/탭 드래그 — 화면좌표(pageX/Y)로 상위가 히트테스트·드롭 적용. tabIndex<0 = pane 통째(IDE/프리뷰).
  onDragStart: (paneId: string, label: string, tabIndex: number) => void;
  onDragMove: (x: number, y: number) => void;
  onDragEnd: (x: number, y: number) => void;
  // leaf 필드 영속(프리뷰 url, IDE openPath).
  onPatch: (paneId: string, patch: Record<string, unknown>) => void;
  // 풀에서 아직 이 레이아웃에 배치되지 않은 터미널 하나를 입양(첫 진입 시 새 터미널 남발 방지). 없으면 null.
  claimPoolWin: () => Promise<{ index: number; name: string } | null>;
  // 터미널 OSC/벨 알림 — win: 이 pane 활성 터미널 탭의 tmux window(숫자 확정 전이면 null).
  onNotify: (paneId: string, win: number | null, title: string, body: string) => void;
  // 사용자가 실제로 이 터미널(win)을 봤을 때 = 그 (cwd,win) 알림 읽음 처리. 프로그램적 포커스가 아닌
  //  실제 터치(onInteract)/탭 클릭에서만 호출한다.
  onTerminalRead: (paneId: string, win: number) => void;
  // 터미널 0개 상태(빈 pane)에서 "새 터미널" 버튼 — 이 pane 에 'new' 탭 추가.
  onEmptyAddTerminal?: (paneId: string) => void;
  // 같은 빈 pane 의 "새 채팅" 버튼 — 이 pane 에 채팅 탭 추가(채팅 v2). 없으면 버튼을 그리지 않는다.
  onEmptyAddChat?: (paneId: string) => void;
  // 채팅 → 터미널 이어가기: 새 터미널을 열어 그 에이전트를 인자(`--resume <id>`)와 함께 실행한다.
  //  "터미널 추가 ▾ → 에이전트" 와 같은 길이다(실행 파일은 데몬 카탈로그가 정한다 — 여기서 명령을 치지 않는다).
  onRunInTerminal?: (agent: string, args: string[]) => void;
  // 그 대화가 이미 다른 탭/pane 에 열려 있으면 그리로 간다(true). 없으면 false — 부른 탭이 그 대화가 된다.
  onFocusChat?: (threadId: string, exceptKey?: string) => boolean;
  // 채팅 도구 카드의 "열기 ›" — 워크스페이스 상대경로를 IDE 표면에 띄운다(ui_command ideOpen 미러).
  onOpenFileInIde?: (relPath: string, line?: number) => void;
  /** 터미널에서 누른 링크 — PC 의 localhost 는 프리뷰로, 나머지는 기기 브라우저로. */
  onOpenLink?: (url: string) => void;
  /** 터미널·에디터 웹뷰가 잡은 하드웨어 키보드 ⌘ 조합 — 앱 단축키로 실행한다. */
  onAppKey?: (combo: string) => void;
}

// PaneView — PC codingpt_pc/src/js/pane.js 미러.
//   per-pane 탭 헤더 + 본문(terminal=TerminalWebView 라이브미러 / ide·preview=P4).
export default function PaneView({
  node, ws, focused, cb, hidden,
}: {
  node: Leaf;
  ws: WorkspaceMeta;
  focused: boolean;
  cb: PaneCallbacks;
  // 가려진(캐시된) 워크스페이스의 pane — 전환을 즉시로 만들려고 띄워만 둔 트리다.
  //  프리뷰·에뮬레이터는 pane **밖 레이어**에 그려지므로 여기서 죽여 두지 않으면
  //  가려진 워크스페이스의 웹뷰가 활성 화면 위로 올라온다.
  hidden?: boolean;
}) {
  const rootRef = useRef<View>(null);
  // 화면(window) 좌표를 등록 → 드래그 히트테스트(paneRegistry). measurer 등록으로 드래그 시작 시
  //  일괄 재측정(measureAll) — 다른 분할/사이드바 토글로 절대좌표가 밀려도 onLayout 이 재발화하지
  //  않는 스테일 rect 문제를 막는다.
  const measure = useCallback(() => {
    // measure 의 pageX/pageY = 터치 pageX/pageY 와 같은 좌표계(루트 기준) — Android 에서
    //  measureInWindow(window 기준)는 상태바 높이만큼 어긋나 탭바 밴드 세로 판정이 빗나간다.
    //  가려진 워크스페이스의 pane 은 히트테스트 대상이 아니다 — rect 를 내린다(보이는 pane 과 자리가 겹친다).
    if (hidden) { removePaneRect(node.id); return; }
    rootRef.current?.measure((_x, _y, w, h, px, py) => { if (w && h) setPaneRect(node.id, { x: px, y: py, w, h }); });
  }, [node.id, hidden]);
  useEffect(() => { measure(); }, [measure]); // 보임/가려짐이 바뀌면 즉시 반영(onLayout 은 다시 안 온다)
  useEffect(() => {
    registerMeasurer(node.id, measure);
    return () => { unregisterMeasurer(node.id); removePaneRect(node.id); };
  }, [node.id, measure]);

  // 알림 하이라이트 — 이 터미널 pane 의 탭 중 미읽음 알림이 귀속된 win 이 있으면 테두리를 액티브 처리.
  //  사용자가 그 터미널을 실제로 터치(읽음)하기 전까지 유지.
  const { notifications, isLocal } = useWorkspaceShell();
  // 이 워크스페이스를 들고 있는 PC 가 꺼져 있는가 — 터미널 0개 화면의 문구·버튼이 이걸 봐야 한다.
  //  (2026-08-14 사용자 지적: 꺼진 PC 인데 "열린 터미널이 없습니다 / [새 터미널]" 은 거짓말이다.)
  const hostOffline = isLocal(ws) && ws.hostOnline === false;
  // ★ **지금 보이는 탭**의 알림만 본문 테두리로 그린다(2026-07-28 사용자 확정).
  //  예전에는 pane 의 아무 탭에나 미읽음이 있으면 본문에 테두리를 둘렀는데, 그 탭은 다른 탭에 가려져
  //  화면에 없다 — 보이지도 않는 것을 가리키는 테두리라 어디를 보라는 건지 알 수 없었다.
  //  가려진 탭의 알림은 **탭의 점**이 맡는다(DraggableTab 의 attention).
  const activeTabForNotif = node.kind === 'terminal' ? (node as TerminalLeaf).tabs[(node as TerminalLeaf).active] : null;
  // 승인 대기는 **알림과 무관하게** 테두리를 켠다(2026-07-29). 알림이 이미 읽음이거나(다른 기기에서
  //  읽음·목록에서 훑음) 생성에 실패하면 "에이전트가 답을 기다리는 중"인데도 강조가 꺼져 있었다 —
  //  TUI 는 프롬프트가 떠 있는 한 계속 강조하는데 같은 요청을 채팅으로 보면 강조가 없던 비대칭의 원인.
  const activeWinForNotif = isTermTab(activeTabForNotif) && typeof activeTabForNotif?.win === 'number'
    ? activeTabForNotif.win : null;
  const activeApprovals = usePaneApprovals(ws.localPath || '', activeWinForNotif);
  const notified = !!ws.localPath && activeWinForNotif != null
    && (notifications.some((n) => !n.read && n.cwd === ws.localPath && n.win === activeWinForNotif)
      || activeApprovals.some((a) => !a.expired));

  // 파일트리 드래그가 이 터미널 pane 위에 올라와 있으면 드롭 대상 하이라이트(PC 외부파일 드롭 미러).
  const dropTarget = useSyncExternalStore(subscribeDropTarget, getDropTarget);
  const isDropTarget = dropTarget === node.id;

  return (
    <View
      ref={rootRef}
      onLayout={measure}
      style={{ flex: 1, backgroundColor: C.base, borderRadius: 4, overflow: 'hidden' }}
    >
      {/* 알림 테두리는 탭바(헤더) 제외, 본문 영역에만 — TerminalPane 이 body 래퍼에 그린다. */}
      {node.kind === 'terminal' ? (
        <TerminalPane node={node as TerminalLeaf} ws={ws} focused={focused} cb={cb} notified={notified} hostOffline={hostOffline} hidden={hidden} />
      ) : node.kind === 'preview' ? (
        <PreviewPane node={node} ws={ws} focused={focused} cb={cb} hidden={hidden} />
      ) : node.kind === 'emulator' ? (
        <EmulatorPane node={node} ws={ws} focused={focused} cb={cb} hidden={hidden} />
      ) : node.kind === 'chat' ? (
        <ChatPane node={node} ws={ws} focused={focused} cb={cb} hidden={hidden} />
      ) : (
        <IdePane node={node as IdeLeaf} ws={ws} focused={focused} cb={cb} />
      )}
      {/* 파일 드롭 대상 하이라이트 — pane 전체 액티브 테두리 + 은은한 accent 틴트(PC 드롭 존 미러) */}
      {isDropTarget ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 2, borderColor: C.text3, borderRadius: 4, backgroundColor: C.hover, zIndex: 60, elevation: 60 }}
        />
      ) : null}
    </View>
  );
}

// 프리뷰/IDE 공용 헤더 — PC pane.js 미러: 그립 없음, 정적 탭(아이콘+라벨+x=닫기)=드래그 핸들, 오른쪽=컨트롤(children).
function SimpleHeader({ paneId, label, icon, focused, cb, children }: { paneId: string; label: string; icon: React.ReactNode; focused: boolean; cb: PaneCallbacks; children?: React.ReactNode }) {
  const drag = useDragHandle(paneId, label, -1, cb); // tabIndex<0 = pane 통째 이동(PC IDE/프리뷰 미러)
  // pane 통째 드래그 중이면 원본 탭 흐리기 + 라벨 최대폭은 pane 탭과 동일 규칙.
  const dragSrc = useDragSrc();
  const isDragSrc = !!dragSrc && dragSrc.paneId === paneId && dragSrc.tabIndex < 0;
  const { width: winW } = useWindowDimensions();
  const tabMaxW = Math.max(96, Math.min(220, Math.round(winW * 0.26)));
  return (
    // 32 높이 · surface · 하단 헤어라인(설계 §0.8). 탭은 base 채움으로 본문과 이어진다(상단선 없음) —
    //  헤어라인을 절대 배치 형제로 그려 활성 탭 채움이 그 위를 덮게 한다.
    <View style={{ flexDirection: 'row', alignItems: 'center', height: PANE_HEAD_H, backgroundColor: C.surface }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.border }} />
      <View {...drag.panHandlers} onTouchEnd={drag.onTouchEnd} onTouchCancel={drag.onTouchEnd} style={{ flex: 1, alignSelf: 'stretch' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 6, height: PANE_HEAD_H, backgroundColor: C.base, alignSelf: 'flex-start', maxWidth: tabMaxW + 40, opacity: isDragSrc ? 0.35 : 1 }}>
          {icon}
          {/* 포커스 pane 의 탭만 text, 아니면 text2(§0.5 pane 포커스 — 링·상단선 없음) */}
          <Text style={{ color: focused ? C.text : C.text2, fontSize: v2.font.size.caption, fontWeight: '500', flexShrink: 1 }} numberOfLines={1}>{label}</Text>
          <TabCloseBtn onPress={() => cb.onClosePane(paneId)} />
        </View>
      </View>
      {/* 추가류 버튼(분할/IDE/웹)은 워크스페이스 헤더의 통합 추가 버튼으로 이동 — pane 별 컨트롤만 남긴다. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 5, gap: 1 }}>
        {children}
      </View>
    </View>
  );
}

// 한 번 열어 본 터미널 Chat 화면은 탭별로 상주시킨다. 숨겨진 화면은 active=false라
// 네트워크 구독은 멈추지만 FlatList·스크롤·초안과 파싱된 메시지 상태는 그대로 보존된다.
function ChatTabLayer({
  tab, cwd, host, wsName, visible, onDraftPersist, onExitChat, onOpenFile,
}: {
  tab: TerminalTab; cwd: string; host: number | null; wsName: string; visible: boolean;
  onDraftPersist: (win: number, draft: string) => void;
  onExitChat: (win: number) => void;
  onOpenFile?: (rel: string) => void;
}) {
  const win = typeof tab.win === 'number' ? tab.win : null;
  const sig = agentSigOf(tab);
  const agent = useSyncExternalStore(subscribeAgentState, () => resolveAgentBrand({
    push: agentSnapOf(host, cwd, win), tab: sig,
  }));
  const agentAlive = useSyncExternalStore(subscribeAgentState, () => resolveAgentPresence({
    push: agentSnapOf(host, cwd, win), tab: sig,
  }).on);
  if (win == null) return null;
  return (
    <View
      pointerEvents={visible ? 'auto' : 'none'}
      style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: visible ? 1 : 0, elevation: visible ? 1 : 0, backgroundColor: C.base }}
    >
      <ChatBody
        cwd={cwd} host={host} tid={win} agent={agent} wsName={wsName}
        active={visible} agentAlive={agentAlive} initialDraft={tab.chatDraft || ''}
        onDraftPersist={(draft) => onDraftPersist(win, draft)}
        onExitChat={() => onExitChat(win)}
        onOpenFile={onOpenFile}
      />
    </View>
  );
}

// ── 터미널 pane ──
function TerminalPane({ node, ws, focused, cb, notified, hostOffline, hidden }: { node: TerminalLeaf; ws: WorkspaceMeta; focused: boolean; cb: PaneCallbacks; notified?: boolean; hostOffline?: boolean; hidden?: boolean }) {
  const termRef = useRef<TerminalHandle>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findRes, setFindRes] = useState<TermFind | null>(null);
  // 알림 테두리 깜빡임 — notified true 동안 상시 표시, true→false(읽음) 순간 두 번 깜빡이고 사라짐(cmux 식).
  const notifAnim = useRef(new Animated.Value(notified ? 1 : 0)).current;
  const [showNotif, setShowNotif] = useState(!!notified);
  const wasNotifiedRef = useRef(!!notified);
  useEffect(() => {
    if (notified) {
      notifAnim.stopAnimation();
      notifAnim.setValue(1);
      setShowNotif(true);
      wasNotifiedRef.current = true;
    } else if (wasNotifiedRef.current) {
      wasNotifiedRef.current = false;
      notifAnim.stopAnimation();
      notifAnim.setValue(1);
      // 1→0→1→0→1→0 : 두 번 깜빡(off·on ×2) 후 소멸
      Animated.sequence([
        Animated.timing(notifAnim, { toValue: 0, duration: 110, useNativeDriver: true }),
        Animated.timing(notifAnim, { toValue: 1, duration: 110, useNativeDriver: true }),
        Animated.timing(notifAnim, { toValue: 0, duration: 110, useNativeDriver: true }),
        Animated.timing(notifAnim, { toValue: 1, duration: 110, useNativeDriver: true }),
        Animated.timing(notifAnim, { toValue: 0, duration: 130, useNativeDriver: true }),
      ]).start(({ finished }) => { if (finished) setShowNotif(false); });
    }
  }, [notified, notifAnim]);
  // 전역 키보드 액세서리(보조바+특수키 패널) 타깃 — xterm 포커스 시 등록.
  //  터미널 모디파이어는 Ctrl 만 실효(⌘ 는 일반 타이핑 유지 — 실제 터미널 관례).
  const kaId = `term:${node.id}`;
  // 첨부 업로드 컨텍스트(보조바 이미지 첨부 버튼) — 이 pane 워크스페이스의 cwd/호스트를 최신값으로 제공.
  const attachRef = useRef({ cwd: ws.localPath || '', host: ws.hostDeviceId ?? null });
  attachRef.current = { cwd: ws.localPath || '', host: ws.hostDeviceId ?? null };
  const kaTarget = useMemo<KeyTarget>(() => ({
    id: kaId,
    kind: 'terminal',
    focus: () => termRef.current?.focus(),
    blur: () => termRef.current?.blur(),
    setVmods: (f) => termRef.current?.setVmods({ ctrl: f.ctrl, meta: f.meta }), // meta(⌘) 전달 필수 — ⌘C/⌘V 복붙
    applyKey: (name, flags, os) => { const seq = termSeqFor(name, flags, os); if (seq) termRef.current?.sendKey(seq); },
    insertText: (t) => termRef.current?.sendKey(t),
    attachCtx: () => attachRef.current,
  }), [kaId]);
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  //  삽입 채널이 "지금 PTY 가 살아 있는가"를 볼 창(등록은 마운트 때 한 번뿐이라 ref 로 읽는다).
  const wsUrlRef = useRef(wsUrl); wsUrlRef.current = wsUrl;
  // Design Mode 터미널 삽입 채널(라운드2 §2.4) — 키보드 포커스가 없어도 "[디자인] …" 줄을
  //  이 pane 의 PTY 로 넣을 수 있게 등록(포커스 pane 우선, 없으면 최근 포커스 — pickTermInsert).
  const focusedRef = useRef(focused); focusedRef.current = focused;
  useEffect(() => { if (focused) noteTermInsertFocus(node.id); }, [focused, node.id]);
  const [err, setErr] = useState<string | null>(null);
  // 재연결 하드캡 — 데몬측 자가치유는 최선노력일 뿐, 지속적 레이스(스트레이 데몬/리퍼 폭주 등)는
  //  못 이길 수 있다. 그때 무한 재연결 루프/스팸으로 사용자를 괴롭히지 않도록, 토큰 재발급 복구가
  //  연속으로 실패하면(=건강한 연결을 한 번도 못 만듦) 재시도를 멈추고 명시적 "다시 열기" UI 로 전환한다.
  //  → 원인이 뭐든 무한루프는 구조적으로 불가능(사용자가 본 그 증상은 다시는 안 남).
  const deadCyclesRef = useRef(0);
  const [reconnFailed, setReconnFailed] = useState(false);
  // 버전 불일치 안내(상대가 보낸 원문). 재시도로 풀리지 않는 유일한 실패라 별도 화면을 준다.
  const [incompatNotice, setIncompatNotice] = useState('');
  // 크기 소유자 — WebView 는 상태만 올리고 알약은 네이티브가 그린다(PC 와 같은 구조).
  const [ownerView, setOwnerView] = useState<{ viewer: boolean; name: string } | null>(null);
  const cwd = ws.localPath || '';
  // 이 워크스페이스의 호스트 PC — 모든 터미널/파일 호출을 활성 러너와 무관하게 이 PC 로 직결.
  const host = ws.hostDeviceId ?? null;
  const ensuringRef = useRef(false);
  const startedRef = useRef(false);
  // 혼합 탭: 이 pane 의 탭은 터미널(tmux window)뿐 아니라 IDE/프리뷰일 수도 있다.
  const activeTab = node.tabs[node.active];
  const activeIsTerm = isTermTab(activeTab);
  const hasTerm = node.tabs.some((t) => isTermTab(t));
  // 삽입 채널 등록은 스트림이 살아있을 때만(sendKey no-op 으로 조용히 유실되는 대상 방지).
  //  ★ 활성 탭이 채팅 모드면 **그 대화 키**를 알려 준다 — 화면에서 집어 온 것(요소 캡처·모바일
  //   화면 캡처)이 PTY 대신 채팅 컴포저로 가야 하는 유일한 근거다(uiControls.insertAttachment).
  //   ref 로 읽는 이유: 등록은 한 번이고 활성 탭은 계속 바뀐다(등록을 탭마다 다시 하면 레이스).
  const nodeRef = useRef(node); nodeRef.current = node;
  const cbRef = useRef(cb); cbRef.current = cb;
  //  ★ 등록 조건은 **터미널 탭을 가졌는가** 뿐이다(2026-08-06 폰 실측으로 고침).
  //   예전엔 스트림이 살아 있을 때만(wsUrl) 등록했는데, 모바일 화면 탭이 활성이면 그 pane 의
  //   터미널은 아직 시작조차 안 한다 → 캡처가 "삽입할 터미널이 없어요" 로 끝났다(파일만 저장).
  //   지금은 등록해 두고, 넣기 직전에 prepare() 로 터미널 탭을 앞으로 끌어와 스트림이 뜨기를
  //   ready() 로 기다린다. 끝내 안 뜨면 그때 null(= 조용한 유실 방지라는 원래 의도는 유지).
  useEffect(() => {
    if (!hasTerm) return;
    return registerTermInsert(node.id, {
      insert: (t: string) => termRef.current?.sendKey(t),
      openFind: () => setFindOpen(true),
      pasteClipboard: () => termRef.current?.pasteClipboard(),
      clearScreen: () => termRef.current?.sendKey('\x0c'),
      isFocused: () => focusedRef.current,
      //  ★ 활성 탭이 터미널이 아니면(모바일 화면·IDE·프리뷰 탭) **그 pane 의 터미널 탭**을 본다 —
      //   폰에서는 모바일 화면이 이 pane 의 탭으로 들어오므로(좁은 화면 규칙) 활성 탭만 보면
      //   캡처가 늘 TUI 로 떨어진다.
      chatKey: () => {
        const n = nodeRef.current;
        const t = isTermTab(n.tabs[n.active]) ? n.tabs[n.active] : n.tabs.find(isTermTab);
        return t && t.mode === 'chat' && typeof t.win === 'number' ? chatAttachKey(cwd, t.win) : null;
      },
      //  첨부를 넣기 직전에 터미널 탭을 앞으로 — 들어간 곳이 눈에 보여야 한다.
      prepare: () => {
        const n = nodeRef.current;
        if (isTermTab(n.tabs[n.active])) return;
        const i = n.tabs.findIndex(isTermTab);
        if (i >= 0) cbRef.current.onTabsChange(n.id, n.tabs, i);
      },
      ready: () => !!wsUrlRef.current,
    });
  }, [hasTerm, node.id, cwd]);
  // 활성 "터미널" 탭이 표시할 window. 'new'(분할로 갓 생긴 pane)면 아직 미확보.
  const activeWin = activeIsTerm ? activeTab?.win : undefined;
  // ── TUI ↔ Chat 모드 ──
  //  ★ 토글 **버튼**은 이 pane 본문 우측 상단의 절대배치 오버레이다(ModeToggle — 사용자 확정 정본).
  //   같은 날 오전에 "메인 영역 기준 우측 상단"을 앱 헤더(main-top)로 잘못 읽어 전역 1개로 옮겼다가
  //   되돌렸다: pane 이 둘 이상일 때 "어느 터미널의 모드인가"가 화면에서 사라졌다.
  //  · 토글은 "에이전트가 붙은 터미널 탭"에서만 보인다. 혼합 탭(IDE/프리뷰)에선 숨김.
  //  · win 미확정('new')이면 chat 스냅샷 키(cwd,tid)가 없으므로 토글도 숨긴다(§5.4).
  //  · mode==='chat' 이면 에이전트가 사라져도 토글은 계속 보인다(TUI 로 돌아갈 길을 남긴다).
  //  · 사다리 = ① push(agent_state) → ② 데몬 정규화 신호 → ③ tab.cmd → ③' tab.title 글리프 → ④ 켠다.
  //    ①→② 하강(스테일·재접속 폐기·호스트 오프라인·데몬 재기동)에서 OFF 가 나올 수 없어 깜빡임이 없다
  //    (근거는 agentPresence.resolveAgentPresence 주석 ★ 항).
  const agentSig = agentSigOf(activeTab);
  const agentOn = useSyncExternalStore(
    subscribeAgentState,
    // win 이 'new'(미확정)면 push 키가 없으므로 곧바로 폴백 — 어차피 showToggle 이 숨긴다.
    //  getSnapshot 은 순수해야 하므로 boolean 만 돌려준다(스토어 객체를 그대로 내보내면 스테일 만료
    //  타이밍에 identity 가 흔들릴 여지를 남긴다).
    () => resolveAgentPresence({
      push: agentSnapOf(host, cwd, typeof activeWin === 'number' ? activeWin : null),
      tab: agentSig,
    }).on,
  );
  // 채팅 모드(베타) — 꺼져 있으면 mode 가 'chat' 이어도 화면은 터미널이다.
  //  ★ tab.mode 는 지우지 않는다 — 다시 켜면 보던 탭이 그대로 채팅으로 돌아온다(PC 미러).
  const chatBetaOn = useSyncExternalStore(chatBeta.onChatBetaChange, chatBeta.chatBetaEnabled);
  const chatMode = activeIsTerm && tabModeOf(activeTab) === 'chat' && chatBetaOn;
  const chatReady = useSyncExternalStore(
    subscribeAgentState,
    () => resolveChatReady({
      push: agentSnapOf(host, cwd, typeof activeWin === 'number' ? activeWin : null),
      tab: agentSig,
    }),
  );
  const showToggle = resolveToggleVisible({ isTerm: activeIsTerm, win: activeWin, chatMode, agentOn, chatReady, betaOn: chatBetaOn });
  // TUI → 채팅(v2) 이어가기 — 옛 채팅 보기(v1)가 꺼진 지금 같은 자리 토글의 행동(2026-12-07 사용자 요청: 쌍방 전환,
  //  PC pane.js `_modeAdopt` 와 같은 규칙). 데몬이 TUI 를 끝내고 그 대화를 채팅 탭으로 넘긴다(conv.adopt).
  const { openChatThread } = useWorkspaceShell();
  const convOffHere = useSyncExternalStore(convService.subscribeHostCaps, convService.serverDisabledConv);
  const showAdopt = !showToggle && !convOffHere && activeIsTerm && typeof activeWin === 'number' && agentOn;
  const adoptBusyRef = useRef(false);
  const adoptToChat = useCallback(async () => {
    if (adoptBusyRef.current || typeof activeWin !== 'number') return;
    adoptBusyRef.current = true;
    try {
      const r = await convService.adopt(host, cwd, activeWin);
      if (r && r.thread && r.thread.id) openChatThread(ws.id, r.thread.id, r.thread.title || '');
    } catch (e) {
      showAppAlert({ title: i18n.t('채팅으로 이어가기'), message: convErrorText(toConvError(e).code) });
    } finally { adoptBusyRef.current = false; }
  }, [activeWin, host, cwd, ws.id, openChatThread]);
  // 채팅 본문은 lazy 마운트 — 한 번 Chat 모드였던 탭은 TUI/다른 탭으로 가도 마운트를 유지한다.
  // 숨겨진 ChatBody는 active=false라 폴링/스트림 구독은 0이고 화면 상태만 메모리에 남는다.
  const chatEver = useRef<Set<number>>(new Set());
  if (chatMode && typeof activeWin === 'number') chatEver.current.add(activeWin);
  // 혼합 탭 안정 키 — 한 번 활성화된 IDE/프리뷰 탭 본문은 유지(숨김)해 상태 보존.
  // keyOf 는 모듈 스코프 공용(메타 스토어와 키 일치).
  const mountedMixed = useRef<Set<string>>(new Set());
  if (activeTab && !activeIsTerm) mountedMixed.current.add(keyOf(activeTab));
  // IDE 탭별 탐색기 표시 상태(세션 내 override). 기본값·앱 재시작 후 상태는 전역 기기 로컬 설정을 따른다.
  const [ideTree, setIdeTree] = useState<Record<string, boolean>>({});
  const ideTreeDefault = useIdeTreeVisible();

  // 포커스된 pane 은 명시적으로 xterm 포커스 → iOS 소프트 키보드가 확실히 뜬다(탭-포커스만으론 불안정).
  //  keyboardDisplayRequiresUserAction={false} 라 프로그램적 focus 로 키보드 노출됨.
  //  ★ chat 모드에서는 터미널을 포커스하지 않는다 — 가려진 xterm 이 키보드를 가져가면 컴포저에
  //   글자가 안 들어가고, 그 입력이 그대로 pty 로 새어 나간다(불변식: chat 모드에서 바이트 유출 0).
  useEffect(() => {
    if (focused && wsUrl && !chatMode) { const t = setTimeout(() => termRef.current?.focus(), 120); return () => clearTimeout(t); }
  }, [focused, wsUrl, chatMode]);

  // 최신 node/cb 참조 — 아래 생성 effect 가 부모 리렌더(cb 재생성/포커스 변화)로 재구독돼도
  //  진행 중이던 RPC 결과를 항상 최신 탭 배열에 적용하기 위함. 이전 구현은 클린업 시 결과를
  //  폐기(alive=false)했는데, 그 사이 아무도 재시도하지 않아 사용자가 화면을 건드릴 때까지
  //  스피너가 영원히 돌고(재렌더가 나야 effect 재실행), 서버엔 고아 터미널이 남았다.
  const latestRef = useRef({ node, cb });
  latestRef.current = { node, cb };

  // 1) win 확보 — 활성 탭이 'new'면 풀의 미배치 터미널을 먼저 입양(첫 진입 시 남발 방지),
  //    없으면 공유 풀에 새 터미널 생성(전 기기에 나타남). 이름("터미널 N")은 풀이 원천.
  //    '+'로 만든 탭(fresh)은 입양 없이 반드시 새로 생성 — 단 재시도부터는 입양 허용
  //    (직전 시도가 생성만 성공하고 응답을 유실한 고아 터미널 회수).
  const retryRef = useRef(0);
  const [retryTick, setRetryTick] = useState(0);
  useEffect(() => {
    const active = node.tabs[node.active];
    if (!active || !isTermTab(active) || typeof active.win === 'number') return;
    if (ensuringRef.current) return;
    ensuringRef.current = true;
    // 결과 적용 대상 탭 — setTerminalTabs 가 다른 탭 객체는 identity 를 보존하므로 응답 시점에
    //  같은 객체를 다시 찾을 수 있다(그 사이 탭 전환/추가가 있어도 엉뚱한 탭에 안 쓴다).
    const targetTab = active;
    const applyWin = (win: number, name?: string) => {
      const { node: n, cb: c } = latestRef.current;
      let idx = n.tabs.indexOf(targetTab);
      if (idx < 0) idx = n.tabs.findIndex((t) => isTermTab(t) && typeof t.win !== 'number');
      if (idx < 0) return; // 탭이 사라짐(닫힘/이동) — 고아 터미널은 리컨실러가 회수
      // ★ 스프레드로 **기존 탭 필드를 보존**한다(PC `pane.js:1006` 은 `tab.win = r.index` 로 제자리
      //  갱신이라 원래부터 보존형이었다 — 여기만 객체를 통째로 갈아치우던 비대칭이었다).
      //  통째 교체는 cmd/mode/chatDraft/kind/tid 를 조용히 날린다: 특히 idx 폴백(위 findIndex)이
      //  targetTab 이 아닌 다른 미확정 탭을 집으면 그 탭의 모드·초안까지 사라진다.
      //  fresh 는 여기서 소임을 다하므로(= 입양 금지 표식) 명시적으로 지운다.
      // launchAgent 도 fresh 와 같은 규율로 여기서 소비하고 지운다 — 영속 레이아웃에 남으면
      //  앱을 켤 때마다 에이전트가 저절로 실행된다(PC `pane.js:_ensureWin` 과 같은 지점·같은 이유).
      const wantAgent = (n.tabs[idx] as TerminalTab | undefined)?.launchAgent || targetTab.launchAgent;
      // launchArgs(채팅 → 터미널 이어가기의 `--resume <id>`)도 같은 규율 — launchAgent 와 같이 쓰고 같이 지운다.
      const wantArgs = (n.tabs[idx] as TerminalTab | undefined)?.launchArgs || targetTab.launchArgs;
      const tabs = n.tabs.map((t, i) => (i === idx ? { ...t, win, title: name || t.title, fresh: undefined, launchAgent: undefined, launchArgs: undefined } : t));
      c.onTabsChange(n.id, tabs, n.active);
      if (wantAgent) {
        // 명령 타이핑과 **셸 준비 대기는 데몬이 판정**한다(새 zsh 가 사용자 rc 를 다 읽기 전에 키를
        //  보내면 씹힌다). 실패는 조용히 넘긴다 — 터미널 자체는 정상이라 사용자가 직접 칠 수 있다.
        void daemonService.launchAgent(cwd, win, wantAgent, host, wantArgs).catch(() => {});
      }
    };
    (async () => {
      try {
        const claimed = (targetTab.fresh && retryRef.current === 0) ? null : await cb.claimPoolWin();
        const r = claimed || await daemonService.newTerminal(cwd, node.id, host);
        retryRef.current = 0;
        applyWin(r.index, r.name || '');
      } catch (_) {
        // 'new' 고착은 리컨실러(pending 스킵)까지 멈추므로 방치 금지 — 재시도 소진 시 탭 회수.
        //  과거의 win=0 폴백은 전용 세션 모델에선 어떤 목록에도 없는 유령 win 이라
        //  리컨실러 탭 제거의 씨앗일 뿐이다(창0 자가치유 생성은 재설계 때 폐지됨).
        retryRef.current += 1;
        if (retryRef.current <= 3) {
          setTimeout(() => setRetryTick((n) => n + 1), 2500);
        } else {
          retryRef.current = 0;
          const { node: n, cb: c } = latestRef.current;
          let idx = n.tabs.indexOf(targetTab);
          if (idx < 0) idx = n.tabs.findIndex((t) => isTermTab(t) && typeof t.win !== 'number');
          if (idx >= 0) {
            const tabs = n.tabs.filter((_, i) => i !== idx);
            c.onTabsChange(n.id, tabs, Math.max(0, Math.min(n.active, tabs.length - 1)));
          }
        }
      } finally { ensuringRef.current = false; }
    })();
  }, [node.active, node.tabs, cwd, node.id, cb, retryTick]);

  // 터미널 재시도 — 실패 화면 두 곳이 공유한다(카운터·토큰·상태를 함께 리셋해야 다시 열린다).
  const retryTerminal = useCallback(() => {
    deadCyclesRef.current = 0;
    startedRef.current = false;
    setReconnFailed(false);
    setIncompatNotice('');
    setWsUrl(null);
    setRetryTick((n) => n + 1);
  }, []);
  // 앱이 낮은 쪽일 때의 갱신 경로. PC 가 낮은 쪽이면 PC 에서 업데이트해야 하므로 안내문이 그걸 말해준다.
  const openStoreForUpdate = useCallback(() => { appUpdate.openStore(); }, []);

  // 2) win 이 확정된 뒤 스트림을 딱 한 번 연다. startTerminal 에 win 을 넘겨 데몬이 attach 와 동시에
  //    그 window 로 select → 여러 pane 이 같은 터미널을 보는 문제를 원천 차단(PC ptyOpen(win) 미러).
  //    실패(타임아웃 포함) 시 백오프 재시도 — 일시 오류로 pane 이 에러/로딩에 고착되지 않게.
  const startRetryRef = useRef(0);
  useEffect(() => {
    if (startedRef.current) return;
    if (typeof activeWin !== 'number') return;
    startedRef.current = true;
    (async () => {
      try {
        const token = await daemonService.startTerminal(cwd, node.id, activeWin, host);
        // 리렌더로 effect 가 재구독돼도 결과는 반드시 반영 — 폐기하면 startedRef=true 인 채
        //  아무도 재시도하지 않아 스피너가 고착된다(언마운트 후 setState 는 no-op 이라 무해).
        setWsUrl(daemonService.buildTerminalWsUrl(token)); setErr(null); setReconnFailed(false); startRetryRef.current = 0;
      } catch (e) {
        setErr(String(e));
        startedRef.current = false;
        startRetryRef.current += 1;
        const delay = Math.min(2500 * startRetryRef.current, 15000);
        setTimeout(() => setRetryTick((n) => n + 1), delay);
      }
    })();
  }, [activeWin, cwd, node.id, retryTick]);

  // 3) 활성 탭이 바뀌면 이 pane 의 **스트림이 볼 터미널**을 바꾼다(데몬이 정본을 스왑하고 스냅샷을
  //    다시 보낸다 — 스트림은 안 끊긴다). 크기 주장은 여기 없다: v3 는 소유자 1명이고 가져오기는
  //    알약("내 크기로 맞추기")뿐이다. 예전엔 포커스·터치마다 claim 을 실어 보냈는데, 그게 놀고 있는
  //    기기가 사용 중 기기의 창 크기를 뺏어 프롬프트가 쌓이던 근원이었다(2026-09-06 인자째 제거).
  useEffect(() => {
    if (!wsUrl || typeof activeWin !== 'number') return;
    daemonService.selectTerminal(cwd, activeWin, node.id, host).catch(() => { /* noop */ });
  }, [activeWin, wsUrl, cwd, node.id, host]);

  const switchTab = useCallback((i: number) => {
    if (i === node.active) return;
    cb.onTabsChange(node.id, node.tabs, i);
    // 탭 클릭은 effect3 보다 먼저 데몬에 알린다 — 상태 반영을 기다리지 않고 스왑을 시작해 체감이 빠르다.
    const t = node.tabs[i];
    if (isTermTab(t) && typeof t?.win === 'number') {
      daemonService.selectTerminal(cwd, t.win, node.id, host).catch(() => { /* noop */ });
    }
  }, [node, cb, cwd, host]);

  const closeTab = useCallback((i: number) => {
    const tab = node.tabs[i];
    // 터미널 탭 = 풀에서 완전 삭제(전 기기 공통). IDE/프리뷰 탭 = 이 기기 뷰만 닫힘.
    //  RPC 응답을 기다리지 않고 UI 먼저 갱신(낙관적) — 실패 시 리컨실러가 풀 기준 복원.
    if (isTermTab(tab) && typeof tab?.win === 'number') daemonService.closeTerminal(cwd, tab.win, host).catch(() => { /* noop */ });
    const tabs = node.tabs.filter((_, k) => k !== i);
    if (!tabs.length) { cb.onClosePane(node.id); return; }
    const active = node.active >= tabs.length ? tabs.length - 1 : node.active;
    cb.onTabsChange(node.id, tabs, active);
  }, [node, cwd, cb, host]);

  // 혼합 탭 상태 영속(IDE openPath / 프리뷰 url) — tid 키로 최신 탭을 찾아 패치.
  const patchTabByKey = useCallback((key: string, patch: Partial<TerminalTab>) => {
    const { node: n, cb: c } = latestRef.current;
    const idx = n.tabs.findIndex((t) => !isTermTab(t) && keyOf(t) === key);
    if (idx < 0) return;
    const tabs = n.tabs.map((t, i) => (i === idx ? { ...t, ...patch } : t));
    c.onTabsChange(n.id, tabs, n.active);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // pane 크기 변동(분할/회전) 시 xterm 재맞춤 — RN WebView 는 DOM resize 이벤트를 안 쏘므로
  //  onLayout 에서 fit() 을 직접 호출해야 셀 격자가 pane 을 꽉 채운다(안 하면 아래 여백/잘림 발생).
  const fitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // ★ Chat 모드에서는 fit() 을 절대 호출하지 않는다(최고 위험 회귀 지점).
  //   컴포저 키보드가 뜨면 셸이 useKeyAssistInset 만큼 줄어 pane 높이가 바뀌는데, 그때마다 fit →
  //   {type:'resize'} → tmux resize-window 가 나가면 "채팅 타이핑마다 터미널 리사이즈"가 된다
  //   (프롬프트 무한누적 사고 계열). TUI 로 돌아올 때 1회만 맞춘다(아래 effect).
  const chatModeRef = useRef(chatMode); chatModeRef.current = chatMode;
  const onBodyLayout = useCallback(() => {
    if (chatModeRef.current) return;
    if (fitTimer.current) clearTimeout(fitTimer.current);
    fitTimer.current = setTimeout(() => termRef.current?.fit(), 60);
  }, []);
  // TUI 복귀 시 1회 재맞춤 — chat 모드 동안 창 크기/회전이 바뀌었을 수 있다. claim 은 하지 않는다
  //  (자동 경로에서 크기를 주장하면 다른 기기가 쓰는 창의 크기를 뺏는다).
  useEffect(() => {
    if (chatMode || !wsUrl) return;
    const t = setTimeout(() => termRef.current?.fit(), 80);
    return () => clearTimeout(t);
  }, [chatMode, wsUrl]);

  // 모드 전환 — 탭에 mode 를 써서 기기 로컬로 영속(레이아웃 영속 경로에 자동 포함).
  //  iOS 함정: 네이티브 포커스만 빠지고 DOM blur 가 안 와 이후 JS focus 가 no-op 이 되던 사고 →
  //  TUI→Chat 전환 시 터미널에 blur 를 **선주입**한다(__term_blur). 역방향은 focused effect 가 focus 한다.
  const setTabMode = useCallback((next: 'tui' | 'chat') => {
    const { node: n, cb: c } = latestRef.current;
    const i = n.active;
    const t = n.tabs[i];
    if (!t || !isTermTab(t)) return;
    if (next === 'chat') {
      termRef.current?.blur();
      // releaseKeyTarget(≠blurKeyTarget) — 특수키 패널이 열린 채 전환하면 blurKeyTarget 은 패널 모드
      //  가드 때문에 no-op 이 되어 타깃이 터미널로 남는다. 그 상태에서 패널 키를 누르면 가려진 터미널의
      //  pty 로 바이트가 나간다("Chat 모드 바이트 유출 0" 불변식). 타깃이 사라지는 전환이므로 강제 해제한다.
      releaseKeyTarget(kaId);
    }
    const tabs = n.tabs.map((x, k) => (k === i ? { ...x, mode: next } : x));
    c.onTabsChange(n.id, tabs, i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kaId]);

  // 상주 중인 비활성 ChatBody가 초안을 flush해도 자기 win의 탭만 갱신한다.
  const setChatDraftByWin = useCallback((win: number, d: string) => {
    const { node: n, cb: c } = latestRef.current;
    const i = n.tabs.findIndex((t) => isTermTab(t) && t.win === win);
    if (i < 0) return;
    const v = d.length > 4096 ? d.slice(0, 4096) : d;
    if ((n.tabs[i].chatDraft || '') === v) return;
    c.onTabsChange(n.id, n.tabs.map((t, k) => (k === i ? { ...t, chatDraft: v } : t)), n.active);
  }, []);
  const exitChatByWin = useCallback((win: number) => {
    const { node: n, cb: c } = latestRef.current;
    const i = n.tabs.findIndex((t) => isTermTab(t) && t.win === win);
    if (i < 0) return;
    c.onTabsChange(n.id, n.tabs.map((t, k) => (k === i ? { ...t, mode: 'tui' as const } : t)), n.active);
  }, []);


  // 혼합 탭 IDE 의 탐색기 토글 — 이제 pane 헤더가 아니라 IDE 파일 탭 바 우측 버튼(IdeBody)이 호출한다
  //  (IDE 가 혼합 탭으로 들어가도 항상 보이게). 탭 키(k)별 상태 flip + 기기 로컬 설정 유지.
  const toggleIdeTree = useCallback((k: string) => {
    collapseKeyAssist(); // 탐색기 토글 = 키보드/특수키 패널 내림
    setIdeTree((cur) => {
      const next = !(cur[k] ?? ideTreeDefault);
      void setIdeTreeVisible(next);
      return { ...cur, [k]: next };
    });
  }, [ideTreeDefault]);

  return (
    <>
      <PaneHeader
        node={node} focused={focused} onTabPress={switchTab} onTabClose={closeTab} cb={cb}
        host={host ?? null} cwd={cwd}
      />
      {/* WebView 를 Pressable 로 감싸면 iOS 에서 터치가 가로채져 xterm textarea 가 포커스를 못 받아
          키보드 입력이 안 됨(라이브미러 무입력 버그). 포커스는 WebView 의 onFocusChange 로만 처리. */}
      {/* 알림 테두리 — 탭바 아래 "본문 영역"에만(사용자 요구). 읽음(터치) 시 바로 안 사라지고
          두 번 깜빡이고 사라짐(cmux 식) — 절대배치 오버레이 + opacity 애니메이션(레이아웃 안 밀림). */}
      {findOpen && activeIsTerm && !chatMode ? <TermSearchBar term={termRef as React.RefObject<TerminalHandle>} result={findRes} onClose={() => { setFindOpen(false); setFindRes(null); }} /> : null}
      <View style={{ flex: 1 }} onLayout={onBodyLayout}>
        {/* 탭 본문 전환은 절대배치 + opacity 토글 — display:none/flex:0 은 다시 보일 때 웹뷰
            리사이즈→xterm/CM 재맞춤이 돌아 전환이 느렸다. 숨겨도 레이아웃을 유지하면 즉시 뜬다. */}
        {/* 터미널 콘텐츠 — term 탭이 있을 때만. 비활성(IDE/프리뷰 탭 표시 중)엔 투명화(스트림 유지). */}
        <View
          pointerEvents={activeIsTerm && !chatMode ? 'auto' : 'none'}
          // opacity:0 숨김 금지 — iOS 가 투명 WKWebView 를 잠재워 재표시 후 터치 이벤트가 죽는다
          //  (IdeBody 파일 탭과 동일 근원). 불투명 겹침 + zIndex 로만 전환.
          // ★ Chat 모드에서도 **언마운트하지 않는다**: 언마운트하면 스트림이 끊기고 재연결
          //   하드캡(RECONNECT_MAX) 경로가 죽어 복귀 시 수 초 공백 + 고아 터미널이 남는다(§5.3).
          //   가리기만 하고(zIndex 0) pointerEvents 를 none 으로 두어 pty 로 바이트가 새지 않게 한다.
          style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: activeIsTerm && !chatMode ? 1 : 0, elevation: activeIsTerm && !chatMode ? 1 : 0 }}
        >
        {!hasTerm ? null : incompatNotice ? (
          // 버전 불일치 — 재시도로는 절대 안 열린다. "PC 가 켜져 있는지" 같은 엉뚱한 안내 대신
          //  실제 사유와 업데이트 경로를 준다(2026-09-07 사용자 보고: 빨간 안내문만 반복되다가
          //  전원 문제인 것처럼 안내됐다).
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }}>
            <Text style={{ color: C.text2, fontSize: v2.font.size.small, textAlign: 'center', lineHeight: 20 }}>
              {i18n.t('앱과 PC 버전이 맞지 않아 터미널을 열 수 없어요.')}{'\n'}{i18n.t('둘 중 더 낮은 쪽을 업데이트하면 열립니다.')}
            </Text>
            {/* 상대가 보낸 원문 — 어느 쪽이 낮은지는 이 문구가 말해준다. */}
            <Text style={{ color: C.textDim, fontSize: 12, textAlign: 'center', lineHeight: 18 }} numberOfLines={3}>{incompatNotice}</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button variant="primary" size="sm" label={i18n.t('앱 업데이트')} onPress={openStoreForUpdate} />
              <Button variant="secondary" size="sm" label={i18n.t('다시 열기')} onPress={retryTerminal} />
            </View>
          </View>
        ) : reconnFailed ? (
          // 하드캡 도달 — 무한 재시도 대신 명시적 재연결 UI(원인 불문 무한루프 차단의 최종 방어선).
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 }}>
            <Text style={{ color: C.text2, fontSize: v2.font.size.small, textAlign: 'center', lineHeight: 20 }}>
              {i18n.t('터미널에 다시 연결하지 못했어요.')}{'\n'}{i18n.t('PC(호스트)가 켜져 있는지 확인한 뒤 다시 시도해 주세요.')}
            </Text>
            {/* ★ 채움 버튼 라벨 색은 배경 토큰의 짝(C.base) — 공용 Button primary 가 보장한다
                (옛 '#fff' 라벨이 다크 테마에서 안 보이던 버그, 2026-09-07 사용자 보고). */}
            <Button variant="primary" size="sm" label={i18n.t('다시 열기')} onPress={retryTerminal} />
          </View>
        ) : err ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 }}>
            <Text style={{ color: C.error, fontSize: v2.font.size.caption, textAlign: 'center' }}>{i18n.t('터미널 연결 실패')}{'\n'}{err}</Text>
          </View>
        ) : (
          // wsUrl 없어도 즉시 마운트(2026-08-15 성능 라운드) — WebView 부팅(xterm 로드, 수백 ms)과
          //  토큰 발급 REST 가 **병렬**로 돈다. 연결은 준비되는 대로 __term_connect 주입.
          <TerminalWebView
            ref={termRef}
            wsUrl={wsUrl}
            onOpenLink={(u) => {
              const f = /^file:\/\/(?:localhost)?\/(?:Users|home)\/[^/]+\/([^?#]*)/i.exec(u);
              if (f) cb.onOpenFileInIde?.(decodeURIComponent(f[1]));
              else cb.onOpenLink?.(u);
            }}
            onFind={setFindRes}
            onOpenPath={(raw) => {
              const pth = raw.replace(/:\d+(:\d+)?$/, '');
              const homeM = /^\/(?:Users|home)\/[^/]+\/(.*)$/.exec(pth);
              if (homeM) cb.onOpenFileInIde?.(homeM[1]);
              else if (pth.startsWith('~/')) cb.onOpenFileInIde?.(pth.slice(2));
              else if (!pth.startsWith('/')) {
                // 상대 경로는 이 워크스페이스 폴더 기준. ../ 는 접고, 폴더 밖으로 나가면 열지 않는다.
                const parts: string[] = cwd.split('/').filter(Boolean); let ok = true;
                for (const x of pth.split('/')) { if (!x || x === '.') continue; if (x === '..') { if (!parts.length) ok = false; parts.pop(); } else parts.push(x); }
                if (ok) cb.onOpenFileInIde?.(parts.join('/'));
              }
            }}
            // 입력 포커스 시 select 재발행 — 데몬의 pane→터미널 기억(paneCurrent)을 최신으로 둔다
            //  (재접속이 이 기억으로 이어진다). 크기는 건드리지 않는다 — 가져오기는 알약뿐이다.
            onFocusChange={(f) => {
              if (!f) { blurKeyTarget(kaId); return; }
              setKeyTarget(kaTarget);
              cb.onFocus(node.id);
              const w = node.tabs[node.active]?.win;
              if (typeof w === 'number') daemonService.selectTerminal(cwd, w, node.id, host).catch(() => { /* noop */ });
            }}
            // 실물키보드 패널 모디파이어 조합(Ctrl+글자)이 실제 실행됨 → once 해제
            onVmodConsume={consumeKeyMods}
            // ⌘ 조합이 앱 단축키 표에 걸려 있으면 셸로 안 가고 여기로 온다(Ctrl·Alt 는 안 온다).
            onAppKey={cb.onAppKey}
            // 내부 터치 — 이미 포커스된 터미널은 focus 이벤트가 다시 안 뜨므로, 터치 자체(웹뷰가
            //  1.2s 스로틀)로도 같은 기억 갱신 + 알림 읽음 처리를 한다. 포그라운드일 때만.
            onInteract={() => {
              if (AppState.currentState !== 'active') return;
              cb.onFocus(node.id);
              const w = node.tabs[node.active]?.win;
              if (typeof w === 'number') {
                daemonService.selectTerminal(cwd, w, node.id, host).catch(() => { /* noop */ });
                // 사용자가 실제로 이 터미널을 터치 = 알림 읽음(하이라이트 해제).
                cb.onTerminalRead(node.id, w);
              }
            }}
            // 크기 소유자 — 알약은 여기(네이티브)서 그린다. PC 도 터미널 DOM 밖에 두는 것과 한 벌이고,
            //  앱 테마를 그대로 쓴다.
            onOwner={setOwnerView}
            onNotify={(t, b) => {
              // 알림 발생 시점의 활성 터미널 탭 win 을 함께 — 서버 알림의 pane(cwd,win) 스코프 귀속용.
              const w = node.tabs[node.active]?.win;
              cb.onNotify(node.id, typeof w === 'number' ? w : null, t, b);
            }}
            // (재)접속 성공 시 view/크기 재보정 — 서버가 재시작됐으면 attach 가 폴백 창을 비추는데,
            //  select 를 다시 쏴야 데몬이 실제 표시 창을 이 pane 클라이언트 크기로 resize 한다
            //  (웹뷰는 onopen 에서 resize 를 먼저 보내므로 이 시점 클라이언트 크기는 정확).
            //  포그라운드일 때만 — 백그라운드 기기의 재접속이 사용 중 기기의 크기를 뺏지 않게.
            // claim 없음 — 재접속 보정은 뷰/링크만. 재접속마다 크기를 주장하면 여러 기기의
            //  재접속이 서로 크기를 뺏어 프롬프트가 쌓인다. 크기는 사용자가 만질 때(claim) 회수.
            onWsOpen={() => {
              if (AppState.currentState !== 'active') return;
              const w = node.tabs[node.active]?.win;
              if (typeof w === 'number') daemonService.selectTerminal(cwd, w, node.id, host).catch(() => { /* noop */ });
            }}
            // 3초 이상 생존 = 건강한 연결 확정 → 하드캡 카운터 리셋.
            onWsHealthy={() => { deadCyclesRef.current = 0; }}
            // 버전 불일치 — 재접속 루프를 멈추고(웹뷰가 이미 멈춘다) 정확한 사유 화면으로 전환.
            onIncompatible={(notice) => { setIncompatNotice(notice || i18n.t('앱과 PC 버전이 맞지 않아요.')); }}
            // 토큰 사망(즉시실패 3연속 — back 재배포로 토큰 증발/세션 레이스 등) → 새 토큰 재발급.
            //  wsUrl 교체로 웹뷰가 새 URL 로 다시 구워져 죽은 URL 루프(30s 502 스팸)가 끊긴다.
            //  단, 재발급 복구가 연속 RECONNECT_MAX 회 실패하면(건강 신호 0) 무한 시도를 멈추고
            //  명시적 재연결 UI 로 전환 — 어떤 미지의 레이스가 와도 무한루프는 못 나게 하는 최종 방어선.
            onWsDead={() => {
              deadCyclesRef.current += 1;
              if (deadCyclesRef.current >= RECONNECT_MAX) {
                startedRef.current = false;
                setWsUrl(null);
                setReconnFailed(true);
                return;
              }
              startedRef.current = false;
              setWsUrl(null);
              setRetryTick((n) => n + 1);
            }}
          />
        )}
        {/* 크기 소유자 가림막 — 다른 기기 크기로 보이는 터미널을 덮고, 누르면 **격자 크기**를 이 기기로 가져온다. */}
        <TerminalSizeCover
          viewer={!!ownerView?.viewer}
          name={ownerView?.name || ''}
          termKey={typeof activeWin === 'number' ? activeWin : null}
          active={!hidden && !reconnFailed && !err}
          onClaim={() => termRef.current?.claim()}
          onCover={() => termRef.current?.blur()}
        />
        </View>
        {/* IDE/프리뷰 탭 본문 — 활성화된 적 있는 탭은 유지(숨김)해 상태 보존. */}
        {node.tabs.map((t) => {
          if (isTermTab(t)) return null;
          const k = keyOf(t);
          if (!mountedMixed.current.has(k)) return null;
          const isActive = activeTab === t;
          return (
            <View
              key={k}
              pointerEvents={isActive ? 'auto' : 'none'}
              style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: isActive ? 1 : 0, elevation: isActive ? 1 : 0 }}
            >
              {t.kind === 'ide' ? (
                <IdeBody
                  root={cwd}
                  host={host}
                  controlKey={k}
                  treeVisible={false}
                  single
                  paneActive={focused && isActive}
                  initialOpenPath={t.openPath || null}
                  onOpenPathChange={(rel) => patchTabByKey(k, { openPath: rel })}
                  initialLayout={t.ideLayout}
                  onLayoutChange={(l) => patchTabByKey(k, { ideLayout: l })}
                  onAppKey={cb.onAppKey}
                />
              ) : t.kind === 'emulator' ? (
                <EmulatorBody
                  host={host}
                  deviceId={t.deviceId || null}
                  onDeviceChange={(id, name) => patchTabByKey(k, { deviceId: id, metaName: name || '' })}
                  active={isActive && !hidden}
                />
              ) : t.kind === 'chat' ? (
                // ★ 이 분기는 반드시 아래 else(프리뷰) **앞**에 있어야 한다 — 빠지면 채팅 탭이 빈 웹뷰로 뜬다.
                <ChatSurface
                  ws={ws}
                  agent={t.convAgent}
                  convBrand={t.convBrand}
                  threadId={t.threadId || null}
                  title={t.title || ''}
                  draft={t.chatDraft || ''}
                  active={isActive && !hidden}
                  onPatch={(patch) => patchTabByKey(k, patch as Partial<TerminalTab>)}
                  onFocusExisting={(id) => !!cb.onFocusChat?.(id, k)}
                  onOpenFile={(rel) => cb.onOpenFileInIde?.(rel)}
                  onOpenTerminal={cb.onRunInTerminal}
                />
              ) : (
                <PreviewSlot k={k} cwd={cwd} host={host} url={t.url || ''} active={isActive && !hidden} onUrlChange={(u) => patchTabByKey(k, { url: u })} onFocus={() => cb.onFocus(node.id)} />
              )}
            </View>
          );
        })}
        {/* Chat 레이어 — 방문한 탭별 인스턴스를 유지한다. 비활성 탭은 가리고 구독만 중지한다. */}
        {node.tabs.map((tab) => {
          if (!isTermTab(tab) || typeof tab.win !== 'number' || !chatEver.current.has(tab.win)) return null;
          const visible = activeIsTerm && activeWin === tab.win && tabModeOf(tab) === 'chat';
          return (
            <ChatTabLayer
              key={`chat-${tab.win}`}
              tab={tab}
              cwd={cwd}
              host={host}
              wsName={ws.name}
              visible={visible}
              onDraftPersist={setChatDraftByWin}
              onExitChat={exitChatByWin}
              onOpenFile={(rel) => cb.onOpenFileInIde?.(rel)}
            />
          );
        })}
        {/* 터미널 0개 상태 — 자동 생성 금지(닫힘=전 기기 공통 의사), 사용자가 버튼으로 추가. */}
        {node.tabs.length === 0 ? (
          <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 2, elevation: 2, alignItems: 'center', justifyContent: 'center', gap: 14, backgroundColor: C.base }}>
            {/* 꺼진 PC 면 문구를 사실대로 바꾸고 [새 터미널] 을 감춘다 — 눌러도 열릴 수 없는 버튼이다. */}
            <Text style={{ color: C.text2, fontSize: v2.font.size.small, textAlign: 'center', paddingHorizontal: 24, lineHeight: 19 }}>
              {hostOffline
                ? i18n.t('이 PC가 꺼져 있어요 · 켜면 여기에 터미널이 나타나요')
                : i18n.t('열린 터미널이 없습니다')}
            </Text>
            {hostOffline ? null : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Button
                  onPress={() => cb.onEmptyAddTerminal?.(node.id)}
                  accessibilityLabel={i18n.t('새 터미널')}
                  label={i18n.t('새 터미널')} size="sm"
                  icon={<TerminalWindow size={16} color={buttonLabelColor('secondary')} />}
                />
                {/* 새 채팅 — 채팅을 쓸 수 없는 조합(서버 킬스위치·구버전)이면 콜백이 오지 않는다. */}
                {cb.onEmptyAddChat ? (
                  <Button
                    onPress={() => cb.onEmptyAddChat?.(node.id)}
                    accessibilityLabel={i18n.t('새 채팅')}
                    label={i18n.t('새 채팅')} size="sm"
                    icon={<ChatCircle size={16} color={buttonLabelColor('secondary')} />}
                  />
                ) : null}
              </View>
            )}
          </View>
        ) : null}
        {/* ★ TUI 모드에는 질문 도크를 띄우지 않는다(사용자 확정 2026-07-28) — 터미널 화면 자체가 이미
            그 질문을 그리고 있고, 위에 카드를 겹치면 같은 질문이 두 개로 보인다. 원격 응답이 필요하면
            채팅으로 바꾸거나(토글) 탭의 점 → 알림에서 답한다. */}
        {/* TUI ↔ Chat 토글 — 본문 우측 상단 고정(사용자 확정 요구). 알림 오버레이(zIndex 50) 아래,
            콘텐츠 위(zIndex 30). 에이전트가 붙은 터미널 탭에서만 표시(혼합탭에선 숨김). */}
        {showToggle ? (
          <ModeToggle mode={chatMode ? 'chat' : 'tui'} onToggle={() => setTabMode(chatMode ? 'tui' : 'chat')} />
        ) : null}
        {showAdopt ? <ModeToggle mode="tui" onToggle={() => { void adoptToChat(); }} /> : null}
        {/* 알림 하이라이트 오버레이(맨 위) — showNotif 동안만, opacity 는 깜빡임 애니메이션 */}
        {showNotif ? (
          // 알림 테두리 = warn 헤어라인(주의 신호 — 액센트 아님, 설계 §0.5). 두 번 깜빡임은 위 시퀀스 그대로.
          <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, borderWidth: 1, borderColor: C.warn, borderRadius: v2.radius.sm, opacity: notifAnim, zIndex: 50, elevation: 50 }} />
        ) : null}
      </View>
    </>
  );
}

// 드래그 가능한 탭 — PC 처럼 탭 자체가 드래그 핸들(별도 그립 없음). 탭=이동 없으면 전환, 롱프레스+이동=탭 드래그.
function DraggableTab({ node, i, active, focused, label, kind, favicon, agentBrand, maxW, dragSrc, host, cwd, onTabPress, onTabClose, cb }: {
  node: TerminalLeaf; i: number; active: boolean; focused: boolean; label: string;
  agentBrand?: string;   // 채팅 탭의 에이전트(로고)
  kind: 'term' | 'ide' | 'preview' | 'emulator' | 'chat';
  favicon?: string;
  maxW: number;
  dragSrc: DragSrc | null;
  host: number | null;
  cwd: string;
  onTabPress: (i: number) => void; onTabClose: (i: number) => void; cb: PaneCallbacks;
}) {
  const drag = useDragHandle(node.id, label, i, cb);
  // 탭의 점 = "이 탭이 나를 부른다" **하나의 신호**. 두 가지를 합친다:
  //  · 대기 중인 승인/질문(카드는 그 탭을 열었을 때만 뜬다)
  //  · 미읽음 알림(본문 테두리는 보이는 탭만 그리므로, 가려진 탭은 여기서만 드러난다)
  //  둘을 다른 점으로 나누면 탭마다 점이 두 개가 되고, 사용자가 할 행동은 어차피 "그 탭을 연다" 하나다.
  const tabWin = isTermTab(node.tabs[i]) && typeof node.tabs[i]?.win === 'number' ? (node.tabs[i].win as number) : null;
  const waiting = usePaneApprovals(cwd, tabWin).some((a) => !a.expired);
  const { notifications: notifRows } = useWorkspaceShell();
  const unread = !!cwd && tabWin != null
    && notifRows.some((n) => !n.read && n.cwd === cwd && n.win === tabWin);
  // 채팅 탭 — 그 대화의 미읽음 알림(승인·질문 요청, 작업 완료). 터미널 탭과 같은 점 하나로 부른다.
  const chatThread = node.tabs[i]?.kind === 'chat' ? (node.tabs[i].threadId || null) : null;
  const chatUnread = !!chatThread && notifRows.some((n) => !n.read && n.threadId === chatThread);
  const attention = waiting || unread || chatUnread;
  // 오케스트레이션 역할(orchestration-design.md §5) — 이 터미널이 묶음의 워커/코디네이터이면 탭에 작은 표식을 단다.
  //  워커 = 점, 코디네이터 = 마름모. 기본은 무채색 테두리이고 색은 상태 신호(warn·error)에만 쓴다.
  //  2026-10-07: 사이드바 에이전트 행과 **같은 표식·같은 제목**을 쓴다(워커뿐 아니라 그 탭의 에이전트 전부 — 채팅 탭 포함).
  const orchRole = useSyncExternalStore(subscribeOrch, () => {
    const t0 = node.tabs[i];
    const r = tabSession(host, cwd, tabWin != null ? { tid: tabWin } : (t0?.kind === 'chat' && t0.threadId ? { threadId: String(t0.threadId) } : {}));
    return r ? `${r.glyph}|${r.worker ? 'w' : 's'}|${r.title}` : '';
  });
  const orchGlyph = orchRole ? orchRole.split('|')[0] : '';
  const orchTitle = orchRole ? orchRole.split('|').slice(2).join('|') : '';
  // 탭 좌측 로고 — 붙어 있는 에이전트 이름. push 가 가장 정확하므로(데몬이 정규화한 이름) 구독하고,
  //  없으면 목록 신호(cmd/title)로 내려간다. 반환값이 문자열|null(원시값)이라 identity 가 흔들리지 않는다.
  //  ★ resolveDisplayBrand(2026-12-11): 로컬 모델 실행(신정 claude)은 와이어 brand 가 모델 회사 로고를
  //   교정한다. 실행 신정(대화 로그 포맷)은 아래 ChatTabLayer 의 resolveAgentBrand 가 그대로 담당 — 갈라 금지.
  const tabForBrand = node.tabs[i];
  const brand = useSyncExternalStore(subscribeAgentState, () => resolveDisplayBrand({
    push: agentSnapOf(host, cwd, isTermTab(tabForBrand) && typeof tabForBrand.win === 'number' ? tabForBrand.win : null),
    tab: agentSigOf(tabForBrand),
  }));
  // 드래그 중인 원본 탭은 흐리게 — "이 자리는 비워질 것"을 표현(예상 위치와 결과 일치감).
  const isDragSrc = !!dragSrc && dragSrc.paneId === node.id && dragSrc.tabIndex === i;
  // 닫기(×) 실수 방지(모바일) — 평소엔 × 숨김. 탭을 누르면 2.5초만 노출, 그 사이 ×를 한 번 더
  //  눌러야 닫힌다. 숨김 상태의 ×는 pointerEvents:none 이라 그 자리를 눌러도 탭 활성화로만 처리된다.
  const [showClose, setShowClose] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const revealClose = useCallback(() => {
    setShowClose(true);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setShowClose(false), 2500);
  }, []);
  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);
  // 탭 rect 등록 — 탭바 드롭(순서 재배치 인서트 라인) 히트테스트용. 드래그 시작 시 measureAll 로 재측정.
  const tabRef = useRef<View>(null);
  const measure = useCallback(() => {
    tabRef.current?.measure((_x, _y, w, h, px, py) => { if (w && h) setTabRect(node.id, i, { x: px, y: py, w, h }); });
  }, [node.id, i]);
  useEffect(() => {
    registerMeasurer(`${node.id}#${i}`, measure);
    return () => { unregisterMeasurer(`${node.id}#${i}`); removeTabRect(node.id, i); };
  }, [node.id, i, measure]);
  // 활성 = base 채움(본문과 이어짐) · 상단선 없음(설계 §0.5). 글자 text 는 "포커스 pane 의 활성 탭" 하나만
  //  — 여러 pane 중 어디가 포커스인지를 색 대신 명암으로 말한다(PC 와 같은 규칙).
  const hot = active && focused;
  // 눌림 워시(iOS) — PressableRow 와 같은 문법(누르면 즉시 pressed, 놓으면 150ms 페이드). Android 는 ripple.
  const wash = useRef(new Animated.Value(0)).current;
  return (
    <View ref={tabRef} onLayout={measure} {...drag.panHandlers} onTouchEnd={drag.onTouchEnd} onTouchCancel={drag.onTouchEnd}
      style={{ flexShrink: 0, maxWidth: maxW, opacity: isDragSrc ? 0.35 : 1 }}>
      {/* 탭을 누르면 그 pane 을 포커스(초록 상단선 이동) + 탭 전환 — PC 처럼 탭 클릭이 곧 pane 포커스. */}
      <Pressable
        onPressIn={() => { if (IOS) Animated.timing(wash, { toValue: 1, duration: 40, useNativeDriver: true }).start(); }}
        onPressOut={() => { if (IOS) Animated.timing(wash, { toValue: 0, duration: 150, useNativeDriver: true }).start(); }}
        android_ripple={IOS ? undefined : { color: C.pressed, borderless: false, foreground: true }}
        onPress={() => {
          cb.onFocus(node.id); onTabPress(i);
          revealClose(); // 탭 누르면 × 를 잠시 노출(실수 닫기 방지)
          // 탭 클릭 = 그 터미널을 직접 열어봄 → 알림 읽음.
          const t = node.tabs[i];
          if (isTermTab(t) && typeof t?.win === 'number') cb.onTerminalRead(node.id, t.win);
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 6, height: PANE_HEAD_H, overflow: 'hidden', backgroundColor: active ? C.base : 'transparent' }}>
        {IOS ? <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: C.pressed, opacity: wash }} /> : null}
        {kind === 'ide' ? (
          <FileTypeIcon name={String((node.tabs[i] as any)?.openPath || '')} size={14} />
        ) : kind === 'emulator' ? (
          <DeviceMobile size={13} color={active ? C.text2 : C.textDim} />
        ) : kind === 'chat' ? (
          // 채팅 탭 = 그 대화의 에이전트 로고(Claude·Codex…). 로고가 없는 에이전트면 말풍선.
          (agentBrand && AGENT_LOGO_BRANDS.has(agentBrand))
            ? <AgentLogo brand={agentBrand} size={13} />
            : <ChatCircle size={13} color={active ? C.text2 : C.textDim} />
        ) : kind === 'preview' ? (
          <TabFavicon uri={favicon} active={active} />
        ) : (
          // 에이전트를 특정할 수 있으면 그 로고, 모르면 터미널 글리프(추측 금지 — PC pane.js 와 같은 규칙).
          //  ⚠ `<AgentLogo/> || <TerminalWindow/>` 로 쓰면 안 된다 — JSX 요소는 항상 truthy 라
          //   AgentLogo 가 null 을 렌더하는 '모름' 케이스에서 **아이콘이 아예 사라진다**(폴백 도달 불가).
          brand ? (
            <AgentLogo brand={brand} />
          ) : (
            <TerminalWindow size={13} color={active ? C.text2 : C.textDim} />
          )
        )}
        <Text style={{ color: hot ? C.text : C.text2, fontSize: v2.font.size.caption, fontWeight: '500', flexShrink: 1 }} numberOfLines={1}>{orchTitle || label}</Text>
        {/* 부름 표시 — 상태 신호라 유일하게 색을 쓴다(포인트 컬러 제거 라운드의 예외). 숫자는 안 쓴다.
            활성 탭에는 안 찍는다 — 그 탭은 지금 보이고 있어서 본문(테두리·도크)이 이미 말하고 있다. */}
        {orchGlyph ? (
          <View accessibilityLabel={orchRole.split('|')[1] === 'w' ? ORCH_TAB_TX.worker : ORCH_TAB_TX.coordinator}><AgentGlyph glyph={orchGlyph} size={12} /></View>
        ) : null}
        {attention && !active ? (
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.warn }} />
        ) : null}
        {/* × 는 탭을 누른 뒤 잠시만 노출(showClose). 숨김 시 pointerEvents:none 으로 오탭 무시 →
            그 자리를 눌러도 부모 탭 Pressable 이 받아 탭 활성화만 됨(실수로 안 닫힘). */}
        <View pointerEvents={showClose ? 'auto' : 'none'} style={{ opacity: showClose ? 1 : 0 }}>
          <TabCloseBtn onPress={() => onTabClose(i)} />
        </View>
      </Pressable>
    </View>
  );
}

// ── 헤더(탭 + 컨트롤) — PC pane.js 미러: 그립 없음, 오른쪽 [새터미널·splitRight·splitDown·IDE·프리뷰]. 닫기는 탭 x. ──
function PaneHeader({
  node, focused, onTabPress, onTabClose, cb, ideTreeToggle, host, cwd,
}: {
  node: TerminalLeaf;
  focused: boolean;
  // 탭 좌측 에이전트 마크 판정용 좌표 — pane 본문의 토글 판정과 **같은 재료**를 써야 한다
  //  (신호 출처가 갈라지면 아이콘과 토글이 서로 다른 사실을 주장한다).
  host: number | null;
  cwd: string;
  onTabPress: (i: number) => void;
  onTabClose: (i: number) => void;
  cb: PaneCallbacks;
  // 활성 탭이 IDE 일 때 탐색기 토글(혼합 탭 전용 — PC pane 헤더의 IDE 토글 미러).
  ideTreeToggle?: { open: boolean; onPress: () => void } | null;
}) {
  // 프리뷰 탭 메타(제목/파비콘) 변경 시 리렌더 — cmux 처럼 탭이 열린 페이지를 표현.
  usePreviewMetaVersion();
  // 탭 최대폭 = 화면 폭 비례(회전하면 따라 변함) — 넘치면 탭바가 가로 스크롤.
  const { width: winW } = useWindowDimensions();
  const tabMaxW = Math.max(96, Math.min(220, Math.round(winW * 0.26)));
  // 스크롤 vs 롱프레스 드래그 공존: 픽업은 220ms 정지 후 성립(빠른 스와이프=스크롤로 넘어가고
  //  픽업 타이머는 취소됨), 픽업 성립 순간 dragSrc 가 세팅돼 scrollEnabled 를 끈다.
  //  네이티브 스크롤이 터치를 가로채면 탭의 onTouchCancel 이 타이머를 정리한다(유령 드래그 방지).
  const dragSrc = useDragSrc();
  // 드래그 중 끝단 자동 스크롤용 — 스크롤러 등록(오프셋/범위는 ref, scrollBy 는 클램프 이동).
  const svRef = useRef<ScrollView>(null);
  const scrollXRef = useRef(0);
  const contentWRef = useRef(0);
  const viewWRef = useRef(0);
  useEffect(() => {
    registerTabScroller(node.id, {
      scrollBy: (dx: number) => {
        const max = Math.max(0, contentWRef.current - viewWRef.current);
        const nx = Math.max(0, Math.min(max, scrollXRef.current + dx));
        if (Math.abs(nx - scrollXRef.current) < 0.5) return false;
        scrollXRef.current = nx;
        svRef.current?.scrollTo({ x: nx, animated: false });
        return true;
      },
      // ★ setNativeProps 로 즉시 — scrollEnabled prop 은 드래그 종료 렌더에서 다시 맞춰진다.
      lock: (on: boolean) => { (svRef.current as any)?.setNativeProps?.({ scrollEnabled: !on }); },
    });
    return () => unregisterTabScroller(node.id);
  }, [node.id]);
  return (
    // 32 높이 · surface · 하단 헤어라인(설계 §0.8). 헤어라인은 절대 배치 형제 — 활성 탭(base 채움)이
    //  그 위를 덮어 본문과 한 면으로 이어진다(탭 사이 구분선 없음).
    <View style={{ flexDirection: 'row', alignItems: 'center', height: PANE_HEAD_H, backgroundColor: C.surface }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, backgroundColor: C.border }} />
      <ScrollView
        ref={svRef}
        horizontal
        style={{ flex: 1 }}
        contentContainerStyle={{ flexDirection: 'row', alignItems: 'stretch' }}
        showsHorizontalScrollIndicator={false}
        scrollEnabled={!dragSrc}
        keyboardShouldPersistTaps="always"
        bounces={false}
        alwaysBounceHorizontal={false}
        overScrollMode="never"
        scrollEventThrottle={32}
        onScroll={(e) => { scrollXRef.current = e.nativeEvent.contentOffset.x; }}
        onContentSizeChange={(w) => { contentWRef.current = w; }}
        onLayout={(e) => { viewWRef.current = e.nativeEvent.layout.width; }}
      >
        {node.tabs.map((t, i) => (
          <DraggableTab key={`${node.id}-${i}`} node={node} i={i} active={i === node.active} focused={focused}
            kind={t.kind && t.kind !== 'term' ? t.kind : 'term'}
            agentBrand={t.kind === 'chat' ? (t.convBrand || t.convAgent || 'claude') : undefined}
            label={t.label ? t.label :
              t.kind === 'ide' ? (String(t.openPath || '').split('/').pop() || i18n.t('파일'))
              : t.kind === 'emulator' ? (t.metaName || i18n.t('모바일 화면'))
              : t.kind === 'chat' ? (t.title || i18n.t('새 채팅'))
              : t.kind === 'preview' ? (previewMeta.get(keyOf(t))?.title || i18n.t('프리뷰'))
              : termTabLabel(t)
            }
            favicon={t.kind === 'preview' ? previewMeta.get(keyOf(t))?.favicon : undefined}
            maxW={tabMaxW} dragSrc={dragSrc} host={host} cwd={cwd}
            onTabPress={onTabPress} onTabClose={onTabClose} cb={cb} />
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4, gap: 1 }}>
        {ideTreeToggle ? (
          <HBtn onPress={ideTreeToggle.onPress} label={i18n.t('파일')}><SidebarSimple size={16} color={C.text2} weight={ideTreeToggle.open ? 'fill' : 'regular'} /></HBtn>
        ) : null}
      </View>
    </View>
  );
}

// pane 헤더 컨트롤 = 공용 IconButton(28 시각 · 44 히트, 설계 §0.8).
function HBtn({ children, onPress, label }: { children: React.ReactNode; onPress: () => void; label: string }) {
  return <IconButton onPress={onPress} accessibilityLabel={label} size={28}>{children}</IconButton>;
}

// pane 탭바 높이(설계 §0.8: 34→32). WorkspaceView HEAD_H(드롭존 판정)와 같은 값.
const PANE_HEAD_H = 32;
const IOS = Platform.OS === 'ios';

// 탭 닫기 ✕ — 시각 16, 히트 28(hitSlop 6). 누름 = opacity(IconButton 문법).
function TabCloseBtn({ onPress }: { onPress: () => void }) {
  return (
    <IconButton onPress={onPress} accessibilityLabel={i18n.t('닫기')} size={16} iconSize={12} icon={X} color={C.textDim} hitSlop={6}
      style={{ borderRadius: v2.radius.xs }} />
  );
}

// ── 프리뷰 본문(cmux식 툴바 + WebView) — 독립 pane 과 혼합 탭이 공용 ──
//  툴바: ‹ › ↻ [주소창] ☀(페이지 다크) 🛠(개발자도구=Chrome DevTools) ↗(외부 브라우저) — PC preview-bar 와 동일 구성.
// html 배경은 filter 로 함께 반전되므로 밝은색(#fff)을 지정해야 결과가 어두워진다.
// 새 프리뷰의 초기 화면(PC 와 같다).
const DEFAULT_PREVIEW_URL = 'https://www.google.com/';
const PREVIEW_DARK_ON = `(function(){var d=document.documentElement;if(document.getElementById('__cpt_dark'))return;var s=document.createElement('style');s.id='__cpt_dark';s.textContent='html{filter:invert(1) hue-rotate(180deg)!important;background:#fff!important}img,video,canvas,iframe,embed,object,svg image{filter:invert(1) hue-rotate(180deg)!important}';(document.head||d).appendChild(s);})();true;`;
const PREVIEW_DARK_OFF = `(function(){var s=document.getElementById('__cpt_dark');if(s)s.remove();})();true;`;
// 페이지 메타(제목/파비콘) 보고 — 로드/SPA 전환 대비 저빈도 반복.
const PREVIEW_META_JS = `(function(){function send(){try{var l=document.querySelector('link[rel~="icon"],link[rel="shortcut icon"],link[rel="apple-touch-icon"]');var f=l&&l.href?l.href:(location.origin+'/favicon.ico');window.ReactNativeWebView.postMessage(JSON.stringify({__cptMeta:1,title:document.title||'',favicon:f}));}catch(e){}}send();setTimeout(send,1200);setInterval(send,4000);})();true;`;
// browser.console 상시 콘솔 후크(와이어 계약 §3) — window.__cptConsole 링버퍼 500개.
//  console.log/info/warn/error 원본 유지 래핑 + window 'error'/'unhandledrejection' 캡처,
//  엔트리 { lv, msg(각 arg 안전 직렬화 2KB 캡, 공백 join), ts, n(증가 시퀀스) }.
//  문서 로드 전(injectedJavaScriptBeforeContentLoaded)에 심어 부팅 로그까지 잡고,
//  injectedJavaScript 에도 넣어(멱등 가드) 플랫폼별 선주입 누락을 보강한다.
const CONSOLE_HOOK_JS = `(function(){
if(window.__cptConsole)return;
var buf=[],seq=0,MAX=500,CAP=2048;
function ser(a){try{if(typeof a==='string')return a.length>CAP?a.slice(0,CAP)+'…':a;if(a instanceof Error)return String(a.stack||a);var s;try{s=JSON.stringify(a);}catch(e){}if(s===undefined)s=String(a);return s.length>CAP?s.slice(0,CAP)+'…':s;}catch(e){return '[unserializable]';}}
function push(lv,args){try{var parts=[];for(var i=0;i<args.length;i++)parts.push(ser(args[i]));buf.push({lv:lv,msg:parts.join(' '),ts:Date.now(),n:++seq});if(buf.length>MAX)buf.splice(0,buf.length-MAX);}catch(e){}}
['log','info','warn','error'].forEach(function(lv){var o=console[lv];console[lv]=function(){push(lv,arguments);try{o&&o.apply(console,arguments);}catch(e){}};});
window.addEventListener('error',function(e){push('error',[e&&e.message?('Uncaught '+e.message+' @'+(e.filename||'')+':'+(e.lineno||0)):('리소스 로드 실패: '+String((e&&e.target&&(e.target.src||e.target.href))||''))]);},true);
window.addEventListener('unhandledrejection',function(e){var r=e&&e.reason;push('error',['Unhandled rejection: '+ser(r&&(r.message||r.stack||r)||r)]);});
window.__cptConsole={dump:function(){return buf.slice();},clear:function(){buf.length=0;}};
})();
// browser.network 상시 네트워크 후크(라운드2 계약 §1) — window.__cptNet 링버퍼 300개.
//  fetch + XMLHttpRequest(open/send) 래핑, 완료 시점 기록(응답 바디는 저장 안 함 — 용량·프라이버시).
//  엔트리 { n(증가 시퀀스), ts(요청 시작), m(메서드 대문자), u(절대화 URL 512자 캡),
//          s(HTTP status, 미도달=0), ms(소요), err?(에러 64자) }.
(function(){
if(window.__cptNet)return;
var nbuf=[],nseq=0,NMAX=300,UCAP=512;
function absU(u){try{return String(new URL(String(u),location.href)).slice(0,UCAP);}catch(e){return String(u).slice(0,UCAP);}}
function npush(en){nbuf.push(en);if(nbuf.length>NMAX)nbuf.splice(0,nbuf.length-NMAX);}
var of=window.fetch;
if(of)window.fetch=function(input,init){
  var m=String((init&&init.method)||(input&&input.method)||'GET').toUpperCase();
  var u=absU(input&&input.url?input.url:input);
  var t0=Date.now();
  return of.apply(this,arguments).then(
    function(res){npush({n:++nseq,ts:t0,m:m,u:u,s:res.status||0,ms:Date.now()-t0});return res;},
    function(err){npush({n:++nseq,ts:t0,m:m,u:u,s:0,ms:Date.now()-t0,err:String(err&&err.message||err).slice(0,64)});throw err;});
};
try{
var XO=XMLHttpRequest.prototype.open,XS=XMLHttpRequest.prototype.send;
XMLHttpRequest.prototype.open=function(m,u){this.__cptN={m:String(m||'GET').toUpperCase(),u:absU(u)};return XO.apply(this,arguments);};
XMLHttpRequest.prototype.send=function(){
  var x=this,i=x.__cptN;
  if(i){var t0=Date.now();x.addEventListener('loadend',function(){
    var en={n:++nseq,ts:t0,m:i.m,u:i.u,s:x.status||0,ms:Date.now()-t0};
    if(!x.status)en.err='network error';
    npush(en);});}
  return XS.apply(this,arguments);
};
}catch(e){}
window.__cptNet={dump:function(){return nbuf.slice();},clear:function(){nbuf.length=0;}};
})();true;`;
// R4: 프리뷰 내부 터치 → 그 pane/탭 포커스. WebView 가 터치를 먹어 분할된 다른 pane 이 포커스인
//  채로 남는 문제 해결 — pointerdown/touchstart 를 캡처해 focus 신호를 RN 으로 올린다(onMessage 에서
//  cb.onFocus). 스크롤/연속 터치로 postMessage 가 쏟아지지 않게 300ms 스로틀. 멱등(문서당 1회 설치).
const PREVIEW_FOCUS_JS = `(function(){
if(window.__cptPvFocus)return;window.__cptPvFocus=1;
var last=0;function ping(){var n=Date.now();if(n-last<300)return;last=n;try{window.ReactNativeWebView.postMessage(JSON.stringify({type:'cpt-preview-focus'}));}catch(e){}}
document.addEventListener('pointerdown',ping,true);
document.addEventListener('touchstart',ping,true);
})();true;`;
// ── Design Mode 픽커(라운드2 계약 §2) — window.__cptPick: 요소 선택 오버레이 + 크롭 도우미 ──
//  start()=1회성 선택 모드(hover 하이라이트+라벨 툴팁, 탭=확정, ESC=취소 — 선택/취소 후 자동 해제),
//  선택 payload { rect(CSS px 뷰포트 기준), selector(id>고유클래스>nth-child, 4단계 캡), tag,
//  cls(120자), text(80자), src?:{file,line} } 를 postMessage({__cptPick:{type:'picked'}}) 로 회신.
//  src 해석: __reactFiber$* → fiber._debugSource(return 체인 8단계) → __vueParentComponent.type.__file
//  → dataset.source("파일:줄"). crop(id,dataURL,rect,pad) 는 페이지 canvas 크롭(새 의존성 금지) —
//  scale=이미지폭/뷰포트폭 환산, pad(8px)±경계 클램프, JPEG 0.9 base64 를 postMessage 로 회신
//  (RN eval 은 Promise 를 기다릴 수 없어 회수는 전부 postMessage 채널 — pageAgent 와 동일 패턴).
const PICKER_JS = `(function(){
if(window.__cptPick)return;
function post(o){try{window.ReactNativeWebView.postMessage(JSON.stringify({__cptPick:o}));}catch(e){}}
var ov=null,hl=null,tip=null,cur=null;
function esc(s){try{return (window.CSS&&CSS.escape)?CSS.escape(s):s;}catch(e){return s;}}
// src 해석 — DOM 조상으로 올라가며 react fiber / vue / dataset.source 를 찾는다(계약 순서).
function fiberSrc(el){
  for(var k in el){
    if(k.indexOf('__reactFiber$')===0){
      var f=el[k];
      for(var i=0;f&&i<8;i++){var s=f._debugSource;if(s&&s.fileName)return{file:String(s.fileName),line:Number(s.lineNumber)||0};f=f.return;}
      break;
    }
  }
  return null;
}
function srcOf(el){
  var n=el;
  while(n&&n.nodeType===1){
    var r=fiberSrc(n);if(r)return r;
    var v=n.__vueParentComponent;if(v&&v.type&&v.type.__file)return{file:String(v.type.__file),line:0};
    var ds=n.dataset&&n.dataset.source;
    if(ds){var m=/^(.*):(\\d+)$/.exec(String(ds));return m?{file:m[1],line:parseInt(m[2],10)||0}:{file:String(ds),line:0};}
    n=n.parentElement;
  }
  return null;
}
// CSS 선택자 — id > 문서 고유 클래스 > nth-child 경로(4단계 캡).
function selOf(el){
  var parts=[],n=el;
  while(n&&n.nodeType===1&&parts.length<4){
    if(n.id){parts.unshift('#'+esc(n.id));break;}
    var seg=n.tagName.toLowerCase();
    var cls=(typeof n.className==='string'?n.className:'').trim().split(/\\s+/).filter(Boolean);
    var uniq=null;
    for(var i=0;i<cls.length;i++){try{if(document.getElementsByClassName(cls[i]).length===1){uniq=cls[i];break;}}catch(e){}}
    if(uniq){parts.unshift(seg+'.'+esc(uniq));break;}
    var p=n.parentElement;
    if(p){var idx=1,sib=p.children;for(var j=0;j<sib.length;j++){if(sib[j]===n){idx=j+1;break;}}seg+=':nth-child('+idx+')';}
    parts.unshift(seg);
    n=p;
  }
  return parts.join('>');
}
function labelOf(el,src){
  var cls=(typeof el.className==='string'?el.className:'').trim().split(/\\s+/).filter(Boolean);
  var t=el.tagName.toLowerCase()+(cls.length?'.'+cls.slice(0,2).join('.'):'');
  if(src&&src.file){var f=String(src.file);var b=f.slice(f.lastIndexOf('/')+1);t+=' \\u2014 '+b+':'+src.line;}
  return t;
}
// 오버레이가 포인터를 캡처하므로 대상 탐색은 잠깐 pointer-events:none 으로 뚫고 elementFromPoint.
function pickAt(x,y){
  ov.style.pointerEvents='none';
  var el=document.elementFromPoint(x,y);
  ov.style.pointerEvents='auto';
  if(el===hl||el===tip||el===ov)return null;
  return el;
}
function showHover(el){
  cur=el;
  if(!el){hl.style.display='none';tip.style.display='none';return;}
  var r=el.getBoundingClientRect();
  hl.style.display='block';
  hl.style.left=r.left+'px';hl.style.top=r.top+'px';
  hl.style.width=r.width+'px';hl.style.height=r.height+'px';
  tip.style.display='block';
  tip.textContent=labelOf(el,srcOf(el));
  var ty=r.top>28?(r.top-26):(r.bottom+6);
  tip.style.left=Math.max(4,Math.min(r.left,window.innerWidth-160))+'px';
  tip.style.top=Math.max(4,ty)+'px';
}
function onMove(e){showHover(pickAt(e.clientX,e.clientY));}
function onDown(e){e.preventDefault();e.stopPropagation();showHover(pickAt(e.clientX,e.clientY));}
function onUp(e){
  e.preventDefault();e.stopPropagation();
  var el=cur||pickAt(e.clientX,e.clientY);
  if(!el){stop();post({type:'cancel'});return;}
  var r=el.getBoundingClientRect();
  var src=srcOf(el);
  var payload={
    rect:{x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)},
    selector:selOf(el),
    tag:el.tagName.toLowerCase(),
    cls:(typeof el.className==='string'?el.className:'').slice(0,120),
    text:(el.innerText||'').replace(/\\s+/g,' ').trim().slice(0,80)
  };
  if(src)payload.src=src;
  stop();
  post({type:'picked',payload:payload});
}
function onClick(e){e.preventDefault();e.stopPropagation();}
function onKey(e){if(e.key==='Escape'){e.preventDefault();e.stopPropagation();stop();post({type:'cancel'});}}
function start(){
  if(ov)return true;
  ov=document.createElement('div');
  ov.style.cssText='position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483646;cursor:crosshair;background:transparent;';
  hl=document.createElement('div');
  hl.style.cssText='position:fixed;z-index:2147483645;pointer-events:none;outline:2px solid #22c55e;background:rgba(34,197,94,0.12);display:none;';
  tip=document.createElement('div');
  tip.style.cssText='position:fixed;z-index:2147483647;pointer-events:none;background:rgba(17,24,39,0.92);color:#fff;font:11px/1.5 -apple-system,system-ui,sans-serif;padding:3px 8px;border-radius:6px;max-width:80vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:none;';
  var root=document.documentElement;
  root.appendChild(hl);root.appendChild(tip);root.appendChild(ov);
  ov.addEventListener('pointermove',onMove,true);
  ov.addEventListener('pointerdown',onDown,true);
  ov.addEventListener('pointerup',onUp,true);
  ov.addEventListener('click',onClick,true);
  window.addEventListener('keydown',onKey,true);
  return true;
}
function stop(){
  if(!ov)return;
  window.removeEventListener('keydown',onKey,true);
  try{ov.remove();hl.remove();tip.remove();}catch(e){}
  ov=null;hl=null;tip=null;cur=null;
}
// 크롭 — RN 이 스크린샷(dataURL)과 선택 rect 를 넘기면 페이지 canvas 로 잘라 base64 회신.
function crop(id,dataURL,rect,pad){
  try{
    var img=new Image();
    img.onload=function(){
      try{
        var scale=img.width/Math.max(1,window.innerWidth);
        var p=(pad==null?8:pad)*scale;
        var x=Math.max(0,rect.x*scale-p),y=Math.max(0,rect.y*scale-p);
        var w=Math.min(img.width-x,rect.w*scale+p*2),h=Math.min(img.height-y,rect.h*scale+p*2);
        if(!(w>=2&&h>=2)){post({type:'crop',id:id,error:'선택 영역이 화면 밖이에요'});return;}
        var c=document.createElement('canvas');
        c.width=Math.round(w);c.height=Math.round(h);
        c.getContext('2d').drawImage(img,x,y,w,h,0,0,c.width,c.height);
        var out=c.toDataURL('image/jpeg',0.9);
        post({type:'crop',id:id,b64:out.slice(out.indexOf(',')+1)});
      }catch(e){post({type:'crop',id:id,error:String(e&&e.message||e)});}
    };
    img.onerror=function(){post({type:'crop',id:id,error:'스크린샷 이미지를 읽지 못했어요'});};
    img.src=dataURL;
  }catch(e){post({type:'crop',id:id,error:String(e&&e.message||e)});}
}
window.__cptPick={start:start,stop:stop,crop:crop};
})();true;`;
// ── 개발자 도구(PC 수준) — 진짜 Chrome DevTools 프론트엔드(chii) + 페이지 내 CDP 구현체(chobitsu) ──
//  구조: 프리뷰 페이지에 chobitsu 를 주입(CSP 우회: RN fetch 소스를 injectJavaScript — eruda 때와 동일 경로)하고,
//  DevTools 프론트엔드는 "별도 WebView" 에 상주시켜 RN 이 CDP 메시지를 양방향 릴레이한다.
//  → 프리뷰를 새로고침해도 DevTools WebView 는 그대로(PC WebKit 인스펙터와 동일 UX),
//    요소 선택(inspect)·엘리먼트 트리·콘솔·네트워크 등 실제 DevTools 기능이 동작한다.
const CDN_CHOBITSU = 'https://cdn.jsdelivr.net/npm/chobitsu@1.8.6';
const CDN_CHII_FE = 'https://cdn.jsdelivr.net/npm/chii@1.15.5/public/front_end/';
let chobitsuSrcCache: string | null = null;
async function loadChobitsuSource(): Promise<string | null> {
  if (chobitsuSrcCache) return chobitsuSrcCache;
  try {
    const r = await fetch(CDN_CHOBITSU);
    if (!r.ok) return null;
    chobitsuSrcCache = await r.text();
    return chobitsuSrcCache;
  } catch (_) { return null; }
}
// 프리뷰 페이지 부트 — chobitsu 전역 로드 + 나가는 CDP 를 RN 으로 중계.
function chobitsuBootJs(src: string): string {
  return (
    '(function(){if(window.__cptCdp)return;try{' + src +
    '\n;window.__cptCdp=1;window.chobitsu.setOnMessage(function(s){window.ReactNativeWebView.postMessage(JSON.stringify({__cptCdpOut:String(s)}));});' +
    '}catch(e){}})();true;'
  );
}
// DevTools 프론트엔드 브리지 — chii_app.html 최상단에 삽입:
//  ① ?ws=cpt 위장(replaceState) → 프론트엔드가 WebSocket 트랜스포트를 선택
//  ② window.WebSocket 을 RN 릴레이 FakeWebSocket 으로 교체(진짜 소켓 없이 CDP 를 RN 경유로)
//  ③ __cptDeliver(문자열) = RN → 프론트엔드 CDP 수신 진입점
const DEVTOOLS_BRIDGE = `<script>
(function(){
  function rlog(m) { try { window.ReactNativeWebView.postMessage(JSON.stringify({ __cptDt: 'log', msg: String(m).slice(0, 400) })); } catch (e) {} }
  window.addEventListener('error', function (e) { rlog('err: ' + (e.message || (e.target && (e.target.src || e.target.href)) || '') + ' @' + (e.filename || '') + ':' + (e.lineno || 0)); }, true);
  // 도킹 레이아웃 통지 — DevTools 는 자기 창 전체를 차지하고 "페이지가 놓일 영역"을
  //  setInspectedPageBounds 로 알린다(실제 Chrome 구조). RN 이 그 rect 에 프리뷰를 겹쳐 놓는다.
  var biv = setInterval(function () {
    var h = window.InspectorFrontendHost;
    if (!h || !h.setInspectedPageBounds || h.__cptPatched) return;
    h.__cptPatched = true;
    clearInterval(biv);
    var ob = h.setInspectedPageBounds.bind(h);
    h.setInspectedPageBounds = function (b) {
      window.__cptB = b; // 최신 인스펙티드 영역(진단·경계 계산용)
      try { window.ReactNativeWebView.postMessage(JSON.stringify({ __cptDt: 'bounds', b: b })); } catch (e) {}
      return ob(b);
    };
    // 도킹 툴바의 ✕(닫기) — 임베더 창 닫기 요청을 패널 닫기로 매핑.
    h.closeWindow = function () {
      try { window.ReactNativeWebView.postMessage(JSON.stringify({ __cptDt: 'dock', side: 'undocked' })); } catch (e) {}
    };
  }, 50);
  // RN 경계 손잡이 → DevTools 루트 리사이저 합성 포인터 드라이브.
  //  경계 좌표(bx,by)에서 가장 가까운 리사이저를 잡고, 이후 move/end 는 델타만 정확하면 된다
  //  (SplitWidget 드래그 수학은 시작점 대비 델타 기반).
  function cptFindResizer(x, y, vertBoundary) {
    var best = null, bd = 1e9;
    (function walk(root) {
      var els = root.querySelectorAll('.shadow-split-widget-resizer');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (String(el.className).indexOf('hidden') >= 0) continue;
        var v = getComputedStyle(el).cursor === 'ew-resize';
        if (v !== !!vertBoundary) continue;
        var r = el.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        var d = v ? Math.abs((r.x + r.width / 2) - x) : Math.abs((r.y + r.height / 2) - y);
        if (d < bd) { bd = d; best = el; }
      }
      var all = root.querySelectorAll('*');
      for (var j = 0; j < all.length; j++) if (all[j].shadowRoot) walk(all[j].shadowRoot);
    })(document);
    return bd <= 60 ? best : null;
  }
  // 합성 pointerId 에 setPointerCapture 가 NotFoundError 를 던져 드래그 핸들러가 죽는 것 방지.
  try {
    var ospc = Element.prototype.setPointerCapture;
    Element.prototype.setPointerCapture = function (id) { try { return ospc.call(this, id); } catch (e) {} };
    var orpc = Element.prototype.releasePointerCapture;
    Element.prototype.releasePointerCapture = function (id) { try { return orpc.call(this, id); } catch (e) {} };
  } catch (e) {}
  function cptPE(type, x, y, down) {
    // composed:true 필수 — 리사이저가 shadow DOM 안이라 이게 없으면 document 레벨
    //  드래그 리스너(pointermove/up)까지 전파되지 않는다.
    return new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, view: window, pointerType: 'mouse', clientX: x, clientY: y, pointerId: 9999, isPrimary: true, button: down ? 0 : (type === 'pointerup' ? 0 : -1), buttons: down ? 1 : 0 });
  }
  window.__cptResizeStart = function (x, y, vertBoundary) {
    try {
      var el = cptFindResizer(x, y, vertBoundary);
      if (!el) return;
      window.__cptRz = el;
      el.dispatchEvent(cptPE('pointerdown', x, y, true));
    } catch (e) {}
  };
  window.__cptResizeMove = function (x, y) {
    var el = window.__cptRz;
    if (!el) return;
    try { el.dispatchEvent(cptPE('pointermove', x, y, true)); } catch (e) {}
  };
  window.__cptResizeEnd = function (x, y) {
    var el = window.__cptRz;
    window.__cptRz = null;
    if (!el) return;
    try { el.dispatchEvent(cptPE('pointerup', x, y, false)); } catch (e) {}
  };
  window.addEventListener('unhandledrejection', function (e) { var r = e.reason; rlog('rej: ' + (r && (r.message || r)) ); });
  try { localStorage.setItem('uiTheme', '"dark"'); } catch (e) {}
  // 모바일 정리 — ① 외부창 열기 차단(undock 등이 외부 브라우저로 새는 것 방지)
  //  ② chii 의 screencast 토글(프리뷰가 바로 옆이라 무용, 디바이스 모드 아이콘과 중복돼 보임)과
  //  ③ Dock side 의 undock 버튼(모바일에선 별도 창이 없음)을 숨긴다. 메뉴는 열릴 때 생기므로 주기 스캔.
  try { window.open = function () { return null; }; } catch (e) {}
  function cptSweep(root, acc) {
    var els = root.querySelectorAll('*');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var a = (el.getAttribute && el.getAttribute('aria-label')) || '';
      if (a && (a === 'Toggle screencast' || /undock|도킹 해제/i.test(a))) el.style.display = 'none';
      var cls = String(el.className || '');
      // 도킹/패널 경계 리사이저(기본 6px)는 터치로 못 잡는다 — 22px 히트존 + 손잡이 필.
      //  도킹 방향이 바뀌면 같은 요소가 방향만 바뀌어 재사용되므로 방향 변화 시 재적용.
      if (cls.indexOf('shadow-split-widget-resizer') >= 0 && cls.indexOf('hidden') < 0) {
        var vert = getComputedStyle(el).cursor === 'ew-resize';
        if (el.__cptFatV !== vert) {
          el.__cptFatV = vert;
          el.style.width = vert ? '22px' : '';
          el.style.marginLeft = vert ? '-8px' : '';
          el.style.height = vert ? '' : '22px';
          el.style.marginTop = vert ? '' : '-8px';
          if (el.__cptGrip && el.__cptGrip.parentNode) el.__cptGrip.parentNode.removeChild(el.__cptGrip);
          var grip = document.createElement('div');
          grip.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:none;border-radius:3px;background:rgba(255,255,255,.38);' +
            (vert ? 'width:4px;height:38px;' : 'width:38px;height:4px;');
          el.appendChild(grip);
          el.__cptGrip = grip;
        }
      }
      if (el.tagName === 'BUTTON' && cls.indexOf('toolbar-button') >= 0) acc.tb.push(el);
      if (el.shadowRoot) cptSweep(el.shadowRoot, acc); // 툴바 등은 shadow DOM 안에 있다
    }
  }
  function cptSweepAll() {
    try {
      var acc = { tb: [] };
      cptSweep(document, acc);
      // WebKit: absolute 포지션 툴바 버튼(✕)의 기준 요소 해석이 달라 이웃 버튼(⋮) 위에 겹친다
      //  → 겹침을 감지하면 flow 로 되돌린다(라벨 무관·엔진 무관, 겹칠 때만 발동).
      for (var i = 0; i < acc.tb.length; i++) {
        var el = acc.tb[i];
        if (getComputedStyle(el).position !== 'absolute') continue;
        var r = el.getBoundingClientRect();
        if (!r.width) continue;
        for (var j = 0; j < acc.tb.length; j++) {
          if (i === j) continue;
          var o = acc.tb[j].getBoundingClientRect();
          if (o.width && Math.abs(o.x - r.x) < r.width * 0.7 && Math.abs(o.y - r.y) < r.height * 0.7) {
            el.style.position = 'static';
            break;
          }
        }
      }
    } catch (e) {}
  }
  setInterval(cptSweepAll, 1200);
  // 메뉴(Dock side 등)는 열리는 순간 생성되므로 주기 스캔만으론 undock 이 한 틱 보였다 사라진다
  //  → 포인터다운/클릭 직후 프레임에 즉시 스캔해 뜨기 전에 숨긴다.
  function cptSweepSoon() {
    if (window.requestAnimationFrame) requestAnimationFrame(cptSweepAll);
    setTimeout(cptSweepAll, 0);
    setTimeout(cptSweepAll, 80);
  }
  document.addEventListener('pointerdown', cptSweepSoon, true);
  document.addEventListener('click', cptSweepSoon, true);
  // 정식 Dock side UI(⋮ 메뉴) 활성 — can_dock=true 면 DevTools 가 도킹 버튼을 그린다.
  //  선택 결과는 currentDockState 설정(localStorage)에 저장·복원되므로 setItem 을 가로채 RN 에 알린다.
  try { if (localStorage.getItem('currentDockState') === '"undocked"') localStorage.setItem('currentDockState', '"bottom"'); } catch (e) {}
  try {
    // 주의: localStorage.setItem 에 직접 대입하면 Storage named setter 가 "setItem" 항목으로
    //  저장해 메서드가 문자열로 가려진다(설정 저장 전부 TypeError) → 프로토타입을 패치한다.
    var ols = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      ols.call(this, k, v);
      if (k === 'currentDockState') {
        try { window.ReactNativeWebView.postMessage(JSON.stringify({ __cptDt: 'dock', side: JSON.parse(v) })); } catch (e) {}
      }
    };
  } catch (e) {}
  try { history.replaceState(null, '', location.pathname + '?ws=cpt&can_dock=true'); } catch (e) {}
  function FakeWS(url) {
    var self = this;
    this.url = String(url || '');
    this.readyState = 0;
    this.binaryType = 'blob';
    this._ls = { open: [], message: [], close: [], error: [] };
    window.__cptWs = this;
    setTimeout(function () {
      self.readyState = 1;
      var ev = { type: 'open', target: self };
      if (self.onopen) self.onopen(ev);
      self._ls.open.slice().forEach(function (f) { try { f(ev); } catch (e) {} });
      if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify({ __cptDt: 'open' }));
    }, 30);
  }
  FakeWS.prototype.send = function (d) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify({ __cptDt: 'cdp', data: String(d) }));
  };
  FakeWS.prototype.close = function () { this.readyState = 3; };
  FakeWS.prototype.addEventListener = function (t, f) { (this._ls[t] = this._ls[t] || []).push(f); };
  FakeWS.prototype.removeEventListener = function (t, f) { var a = this._ls[t] || []; var i = a.indexOf(f); if (i >= 0) a.splice(i, 1); };
  FakeWS.CONNECTING = 0; FakeWS.OPEN = 1; FakeWS.CLOSING = 2; FakeWS.CLOSED = 3;
  window.WebSocket = FakeWS;
  window.__cptDeliver = function (d) {
    var ws = window.__cptWs;
    if (!ws || ws.readyState !== 1) return;
    var ev = { type: 'message', data: d, target: ws };
    if (ws.onmessage) ws.onmessage(ev);
    (ws._ls.message || []).slice().forEach(function (f) { try { f(ev); } catch (e) {} });
  };
})();
</script>`;
// chii_app.html 은 CDN 이 text/plain 으로 서빙해 URL 직접 로드가 안 됨 → fetch 해서
//  브리지를 삽입한 뒤 source={{ html, baseUrl }} 로 로드(모듈 스크립트는 baseUrl 기준 해석).
let devtoolsHtmlCache: string | null = null;
async function loadDevtoolsHtml(): Promise<string | null> {
  if (devtoolsHtmlCache) return devtoolsHtmlCache;
  try {
    const r = await fetch(CDN_CHII_FE + 'chii_app.html');
    if (!r.ok) return null;
    const raw = await r.text();
    // 커스텀 빌트인 엘리먼트 폴리필을 무조건 선로드 — chii 는 UA 의 "Safari" 토큰으로만 로드하는데
    //  RN WKWebView UA 엔 그 토큰이 없어 devtools-button 등이 미업그레이드로 남아 부팅이 죽는다.
    const polyfill = '<script src="./third_party/polyfill/customElement.js"></' + 'script>';
    // viewport 메타가 원본에 없어 Android WebView 가 데스크톱 가상폭(~980px)으로 그려
    //  좁은 화면에서 축소·찌그러짐 + 핀치줌이 생긴다 → 실폭 렌더로 DevTools 자체 반응형을 살린다.
    const viewport = '<meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no">';
    devtoolsHtmlCache = raw.replace('<meta charset="utf-8">', '<meta charset="utf-8">' + viewport + DEVTOOLS_BRIDGE + polyfill);
    return devtoolsHtmlCache;
  } catch (_) { return null; }
}
// 리로드 리플레이 응답 식별용 id 대역(릴레이에서 프론트엔드로 안 보내고 드랍).
const CDP_REPLAY_ID_BASE = 900000000;

// 프리뷰 툴바 버튼 = 공용 IconButton(32 시각 · 44 히트). 켜짐(다크/데브툴) = selected 워시(무채색).
function PvBtn({ onPress, disabled, active, label, children }: { onPress: () => void; disabled?: boolean; active?: boolean; label: string; children: React.ReactNode }) {
  return <IconButton onPress={onPress} disabled={disabled} selected={!!active} accessibilityLabel={label} size={32}>{children}</IconButton>;
}

/** 프리뷰 ⋯ 시트의 한 줄 — 아이콘 + 라벨 + (오른쪽 컨트롤). */
function MenuRow({ icon, label, onPress, disabled, trailing }: { icon: React.ReactNode; label: string; onPress?: () => void; disabled?: boolean; trailing?: React.ReactNode }) {
  return (
    <PressableRow
      onPress={() => { if (disabled || !onPress) return; haptic.keyPress(); onPress(); }}
      disabled={disabled}
      accessibilityLabel={label}
      radius={v2.radius.sm}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 4, minHeight: 44, opacity: disabled ? 0.45 : 1 }}
    >
      <View style={{ width: 20, alignItems: 'center' }}>{icon}</View>
      <Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.body, fontFamily: v2.font.sans }}>{label}</Text>
      {trailing}
    </PressableRow>
  );
}

function PreviewBody({ cwd, host = null, url, metaKey, onUrlChange, onFocus }: { cwd: string; host?: number | null; url: string; metaKey: string; onUrlChange: (u: string) => void; onFocus?: () => void }) {
  // R4: 프리뷰 내부 터치 → pane/탭 포커스 콜백(항상 최신 참조로 호출).
  const onFocusRef = useRef(onFocus); onFocusRef.current = onFocus;
  const [input, setInput] = useState(url || '');
  const [webUrl, setWebUrl] = useState<string | null>(null); // 실제 WebView 에 로드할 URL(데브서버는 프록시)
  const [busy, setBusy] = useState(false);
  const [nav, setNav] = useState({ canBack: false, canFwd: false });
  // 페이지 테마 — 설정 모달(모양 > 테마)·PC 웹뷰 ⋯ 와 같은 시스템/라이트/다크 세그. 기본 = 앱 테마를 따른다.
  const { resolvedScheme } = useTheme();
  const [themeMode, setThemeMode] = useState<ThemePreference>('system');
  const effDark = themeMode === 'system' ? resolvedScheme === 'dark' : themeMode === 'dark';
  //  Android = WebView 네이티브 다크(forceDarkOn — 페이지의 prefers-color-scheme/color-scheme 을 존중하고, 없는 페이지만 자동 어둡게).
  //  iOS = WKWebView 는 앱 외형을 따른다 — 앱 테마와 **다른** 값을 골랐을 때만 색 반전 필터로 보조한다.
  const filterDark = Platform.OS !== 'android' && themeMode === 'dark' && resolvedScheme !== 'dark';
  const filterDarkRef = useRef(filterDark); filterDarkRef.current = filterDark;
  const [menuOpen, setMenuOpen] = useState(false);
  const webRef = useRef<WebView>(null);
  const editingRef = useRef(false); // 주소창 편집 중엔 내비게이션이 입력을 덮지 않게
  const proxyRef = useRef(false); // 데브서버(:포트) 모드 — 포워딩(localhost 직결)·프록시 공통. 주소창은 :포트 표기 유지
  const portRef = useRef(0); // 데브서버 포트(프록시일 때) — 세션 핸드오프 매니페스트 논리화용
  const curUrlRef = useRef(''); // 실제 현재 페이지 URL(외부 열기·자동화 오리진 가드용)
  const webUrlRef = useRef(webUrl); webUrlRef.current = webUrl;
  // 핸드오프 복원 — 첫 로드 후 storage 주입 + 1회 리로드(SPA 부팅 시 storage 반영).
  const pendingRestoreRef = useRef<{ storage: PreviewManifest['storage'] } | null>(null);
  // ── browser.* 자동화(previewAutomation) — 페이지 명령 대기표 + 스크린샷 캡처 대상 ──
  const shotRef = useRef<View>(null); // captureRef 대상 — 프리뷰 WebView 를 감싼 실제 렌더 영역(pv-body)
  const shotSizeRef = useRef({ w: 0, h: 0 });
  // id → resolve/reject(onMessage 의 __cptAgentOut 이 매칭). 30s 타임아웃.
  const agentPendingRef = useRef(new Map<string, { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>());
  const agentSeqRef = useRef(0);
  const toggleDevtoolsRef = useRef<() => void>(() => {}); // toggleDevtools 는 아래에서 정의 — ref 로 전방 참조(TDZ 회피)

  // ── 묶음 H #28 — 찾기 · 주석 모음 · 방문 기록 · 그리기 · 확대 ──
  const pvShell = useWorkspaceShell();
  const [pvFind, setPvFind] = useState(false);
  const [pvFindRes, setPvFindRes] = useState<{ n: number; i: number } | null>(null);
  const [pvNotes, setPvNotes] = useState<BrowserNote[]>([]);
  const [noteEdit, setNoteEdit] = useState<{ note: BrowserNote; at: number | null } | null>(null);
  const [histOpen, setHistOpen] = useState(false);
  const [markup, setMarkup] = useState<{ base64: string; w: number; h: number } | null>(null);
  const [sendSpec, setSendSpec] = useState<SendSpec | null>(null);
  const [pvZoom, setPvZoom] = useState(1);
  const pvZoomRef = useRef(1);
  const annotatingRef = useRef(false);
  const zoomTo = (z: number) => { pvZoomRef.current = z; setPvZoom(z); webRef.current?.injectJavaScript(`document.documentElement.style.zoom=${JSON.stringify(String(z))};true;`); };
  // ── Design Mode(요소 선택, 라운드2 계약 §2) — 픽커 주입 → 선택 payload → 크롭샷 → 업로드 → 터미널 삽입 ──
  const pickingRef = useRef(false);              // 선택 오버레이 떠 있음(1회성)
  const [pickBusy, setPickBusy] = useState(false); // 선택 직후~삽입까지 처리 중(스피너·중복 선택 방지)
  const pickBusyRef = useRef(false);
  // 크롭 회신 대기표 — pageAgent 대기표와 동일 패턴(id → resolve/reject, 15s 타임아웃).
  const cropPendingRef = useRef(new Map<string, { resolve: (b64: string) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>());
  const cropSeqRef = useRef(0);

  // 선택 모드 종료(취소) — 다른 명령(navigate/⋯ 메뉴 등)이 오면 반드시 호출(계약 §2 주의).
  const stopInspect = useCallback(() => {
    if (!pickingRef.current) return;
    pickingRef.current = false;
    webRef.current?.injectJavaScript('window.__cptPick&&window.__cptPick.stop();true;');
  }, []);

  // 선택 모드 시작(1회성) — 픽커 주입(멱등) 후 start. 반환 = 모드 on 여부(ui.previewInspect 회신용).
  const startInspect = useCallback((): boolean => {
    const w = webRef.current;
    if (!w || !webUrlRef.current) { showAppAlert({ title: i18n.t('요소 선택'), message: i18n.t('프리뷰에 로드된 페이지가 없어요') }); return false; }
    if (pickBusyRef.current) return false; // 직전 선택 처리 중 — 중복 선택 방지
    w.injectJavaScript(PICKER_JS);
    w.injectJavaScript('window.__cptPick&&window.__cptPick.start();true;');
    pickingRef.current = true;
    return true;
  }, []);

  // 페이지 canvas 크롭 — 스크린샷 dataURL + 선택 rect 를 픽커 crop 으로 넘기고 postMessage 회신 대기
  //  (RN eval 은 img 로드 Promise 를 기다릴 수 없어 pageAgent 식 대기표 채널을 쓴다).
  const cropInPage = useCallback((dataURL: string, rect: { x: number; y: number; w: number; h: number }) => new Promise<string>((resolve, reject) => {
    const w = webRef.current;
    if (!w) { reject(new Error(i18n.t('프리뷰가 없어요'))); return; }
    const id = 'c' + (++cropSeqRef.current);
    const timer = setTimeout(() => {
      cropPendingRef.current.delete(id);
      reject(new Error(i18n.t('크롭 응답 시간 초과(15초)')));
    }, 15000);
    cropPendingRef.current.set(id, { resolve, reject, timer });
    w.injectJavaScript(PICKER_JS);
    w.injectJavaScript('window.__cptPick&&window.__cptPick.crop(' + JSON.stringify(id) + ',' + JSON.stringify(dataURL) + ',' + JSON.stringify(rect) + ',8);true;');
  }), []);

  // 선택 확정 처리 — 뷰포트 스크린샷(captureRef 경로 재사용) → 페이지 crop → attachments 업로드
  //  → "[디자인] <file>:<line> <selector> "<text>" '<absPath>' " 를 터미널에 삽입(계약 §2.3~4).
  const onPicked = useCallback(async (payload: {
    rect?: { x: number; y: number; w: number; h: number };
    selector?: string; text?: string; src?: { file?: string; line?: number };
  }) => {
    pickingRef.current = false;
    if (pickBusyRef.current) return; // 중복 선택 방지
    pickBusyRef.current = true; setPickBusy(true);
    try {
      const rect = payload?.rect;
      if (!rect || !(rect.w > 0) || !(rect.h > 0)) throw new Error(i18n.t('선택 영역이 올바르지 않아요'));
      const auto = getAutomation(metaKey);
      if (!auto) throw new Error(i18n.t('프리뷰가 준비되지 않았어요'));
      const shot = await auto.screenshot();
      const b64 = await cropInPage('data:image/jpeg;base64,' + shot.base64, rect);
      const abs = await uploadAttachmentBase64(b64, host ?? null, 'design-');
      // src 파일 경로 정규화 — ws 루트 절대경로 프리픽스와 일치하면 ws 상대로 절단(계약 §2.2).
      let srcTxt = '';
      if (payload?.src?.file) {
        let f = String(payload.src.file);
        const root = (cwd || '').replace(/\/+$/, '');
        if (root && (f === root || f.startsWith(root + '/'))) f = f.slice(root.length + 1) || f;
        srcTxt = `${f}:${Number(payload.src.line) || 0} `;
      }
      const text = String(payload?.text || '').slice(0, 40);
      //  설명은 채팅·TUI 가 **같은 정보**를 쓴다. 다른 건 경로의 모양뿐 — TUI 는 인용한 경로,
      //   채팅은 그 자리에 칩이 들어간다.
      const desc = i18n.t('[디자인] ') + srcTxt + String(payload?.selector || '') + (text ? ` "${text}"` : '');
      if (annotatingRef.current) {
        annotatingRef.current = false;
        const f = srcTxt ? srcTxt.trim().replace(/:\d+$/, '') : '';
        setNoteEdit({ at: null, note: { intent: 'change', comment: '', url: curUrlRef.current || webUrlRef.current || '', selector: String(payload?.selector || ''), text, src: f ? { file: f, line: Number(payload?.src?.line) || 0 } : null, rect, image: abs } });
        return;
      }
      // 포커스 터미널 우선, 없으면 아무(최근) 터미널 — 그것도 없으면 안내(파일은 저장 유지).
      //  ★ 그 터미널을 **채팅으로 보고 있으면 채팅 컴포저로** 간다(2026-08-06): 예전엔 무조건 PTY 라
      //   채팅 모드에서는 보이지도 않는 곳으로 들어가 "아무 일도 안 일어난" 것처럼 보였다.
      const where = await insertAttachment({ text: desc, line: `${desc} ${shq(abs)} `, path: abs, image: true, base64: b64 });
      if (!where) showAppAlert({ title: i18n.t('요소 선택'), message: `${i18n.t('삽입할 터미널이 없어요. 파일은 저장됐어요:')}\n${abs}` });
    } catch (e: any) {
      showAppAlert({ title: i18n.t('요소 선택'), message: String(e?.message || e) });
    } finally {
      pickBusyRef.current = false; setPickBusy(false);
    }
  }, [metaKey, host, cwd, cropInPage]);

  const load = useCallback(async (raw: string) => {
    const u = (raw || '').trim();
    if (!u) return;
    stopInspect(); // 선택 모드 중 navigate 등 다른 명령 = 모드 종료(계약 §2 주의)
    setBusy(true);
    try {
      const portOnly = /^:?\d+$/.test(u);
      const localMatch = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::(\d+))?/i.exec(u);
      const isUrl = /^https?:\/\//i.test(u);
      const isDomain = /^[\w-]+(\.[\w-]+)+([:/?#]|$)/.test(u);
      if (portOnly || localMatch) {
        // 원격 호스트 데브서버 — 로컬 포트 포워딩 우선(폰 127.0.0.1:<port> 리스너 → 진짜
        //  http://localhost:<port> 오리진, 상대경로 /api·절대주소가 그대로 동작). bind 실패나
        //  포워딩 미지원(구 back)이면 기존 경로형 프록시 URL 폴백. 경로/쿼리(/admin?x=1)는 승계.
        const port = portOnly ? parseInt(u.replace(':', ''), 10) : parseInt((localMatch && localMatch[1]) || '80', 10);
        const tail = portOnly ? '' : u.slice(localMatch![0].length); // "/path?q#h" 또는 ""
        let fwd: 'ok' | 'bind-failed' = 'bind-failed';
        try { fwd = await portForwarder.ensureForward(host ?? null, port); } catch (_) { /* 발급 실패 → 프록시 폴백 */ }
        proxyRef.current = true;
        portRef.current = port;
        const base = fwd === 'ok'
          ? `http://localhost:${port}/`
          : daemonService.buildDaemonPreviewUrl((await daemonService.previewStart(port, host)).token);
        setWebUrl(tail && tail !== '/' ? base.replace(/\/+$/, '') + '/' + tail.replace(/^\/+/, '') : base);
        onUrlChange(':' + port);
        setInput(':' + port);
      } else {
        const full = isUrl ? u : (isDomain ? 'https://' + u : 'https://www.google.com/search?q=' + encodeURIComponent(u));
        proxyRef.current = false;
        setWebUrl(full);
        onUrlChange(full);
        setInput(full);
      }
    } catch (e) {
      // noop — 잘못된 포트/오프라인
    } finally {
      setBusy(false);
    }
  }, [onUrlChange, host, stopInspect]);

  // 저장된 url 복원(데브서버 포트면 재프록시).
  //  저장된 url 이 없으면(새 프리뷰) 구글 메인을 연다 — PC 와 같다(2026-10 QA). 이후 url 은 onUrlChange 로 저장된다.
  useEffect(() => { void load(url || DEFAULT_PREVIEW_URL); /* 최초 1회 */ /* eslint-disable-next-line */ }, []);

  // ── 방문 기록 + 검색어 추천(크롬식 드롭다운) — PC preview-bar 와 동일 UX·파일 규약 공유 ──
  const { user } = useUser();
  const uidRef = useRef<number | string | null>(null);
  uidRef.current = (user as { id?: number | string } | null)?.id ?? null;
  type SugItem = { kind: 'h'; u: string; t?: string; f?: string } | { kind: 's'; q: string }
    | { kind: 'p'; port: number; command?: string; other?: boolean };
  const [sugItems, setSugItems] = useState<SugItem[]>([]);
  const sugTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sugSeqRef = useRef(0);
  const inputRef = useRef(input);
  inputRef.current = input;
  const recRef = useRef(''); // 마지막 기록 키(중복 기록 방지)
  const closeSug = useCallback(() => { sugSeqRef.current++; setSugItems([]); }, []);
  const refreshSug = useCallback(async () => {
    const seq = ++sugSeqRef.current;
    const q = (inputRef.current || '').trim();
    // 포커스 직후(현재 주소 그대로)면 "최근 방문" 모드, 편집했으면 매칭+검색 추천 모드.
    const curPort = portRef.current ? ':' + portRef.current : '';
    const typed = !!q && q !== (curUrlRef.current || '') && q !== (webUrlRef.current || '') && q !== curPort;
    // 포트는 **지금 실제로 떠 있는 것**이라 기록·검색추천보다 확실한 후보다 → 맨 위.
    //  실패해도 나머지는 그대로 뜬다(빈 배열로 떨어진다) — 포트를 못 읽는다고 주소창이 멈추면 안 된다.
    const [ports, hist, sugg] = await Promise.all([
      daemonService.previewPortsDetail(cwd, host).catch(() => ({ items: [], others: [] })),
      queryHistory(uidRef.current, cwd, host, typed ? q : '', 5),
      typed ? googleSuggest(q, 5) : Promise.resolve([] as string[]),
    ]);
    if (seq !== sugSeqRef.current || !editingRef.current) return;
    const needle = q.toLowerCase();
    const portRows: SugItem[] = [
      ...ports.items.map((p) => ({ kind: 'p' as const, port: p.port, command: p.command })),
      ...ports.others.map((p) => ({ kind: 'p' as const, port: p.port, command: p.command, other: true })),
    ].filter((p) => !typed || String(p.port).includes(needle) || (p.command || '').toLowerCase().includes(needle))
      .slice(0, 6);
    setSugItems([
      ...portRows,
      ...hist.map((e: PreviewHistEntry): SugItem => ({ kind: 'h', u: e.u, t: e.t, f: e.f })),
      ...sugg.map((t): SugItem => ({ kind: 's', q: t })),
    ]);
  }, [cwd, host]);
  const queueSug = useCallback(() => {
    if (sugTimerRef.current) clearTimeout(sugTimerRef.current);
    sugTimerRef.current = setTimeout(() => { void refreshSug(); }, 180);
  }, [refreshSug]);
  const pickSug = useCallback((it: SugItem) => {
    closeSug();
    Keyboard.dismiss();
    void load(it.kind === 'h' ? it.u : it.kind === 'p' ? `http://localhost:${it.port}` : it.q);
  }, [closeSug, load]);

  // ui_command 브리지 제어 채널 — previewOpen/previewNavigate(load)·previewReload(reload)를
  //  이 인스턴스로 중계한다(키 = 표면 ID metaKey).
  useEffect(() => registerPreviewControl(metaKey, {
    load: (u: string) => { void load(u); },
    reload: () => { webRef.current?.reload(); },
    // 현재 상태 조회 — 실제 페이지 URL + 캡처 기준 뷰포트(캡처 전이면 뷰포트 생략).
    info: () => {
      const vp = shotSizeRef.current;
      return {
        url: curUrlRef.current || webUrlRef.current || '',
        ...(vp && vp.w > 0 ? { viewport: { w: Math.round(vp.w), h: Math.round(vp.h) } } : {}),
      };
    },
    // 개발자도구 토글 — on 생략 시 반전. 원하는 상태와 현재가 다르면 토글(toggleDevtools 는 ref 경유).
    devtools: (on?: boolean) => {
      const cur = toolsRef.current;
      const want = typeof on === 'boolean' ? on : !cur;
      if (want !== cur) toggleDevtoolsRef.current();
      return want;
    },
    // Design Mode 요소 선택(ui.previewInspect) — off=취소. 반환 = 모드 on 여부.
    inspect: (off?: boolean) => {
      if (off) { stopInspect(); return false; }
      return startInspect();
    },
    // 세션 핸드오프 캡처 — 현재 URL(논리화) + storage(eval) + 쿠키(네이티브, httpOnly 포함).
    capture: async () => {
      const cur = curUrlRef.current || webUrlRef.current || '';
      let logical: PreviewManifest['logical'] = null;
      let externalUrl: string | null = null;
      if (proxyRef.current && portRef.current) logical = { port: portRef.current, path: proxyUrlToLogicalPath(cur), scheme: 'http' };
      else if (cur) externalUrl = cur;
      const auto = getAutomation(metaKey);
      let storage: PreviewManifest['storage'] = { local: {}, session: {} };
      try { const r = await auto?.run('eval', { js: STORAGE_CAPTURE_JS }); if (r && typeof r === 'object') storage = r as PreviewManifest['storage']; } catch (_) { /* 빈 storage */ }
      let cookies: PreviewManifest['cookies'] = [];
      let partial = false, attrsLossy = false;
      const nc = cur ? await getNativeCookies(cur) : null;
      if (nc) { cookies = nc.cookies; attrsLossy = nc.attrsLossy; }
      else {
        partial = true;
        try {
          const raw = await auto?.run('eval', { js: 'document.cookie||""' });
          cookies = String(raw || '').split(';').map((c) => c.trim()).filter(Boolean).map((c) => {
            const eq = c.indexOf('='); return { name: eq >= 0 ? c.slice(0, eq) : c, value: eq >= 0 ? c.slice(eq + 1) : '', path: '/', session: true };
          });
        } catch (_) { /* 쿠키 없음 */ }
      }
      const manifest: PreviewManifest = { v: 1, kind: 'preview', logical, externalUrl, host: host ?? null, storage, cookies, partial, attrsLossy };
      return { manifest, kind: 'preview' };
    },
    // 세션 핸드오프 복원 — 쿠키를 타겟 오리진으로 심고(로드 전) 로드, 첫 로드 후 storage 주입 + 1회 리로드.
    restore: async (manifestRaw: unknown) => {
      const m = manifestRaw as PreviewManifest;
      let webTarget = '';
      if (m.externalUrl) { proxyRef.current = false; portRef.current = 0; webTarget = m.externalUrl; }
      else if (m.logical) {
        // load() 와 동일 — 포워딩(진짜 localhost 오리진) 우선, 실패 시 경로형 프록시 폴백.
        proxyRef.current = true; portRef.current = m.logical.port;
        let fwd: 'ok' | 'bind-failed' = 'bind-failed';
        try { fwd = await portForwarder.ensureForward(host ?? null, m.logical.port); } catch (_) { /* 프록시 폴백 */ }
        const base = fwd === 'ok'
          ? `http://localhost:${m.logical.port}/`
          : daemonService.buildDaemonPreviewUrl((await daemonService.previewStart(m.logical.port, host)).token);
        webTarget = base + (m.logical.path || '/').replace(/^\//, '');
      }
      if (!webTarget) throw new Error(i18n.t('복원할 URL 이 없어요'));
      if (m.cookies && m.cookies.length) { try { await setNativeCookies(webTarget, m.cookies); } catch (_) { /* 쿠키 실패 무시 */ } }
      pendingRestoreRef.current = { storage: m.storage };
      setWebUrl(webTarget);
      const disp = m.logical ? (':' + m.logical.port) : webTarget;
      onUrlChange(disp); setInput(disp);
      return { ok: true, cookies: (m.cookies || []).length, partial: !!m.partial };
    },
  }), [metaKey, load, host, onUrlChange, startInspect, stopInspect]);

  // browser.* 자동화 등록 — run: pageAgent 주입 후 __cptAgentRun 호출, 결과는 onMessage 매칭.
  //  로드/내비게이션마다 문서가 갈려 에이전트가 사라질 수 있으므로 매 호출 주입(멱등 가드로 안전).
  //  오리진 가드: 페이지를 바꾸는 명령(click/type/fill/eval)은 로컬 개발 서버(localhost/데몬 프록시)만.
  useEffect(() => registerAutomation(metaKey, {
    run: (method, args) => new Promise((resolve, reject) => {
      const w = webRef.current;
      const cur = curUrlRef.current || webUrlRef.current || '';
      if (!w || !cur) { reject(new Error(i18n.t('프리뷰에 로드된 페이지가 없어요'))); return; }
      if (AUTOMATION_MUTATING.has(method) && !isAutomationAllowedOrigin(cur)) {
        reject(new Error(i18n.t('허용되지 않은 오리진(로컬 개발 서버만 자동화 가능)'))); return;
      }
      const id = 'a' + (++agentSeqRef.current);
      const timer = setTimeout(() => {
        agentPendingRef.current.delete(id);
        reject(new Error(i18n.t('페이지 응답 시간 초과(30초)')));
      }, 30000);
      agentPendingRef.current.set(id, { resolve, reject, timer });
      w.injectJavaScript(PAGE_AGENT_JS);
      w.injectJavaScript('window.__cptAgentRun&&window.__cptAgentRun(' + JSON.stringify(id) + ',' + JSON.stringify(method) + ',' + JSON.stringify(JSON.stringify(args || {})) + ');true;');
    }),
    // screenshot 은 RN 측(captureRef) — pageAgent 가 아니라 여기서 직접 캡처한다.
    screenshot: async () => {
      // 신규 네이티브 의존성(react-native-view-shot)은 지연 require — 미설치 상태에서 다른 기능이 죽지 않게.
      let captureRef: (ref: unknown, opts: Record<string, unknown>) => Promise<string>;
      try {
        captureRef = require('react-native-view-shot').captureRef;
      } catch (_) {
        throw new Error(i18n.t('react-native-view-shot 미설치 — pod install/재빌드가 필요해요'));
      }
      const v = shotRef.current;
      if (!v || !webUrlRef.current) throw new Error(i18n.t('프리뷰에 로드된 페이지가 없어요'));
      // 긴 변 1200px 리사이즈(비율 유지) — captureRef 의 width/height 는 결과 이미지 크기.
      const { w: cw, h: ch } = shotSizeRef.current;
      const long = Math.max(cw, ch);
      const scale = long > 1200 ? 1200 / long : 1;
      const size = cw > 0 && ch > 0 ? { width: Math.round(cw * scale), height: Math.round(ch * scale) } : {};
      const base64 = await captureRef(v, { format: 'jpg', quality: 0.6, result: 'base64', ...size });
      return { format: 'jpeg' as const, base64 };
    },
  }), [metaKey]);

  // 종전엔 "감지된 첫 포트"를 알아서 열었다 — 포트가 여러 개인 게 보통이라 무엇이 열릴지
  //  모른 채 누르는 버튼이었다. 이제 목록에서 고른다(PC 와 같은 규칙).
  const [portsSheet, setPortsSheet] = useState(false);
  const detectPort = useCallback(() => { setPortsSheet(true); }, []);

  // iOS 보조 필터 — 테마가 바뀌면 지금 문서에 즉시 반영(문서가 바뀔 때는 onLoadEnd 가 다시 건다).
  useEffect(() => {
    if (Platform.OS === 'android') return;
    webRef.current?.injectJavaScript(filterDark ? PREVIEW_DARK_ON : PREVIEW_DARK_OFF);
  }, [filterDark]);

  // 올리기(스냅샷 저장) — 현재 프리뷰를 연결된 PC 워크스페이스에 저장.
  const onSaveSnapshot = useCallback(async () => {
    const cur = curUrlRef.current || webUrlRef.current || '';
    if (!cur) { showAppAlert({ title: i18n.t('올리기'), message: i18n.t('저장할 프리뷰가 없어요') }); return; }
    const r = await saveSnapshotAction(cwd, host);
    showAppAlert({ title: i18n.t('올리기'), message: r.ok ? `${i18n.t('스냅샷 저장됨')}${r.label ? ' · ' + r.label : ''}` : (r.error || i18n.t('저장 실패')) });
  }, [cwd, host]);

  // 내려받기(스냅샷 불러오기) — PC 저장 스냅샷 목록에서 선택해 현재 프리뷰로 복원.
  const onDownloadSnapshot = useCallback(async () => {
    const list = await listSnapshotsAction(cwd, host);
    if (!list.length) { showAppAlert({ title: i18n.t('내려받기'), message: i18n.t('저장된 스냅샷이 없어요. 다른 기기에서 올리기로 저장해 보세요.') }); return; }
    const fmt = (t: number) => { const d = new Date(t); const p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
    showAppAlert({
      title: i18n.t('이어할 스냅샷 선택'),
      buttons: [
        ...list.slice(0, 6).map((s) => ({
          text: `${s.label || i18n.t('프리뷰')}  ·  ${s.device || ''} ${fmt(s.createdAt)}`,
          onPress: async () => {
            const r = await applySnapshotAction(cwd, host, s.id);
            if (!r.ok) showAppAlert({ title: i18n.t('내려받기'), message: r.error || i18n.t('복원 실패') });
          },
        })),
        { text: i18n.t('취소'), style: 'cancel' as const },
      ],
    });
  }, [cwd, host]);

  // 외부 브라우저에서 열기 — 포워딩 모드의 localhost URL 은 폰 밖에선 무의미(외부 브라우저엔
  //  우리 리스너가 없다) → 이 버튼만은 항상 back 경로형 프록시 URL 을 새로 발급해 연다.
  //  프록시 폴백 모드(back 도메인 URL)면 기존처럼 그대로 연다.
  const openExternal = useCallback(async () => {
    const cur = curUrlRef.current || webUrlRef.current || '';
    if (!cur) return;
    const m = /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::(\d+))?([/?#].*)?$/i.exec(cur);
    if (m) {
      try {
        const { token } = await daemonService.previewStart(parseInt(m[1] || '80', 10), host);
        const base = daemonService.buildDaemonPreviewUrl(token).replace(/\/+$/, '');
        Linking.openURL(base + (m[2] || '/')).catch(() => {});
        return;
      } catch (_) { /* 프록시 발급 실패 — 원본 URL 폴백(기존 동작 유지) */ }
    }
    Linking.openURL(cur).catch(() => {});
  }, [host]);

  // 프리뷰 ⋯ 메뉴 — 시트(PC ⋯ 메뉴와 같은 항목·순서). 예전 알림창은 열릴 때마다 경고 진동이 울리고 모양이 어색했다.
  //  PC 처럼 ⋯ 바로 아래 오른쪽 정렬 드롭다운으로 뜬다(바텀 시트 아님) — 버튼 위치를 재서 앵커로 쓴다.
  const moreBtnRef = useRef<View>(null);
  const [menuAt, setMenuAt] = useState<{ top: number; right: number }>({ top: 80, right: 8 });
  const { width: winW } = useWindowDimensions();
  const openPreviewMenu = useCallback(() => {
    stopInspect(); // 선택 모드 중 메뉴 열기 = 모드 종료(계약 §2 주의)
    const el = moreBtnRef.current;
    if (!el) { setMenuOpen(true); return; }
    el.measureInWindow((x, y, w, h) => {
      if ([x, y, w, h].every(Number.isFinite)) setMenuAt({ top: y + h + 4, right: Math.max(6, winW - (x + w)) });
      setMenuOpen(true);
    });
  }, [stopInspect, winW]);
  // 시트가 닫히는 동안 다른 모달/동작이 겹치지 않게 닫은 뒤에 실행한다.
  const afterMenu = useCallback((fn: () => void) => {
    setMenuOpen(false);
    setTimeout(fn, 180);
  }, []);

  // 개발자도구(chii DevTools) — 프론트엔드는 별도 WebView 에 상주(프리뷰 리로드와 무관하게 유지).
  const [tools, setTools] = useState(false);
  const toolsRef = useRef(tools); toolsRef.current = tools;
  const [dtHtml, setDtHtml] = useState<string | null>(null);
  const dtRef = useRef<WebView>(null);
  const enableLogRef = useRef<Map<string, string>>(new Map()); // 프론트엔드가 켠 *.enable 명령(리로드 리플레이용)
  const replayIdRef = useRef(CDP_REPLAY_ID_BASE);
  const bodyHRef = useRef(0);
  const bodyWRef = useRef(0);
  // 인스펙티드 페이지 영역 — DevTools(can_dock)가 도킹 전환/divider 리사이즈 때마다
  //  setInspectedPageBounds 로 알려주는 rect(CSS px=dp). 프리뷰 WebView 를 이 위치에 겹친다
  //  (실제 Chrome 도킹 구조: DevTools 가 pane 전체, 빈 영역=페이지 자리 — 도킹 UI/드래그는 DevTools 자체).
  const [dtBounds, setDtBounds] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  // 경계 드래그 중 bounds 가 프레임마다 쏟아지면 프리뷰 WebView 네이티브 리사이즈 폭주로 버벅인다
  //  → 트레일링 스로틀(100ms): 드래그 중엔 10fps 로 따라가고 마지막 값은 반드시 반영.
  const dtBoundsPendingRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const dtBoundsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueDtBounds = useCallback((b: { x: number; y: number; w: number; h: number }) => {
    dtBoundsPendingRef.current = b;
    if (dtBoundsTimerRef.current) return;
    dtBoundsTimerRef.current = setTimeout(() => {
      dtBoundsTimerRef.current = null;
      if (dtBoundsPendingRef.current) setDtBounds(dtBoundsPendingRef.current);
    }, 100);
  }, []);
  // 도킹 방향 유추(bounds 기하): 페이지가 상단 풀폭=bottom / 좌측 풀높이=right / x>0=left.
  const dtSide: 'bottom' | 'right' | 'left' = !dtBounds
    ? 'bottom'
    : dtBounds.w >= (bodyWRef.current || 0) - 2 ? 'bottom' : dtBounds.x > 1 ? 'left' : 'right';
  const dtSideRef = useRef(dtSide); dtSideRef.current = dtSide;
  const dtBoundsRef = useRef(dtBounds); dtBoundsRef.current = dtBounds;

  // 경계 손잡이 드래그 — RN 이 제스처를 받고 DevTools 루트 리사이저에 합성 포인터로 중계.
  //  좌표는 시작점 대비 델타만 정확하면 된다(SplitWidget 드래그 수학이 델타 기반).
  const dtDragBase = useRef({ x: 0, y: 0, bx: 0, by: 0 });
  const dtHandlePan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        const b = dtBoundsRef.current;
        if (!b) return;
        const side = dtSideRef.current;
        const vert = side !== 'bottom';
        const bx = side === 'bottom' ? Math.round(b.x + b.w / 2) : side === 'right' ? b.w : b.x;
        const by = side === 'bottom' ? b.h : Math.round(b.y + b.h / 2);
        dtDragBase.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, bx, by };
        dtRef.current?.injectJavaScript('window.__cptResizeStart&&window.__cptResizeStart(' + bx + ',' + by + ',' + vert + ');true;');
      },
      onPanResponderMove: (e) => {
        const d = dtDragBase.current;
        const x = Math.round(d.bx + (e.nativeEvent.pageX - d.x));
        const y = Math.round(d.by + (e.nativeEvent.pageY - d.y));
        dtRef.current?.injectJavaScript('window.__cptResizeMove&&window.__cptResizeMove(' + x + ',' + y + ');true;');
      },
      onPanResponderRelease: (e) => {
        const d = dtDragBase.current;
        const x = Math.round(d.bx + (e.nativeEvent.pageX - d.x));
        const y = Math.round(d.by + (e.nativeEvent.pageY - d.y));
        dtRef.current?.injectJavaScript('window.__cptResizeEnd&&window.__cptResizeEnd(' + x + ',' + y + ');true;');
      },
      onPanResponderTerminate: () => {
        dtRef.current?.injectJavaScript('window.__cptResizeEnd&&window.__cptResizeEnd(0,0);true;');
      },
    }),
  ).current;

  // 프리뷰 페이지에 chobitsu 주입(문서 단위 — 리로드/내비게이션마다 재주입 필요).
  const injectChobitsu = useCallback(async () => {
    const src = await loadChobitsuSource();
    const w = webRef.current;
    if (!src || !w || !toolsRef.current) return;
    w.injectJavaScript(chobitsuBootJs(src));
  }, []);

  // 프리뷰가 새 문서를 로드했을 때 DevTools 를 리로드 없이 재동기화:
  //  chobitsu 재주입 → 켜져 있던 도메인 re-enable(응답은 릴레이가 드랍) → 프론트엔드에
  //  executionContextsCleared + DOM.documentUpdated 를 전달해 패널들이 새 문서를 다시 읽게 한다.
  const resyncDevtools = useCallback(async () => {
    await injectChobitsu();
    const w = webRef.current;
    const dt = dtRef.current;
    if (!w || !dt || !toolsRef.current) return;
    enableLogRef.current.forEach((raw) => {
      try {
        const m = JSON.parse(raw);
        m.id = replayIdRef.current++;
        w.injectJavaScript('window.chobitsu&&window.chobitsu.sendRawMessage(' + JSON.stringify(JSON.stringify(m)) + ');true;');
      } catch (_) { /* noop */ }
    });
    ['{"method":"Runtime.executionContextsCleared","params":{}}', '{"method":"DOM.documentUpdated","params":{}}'].forEach((s) => {
      dt.injectJavaScript('window.__cptDeliver&&window.__cptDeliver(' + JSON.stringify(s) + ');true;');
    });
  }, [injectChobitsu]);

  const toggleDevtools = useCallback(async () => {
    const next = !toolsRef.current;
    setTools(next);
    toolsRef.current = next;
    if (next) {
      void injectChobitsu();
      if (!devtoolsHtmlCache) {
        const h = await loadDevtoolsHtml();
        if (h && toolsRef.current) setDtHtml(h);
      } else {
        setDtHtml(devtoolsHtmlCache);
      }
    }
  }, [injectChobitsu]);
  toggleDevtoolsRef.current = toggleDevtools; // ui_command 프리뷰 devtools 제어가 참조(전방 정의 연결)

  // DevTools WebView — pane 본문 전체를 깔고(도킹 UI·divider 리사이즈는 DevTools 가 자체 처리),
  //  닫힘엔 0 크기로 접어 인스턴스 유지(콘솔 히스토리·설정 보존).
  const panelEl = dtHtml ? (
    <View key="dt-panel" style={tools ? { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } : { width: 0, height: 0, overflow: 'hidden' }}>
      <WebView
        ref={dtRef}
        source={{ html: dtHtml, baseUrl: CDN_CHII_FE }}
        style={{ flex: 1, backgroundColor: '#292a2d' }}
        originWhitelist={['*']}
        domStorageEnabled
        javaScriptEnabled
        // Android 핀치줌 차단 — DevTools 는 앱 UI 패널이지 문서가 아니다(줌되면 레이아웃 깨짐).
        setBuiltInZoomControls={false}
        setDisplayZoomControls={false}
        scalesPageToFit={false}
        textZoom={100}
        setSupportMultipleWindows={false}
        onMessage={(ev) => {
          try {
            const d = JSON.parse(ev.nativeEvent.data);
            if (!d || !d.__cptDt) return;
            if (d.__cptDt === 'log') {
              console.log('[CPT-DevTools]', d.msg); // 프론트엔드 오류 필드 디버깅용
            } else if (d.__cptDt === 'dock') {
              // Dock side 선택 자체는 bounds 통지가 레이아웃을 갱신 — undock 만 "패널 닫기"로 매핑.
              if (String(d.side) === 'undocked') { setTools(false); toolsRef.current = false; }
            } else if (d.__cptDt === 'bounds') {
              const b = d.b || {};
              if ([b.x, b.y, b.width, b.height].every((n: unknown) => typeof n === 'number')) {
                queueDtBounds({ x: b.x, y: b.y, w: b.width, h: b.height });
              }
            } else if (d.__cptDt === 'open') {
              void injectChobitsu(); // 프론트엔드 접속 시점에 페이지 쪽 CDP 준비 보장
            } else if (d.__cptDt === 'cdp') {
              const data = String(d.data);
              try {
                const m = JSON.parse(data);
                if (m && typeof m.method === 'string' && m.method.endsWith('.enable')) enableLogRef.current.set(m.method, data);
              } catch (_) { /* noop */ }
              webRef.current?.injectJavaScript('window.chobitsu&&window.chobitsu.sendRawMessage(' + JSON.stringify(data) + ');true;');
            }
          } catch (_) { /* noop */ }
        }}
      />
    </View>
  ) : null;

  return (
    <>
      {/* cmux식 툴바: 뒤로/앞으로/새로고침 + 주소창 + 테마/개발자도구/외부열기 */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 6, paddingVertical: 4, backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.border }}>
        <PvBtn onPress={() => webRef.current?.goBack()} disabled={!nav.canBack} label={i18n.t('뒤로')}><CaretLeft size={16} color={C.text2} /></PvBtn>
        <PvBtn onPress={() => webRef.current?.goForward()} disabled={!nav.canFwd} label={i18n.t('다음')}><CaretRight size={16} color={C.text2} /></PvBtn>
        <PvBtn onPress={() => webRef.current?.reload()} disabled={!webUrl} label={i18n.t('새로고침')}><ArrowClockwise size={16} color={C.text2} /></PvBtn>
        <KeyTextInput
          value={input}
          onChangeText={(t: string) => { setInput(t); queueSug(); }}
          onSubmitEditing={() => { closeSug(); void load(input); }}
          onFocus={() => { editingRef.current = true; queueSug(); }}
          onBlur={() => { editingRef.current = false; setTimeout(closeSug, 200); }}
          placeholder={i18n.t('URL 또는 포트 (예: 3000 · localhost:3000 · 날씨)')}
          placeholderTextColor={C.textDim}
          autoCapitalize="none"
          autoCorrect={false}
          // 주소창 — elevated · borderControl 헤어라인 · r-md · 모노 13(설계 §0.8)
          style={{ flex: 1, height: 32, marginHorizontal: 4, color: C.text, fontSize: v2.font.size.small, fontFamily: v2.font.mono, backgroundColor: C.elevated, borderWidth: 1, borderColor: C.borderControl, borderRadius: v2.radius.md, paddingHorizontal: 10, paddingVertical: 0 }}
        />
        {/* 테마·개발자도구·올리기·외부열기 → ⋯ 메뉴 하나로 통합 */}
        <View ref={moreBtnRef} collapsable={false}>
          <PvBtn onPress={openPreviewMenu} active={tools} label={i18n.t('더 보기')}><DotsThreeVertical size={18} color={tools ? C.text : C.text2} weight="bold" /></PvBtn>
        </View>
      </View>
      {pvFind ? <FindBar run={(js) => webRef.current?.injectJavaScript(js)} result={pvFindRes} onClose={() => { setPvFind(false); setPvFindRes(null); }} /> : null}
      <NotesTray notes={pvNotes} onEdit={(i) => setNoteEdit({ note: pvNotes[i], at: i })} onAdd={() => { if (!pickBusyRef.current && pvNotes.length < NOTE_MAX) annotatingRef.current = startInspect(); }}
        onSend={() => setSendSpec({ title: i18n.t('주석 보내기'), load: async () => notesText(pvNotes, noteWords()), onSent: () => setPvNotes([]) })}
        onClear={() => showAppAlert({ title: i18n.t('주석을 비울까요?'), message: i18n.t('모은 주석 {n}개가 사라집니다.', { n: pvNotes.length }), buttons: [{ text: i18n.t('취소'), style: 'cancel' }, { text: i18n.t('비우기'), style: 'destructive', onPress: () => setPvNotes([]) }] })} />
      <View
        style={{ flex: 1 }}
        onLayout={(e) => { bodyHRef.current = e.nativeEvent.layout.height; bodyWRef.current = e.nativeEvent.layout.width; }}
      >
        {/* DevTools 가 본문 전체를 깔고, 프리뷰는 DevTools 가 알려준 인스펙티드 영역 rect 위에 겹친다. */}
        {panelEl}
        <View
          key="pv-body"
          // browser.screenshot 캡처 대상 — 실제 WebView 를 감싼 뷰(승격 레이어 안에서도 이 뷰가 렌더 영역).
          ref={shotRef}
          collapsable={false}
          onLayout={(e) => { shotSizeRef.current = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height }; }}
          style={tools && dtHtml
            ? {
                position: 'absolute',
                left: (dtBounds?.x ?? 0),
                top: (dtBounds?.y ?? 0),
                width: dtBounds?.w ?? (bodyWRef.current || 0),
                height: dtBounds?.h ?? Math.round((bodyHRef.current || 0) * 0.5),
                backgroundColor: '#fff',
              }
            : { flex: 1, backgroundColor: '#fff' }}
        >
          {busy ? <ActivityIndicator color={C.text3} style={{ marginTop: 20 }} /> : null}
          {webUrl ? (
            <WebView
              ref={webRef}
              source={{ uri: webUrl }}
              style={{ flex: 1 }}
              originWhitelist={['*']}
              // Android WebView 는 useWideViewPort 기본값으로 device-width 페이지를 과확대(~1.6x)해
              //  모바일 폭 사이트가 실제보다 크게 그려진다. iOS(WKWebView)는 CSS 정확 렌더라 무변경.
              scalesPageToFit={Platform.OS !== 'android'}
              textZoom={100}
              forceDarkOn={effDark}
              // 콘솔 후크는 문서 파싱 전에 선주입(부팅 로그 캡처) + 로드 후 재주입(멱등 — 선주입 누락 보강).
              injectedJavaScriptBeforeContentLoaded={CONSOLE_HOOK_JS}
              injectedJavaScript={PREVIEW_META_JS + CONSOLE_HOOK_JS + PREVIEW_FOCUS_JS}
              onNavigationStateChange={(e) => {
                setNav({ canBack: !!e.canGoBack, canFwd: !!e.canGoForward });
                if (e.url) curUrlRef.current = e.url;
                // 주소창 동기화 — 프록시(데브서버)는 :포트 표기 유지, 편집 중엔 안 덮음.
                if (e.url && !e.loading && !proxyRef.current && !editingRef.current) setInput(e.url);
                if (e.title) setPreviewMetaFor(metaKey, { title: e.title, favicon: previewMeta.get(metaKey)?.favicon });
                // 방문 기록 적재 — 로드 완료 시 1회(제목이 늦으면 제목 확보 시 한 번 더, 같은 url 병합).
                //  데브서버 프록시는 논리 주소(localhost:포트)로 기록해 PC 와 같은 항목을 공유.
                if (e.url && !e.loading) {
                  const rec = proxyRef.current && portRef.current ? 'http://localhost:' + portRef.current : e.url;
                  const key = rec + '␟' + (e.title ? 1 : 0);
                  if (recRef.current !== key && /^https?:/i.test(rec)) {
                    recRef.current = key;
                    void recordVisit(uidRef.current, cwd, host, { url: rec, title: e.title || '', favicon: previewMeta.get(metaKey)?.favicon || '' });
                  }
                }
              }}
              onMessage={(ev) => {
                try {
                  const d = JSON.parse(ev.nativeEvent.data);
                  if (d && d.type === 'cpt-preview-focus') {
                    // R4: 프리뷰 내부 터치 → 이 프리뷰가 속한 pane/탭 포커스(승격 레이어 콜백).
                    onFocusRef.current?.();
                  } else if (d && d.__cptMeta) {
                    setPreviewMetaFor(metaKey, { title: d.title || previewMeta.get(metaKey)?.title, favicon: d.favicon || previewMeta.get(metaKey)?.favicon });
                  } else if (d && d.__cptAgentOut) {
                    // pageAgent(browser.* 자동화) 회신 — 대기표 매칭 후 resolve/reject.
                    const o = d.__cptAgentOut;
                    const pend = agentPendingRef.current.get(String(o.id));
                    if (pend) {
                      agentPendingRef.current.delete(String(o.id));
                      clearTimeout(pend.timer);
                      if (o.ok) pend.resolve(o.result);
                      else pend.reject(new Error(String(o.error || i18n.t('페이지 실행 실패'))));
                    }
                  } else if (d && d.__cptFindR) {
                    setPvFindRes({ n: Number(d.__cptFindR.n) || 0, i: Number(d.__cptFindR.i) });
                  } else if (d && d.__cptPick) {
                    // Design Mode 픽커 회신 — picked=선택 확정(처리 시작), cancel=취소, crop=크롭 대기표 매칭.
                    const pk = d.__cptPick;
                    if (pk.type === 'picked') {
                      void onPicked(pk.payload || {});
                    } else if (pk.type === 'cancel') {
                      annotatingRef.current = false;
                      pickingRef.current = false;
                    } else if (pk.type === 'crop') {
                      const pend = cropPendingRef.current.get(String(pk.id));
                      if (pend) {
                        cropPendingRef.current.delete(String(pk.id));
                        clearTimeout(pend.timer);
                        if (pk.b64) pend.resolve(String(pk.b64));
                        else pend.reject(new Error(i18n.t(String(pk.error || '크롭 실패'))));   // 페이지가 보낸 한국어 원문도 번역
                      }
                    }
                  } else if (d && d.__cptCdpOut) {
                    // 페이지(chobitsu) → DevTools 프론트엔드. 리플레이 응답(id 대역)은 드랍.
                    const s = String(d.__cptCdpOut);
                    try {
                      const m = JSON.parse(s);
                      if (m && typeof m.id === 'number' && m.id >= CDP_REPLAY_ID_BASE) return;
                    } catch (_) { /* noop */ }
                    dtRef.current?.injectJavaScript('window.__cptDeliver&&window.__cptDeliver(' + JSON.stringify(s) + ');true;');
                  }
                } catch (_) { /* noop */ }
              }}
              // 내비게이션/리로드마다 다크 필터·CDP(chobitsu) 재주입 — 문서가 갈리면 페이지 상태가 사라짐.
              //  DevTools 프론트엔드 WebView 는 그대로 두고 재동기화만(PC 인스펙터처럼 열림 유지).
              onLoadEnd={() => {
                if (pvZoomRef.current !== 1) zoomTo(pvZoomRef.current);
                if (filterDarkRef.current) webRef.current?.injectJavaScript(PREVIEW_DARK_ON);
                if (toolsRef.current) void resyncDevtools();
                pickingRef.current = false; // 새 문서 로드 = 픽커 DOM 소멸(선택 모드 자연 종료)
                // 핸드오프 복원 — 쿠키가 심긴 첫 로드 후 storage 주입 + 1회 리로드(SPA 부팅 반영).
                const pr = pendingRestoreRef.current;
                if (pr) {
                  pendingRestoreRef.current = null;
                  webRef.current?.injectJavaScript(storageInjectJs(pr.storage) + ';true;');
                  setTimeout(() => webRef.current?.reload(), 60);
                }
              }}
            />
          ) : (
            <View style={{ flex: 1, backgroundColor: C.base }} />
          )}
        </View>
        {/* Design Mode 처리 중(스크린샷→크롭→업로드→삽입) — 스피너 + 터치 차단(중복 선택 방지).
            주의: shotRef(pv-body) "밖"에 둔다 — 안에 두면 captureRef 스크린샷에 오버레이가 박힌다. */}
        {pickBusy ? (
          <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 40, elevation: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: C.scrim }}>
            <ActivityIndicator size="large" color={C.text} />
          </View>
        ) : null}
        {/* 경계 손잡이 — 좌배치=우측 테두리 / 우배치=좌측 테두리 / 하단배치=상단 테두리 위에 그립 칩.
            프리뷰 WebView 가 경계 위 터치를 먹는 문제를 RN 레이어 최상단 스트립으로 해결. */}
        {tools && dtHtml && dtBounds ? (
          <View
            {...dtHandlePan.panHandlers}
            style={
              dtSide === 'bottom'
                ? { position: 'absolute', left: 0, right: 0, top: Math.max(0, dtBounds.h - 14), height: 28, zIndex: 30, alignItems: 'center', justifyContent: 'center' }
                : { position: 'absolute', top: 0, bottom: 0, left: Math.max(0, (dtSide === 'right' ? dtBounds.w : dtBounds.x) - 14), width: 28, zIndex: 30, alignItems: 'center', justifyContent: 'center' }
            }
          >
            <View style={{
              // 무채색 그립 칩 — elevated2 .92 · borderControl 헤어라인 · 막대 text2(라이트/다크 공통 토큰)
              backgroundColor: tint(C.elevated2, 0.92), borderRadius: v2.radius.sm, borderWidth: 1, borderColor: C.borderControl,
              alignItems: 'center', justifyContent: 'center',
              ...(dtSide === 'bottom' ? { width: 64, height: 18 } : { width: 18, height: 64 }),
            }}>
              <View style={dtSide === 'bottom'
                ? { width: 34, height: 4, borderRadius: 2, backgroundColor: C.text2 }
                : { width: 4, height: 34, borderRadius: 2, backgroundColor: C.text2 }} />
            </View>
          </View>
        ) : null}
        {/* 방문 기록 + 검색어 추천 드롭다운(크롬식) — WebView 위 오버레이. 탭은 blur 보다 먼저 처리. */}
        {sugItems.length > 0 ? (
          <View style={{ position: 'absolute', top: 0, left: 6, right: 6, zIndex: 60, elevation: 8, backgroundColor: C.elevated, borderWidth: 1, borderColor: C.borderControl, borderRadius: v2.radius.lg, padding: 4, maxHeight: 320, overflow: 'hidden',
            shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 24, shadowOffset: { width: 0, height: 8 } }}>
            <ScrollView keyboardShouldPersistTaps="always">
              {sugItems.map((it, i) => (
                <PressableRow key={i} onPress={() => pickSug(it)} minHeight={40} radius={v2.radius.sm} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10 }}>
                  {it.kind === 'h'
                    ? (it.f ? <Image source={{ uri: it.f }} style={{ width: 14, height: 14, borderRadius: 3 }} /> : <Globe size={14} color={C.textDim} />)
                    : it.kind === 'p'
                      ? <Globe size={14} color={C.textDim} />
                      : <MagnifyingGlass size={14} color={C.textDim} />}
                  <Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.small, flexShrink: 1 }}>
                    {it.kind === 'h' ? (it.t || it.u) : it.kind === 'p' ? `localhost:${it.port}` : it.q}
                  </Text>
                  <Text numberOfLines={1} style={{ color: C.textDim, fontSize: v2.font.size.caption, flex: 1 }}>
                    {it.kind === 'h' ? it.u
                      : it.kind === 'p' ? `${it.command || ''}${it.other ? i18n.t(' · 다른 곳') : ''}`
                        : i18n.t('Google 검색')}
                  </Text>
                </PressableRow>
              ))}
            </ScrollView>
          </View>
        ) : null}
        {/* ⋯ 메뉴 — PC pane.js openMoreMenu 와 같은 항목·순서·문구·드롭다운 모양(⋯ 아래 오른쪽 정렬, 바깥 누르면 닫힘).
            테마·개발자 도구 행은 눌러도 닫지 않는다(PC 와 동일). */}
        <Modal visible={menuOpen} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setMenuOpen(false)}
          supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}>
          <Pressable style={{ flex: 1 }} onPress={() => setMenuOpen(false)}>
            <Pressable onPress={() => { /* 메뉴 안 터치는 닫지 않는다 */ }} style={{
              position: 'absolute', top: menuAt.top, right: menuAt.right, minWidth: 248,
              backgroundColor: C.elevated, borderRadius: v2.radius.lg, borderWidth: 1, borderColor: C.borderControl,
              padding: 4, shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 8,
            }}>
              <MenuRow icon={<Globe size={17} color={C.text3} />} label={i18n.t('dev 열기')} onPress={() => afterMenu(detectPort)} />
              <MenuRow icon={<DownloadSimple size={17} color={C.text3} />} label={i18n.t('내려받기 (이어하기)')} onPress={() => afterMenu(() => { void onDownloadSnapshot(); })} />
              <MenuRow
                icon={<Palette size={17} color={C.text3} />}
                label={i18n.t('테마')}
                trailing={(
                  <Seg
                    value={themeMode}
                    options={[
                      { v: 'system' as ThemePreference, label: i18n.t('시스템'), icon: (c) => <Desktop size={15} color={c} /> },
                      { v: 'light' as ThemePreference, label: i18n.t('라이트'), icon: (c) => <Sun size={15} color={c} /> },
                      { v: 'dark' as ThemePreference, label: i18n.t('다크'), icon: (c) => <Moon size={15} color={c} /> },
                    ]}
                    onChange={setThemeMode}
                  />
                )}
              />
              <MenuRow icon={<Wrench size={17} color={C.text3} />} label={i18n.t('개발자 도구')} disabled={!webUrl}
                trailing={<Toggle value={tools} onValueChange={() => { void toggleDevtoolsRef.current(); }} accessibilityLabel={i18n.t('개발자 도구')} />}
                onPress={() => { void toggleDevtoolsRef.current(); }} />
              <MenuRow icon={<Crosshair size={17} color={C.text3} />} label={pickBusy ? i18n.t('요소 선택 (처리 중…)') : i18n.t('요소 선택')} disabled={!webUrl}
                onPress={() => afterMenu(() => { if (!pickBusyRef.current) startInspect(); })} />
              <MenuRow icon={<Crosshair size={17} color={C.text3} />} label={i18n.t('주석 더하기')} disabled={!webUrl || pvNotes.length >= NOTE_MAX}
                onPress={() => afterMenu(() => { if (!pickBusyRef.current) annotatingRef.current = startInspect(); })} />
              <MenuRow icon={<Palette size={17} color={C.text3} />} label={i18n.t('화면에 그리기')} disabled={!webUrl}
                onPress={() => afterMenu(() => { void (async () => {
                  try {
                    const shot: any = await getAutomation(metaKey)?.screenshot();
                    if (!shot?.base64) return;
                    const uri = 'data:image/jpeg;base64,' + shot.base64;
                    Image.getSize(uri, (w, h) => setMarkup({ base64: shot.base64, w, h }), () => { /* 읽지 못함 */ });
                  } catch (e: any) { showAppAlert({ title: i18n.t('화면에 그리기'), message: String(e?.message || e) }); }
                })(); })} />
              <MenuRow icon={<MagnifyingGlass size={17} color={C.text3} />} label={i18n.t('페이지에서 찾기')} disabled={!webUrl} onPress={() => afterMenu(() => setPvFind(true))} />
              <MenuRow icon={<MagnifyingGlass size={17} color={C.text3} />} label={i18n.t('확대/축소')} disabled={!webUrl}
                trailing={(<View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Button size="sm" label="−" onPress={() => zoomTo(zoomStep(pvZoomRef.current, -1))} />
                  <Button size="sm" label={`${Math.round(pvZoom * 100)}%`} onPress={() => zoomTo(1)} />
                  <Button size="sm" label="+" onPress={() => zoomTo(zoomStep(pvZoomRef.current, 1))} />
                </View>)} />
              <MenuRow icon={<Globe size={17} color={C.text3} />} label={i18n.t('방문 기록')} onPress={() => afterMenu(() => setHistOpen(true))} />
              <MenuRow icon={<UploadSimple size={17} color={C.text3} />} label={i18n.t('스냅샷 등록')} disabled={!webUrl}
                onPress={() => afterMenu(() => { void onSaveSnapshot(); })} />
              <MenuRow icon={<ArrowSquareOut size={17} color={C.text3} />} label={i18n.t('외부 열기')} disabled={!webUrl}
                onPress={() => afterMenu(() => { void openExternal(); })} />
            </Pressable>
          </Pressable>
        </Modal>
        <NoteSheet note={noteEdit?.note || null} isNew={noteEdit?.at == null} onClose={() => setNoteEdit(null)}
          onRemove={() => { const at = noteEdit?.at; setNoteEdit(null); setPvNotes((n) => n.filter((_, i) => i !== at)); }}
          onSave={(n, again) => { const at = noteEdit?.at; setNoteEdit(null); setPvNotes((l) => (at == null ? [...l, n] : l.map((x, i) => (i === at ? n : x)))); if (again) setTimeout(() => { annotatingRef.current = startInspect(); }, 350); }} />
        <HistorySheet open={histOpen} uid={uidRef.current} cwd={cwd} host={host ?? null} onClose={() => setHistOpen(false)} onPick={(u) => { void load(u); }} />
        <SendSheet git={{ ctx: { cwd, host: host ?? null }, say: () => { /* 시트가 닫히면 끝 */ } } as any} wsId={pvShell.activeWsId || ''} spec={sendSpec} onClose={() => setSendSpec(null)} />
        <MarkupModal image={markup} onClose={() => setMarkup(null)} onDone={(b64) => { setMarkup(null); void (async () => {
          try {
            const abs = await uploadAttachmentBase64(b64, host ?? null, 'markup-');
            const desc = `${i18n.t('[화면 표시]')} ${curUrlRef.current || ''}`;
            const where = await insertAttachment({ text: desc, line: `${desc} ${shq(abs)} `, path: abs, image: true, base64: b64 });
            if (!where) showAppAlert({ title: i18n.t('화면에 그리기'), message: `${i18n.t('삽입할 터미널이 없어요. 파일은 저장됐어요:')}\n${abs}` });
          } catch (e: any) { showAppAlert({ title: i18n.t('화면에 그리기'), message: String(e?.message || e) }); }
        })(); }} />
        <PortsSheet
          visible={portsSheet}
          cwd={cwd}
          host={host}
          onClose={() => setPortsSheet(false)}
          onPick={(port) => { setPortsSheet(false); void load(String(port)); }}
        />
      </View>
    </>
  );
}

// ── 프리뷰 pane — 데브서버 포트 프록시 + 임의 URL. 헤더 탭은 열린 페이지 메타로 표현 ──
function PreviewPane({ node, ws, focused, cb, hidden }: { node: PreviewLeaf; ws: WorkspaceMeta; focused: boolean; cb: PaneCallbacks; hidden?: boolean }) {
  usePreviewMetaVersion();
  const sid = node.tid || node.id; // 표면 ID — 탭↔pane 전환에도 동일(인스턴스/메타 승계)
  const m = previewMeta.get(sid);
  return (
    <>
      <SimpleHeader paneId={node.id} label={m?.title || i18n.t('프리뷰')} icon={<TabFavicon uri={m?.favicon} active />} focused={focused} cb={cb} />
      <PreviewSlot k={sid} cwd={ws.localPath || ''} host={ws.hostDeviceId ?? null} url={node.url || ''} active={!hidden} onUrlChange={(u) => cb.onPatch(node.id, { url: u })} onFocus={() => cb.onFocus(node.id)} />
    </>
  );
}

// ── 모바일 화면 pane — 데몬이 PC 에 붙은 기기의 프레임을 준다(EmulatorBody 가 당겨 그린다). ──
function EmulatorPane({ node, ws, focused, cb, hidden }: {
  node: EmulatorLeaf; ws: WorkspaceMeta; focused: boolean; cb: PaneCallbacks; hidden?: boolean;
}) {
  return (
    <>
      {/*  ★ 기기를 고르면 **그 기기 이름**이 탭 제목이다(2026-08-06 사용자 확정) — 탭이 여러 개일 때
             전부 "모바일 화면" 이면 어느 게 어느 기기인지 알 수가 없다. */}
      <SimpleHeader paneId={node.id}
        label={node.metaName || i18n.t('모바일 화면')}
        icon={<DeviceMobile size={13} color={C.text2} />} focused={focused} cb={cb} />
      <EmulatorBody
        host={ws.hostDeviceId ?? null}
        deviceId={node.deviceId || null}
        onDeviceChange={(id, name) => cb.onPatch(node.id, { deviceId: id, metaName: name || '' })}
        active={!hidden}
      />
    </>
  );
}

// ── 채팅 pane(채팅 v2) — 본문은 혼합 탭과 같은 ChatSurface. 제목은 대화 제목(없으면 "새 채팅"). ──
function ChatPane({ node, ws, focused, cb, hidden }: {
  node: ChatLeaf; ws: WorkspaceMeta; focused: boolean; cb: PaneCallbacks; hidden?: boolean;
}) {
  return (
    <>
      <SimpleHeader paneId={node.id} label={node.title || i18n.t('새 채팅')} icon={AGENT_LOGO_BRANDS.has((node as any).convBrand || (node as any).convAgent || 'claude') ? <AgentLogo brand={(node as any).convBrand || (node as any).convAgent || 'claude'} size={13} /> : <ChatCircle size={13} color={C.text2} />} focused={focused} cb={cb} />
      <ChatSurface
        agent={(node as any).convAgent}
        convBrand={(node as any).convBrand}
        ws={ws}
        threadId={node.threadId || null}
        title={node.title || ''}
        draft={node.chatDraft || ''}
        active={!hidden}
        onPatch={(patch) => cb.onPatch(node.id, patch as Record<string, unknown>)}
        onFocusExisting={(id) => !!cb.onFocusChat?.(id, node.tid || node.id)}
        onOpenFile={(rel) => cb.onOpenFileInIde?.(rel)}
        onOpenTerminal={cb.onRunInTerminal}
      />
    </>
  );
}

// ── IDE pane — PC ide.js 미러 본문(IdeBody: 트리·아이콘·검색·파일탭·material-darker) ──
//  pane 헤더에는 PC 처럼 [탐색기 토글]만 남긴다(새 파일=트리 헤더, 저장=파일 탭바 우측).
//  2026-10 IDE 해체 — 이 pane 은 **파일 하나**(에디터/미리보기)다. 트리는 메인 영역 헤더 [목록] 의 파일 트리 패널.
function IdePane({ node, ws, focused, cb }: { node: IdeLeaf; ws: WorkspaceMeta; focused: boolean; cb: PaneCallbacks }) {
  const label = (node.openPath ? String(node.openPath).split('/').pop() : '') || i18n.t('파일');
  return (
    <>
      <SimpleHeader paneId={node.id} label={label} icon={<FileTypeIcon name={node.openPath || ''} size={14} />} focused={focused} cb={cb} />
      <IdeBody
        root={ws.localPath || ''}
        host={ws.hostDeviceId ?? null}
        controlKey={node.id}
        treeVisible={false}
        single
        paneActive={focused}
        initialOpenPath={node.openPath || null}
        onOpenPathChange={(rel) => cb.onPatch(node.id, { openPath: rel })}
        initialLayout={node.ideLayout}
        onLayoutChange={(l) => cb.onPatch(node.id, { ideLayout: l })}
        onAppKey={cb.onAppKey}
      />
    </>
  );
}
